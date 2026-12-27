import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const html = readFileSync(new URL("../skills/ambulando-artefacts/references/quick-data.html", import.meta.url), "utf8");
const tick = () => new Promise(resolve => setImmediate(resolve));

function open(data) {
  const elements = {"#note": {value:""}, "#state": {}, "#remote": {}, "#retry": {}};
  let flush;
  runInNewContext(html.split("<script>")[1].split("</script>")[0], {
    window:{ambulando:{data}}, document:{querySelector: id => elements[id]},
    setTimeout(fn) { flush = fn; return 1; }, clearTimeout() { flush = undefined; },
  });
  const note = elements["#note"];
  return {
    note, retry:elements["#retry"], state:elements["#state"],
    type(value) { note.value = value; note.oninput(); },
    flush() { flush(); },
  };
}

test("slow restore protects edits and slow writes coalesce without stale confirmation", async () => {
  const initial = Promise.withResolvers(), first = Promise.withResolvers();
  let row = initial.promise;
  const writes = [];
  const page = open({get: () => row, async set(key, value) {
    writes.push(value.text);
    if (writes.length === 1) await first.promise;
    row = value;
  }});
  page.type("mine");
  page.flush();
  initial.resolve({text:"other"});
  await tick();
  assert.equal(page.note.value, "mine");
  assert.deepEqual(writes, []);
  page.retry.onclick();
  await tick();
  page.type("two");
  page.type("three");
  page.flush();
  assert.deepEqual(writes, ["mine"]);
  assert.doesNotMatch(page.state.textContent, /Saved/);
  first.resolve();
  await tick();
  assert.deepEqual(writes, ["mine", "three"]);
  assert.match(page.state.textContent, /Saved/);
  const reopened = open({get: () => row});
  await tick();
  assert.equal(reopened.note.value, "three");
});

for (const failure of ["reject", "unknown", "mismatch"]) {
  test(failure + " preserves draft and retries with readback", async () => {
    let row, calls = 0;
    const page = open({get: () => row, async set(key, value) {
      if (++calls === 1 && failure === "reject") throw Error();
      row = calls === 1 && failure === "mismatch" ? {text:"other"} : value;
      if (calls === 1 && failure === "unknown") throw Error();
    }});
    await tick();
    page.type("draft");
    page.flush();
    await tick();
    assert.equal(page.note.value, "draft");
    assert.equal(page.retry.hidden, false);
    assert.doesNotMatch(page.state.textContent, /Saved/);
    page.retry.onclick();
    await tick();
    if (failure === "mismatch") {
      assert.equal(calls, 1);
      page.retry.onclick();
      await tick();
    }
    assert.equal(calls, failure === "unknown" ? 1 : 2);
    assert.match(page.state.textContent, /Saved/);
  });
}
