// SPDX-License-Identifier: MIT
// Runs the WebGPU benchmark matrix in headless Chrome and prints per-pass
// timings. Usage:
//   node run-bench.mjs [--experiment=landscape|shader|present] [--filter=text]
//                      [--iterations=20] [--out=file.json] [--verbose]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchChrome } from './cdp.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const userscriptPath = path.join(here, '../../public/userscripts/video-super-resolution.user.js');
const userscript = fs.readFileSync(userscriptPath, 'utf8');

function extractModels(source) {
  const start = source.indexOf('const packedModels = {');
  if (start < 0) throw new Error('packedModels not found');
  const end = source.indexOf('\n  };', start);
  if (end < 0) throw new Error('packedModels end not found');
  return source.slice(start, end + 5);
}

const videos = {
  '1080p': '/Users/quark/Downloads/12006408_1920_1080_24fps.mp4',
  '360p': '/Users/quark/Downloads/12647587_640_360_50fps.mp4',
};

const variants = {
  base: {},
  nested: { options: { tileLoop: 'nested' } },
  tile: { options: { tile: 'always' } },
  coarsen2: { options: { coarsen: [2, 1] } },
  coarsen4: { options: { coarsen: [2, 2] } },
  coarsen2nested: { options: { coarsen: [2, 1], tileLoop: 'nested' } },
  coarsen4nested: { options: { coarsen: [2, 2], tileLoop: 'nested' } },
  coarsen4tile: { options: { coarsen: [2, 2], tile: 'always', tileLoop: 'nested' } },
  wg16x4: { options: { workgroup: [16, 4] } },
  wg32x2: { options: { workgroup: [32, 2] } },
  wg4x16: { options: { workgroup: [4, 16] } },
  // Coarsening without the tile: no workgroup storage, so occupancy is not
  // limited by the larger halo.
  notile: { options: { tile: 'never' } },
  coarsen2notile: { options: { coarsen: [2, 1], tile: 'never' } },
  coarsen4notile: { options: { coarsen: [2, 2], tile: 'never' } },
  // Diagnostic: does the loss come from the shared constants or from the
  // extra accumulators?
  coarsen2inline: { options: { coarsen: [2, 1], constants: 'inline' } },
  coarsen2inlinenotile: { options: { coarsen: [2, 1], constants: 'inline', tile: 'never' } },
  // The opposite direction: split the output lanes across more dispatches so
  // each thread keeps fewer accumulators.
  split2: { options: { split: 2 } },
  split4: { options: { split: 4 } },
  split8: { options: { split: 8 } },
  split2nested: { options: { split: 2, tileLoop: 'nested' } },
  merged: { mergePasses: true },
};

const cases = {
  '1080p-2x': { video: videos['1080p'], models: ['veryfastSoft'] },
  '1080p-2x-fast': { video: videos['1080p'], models: ['fast'] },
  '1080p-2x-quality': { video: videos['1080p'], models: ['quality'] },
  '1080p-2x-ds4x24': { video: videos['1080p'], models: ['ds4x24'] },
  '1080p-2x-ds8x32': { video: videos['1080p'], models: ['ds8x32'] },
  '360p-4x': { video: videos['360p'], models: ['veryfastSoft', 'veryfastSoft'] },
  '360p-4x-fast': { video: videos['360p'], models: ['fast', 'fast'] },
  '360p-4x-quality': { video: videos['360p'], models: ['quality', 'quality'] },
};

const layerCases = [
  { model: 'veryfastSoft', layerIndex: 0 },
  { model: 'veryfastSoft', layerIndex: 1 },
  { model: 'veryfastSoft', layerIndex: 2 },
  { model: 'fast', layerIndex: 1 },
  { model: 'fast', layerIndex: 2 },
  { model: 'quality', layerIndex: 1 },
  { model: 'quality', layerIndex: 5 },
  { model: 'ds4x24', layerIndex: 1 },
  { model: 'ds4x24', layerIndex: 5 },
  { model: 'ds8x32', layerIndex: 1 },
  { model: 'ds8x32', layerIndex: 9 },
];
const layerVariants = Object.fromEntries(Object.entries(variants)
  .filter(([name, entry]) => entry.options || name === 'base')
  .map(([name, entry]) => [name, entry.options ?? {}]));

const focusVariants = {
  base: {},
  wg16x4: { workgroup: [16, 4] },
  split2: { split: 2 },
  wg16x4split2: { workgroup: [16, 4], split: 2 },
  wg16x4split2nested: { workgroup: [16, 4], split: 2, tileLoop: 'nested' },
};

const experiments = {
  landscape: Object.keys(cases).map(name => ({ name, case: name, variant: 'base' })),
  shader: [
    ...['1080p-2x', '1080p-2x-fast', '1080p-2x-quality', '360p-4x', '360p-4x-fast']
      .flatMap(name => ['base', 'nested', 'tile', 'coarsen2', 'coarsen4', 'coarsen4tile', 'wg16x4', 'wg32x2', 'merged']
        .map(variant => ({ name: `${name} ${variant}`, case: name, variant }))),
  ],
  // Paired comparison of one compute pass per layer against a single pass.
  merge: ['1080p-2x', '1080p-2x-fast', '1080p-2x-quality', '360p-4x', '360p-4x-fast']
    .map(name => ({ name: `${name} merge`, case: name })),
  // Paired per-layer comparison: every variant runs in the same frame, so the
  // ratio to the baseline is immune to GPU clock drift.
  layers: layerCases.map(entry => ({ name: `${entry.model} L${entry.layerIndex}`, layer: entry })),
  // Same comparison restricted to the variants that looked promising, with
  // more rounds for a tighter estimate.
  focus: [
    { model: 'ds8x32', layerIndex: 1 },
    { model: 'ds4x24', layerIndex: 1 },
    { model: 'quality', layerIndex: 1 },
    { model: 'fast', layerIndex: 1 },
    { model: 'veryfastSoft', layerIndex: 1 },
    { model: 'ds8x32', layerIndex: 9 },
  ].map(entry => ({ name: `${entry.model} L${entry.layerIndex}`, layer: entry, variants: focusVariants })),
  // Same shaders repeated, to measure the noise floor of the harness.
  noise: ['base', 'nested', 'base', 'nested', 'base', 'nested']
    .map((variant, index) => ({ name: `noise ${index} ${variant}`, case: '1080p-2x', variant })),
  heavy: [
    ...['1080p-2x-ds4x24', '1080p-2x-ds8x32']
      .flatMap(name => ['base', 'nested', 'coarsen2', 'coarsen4', 'coarsen4tile']
        .map(variant => ({ name: `${name} ${variant}`, case: name, variant }))),
  ],
  present: [
    { name: '1080p-2x present-only 2x canvas', case: '1080p-2x-fast', variant: 'base', skipCompute: true },
    { name: '1080p-2x present-only 1.5x canvas', case: '1080p-2x-fast', variant: 'base',
      skipCompute: true, presentMode: 'uv', targetScale: 1.5, quality: true },
    { name: '1080p-2x present-only 1.1x canvas', case: '1080p-2x-fast', variant: 'base',
      skipCompute: true, presentMode: 'uv', targetScale: 1.1, quality: true },
    { name: '360p-4x present-only 4x canvas', case: '360p-4x-fast', variant: 'base', skipCompute: true },
    { name: '360p-4x present-only 2.2x canvas', case: '360p-4x-fast', variant: 'base',
      skipCompute: true, presentMode: 'uv', targetScale: 2.2, quality: true },
  ],
};

const args = Object.fromEntries(process.argv.slice(2).map(arg => {
  const [key, value = 'true'] = arg.replace(/^--/, '').split('=');
  return [key, value];
}));
const experimentName = args.experiment ?? 'landscape';
const iterations = Number(args.iterations ?? 20);
const rounds = Number(args.rounds ?? 3);
const experiment = experiments[experimentName];
if (!experiment) throw new Error(`unknown experiment ${experimentName}`);
const selected = experiment.filter(entry => !args.filter || entry.name.includes(args.filter));
console.log(`experiment ${experimentName}: ${selected.length} entries, ${iterations} iterations, ${rounds} rounds`);

function buildConfig(entry) {
  const target = cases[entry.case];
  const config = {
    video: pathToFileURL(target.video).href,
    models: target.models,
    iterations,
    warmup: 3,
    ...variants[entry.variant],
    ...(entry.presentMode ? { presentMode: entry.presentMode } : {}),
    ...(entry.skipCompute ? { skipCompute: true } : {}),
  };
  if (entry.targetScale) {
    // Absolute multiple of the source size, independent of the stage count.
    const [width, height] = target.models.length === 1 ? [1920, 1080] : [640, 360];
    config.targetSize = [Math.round(width * entry.targetScale), Math.round(height * entry.targetScale)];
  }
  return config;
}

const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

// GPU clocks ramp up under sustained load, so warm the device before timing.
// Layer experiments warm up inside runLayerBench instead.
const warmConfig = selected[0]?.case === undefined ? undefined
  : { ...buildConfig(selected[0]), iterations: 1, warmup: 40 };

const chrome = await launchChrome({ profile: `cunny-bench-${process.pid}` });
try {
  await chrome.navigate(pathToFileURL(path.join(here, 'bench.html')).href);
  await chrome.evaluate(`globalThis.packedModels = (() => { ${extractModels(userscript)}
    return packedModels; })(); undefined`);
  const info = await chrome.evaluate(`(async () => {
    const { adapter } = await globalThis.cunnyBench.getGpu();
    const i = adapter.info ?? {};
    return JSON.stringify({
      vendor: i.vendor, architecture: i.architecture,
      workgroupStorage: adapter.limits.maxComputeWorkgroupStorageSize,
    });
  })()`);
  console.log(`adapter: ${info}`);
  if (warmConfig) await chrome.evaluate(`globalThis.cunnyBench.runBench(${JSON.stringify(warmConfig)})`);

  const collected = new Map();
  const failures = new Map();
  if (experimentName === 'layers' || experimentName === 'focus') {
    for (const entry of selected) {
      const config = {
        video: pathToFileURL(videos['1080p']).href,
        model: entry.layer.model,
        layerIndex: entry.layer.layerIndex,
        stageScale: entry.layer.stageScale ?? 1,
        variants: entry.variants ?? layerVariants,
        rounds: Number(args.rounds ?? 5),
      };
      try {
        const result = await chrome.evaluate(`globalThis.cunnyBench.runLayerBench(${JSON.stringify(config)})`);
        const base = result.variants.find(variant => variant.name === 'base');
        console.log(`\n${entry.name}  ${result.inputs}->${result.scale.join('×')}  ${result.width}x${result.height}  ` +
          `base=${base ? base.ms.toFixed(2) : '?'}ms`);
        for (const variant of result.variants) {
          if (variant.skipped) {
            console.log(`  ${variant.name.padEnd(16)} skipped (outputs not divisible)`);
            continue;
          }
          const delta = variant.ratio === undefined ? '' :
            `  ratio=${variant.ratio.toFixed(3)} (${((variant.ratio - 1) * 100 >= 0 ? '+' : '') + ((variant.ratio - 1) * 100).toFixed(1)}%)`;
          console.log(`  ${variant.name.padEnd(20)} ${variant.ms.toFixed(2).padStart(7)}ms${delta}  wgsl=${(variant.codeLength / 1024).toFixed(0)}KB`);
        }
        if (result.errors.length) console.log(`  ERRORS: ${result.errors[0].slice(0, 200)}`);
        collected.set(entry.name, { entry, results: [result] });
      } catch (error) {
        console.log(`${entry.name}: FAILED ${error.message.split('\n')[0]}`);
        failures.set(entry.name, error.message.split('\n')[0]);
      }
    }
    if (args.out) {
      fs.mkdirSync(path.dirname(args.out), { recursive: true });
      fs.writeFileSync(args.out, `${JSON.stringify([...collected.values()].map(({ results }) => results[0]), null, 2)}\n`);
      console.log(`wrote ${args.out}`);
    }
  } else if (experimentName === 'merge') {
    for (const entry of selected) {
      const target = cases[entry.case];
      const config = {
        video: pathToFileURL(target.video).href,
        models: target.models,
        rounds: Number(args.rounds ?? 8),
      };
      try {
        const result = await chrome.evaluate(`globalThis.cunnyBench.runPassMergeBench(${JSON.stringify(config)})`);
        console.log(`${entry.name}  layers=${result.layers} stages=${result.stages}  ` +
          `unmerged=${result.unmergedMs.toFixed(2)}ms  merged=${result.mergedMs.toFixed(2)}ms  ` +
          `corrected=${result.ratioCorrected.toFixed(3)} (${((result.ratioCorrected - 1) * 100 >= 0 ? '+' : '') + ((result.ratioCorrected - 1) * 100).toFixed(1)}%)  ` +
          `[unmerged-first ${result.ratioUnmergedFirst.toFixed(3)}, merged-first ${result.ratioMergedFirst.toFixed(3)}, ` +
          `position bias ${result.positionBias.toFixed(3)}]` +
          (result.errors.length ? `  ERRORS: ${result.errors[0].slice(0, 160)}` : ''));
      } catch (error) {
        console.log(`${entry.name}: FAILED ${error.message.split('\n')[0]}`);
      }
    }
  } else {
  for (let round = 0; round < rounds; round++) {
    for (const entry of selected) {
      const config = buildConfig(entry);
      try {
        const result = await chrome.evaluate(`globalThis.cunnyBench.runBench(${JSON.stringify(config)})`);
        if (!collected.has(entry.name)) collected.set(entry.name, { entry, results: [] });
        collected.get(entry.name).results.push(result);
      } catch (error) {
        failures.set(entry.name, error.message.split('\n')[0]);
      }
    }
  }

  const rows = [];
  for (const { entry, results } of collected.values()) {
    const first = results[0];
    const passMs = first.labels.map((_, index) => median(results.map(result => result.passMs[index])));
    const computeMs = first.labels.reduce((total, label, index) =>
      (label.includes('present') ? total : total + passMs[index]), 0);
    const quality = results.find(result => result.quality)?.quality;
    rows.push({
      name: entry.name, models: first.models, size: `${first.width}x${first.height}`,
      target: first.target.join('x'), labels: first.labels, passMs, computeMs,
      totalMs: passMs.reduce((total, value) => total + value, 0),
      wallMs: median(results.map(result => result.wallMs)),
      quality, errors: results.flatMap(result => result.errors ?? []),
      codeLength: first.codeLength,
    });
  }
  for (const [name, message] of failures) console.log(`${name}: FAILED ${message}`);
  if (experimentName === 'layers' || experimentName === 'focus') {
    for (const [name, message] of failures) console.log(`${name}: FAILED ${message}`);
  }
  for (const row of rows) {
    const passes = row.labels.map((label, index) => `${label}=${row.passMs[index].toFixed(2)}`).join('  ');
    console.log(`${row.name}  ${row.size}->${row.target}  compute=${row.computeMs.toFixed(2)}ms wall=${row.wallMs.toFixed(2)}ms  [${passes}]` +
      (row.quality ? `  quality mean=${row.quality.meanAbs.toFixed(3)} max=${row.quality.maxAbs.toFixed(1)}` : '') +
      (row.errors.length ? `  ERRORS: ${row.errors[0].slice(0, 160)}` : ''));
  }
  if (args.out) {
    fs.mkdirSync(path.dirname(args.out), { recursive: true });
    fs.writeFileSync(args.out, `${JSON.stringify(rows, null, 2)}\n`);
    console.log(`wrote ${args.out}`);
  }
  }
} finally {
  await chrome.close();
}
