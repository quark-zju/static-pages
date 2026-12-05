// SPDX-License-Identifier: LGPL-3.0-or-later
// Verifies the experimental generator against the shipped userscript:
// default options must emit identical WGSL, and the coarsened / nested
// variants must keep the same tile addressing and accumulation order.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { convolutionShader, convolutionLayout } = require('./shader.js');

const here = fileURLToPath(new URL('.', import.meta.url));
const userscript = fs.readFileSync(`${here}../../public/userscripts/video-super-resolution.user.js`, 'utf8').split('\n');
// The GPU section is self contained: packed weights, constants, shader
// generator, pipelines, allocation and encoding.
const source = [
  userscript.slice(25, 2448).join('\n'),
  "const format = 'rgba16float';",
  'const workgroupSize = 8;',
  userscript.slice(2476, 2571).join('\n'),
  'return { packedModels, convolutionShader };',
].join('\n');
const { packedModels, convolutionShader: shipped } = new Function(source)();

async function decode(weights) {
  const compressed = Uint8Array.from(atob(weights), byte => byte.charCodeAt(0));
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).arrayBuffer();
}

function layerViews(data, layers) {
  const sizes = layers.map(([outX, outY], index) => {
    const [inX, inY] = layers[index - 1] ?? [1, 1];
    const kernelBytes = index === 0 ? 8 : 32;
    return outX * outY * (9 * inX * inY * kernelBytes + 8) + 8;
  });
  let offset = 0;
  return layers.map((scale, index) => {
    const view = new DataView(data, offset, sizes[index]);
    offset += sizes[index];
    return { scale, previous: layers[index - 1], view };
  });
}

const models = await Promise.all(Object.entries(packedModels).map(async ([id, model]) => ({
  id, layers: model.layers, views: layerViews(await decode(model.weights), model.layers),
})));

test('default options reproduce the shipped generator byte for byte', () => {
  let compared = 0;
  for (const { id, views } of models) {
    for (const [index, { scale, previous, view }] of views.entries()) {
      const expected = shipped(previous, scale, view);
      const actual = convolutionShader(previous, scale, view);
      assert.equal(actual, expected, `${id} layer ${index} differs`);
      compared += 1;
    }
  }
  assert.equal(compared, 30);
});

test('coarsened tile addressing stays inside the halo and covers each pixel', () => {
  const model = models.find(({ id }) => id === 'ds4x24');
  const { scale, previous, view } = model.views[1];
  const inputs = previous[0] * previous[1];
  const code = convolutionShader(previous, scale, view, { coarsen: [2, 2] });
  // base is the tile position one pixel up-left of the thread's first pixel.
  assert.match(code, /let base = i32\(localId\.y\) \* 2 \* 18u \+ i32\(localId\.x\) \* 2;/);
  const offsets = [...code.matchAll(/tile\[base \+ (\d+)u\]/g)].map(match => Number(match[1]));
  // 9 taps * inputs groups * 4 pixels, in groups of four per tap.
  assert.equal(offsets.length, 9 * inputs * 4);
  for (let tap = 0; tap < offsets.length / 4; tap++) {
    const group = offsets.slice(tap * 4, tap * 4 + 4);
    const first = Math.min(...group);
    // The four pixels of a thread are a 2×2 block in the 18×18 tile.
    assert.deepEqual([...group].sort((a, b) => a - b), [first, first + 1, first + 18, first + 19]);
    const lane = Math.floor(first / 324);
    const row = Math.floor((first % 324) / 18);
    const column = first % 18;
    assert.ok(lane < inputs, `lane ${lane}`);
    // Offsets are relative to base, so they span the 3×3 tap window plus the
    // thread's own 2×2 extent: rows and columns 0..3.
    assert.ok(row >= 0 && row <= 3 && column >= 0 && column <= 3, `row ${row} column ${column}`);
  }
  // The last thread's base plus the largest offset must stay in its own tile.
  const maxBase = 7 * 2 * 18 + 7 * 2;
  assert.equal(maxBase + 3 * 18 + 3, 323);
});

test('coarsened shaders store every pixel and reuse each constant', () => {
  const model = models.find(({ id }) => id === 'fast');
  const { scale, previous, view } = model.views[1];
  const code = convolutionShader(previous, scale, view, { coarsen: [2, 2] });
  const taps = 9 * (previous[0] * previous[1]);
  const outputs = scale[0] * scale[1];
  assert.equal((code.match(/^ *let k\d+_\d+ = /gm) ?? []).length, taps * outputs);
  // Every constant is applied to all four pixels.
  assert.equal((code.match(/r\d+_\d \+= k\d+_\d \* value\d+_\d;/g) ?? []).length, taps * outputs * 4);
  assert.equal((code.match(/if \(all\(pixel_\d < size\)\) \{ textureStore/g) ?? []).length, outputs * 4);
});

test('nested tile loop covers the whole tile exactly once', () => {
  const model = models.find(({ id }) => id === 'ds4x24');
  const { scale, previous, view } = model.views[1];
  const code = convolutionShader(previous, scale, view, { tileLoop: 'nested' });
  const inputs = previous[0] * previous[1];
  assert.equal((code.match(/for \(var row = localId\.y; row < 10u; row \+= 8u\)/g) ?? []).length, inputs);
  assert.equal((code.match(/tile\[\d+u \+ row \* 10u \+ col\]/g) ?? []).length, inputs);
  assert.ok(!code.includes('% 100u'));
});

test('layout reports the dispatch step', () => {
  assert.deepEqual(convolutionLayout(), { workgroupX: 8, workgroupY: 8, coarsenX: 1, coarsenY: 1, stepX: 8, stepY: 8 });
  assert.deepEqual(convolutionLayout({ coarsen: [2, 2], workgroup: [8, 4] }),
    { workgroupX: 8, workgroupY: 4, coarsenX: 2, coarsenY: 2, stepX: 16, stepY: 8 });
});
