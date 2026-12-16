#!/usr/bin/env node
// Installed as both `ambulando` and `ambulando-cli`. Routing lives in core/router.mjs.
import '../core/quiet-warnings.mjs';
import { main } from '../core/router.mjs';

process.exitCode = await main(process.argv.slice(2));
