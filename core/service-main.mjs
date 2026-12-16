#!/usr/bin/env node
// Background entrypoint for the per-user Ambulando local service.
import './quiet-warnings.mjs';
import { ambulandoHome } from './service-paths.mjs';
import { startService } from './service.mjs';

const log = message => console.log(`${new Date().toISOString()} ${message}`);
try {
  const service = await startService({ home: ambulandoHome(), log });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => service.shutdown(signal));
  await service.closed;
  process.exit(0);
} catch (error) {
  log(`ambulando service failed: ${error.message}`);
  process.exit(error.code === 'ELOCKED' ? 75 : 1);
}
