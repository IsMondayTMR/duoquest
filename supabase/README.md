# DuoQuest M3 database draft

This directory contains work in progress for the exploration and collection milestone. No hosted Supabase project has been connected and no remote schema change has been applied.

`migrations/202612110001_adventure.sql` is a review draft, not a deployment instruction. It proposes private event/reward tables, personal claim receipts and owned equipment, plus authenticated RPCs for reading state, nearby events, claiming a chest and equipping owned pieces. Claims are disabled by default and no map events are published by this draft.

The example distance, accuracy and location age thresholds are development values, not finalized product rules. Server validation of client-reported GPS is not strong proof of physical presence. Event placement still requires a safe public area and access review. Duplicate-item compensation, production spawning and reward probabilities are not finalized.

The mobile cloud adapter, account/session flow and chest UI are not connected yet. A full hosted Auth/RPC test, project configuration, seed review and real-device validation are required before enabling collection.

`package.json` pins PGlite as an isolated database test dependency; it is not shipped inside the mobile application. Any test bootstrap emulates Supabase Auth locally and does not replace a real Supabase integration test.

Run the local schema smoke checks with `pnpm install --frozen-lockfile` and `pnpm test` in this directory. They verify migration execution, initially disabled claims, empty ownership, basic RPC access and owned-equipment checks. Concurrent requests, real Auth/JWT handling and hosted API behavior still require integration tests.
