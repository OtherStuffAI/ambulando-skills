// Ambulando Routines v6 canonical planner, validator, round-trip codec, and previewer.
// Pure functions: no I/O, no signing, no execution.
// Shared byte-exact canonical JSON & SHA-256 digest contract with NStack App Data v5
// (manifest v6), Mac AmbulandoCore/AmbulandoLocalAgent, and Android.
import { createHash, randomUUID } from 'node:crypto';
import { npubDecode } from './identity.mjs';

export const ROUTINES_APP_SLUG = 'ambulando';
export const ROUTINES_MANIFEST_VERSION = '6';
export const ROUTINES_MANIFEST_DIGEST = '687eda7ca74f4dc323fb5510400b199b7c4d39afc58ce043bd33050fa91e724c';
export const ROUTINES_AGENTS_MANIFEST_DIGEST = '2ab2003e2a4ec6eca74598be63bf9f889925e124aa3c52f420fb3e6860a163f9';
export const ROUTINES_SUPPORTED_STORAGE = Object.freeze({
  '6': ROUTINES_MANIFEST_DIGEST,
  '7': ROUTINES_AGENTS_MANIFEST_DIGEST,
  '8': '7f490205ddfcfd5a486dda6809de9a965a705f5113cb68ea0e4beefcdaf8dc09',
  '9': '3e9873ce354fb553d1c301665ec2d81e663a3fddb7ed1b9e2ef3022932b970b3',
  '11': 'ccc7be8e9782ec933a4e047f4276626a487ac36366bdb63eec60b44a1e974597',
  '12': '5ff384cad77cb3b36f48e786c79576457493bc6c93c8e97f73e742b4abac41eb',
});
export const EXPECTED_DATA_FIELD_TYPES = Object.freeze(['text', 'number', 'percentage', 'list']);
export const STEP_DATA_MAX_BYTES = 524_288;
export const ROUTINES_REQUIRED_TABLES = Object.freeze([
  'routines',
  'routine_versions',
  'routine_steps',
  'routine_triggers',
  'routine_editions',
  'routine_assignments',
  'routine_decisions',
]);

export const SUPPORTED_ACTION_KINDS = Object.freeze([
  'document',
  'html_artefact',
  'napplet',
  'file_data',
  'trigger_routine',
]);
export const SUPPORTED_STEP_KINDS = Object.freeze([
  'agent',
  'function',
  ...SUPPORTED_ACTION_KINDS,
]);
export const SUPPORTED_TRIGGER_KINDS = Object.freeze([
  'manual',
  'schedule',
  'nstack_event',
  'api',
  'routine',
]);
export const MISSED_SCHEDULE_POLICIES = Object.freeze([
  'catch_up_once',
  'skip',
  'catch_up_all',
]);
export const BINDING_FIELDS = Object.freeze(['result', 'data', 'files', 'dir']);

const LOWER_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ANY_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY_RE = /^[a-z][a-z0-9_]{0,63}$/;
const PERM_RE = /^[a-z][a-z0-9_.]{0,127}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const INT32_MAX = 2147483647;
const MAX_EDITION_BYTES = 65536;
const MAX_CONFIG_JSON_LEN = 32768;
const MAX_TRIGGER_CONFIG_JSON_LEN = 8192;
const MAX_IO_JSON_LEN = 16384;
const MAX_OPS = 100;

const KNOWN_STEP_CONFIG_KEYS = new Set([
  'agent',
  'prompt',
  'inputs',
  'provider',
  'action',
  'runtime',
  'sha256',
  'child_subject_id',
  'child_version_id',
  'expected_data',
]);
const KNOWN_SCHEDULE_KEYS = new Set(['timezone', 'weekdays', 'hour', 'minute', 'missed', 'runs']);

export class RoutinePlanError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'RoutinePlanError';
    this.code = code;
    Object.assign(this, extra);
  }
}

export function isLowercaseUuid(value) {
  return typeof value === 'string' && LOWER_UUID.test(value);
}

export function normalizeUuid(value, field) {
  if (typeof value !== 'string' || !ANY_UUID.test(value.trim())) {
    throw new RoutinePlanError('invalid_definition', `${field} must be a UUID`, { field });
  }
  return value.trim().toLowerCase();
}

export function isValidNpub(value) {
  if (typeof value !== 'string' || !value.startsWith('npub1')) return false;
  try {
    return npubDecode(value).length === 64;
  } catch {
    return false;
  }
}

export function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  if (tz === 'UTC') return true;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertValidText(value, limit, field) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || value.includes('\0')) {
    throw new RoutinePlanError('invalid_definition', `${field} must be a non-empty string (<= ${limit} chars, no NUL)`, { field });
  }
}

function distinct(items) {
  return new Set(items).size === items.length;
}

/**
 * Byte-exact sorted-key canonical JSON matching NStack `nativeCanonicalJson` and Swift `routineJSON`.
 * Preserves array order, omits object keys with value `undefined`, does not escape `/`.
 */
export function canonicalJson(value) {
  if (value === null) return 'null';
  const type = typeof value;
  if (type === 'boolean' || type === 'string') return JSON.stringify(value);
  if (type === 'number') {
    if (!Number.isFinite(value)) throw new RoutinePlanError('invalid_definition', 'non-finite number cannot be serialized');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(item => canonicalJson(item === undefined ? null : item)).join(',')}]`;
  }
  if (type === 'object') {
    const keys = Object.keys(value).filter(k => value[k] !== undefined).sort();
    return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  throw new RoutinePlanError('invalid_definition', `unsupported value type in canonical JSON: ${type}`);
}

export function sha256Hex(value) {
  return createHash('sha256').update(typeof value === 'string' ? value : Buffer.from(value)).digest('hex');
}

/** Native Flight Deck / Ambulando Routine reference tag. */
export function routineMention(routineId, name) {
  const id = normalizeUuid(routineId, 'routine_id');
  const label = String(name ?? 'Routine').replace(/[\[\]\r\n]/g, ' ').replace(/\s+/g, ' ').trim() || 'Routine';
  return `@[${label}](mention:routine:${id})`;
}

/** Extract unknown keys from a parsed config object so edit round-trips preserve them verbatim. */
function extractExtraKeys(obj, knownKeys) {
  const extra = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!knownKeys.has(k) && v !== undefined) extra[k] = structuredClone(v);
  }
  return extra;
}

function validateExpectedSchemaNode(node, path, depth = 0) {
  if (depth > 16 || !isPlainObject(node)) {
    throw new RoutinePlanError('invalid_definition', `${path}: schema node must be a bounded object (depth <= 16)`);
  }
  const allowedKeys = new Set([
    'type', 'properties', 'required', 'additionalProperties',
    'items', 'minItems', 'maxItems', 'minLength', 'maxLength', 'enum', 'minimum', 'maximum',
  ]);
  for (const k of Object.keys(node)) {
    if (!allowedKeys.has(k)) {
      throw new RoutinePlanError('invalid_definition', `${path}: unsupported schema keyword "${k}"`);
    }
  }
  const validTypes = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null']);
  if (!validTypes.has(node.type)) {
    throw new RoutinePlanError('invalid_definition', `${path}: schema type must be one of object, array, string, number, integer, boolean, null`);
  }
  const out = { type: node.type };
  if (node.type === 'object') {
    if (node.properties !== undefined) {
      if (!isPlainObject(node.properties)) throw new RoutinePlanError('invalid_definition', `${path}.properties must be an object`);
      out.properties = {};
      for (const [k, v] of Object.entries(node.properties)) {
        if (!k || k.includes('\0') || k.length > 128) throw new RoutinePlanError('invalid_definition', `${path}.properties: invalid key`);
        out.properties[k] = validateExpectedSchemaNode(v, `${path}.properties.${k}`, depth + 1);
      }
    }
    if (node.required !== undefined) {
      if (!Array.isArray(node.required) || !distinct(node.required) || !node.required.every(r => typeof r === 'string' && r.length > 0)) {
        throw new RoutinePlanError('invalid_definition', `${path}.required must be distinct non-empty strings`);
      }
      out.required = [...node.required];
    }
    if (node.additionalProperties !== undefined) {
      if (typeof node.additionalProperties !== 'boolean') {
        throw new RoutinePlanError('invalid_definition', `${path}.additionalProperties must be a boolean`);
      }
      out.additionalProperties = node.additionalProperties;
    }
  } else if (node.type === 'array') {
    if (node.items !== undefined) {
      out.items = validateExpectedSchemaNode(node.items, `${path}.items`, depth + 1);
    }
    if (node.minItems !== undefined) {
      if (!Number.isInteger(node.minItems) || node.minItems < 0) throw new RoutinePlanError('invalid_definition', `${path}.minItems must be >= 0`);
      out.minItems = node.minItems;
    }
    if (node.maxItems !== undefined) {
      if (!Number.isInteger(node.maxItems) || node.maxItems < 0) throw new RoutinePlanError('invalid_definition', `${path}.maxItems must be >= 0`);
      out.maxItems = node.maxItems;
    }
    if (out.minItems !== undefined && out.maxItems !== undefined && out.minItems > out.maxItems) {
      throw new RoutinePlanError('invalid_definition', `${path}: minItems cannot exceed maxItems`);
    }
  } else if (node.type === 'string') {
    if (node.minLength !== undefined) {
      if (!Number.isInteger(node.minLength) || node.minLength < 0) throw new RoutinePlanError('invalid_definition', `${path}.minLength must be >= 0`);
      out.minLength = node.minLength;
    }
    if (node.maxLength !== undefined) {
      if (!Number.isInteger(node.maxLength) || node.maxLength < 0) throw new RoutinePlanError('invalid_definition', `${path}.maxLength must be >= 0`);
      out.maxLength = node.maxLength;
    }
    if (out.minLength !== undefined && out.maxLength !== undefined && out.minLength > out.maxLength) {
      throw new RoutinePlanError('invalid_definition', `${path}: minLength cannot exceed maxLength`);
    }
    if (node.enum !== undefined) {
      if (!Array.isArray(node.enum) || !node.enum.length || !node.enum.every(v => typeof v === 'string')) {
        throw new RoutinePlanError('invalid_definition', `${path}.enum must be a non-empty array of strings`);
      }
      out.enum = [...node.enum];
    }
  } else if (node.type === 'number' || node.type === 'integer') {
    if (node.minimum !== undefined) {
      if (typeof node.minimum !== 'number' || !Number.isFinite(node.minimum)) throw new RoutinePlanError('invalid_definition', `${path}.minimum must be finite`);
      out.minimum = node.minimum;
    }
    if (node.maximum !== undefined) {
      if (typeof node.maximum !== 'number' || !Number.isFinite(node.maximum)) throw new RoutinePlanError('invalid_definition', `${path}.maximum must be finite`);
      out.maximum = node.maximum;
    }
    if (out.minimum !== undefined && out.maximum !== undefined && out.minimum > out.maximum) {
      throw new RoutinePlanError('invalid_definition', `${path}: minimum cannot exceed maximum`);
    }
  }
  return out;
}

export function deriveSchemaFromFields(fieldsList) {
  const properties = {};
  const required = [];
  for (const f of fieldsList) {
    if (f.type === 'text') properties[f.key] = { type: 'string' };
    else if (f.type === 'number') properties[f.key] = { type: 'number' };
    else if (f.type === 'percentage') properties[f.key] = { type: 'number', minimum: 0, maximum: 100 };
    else if (f.type === 'list') properties[f.key] = { type: 'array', items: { type: 'string' } };
    if (f.required !== false) required.push(f.key);
  }
  return { type: 'object', properties, ...(required.length ? { required } : {}) };
}

export function validateExpectedData(raw, stepKey) {
  if (raw === undefined || raw === null) return null;
  if (!isPlainObject(raw)) {
    throw new RoutinePlanError('invalid_definition', `step ${stepKey}: expected_data must be an object`, { step_key: stepKey });
  }
  const allowed = new Set(['version', 'mode', 'fields', 'schema', 'validate', 'max_repair_attempts', 'repair_attempts']);
  for (const k of Object.keys(raw)) {
    if (!allowed.has(k)) {
      throw new RoutinePlanError('invalid_definition', `step ${stepKey}: expected_data has unsupported key "${k}"`, { step_key: stepKey });
    }
  }
  if (raw.version !== undefined && raw.version !== 1) {
    throw new RoutinePlanError('invalid_definition', `step ${stepKey}: expected_data.version must be 1`, { step_key: stepKey });
  }
  const mode = raw.mode ?? (raw.fields !== undefined ? 'fields' : 'advanced');
  if (mode !== 'fields' && mode !== 'advanced') {
    throw new RoutinePlanError('invalid_definition', `step ${stepKey}: expected_data.mode must be "fields" or "advanced"`, { step_key: stepKey });
  }
  let normalizedFields;
  if (raw.fields !== undefined) {
    if (!Array.isArray(raw.fields) || raw.fields.length > 64) {
      throw new RoutinePlanError('invalid_definition', `step ${stepKey}: expected_data.fields must be an array (<= 64)`, { step_key: stepKey });
    }
    const seen = new Set();
    normalizedFields = raw.fields.map((f, idx) => {
      if (!isPlainObject(f)) throw new RoutinePlanError('invalid_definition', `step ${stepKey}: expected_data.fields[${idx}] must be an object`);
      if (typeof f.key !== 'string' || !KEY_RE.test(f.key) || seen.has(f.key)) {
        throw new RoutinePlanError('invalid_definition', `step ${stepKey}: expected_data.fields[${idx}].key must be a unique snake_case key`);
      }
      seen.add(f.key);
      if (!EXPECTED_DATA_FIELD_TYPES.includes(f.type)) {
        throw new RoutinePlanError('invalid_definition', `step ${stepKey}: expected_data.fields[${idx}].type must be one of ${EXPECTED_DATA_FIELD_TYPES.join(', ')}`);
      }
      if (f.label !== undefined && (typeof f.label !== 'string' || !f.label.trim() || f.label.length > 80 || f.label.includes('\0'))) {
        throw new RoutinePlanError('invalid_definition', `step ${stepKey}: expected_data.fields[${idx}].label must be 1..80 chars`);
      }
      if (f.required !== undefined && typeof f.required !== 'boolean') {
        throw new RoutinePlanError('invalid_definition', `step ${stepKey}: expected_data.fields[${idx}].required must be a boolean`);
      }
      return {
        key: f.key,
        ...(f.label !== undefined ? { label: f.label } : {}),
        type: f.type,
        ...(f.required !== undefined ? { required: f.required } : {}),
      };
    });
  }
  if (mode === 'fields' && (!normalizedFields || normalizedFields.length === 0)) {
    throw new RoutinePlanError('invalid_definition', `step ${stepKey}: expected_data.fields must be non-empty in fields mode`, { step_key: stepKey });
  }
  let normalizedSchema;
  if (raw.schema !== undefined) {
    normalizedSchema = validateExpectedSchemaNode(raw.schema, `step.${stepKey}.expected_data.schema`);
  } else if (mode === 'advanced') {
    throw new RoutinePlanError('invalid_definition', `step ${stepKey}: expected_data.schema is required in advanced mode`, { step_key: stepKey });
  }
  if (raw.validate !== undefined && typeof raw.validate !== 'boolean') {
    throw new RoutinePlanError('invalid_definition', `step ${stepKey}: expected_data.validate must be a boolean`, { step_key: stepKey });
  }
  const repairRaw = raw.max_repair_attempts !== undefined ? raw.max_repair_attempts : raw.repair_attempts;
  if (raw.max_repair_attempts !== undefined && raw.repair_attempts !== undefined && raw.max_repair_attempts !== raw.repair_attempts) {
    throw new RoutinePlanError('invalid_definition', `step ${stepKey}: conflicting max_repair_attempts and repair_attempts`, { step_key: stepKey });
  }
  if (repairRaw !== undefined && (typeof repairRaw !== 'number' || !Number.isInteger(repairRaw) || repairRaw < 0 || repairRaw > 1)) {
    throw new RoutinePlanError('invalid_definition', `step ${stepKey}: expected_data.max_repair_attempts must be 0 or 1`, { step_key: stepKey });
  }
  return {
    ...(raw.version !== undefined ? { version: raw.version } : {}),
    mode,
    ...(normalizedFields !== undefined ? { fields: normalizedFields } : {}),
    ...(normalizedSchema !== undefined ? { schema: normalizedSchema } : {}),
    ...(raw.validate !== undefined ? { validate: raw.validate } : {}),
    ...(raw.max_repair_attempts !== undefined ? { max_repair_attempts: raw.max_repair_attempts } : {}),
    ...(raw.max_repair_attempts === undefined && raw.repair_attempts !== undefined ? { repair_attempts: raw.repair_attempts } : {}),
  };
}

function validateSchedule(schedule, extraConfig = {}) {
  if (!isPlainObject(schedule)) throw new RoutinePlanError('invalid_definition', 'schedule must be an object', { field: 'schedule' });
  const timezone = schedule.timezone;
  if (!isValidTimeZone(timezone)) {
    throw new RoutinePlanError('invalid_definition', `invalid schedule timezone: ${timezone}`, { field: 'schedule.timezone' });
  }
  const weekdays = schedule.weekdays;
  if (!Array.isArray(weekdays) || weekdays.length === 0) {
    throw new RoutinePlanError('invalid_definition', 'schedule.weekdays must be a non-empty array of ISO weekdays (1..7)', { field: 'schedule.weekdays' });
  }
  for (let i = 0; i < weekdays.length; i++) {
    const d = weekdays[i];
    if (!Number.isInteger(d) || d < 1 || d > 7) {
      throw new RoutinePlanError('invalid_definition', 'schedule.weekdays values must be integers 1..7 (Monday=1)', { field: 'schedule.weekdays' });
    }
    if (i > 0 && d <= weekdays[i - 1]) {
      throw new RoutinePlanError('invalid_definition', 'schedule.weekdays must be strictly ascending without duplicates', { field: 'schedule.weekdays' });
    }
  }
  const { hour, minute } = schedule;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new RoutinePlanError('invalid_definition', 'schedule.hour must be 0..23', { field: 'schedule.hour' });
  }
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
    throw new RoutinePlanError('invalid_definition', 'schedule.minute must be 0..59', { field: 'schedule.minute' });
  }
  const missed = schedule.missed ?? 'catch_up_once';
  if (!MISSED_SCHEDULE_POLICIES.includes(missed)) {
    throw new RoutinePlanError('invalid_definition', `invalid schedule.missed policy: ${missed}`, { field: 'schedule.missed' });
  }
  const runs = schedule.runs ?? 1;
  if (!Number.isInteger(runs) || runs < 1 || runs > INT32_MAX) {
    throw new RoutinePlanError('invalid_definition', 'schedule.runs must be a positive 32-bit integer', { field: 'schedule.runs' });
  }
  const mergedExtra = { ...extraConfig, ...extractExtraKeys(schedule, KNOWN_SCHEDULE_KEYS) };
  const normalized = { timezone, weekdays: [...weekdays], hour, minute, missed, runs };
  const configObj = { ...mergedExtra, ...normalized };
  const configJson = canonicalJson(configObj);
  if (configJson.length > MAX_TRIGGER_CONFIG_JSON_LEN) {
    throw new RoutinePlanError('invalid_definition', 'schedule config_json exceeds 8192 characters', { field: 'schedule' });
  }
  return { schedule: normalized, extraConfig: mergedExtra, configJson };
}

function validateAction(action, step) {
  if (!isPlainObject(action)) throw new RoutinePlanError('invalid_definition', `step ${step.key}: action must be an object`);
  if (!SUPPORTED_ACTION_KINDS.includes(action.kind)) {
    throw new RoutinePlanError('unsupported_step_kind', `step ${step.key}: unsupported action kind "${action.kind}"`, { step_key: step.key });
  }
  if (step.functionSource !== null) {
    throw new RoutinePlanError('invalid_definition', `step ${step.key}: action step cannot carry function_source`);
  }
  const expectedPermission = action.kind === 'trigger_routine' ? 'routine.invoke' : `${action.kind}.read`;
  if (step.permissions.length !== 1 || step.permissions[0] !== expectedPermission) {
    throw new RoutinePlanError('invalid_definition', `step ${step.key}: action "${action.kind}" requires exact permission ["${expectedPermission}"]`);
  }
  if (!isLowercaseUuid(action.target)) {
    throw new RoutinePlanError('invalid_definition', `step ${step.key}: action.target must be a lowercase UUID`);
  }
  if (!Number.isInteger(action.revision) || action.revision < 1 || action.revision > INT32_MAX) {
    throw new RoutinePlanError('invalid_definition', `step ${step.key}: action.revision must be a positive integer`);
  }
  if (action.whenTrue !== undefined && action.whenTrue !== null) {
    if (typeof action.whenTrue !== 'string' || !Object.hasOwn(step.inputs, action.whenTrue)) {
      throw new RoutinePlanError('invalid_mapping', `step ${step.key}: action.whenTrue must name an entry in step.inputs`);
    }
  }
  if (action.kind === 'trigger_routine') {
    if (!isLowercaseUuid(action.edition) || typeof action.digest !== 'string' || !SHA256_RE.test(action.digest)) {
      throw new RoutinePlanError('invalid_definition', `step ${step.key}: trigger_routine requires lowercase UUID edition and 64-hex digest`);
    }
  } else if (action.edition !== undefined && action.edition !== null || action.digest !== undefined && action.digest !== null) {
    throw new RoutinePlanError('invalid_definition', `step ${step.key}: only trigger_routine may set edition or digest`);
  }
  return {
    kind: action.kind,
    target: action.target,
    revision: action.revision,
    ...(action.edition != null ? { edition: action.edition } : {}),
    ...(action.digest != null ? { digest: action.digest } : {}),
    ...(action.whenTrue != null ? { whenTrue: action.whenTrue } : {}),
  };
}

function validateMapping(mapping, routineInputs, allowedSteps, label) {
  if (!isPlainObject(mapping)) {
    throw new RoutinePlanError('invalid_mapping', `${label} must be an object mapping variable names to bindings`);
  }
  const inputSet = new Set(routineInputs);
  for (const [varName, token] of Object.entries(mapping)) {
    if (!KEY_RE.test(varName)) {
      throw new RoutinePlanError('invalid_mapping', `${label}.${varName}: invalid variable key`, { field: `${label}.${varName}` });
    }
    if (typeof token !== 'string') {
      throw new RoutinePlanError('invalid_mapping', `${label}.${varName}: binding must be a string`, { field: `${label}.${varName}` });
    }
    const parts = token.split('.');
    if (parts.length !== 2) {
      throw new RoutinePlanError('invalid_mapping', `${label}.${varName}: binding "${token}" must be "<source>.<field>"`, { field: `${label}.${varName}` });
    }
    const [source, field] = parts;
    if (source === 'input') {
      if (!inputSet.has(field)) {
        throw new RoutinePlanError('invalid_mapping', `${label}.${varName}: unknown routine input "${field}"`, { field: `${label}.${varName}` });
      }
    } else if (allowedSteps.has(source)) {
      if (!BINDING_FIELDS.includes(field)) {
        throw new RoutinePlanError('invalid_mapping', `${label}.${varName}: unsupported step field "${field}" (allowed: ${BINDING_FIELDS.join(', ')})`, { field: `${label}.${varName}` });
      }
    } else {
      throw new RoutinePlanError('invalid_mapping', `${label}.${varName}: upstream step "${source}" is not in depends_on`, { field: `${label}.${varName}`, missing_dependency: source });
    }
  }
}

/**
 * Read routine-level `inputs`/`outputs`, accepting either the structured value or the
 * canonical v6 `<name>_json` string so a pasted edition payload never loses fields.
 */
function ioField(input, name, fallback) {
  const structured = input[name];
  const raw = input[`${name}_json`];
  if (raw === undefined || raw === null) return structured ?? fallback;
  if (typeof raw !== 'string') {
    throw new RoutinePlanError('invalid_definition', `${name}_json must be a JSON string`, { field: `${name}_json` });
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new RoutinePlanError('invalid_definition', `${name}_json is invalid JSON`, { field: `${name}_json` });
  }
  if (structured !== undefined && structured !== null && canonicalJson(structured) !== canonicalJson(parsed)) {
    throw new RoutinePlanError('invalid_definition', `${name} and ${name}_json disagree; pass only one`, { field: name });
  }
  return parsed;
}

/**
 * Normalize an incoming draft (from CLI JSON input or reconstructed from NStack rows)
 * into a validated, canonical v6 RoutinePlan.
 *
 * Accepts either camelCase/short keys (`key`, `dependencies`, `device`, `functionSource`)
 * or canonical v6 row keys (`step_key`, `depends_on`, `assigned_device_id`, `function_source`).
 */
export function buildRoutinePlan(input, {
  channel,
  defaultAgent = null,
  proposed = true,
  routineId = null,
  versionId = null,
  versionNo = null,
} = {}) {
  if (!isPlainObject(input)) throw new RoutinePlanError('invalid_definition', 'routine draft must be a JSON object');
  const channelId = normalizeUuid(channel ?? input.channel ?? input.channel_id, 'channel');

  let base = null;
  if (input.base !== undefined && input.base !== null) {
    if (!isPlainObject(input.base)) throw new RoutinePlanError('stale_version', 'base must be an object');
    const bRoutine = normalizeUuid(input.base.routine, 'base.routine');
    const bVersion = normalizeUuid(input.base.version, 'base.version');
    const bNumber = input.base.number;
    if (!Number.isInteger(bNumber) || bNumber < 1 || bNumber >= INT32_MAX) {
      throw new RoutinePlanError('stale_version', 'base.number must be a positive 32-bit integer < 2147483647');
    }
    base = { routine: bRoutine, version: bVersion, number: bNumber };
  }

  const name = input.name;
  const summary = input.summary ?? input.description ?? '';
  assertValidText(name, 200, 'name');
  assertValidText(summary, 4000, 'summary');
  const device = normalizeUuid(input.device ?? input.assigned_device_id, 'device');

  const routineInputs = ioField(input, 'inputs', []);
  if (!Array.isArray(routineInputs) || !distinct(routineInputs) || !routineInputs.every(k => typeof k === 'string' && KEY_RE.test(k))) {
    throw new RoutinePlanError('invalid_definition', 'inputs must be an array of distinct snake_case keys', { field: 'inputs' });
  }
  const routineOutputs = ioField(input, 'outputs', {});
  if (!isPlainObject(routineOutputs)) {
    throw new RoutinePlanError('invalid_definition', 'outputs must be an object', { field: 'outputs' });
  }
  const inputsJson = canonicalJson(routineInputs);
  const outputsJson = canonicalJson(routineOutputs);
  if (inputsJson.length > MAX_IO_JSON_LEN) throw new RoutinePlanError('invalid_definition', 'inputs_json exceeds 16384 characters');
  if (outputsJson.length > MAX_IO_JSON_LEN) throw new RoutinePlanError('invalid_definition', 'outputs_json exceeds 16384 characters');

  if (!Array.isArray(input.steps) || input.steps.length < 1 || input.steps.length > 96) {
    throw new RoutinePlanError('invalid_definition', 'steps must contain between 1 and 96 steps', { field: 'steps' });
  }

  const normalizedSteps = input.steps.map((raw, idx) => {
    if (!isPlainObject(raw)) throw new RoutinePlanError('invalid_definition', `steps[${idx}] must be an object`);
    const key = raw.step_key ?? raw.key;
    const title = raw.title;
    if (typeof key !== 'string' || !KEY_RE.test(key) || key === 'input') {
      throw new RoutinePlanError('invalid_definition', `steps[${idx}]: invalid step key "${key}"`, { field: `steps[${idx}].key` });
    }
    assertValidText(title, 200, `steps[${idx}].title`);

    // Parse raw config_json if supplied alongside structured fields
    let parsedConfig = {};
    if (raw.config_json !== undefined) {
      if (typeof raw.config_json !== 'string') throw new RoutinePlanError('invalid_definition', `step ${key}: config_json must be a JSON string`);
      try {
        parsedConfig = JSON.parse(raw.config_json);
      } catch {
        throw new RoutinePlanError('invalid_definition', `step ${key}: config_json is not valid JSON`);
      }
      if (!isPlainObject(parsedConfig)) throw new RoutinePlanError('invalid_definition', `step ${key}: config_json must decode to an object`);
    }
    const extraConfig = {
      ...extractExtraKeys(parsedConfig, KNOWN_STEP_CONFIG_KEYS),
      ...(isPlainObject(raw.extra_config) ? structuredClone(raw.extra_config) : {}),
    };

    const actionRaw = raw.action !== undefined ? raw.action : (parsedConfig.action ?? null);
    const functionSourceRaw = raw.function_source !== undefined
      ? raw.function_source
      : (raw.functionSource !== undefined ? raw.functionSource : null);
    const functionSource = functionSourceRaw === '' || functionSourceRaw === undefined ? null : functionSourceRaw;

    const declaredKind = raw.kind ?? (actionRaw ? actionRaw.kind : (functionSource !== null ? 'function' : 'agent'));
    if (!SUPPORTED_STEP_KINDS.includes(declaredKind)) {
      throw new RoutinePlanError('unsupported_step_kind', `step ${key}: unsupported step kind "${declaredKind}"`, { step_key: key, kind: declaredKind });
    }
    if (declaredKind === 'function' && (typeof functionSource !== 'string' || !functionSource.trim() || functionSource.length > 32768)) {
      throw new RoutinePlanError('invalid_definition', `step ${key}: function step requires non-empty function_source (<= 32768 chars)`);
    }
    if (declaredKind !== 'function' && functionSource !== null) {
      throw new RoutinePlanError('invalid_definition', `step ${key}: non-function step must not carry function_source`);
    }
    if (SUPPORTED_ACTION_KINDS.includes(declaredKind) && (!actionRaw || actionRaw.kind !== declaredKind)) {
      throw new RoutinePlanError('invalid_definition', `step ${key}: action step "${declaredKind}" requires matching action object`);
    }
    if (!SUPPORTED_ACTION_KINDS.includes(declaredKind) && actionRaw) {
      throw new RoutinePlanError('invalid_definition', `step ${key}: kind "${declaredKind}" cannot carry action`);
    }

    const agent = raw.agent ?? parsedConfig.agent ?? defaultAgent;
    if (!isValidNpub(agent)) {
      throw new RoutinePlanError('invalid_definition', `step ${key}: valid agent npub is required`, { step_key: key, field: 'agent' });
    }
    const prompt = raw.prompt !== undefined ? raw.prompt : parsedConfig.prompt;
    assertValidText(prompt, 32768, `step ${key}.prompt`);

    const deps = raw.depends_on ?? raw.dependencies ?? [];
    if (!Array.isArray(deps) || !deps.every(d => typeof d === 'string') || !distinct(deps)) {
      throw new RoutinePlanError('invalid_dependency', `step ${key}: depends_on must be an array of distinct step keys`, { step_key: key });
    }
    const permissions = raw.permissions ?? [];
    if (!Array.isArray(permissions) || !distinct(permissions) || !permissions.every(p => typeof p === 'string' && PERM_RE.test(p))) {
      throw new RoutinePlanError('invalid_definition', `step ${key}: invalid permissions`, { step_key: key });
    }

    const stepInputs = raw.inputs !== undefined ? raw.inputs : (parsedConfig.inputs ?? {});
    if (!isPlainObject(stepInputs)) {
      throw new RoutinePlanError('invalid_mapping', `step ${key}: inputs must be an object`, { step_key: key });
    }

    const provider = raw.provider !== undefined ? raw.provider : (parsedConfig.provider ?? null);
    if (provider !== null) {
      if (provider !== 'apple_on_device' || permissions.length > 0 || actionRaw !== null || functionSource !== null) {
        throw new RoutinePlanError('invalid_definition', `step ${key}: provider "${provider}" is invalid or incompatible with permissions/action/function`);
      }
    }

    const expectedDataRaw = raw.expected_data !== undefined ? raw.expected_data : (parsedConfig.expected_data ?? null);
    const expectedData = validateExpectedData(expectedDataRaw, key);
    if (expectedData !== null) {
      if (declaredKind !== 'agent') {
        throw new RoutinePlanError('invalid_definition', `step ${key}: expected_data is only supported on agent steps`, { step_key: key });
      }
      if (provider === 'apple_on_device') {
        throw new RoutinePlanError('invalid_definition', `step ${key}: expected_data requires a CLI-capable agent and cannot use apple_on_device`, { step_key: key });
      }
    }

    const step = {
      key,
      title,
      kind: declaredKind,
      agent,
      prompt,
      dependencies: [...deps],
      permissions: [...permissions],
      inputs: { ...stepInputs },
      provider,
      action: null,
      functionSource,
      expectedData,
      extraConfig,
    };
    if (actionRaw !== null) step.action = validateAction(actionRaw, step);
    return step;
  });

  if (!distinct(normalizedSteps.map(s => s.key))) {
    throw new RoutinePlanError('invalid_definition', 'duplicate step_key in routine');
  }

  // Topological sort (stable declaration order, matching RoutinePlan.swift) + dependency/mapping checks
  const done = new Set();
  const order = [];
  const stepMap = new Map(normalizedSteps.map(s => [s.key, s]));
  for (const step of normalizedSteps) {
    for (const dep of step.dependencies) {
      if (dep === step.key) {
        throw new RoutinePlanError('invalid_dependency', `step "${step.key}" cannot depend on itself`, { step_key: step.key });
      }
      if (!stepMap.has(dep)) {
        throw new RoutinePlanError('invalid_dependency', `step "${step.key}" depends on unknown step "${dep}"`, { step_key: step.key, missing_dependency: dep });
      }
    }
  }
  while (order.length < normalizedSteps.length) {
    const next = normalizedSteps.find(s => !done.has(s.key) && s.dependencies.every(d => done.has(d)));
    if (!next) {
      const remaining = normalizedSteps.filter(s => !done.has(s.key)).map(s => s.key);
      throw new RoutinePlanError('invalid_dependency', `dependency cycle detected among steps: ${remaining.join(', ')}`, { cycle: remaining });
    }
    validateMapping(next.inputs, routineInputs, new Set(next.dependencies), `step.${next.key}.inputs`);
    done.add(next.key);
    order.push(next);
  }
  validateMapping(routineOutputs, routineInputs, done, 'outputs');

  // Triggers: always manual + optional schedule + optional extra triggers, preserving unknown config keys
  let manualExtraConfig = isPlainObject(input.manual_extra_config) ? structuredClone(input.manual_extra_config) : {};
  let scheduleResult = null;
  const extraTriggers = [];
  const seenTriggerKinds = new Set();

  if (input.schedule !== undefined && input.schedule !== null) {
    scheduleResult = validateSchedule(input.schedule, isPlainObject(input.schedule_extra_config) ? input.schedule_extra_config : {});
    seenTriggerKinds.add('schedule');
  }

  if (Array.isArray(input.triggers)) {
    for (const trig of input.triggers) {
      if (!isPlainObject(trig)) throw new RoutinePlanError('invalid_definition', 'trigger must be an object');
      const kind = trig.kind;
      if (!SUPPORTED_TRIGGER_KINDS.includes(kind)) {
        throw new RoutinePlanError('unsupported_trigger_kind', `unsupported trigger kind "${kind}"`, { kind });
      }
      let parsed = {};
      if (trig.config_json !== undefined) {
        if (typeof trig.config_json !== 'string') throw new RoutinePlanError('invalid_definition', `trigger ${kind}: config_json must be a string`);
        try { parsed = JSON.parse(trig.config_json); } catch { throw new RoutinePlanError('invalid_definition', `trigger ${kind}: invalid config_json`); }
        if (!isPlainObject(parsed)) throw new RoutinePlanError('invalid_definition', `trigger ${kind}: config_json must decode to an object`);
      }
      if (kind === 'manual') {
        if (seenTriggerKinds.has('manual')) throw new RoutinePlanError('invalid_definition', 'duplicate manual trigger');
        seenTriggerKinds.add('manual');
        manualExtraConfig = { ...parsed, ...manualExtraConfig };
        continue;
      }
      if (kind === 'schedule') {
        if (seenTriggerKinds.has('schedule')) {
          if (input.schedule === undefined || input.schedule === null) throw new RoutinePlanError('invalid_definition', 'duplicate schedule trigger');
          // Explicit `input.schedule` overrides trigger entry while preserving unknown keys from the trigger's config_json
          const preserved = extractExtraKeys(parsed, KNOWN_SCHEDULE_KEYS);
          scheduleResult = validateSchedule(input.schedule, { ...preserved, ...(isPlainObject(input.schedule_extra_config) ? input.schedule_extra_config : {}) });
          continue;
        }
        seenTriggerKinds.add('schedule');
        scheduleResult = validateSchedule(parsed);
        continue;
      }
      if (seenTriggerKinds.has(kind)) throw new RoutinePlanError('invalid_definition', `duplicate trigger kind "${kind}"`);
      seenTriggerKinds.add(kind);
      const sourceField = kind === 'api' ? 'actor_id' : 'subject_id';
      const source = trig.source ?? parsed[sourceField];
      const version = trig.version ?? parsed.version_id ?? null;
      if (!isLowercaseUuid(source)) {
        throw new RoutinePlanError('invalid_definition', `trigger ${kind}: ${sourceField} must be a lowercase UUID`);
      }
      if (kind === 'nstack_event') {
        if (!isLowercaseUuid(version)) throw new RoutinePlanError('invalid_definition', 'nstack_event trigger requires lowercase UUID version_id');
        if (routineInputs.length > 0) throw new RoutinePlanError('invalid_definition', 'nstack_event trigger requires empty routine inputs');
      } else if (version !== null) {
        throw new RoutinePlanError('invalid_definition', `trigger ${kind} must not specify version_id`);
      }
      const extraTrigKeys = extractExtraKeys(parsed, new Set([sourceField, 'version_id']));
      const cfg = {
        ...extraTrigKeys,
        [sourceField]: source,
        ...(version !== null ? { version_id: version } : {}),
      };
      const cfgJson = canonicalJson(cfg);
      if (cfgJson.length > MAX_TRIGGER_CONFIG_JSON_LEN) {
        throw new RoutinePlanError('invalid_definition', `trigger ${kind}: config_json exceeds 8192 characters`);
      }
      extraTriggers.push({
        trigger_key: trig.trigger_key ?? kind,
        kind,
        source,
        version,
        extraConfig: extraTrigKeys,
        config_json: cfgJson,
      });
    }
  }

  const manualConfigJson = canonicalJson(manualExtraConfig);
  if (manualConfigJson.length > MAX_TRIGGER_CONFIG_JSON_LEN) {
    throw new RoutinePlanError('invalid_definition', 'manual trigger config_json exceeds 8192 characters');
  }

  const triggers = [
    { trigger_key: 'manual', kind: 'manual', config_json: manualConfigJson },
    ...(scheduleResult ? [{ trigger_key: 'schedule', kind: 'schedule', config_json: scheduleResult.configJson }] : []),
    ...extraTriggers.map(t => ({ trigger_key: t.trigger_key, kind: t.kind, config_json: t.config_json })),
  ];

  const allPermissions = [...new Set(order.flatMap(s => s.permissions))].sort();
  if (allPermissions.length > 100) {
    throw new RoutinePlanError('invalid_definition', 'total distinct permissions cannot exceed 100');
  }

  const routine = routineId ? normalizeUuid(routineId, 'routine_id') : (base?.routine ?? randomUUID().toLowerCase());
  const version = versionId ? normalizeUuid(versionId, 'version_id') : randomUUID().toLowerCase();
  const number = versionNo ?? ((base?.number ?? 0) + 1);
  if (!Number.isInteger(number) || number < 1 || number > INT32_MAX) {
    throw new RoutinePlanError('invalid_definition', 'version_no must be 1..2147483647');
  }

  const payloadSteps = normalizedSteps.map(step => {
    const configObj = {
      ...step.extraConfig,
      agent: step.agent,
      prompt: step.prompt,
      inputs: step.inputs,
    };
    if (step.functionSource !== null) {
      configObj.runtime = 'fx-v1';
      configObj.sha256 = sha256Hex(step.functionSource);
    }
    if (step.provider !== null) configObj.provider = step.provider;
    if (step.expectedData !== null) configObj.expected_data = step.expectedData;
    if (step.action !== null) {
      configObj.action = step.action;
      if (step.action.kind === 'trigger_routine') {
        configObj.child_subject_id = step.action.target;
        configObj.child_version_id = step.action.edition;
      }
    }
    const configJson = canonicalJson(configObj);
    if (configJson.length > MAX_CONFIG_JSON_LEN) {
      throw new RoutinePlanError('invalid_definition', `step ${step.key}: config_json exceeds 32768 characters`);
    }
    return {
      step_key: step.key,
      title: step.title,
      kind: step.kind,
      depends_on: step.dependencies,
      permissions: step.permissions,
      config_json: configJson,
      function_source: step.functionSource ?? '',
    };
  });

  const maxConcurrentRuns = scheduleResult?.schedule.runs ?? (Number.isInteger(input.max_concurrent_runs) ? input.max_concurrent_runs : 1);
  const missedSchedule = scheduleResult?.schedule.missed ?? (MISSED_SCHEDULE_POLICIES.includes(input.missed_schedule) ? input.missed_schedule : 'catch_up_once');

  const payload = {
    routine_id: routine,
    version_id: version,
    version_no: number,
    assigned_device_id: device,
    name,
    summary,
    inputs_json: inputsJson,
    outputs_json: outputsJson,
    permissions: allPermissions,
    max_concurrent_runs: maxConcurrentRuns,
    missed_schedule: missedSchedule,
    steps: payloadSteps,
    triggers,
  };

  const payloadCanonical = canonicalJson(payload);
  if (Buffer.byteLength(payloadCanonical, 'utf8') > MAX_EDITION_BYTES) {
    throw new RoutinePlanError('invalid_definition', 'canonical edition payload exceeds 65536 bytes');
  }

  const definitionSha256 = sha256Hex(payloadCanonical);
  const permissionGrants = [...normalizedSteps]
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(s => ({ step_key: s.key, permissions: [...s.permissions].sort() }));
  const permissionsSha256 = sha256Hex(canonicalJson(permissionGrants));

  return {
    routine,
    version,
    number,
    channel: channelId,
    proposed: Boolean(proposed),
    base,
    name,
    summary,
    device,
    inputs: [...routineInputs],
    outputs: { ...routineOutputs },
    schedule: scheduleResult?.schedule ?? null,
    steps: normalizedSteps,
    order,
    triggers,
    permissions: allPermissions,
    payload,
    payloadCanonical,
    definitionSha256,
    permissionsSha256,
    mention: routineMention(routine, name),
  };
}

/** True when `value` is a complete canonical v6 edition payload (as printed by `routines show`). */
export function isEditionPayload(value) {
  return isPlainObject(value)
    && ['routine_id', 'version_id', 'version_no', 'inputs_json', 'outputs_json'].every(k => Object.hasOwn(value, k));
}

/**
 * Reconstruct and verify a RoutinePlan from an immutable `routine_editions.payload`
 * (or from mutable authoring tables for `draft` versions that have no edition row).
 * Fails closed on digest mismatch, unknown step/trigger kinds, or invalid graphs.
 */
export function parseRoutineEdition(payload, {
  channel,
  expectedRoutineId = null,
  expectedVersionId = null,
  expectedDigest = null,
  proposed = true,
} = {}) {
  if (!isPlainObject(payload)) throw new RoutinePlanError('invalid_definition', 'edition payload must be an object');
  const requiredTop = [
    'routine_id', 'version_id', 'version_no', 'assigned_device_id', 'name', 'summary',
    'inputs_json', 'outputs_json', 'permissions', 'max_concurrent_runs', 'missed_schedule',
    'steps', 'triggers',
  ];
  for (const k of requiredTop) {
    if (!Object.hasOwn(payload, k)) throw new RoutinePlanError('invalid_definition', `edition payload missing required key "${k}"`);
  }
  const extraTop = Object.keys(payload).filter(k => !requiredTop.includes(k));
  if (extraTop.length) {
    throw new RoutinePlanError('invalid_definition', `edition payload has unsupported top-level keys: ${extraTop.join(', ')}`);
  }

  const rawCanonical = canonicalJson(payload);
  const rawDigest = sha256Hex(rawCanonical);
  if (expectedDigest && rawDigest !== expectedDigest) {
    throw new RoutinePlanError('digest_mismatch', `edition payload sha256 ${rawDigest} does not match expected ${expectedDigest}`);
  }
  if (expectedRoutineId && payload.routine_id !== expectedRoutineId) {
    throw new RoutinePlanError('unsupported_authority', 'edition routine_id mismatch');
  }
  if (expectedVersionId && payload.version_id !== expectedVersionId) {
    throw new RoutinePlanError('unsupported_authority', 'edition version_id mismatch');
  }

  let parsedInputs, parsedOutputs;
  try {
    parsedInputs = JSON.parse(payload.inputs_json);
    parsedOutputs = JSON.parse(payload.outputs_json);
  } catch {
    throw new RoutinePlanError('invalid_definition', 'edition inputs_json or outputs_json is invalid JSON');
  }

  const plan = buildRoutinePlan({
    name: payload.name,
    summary: payload.summary,
    device: payload.assigned_device_id,
    inputs: parsedInputs,
    outputs: parsedOutputs,
    steps: payload.steps,
    triggers: payload.triggers,
    max_concurrent_runs: payload.max_concurrent_runs,
    missed_schedule: payload.missed_schedule,
  }, {
    channel,
    proposed,
    routineId: payload.routine_id,
    versionId: payload.version_id,
    versionNo: payload.version_no,
  });

  if (plan.definitionSha256 !== rawDigest) {
    throw new RoutinePlanError('digest_mismatch', 'round-trip canonical edition digest changed; refusing non-canonical or unsupported edition');
  }
  return plan;
}

/**
 * Reconstruct a draft Routine from `routines`, `routine_versions`, `routine_steps`, and `routine_triggers`
 * when no `routine_editions` row exists (state === 'draft').
 */
export function reconstructDraftFromRows({ routineRow, versionRow, stepRows, triggerRows }) {
  if (!isPlainObject(routineRow) || !isPlainObject(versionRow)) {
    throw new RoutinePlanError('invalid_definition', 'routine and version rows are required');
  }
  const steps = (stepRows ?? []).map(s => ({
    step_key: s.step_key,
    title: s.title,
    kind: s.kind,
    depends_on: s.depends_on ?? [],
    permissions: s.permissions ?? [],
    config_json: s.config_json ?? '{}',
    function_source: s.kind === 'function' ? (s.function_source ?? '') : '',
  }));
  const triggers = (triggerRows ?? []).map(t => ({
    trigger_key: t.trigger_key,
    kind: t.kind,
    config_json: t.config_json ?? '{}',
  }));
  let parsedInputs = [];
  let parsedOutputs = {};
  try {
    parsedInputs = JSON.parse(versionRow.inputs_json ?? '[]');
    parsedOutputs = JSON.parse(versionRow.outputs_json ?? '{}');
  } catch {
    throw new RoutinePlanError('invalid_definition', 'stored inputs_json or outputs_json is invalid JSON');
  }
  const plan = buildRoutinePlan({
    name: routineRow.name,
    summary: versionRow.summary ?? routineRow.description ?? '',
    device: versionRow.assigned_device_id ?? routineRow.assigned_device_id,
    inputs: parsedInputs,
    outputs: parsedOutputs,
    steps,
    triggers,
    max_concurrent_runs: routineRow.max_concurrent_runs ?? 1,
    missed_schedule: routineRow.missed_schedule ?? 'catch_up_once',
  }, {
    channel: versionRow.container_id ?? routineRow.container_id,
    proposed: versionRow.state === 'proposed',
    routineId: routineRow.id,
    versionId: versionRow.id,
    versionNo: versionRow.version_no,
  });
  return plan;
}

/**
 * Apply an edit patch to an existing parsed RoutinePlan while preserving unknown `config_json`
 * fields on both edited and untouched steps, untouched triggers, inputs/outputs, and creating
 * the next immutable `version_no` referencing `base`.
 */
export function applyRoutineEdit(existingPlan, patch, {
  proposed = true,
  defaultAgent = null,
  versionId = null,
} = {}) {
  if (!isPlainObject(patch)) throw new RoutinePlanError('invalid_definition', 'edit patch must be an object');
  const existingByKey = new Map(existingPlan.steps.map(s => [s.key, s]));

  // Preserve step extraConfig whenever a step key matches an existing step
  const nextSteps = patch.steps !== undefined
    ? patch.steps.map(s => {
        const key = s.step_key ?? s.key;
        const prior = existingByKey.get(key);
        if (!prior) return s;
        return {
          ...prior,
          ...s,
          key,
          step_key: key,
          ...(s.expected_data === undefined && prior.expectedData !== null ? { expected_data: prior.expectedData } : {}),
          extra_config: {
            ...prior.extraConfig,
            ...(isPlainObject(s.extra_config) ? s.extra_config : {}),
          },
        };
      })
    : existingPlan.steps.map(s => ({
        step_key: s.key,
        title: s.title,
        kind: s.kind,
        agent: s.agent,
        prompt: s.prompt,
        depends_on: s.dependencies,
        permissions: s.permissions,
        inputs: s.inputs,
        provider: s.provider,
        action: s.action,
        function_source: s.functionSource,
        ...(s.expectedData !== null ? { expected_data: s.expectedData } : {}),
        extra_config: s.extraConfig,
      }));

  // Preserve triggers (including manual unknown keys, schedule unknown keys, and extra api/nstack_event/routine triggers)
  let nextTriggers = existingPlan.triggers;
  let nextSchedule = patch.schedule;
  if (patch.triggers !== undefined) {
    nextTriggers = patch.triggers;
  } else if (patch.schedule === null) {
    // Explicit schedule removal: keep manual + non-schedule triggers
    nextTriggers = existingPlan.triggers.filter(t => t.kind !== 'schedule');
    nextSchedule = undefined;
  }

  return buildRoutinePlan({
    base: { routine: existingPlan.routine, version: existingPlan.version, number: existingPlan.number },
    name: patch.name ?? existingPlan.name,
    summary: patch.summary ?? existingPlan.summary,
    device: patch.device ?? patch.assigned_device_id ?? existingPlan.device,
    inputs: patch.inputs ?? existingPlan.inputs,
    outputs: patch.outputs ?? existingPlan.outputs,
    steps: nextSteps,
    triggers: nextTriggers,
    ...(nextSchedule !== undefined ? { schedule: nextSchedule } : {}),
    ...(patch.max_concurrent_runs !== undefined ? { max_concurrent_runs: patch.max_concurrent_runs } : {}),
    ...(patch.missed_schedule !== undefined ? { missed_schedule: patch.missed_schedule } : {}),
  }, {
    channel: existingPlan.channel,
    defaultAgent: defaultAgent ?? existingPlan.steps[0]?.agent ?? null,
    proposed,
    versionId,
  });
}

/**
 * Produce the atomic NStack App Data v5 `/batch` operations for creating or editing a Routine.
 * NEVER inserts `routine_decisions` or `routine_assignments`.
 */
export function buildRoutineBatchOps(plan, {
  existingRoutineRow = null,
  idGenerator = () => randomUUID().toLowerCase(),
} = {}) {
  const ops = [];
  const insert = (table, key, data) => ops.push({
    kind: 'insert',
    table,
    key,
    container_id: plan.channel,
    expected_row_version: '0',
    data,
  });

  if (!plan.base) {
    const routineFields = { name: plan.name, description: plan.summary };
    if (plan.schedule) {
      // The manifest defaults to active. Authoring does not enable scheduling.
      routineFields.state = 'paused';
      routineFields.max_concurrent_runs = plan.payload.max_concurrent_runs;
      routineFields.missed_schedule = plan.payload.missed_schedule;
    }
    insert('routines', plan.routine, routineFields);
  } else if (existingRoutineRow) {
    const updates = {};
    if (existingRoutineRow.name !== plan.name) updates.name = plan.name;
    if (existingRoutineRow.description !== plan.summary) updates.description = plan.summary;
    if (plan.schedule) {
      if (existingRoutineRow.max_concurrent_runs !== plan.payload.max_concurrent_runs) {
        updates.max_concurrent_runs = plan.payload.max_concurrent_runs;
      }
      if (existingRoutineRow.missed_schedule !== plan.payload.missed_schedule) {
        updates.missed_schedule = plan.payload.missed_schedule;
      }
    }
    if (Object.keys(updates).length > 0 && existingRoutineRow.row_version != null) {
      ops.push({
        kind: 'update',
        table: 'routines',
        key: plan.routine,
        container_id: plan.channel,
        expected_row_version: String(existingRoutineRow.row_version),
        data: updates,
      });
    }
  }

  const versionHeader = {
    routine_id: plan.routine,
    version_no: plan.number,
    ...(plan.base ? { supersedes_version_id: plan.base.version } : {}),
    summary: plan.summary,
    assigned_device_id: plan.device,
    inputs_json: plan.payload.inputs_json,
    outputs_json: plan.payload.outputs_json,
    state: plan.proposed ? 'proposed' : 'draft',
    definition_sha256: plan.definitionSha256,
    permissions_sha256: plan.permissionsSha256,
    step_count: plan.order.length,
    trigger_count: plan.payload.triggers.length,
  };
  insert('routine_versions', plan.version, versionHeader);

  for (const step of plan.payload.steps) {
    insert('routine_steps', idGenerator(), {
      ...step,
      version_id: plan.version,
      function_source: step.kind === 'function' ? step.function_source : null,
    });
  }

  for (const trigger of plan.payload.triggers) {
    insert('routine_triggers', idGenerator(), {
      ...trigger,
      version_id: plan.version,
    });
  }

  if (plan.proposed) {
    insert('routine_editions', plan.version, { payload: plan.payload });
  }

  if (ops.length > MAX_OPS) {
    throw new RoutinePlanError('invalid_definition', `batch exceeds ${MAX_OPS} operations (${ops.length})`);
  }
  return ops;
}

/**
 * Compute parallel execution waves, branches, joins, and resolved input previews for a RoutinePlan.
 */
export function previewRoutine(plan, { sampleInputs = {}, sampleReplies = {} } = {}) {
  const depth = new Map();
  for (const step of plan.order) {
    const d = step.dependencies.length === 0
      ? 0
      : Math.max(...step.dependencies.map(dep => depth.get(dep))) + 1;
    depth.set(step.key, d);
  }
  const waveCount = Math.max(0, ...depth.values()) + 1;
  const waves = Array.from({ length: waveCount }, (_, i) => ({
    wave: i + 1,
    parallel: false,
    steps: [],
  }));
  const stepByKey = new Map(plan.steps.map(s => [s.key, s]));

  const resolvedSteps = plan.order.map(step => {
    const waveIdx = depth.get(step.key);
    waves[waveIdx].steps.push(step.key);

    const bindings = Object.entries(step.inputs).map(([varName, token]) => {
      const [source, field] = token.split('.');
      if (source === 'input') {
        const value = sampleInputs[field] ?? `<routine input: ${field}>`;
        return { variable: varName, token, source_kind: 'routine_input', source, field, label: `Routine input · ${field}`, resolved_value: value };
      }
      const upstream = stepByKey.get(source);
      const label = field === 'result'
        ? `${upstream?.title ?? source} → Final reply (${token})`
        : `${upstream?.title ?? source} → ${field} (${token})`;
      const value = field === 'result'
        ? (sampleReplies[source] ?? `<final reply from ${upstream?.title ?? source}>`)
        : `<${field} from ${upstream?.title ?? source}>`;
      return { variable: varName, token, source_kind: 'step_output', source, field, label, resolved_value: value };
    });

    const inputBlock = bindings.length
      ? `\n\nInputs:\n${bindings.map(b => `- ${b.variable} (${b.label}): ${b.resolved_value}`).join('\n')}`
      : '';

    return {
      step_key: step.key,
      title: step.title,
      kind: step.kind,
      agent: step.agent,
      wave: waveIdx + 1,
      depends_on: step.dependencies,
      join: step.dependencies.length > 1,
      bindings,
      prompt: step.prompt,
      resolved_prompt_preview: `${step.prompt}${inputBlock}`,
    };
  });

  for (const w of waves) w.parallel = w.steps.length > 1;

  // Identify fan-out branches (an upstream step consumed by >=2 downstream steps)
  const consumers = new Map();
  for (const step of plan.order) {
    for (const dep of step.dependencies) {
      if (!consumers.has(dep)) consumers.set(dep, []);
      consumers.get(dep).push(step.key);
    }
  }
  const branches = [...consumers.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([from, to]) => ({ from, parallel_recipients: to }));
  const joins = plan.order
    .filter(s => s.dependencies.length > 1)
    .map(s => ({ step_key: s.key, from: s.dependencies }));

  return {
    routine_id: plan.routine,
    version_id: plan.version,
    version_no: plan.number,
    name: plan.name,
    mention: plan.mention,
    device: plan.device,
    schedule: plan.schedule,
    order: plan.order.map(s => s.key),
    waves,
    branches,
    joins,
    permissions: plan.permissions,
    definition_sha256: plan.definitionSha256,
    permissions_sha256: plan.permissionsSha256,
    steps: resolvedSteps,
  };
}
