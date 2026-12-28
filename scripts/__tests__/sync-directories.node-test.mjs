import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import stripJsonComments from 'strip-json-comments';

const root = path.resolve(import.meta.dirname, '../..');
const bundledPath = path.join(root, 'src/data/seedit-directory-criteria.jsonc');

const invalidManifests = {
  'a contest the voting library rejects': () => ({ defaults: {}, contests: [{}] }),
  'a contest that names no directory': (manifest) => ({ ...manifest, contests: [{ ...manifest.contests[0], contestId: 'random-community-vote' }] }),
  'two contests for one directory': ({ contests: [first], ...manifest }) => ({
    ...manifest,
    contests: [first, { ...first, contestId: first.contestId.replace(/\d+$/, '99') }],
  }),
};

for (const [name, change] of Object.entries(invalidManifests)) {
  test(`keeps the bundled vote manifest when the published one has ${name}`, async () => {
    const bundled = await fs.readFile(bundledPath, 'utf8');
    // Only the manifest: the directory lists are missing from this checkout, so the script leaves them alone.
    const checkout = await fs.mkdtemp(path.join(os.tmpdir(), 'seedit-lists-'));
    try {
      await fs.writeFile(path.join(checkout, 'seedit-directory-criteria.jsonc'), JSON.stringify(change(JSON.parse(stripJsonComments(bundled)))));
      const { stderr } = await promisify(execFile)(process.execPath, [path.join(root, 'scripts/sync-directories.js')], {
        env: { ...process.env, DIRECTORIES_SOURCE_PATH: checkout },
      });

      assert.equal(await fs.readFile(bundledPath, 'utf8'), bundled);
      assert.match(stderr, /Could not mirror seedit-directory-criteria\.jsonc/);
    } finally {
      await fs.writeFile(bundledPath, bundled);
      await fs.rm(checkout, { recursive: true, force: true });
    }
  });
}
