// SPDX-License-Identifier: LGPL-3.0-or-later
// Experimental copy of the CuNNy convolution shader generator with the
// optimization switches under test. Default options must reproduce the
// generator in public/userscripts/video-super-resolution.user.js byte for byte
// (see shader.test.mjs).
(function (root) {
  'use strict';

  const defaults = {
    format: 'rgba16float',
    workgroup: [8, 8],
    // Output pixels handled by one thread, as [x, y]. 1 = one pixel per thread.
    coarsen: [1, 1],
    // 'auto' keeps the shipped rule, 'always'/'never' force the tile cache.
    tile: 'auto',
    // 'flat' is the shipped i % tileArea loop, 'nested' walks rows and columns.
    tileLoop: 'flat',
    // 'shared' declares one constant per tap and output and reuses it for
    // every pixel of the thread, 'inline' repeats the literal per pixel.
    constants: 'shared',
    // Output lanes handled by this shader, so a layer can be split across
    // several dispatches with fewer accumulators per thread.
    laneRange: undefined,
    // Pick the workgroup with the shipped per-layer rule instead of `workgroup`.
    autoWorkgroup: false,
  };

  // The rule the userscript applies: tiled layers with at most two output lanes
  // do little work per thread, so a wider workgroup amortizes the tile load
  // and per-workgroup scheduling.
  function shippedWorkgroup(inputScale, [outX, outY]) {
    const luma = !inputScale;
    const inputs = (inputScale?.[0] ?? 1) * (inputScale?.[1] ?? 1);
    const outputs = outX * outY;
    return (luma || inputs >= 6) && outputs <= 2 ? [16, 8] : [8, 8];
  }

  function resolveOptions(options = {}, workgroup) {
    const merged = { ...defaults, ...options };
    const [workgroupX, workgroupY] = workgroup ?? merged.workgroup;
    const [coarsenX, coarsenY] = merged.coarsen;
    const tileWidth = workgroupX * coarsenX + 2;
    const tileHeight = workgroupY * coarsenY + 2;
    return {
      ...merged,
      workgroupX, workgroupY, coarsenX, coarsenY,
      tileWidth, tileHeight, tileArea: tileWidth * tileHeight,
      threads: workgroupX * workgroupY,
      pixelsPerThread: coarsenX * coarsenY,
    };
  }

  function layoutFor(inputScale, scale, options) {
    const merged = { ...defaults, ...options };
    return resolveOptions(options, merged.autoWorkgroup ? shippedWorkgroup(inputScale, scale) : undefined);
  }

  // Dispatch divisor per axis: one thread covers workgroup * coarsen pixels.
  function convolutionLayout(options, inputScale, scale) {
    const { workgroupX, workgroupY, coarsenX, coarsenY } = layoutFor(inputScale, scale, options);
    return { workgroupX, workgroupY, coarsenX, coarsenY, stepX: workgroupX * coarsenX, stepY: workgroupY * coarsenY };
  }

  function convolutionShader(inputScale, scale, weights, options) {
    const [outX, outY] = scale;
    const {
      format, workgroupX, workgroupY, coarsenX, coarsenY,
      tileWidth, tileHeight, tileArea, threads, pixelsPerThread,
      tile: tileMode, tileLoop, constants: constantMode, laneRange,
    } = layoutFor(inputScale, scale, options);
    const [inX, inY] = inputScale ?? [1, 1];
    const luma = !inputScale;
    const inputs = inX * inY;
    const outputs = outX * outY;
    const coefficientsPerTap = luma ? 4 : 16;
    const kernelType = luma ? 'vec4h' : 'mat4x4h';
    const [laneFrom, laneTo] = laneRange ?? [0, outputs];
    if (!(laneFrom >= 0 && laneTo <= outputs && laneFrom < laneTo)) {
      throw new Error(`invalid lane range ${laneFrom}..${laneTo} for ${outputs} outputs`);
    }
    // Tile caching pays off for the luma pass and wider feature packs.
    const useTile = tileMode === 'always' || (tileMode === 'auto' && (luma || inputs >= 6));
    const biasOffset = inputs * 9 * outputs * coefficientsPerTap;
    const mode = weights.getUint16((biasOffset + outputs * 4) * 2, true);

    function literal(index) {
      const bits = weights.getUint16(index * 2, true);
      const exponent = (bits >> 10) & 31;
      const fraction = bits & 1023;
      const magnitude = exponent === 0 ? fraction * 2 ** -24 : (1024 + fraction) * 2 ** (exponent - 25);
      const sign = bits & 0x8000 ? '-' : '';
      // Six significant digits round back to the original f16 coefficient.
      return `${sign}${magnitude.toExponential(5)}h`;
    }

    function coefficients(offset, count) {
      return Array.from({ length: count }, (_, i) => literal(offset + i)).join(', ');
    }

    const pixels = [];
    for (let dy = 0; dy < coarsenY; dy++) {
      for (let dx = 0; dx < coarsenX; dx++) {
        pixels.push({ dx, dy, suffix: pixelsPerThread === 1 ? '' : `_${pixels.length}` });
      }
    }

    const lines = [];
    for (const { suffix } of pixels) {
      for (let lane = laneFrom; lane < laneTo; lane++) lines.push(`var r${lane}${suffix} = vec4h(0.0);`);
    }
    for (let group = 0; group < inputs; group++) {
      // Preserve the accumulation order used in the packed model.
      const lane = inX === 4 && inY === 2
        ? (group & 1) | ((group & 2) << 1) | ((group & 4) >> 1) : group;
      for (let tap = 0; tap < 9; tap++) {
        const index = group * 9 + tap;
        const x = tap % 3 - 1;
        const y = Math.floor(tap / 3) - 1;
        for (const { dx, dy, suffix } of pixels) {
          const offset = lane * tileArea + (y + 1) * tileWidth + x + 1 + dx + dy * tileWidth;
          const sample = useTile ? `tile[base + ${offset}u]`
            : `loadFeature(pixel${suffix}, size, vec2i(${x}, ${y}), vec2i(${lane % inX}, ${Math.floor(lane / inX)}))`;
          lines.push(`let value${index}${suffix} = ${sample};`);
        }
        for (let output = laneFrom; output < laneTo; output++) {
          const offset = (index * outputs + output) * coefficientsPerTap;
          const kernel = coefficients(offset, coefficientsPerTap);
          if (pixelsPerThread === 1) {
            lines.push(`r${output} += ${kernelType}(${kernel}) * value${index};`);
          } else if (constantMode === 'inline') {
            for (const { suffix } of pixels) {
              lines.push(`r${output}${suffix} += ${kernelType}(${kernel}) * value${index}${suffix};`);
            }
          } else {
            // One constant per tap and output, reused by every pixel of the thread.
            lines.push(`let k${index}_${output} = ${kernelType}(${kernel});`);
            for (const { suffix } of pixels) {
              lines.push(`r${output}${suffix} += k${index}_${output} * value${index}${suffix};`);
            }
          }
        }
      }
    }

    for (const { dx, dy, suffix } of pixels) {
      lines.push(`let outBase${suffix} = pixel${suffix} * vec2i(${outX}, ${outY});`);
      for (let lane = laneFrom; lane < laneTo; lane++) {
        let value = `r${lane}${suffix} + vec4h(${coefficients(biasOffset + lane * 4, 4)})`;
        if (mode === 0x4000) value = `clamp(${value}, vec4h(0.0), vec4h(1.0))`;
        if (mode === 0x3c00) value = `max(${value}, vec4h(0.0))`;
        const store = `textureStore(output, outBase${suffix} + vec2i(${lane % outX}, ${Math.floor(lane / outX)}), vec4f(${value}));`;
        lines.push(pixelsPerThread === 1 ? store
          : `if (all(pixel${suffix} < size)) { ${store} }`);
      }
    }

    const flat = tileLoop === 'flat';
    const pixelDeclarations = pixelsPerThread === 1 ? '' : `${pixels
      .map(({ dx, dy, suffix }) => `let pixel${suffix} = ${dx || dy ? `pixel + vec2i(${dx}, ${dy})` : 'pixel'};`)
      .join('\n        ')}\n        `;
    const lanes = Array.from({ length: luma ? 1 : inputs }, (_, lane) => lane);
    const laneLoop = flat ? `
        for (var i = localIndex; i < ${inputs * tileArea}u; i += ${threads}u) {
          let pos = i % ${tileArea}u;
          let coord = clamp(origin + vec2i(i32(pos % ${tileWidth}u), i32(pos / ${tileWidth}u)), vec2i(0), size - 1);
          ${luma ? `tile[i] = f16(dot(textureLoad(source, coord, 0).rgb, vec3f(0.2126, 0.7152, 0.0722)));` : `
          let lane = i / ${tileArea}u;
          let packedCoord = coord * inputScale + vec2i(i32(lane % ${inX}u), i32(lane / ${inX}u));
          tile[i] = vec4h(textureLoad(source, packedCoord, 0));`}
        }` : lanes.map(lane => `
        for (var row = localId.y; row < ${tileHeight}u; row += ${workgroupY}u) {
          for (var col = localId.x; col < ${tileWidth}u; col += ${workgroupX}u) {
            let coord = clamp(origin + vec2i(i32(col), i32(row)), vec2i(0), size - 1);
            ${luma ? `tile[row * ${tileWidth}u + col] = f16(dot(textureLoad(source, coord, 0).rgb, vec3f(0.2126, 0.7152, 0.0722)));`
    : `tile[${lane * tileArea}u + row * ${tileWidth}u + col] = vec4h(textureLoad(source, coord * inputScale + vec2i(${lane % inX}, ${Math.floor(lane / inX)}), 0));`}
          }
        }`).join('');

    return `
      enable f16;

      const inputScale = vec2i(${inX}, ${inY});
      @group(0) @binding(0) var source: texture_2d<f32>;
      @group(0) @binding(1) var output: texture_storage_2d<${format}, write>;

      ${useTile ? `
      var<workgroup> tile: array<${luma ? 'f16' : 'vec4h'}, ${inputs * tileArea}>;
      ` : `
      fn loadFeature(pixel: vec2i, size: vec2i, offset: vec2i, lane: vec2i) -> vec4h {
        let coord = clamp(pixel + offset, vec2i(0), size - 1);
        return vec4h(textureLoad(source, coord * inputScale + lane, 0));
      }`}

      @compute @workgroup_size(${workgroupX}, ${workgroupY})
      fn computeMain(
        @builtin(global_invocation_id) id: vec3u,
        @builtin(local_invocation_id) localId: vec3u,
        @builtin(local_invocation_index) localIndex: u32,
      ) {
        let pixel = vec2i(id.xy)${coarsenX === 1 && coarsenY === 1 ? '' : ` * vec2i(${coarsenX}, ${coarsenY})`};
        let size = vec2i(textureDimensions(source)) / inputScale;
        ${useTile ? `
        // Load the ${workgroupX * coarsenX}×${workgroupY * coarsenY} tile and its one-pixel halo before any lane can return.
        let origin = pixel - ${coarsenX === 1 && coarsenY === 1 ? 'vec2i(localId.xy)' : `vec2i(i32(localId.x) * ${coarsenX}, i32(localId.y) * ${coarsenY})`} - 1;${laneLoop}
        workgroupBarrier();
        let base = ${coarsenX === 1 && coarsenY === 1 ? `localId.y * ${tileWidth}u + localId.x`
    : `localId.y * ${coarsenY * tileWidth}u + localId.x${coarsenX === 1 ? '' : ` * ${coarsenX}u`}`};` : ''}
        if (${pixelsPerThread === 1 ? 'any' : 'all'}(pixel >= size)) { return; }
        ${pixelDeclarations}${lines.join('\n        ')}
      }
    `;
  }

  const api = { convolutionShader, convolutionLayout, resolveOptions, shippedWorkgroup, defaults };
  root.cunnyShaderLab = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
