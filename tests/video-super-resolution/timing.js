// SPDX-License-Identifier: MIT
(function (root) {
  'use strict';

  function measureTimestamps(values) {
    const passMs = [];
    let latestEnd = 0n;
    for (let index = 0; index < values.length; index += 2) {
      const start = values[index];
      const end = values[index + 1];
      const valid = start > 0n && end >= start;
      // A render pass can report a start before earlier passes have finished.
      // Its interval cannot be counted separately, but its end can still
      // delimit the GPU span and constrain the next pass.
      passMs.push(valid && start >= latestEnd ? Number(end - start) / 1e6 : null);
      if (valid && end > latestEnd) latestEnd = end;
    }

    const firstStart = values[0];
    const finalEnd = values.at(-1);
    const frameGpuMs = firstStart > 0n && finalEnd >= firstStart && finalEnd >= latestEnd
      ? Number(finalEnd - firstStart) / 1e6 : null;
    return { passMs, frameGpuMs };
  }

  function median(values) {
    const sorted = values.filter(value => value !== null).sort((a, b) => a - b);
    if (!sorted.length) return null;
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  const api = { measureTimestamps, median };
  root.cunnyTiming = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
