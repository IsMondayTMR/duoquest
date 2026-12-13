// Read-only by default. --create-test-user makes one anonymous Auth account.
import { createClient } from '@supabase/supabase-js';
import { createAdventureApi, parseSupabaseConfiguration } from '../src/adventure-api.ts';

const config = parseSupabaseConfiguration(process.env.EXPO_PUBLIC_SUPABASE_URL,
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
if (!config) throw Error('Adventure configuration missing or invalid');
const client = createClient(config.url, config.publishableKey, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});
const settings = await fetch(config.url + '/auth/v1/settings', { headers: { apikey: config.publishableKey } });
if (!settings.ok) throw Error('Auth settings HTTP ' + settings.status);
const enabled = (await settings.json()).external?.anonymous_users === true;
console.log('Anonymous sign-ins enabled:', enabled);
const { error, status } = await client.rpc('get_adventure_state');
if (!error || ![401, 403].includes(status)) throw Error('Unexpected unauthenticated RPC response: ' + status);
console.log('Signed-out inventory access denied:', status);
if (process.argv.includes('--create-test-user')) {
  if (!enabled) throw Error('Anonymous sign-ins disabled. No test account created.');
  const { data, error: authError } = await client.auth.signInAnonymously();
  if (authError || !data.session) throw Error('Anonymous sign-in failed: ' + authError?.code);
  const api = createAdventureApi(client);
  const state = await api.getState();
  if (state.owned.length || state.claims.length || Object.values(state.wardrobe.equipped).some(Boolean)) {
    throw Error('Expected an empty wardrobe');
  }
  await api.listNearby([0, 0]); // Synthetic browsing query only, never a claim.
  await client.auth.signOut({ scope: 'local' });
  console.log('New anonymous account, empty inventory and nearby RPC verified.');
}
