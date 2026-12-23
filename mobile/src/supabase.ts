import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { createClient, processLock } from '@supabase/supabase-js';
import { createAdventureApi, parseSupabaseConfiguration } from './adventure-api';
import { createAdventureIdentity } from './adventure-auth';
import { createSignupVerification } from './signup-verification';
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

export const cloudAdventure: AdventureBackend = supabase && config ? {
  api: createAdventureApi(supabase),
  ...createAdventureIdentity(supabase.auth, {
    retryStore: { storage: AsyncStorage, namespace: config.namespace },
    verification: createSignupVerification(process.env.EXPO_PUBLIC_TURNSTILE_URL, randomUUID,
      () => AppState.currentState === 'active'),
  }),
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
