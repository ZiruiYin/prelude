/**
 * Designs on disk. Each is a folder in the designs folder. The code calls a design a "project",
 * as its files do:
 *
 *   project.json            name, last built revision, agent session
 *   draft.json              the drawing as it is now (saved as the person draws)
 *   revisions/r<N>/         each draft handed to the agent: draft.json, snapshot.png, brief.md
 *   prototype/              the React + TypeScript app the agent writes
 *   chat.jsonl              the conversation shown in the panel
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildBrief } from '../shared/brief.js';
import { type Draft, emptyDraft, parseDraft } from '../shared/draft.js';
import type { ChatEntry, ProjectMeta } from '../shared/protocol.js';
import { DESIGNS } from './places.js';

export class NotFoundError extends Error {}
export class BadRequestError extends Error {}

export function projectDir(id: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new NotFoundError('No such design.');
  return path.join(DESIGNS, id);
}

export function revisionDir(id: string, revision: number): string {
  return path.join(projectDir(id), 'revisions', `r${revision}`);
}

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, 'utf8')) as T;
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

export async function readMeta(id: string): Promise<ProjectMeta> {
  const file = path.join(projectDir(id), 'project.json');
  if (!existsSync(file)) throw new NotFoundError('No such design.');
  return readJson<ProjectMeta>(file);
}

export async function updateMeta(id: string, patch: Partial<Omit<ProjectMeta, 'id'>>): Promise<ProjectMeta> {
  const meta = { ...(await readMeta(id)), ...patch, updatedAt: new Date().toISOString() };
  await writeJson(path.join(projectDir(id), 'project.json'), meta);
  return meta;
}

export async function listProjects(): Promise<ProjectMeta[]> {
  if (!existsSync(DESIGNS)) return [];
  const entries = await readdir(DESIGNS, { withFileTypes: true });
  const metas: ProjectMeta[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      const meta = await readMeta(entry.name);
      if (meta.id === entry.name) metas.push(meta);
    } catch {
      // A folder that is not a design is left alone.
    }
  }
  return metas.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function slug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return `${base || 'design'}-${randomBytes(2).toString('hex')}`;
}

export async function createProject(name: string): Promise<ProjectMeta> {
  const trimmed = name.trim();
  if (trimmed === '') throw new BadRequestError('Give the design a name.');
  const id = slug(trimmed);
  const now = new Date().toISOString();
  const meta: ProjectMeta = { id, name: trimmed, createdAt: now, updatedAt: now, revision: 0, sessionId: null };
  await mkdir(projectDir(id), { recursive: true });
  await writeJson(path.join(projectDir(id), 'project.json'), meta);
  await writeJson(path.join(projectDir(id), 'draft.json'), emptyDraft());
  return meta;
}

export async function deleteProject(id: string): Promise<void> {
  await readMeta(id);
  await rm(projectDir(id), { recursive: true, force: true });
}

export async function readDraft(id: string): Promise<Draft> {
  const file = path.join(projectDir(id), 'draft.json');
  if (!existsSync(file)) return emptyDraft();
  return parseDraft(await readJson<unknown>(file));
}

export async function writeDraft(id: string, value: unknown): Promise<void> {
  let draft: Draft;
  try {
    draft = parseDraft(value);
  } catch (error) {
    throw new BadRequestError((error as Error).message);
  }
  await readMeta(id);
  await writeJson(path.join(projectDir(id), 'draft.json'), draft);
  await updateMeta(id, {});
}

/**
 * Freezes the current drawing as the next revision: the draft, its picture and the brief.
 * Returns the new revision number.
 */
export async function freezeRevision(id: string, snapshotPng: Buffer): Promise<number> {
  const meta = await readMeta(id);
  const draft = await readDraft(id);
  if (!draft.elements.some((el) => el.type !== 'instruction')) {
    throw new BadRequestError('Draw something first: the sheet has no shapes or text.');
  }
  const revision = meta.revision + 1;
  const previousFile = path.join(revisionDir(id, meta.revision), 'draft.json');
  const previous = meta.revision > 0 && existsSync(previousFile) ? parseDraft(await readJson<unknown>(previousFile)) : undefined;
  const dir = revisionDir(id, revision);
  await mkdir(dir, { recursive: true });
  await writeJson(path.join(dir, 'draft.json'), draft);
  await writeFile(path.join(dir, 'snapshot.png'), snapshotPng);
  await writeFile(path.join(dir, 'brief.md'), buildBrief({ name: meta.name, revision, draft, previous }), 'utf8');
  await updateMeta(id, { revision });
  return revision;
}

export async function readChat(id: string): Promise<ChatEntry[]> {
  const file = path.join(projectDir(id), 'chat.jsonl');
  if (!existsSync(file)) return [];
  const text = await readFile(file, 'utf8');
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as ChatEntry);
}

export async function appendChat(id: string, entry: ChatEntry): Promise<void> {
  await appendFile(path.join(projectDir(id), 'chat.jsonl'), `${JSON.stringify(entry)}\n`, 'utf8');
}
