/** What the page and the server say to each other. */
import type { Draft } from './draft.js';

/** What the page shows about where it was opened, and which Prelude it is. */
export interface Place {
  /** The version of the plugin, such as 0.2.1. */
  version: string;
  /** The name of the project's folder. */
  project: string;
  /** The designs folder, in full. */
  folder: string;
}

export interface ProjectMeta {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  /** The last draft revision handed to the agent; 0 before the first build. */
  revision: number;
  /** The agent conversation to continue, once there is one. */
  sessionId: string | null;
}

export interface ProjectDetail {
  meta: ProjectMeta;
  draft: Draft;
  chat: ChatEntry[];
  busy: boolean;
}

export type ChatEntry =
  | { kind: 'user'; text: string; at: string }
  | { kind: 'assistant'; text: string; at: string }
  | { kind: 'tool'; name: string; detail: string; at: string }
  | { kind: 'notice'; text: string; at: string }
  | { kind: 'error'; text: string; at: string }
  | { kind: 'done'; seconds: number; at: string };

export type ServerEvent =
  | { type: 'projects' }
  | { type: 'meta'; project: string; meta: ProjectMeta }
  | { type: 'chat'; project: string; entry: ChatEntry }
  /** More text of the reply the agent is writing right now. */
  | { type: 'delta'; project: string; text: string }
  | { type: 'agent'; project: string; busy: boolean }
  | { type: 'runtime'; project: string; errors: string[] };

export interface ModelChoice {
  id: string;
  label: string;
}

export const MODELS: ModelChoice[] = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5' },
  { id: 'claude-fable-5-2', label: 'Fable 5.2' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5' },
];

export const DEFAULT_MODEL = MODELS[0]!.id;

/** Where every design's prototype is served from. */
export const PROTOTYPE_BASE = '/designs/';

export function prototypeUrl(projectId: string): string {
  return `${PROTOTYPE_BASE}${projectId}/prototype/index.html`;
}
