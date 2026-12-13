# DuoQuest M3 development database

The confirmed development project received `migrations/20261213085753_adventure.sql` on December 13, 2026. This is the original `202612110001` SQL, renamed to match the version assigned by the hosted migration runner. Do not reapply it to a database that already has this schema.

## Verified development state

- Nine private tables have row-level security enabled. All five public RPCs require the authenticated role. The hosted Data API returned HTTP 401 for an inventory request without a session.
- Anonymous Auth sign-ins were disabled at verification time. No test user was created. Signed-in Data API access, concurrent requests, device session persistence and real GPS claims still need verification.
- The development profile has claims disabled and zero events. Keep it disabled until the event location, safe public access, reward pool and test scope have been reviewed.
- The security advisor flagged the five authenticated security-definer RPCs. These functions read and write private tables with an empty search path and check the caller through `duoquest_private.require_user()`. Direct client access to private tables is revoked. Review these privileged entry points again before enabling collection. Six private configuration and catalog tables intentionally have no client policies.

The 60 m range, positive accuracy up to 50 m and 30 s fix age are development values. The app rejects marked mock fixes. Client-reported GPS alone cannot prove physical presence. Production event generation, drop probabilities and duplicate compensation remain open.

## Verification

Run `pnpm install --frozen-lockfile` and `pnpm test` here for an isolated PGlite database with emulated Auth. The tests use the mobile controller and RPC adapter with local test fixtures. They cover disabled claims, location gates, recovery after a lost response, duplicate rewards, equipment rollback, a fresh client and isolation between players. Fixtures never publish hosted events.

For a read-only hosted check, configure the public project URL and publishable key in the ignored `mobile/.env`, then run `node --env-file=.env scripts/check-adventure.mjs` from `mobile/`. The optional `--create-test-user` flag creates one anonymous account per invocation when enabled. It reads the empty inventory and requests nearby events at a synthetic coordinate without claiming anything. Signing out ends the local session and leaves the test account on the server.
