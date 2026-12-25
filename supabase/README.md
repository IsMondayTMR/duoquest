# DuoQuest M3 development database

The confirmed development project received `migrations/20261213085753_adventure.sql` on December 13, 2026. This is the original `202612110001` SQL, renamed to match the version assigned by the hosted migration runner. Do not reapply it to a database that already has this schema.

The [pilot access migration](migrations/20261217195527_restrict_pilot_events.sql) has only been tested locally. It creates no invitations, publishes no events and leaves the global switch unchanged. The user chose local verification first. No field location has been chosen.

The [anonymous signup budget](migrations/20261222204056_anonymous_signup_budget.sql) is also local only. It has no preset limit. Installing its SQL leaves the Auth hook disconnected and does not change chest access.

## Verified development state

- On December 25, 2026, the development project resumed after a pause. The app's read-only check confirmed anonymous sign-in was enabled and signed-out inventory requests returned HTTP 401. The access and pilot checks confirmed the development profile, disabled claims, six forest slots and zero events or receipts. Only the original migration was installed. This check created no accounts and did not exercise signed-in writes.
- Nine private tables have row-level security enabled. All five public RPCs require the authenticated role. The hosted Data API returned HTTP 401 for an inventory request without a session.
- Anonymous sign-ins were enabled for the development project on December 14, 2026. The standard Android build created one anonymous test user through the explicit start action. After process termination and an emulator restart, the app restored the inventory without signing up again. Hosted counts remained at one anonymous user and one session. The signed-in inventory and nearby event queries both returned empty results. The signed-out inventory request still returned 401.
- The practice build collected and equipped one item locally. The cloud inventory and receipts remained empty. Hosted writes, concurrent claims, token renewal after expiry, and physical device GPS still need verification.
- Anonymous sign-ins are limited to 30 requests per IP address per hour on the development project. CAPTCHA is off. Clearing application data can leave an anonymous account on the server without a way to recover it.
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

The five hosted RPC bodies and the caller check matched the migration. The security advisor still flags privileged functions, three policies covering anonymous accounts, and disabled leaked-password protection. Six private tables have RLS without client policies. Review any grant change and keep the owner checks in each RPC. A guest who signs in receives the authenticated role. The public Auth check confirmed anonymous sign-ins and a signed-out inventory response of HTTP 401.

### Anonymous login review on December 17, 2026

The Supabase dashboard for the project configured in the app showed 30 anonymous sign-ins per hour per IP under Authentication → Rate Limits. The separate five-minute sign-in limit excludes anonymous users. Authentication → Attack Protection showed CAPTCHA disabled. These are observed development settings. No settings were changed and no load test was run.

The standard app distinguishes throttling and failed CAPTCHA checks using [Supabase Auth errors](https://supabase.com/docs/guides/auth/debugging/error-codes). It does not yet collect a CAPTCHA token. Before wider access, review [abuse prevention](https://supabase.com/docs/guides/auth/auth-anonymous) and test the chosen verification flow in the app before enabling enforcement. The login limit does not grant access to chests.

On December 18, the development client added a 60-second local pause after a throttled anonymous signup. The server still controls admission. Restoring an existing identity remains available and the client never retries signup on a timer. Tests use simulated SDK responses and do not intentionally exhaust a hosted quota.

### Local anonymous signup budget

The optional [Before User Created hook](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook) counts anonymous admissions across the project in fixed UTC hours. It reads the Auth server's boolean `user.is_anonymous` and ignores client metadata. It stores a limit, a window start and a count in one private row. It keeps no addresses, user IDs or request bodies. [Auth runs the hook before creating the account](https://github.com/supabase/auth/blob/v2.200.0/internal/api/anonymous.go#L26-L44), so a later failure can still consume a slot.

- A project owner can select a positive `duoquest_auth.signup_budget.hourly_limit` for row 1. The default `NULL` suspends counting and enforcement. Returning to a positive limit in the same hour retains previous admissions. No pilot limit has been chosen.
- The function locks the row before reading the clock. The first admission in a new hour resets the counter. Excess requests return [HTTP 429](https://supabase.com/docs/guides/auth/auth-hooks#error-handling) without incrementing it. The app's 60-second pause only paces manual retries.
- A few clients can exhaust the shared allowance. A burst spanning an hour boundary can use two allowances. Keep per-IP controls and review human verification before expanding access.
- Only the Auth service gets runtime access. It can read the counter and update the window and count. The [owner check](checks/signup-budget.sql) reports grants, the RLS flag and current usage. It cannot confirm policy behavior or Auth wiring. A missing row or broken policy can interrupt guest registration.

Before any hosted rollout, review any existing signup hook, the chosen limit, per-IP settings, recovery and CAPTCHA with the project owner. Connecting `pg-functions://postgres/duoquest_auth/before_user_created` in Auth is a separate step. Keep the schema out of the Data API. To remove enforcement, set the limit to `NULL`. If hook execution itself fails, disconnect the hook before changing its database objects. No hosted action was taken.

### Local Auth integration

Set `DUOQUEST_AUTH_BIN` to a trusted Supabase Auth executable and configure PostgreSQL as described [below](#local-multi-session-checks). Install the mobile dependencies. From the repository root run `node --test supabase/tests/signup.auth.mjs`. This test starts an isolated Auth service and PostgreSQL cluster on loopback. It applies only the signup migration alongside Auth's own schema and runs the mobile SDK in Node. The temporary database and credentials are discarded after the test.

On December 22, 2026, the test used [Auth v2.200.0](https://github.com/supabase/auth/releases/tag/v2.200.0) and PostgreSQL 17.12. On Windows we built the tagged source using Go 1.27.5 with CGO disabled. A local Go build overlay replaced the Unix-only `SO_REUSEPORT` callback in `cmd/serve_cmd.go` with an empty `net.ListenConfig{}` and removed the two unused imports. Auth and hook logic were unchanged.

The first guest enrolled with limits off. The next guest used the only test slot. Further registrations received 429, leaving two users and two sessions. An existing guest refreshed their session. Advancing the test window and device clock independently allowed a third guest only after manual retry. This check does not exercise the hosted gateway, an Android device or CAPTCHA.

### Local forest rehearsal

The disposable PGlite suite creates six synthetic events, each with a single forest item of weight 1. It retries every claim, rejects an unowned preview item and restores the complete outfit in a fresh client. This fixture defines neither production odds nor a public test venue. Keep hosted collection disabled pending a reviewed venue, audience, test window, pool and explicit approval. Sequential retries do not verify concurrent hosted sessions.

### Local pilot access

The local `duoquest_private` schema has ten tables with RLS, including `pilot_access`. The separate `duoquest_auth` schema contains one private counter with RLS. The five public RPC signatures are unchanged. The app has no direct grant on the access table and cannot enroll itself.

- Development events require the development profile, the global switch and an unexpired invitation for the exact user and event. A different profile cannot see or grant those events. The production profile only matches non-development events.
- Discovery returns the earlier of the event end and invitation expiry. A new claim locks the invitation and rechecks time after waiting. Revocation or expiry blocks new awards. An owner retry can still read its original receipt after revocation or shutdown.
- Both paths check the region, event window and mobile metadata. Discovery omits pools without an active reward. Settlement still checks the submitted fix and selects the reward on the server. Do not infer physical presence from the invitation.
- The client expires map markers and cards at the returned cutoff. An earlier revocation reaches the client on a fresh search or refused claim. A local PGlite test revokes one invitation after discovery, verifies that the rejected chest disappears and confirms a neighboring chest can still be claimed.

Run [pilot-events.sql](checks/pilot-events.sql) as the owner to inspect configuration on either schema version. The December 17 hosted result was development mode, collection off and zero active events. Counts can overlap. `scheduled` and `current_events` exclude configuration defects and ignore the global switch, invitations, GPS and venue safety. The review returns no identifiers or coordinates. Verify the intended reward IDs and slots against the app catalog before publishing. The local catalog check covers the seeded items.

### Local multi-session checks

With PostgreSQL 17 tools on PATH, run `node --test supabase/tests/concurrent.postgres.mjs` from the repository root. Alternatively, set `DUOQUEST_PG_BIN` to the directory containing `initdb`, `pg_ctl` and `psql`. Run as a user that can initialize a local cluster. The suite starts its own password-protected server on a loopback port in a new directory under `.cache`, checks the data directory, then stops the server and removes that temporary cluster. No application environment file or hosted connection string is required.

On December 22, five cases passed on local PostgreSQL 17.12. An observer confirmed that one connection was blocked by another before the first transaction committed.

| Overlapping requests | Result |
|---|---|
| Same user and event | One receipt, one owned item, the retry returns the original receipt |
| Two events with the same drop | Two receipts, one owned item with the original source |
| Revocation before a waiting claim | No receipt or item |
| Access cutoff reached while waiting | No receipt or item |
| Two anonymous signups requesting the final slot | One admission, one 429 and a single increment |

These checks use emulated Auth and direct database sessions. Hosted Supabase Auth, Data API concurrency and field testing require separate verification.

### Running checks

Run `pnpm install --frozen-lockfile` and `pnpm test` here for an isolated PGlite database with emulated Auth. The tests apply the migrations in order and use the mobile controller and RPC adapter with local test fixtures. They cover invitations, metadata, disabled claims, location gates, recovery after a lost response, duplicate rewards, equipment rollback, a fresh client and isolation between players. Fixtures never publish hosted events. The PostgreSQL multi-session suite runs separately.

For a read-only hosted check, configure the public project URL and publishable key in the ignored `mobile/.env`, then run `node --env-file=.env scripts/check-adventure.mjs` from `mobile/`. The optional `--create-test-user` flag creates one anonymous account per invocation when enabled. It reads the empty inventory and requests nearby events at a synthetic coordinate without claiming anything. Signing out ends the local session and leaves the test account on the server.
