// Drop Node's one-line `node:sqlite` ExperimentalWarning, which otherwise lands on stderr for every
// command on Node 22/24 and pollutes agent tool output. Every other warning is emitted unchanged.
// Import this module first in an entrypoint, before anything loads node:sqlite.
const original = process.emitWarning;
process.emitWarning = function emitWarning(warning, ...rest) {
  const type = typeof rest[0] === 'string' ? rest[0] : rest[0]?.type;
  const message = typeof warning === 'string' ? warning : warning?.message;
  const name = typeof warning === 'object' ? warning?.name : type;
  if ((type === 'ExperimentalWarning' || name === 'ExperimentalWarning') && /\bSQLite\b/.test(message ?? '')) return;
  return original.call(this, warning, ...rest);
};
