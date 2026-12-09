// Cross-platform dev runner: the TypeScript watcher, the API and the dashboard.
// Usage: npm run dev   (Ctrl+C stops everything)
//
// The API is restarted by this script, not by `node --watch`: after each successful compile it
// asks the running API to shut down (an IPC message, which also works on Windows where signals
// kill a process outright), waits until the API has closed the database, then starts it again.
// A clean close is what keeps the embedded database folder healthy.
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const coreDir = path.join(root, 'core-api');
const dashboardDir = path.join(root, 'dashboard');
// Run the tools' JS entry points with node directly: no shell wrapper, so stopping them stops
// the real process (on Windows, killing a cmd.exe wrapper leaves its children running).
// Each is resolved from its own workspace, so it is the same version `npm run build` uses.
const tscBin = createRequire(path.join(coreDir, 'package.json')).resolve('typescript/bin/tsc');
// vite's "exports" hide its bin file from resolve(), so locate the package folder instead.
const viteBin = path.join(
  path.dirname(createRequire(path.join(dashboardDir, 'package.json')).resolve('vite/package.json')),
  'bin',
  'vite.js',
);

const API_STOP_TIMEOUT_MS = 12_000;
let stopping = false;
let api = null;
let apiRestartPending = false;
const others = [];

function prefixOutput(label, child) {
  const prefix = `[${label}] `;
  for (const stream of [child.stdout, child.stderr]) {
    if (!stream) continue;
    let rest = '';
    stream.on('data', (chunk) => {
      const lines = (rest + chunk.toString()).split(/\r?\n/);
      rest = lines.pop() ?? '';
      for (const line of lines) if (line.trim()) process.stdout.write(prefix + line + '\n');
    });
  }
}

function startProcess(label, args, cwd, extra = {}) {
  const child = spawn(process.execPath, args, {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe', ...(extra.ipc ? ['ipc'] : [])],
    env: process.env,
  });
  prefixOutput(label, child);
  return child;
}

function copyPrompts() {
  spawnSync(process.execPath, ['scripts/copy-prompts.js'], { cwd: coreDir, stdio: 'inherit' });
}

function startApi() {
  api = startProcess('api', ['dist/index.js'], coreDir, { ipc: true });
  const self = api;
  self.on('exit', (code) => {
    if (api === self) api = null;
    if (!stopping && !apiRestartPending) {
      process.stdout.write(
        `[api] exited with code ${code}. It restarts after the next successful compile.\n`,
      );
    }
  });
}

// Asks the API to shut down cleanly and resolves once it has exited (or was killed after a timeout).
function stopApi() {
  const child = api;
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      process.stdout.write('[api] did not stop in time; killing it\n');
      child.kill();
    }, API_STOP_TIMEOUT_MS);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      child.send({ type: 'shutdown' });
    } catch {
      child.kill();
    }
  });
}

let restartChain = Promise.resolve();
function restartApi() {
  restartChain = restartChain.then(async () => {
    if (stopping) return;
    apiRestartPending = true;
    if (api) process.stdout.write('[dev] code changed; restarting the API\n');
    await stopApi();
    apiRestartPending = false;
    if (!stopping) startApi();
  });
}

// One full build first, so dist/ exists and compile errors show before anything starts.
const build = spawnSync(process.execPath, [tscBin, '-p', 'tsconfig.build.json'], {
  cwd: coreDir,
  stdio: 'inherit',
});
if (build.status !== 0) {
  console.error('Build failed; fix the errors above and run npm run dev again.');
  process.exit(build.status ?? 1);
}
copyPrompts();

// The watcher. Its first pass rewrites every file, so the API starts after that pass, and then
// restarts only after a compile that ended with 0 errors.
const tsc = startProcess(
  'tsc',
  [tscBin, '-p', 'tsconfig.build.json', '--watch', '--preserveWatchOutput'],
  coreDir,
);
others.push(tsc);
tsc.stdout.on('data', (chunk) => {
  const text = chunk.toString();
  const found = /Found (\d+) errors?\. Watching for file changes/.exec(text);
  if (!found) return;
  if (found[1] === '0') {
    copyPrompts();
    restartApi();
  } else if (api) {
    process.stdout.write('[dev] compile errors; the API keeps running the last good build\n');
  }
});

const dashboard = startProcess(
  'dashboard',
  [viteBin, '--port', '5173', '--host', '127.0.0.1', '--strictPort'],
  dashboardDir,
);
others.push(dashboard);
dashboard.on('exit', (code) => {
  if (!stopping) process.stdout.write(`[dashboard] exited with code ${code}\n`);
});

async function stop() {
  if (stopping) return;
  stopping = true;
  process.stdout.write('[dev] stopping (waiting for the API to close the database)\n');
  await restartChain.catch(() => undefined);
  await stopApi();
  for (const child of others) if (child.exitCode === null) child.kill();
  process.exit(0);
}

process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
process.on('SIGBREAK', () => void stop());
process.on('SIGHUP', () => void stop());
