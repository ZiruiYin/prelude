/** Where everything is: Prelude itself, the project it was opened in, and the folder the designs are saved in. */
import { mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    project: { type: 'string' },
    folder: { type: 'string' },
    cache: { type: 'string' },
    port: { type: 'string' },
  },
});

function needed(name: 'project' | 'folder' | 'cache' | 'port'): string {
  const value = values[name];
  if (!value) throw new Error(`Prelude is started by open.mjs, which gives it --${name}.`);
  return value;
}

/** Prelude's page and server. */
export const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The whole plugin, with the packages it uses. */
export const PLUGIN = path.dirname(APP);

/** The project the person is working in. Prelude reads it and never changes it, apart from the designs folder. */
export const PROJECT = realpathSync.native(needed('project'));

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
