/**
 * The prototype of a design: a small React + TypeScript app in `prototype/`,
 * served on the same port as the page. Prelude owns its entry files;
 * the agent writes `src/App.tsx` and whatever that imports.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import { publish } from './events.js';
import { PLUGIN } from './places.js';
import { projectDir } from './store.js';

export function prototypeDir(id: string): string {
  return path.join(projectDir(id), 'prototype');
}

/** Files the agent must leave alone, relative to the prototype folder. */
export const MANAGED_FILES = ['index.html', 'tsconfig.json', path.join('src', 'main.tsx')];

const indexHtml = (name: string): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${name.replace(/[<&]/g, '')} (prototype)</title>
    <link rel="icon" href="data:," />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./src/main.tsx"></script>
  </body>
</html>
`;

const mainTsx = (id: string): string => `// Managed by Prelude: leave this file as it is. The prototype starts at App.tsx.
import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

type Report = { type: 'loaded' } | { type: 'error'; message: string };

function report(body: Report): void {
  void fetch('/api/projects/${id}/runtime', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => undefined);
}

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    report({ type: 'error', message: error.message + (info.componentStack ?? '') });
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <pre style={{ margin: 24, padding: 16, whiteSpace: 'pre-wrap', font: '13px/1.5 ui-monospace, Consolas, monospace', color: '#8a1f17', background: '#fdecea', borderRadius: 6 }}>
          The prototype stopped with an error:{'\\n\\n'}
          {this.state.error.message}
        </pre>
      );
    }
    return this.props.children;
  }
}

window.addEventListener('error', (event) => report({ type: 'error', message: event.message }));
window.addEventListener('unhandledrejection', (event) => report({ type: 'error', message: String(event.reason) }));
if (import.meta.hot) {
  import.meta.hot.on('vite:afterUpdate', () => report({ type: 'loaded' }));
  import.meta.hot.on('vite:error', (payload) => report({ type: 'error', message: payload.err.message }));
}
report({ type: 'loaded' });

// A file written while this page was still loading is not in it, and the notice of the change came too early to be heard.
setTimeout(() => {
  void fetch('/api/projects/${id}/changed-since?time=' + performance.timeOrigin)
    .then((response) => response.json())
    .then(({ changed }: { changed: boolean }) => changed && window.location.reload())
    .catch(() => undefined);
}, 1000);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Boundary>
      <App />
    </Boundary>
  </StrictMode>,
);
`;

/** Without its own settings file, a prototype would follow the one of the project around it. */
const tsconfig = `{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "types": [],
    "jsx": "react-jsx",
    "strict": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "noEmit": true
  },
  "include": ["src"]
}
`;

const placeholderApp = `export default function App() {
  return <p className="empty">Nothing is built yet.</p>;
}
`;

const placeholderCss = `body {
  margin: 0;
  font-family: system-ui, sans-serif;
}

.empty {
  margin: 48px;
  color: #5e6670;
}
`;

/** Writes a file only when its content differs, so an unchanged entry file does not reload the prototype. */
async function writeIfChanged(file: string, content: string): Promise<void> {
  if (existsSync(file) && (await readFile(file, 'utf8')) === content) return;
  await writeFile(file, content, 'utf8');
}

/** Creates the prototype's entry files, and a placeholder app if there is none yet. */
export async function ensureScaffold(id: string, name: string): Promise<void> {
  const dir = prototypeDir(id);
  const src = path.join(dir, 'src');
  await mkdir(src, { recursive: true });
  await writeIfChanged(path.join(dir, 'index.html'), indexHtml(name));
  await writeIfChanged(path.join(dir, 'tsconfig.json'), tsconfig);
  await writeIfChanged(path.join(src, 'main.tsx'), mainTsx(id));
  if (!existsSync(path.join(src, 'App.tsx'))) await writeFile(path.join(src, 'App.tsx'), placeholderApp, 'utf8');
  if (!existsSync(path.join(src, 'styles.css'))) await writeFile(path.join(src, 'styles.css'), placeholderCss, 'utf8');
}

export function hasPrototype(id: string): boolean {
  return existsSync(path.join(prototypeDir(id), 'index.html'));
}

/** Whether the prototype's code was written to after the given time. */
export async function changedSince(id: string, time: number): Promise<boolean> {
  const src = path.join(prototypeDir(id), 'src');
  if (!existsSync(src)) return false;
  for (const entry of await readdir(src, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && (await stat(path.join(entry.parentPath, entry.name))).mtimeMs > time) return true;
  }
  return false;
}

async function sourceFiles(dir: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await sourceFiles(full)));
    else if (/\.tsx?$/.test(entry.name)) found.push(full);
  }
  return found;
}

/** Type-checks the prototype and returns one line per problem. */
export async function typeCheck(id: string): Promise<string[]> {
  const dir = prototypeDir(id);
  const files = await sourceFiles(path.join(dir, 'src'));
  if (files.length === 0) return ['The prototype has no source files.'];
  const packages = path.join(PLUGIN, 'node_modules');
  const viteClient = path.join(packages, 'vite', 'client.d.ts');
  const program = ts.createProgram([...files, viteClient], {
    noEmit: true,
    strict: true,
    jsx: ts.JsxEmit.ReactJSX,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    types: [],
    skipLibCheck: true,
    isolatedModules: true,
    allowImportingTsExtensions: true,
    // React's types are Prelude's: the project around the prototype may have others, or none.
    paths: {
      react: [path.join(packages, '@types', 'react')],
      'react/*': [path.join(packages, '@types', 'react', '*')],
      'react-dom': [path.join(packages, '@types', 'react-dom')],
      'react-dom/*': [path.join(packages, '@types', 'react-dom', '*')],
    },
    noUncheckedSideEffectImports: false,
  });
  const inside = path.resolve(dir) + path.sep;
  const problems: string[] = [];
  for (const diagnostic of ts.getPreEmitDiagnostics(program)) {
    if (!diagnostic.file || !path.resolve(diagnostic.file.fileName).startsWith(inside)) continue;
    const { line, character } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
    const where = path.relative(dir, diagnostic.file.fileName).replaceAll('\\', '/');
    problems.push(`${where}:${line + 1}:${character + 1} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`);
  }
  return problems;
}

interface RuntimeState {
  /** When an open prototype page last loaded or hot-updated, in this server's lifetime. */
  loadedAt: number | null;
  errors: string[];
}

const runtime = new Map<string, RuntimeState>();

/** Called by the prototype's own page: it loaded, or it hit an error. */
export function reportRuntime(id: string, body: { type?: string; message?: string }): void {
  const state = runtime.get(id) ?? { loadedAt: null, errors: [] };
  runtime.set(id, state);
  if (body.type === 'loaded') {
    state.loadedAt = Date.now();
    state.errors = [];
  } else if (body.type === 'error' && typeof body.message === 'string') {
    const message = body.message.slice(0, 2000);
    if (!state.errors.includes(message)) state.errors.push(message);
    if (state.errors.length > 10) state.errors.shift();
  } else {
    return;
  }
  publish({ type: 'runtime', project: id, errors: state.errors });
}

export function runtimeErrors(id: string): string[] {
  return runtime.get(id)?.errors ?? [];
}

/** The report the agent gets from its `check_prototype` tool. */
export async function checkPrototype(id: string): Promise<string> {
  const typeProblems = await typeCheck(id);
  // Give the open page a moment to hot-reload what was just written.
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const state = runtime.get(id);
  const lines: string[] = [];
  lines.push(typeProblems.length === 0 ? 'Type check: no problems.' : `Type check: ${typeProblems.length} problem(s).`);
  lines.push(...typeProblems.slice(0, 40).map((problem) => `  ${problem}`));
  if (!state || state.loadedAt === null) {
    lines.push('Running page: no browser has the prototype open, so runtime errors are unknown.');
  } else if (state.errors.length === 0) {
    lines.push('Running page: loaded with no errors.');
  } else {
    lines.push(`Running page: ${state.errors.length} error(s).`);
    lines.push(...state.errors.map((error) => `  ${error.split('\n').slice(0, 6).join('\n  ')}`));
  }
  return lines.join('\n');
}
