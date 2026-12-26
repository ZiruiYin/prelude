/** Where everything is: Prelude itself, the project it was opened on, and the folder the designs are saved in. */
import { mkdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    root: { type: 'string' },
    project: { type: 'string' },
    folder: { type: 'string' },
    cache: { type: 'string' },
    port: { type: 'string' },
  },
});

function needed(name: 'root' | 'project' | 'folder' | 'cache' | 'port'): string {
  const value = values[name];
  if (!value) throw new Error(`Prelude is started by open.mjs, which gives it --${name}.`);
  return value;
}

/** Prelude's page and server. */
export const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The whole plugin, with the packages it uses. */
export const PLUGIN = path.dirname(APP);
/** The version of the plugin, as Claude Code knows it. */
export const { version: VERSION } = JSON.parse(readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8')) as { version: string };

/** The project the designs are for. Prelude reads it and never changes it, apart from the designs folder. */
export const PROJECT = realpathSync.native(needed('project'));

const root = realpathSync.native(needed('root'));
/**
 * What the build agent may read: all of the directory the Claude session was started in, as a project
 * in it can share code with the others. A project somewhere else is read alone.
 */
export const READABLE = isInside(PROJECT, root) ? root : PROJECT;

mkdirSync(needed('folder'), { recursive: true });
/** The designs folder. Everything Prelude saves is in here. */
export const DESIGNS = realpathSync.native(needed('folder'));

/** Vite's working files for this designs folder. They can be deleted at any time. */
export const CACHE = needed('cache');
/** The first port to try. */
export const PORT = Number(needed('port'));

export function isInside(file: string, dir: string): boolean {
  const relative = path.relative(dir, file);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}
