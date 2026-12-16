// Shared exit codes (sysexits-style) so harnesses can tell usage errors, refusals and outages apart.
export const EXIT = Object.freeze({ ok: 0, error: 1, usage: 2, unavailable: 69, denied: 77 });

export const EXIT_BY_CODE = Object.freeze({
  usage: EXIT.usage, invalid_argument: EXIT.usage, missing_context: EXIT.usage, unknown_command: EXIT.usage,
  invalid_definition: EXIT.usage, invalid_dependency: EXIT.usage, invalid_mapping: EXIT.usage,
  unsupported_step_kind: EXIT.usage, unsupported_trigger_kind: EXIT.usage, host_signer_retired: EXIT.usage,
  requires_managed_session: EXIT.unavailable, autopilot_unavailable: EXIT.unavailable, not_implemented: EXIT.unavailable,
  host_bridge_only: EXIT.unavailable, standalone_unsupported: EXIT.unavailable, no_identity: EXIT.unavailable,
  profile_unavailable: EXIT.unavailable, network_unavailable: EXIT.unavailable, offline: EXIT.unavailable,
  unauthenticated: EXIT.denied, denied: EXIT.denied, unsupported_authority: EXIT.denied,
  permission_denied: EXIT.denied, access_denied: EXIT.denied,
});

/** Exit code for an error code, falling back to the HTTP status (401/403 are refusals). */
export function exitCodeFor(code, status) {
  if (code && Object.hasOwn(EXIT_BY_CODE, code)) return EXIT_BY_CODE[code];
  if (status === 401 || status === 403) return EXIT.denied;
  return EXIT.error;
}
