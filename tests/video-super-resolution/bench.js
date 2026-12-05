// SPDX-License-Identifier: MIT
// In-page benchmark for the CuNNy WebGPU pipeline. Times every pass with
// timestamp queries so shader and dispatch variants can be compared.
(() => {
  'use strict';

  const { convolutionShader, convolutionLayout } = globalThis.cunnyShaderLab;
  const format = 'rgba16float';

  const presentationShader = mode => `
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
      let uv = position.xy / (2.0 * vec2f(textureDimensions(source)));
      let rgb = textureSampleLevel(source, linearSampler, uv, 0.0).rgb;
      ${mode === 'uv' ? `
      // Residuals hold a 2×2 block per source pixel, so pick by output pixel.
      let index = vec2u(floor(uv * 2.0 * vec2f(textureDimensions(residuals))));
      let packed = textureLoad(residuals, index / 2u, 0);
      let delta = packed[(index.x & 1u) + 2u * (index.y & 1u)];` : `
      let pixel = vec2u(position.xy);
      let packed = textureLoad(residuals, pixel / 2u, 0);
      // RGBA holds the residuals for a 2×2 block in row-major order.
      let delta = packed[(pixel.x & 1u) + 2u * (pixel.y & 1u)];`}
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
          built.push({ pipeline, scale, layout: convolutionLayout(options), codeLength: code.length });
        }
        return built;
      })());
    }
    return gpu.models.get(key);
  }

  function getPresentation(gpu, mode, outputFormat) {
    const key = `${mode}:${outputFormat}`;
    if (!gpu.presentations.has(key)) {
      const module = gpu.device.createShaderModule({ code: presentationShader(mode) });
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

  async function loadVideo(url) {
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
    const video = await loadVideo(config.video);
    const width = video.videoWidth;
    const height = video.videoHeight;
    const options = config.options ?? {};
    const pipelines = [];
    for (const [index, id] of config.models.entries()) {
      const model = globalThis.packedModels[id];
      if (!model) throw new Error(`unknown model ${id}`);
      const compute = await getModel(gpu, id, model, options);
      // Only the last stage draws to the output format; earlier stages draw to
      // the rgba16float intermediate.
      const render = await getPresentation(gpu, config.presentMode ?? 'pixel',
        index === config.models.length - 1 ? gpu.canvasFormat : format);
      pipelines.push({ compute, render });
    }
    const session = { textures: [] };
    const targetSize = config.targetSize ?? [width * 2 ** pipelines.length, height * 2 ** pipelines.length];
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

  globalThis.cunnyBench = { runBench, qualityCheck, getGpu };
})();
