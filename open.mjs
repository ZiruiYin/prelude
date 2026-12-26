// Opens Prelude's page for a project, starting Prelude if it is not running there yet.
//
//   node open.mjs <root> [directory]
//
// The root is where the Claude session was started. The directory is the project in it to design for,
// from the root or in full, and is the root itself if left out. Designs are saved in its design folder.
//
// Prelude runs by itself, apart from the Claude session that opened it, until its page is closed.
// What this prints is read by Claude, and it always ends without an error code: a skill whose
// command fails never reaches Claude, so the reason would be lost.
//
// PRELUDE_NO_BROWSER=1 leaves the browser alone and only prints the address.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PLUGIN = import.meta.dirname;
/** As many as the server tries, in app/src/server/index.ts. */
const PORTS = 10;
const WINDOWS = process.platform === 'win32';

class Trouble extends Error {}

/** The Claude Code of the session this runs in, or else the one on the PATH. */
function findClaude() {
  const own = process.env.CLAUDE_CODE_EXECPATH;
  if (own && existsSync(own) && !/^(node|bun)(\.exe)?$/i.test(path.basename(own))) return own;
  try {
    const found = execFileSync(WINDOWS ? 'where' : 'which', ['claude'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const files = found.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
    // A .cmd file cannot be started directly.
    const file = files.find((name) => !WINDOWS || name.toLowerCase().endsWith('.exe'));
    if (file) return file;
  } catch {
    // Reported below.
  }
  throw new Trouble('Claude Code was not found on this computer, and Prelude needs it to build prototypes.');
}

/** Claude installs a plugin's packages itself. This covers when it could not, or the plugin runs from its source. */
function installPackages() {
  if (existsSync(path.join(PLUGIN, 'node_modules', '.package-lock.json'))) return;
  const { status, stderr, error } = spawnSync('npm ci --omit=dev --ignore-scripts --no-audit --no-fund', { cwd: PLUGIN, shell: true, encoding: 'utf8', windowsHide: true });
  if (status !== 0) throw new Trouble(`Prelude's packages could not be installed in ${PLUGIN}.\n${(error?.message ?? stderr ?? '').trim().slice(-1500)}`);
}

/** The environment without what ties a program to the Claude session that started it. */
function ownEnvironment(claude) {
  const env = { ...process.env, PRELUDE_CLAUDE: claude };
  for (const name of Object.keys(env)) {
    if (/^(CLAUDECODE|AI_AGENT|CLAUDE_PID|CLAUDE_EFFORT|GIT_EDITOR)$|^CLAUDE_CODE_(SESSION|CHILD|MESSAGING|BRIDGE|STARTER|ENTRYPOINT|EXECPATH)/.test(name)) delete env[name];
  }
  return env;
}

async function ask(port, method, what) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/${what}`, { method, signal: AbortSignal.timeout(2_000) });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/** The port where Prelude is running for this folder, or null. */
async function findRunning(first, folder) {
  const ports = Array.from({ length: PORTS }, (_, i) => first + i);
  const answers = await Promise.all(ports.map((port) => ask(port, 'GET', 'info')));
  const at = answers.findIndex((answer) => answer?.folder === folder);
  return at < 0 ? null : ports[at];
}

async function start(root, project, folder, cache, first) {
  installPackages();
  const claude = findClaude();
  mkdirSync(cache, { recursive: true });
  const logFile = path.join(cache, 'prelude.log');
  const log = openSync(logFile, 'w');
  const tsx = path.join(PLUGIN, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const server = path.join(PLUGIN, 'app', 'src', 'server', 'index.ts');
  const child = spawn(process.execPath, [tsx, server, '--root', root, '--project', project, '--folder', folder, '--cache', cache, '--port', String(first)], {
    cwd: PLUGIN,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', log, log],
    env: ownEnvironment(claude),
  });
  closeSync(log);
  let ended = false;
  child.on('error', () => (ended = true));
  child.on('exit', () => (ended = true));
  const until = Date.now() + 60_000;
  while (!ended && Date.now() < until) {
    const port = await findRunning(first, folder);
    if (port) {
      child.unref();
      return port;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  if (!ended) child.kill();
  throw new Trouble(`Prelude did not start. The end of ${logFile}:\n${readFileSync(logFile, 'utf8').trim().slice(-1500)}`);
}

/** The project to design for. It is never made here: a mistyped name would start an empty project. */
function findProject(root, given) {
  const wanted = path.resolve(root, given.trim().replace(/^~(?=$|[\\/])/, os.homedir()));
  if (!statSync(wanted, { throwIfNoEntry: false })?.isDirectory()) throw new Trouble(`There is no directory ${wanted}. Nothing was made.`);
  return realpathSync.native(wanted);
}

function openBrowser(url) {
  if (process.env.PRELUDE_NO_BROWSER) return;
  const [command, ...args] = WINDOWS ? ['rundll32', 'url.dll,FileProtocolHandler', url] : process.platform === 'darwin' ? ['open', url] : ['xdg-open', url];
  const browser = spawn(command, args, { detached: true, stdio: 'ignore' });
  // The address is printed too, so a computer without a browser is no reason to stop.
  browser.on('error', () => undefined);
  browser.unref();
}

try {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) throw new Trouble(`Prelude needs Node 22.12 or later, and this computer has ${process.versions.node}.`);

  const root = realpathSync.native(process.argv[2] ?? process.cwd());
  const project = findProject(root, process.argv.slice(3).join(' '));
  const wanted = path.join(project, 'design');
  const isNew = !existsSync(wanted);
  mkdirSync(wanted, { recursive: true });
  const folder = realpathSync.native(wanted);

  // The same folder always gets the same port, so the page keeps its address and its settings.
  const hash = createHash('sha256').update(folder).digest();
  const first = 21_000 + (hash.readUInt32BE(0) % 8_000);
  const cache = path.join(os.tmpdir(), 'prelude', hash.toString('hex').slice(0, 16));

  const running = await findRunning(first, folder);
  if (running) await ask(running, 'POST', 'expect');
  const port = running ?? (await start(root, project, folder, cache, first));
  const url = `http://127.0.0.1:${port}/`;
  openBrowser(url);
  console.log(`Prelude is open at ${url}${running ? ' (it was already running)' : ''}`);
  console.log(`Project: ${project}`);
  console.log(`Designs folder: ${folder}${isNew ? ' (new)' : ''}`);
} catch (error) {
  console.log(`Prelude did not open. ${error instanceof Trouble ? error.message : error.stack}`);
}
