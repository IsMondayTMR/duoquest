import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { createClient, processLock } from '@supabase/supabase-js';
import { AdventureApiError, createAdventureApi, parseSupabaseConfiguration } from './adventure-api';
import type { AdventureBackend } from './useAdventure';

const rawUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const rawKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const config = parseSupabaseConfiguration(rawUrl, rawKey);
export const supabaseConfiguration = Object.freeze({
  configured: config !== null,
  status: config ? 'configured' as const : rawUrl?.trim() || rawKey?.trim() ? 'invalid' as const : 'missing' as const,
  host: config?.host ?? null,
  namespace: config?.namespace ?? null,
});
export const supabase = config ? createClient(config.url, config.publishableKey, {
  auth: { storage: AsyncStorage, storageKey: `duoquest-auth-${config.namespace}`, autoRefreshToken: true,
    persistSession: true, detectSessionInUrl: false, lock: processLock },
}) : null;

export const cloudAdventure: AdventureBackend = supabase ? {
  api: createAdventureApi(supabase),
  cachedUser: getCachedAdventureUser,
  startUser: ensureAdventureUser,
  subscribe(changed) {
    const stop = subscribeSupabaseLifecycle();
    const auth = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || event === 'SIGNED_IN') changed(session?.user.id ?? null);
    });
    return () => {
      auth.data.subscription.unsubscribe();
      stop();
    };
  },
} : supabaseConfiguration.status === 'missing' ? 'missing' : 'invalid';

// Reading an existing session never creates an account or grants inventory.
export async function getCachedAdventureUser(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw new AdventureApiError('AUTH_ERROR');
    return data.session?.user.id ?? null;
  } catch { throw new AdventureApiError('AUTH_ERROR'); }
}

let pendingStart: Promise<string> | null = null;
// Call only after the user explicitly chooses to start cloud adventure.
export function ensureAdventureUser(): Promise<string> {
  if (!supabase) return Promise.reject(new AdventureApiError('CONFIG_REQUIRED'));
  if (pendingStart) return pendingStart;
  const client = supabase;
  const task = (async () => {
    try {
      const { data: cached, error: cachedError } = await client.auth.getSession();
      if (cachedError) throw new AdventureApiError('AUTH_ERROR');
      if (cached.session?.user.id) return cached.session.user.id;
      const { data, error } = await client.auth.signInAnonymously();
      if (error?.code === 'anonymous_provider_disabled') throw new AdventureApiError('ANONYMOUS_DISABLED');
      if (error || !data.user?.id || !data.session) throw new AdventureApiError('AUTH_UNAVAILABLE');
      return data.user.id;
    } catch (error) {
      throw error instanceof AdventureApiError ? error : new AdventureApiError('AUTH_UNAVAILABLE');
    }
  })();
  pendingStart = task;
  const clear = () => { if (pendingStart === task) pendingStart = null; };
  void task.then(clear, clear);
  return task;
}

let lifecycleUsers = 0;
let lifecycleSubscription: ReturnType<typeof AppState.addEventListener> | null = null;
export function subscribeSupabaseLifecycle(): () => void {
  if (!supabase) return () => {};
  const client = supabase;
  lifecycleUsers += 1;
  if (lifecycleUsers === 1) {
    if (AppState.currentState === 'active') void client.auth.startAutoRefresh();
    else void client.auth.stopAutoRefresh();
    lifecycleSubscription = AppState.addEventListener('change', state => {
      if (state === 'active') void client.auth.startAutoRefresh();
      else void client.auth.stopAutoRefresh();
    });
  }
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    lifecycleUsers -= 1;
    if (lifecycleUsers === 0) {
      lifecycleSubscription?.remove();
      lifecycleSubscription = null;
      void client.auth.stopAutoRefresh();
    }
  };
}
