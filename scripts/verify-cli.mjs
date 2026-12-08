import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const provenance = JSON.parse(await readFile(new URL('../cli/provenance.json', import.meta.url), 'utf8'));
const bundle = await readFile(new URL('../cli/ambulando.js', import.meta.url));
if (createHash('sha256').update(bundle).digest('hex') !== provenance.sha256) {
  throw new Error('CLI bundle does not match recorded provenance.');
}
