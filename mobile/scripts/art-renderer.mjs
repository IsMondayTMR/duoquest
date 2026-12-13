import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

// Asset packaging only. The mobile app reads the checked-in PNGs directly.
const require = createRequire(import.meta.url);
const runtime = path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node');
const sharp = require(require.resolve('sharp', { paths: [import.meta.dirname, runtime] }));
export default sharp;
