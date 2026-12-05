// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import test from 'node:test';
import timing from './timing.js';

const { measureTimestamps, median } = timing;

test('keeps pass durations and measures the frame span including gaps', () => {
  assert.deepEqual(measureTimestamps(BigUint64Array.of(
    1_000_000n, 2_000_000n, 3_000_000n, 5_000_000n,
  )), { passMs: [1, 2], frameGpuMs: 4 });
});

test('an early render start cannot count compute time again', () => {
  assert.deepEqual(measureTimestamps(BigUint64Array.of(
    4_000_000n, 5_000_000n, 5_000_000n, 7_000_000n, 1_000_000n, 9_000_000n,
    9_000_000n, 11_000_000n, 8_000_000n, 14_000_000n,
  )), { passMs: [1, 2, null, 2, null], frameGpuMs: 10 });
});

test('missing or inconsistent endpoints do not produce a frame measurement', () => {
  assert.deepEqual(measureTimestamps(BigUint64Array.of(
    0n, 5_000_000n, 6_000_000n, 9_000_000n,
  )), { passMs: [null, 3], frameGpuMs: null });
  assert.deepEqual(measureTimestamps(BigUint64Array.of(
    1_000_000n, 5_000_000n, 4_000_000n, 3_000_000n,
  )), { passMs: [4, null], frameGpuMs: null });
});

test('unavailable samples do not count as zero in the median', () => {
  assert.equal(median([4, null, 6]), 5);
  assert.equal(median([0, null]), 0);
  assert.equal(median([null]), null);
});
