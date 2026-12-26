/**
 * Prelude on one port: the page, the API, the live event stream and every design's
 * prototype. The page and the prototypes each have a Vite server in middleware mode.
 * open.mjs starts it, and it stops when its page is closed (lifetime.ts).
 */
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { type Plugin, createServer as createViteServer } from 'vite';
import { PROTOTYPE_BASE, type Place, type ProjectDetail } from '../shared/protocol.js';
import { buildPrompt, isBusy, startTurn, stopAllTurns, stopTurn } from './agent.js';
import { publish, subscribe } from './events.js';
import { expectPage, whenClosed } from './lifetime.js';
import { APP, CACHE, DESIGNS, PLUGIN, PORT, PROJECT, VERSION, isInside } from './places.js';
import { changedSince, ensureScaffold, hasPrototype, reportRuntime } from './prototype.js';
import {
  BadRequestError,
  NotFoundError,
  createProject,
  deleteProject,
  freezeRevision,
  listProjects,
  readChat,
  readDraft,
  readMeta,
  updateMeta,
  writeDraft,
} from './store.js';

/** Set while working on Prelude itself: its page then follows changes to its code. */
const DEVELOPING = process.env.PRELUDE_DEV === '1';
/** How many ports to try, from PORT up. open.mjs looks for Prelude on the same ones. */
const PORTS = 10;
const MAX_BODY = 32 * 1024 * 1024;

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new BadRequestError('The request is too large.');
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (typeof value !== 'object' || value === null) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new BadRequestError('The request body is not JSON.');
  }
}

function pngFromDataUrl(value: unknown): Buffer {
  const match = typeof value === 'string' ? /^data:image\/png;base64,(.+)$/.exec(value) : null;
  if (!match) throw new BadRequestError('The build needs a PNG snapshot of the drawing.');
  return Buffer.from(match[1]!, 'base64');
}

async function detail(id: string): Promise<ProjectDetail> {
  const [meta, draft, chat] = await Promise.all([readMeta(id), readDraft(id), readChat(id)]);
  return { meta, draft, chat, busy: isBusy(id) };
}

async function api(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
  const method = req.method ?? 'GET';
  const parts = pathname.split('/').filter(Boolean).slice(1); // after "api"

  if (parts[0] === 'info' && method === 'GET') {
    const place: Place = { version: VERSION, project: path.basename(PROJECT) || PROJECT, folder: DESIGNS };
    return send(res, 200, place);
  }
  // open.mjs found Prelude already running here, and is about to show the page again.
  if (parts[0] === 'expect' && method === 'POST') {
    expectPage();
    return send(res, 200, { ok: true });
  }
  if (parts[0] !== 'projects') throw new NotFoundError('No such address.');

  if (parts.length === 1) {
    if (method === 'GET') return send(res, 200, await listProjects());
    if (method === 'POST') {
      const body = await readBody(req);
      const meta = await createProject(String(body.name ?? ''));
      publish({ type: 'projects' });
      return send(res, 201, meta);
    }
  }

  const id = parts[1]!;
  const action = parts[2];

  if (action === undefined) {
    if (method === 'GET') return send(res, 200, await detail(id));
    if (method === 'PATCH') {
      const body = await readBody(req);
      const name = String(body.name ?? '').trim();
      if (name === '') throw new BadRequestError('Give the design a name.');
      const meta = await updateMeta(id, { name });
      publish({ type: 'meta', project: id, meta });
      publish({ type: 'projects' });
      return send(res, 200, meta);
    }
    if (method === 'DELETE') {
      stopTurn(id);
      await deleteProject(id);
      publish({ type: 'projects' });
      return send(res, 200, { ok: true });
    }
  }

  if (action === 'draft' && method === 'PUT') {
    await writeDraft(id, await readBody(req));
    return send(res, 200, { ok: true });
  }

  if (action === 'build' && method === 'POST') {
    const body = await readBody(req);
    if (isBusy(id)) return send(res, 409, { error: 'The agent is still working. Stop it first, or wait.' });
    const snapshot = pngFromDataUrl(body.snapshot);
    const before = await readMeta(id);
    const revision = await freezeRevision(id, snapshot);
    await ensureScaffold(id, before.name);
    const meta = await readMeta(id);
    publish({ type: 'meta', project: id, meta });
    startTurn(id, {
      prompt: buildPrompt(revision),
      shown: {
        kind: 'notice',
        text: revision === 1 ? 'Build the prototype from revision 1 of the drawing.' : `Update the prototype to revision ${revision} of the drawing.`,
        at: new Date().toISOString(),
      },
      model: typeof body.model === 'string' ? body.model : undefined,
    });
    return send(res, 202, meta);
  }

  if (action === 'chat' && method === 'POST') {
    const body = await readBody(req);
    const text = String(body.text ?? '').trim();
    if (text === '') throw new BadRequestError('Write a message first.');
    if (isBusy(id)) return send(res, 409, { error: 'The agent is still working. Stop it first, or wait.' });
    const meta = await readMeta(id);
    if (hasPrototype(id)) await ensureScaffold(id, meta.name);
    startTurn(id, {
      prompt: text,
      shown: { kind: 'user', text, at: new Date().toISOString() },
      model: typeof body.model === 'string' ? body.model : undefined,
    });
    return send(res, 202, { ok: true });
  }

  if (action === 'stop' && method === 'POST') {
    return send(res, 200, { stopped: stopTurn(id) });
  }

  if (action === 'changed-since' && method === 'GET') {
    const time = Number(new URL(req.url ?? '/', 'http://localhost').searchParams.get('time'));
    return send(res, 200, { changed: await changedSince(id, time) });
  }

  if (action === 'runtime' && method === 'POST') {
    await readMeta(id);
    reportRuntime(id, await readBody(req));
    return send(res, 200, { ok: true });
  }

  throw new NotFoundError('No such address.');
}

const server = http.createServer();
const REACT_DEPS = ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'];

/** The page itself. */
const pageVite = await createViteServer({
  configFile: false,
  root: APP,
  cacheDir: path.join(CACHE, 'page'),
  appType: 'mpa',
  plugins: [react()],
  server: { middlewareMode: true, hmr: { server }, fs: { allow: [PLUGIN] }, watch: DEVELOPING ? {} : null },
  optimizeDeps: { entries: ['index.html'], include: REACT_DEPS },
  clearScreen: false,
});

/** Inside a design, only `prototype/src` is code; drafts, revisions and the chat log are data. */
function isDesignData(file: string): boolean {
  if (!isInside(file, DESIGNS)) return false;
  const parts = path.relative(DESIGNS, file).split(path.sep);
  if (parts.length < 2) return false;
  return !(parts[1] === 'prototype' && (parts.length === 2 || parts[2] === 'src'));
}

/** Prototypes use Prelude's React: the project around them may have another version, or none. */
const borrowReact: Plugin = {
  name: 'prelude:react',
  enforce: 'pre',
  resolveId(source, importer, options) {
    if (!importer || !REACT_DEPS.includes(source) || !isInside(importer, DESIGNS)) return null;
    return this.resolve(source, path.join(APP, 'index.html'), { ...options, skipSelf: true });
  },
};

/** The React plugin has React prepared ahead, found from the designs folder: that would be the project's own. */
const prepareNothingAhead: Plugin = {
  name: 'prelude:prepare-nothing-ahead',
  enforce: 'post',
  config(config) {
    if (config.optimizeDeps) config.optimizeDeps.include = [];
  },
};

/**
 * Every design's prototype, under /designs/. It is a second Vite server so that
 * a prototype reloading, which Vite sends to all of a server's pages, never reloads the page.
 * It takes no settings from the project around it.
 */
const prototypeVite = await createViteServer({
  configFile: false,
  envDir: false,
  css: { postcss: { plugins: [] } },
  root: DESIGNS,
  base: PROTOTYPE_BASE,
  cacheDir: path.join(CACHE, 'prototypes'),
  appType: 'mpa',
  plugins: [borrowReact, react(), prepareNothingAhead],
  server: { middlewareMode: true, hmr: { server }, fs: { allow: [DESIGNS, PLUGIN] }, watch: { ignored: [isDesignData] } },
  optimizeDeps: { entries: [] },
  clearScreen: false,
});

/**
 * Has React prepared now, as if a prototype had asked for it. Left to the first prototype, its page
 * could still be loading when the agent writes the app, and would miss that.
 */
async function prepareReact(): Promise<void> {
  const { pluginContainer } = prototypeVite.environments.client;
  for (const name of REACT_DEPS) await pluginContainer.resolveId(name, path.join(DESIGNS, 'any.tsx'));
}
// If this fails, the first prototype has React prepared after all.
prepareReact().catch((error: unknown) => console.error(error));

/** Only Prelude's own page may talk to it: any website open in the browser can reach a port on this computer. */
function isOwnPage(req: IncomingMessage): boolean {
  const { port } = server.address() as AddressInfo;
  const own = [`127.0.0.1:${port}`, `localhost:${port}`];
  const { host, origin } = req.headers;
  return own.includes(host ?? '') && (origin === undefined || own.some((name) => origin === `http://${name}`));
}

server.on('request', (req, res) => {
  if (!isOwnPage(req)) return send(res, 403, { error: 'This address is for Prelude only.' });
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
  if (pathname === '/events') return subscribe(res);
  if (pathname.startsWith('/api/')) {
    api(req, res, pathname).catch((error: unknown) => {
      if (error instanceof NotFoundError) return send(res, 404, { error: error.message });
      if (error instanceof BadRequestError) return send(res, 400, { error: error.message });
      console.error(error);
      return send(res, 500, { error: (error as Error).message });
    });
    return;
  }
  const vite = pathname.startsWith(PROTOTYPE_BASE) ? prototypeVite : pageVite;
  vite.middlewares(req, res, () => {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });
});

/** Takes the first free port from PORT up, reachable from this computer only. */
function listen(port: number): void {
  server.once('error', (error: NodeJS.ErrnoException) => {
    if ((error.code !== 'EADDRINUSE' && error.code !== 'EACCES') || port + 1 >= PORT + PORTS) throw error;
    listen(port + 1);
  });
  server.listen(port, '127.0.0.1');
}

server.on('listening', () => {
  console.log(`Prelude is running on port ${(server.address() as AddressInfo).port}, for ${DESIGNS}`);
  expectPage();
});
listen(PORT);

let stopping = false;
async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  // Nothing may keep Prelude running after its page is closed.
  setTimeout(() => process.exit(0), 5_000);
  await stopAllTurns();
  await Promise.allSettled([pageVite.close(), prototypeVite.close()]);
  console.log('Stopped.');
  process.exit(0);
}
whenClosed(() => void stop());
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
