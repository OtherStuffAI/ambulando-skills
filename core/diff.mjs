import { readFileSync } from 'node:fs';

function snapshot(file) {
  const bytes = readFileSync(file);
  try {
    const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return parseSnapshot(source);
  } catch {
    throw new Error(`Invalid UTF-8 JSON in ${file}`);
  }
}

// Normalize significant digits and decimal scale without expanding exponents.
function decimal(number) {
  const [base, exponent = '0'] = number.rawJSON.split(/e/i);
  const [whole, fraction = ''] = base.split('.');
  const digits = (whole.replace('-', '') + fraction).replace(/^0+/, '');
  if (!digits) return '0';
  const significant = digits.replace(/0+$/, '');
  const scale = BigInt(exponent) + BigInt(digits.length - significant.length - fraction.length);
  return (base.startsWith('-') ? '-' : '') + significant + 'e' + scale;
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && !JSON.isRawJSON(value);
}

export function diffFiles(oldFile, newFile) {
  return compare(snapshot(oldFile), snapshot(newFile));
}

export function parseSnapshot(source) {
  return JSON.parse(source, (_, value, context) =>
    typeof value === 'number' ? JSON.rawJSON(context.source) : value);
}

export function compare(oldValue, newValue) {
  const changes = [];
  function visit(path, before, after) {
    if (before === after) return;
    if (JSON.isRawJSON(before) && JSON.isRawJSON(after) && decimal(before) === decimal(after)) return;
    if (Array.isArray(before) && Array.isArray(after)) {
      for (let i = 0; i < Math.max(before.length, after.length); i++) {
        visit(path + '/' + i, before[i], after[i]);
      }
    } else if (record(before) && record(after)) {
      for (const key of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
        const token = key.replaceAll('~', '~0').replaceAll('/', '~1');
        visit(path + '/' + token, Object.hasOwn(before, key) ? before[key] : undefined,
          Object.hasOwn(after, key) ? after[key] : undefined);
      }
    } else {
      const op = before === undefined ? 'add' : after === undefined ? 'remove' : 'replace';
      changes.push({ op, path, before, after });
    }
  }
  visit('', oldValue, newValue);
  return { ok: true, changed: changes.length > 0, changes };
}

export function formatDiff({ changes }) {
  const show = value => value === undefined ? '<missing>' : JSON.stringify(value);
  return changes.map(({ op, path, before, after }) =>
    `${op} ${show(path)}  before: ${show(before)}  after: ${show(after)}`).join('\n') || 'No changes';
}
