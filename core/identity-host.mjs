// Native host signer contract (Ambulando Desktop / native-ip adoption).
//
// When Ambulando launches an agent it may keep the agent key in its own
// encrypted agent-host vault and expose signing to the CLI without exporting
// the key. The host sets:
//
//   AMBULANDO_HOST_SIGNER=<absolute path to a Unix domain socket>
//   AMBULANDO_HOST_NPUB=<agent npub the host signs for>         (required)
//
// The socket must be owned by the same OS user and not world/group writable.
// Protocol: newline-delimited JSON, one request per line, one response per line.
//
//   → {"id":"1","method":"getPublicKey"}
//   ← {"id":"1","result":{"pubkey":"<64 hex>"}}
//   → {"id":"2","method":"signEvent","params":{"event":{kind,created_at,tags,content,pubkey}}}
//   ← {"id":"2","result":{"event":{id,pubkey,created_at,kind,tags,content,sig}}}
//   ← {"id":"n","error":{"code":"denied","message":"..."}}   (any failure)
//
// There is no method to read or export a secret. The CLI verifies every
// returned signature and pubkey before use. The host decides approval policy.
import { connect } from 'node:net';
import { statSync } from 'node:fs';
import { normalizePublicKey, verifyEvent } from './identity.mjs';

export function hostSignerConfig(env = process.env) {
  if (!env.AMBULANDO_HOST_SIGNER) return null;
  if (!env.AMBULANDO_HOST_NPUB) throw new Error('AMBULANDO_HOST_SIGNER requires AMBULANDO_HOST_NPUB');
  return { socket: env.AMBULANDO_HOST_SIGNER, ...normalizePublicKey(env.AMBULANDO_HOST_NPUB) };
}

export function jsonLineRequest(socketPath, method, params, { timeoutMs = 30000 } = {}) {
  return new Promise((resolvePromise, reject) => {
    const id = String(Date.now()) + Math.random().toString(16).slice(2);
    const sock = connect(socketPath);
    let buffer = '';
    const timer = setTimeout(() => { sock.destroy(); reject(Object.assign(new Error(`${method} timed out`), { code: 'ETIMEDOUT' })); }, timeoutMs);
    sock.setEncoding('utf8');
    sock.on('error', error => { clearTimeout(timer); reject(error); });
    sock.on('data', chunk => {
      buffer += chunk;
      const newline = buffer.indexOf('\n');
      if (newline < 0) return;
      clearTimeout(timer);
      sock.end();
      let reply;
      try { reply = JSON.parse(buffer.slice(0, newline)); } catch { return reject(new Error(`invalid ${method} response`)); }
      if (reply.id !== id) return reject(new Error(`mismatched ${method} response`));
      if (reply.error) return reject(Object.assign(new Error(reply.error.message || reply.error.code || 'request failed'), { code: reply.error.code }));
      resolvePromise(reply.result);
    });
    sock.on('connect', () => sock.write(`${JSON.stringify({ id, method, params })}\n`));
  });
}

function checkSocket(path) {
  const stat = statSync(path);
  if (!stat.isSocket()) throw new Error('AMBULANDO_HOST_SIGNER is not a socket');
  if (typeof process.getuid === 'function' && stat.uid !== process.getuid()) throw new Error('host signer socket is owned by another user');
  if (stat.mode & 0o022) throw new Error('host signer socket is group/world writable');
}

/** Create a signer bound to the native host. Returns { npub, pubkey, signEvent }. */
export async function hostSigner(env = process.env) {
  const config = hostSignerConfig(env);
  if (!config) return null;
  checkSocket(config.socket);
  const { pubkey } = await jsonLineRequest(config.socket, 'getPublicKey');
  if (pubkey !== config.pubkey) throw new Error('host signer pubkey does not match AMBULANDO_HOST_NPUB');
  return {
    npub: config.npub,
    pubkey,
    source: 'host',
    async signEvent(unsigned) {
      const { event } = await jsonLineRequest(config.socket, 'signEvent', { event: { ...unsigned, pubkey } });
      if (event?.pubkey !== pubkey || !verifyEvent(event)) throw new Error('host signer returned an invalid signature');
      if (event.kind !== unsigned.kind || event.content !== (unsigned.content ?? '')
        || JSON.stringify(event.tags) !== JSON.stringify(unsigned.tags ?? [])) throw new Error('host signer altered the event');
      return event;
    },
  };
}
