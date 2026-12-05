// SPDX-License-Identifier: MIT
// Minimal Chrome DevTools Protocol client over --remote-debugging-pipe, so the
// benchmark needs no sockets and no npm dependencies.
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const chromePath = process.env.CHROME_PATH
  ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export async function launchChrome({ profile = 'cunny-bench', extraArgs = [] } = {}) {
  const userDataDir = path.join(os.tmpdir(), profile);
  const child = spawn(chromePath, [
    '--headless=new',
    '--enable-unsafe-webgpu',
    '--use-angle=metal',
    '--remote-debugging-pipe',
    `--user-data-dir=${userDataDir}`,
    '--allow-file-access-from-files',
    '--autoplay-policy=no-user-gesture-required',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-breakpad',
    '--disable-background-networking',
    ...extraArgs,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] });

  const toChrome = child.stdio[3];
  const fromChrome = child.stdio[4];
  let buffer = '';
  let sequence = 0;
  const pending = new Map();
  const listeners = new Set();
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });

  fromChrome.on('data', chunk => {
    buffer += chunk.toString();
    let end;
    while ((end = buffer.indexOf('\0')) >= 0) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      if (message.id !== undefined && pending.has(message.id)) {
        const { resolve, reject, method } = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) reject(new Error(`${method}: ${message.error.message}`));
        else resolve(message.result);
      } else {
        for (const listener of listeners) listener(message);
      }
    }
  });

  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject, method });
    toChrome.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
  });

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);

  await page('Runtime.enable');
  await page('Page.enable');

  const logs = [];
  listeners.add(message => {
    if (message.method === 'Runtime.consoleAPICalled') {
      const text = message.params.args.map(arg => arg.value ?? arg.description ?? '').join(' ');
      logs.push(text);
      if (process.env.BENCH_VERBOSE) console.log('[page]', text);
    } else if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails;
      const text = details.exception?.description ?? details.text;
      logs.push(`exception: ${text}`);
      console.error('[page exception]', text);
    }
  });

  async function navigate(url) {
    const loaded = new Promise(resolve => {
      const listener = message => {
        if (message.method === 'Page.loadEventFired') { listeners.delete(listener); resolve(); }
      };
      listeners.add(listener);
    });
    await page('Page.navigate', { url });
    await loaded;
  }

  // Evaluates an async expression in the page and returns its JSON value.
  async function evaluate(expression, { timeout = 600000 } = {}) {
    const result = await page('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true, timeout,
    });
    if (result.exceptionDetails) {
      const details = result.exceptionDetails;
      throw new Error(details.exception?.description ?? details.text);
    }
    return result.result.value;
  }

  return {
    logs, navigate, evaluate, stderr: () => stderr,
    async close() {
      toChrome.end();
      child.kill('SIGKILL');
      await new Promise(resolve => child.once('exit', resolve));
    },
  };
}
