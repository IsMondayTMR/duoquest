import type { LocationSnapshot } from './location-controller.ts';

export type MapStatus = 'loading' | 'ready' | 'error';
export type MapState = { attempt: number; status: MapStatus; message: string };
export type MapAction =
  | { type: 'retry' }
  | { type: 'ready'; attempt: number }
  | { type: 'error'; attempt: number; message: string };

export const initialMapState: MapState = {
  attempt: 0,
  status: 'loading',
  message: '',
};

// The spoken action changes as the same arrow requests, retries or recenters.
export function locationControl(location: LocationSnapshot, following: boolean) {
  const busy = location.phase === 'requesting' || location.phase === 'locating';
  const tracking = location.phase === 'ready' && !!location.fix && following;
  const label = busy ? '正在定位' :
    location.phase === 'denied' && !location.canAskAgain ? '打开应用设置' :
    location.phase === 'ready' ? (tracking ? '重新定位' : '回到当前位置') :
    location.phase === 'idle' ? '使用我的位置' : '重试定位';
  return { busy, tracking, label };
}

// Native callbacks from an unmounted map must not change a newer attempt.
export function mapReducer(state: MapState, action: MapAction): MapState {
  if (action.type === 'retry') {
    return { attempt: state.attempt + 1, status: 'loading', message: '' };
  }
  if (action.attempt !== state.attempt) return state;
  if (action.type === 'error') {
    return { ...state, status: 'error', message: action.message };
  }
  // A later map-loaded callback must not hide an error from the same native map.
  if (state.status !== 'loading') return state;
  return { ...state, status: 'ready', message: '' };
}

export function publicMapboxToken(value: string | undefined): string | null {
  const token = value?.trim();
  if (!token?.startsWith('pk.') || /REPLACE|YOUR_|placeholder/i.test(token)) {
    return null;
  }
  return token.length > 3 ? token : null;
}
