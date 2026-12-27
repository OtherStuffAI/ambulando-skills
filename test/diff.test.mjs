import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main, commandInventory } from '../core/router.mjs';

test('offline snapshot diff in every mode', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'diff-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const files = ['old', 'new'].map(name => join(dir, name));
  const save = (a, b) => [a,b].forEach((data,i) => writeFileSync(files[i], data));
  const managed = { WINGMAN_CAPABILITY: 'cap', SESSION_ID: 's', WINGMAN_URL: 'http://localhost:9' };
  let output, error;
  async function run(env, ...args) {
    output = error = '';
    return main(['diff', ...args], { env, stdout: s => output = s, stderr: s => error = s,
      loadRuntime: () => assert.fail(), runHost: () => assert.fail(), spawnLegacy: () => assert.fail() });
  }
  assert.deepEqual(Object.values(commandInventory().find(c => c.command === 'diff').handlers), Array(3).fill('builtin'));
  save('{"z":[1,2],"a":{"~/":null},"x":1e400}', '{"x":10e399,"a":{"__proto__":false},"z":[2]}');
  for (const env of [{}, managed, {...managed, AMBULANDO_HOST_BRIDGE:'v1'}]) {
    assert.equal(await run(env, ...files, '--json'), 0, error);
    assert.deepEqual(JSON.parse(output).changes, [
      {op:'add',path:'/a/__proto__',after:false}, {op:'remove',path:'/a/~0~1',before:null},
      {op:'replace',path:'/z/0',before:1,after:2}, {op:'remove',path:'/z/1',before:2}
    ]);
  }
  save('9007199254740992','9007199254740993');
  for (const flags of [[], ['--json']]) {
    assert.equal(await run({}, ...files, ...flags), 0);
    assert.match(output, /"".*before.*9007199254740992.*after.*9007199254740993/);
  }
  save('{"b":1,"a":-0}', '{"a":0,"b":1.00}');
  assert.equal(await run({}, ...files), 0);
  assert.equal(output, 'No changes');
  save('invalid', 'null');
  for (const args of [[], files, [files[1], join(dir,'missing')]]) {
    assert.notEqual(await run({}, ...args, '--json'), 0);
    assert.equal(JSON.parse(error).ok, false);
    assert.equal(output, '');
  }
});
