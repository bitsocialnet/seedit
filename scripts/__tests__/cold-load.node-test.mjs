import assert from 'node:assert/strict';
import test from 'node:test';
import { collectSamples } from '../load-perf/samples.mjs';

const collect = (check, ...runs) => collectSamples({ samples: runs.length, check, load: async (sample) => runs[sample - 1] });
const broken = { firstAppCommit: null, handoff: null, errors: ['App failed before mounting'] };
const healthy = { firstAppCommit: 420, handoff: null, errors: [] };

test('a checked route without a static shell stops at a missing commit and keeps the failed run', async () => {
  const result = await collect(true, broken, healthy);
  assert.deepEqual(result, { runs: [broken], missingCommit: true });
});

test('one healthy sample cannot hide a later missing commit, even without a page error', async () => {
  const stalled = { ...broken, errors: [] };
  const result = await collect(true, healthy, stalled, healthy);
  assert.deepEqual(result, { runs: [healthy, stalled], missingCommit: true });
});

test('committed runs keep sampling after a nonfatal page error or a rounded zero timestamp', async () => {
  const loaded = { ...healthy, firstAppCommit: 0, errors: ['Unrelated page error'] };
  const result = await collect(true, loaded, healthy);
  assert.deepEqual(result, { runs: [loaded, healthy], missingCommit: false });
});

test('diagnostic mode keeps every requested sample', async () => {
  const result = await collect(false, broken, healthy);
  assert.deepEqual(result, { runs: [broken, healthy], missingCommit: false });
});
