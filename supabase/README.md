# DuoQuest M3 development database

The confirmed development project received `migrations/20261213085753_adventure.sql` on December 13, 2026. This is the original `202612110001` SQL, renamed to match the version assigned by the hosted migration runner. Do not reapply it to a database that already has this schema.

## Verified development state

- Nine private tables have row-level security enabled. All five public RPCs require the authenticated role. The hosted Data API returned HTTP 401 for an inventory request without a session.
- Anonymous sign-ins were enabled for the development project on December 14, 2026. The standard Android build created one anonymous test user through the explicit start action. After process termination and an emulator restart, the app restored the inventory without signing up again. Hosted counts remained at one anonymous user and one session. The signed-in inventory and nearby event queries both returned empty results. The signed-out inventory request still returned 401.
- The practice build collected and equipped one item locally. The cloud inventory and receipts remained empty. Hosted writes, concurrent claims, token renewal after expiry, and physical device GPS still need verification.
- Review signup abuse controls and rate limits before wider distribution. Clearing application data can leave an anonymous account on the server without a way to recover it.
- The development profile has claims disabled and zero events. Keep it disabled until the event location, safe public access, reward pool and test scope have been reviewed.
- The security advisor flagged the five authenticated security-definer RPCs. These functions read and write private tables with an empty search path and check the caller through `duoquest_private.require_user()`. Direct client access to private tables is revoked. Review these privileged entry points again before enabling collection. Six private configuration and catalog tables intentionally have no client policies.

The 60 m range, positive accuracy up to 50 m and 30 s fix age are development values. The standard app rejects marked mock fixes. A coordinate injected into the Android emulator passed the search check and returned an empty list. Client-reported GPS alone cannot prove physical presence. Production event generation, drop probabilities and duplicate compensation remain open.

## Verification

### Read-only review on December 16–17, 2026

Run [adventure-access.sql](checks/adventure-access.sql) as the project owner in the SQL editor. It reports counts and effective privileges without returning player identifiers or locations. It does not call the game RPCs or change the database.

| Check | Development result |
|---|---|
| Private tables with RLS | 9 of 9 |
| Private schema, table, column or function grants to either client role | None detected |
| Executable adventure RPCs | 0 for `anon`, 5 for `authenticated` |
| Definer RPCs with an empty search path | 5 of 5 |
| Claims, regions, reward pools, events, receipts | Disabled, 0, 0, 0, 0 |
| Active forest slots | 6 |

The five hosted RPC bodies and the caller check matched the migration. The security advisor still flags privileged functions, three policies covering anonymous accounts, and disabled leaked-password protection. Six private tables have RLS without client policies. Review any grant change and keep the owner checks in each RPC. A guest who signs in receives the authenticated role. The public Auth check confirmed anonymous sign-ins and a signed-out inventory response of HTTP 401. The project's CAPTCHA setting and actual anonymous signup rate limit remain unverified. Review [Supabase's abuse prevention guidance](https://supabase.com/docs/guides/auth/auth-anonymous) before expanding access.

### Local forest rehearsal

The disposable PGlite suite creates six synthetic events, each with a single forest item of weight 1. It retries every claim, rejects an unowned preview item and restores the complete outfit in a fresh client. This fixture defines neither production odds nor a public test venue. Keep hosted collection disabled pending a reviewed venue, audience, test window, pool and explicit approval. Sequential retries do not verify concurrent hosted sessions.

### Running checks

Run `pnpm install --frozen-lockfile` and `pnpm test` here for an isolated PGlite database with emulated Auth. The tests use the mobile controller and RPC adapter with local test fixtures. They cover disabled claims, location gates, recovery after a lost response, duplicate rewards, equipment rollback, a fresh client and isolation between players. Fixtures never publish hosted events.

For a read-only hosted check, configure the public project URL and publishable key in the ignored `mobile/.env`, then run `node --env-file=.env scripts/check-adventure.mjs` from `mobile/`. The optional `--create-test-user` flag creates one anonymous account per invocation when enabled. It reads the empty inventory and requests nearby events at a synthetic coordinate without claiming anything. Signing out ends the local session and leaves the test account on the server.
