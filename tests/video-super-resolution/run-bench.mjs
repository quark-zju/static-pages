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

const experiments = {
  landscape: Object.keys(cases).map(name => ({ name, case: name, variant: 'base' })),
  shader: [
    ...['1080p-2x', '1080p-2x-fast', '1080p-2x-quality', '360p-4x', '360p-4x-fast']
      .flatMap(name => ['base', 'nested', 'tile', 'coarsen2', 'coarsen4', 'coarsen4tile', 'wg16x4', 'wg32x2', 'merged']
        .map(variant => ({ name: `${name} ${variant}`, case: name, variant }))),
  ],
  present: [
    { name: '1080p-2x present 2x canvas', case: '1080p-2x-fast', variant: 'base' },
    { name: '1080p-2x present 1.1x canvas', case: '1080p-2x-fast', variant: 'base',
      presentMode: 'uv', targetScale: 1.1, quality: true },
    { name: '1080p-2x present 1.5x canvas', case: '1080p-2x-fast', variant: 'base',
      presentMode: 'uv', targetScale: 1.5, quality: true },
    { name: '360p-4x present 4x canvas', case: '360p-4x-fast', variant: 'base' },
    { name: '360p-4x present 2.2x canvas', case: '360p-4x-fast', variant: 'base',
      presentMode: 'uv', targetScale: 1.1, quality: true },
  ],
};

const args = Object.fromEntries(process.argv.slice(2).map(arg => {
  const [key, value = 'true'] = arg.replace(/^--/, '').split('=');
  return [key, value];
}));
const experimentName = args.experiment ?? 'landscape';
const iterations = Number(args.iterations ?? 20);
const experiment = experiments[experimentName];
if (!experiment) throw new Error(`unknown experiment ${experimentName}`);
const selected = experiment.filter(entry => !args.filter || entry.name.includes(args.filter));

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

  const results = [];
  for (const entry of selected) {
    const target = cases[entry.case];
    const config = {
      video: pathToFileURL(target.video).href,
      models: target.models,
      iterations,
      warmup: 3,
      ...variants[entry.variant],
      ...(entry.presentMode ? { presentMode: entry.presentMode } : {}),
    };
    if (entry.targetScale) {
      const [width, height] = target.models.length === 1 ? [1920, 1080] : [640, 360];
      config.targetSize = [Math.round(width * entry.targetScale), Math.round(height * entry.targetScale)];
    }
    const started = Date.now();
    let result;
    try {
      result = await chrome.evaluate(`globalThis.cunnyBench.runBench(${JSON.stringify(config)})`);
      if (entry.quality) {
        result.quality = await chrome.evaluate(`globalThis.cunnyBench.qualityCheck(${JSON.stringify(config)})`);
      }
    } catch (error) {
      console.log(`${entry.name}: FAILED ${error.message.split('\n')[0]}`);
      continue;
    }
    results.push({ name: entry.name, ...result });
    const passes = result.labels.map((label, index) => `${label}=${result.passMs[index].toFixed(2)}`).join('  ');
    console.log(`${entry.name}  ${result.width}x${result.height}->${result.target.join('x')}  total=${result.totalMs.toFixed(2)}ms wall=${result.wallMs.toFixed(2)}ms  [${passes}]` +
      (result.quality ? `  quality mean=${result.quality.meanAbs.toFixed(3)} max=${result.quality.maxAbs.toFixed(1)}` : '') +
      (result.errors?.length ? `  ERRORS: ${result.errors[0].slice(0, 200)}` : '') +
      `  (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  }
  if (args.out) {
    fs.writeFileSync(args.out, `${JSON.stringify(results, null, 2)}\n`);
    console.log(`wrote ${args.out}`);
  }
} finally {
  await chrome.close();
}
