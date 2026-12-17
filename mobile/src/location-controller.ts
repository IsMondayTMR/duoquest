export type LocationPhase = 'idle' | 'requesting' | 'locating' | 'ready' | 'denied' | 'disabled' | 'timeout' | 'error' | 'paused';
export type PositionSample = {
  coords: { longitude: number; latitude: number; accuracy: number | null };
  timestamp: number;
  mocked?: boolean;
};
export type PositionFix = {
  coordinate: [number, number];
  accuracy: number | null;
  timestamp: number;
  mocked: boolean;
};
export type LocationSnapshot = {
  phase: LocationPhase;
  fix: PositionFix | null;
  canAskAgain: boolean;
};
export type Permission = { granted: boolean; canAskAgain: boolean };
export type Subscription = { remove(): void };
export type LocationAPI = {
  getPermission(): Promise<Permission>;
  requestPermission(): Promise<Permission>;
  servicesEnabled(): Promise<boolean>;
  watch(onPosition: (sample: PositionSample) => void, onError: () => void): Promise<Subscription>;
};
export type LocationClock = {
  now(): number;
  timeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  interval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
};
const defaultClock: LocationClock = {
  now: () => Date.now(),
  timeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
  interval: (callback, ms) => setInterval(callback, ms),
  clearInterval: handle => clearInterval(handle as ReturnType<typeof setInterval>),
};
export const initialLocationState: LocationSnapshot = { phase: 'idle', fix: null, canAskAgain: true };

export function positionFix(sample: PositionSample, now: number): PositionFix | null {
  const { longitude, latitude, accuracy } = sample.coords;
  // iOS may report fractional milliseconds. Compare on the same clock scale
  // as the eligibility gate before accepting a sample into the live watch.
  const timestamp = Math.trunc(sample.timestamp);
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
      !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(sample.timestamp) || now - timestamp > 60_000 || timestamp > now) return null;
  return {
    coordinate: [longitude, latitude],
    accuracy: accuracy !== null && Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null,
    timestamp,
    mocked: sample.mocked === true,
  };
}

export function createLocationController(api: LocationAPI, onChange: (state: LocationSnapshot) => void, clock: LocationClock = defaultClock) {
  let state = initialLocationState;
  let active = false;
  let wanted = false;
  let disposed = false;
  let generation = 0;
  let subscription: Subscription | null = null;
  let permissionRequest: Promise<Permission> | null = null;
  let fixTimer: unknown = null;
  let healthTimer: unknown = null;
  let healthBusy = false;

  function emit(phase: LocationPhase, fix: PositionFix | null = null, canAskAgain = state.canAskAgain) {
    state = { phase, fix, canAskAgain };
    if (!disposed) onChange(state);
  }
  function clearFixTimer() {
    if (fixTimer !== null) clock.clearTimeout(fixTimer);
    fixTimer = null;
  }
  function stopWatch() {
    generation += 1;
    subscription?.remove();
    subscription = null;
    clearFixTimer();
  }
  function current(run: number) { return !disposed && active && wanted && generation === run; }
  function requestPermissionOnce() {
    if (!permissionRequest) {
      const pending = Promise.resolve().then(() => api.requestPermission());
      permissionRequest = pending;
      const clear = () => { if (permissionRequest === pending) permissionRequest = null; };
      void pending.then(clear, clear);
    }
    return permissionRequest;
  }

  async function start(ask: boolean) {
    stopWatch();
    if (!active || !wanted || disposed) return;
    const run = generation;
    emit(ask || permissionRequest ? 'requesting' : 'locating');
    try {
      let permission = permissionRequest ? await permissionRequest : await api.getPermission();
      if (!current(run)) return;
      if (!permission.granted && ask && permission.canAskAgain) {
        emit('requesting');
        permission = await requestPermissionOnce();
      }
      if (!current(run)) return;
      if (!permission.granted) { emit('denied', null, permission.canAskAgain); return; }
      const enabled = await api.servicesEnabled();
      if (!current(run)) return;
      if (!enabled) { emit('disabled', null, permission.canAskAgain); return; }
      emit('locating', null, permission.canAskAgain);
      fixTimer = clock.timeout(() => { if (current(run) && !state.fix) emit('timeout'); }, 25_000);
      // A new native subscription may replay the provider's last known position.
      // Only advance the live position with samples captured during this watch.
      const watchStartedAt = clock.now();
      const pendingSubscription = await api.watch(sample => {
        if (!current(run)) return;
        const fix = positionFix(sample, clock.now());
        if (!fix || fix.timestamp < watchStartedAt || (state.fix && fix.timestamp <= state.fix.timestamp)) return;
        clearFixTimer();
        emit('ready', fix);
      }, () => {
        if (!current(run)) return;
        stopWatch();
        emit('error');
      });
      if (!current(run)) { pendingSubscription.remove(); return; }
      subscription = pendingSubscription;
    } catch {
      if (current(run)) { stopWatch(); emit('error'); }
    }
  }

  async function checkHealth() {
    if (!active || !wanted || disposed || healthBusy || permissionRequest || state.phase === 'requesting') return;
    const run = generation;
    healthBusy = true;
    try {
      const [permission, enabled] = await Promise.all([api.getPermission(), api.servicesEnabled()]);
      if (!current(run)) return;
      if (!permission.granted) {
        if (state.phase !== 'denied') { stopWatch(); emit('denied', null, permission.canAskAgain); }
      } else if (!enabled) {
        if (state.phase !== 'disabled') { stopWatch(); emit('disabled'); }
      } else if (state.phase === 'disabled' || state.phase === 'denied') {
        void start(false);
      }
    } catch {
      if (current(run)) { stopWatch(); emit('error'); }
    } finally { healthBusy = false; }
  }
  function startHealth() {
    if (healthTimer === null) healthTimer = clock.interval(() => { void checkHealth(); }, 4_000);
  }
  function stopHealth() {
    if (healthTimer !== null) clock.clearInterval(healthTimer);
    healthTimer = null;
  }
  return {
    getSnapshot: () => state,
    request() {
      if (disposed) return;
      wanted = true;
      if (!active) { emit('paused'); return; }
      startHealth();
      void start(true);
    },
    setActive(value: boolean) {
      if (disposed || active === value) return;
      active = value;
      if (!value) { stopHealth(); stopWatch(); if (wanted) emit('paused'); }
      else if (wanted) { startHealth(); void start(false); }
    },
    dispose() {
      disposed = true;
      wanted = false;
      active = false;
      stopHealth();
      stopWatch();
    },
  };
}
