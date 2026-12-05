// SPDX-License-Identifier: MIT
// In-page benchmark for the CuNNy WebGPU pipeline. Times every pass with
// timestamp queries so shader and dispatch variants can be compared.
(() => {
  'use strict';

  const { convolutionShader, convolutionLayout } = globalThis.cunnyShaderLab;
  const format = 'rgba16float';

  // mode 'pixel' is the shipped lookup, which only holds for a 2× target.
  // mode 'uv' normalizes by the actual target size so the canvas can be
  // smaller than 2×, and optionally blends the 2×2 residual block.
  const presentationShader = (mode, targetSize) => `
    @group(0) @binding(0) var linearSampler: sampler;
    @group(0) @binding(1) var source: texture_2d<f32>;
    @group(0) @binding(2) var residuals: texture_2d<f32>;

    @vertex
    fn vertexMain(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
      let points = array(vec2f(-1, -1), vec2f(3, -1), vec2f(-1, 3));
      return vec4f(points[index], 0, 1);
    }

    @fragment
    fn fragmentMain(@builtin(position) position: vec4f) -> @location(0) vec4f {
      ${mode === 'pixel' ? `
      let uv = position.xy / (2.0 * vec2f(textureDimensions(source)));
      let rgb = textureSampleLevel(source, linearSampler, uv, 0.0).rgb;
      let pixel = vec2u(position.xy);
      let packed = textureLoad(residuals, pixel / 2u, 0);
      // RGBA holds the residuals for a 2×2 block in row-major order.
      let delta = packed[(pixel.x & 1u) + 2u * (pixel.y & 1u)];` : `
      // Normalized by the real target size, so the canvas can be any size.
      let uv = position.xy / vec2f(${targetSize[0]}.0, ${targetSize[1]}.0);
      let rgb = textureSampleLevel(source, linearSampler, uv, 0.0).rgb;
      // Residuals hold a 2×2 block per source pixel: pick by output pixel.
      let index = vec2u(floor(uv * 2.0 * vec2f(textureDimensions(residuals))));
      let packed = textureLoad(residuals, index / 2u, 0);
      ${mode === 'uv-blend' ? `
      // Blend inside the block so a smaller canvas keeps the residual detail.
      let offset = fract(uv * 2.0 * vec2f(textureDimensions(residuals))) - 0.5;
      let blend = clamp(offset, vec2f(0), vec2f(1));
      let delta = mix(mix(packed[0], packed[1], blend.x), mix(packed[2], packed[3], blend.x), blend.y);` : `
      let delta = packed[(index.x & 1u) + 2u * (index.y & 1u)];`}`}
      return vec4f(clamp(rgb + vec3f(delta), vec3f(0), vec3f(1)), 1);
    }
  `;

  let gpuPromise;

  async function getGpu() {
    if (!gpuPromise) {
      gpuPromise = (async () => {
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) throw new Error('no WebGPU adapter');
        const device = await adapter.requestDevice({
          requiredFeatures: ['shader-f16', 'timestamp-query'],
          requiredLimits: {
            maxTextureDimension2D: adapter.limits.maxTextureDimension2D,
            maxComputeWorkgroupStorageSize: adapter.limits.maxComputeWorkgroupStorageSize,
          },
        });
        const errors = [];
        device.addEventListener('uncapturederror', event => {
          const message = event.error?.message ?? String(event.error);
          errors.push(message);
          console.error(`uncaptured GPU error: ${message}`);
        });
        return {
          adapter, device, errors,
          canvasFormat: navigator.gpu.getPreferredCanvasFormat(),
          sampler: device.createSampler({ minFilter: 'linear', magFilter: 'linear' }),
          models: new Map(), presentations: new Map(), weights: new Map(),
        };
      })();
    }
    return gpuPromise;
  }

  async function decodeWeights(gpu, id, weights) {
    if (!gpu.weights.has(id)) {
      gpu.weights.set(id, (async () => {
        const compressed = Uint8Array.from(atob(weights), byte => byte.charCodeAt(0));
        const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return new Response(stream).arrayBuffer();
      })());
    }
    return gpu.weights.get(id);
  }

  async function getModel(gpu, id, model, options = {}) {
    const key = `${id}:${JSON.stringify(options)}`;
    if (!gpu.models.has(key)) {
      gpu.models.set(key, (async () => {
        const data = await decodeWeights(gpu, id, model.weights);
        const { layers } = model;
        const sizes = layers.map(([outX, outY], index) => {
          const [inX, inY] = layers[index - 1] ?? [1, 1];
          const kernelBytes = index === 0 ? 8 : 32;
          return outX * outY * (9 * inX * inY * kernelBytes + 8) + 8;
        });
        let offset = 0;
        const built = [];
        for (const [index, scale] of layers.entries()) {
          const view = new DataView(data, offset, sizes[index]);
          offset += sizes[index];
          const code = convolutionShader(layers[index - 1], scale, view, options);
          const pipeline = await gpu.device.createComputePipelineAsync({
            label: `${id}/${index}`,
            layout: 'auto',
            compute: { module: gpu.device.createShaderModule({ code }), entryPoint: 'computeMain' },
          });
          built.push({
            pipeline, scale, codeLength: code.length,
            layout: convolutionLayout(options, layers[index - 1], scale),
          });
        }
        return built;
      })());
    }
    return gpu.models.get(key);
  }

  function getPresentation(gpu, mode, outputFormat, targetSize) {
    const key = `${mode}:${outputFormat}:${mode === 'pixel' ? '' : targetSize.join('x')}`;
    if (!gpu.presentations.has(key)) {
      const module = gpu.device.createShaderModule({ code: presentationShader(mode, targetSize) });
      gpu.presentations.set(key, gpu.device.createRenderPipelineAsync({
        layout: 'auto',
        vertex: { module, entryPoint: 'vertexMain' },
        fragment: { module, entryPoint: 'fragmentMain', targets: [{ format: outputFormat }] },
      }));
    }
    return gpu.presentations.get(key);
  }

  function bind(device, pipeline, resources) {
    return device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: resources.map((resource, binding) => ({ binding, resource })),
    });
  }

  function allocate(gpu, session, width, height, pipelines, targetSize) {
    const { device, sampler } = gpu;
    const factor = 2 ** pipelines.length;
    const limit = device.limits.maxTextureDimension2D;
    const [targetWidth, targetHeight] = targetSize ?? [width * factor, height * factor];
    if (width * factor > limit || height * factor > limit || targetWidth > limit || targetHeight > limit) {
      throw new Error(`resolution exceeds the ${limit} texture limit`);
    }
    session.textures.forEach(texture => texture.destroy());
    session.textures = [];
    const usage = GPUTextureUsage.TEXTURE_BINDING;
    const makeTexture = (w, h, flags, textureFormat = format) => {
      const texture = device.createTexture({ size: [w, h], format: textureFormat, usage: usage | flags });
      session.textures.push(texture);
      return texture;
    };
    const source = makeTexture(width, height,
      GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT, 'rgba8unorm');
    let input = source.createView();
    const stages = pipelines.map(({ compute, render }, stageIndex) => {
      const inputWidth = width * 2 ** stageIndex;
      const inputHeight = height * 2 ** stageIndex;
      let previous = input;
      const stageViews = new Map();
      const groups = compute.map(({ pipeline, scale: [x, y] }) => {
        const key = `${x}×${y}`;
        const views = stageViews.get(key) ?? [];
        let output = views.find(view => view !== previous);
        if (!output) {
          output = makeTexture(inputWidth * x, inputHeight * y, GPUTextureUsage.STORAGE_BINDING).createView();
          views.push(output);
          stageViews.set(key, views);
        }
        const group = bind(device, pipeline, [previous, output]);
        previous = output;
        return group;
      });
      const present = bind(device, render, [sampler, input, previous]);
      const intermediate = stageIndex < pipelines.length - 1
        ? makeTexture(inputWidth * 2, inputHeight * 2, GPUTextureUsage.RENDER_ATTACHMENT).createView()
        : undefined;
      input = intermediate;
      return { width: inputWidth, height: inputHeight, groups, present, intermediate };
    });
    const target = makeTexture(targetWidth, targetHeight,
      GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC, gpu.canvasFormat);
    session.frame = { width, height, source, stages, target, targetWidth, targetHeight };
  }

  function countPasses(pipelines, mergePasses, skipCompute) {
    if (skipCompute) return pipelines.length;
    let count = 0;
    for (const { compute } of pipelines) count += mergePasses ? 1 : compute.length;
    return count + pipelines.length;
  }

  function createTiming(device, passCount) {
    const querySet = device.createQuerySet({ type: 'timestamp', count: passCount * 2 });
    const resolve = device.createBuffer({
      size: passCount * 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    const readback = device.createBuffer({
      size: passCount * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    return { querySet, resolve, readback, passCount };
  }

  async function readTiming(timing) {
    await timing.readback.mapAsync(GPUMapMode.READ);
    const values = new BigUint64Array(timing.readback.getMappedRange().slice(0));
    timing.readback.unmap();
    const durations = [];
    for (let index = 0; index < timing.passCount; index++) {
      const start = values[index * 2];
      const end = values[index * 2 + 1];
      durations.push(end >= start ? Number(end - start) / 1e6 : 0);
    }
    return durations;
  }

  function encodeFrame(gpu, frame, pipelines, input, timing, mergePasses, skipCompute) {
    const { device } = gpu;
    const { width, height, source, stages } = frame;
    device.queue.copyExternalImageToTexture({ source: input }, { texture: source }, [width, height]);
    const encoder = device.createCommandEncoder();
    const timestamps = () => timing ? {
      querySet: timing.querySet,
      beginningOfPassWriteIndex: passIndex * 2,
      endOfPassWriteIndex: passIndex * 2 + 1,
    } : undefined;
    let passIndex = 0;
    for (const [stageIndex, { compute }] of pipelines.entries()) {
      const stage = stages[stageIndex];
      let pass = null;
      for (const [index, { pipeline, layout }] of skipCompute ? [] : compute.entries()) {
        if (!mergePasses || !pass) {
          pass = encoder.beginComputePass({ timestampWrites: timestamps() });
          passIndex += 1;
        }
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, stage.groups[index]);
        pass.dispatchWorkgroups(
          Math.ceil(stage.width / layout.stepX), Math.ceil(stage.height / layout.stepY));
        if (!mergePasses) { pass.end(); pass = null; }
      }
      if (pass) pass.end();
      const output = encoder.beginRenderPass({
        timestampWrites: timestamps(),
        colorAttachments: [{
          view: stage.intermediate ?? frame.target.createView(), loadOp: 'clear', storeOp: 'store',
          clearValue: [0, 0, 0, 1],
        }],
      });
      passIndex += 1;
      output.setPipeline(pipelines[stageIndex].render);
      output.setBindGroup(0, stage.present);
      output.draw(3);
      output.end();
    }
    if (timing) {
      encoder.resolveQuerySet(timing.querySet, 0, timing.passCount * 2, timing.resolve, 0);
      encoder.copyBufferToBuffer(timing.resolve, 0, timing.readback, 0, timing.passCount * 16);
    }
    return encoder;
  }

  const median = values => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  };

  async function loadVideoOnce(url) {
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    video.src = url;
    await new Promise((resolve, reject) => {
      video.addEventListener('loadeddata', resolve, { once: true });
      video.addEventListener('error', () => reject(new Error(`cannot load ${url}`)), { once: true });
    });
    video.currentTime = Math.min(1, video.duration * 0.25);
    await new Promise(resolve => video.addEventListener('seeked', resolve, { once: true }));
    return video;
  }

  async function prepare(config) {
    const gpu = await getGpu();
    gpu.errors.length = 0;
    const video = await loadVideo(config.video);
    const width = video.videoWidth;
    const height = video.videoHeight;
    const options = config.options ?? {};
    const targetSize = config.targetSize ?? [width * 2 ** config.models.length, height * 2 ** config.models.length];
    const pipelines = [];
    for (const [index, id] of config.models.entries()) {
      const model = globalThis.packedModels[id];
      if (!model) throw new Error(`unknown model ${id}`);
      const compute = await getModel(gpu, id, model, options);
      // Only the last stage draws to the output format, and only it uses the
      // output target size; earlier stages draw to the 2× rgba16float
      // intermediate, where the pixel lookup is exact.
      const last = index === config.models.length - 1;
      const render = await getPresentation(gpu, last ? (config.presentMode ?? 'pixel') : 'pixel',
        last ? gpu.canvasFormat : format, targetSize);
      pipelines.push({ compute, render });
    }
    const session = { textures: [] };
    allocate(gpu, session, width, height, pipelines, targetSize);
    const passCount = countPasses(pipelines, config.mergePasses, config.skipCompute);
    const timing = createTiming(gpu.device, passCount);
    return { gpu, video, session, pipelines, timing, passCount, width, height, targetSize };
  }

  // Times every pass of the pipeline over a number of frames.
  async function runBench(config) {
    const context = await prepare(config);
    const { gpu, video, session, pipelines, timing } = context;
    const iterations = config.iterations ?? 20;
    const warmup = config.warmup ?? 3;
    for (let index = 0; index < warmup; index++) {
      const encoder = encodeFrame(gpu, session.frame, pipelines, video, timing, config.mergePasses, config.skipCompute);
      gpu.device.queue.submit([encoder.finish()]);
      await readTiming(timing);
    }
    const samples = [];
    const walls = [];
    for (let index = 0; index < iterations; index++) {
      const started = performance.now();
      const encoder = encodeFrame(gpu, session.frame, pipelines, video, timing, config.mergePasses, config.skipCompute);
      gpu.device.queue.submit([encoder.finish()]);
      const durations = await readTiming(timing);
      walls.push(performance.now() - started);
      samples.push(durations);
    }
    const passMs = [];
    for (let pass = 0; pass < context.passCount; pass++) {
      passMs.push(median(samples.map(sample => sample[pass])));
    }
    const labels = [];
    for (const [stageIndex, { compute }] of pipelines.entries()) {
      if (config.skipCompute) {
        // Only the present passes run.
      } else if (config.mergePasses) {
        labels.push(`s${stageIndex} compute`);
      } else {
        compute.forEach((layer, index) => labels.push(`s${stageIndex} L${index} ${layer.scale.join('×')}`));
      }
      labels.push(`s${stageIndex} present`);
    }
    const result = {
      models: config.models,
      options: config.options ?? {},
      mergePasses: Boolean(config.mergePasses),
      skipCompute: Boolean(config.skipCompute),
      presentMode: config.presentMode ?? 'pixel',
      width: context.width,
      height: context.height,
      target: context.targetSize,
      passMs, labels,
      totalMs: passMs.reduce((total, value) => total + value, 0),
      wallMs: median(walls),
      codeLength: pipelines.flatMap(({ compute }) => compute.map(layer => layer.codeLength)),
      errors: gpu.errors.splice(0),
    };
    session.textures.forEach(texture => texture.destroy());
    timing.querySet.destroy();
    timing.resolve.destroy();
    timing.readback.destroy();
    return result;
  }

  // Renders the present pass and reads the target back as RGBA bytes.
  async function renderPresent(config) {
    const context = await prepare(config);
    const { gpu, video, session, pipelines } = context;
    const { frame } = session;
    const encoder = encodeFrame(gpu, frame, pipelines, video, undefined, config.mergePasses, false);
    const bytesPerRow = Math.ceil(frame.targetWidth * 4 / 256) * 256;
    const readback = gpu.device.createBuffer({
      size: bytesPerRow * frame.targetHeight,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    encoder.copyTextureToBuffer(
      { texture: frame.target }, { buffer: readback, bytesPerRow, rowsPerImage: frame.targetHeight },
      [frame.targetWidth, frame.targetHeight]);
    gpu.device.queue.submit([encoder.finish()]);
    await readback.mapAsync(GPUMapMode.READ);
    const padded = new Uint8Array(readback.getMappedRange());
    const pixels = new Uint8Array(frame.targetWidth * frame.targetHeight * 4);
    for (let row = 0; row < frame.targetHeight; row++) {
      pixels.set(padded.subarray(row * bytesPerRow, row * bytesPerRow + frame.targetWidth * 4), row * frame.targetWidth * 4);
    }
    readback.unmap();
    readback.destroy();
    session.textures.forEach(texture => texture.destroy());
    return { width: frame.targetWidth, height: frame.targetHeight, pixels, format: gpu.canvasFormat };
  }

  // Compares a candidate present pass against the 2× reference, sampled
  // bilinearly at the candidate's pixel centres.
  async function qualityCheck(config) {
    const reference = await renderPresent({ ...config, presentMode: 'pixel', targetSize: undefined });
    const candidate = await renderPresent(config);
    const scaleX = reference.width / candidate.width;
    const scaleY = reference.height / candidate.height;
    let total = 0;
    let worst = 0;
    let count = 0;
    for (let y = 0; y < candidate.height; y++) {
      const sourceY = (y + 0.5) * scaleY - 0.5;
      const y0 = Math.max(0, Math.min(reference.height - 1, Math.floor(sourceY)));
      const y1 = Math.min(reference.height - 1, y0 + 1);
      const fy = Math.max(0, Math.min(1, sourceY - y0));
      for (let x = 0; x < candidate.width; x++) {
        const sourceX = (x + 0.5) * scaleX - 0.5;
        const x0 = Math.max(0, Math.min(reference.width - 1, Math.floor(sourceX)));
        const x1 = Math.min(reference.width - 1, x0 + 1);
        const fx = Math.max(0, Math.min(1, sourceX - x0));
        const target = (y * candidate.width + x) * 4;
        for (let channel = 0; channel < 3; channel++) {
          const a = reference.pixels[(y0 * reference.width + x0) * 4 + channel];
          const b = reference.pixels[(y0 * reference.width + x1) * 4 + channel];
          const c = reference.pixels[(y1 * reference.width + x0) * 4 + channel];
          const d = reference.pixels[(y1 * reference.width + x1) * 4 + channel];
          const expected = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
          const difference = Math.abs(candidate.pixels[target + channel] - expected);
          total += difference;
          worst = Math.max(worst, difference);
          count += 1;
        }
      }
    }
    return {
      candidate: [candidate.width, candidate.height],
      reference: [reference.width, reference.height],
      meanAbs: total / count,
      maxAbs: worst,
    };
  }

  const layerCache = new Map();
  async function getLayerPipeline(gpu, id, model, index, options = {}) {
    const key = `${id}:${index}:${JSON.stringify(options)}`;
    if (!layerCache.has(key)) {
      layerCache.set(key, (async () => {
        const data = await decodeWeights(gpu, id, model.weights);
        const { layers } = model;
        const sizes = layers.map(([outX, outY], layer) => {
          const [inX, inY] = layers[layer - 1] ?? [1, 1];
          const kernelBytes = layer === 0 ? 8 : 32;
          return outX * outY * (9 * inX * inY * kernelBytes + 8) + 8;
        });
        let offset = 0;
        for (let layer = 0; layer < index; layer++) offset += sizes[layer];
        const code = convolutionShader(layers[index - 1], layers[index],
          new DataView(data, offset, sizes[index]), options);
        const pipeline = await gpu.device.createComputePipelineAsync({
          label: `${id}/${index}`,
          layout: 'auto',
          compute: { module: gpu.device.createShaderModule({ code }), entryPoint: 'computeMain' },
        });
        return {
          pipeline, codeLength: code.length,
          layout: convolutionLayout(options, layers[index - 1], layers[index]),
        };
      })());
    }
    return layerCache.get(key);
  }

  const videoCache = new Map();
  function loadVideo(url) {
    if (!videoCache.has(url)) videoCache.set(url, loadVideoOnce(url));
    return videoCache.get(url);
  }

  // Dispatches every variant of one layer inside the same command buffer, so
  // the per-iteration ratio to the reference cancels GPU clock drift.
  async function runLayerBench(config) {
    const gpu = await getGpu();
    gpu.errors.length = 0;
    const { device } = gpu;
    const video = await loadVideo(config.video);
    const model = globalThis.packedModels[config.model];
    if (!model) throw new Error(`unknown model ${config.model}`);
    const index = config.layerIndex;
    const [outX, outY] = model.layers[index];
    const [inX, inY] = model.layers[index - 1] ?? [1, 1];
    const stageScale = config.stageScale ?? 1;
    const width = video.videoWidth * stageScale;
    const height = video.videoHeight * stageScale;
    const session = { textures: [] };
    const makeTexture = (w, h, flags, textureFormat) => {
      const texture = device.createTexture({
        size: [w, h], format: textureFormat, usage: GPUTextureUsage.TEXTURE_BINDING | flags,
      });
      session.textures.push(texture);
      return texture;
    };
    const luma = index === 0;
    const input = makeTexture(width * inX, height * inY,
      luma && stageScale === 1 ? GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT : 0,
      luma ? 'rgba8unorm' : format);
    const output = makeTexture(width * outX, height * outY, GPUTextureUsage.STORAGE_BINDING, format);
    if (luma && stageScale === 1) {
      device.queue.copyExternalImageToTexture({ source: video }, { texture: input }, [width, height]);
    }
    const inputView = input.createView();
    const outputView = output.createView();
    const outputs = outX * outY;
    // A variant with `split` becomes several dispatches with disjoint output
    // lanes, so each thread keeps fewer accumulators.
    const passes = [];
    const skipped = [];
    const variantNames = [];
    for (const name of Object.keys(config.variants)) {
      const options = config.variants[name];
      const split = options.split ?? 1;
      if (outputs % split) { skipped.push(name); continue; }
      variantNames.push(name);
      const perThread = outputs / split;
      for (let part = 0; part < split; part++) {
        const laneRange = split === 1 ? undefined : [part * perThread, (part + 1) * perThread];
        passes.push({ name, options: { ...options, laneRange } });
      }
    }
    for (const pass of passes) {
      const layer = await getLayerPipeline(gpu, config.model, model, index, pass.options);
      pass.pipeline = layer.pipeline;
      pass.layout = layer.layout;
      pass.codeLength = layer.codeLength;
      pass.group = bind(device, layer.pipeline, [inputView, outputView]);
    }
    const timing = createTiming(device, passes.length);
    const run = async order => {
      const encoder = device.createCommandEncoder();
      order.forEach((pass, passIndex) => {
        const encoderPass = encoder.beginComputePass({
          timestampWrites: {
            querySet: timing.querySet,
            beginningOfPassWriteIndex: passIndex * 2,
            endOfPassWriteIndex: passIndex * 2 + 1,
          },
        });
        encoderPass.setPipeline(pass.pipeline);
        encoderPass.setBindGroup(0, pass.group);
        encoderPass.dispatchWorkgroups(
          Math.ceil(width / pass.layout.stepX), Math.ceil(height / pass.layout.stepY));
        encoderPass.end();
      });
      encoder.resolveQuerySet(timing.querySet, 0, passes.length * 2, timing.resolve, 0);
      encoder.copyBufferToBuffer(timing.resolve, 0, timing.readback, 0, passes.length * 16);
      device.queue.submit([encoder.finish()]);
      return readTiming(timing);
    };
    const warmup = config.warmup ?? 5;
    for (let index = 0; index < warmup; index++) await run(passes);
    const reference = variantNames.indexOf(config.reference ?? 'base');
    // Rotate through every position exactly once per round, so no variant
    // keeps a favourable slot in the frame.
    const rounds = config.rounds ?? 3;
    const iterations = config.iterations ?? rounds * variantNames.length;
    const samples = variantNames.map(() => []);
    const ratios = variantNames.map(() => []);
    for (let iteration = 0; iteration < iterations; iteration++) {
      const rotation = iteration % variantNames.length;
      const rotated = variantNames.map((_, offset) => variantNames[(offset + rotation) % variantNames.length]);
      const order = rotated.flatMap(name => passes.filter(pass => pass.name === name));
      const durations = await run(order);
      const totals = variantNames.map(() => 0);
      order.forEach((pass, passIndex) => { totals[variantNames.indexOf(pass.name)] += durations[passIndex]; });
      const referenceMs = reference < 0 ? undefined : totals[reference];
      totals.forEach((total, variantIndex) => {
        samples[variantIndex].push(total);
        if (referenceMs) ratios[variantIndex].push(total / referenceMs);
      });
    }
    session.textures.forEach(texture => texture.destroy());
    timing.querySet.destroy();
    timing.resolve.destroy();
    timing.readback.destroy();
    return {
      model: config.model, layerIndex: index, scale: [outX, outY], inputs: inX * inY,
      width, height, errors: gpu.errors.splice(0),
      variants: [
        ...variantNames.map((name, position) => ({
          name, options: config.variants[name],
          codeLength: passes.filter(pass => pass.name === name).reduce((total, pass) => total + pass.codeLength, 0),
          ms: median(samples[position]),
          ratio: ratios[position].length ? median(ratios[position]) : undefined,
        })),
        ...skipped.map(name => ({ name, options: config.variants[name], skipped: true })),
      ],
    };
  }

  // Compares one compute pass per layer against one pass per stage, both
  // encoded in the same command buffer with the present passes in place, so
  // the ratio cancels clock drift. The chain order alternates per round.
  async function runPassMergeBench(config) {
    const gpu = await getGpu();
    gpu.errors.length = 0;
    const { device } = gpu;
    const video = await loadVideo(config.video);
    const pipelines = [];
    for (const [index, id] of config.models.entries()) {
      const entry = globalThis.packedModels[id];
      if (!entry) throw new Error(`unknown model ${id}`);
      pipelines.push({
        compute: await getModel(gpu, id, entry, {}),
        // Only the last stage draws to the output format.
        render: await getPresentation(gpu, 'pixel',
          index === config.models.length - 1 ? gpu.canvasFormat : format, [0, 0]),
      });
    }
    const session = { textures: [] };
    allocate(gpu, session, video.videoWidth, video.videoHeight, pipelines);
    const { frame } = session;
    const layerCount = pipelines.reduce((total, { compute }) => total + compute.length, 0);
    const timing = createTiming(device, layerCount + pipelines.length);
    const chain = (encoder, merged, start) => {
      let passIndex = start;
      for (const [stageIndex, { compute, render }] of pipelines.entries()) {
        const stage = frame.stages[stageIndex];
        let pass = null;
        for (const [index, { pipeline, layout }] of compute.entries()) {
          if (!merged || !pass) {
            pass = encoder.beginComputePass({
              timestampWrites: {
                querySet: timing.querySet,
                beginningOfPassWriteIndex: passIndex * 2,
                endOfPassWriteIndex: passIndex * 2 + 1,
              },
            });
            passIndex += 1;
          }
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, stage.groups[index]);
          pass.dispatchWorkgroups(
            Math.ceil(stage.width / layout.stepX), Math.ceil(stage.height / layout.stepY));
          if (!merged) { pass.end(); pass = null; }
        }
        if (pass) pass.end();
        // The present pass keeps the real dependency between stages.
        const output = encoder.beginRenderPass({
          colorAttachments: [{
            view: stage.intermediate ?? frame.target.createView(),
            loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1],
          }],
        });
        output.setPipeline(render);
        output.setBindGroup(0, stage.present);
        output.draw(3);
        output.end();
      }
      return passIndex;
    };
    const encode = async mergedFirst => {
      device.queue.copyExternalImageToTexture({ source: video }, { texture: frame.source },
        [frame.width, frame.height]);
      const encoder = device.createCommandEncoder();
      const ranges = {};
      let cursor = 0;
      for (const which of mergedFirst ? ['merged', 'unmerged'] : ['unmerged', 'merged']) {
        const start = cursor;
        cursor = chain(encoder, which === 'merged', cursor);
        ranges[which] = [start, cursor];
      }
      encoder.resolveQuerySet(timing.querySet, 0, cursor * 2, timing.resolve, 0);
      encoder.copyBufferToBuffer(timing.resolve, 0, timing.readback, 0, cursor * 16);
      device.queue.submit([encoder.finish()]);
      const durations = await readTiming(timing);
      const sum = ([from, to]) => durations.slice(from, to).reduce((total, value) => total + value, 0);
      return { unmerged: sum(ranges.unmerged), merged: sum(ranges.merged) };
    };
    const rounds = config.rounds ?? 8;
    const warmup = config.warmup ?? 5;
    for (let index = 0; index < warmup; index++) await encode(index % 2 === 1);
    const unmerged = [];
    const merged = [];
    const ratios = { unmergedFirst: [], mergedFirst: [] };
    for (let round = 0; round < rounds; round++) {
      const mergedFirst = round % 2 === 1;
      const result = await encode(mergedFirst);
      unmerged.push(result.unmerged);
      merged.push(result.merged);
      ratios[mergedFirst ? 'mergedFirst' : 'unmergedFirst'].push(result.merged / result.unmerged);
    }
    session.textures.forEach(texture => texture.destroy());
    timing.querySet.destroy();
    timing.resolve.destroy();
    timing.readback.destroy();
    const ratioUnmergedFirst = median(ratios.unmergedFirst);
    const ratioMergedFirst = median(ratios.mergedFirst);
    return {
      models: config.models, layers: layerCount, stages: pipelines.length,
      unmergedMs: median(unmerged), mergedMs: median(merged),
      ratio: median(unmerged.map((value, index) => merged[index] / value)),
      ratioUnmergedFirst, ratioMergedFirst,
      // Whichever chain runs second looks faster, so the two orders bracket the
      // real effect; their geometric mean cancels the position discount.
      ratioCorrected: Math.sqrt(ratioUnmergedFirst * ratioMergedFirst),
      positionBias: Math.sqrt(ratioUnmergedFirst / ratioMergedFirst),
      errors: gpu.errors.splice(0),
    };
  }

  // Runs the whole pipeline with two option sets and compares the output bytes.
  async function compareVariants(config, optionsA, optionsB) {
    const a = await renderPresent({ ...config, options: optionsA });
    const b = await renderPresent({ ...config, options: optionsB });
    if (a.width !== b.width || a.height !== b.height) throw new Error('target size mismatch');
    let differing = 0;
    let worst = 0;
    for (let index = 0; index < a.pixels.length; index++) {
      const difference = Math.abs(a.pixels[index] - b.pixels[index]);
      if (difference) { differing += 1; worst = Math.max(worst, difference); }
    }
    return { differing, total: a.pixels.length, worst, size: [a.width, a.height] };
  }

  globalThis.cunnyBench = { runBench, runLayerBench, runPassMergeBench, qualityCheck, compareVariants, getGpu };
})();
