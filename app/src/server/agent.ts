/**
 * The build agent: Claude Code, run through the Claude Agent SDK in the design's folder
 * with the person's own Claude Code login. It can read the design and the project around it,
 * write inside `prototype/src`, and check the prototype. It has no shell.
 */
import path from 'node:path';
import {
  type CanUseTool,
  type Options,
  type SDKUserMessage,
  createSdkMcpServer,
  query,
  tool,
} from '@anthropic-ai/claude-agent-sdk';
import { type ChatEntry, DEFAULT_MODEL, MODELS } from '../shared/protocol.js';
import { publish } from './events.js';
import { PROJECT, READABLE, isInside } from './places.js';
import { MANAGED_FILES, checkPrototype, prototypeDir } from './prototype.js';
import { appendChat, projectDir, readMeta, updateMeta } from './store.js';

/** Said only when the project is one part of what the agent may read. */
const SURROUNDINGS =
  READABLE === PROJECT
    ? ''
    : `
- That project is one part of ${READABLE}, and you can read the rest of it too. Start in the project itself, and go outside it for what it takes from there, such as shared components, colours or type. The other projects there are not what you are designing for.`;

const RULES = `You are the build agent inside Prelude. A person draws a screen on a canvas, and you turn the drawing into a working prototype. They read your replies in a narrow panel beside the prototype, which reloads by itself as you write files.

Your working folder is one design:
- revisions/rN/ holds each draft revision you were asked to build: brief.md (the drawing described in words), snapshot.png (the drawing as a picture, each element tagged with its id) and draft.json (the exact data). These are read-only.
- prototype/ is a React + TypeScript app served by Vite. You write in prototype/src. App.tsx must default-export the root component. styles.css is already imported; add more files as the prototype needs them. prototype/index.html, prototype/tsconfig.json and prototype/src/main.tsx belong to Prelude and are not yours to change.

How to read a drawing:
- Shapes and lines are structure: panels, buttons, inputs, dividers. Their positions show layout and proportion. Build a real layout that fills the window and resizes sensibly, rather than pinning things to the drawing's pixel positions.
- Text, on its own or inside a shape, is literal. It appears in the prototype as written.
- Instructions are the person's notes to you, about one element or about the whole sheet. Follow them, and never show them as text in the prototype.
- The drawing is a wireframe. Plain boxes and greys mean the look is not decided, so give the prototype a considered, finished look of your own. Keep any colour the person clearly chose on purpose.

The project around the design:
- The design is for a project the person is working on, in ${PROJECT}. You can read its files by their full path, and you cannot change them.${SURROUNDINGS}
- Look there when the person or an instruction refers to it, or when the screen clearly belongs to an app that already exists there: take its colours, type, names and wording from the code instead of inventing them. If the project has nothing that bears on the screen, do not go through it.
- The prototype stands alone. Copy what you need into prototype/src as your own simple version, and never import the project's files.

Make it behave like the real thing: what looks interactive should respond (tabs switch, panels open and close, fields take typing), with believable sample data kept in component state. There is no backend.

Only react and react-dom are installed: no other packages, no network requests, no CDN links. You have no shell.

After you write or change files, call check_prototype. It type-checks the prototype and reports errors from the running page. Fix what it reports before you finish.

Keep replies short: a sentence or two on what you built or changed, plus any instruction you could not follow or had to interpret. The panel is narrow, so no headings or tables.`;

/** The Claude Code the agent runs: the one Prelude was opened from. */
const claude = process.env.PRELUDE_CLAUDE;

function gate(id: string): CanUseTool {
  const root = projectDir(id);
  const prototype = prototypeDir(id);
  const writable = path.join(prototype, 'src');
  const managed = MANAGED_FILES.map((file) => path.join(prototype, file));
  return async (toolName, input) => {
    const allow = { behavior: 'allow' as const, updatedInput: input };
    const deny = (message: string) => ({ behavior: 'deny' as const, message });
    if (toolName.startsWith('mcp__canvas__')) return allow;
    const given = input.file_path ?? input.path;
    const target = typeof given === 'string' ? path.resolve(root, given) : null;
    if (toolName === 'Write' || toolName === 'Edit') {
      if (!target || !isInside(target, writable)) return deny('You can only write inside prototype/src.');
      if (managed.includes(target)) return deny('That file belongs to Prelude. Change App.tsx or the files it imports.');
      return allow;
    }
    if (toolName === 'Read' || toolName === 'Glob' || toolName === 'Grep') {
      // A file pattern can name a folder too: what comes before its first wildcard.
      const start = toolName === 'Glob' && typeof input.pattern === 'string' ? (input.pattern.split(/[*?[{]/)[0] ?? '') : '';
      const looked = path.resolve(target ?? root, start);
      if (!isInside(looked, root) && !isInside(looked, READABLE)) return deny('You can only read inside this design and the project around it.');
      return allow;
    }
    return deny(`${toolName} is not available here.`);
  };
}

function toolDetail(id: string, name: string, input: Record<string, unknown>): string {
  const file = input.file_path ?? input.path;
  if (typeof file === 'string') {
    const full = path.resolve(projectDir(id), file);
    const relative = path.relative(isInside(full, projectDir(id)) ? projectDir(id) : READABLE, full).replaceAll('\\', '/') || '.';
    return typeof input.pattern === 'string' ? `${input.pattern} in ${relative}` : relative;
  }
  if (typeof input.pattern === 'string') return input.pattern;
  return '';
}

const TOOL_LABELS: Record<string, string> = {
  Read: 'Read',
  Write: 'Wrote',
  Edit: 'Edited',
  Glob: 'Listed',
  Grep: 'Searched',
  mcp__canvas__check_prototype: 'Checked the prototype',
};

interface Running {
  controller: AbortController;
  finished: Promise<void>;
}

const running = new Map<string, Running>();

export function isBusy(id: string): boolean {
  return running.has(id);
}

export function stopTurn(id: string): boolean {
  const turn = running.get(id);
  if (!turn) return false;
  turn.controller.abort('Stopped.');
  return true;
}

/** Stops every agent because the page was closed, and waits until each has said so in its conversation. */
export async function stopAllTurns(): Promise<void> {
  const turns = [...running.values()];
  for (const turn of turns) turn.controller.abort('Stopped, because the page was closed.');
  await Promise.all(turns.map((turn) => turn.finished));
}

async function say(id: string, entry: ChatEntry): Promise<void> {
  await appendChat(id, entry);
  publish({ type: 'chat', project: id, entry });
}

const now = (): string => new Date().toISOString();

async function* single(text: string): AsyncGenerator<SDKUserMessage> {
  yield { type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null } as SDKUserMessage;
}

interface TurnOutcome {
  /** Whether Claude Code answered at all; false means the session could not start. */
  started: boolean;
}

async function runQuery(id: string, prompt: string, model: string, resume: string | null, controller: AbortController): Promise<TurnOutcome> {
  const canvas = createSdkMcpServer({
    name: 'canvas',
    version: '0.1.0',
    tools: [
      tool(
        'check_prototype',
        'Type-checks the prototype and reports errors from the running page. Call it after writing or changing files.',
        {},
        async () => ({ content: [{ type: 'text', text: await checkPrototype(id) }] }),
      ),
    ],
  });
  const options: Options = {
    cwd: projectDir(id),
    model,
    abortController: controller,
    systemPrompt: { type: 'preset', preset: 'claude_code', append: RULES },
    // No settings files: the person's own CLAUDE.md, hooks and plugins stay out of the build agent.
    settingSources: [],
    tools: ['Read', 'Write', 'Edit', 'Glob', 'Grep'],
    mcpServers: { canvas },
    // Every tool call that needs permission is decided by the gate: nothing is pre-approved.
    permissionMode: 'default',
    canUseTool: gate(id),
    includePartialMessages: true,
    ...(resume ? { resume } : {}),
    ...(claude ? { pathToClaudeCodeExecutable: claude } : {}),
  };

  let started = false;
  for await (const message of query({ prompt: single(prompt), options })) {
    started = true;
    if ('session_id' in message && typeof message.session_id === 'string' && message.session_id !== resume) {
      resume = message.session_id;
      const meta = await updateMeta(id, { sessionId: message.session_id });
      publish({ type: 'meta', project: id, meta });
    }
    if (message.type === 'stream_event') {
      const event = message.event;
      if (message.parent_tool_use_id === null && event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        publish({ type: 'delta', project: id, text: event.delta.text });
      }
    } else if (message.type === 'assistant') {
      if (message.parent_tool_use_id !== null) continue;
      for (const block of message.message.content) {
        if (block.type === 'text' && block.text.trim() !== '') {
          await say(id, { kind: 'assistant', text: block.text, at: now() });
        } else if (block.type === 'tool_use') {
          const input = (block.input ?? {}) as Record<string, unknown>;
          await say(id, { kind: 'tool', name: TOOL_LABELS[block.name] ?? block.name, detail: toolDetail(id, block.name, input), at: now() });
        }
      }
    } else if (message.type === 'result') {
      if (message.subtype !== 'success') {
        await say(id, { kind: 'error', text: message.errors.join('\n') || `The agent stopped early (${message.subtype}).`, at: now() });
      } else if (message.is_error) {
        await say(id, { kind: 'error', text: message.result, at: now() });
      } else {
        await say(id, { kind: 'done', seconds: Math.round(message.duration_ms / 1000), at: now() });
      }
      break;
    }
  }
  return { started };
}

export interface Turn {
  /** What the agent is sent. */
  prompt: string;
  /** What the panel shows for it. */
  shown: ChatEntry;
  model?: string;
}

/** Starts an agent turn and returns at once; progress arrives as events. */
export function startTurn(id: string, turn: Turn): void {
  if (running.has(id)) throw new Error('The agent is still working. Stop it first, or wait.');
  const controller = new AbortController();
  const model = MODELS.some((choice) => choice.id === turn.model) ? turn.model! : (process.env.CANVAS_IDE_MODEL ?? DEFAULT_MODEL);

  const work = async (): Promise<void> => {
    try {
      await say(id, turn.shown);
      const { sessionId } = await readMeta(id);
      try {
        await runQuery(id, turn.prompt, model, sessionId, controller);
      } catch (error) {
        // A conversation that can no longer be continued (cleared, or from another machine) starts over.
        if (!sessionId || controller.signal.aborted) throw error;
        await updateMeta(id, { sessionId: null });
        await say(id, { kind: 'notice', text: 'The earlier conversation could not be continued, so this starts a new one.', at: now() });
        await runQuery(id, turn.prompt, model, null, controller);
      }
    } catch (error) {
      if (controller.signal.aborted) await say(id, { kind: 'notice', text: String(controller.signal.reason), at: now() });
      else await say(id, { kind: 'error', text: (error as Error).message, at: now() });
    } finally {
      running.delete(id);
      publish({ type: 'agent', project: id, busy: false });
    }
  };
  publish({ type: 'agent', project: id, busy: true });
  const finished = work();
  running.set(id, { controller, finished });
}

export function buildPrompt(revision: number): string {
  const dir = `revisions/r${revision}`;
  if (revision === 1) {
    return `Build the prototype from draft revision 1. Read ${dir}/brief.md, then look at ${dir}/snapshot.png, and write the prototype in prototype/src.`;
  }
  return `The drawing changed: this is draft revision ${revision}. Read ${dir}/brief.md, whose last section lists what changed since revision ${revision - 1}, and look at ${dir}/snapshot.png. Update the prototype in prototype/src to match, and keep everything the changes do not touch.`;
}
