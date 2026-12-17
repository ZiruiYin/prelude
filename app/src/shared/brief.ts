/**
 * Turns a draft into the brief the agent reads: the drawing as a tree of regions,
 * the literal text, the instructions with what each points at, and what changed
 * since the revision the prototype was last built from.
 */
import { type Draft, type DraftElement, type InstructionElement, isLine, isShape, textOf } from './draft.js';
import { type Bounds, boundsOf, contains, unionBounds } from './geometry.js';

export interface DraftChange {
  element: DraftElement;
  what: string[];
}

export interface DraftDiff {
  added: DraftElement[];
  removed: DraftElement[];
  changed: DraftChange[];
}

const STYLE_KEYS = ['fill', 'stroke', 'strokeWidth', 'radius', 'fontSize', 'bold', 'align', 'color'] as const;

function describeChange(before: DraftElement, after: DraftElement): string[] {
  const what: string[] = [];
  const a = boundsOf(before);
  const b = boundsOf(after);
  if (a.x !== b.x || a.y !== b.y) what.push('moved');
  if (a.w !== b.w || a.h !== b.h) what.push('resized');
  if (textOf(before) !== textOf(after)) what.push(`text was ${JSON.stringify(textOf(before))}`);
  if (before.type === 'instruction' && after.type === 'instruction' && before.target !== after.target) {
    what.push(`pointed at ${before.target ?? 'the whole sheet'} before`);
  }
  const beforeStyle = before as unknown as Record<string, unknown>;
  const afterStyle = after as unknown as Record<string, unknown>;
  if (STYLE_KEYS.some((key) => beforeStyle[key] !== afterStyle[key])) what.push('restyled');
  return what;
}

export function diffDrafts(before: Draft, after: Draft): DraftDiff {
  const old = new Map(before.elements.map((el) => [el.id, el]));
  const diff: DraftDiff = { added: [], removed: [], changed: [] };
  for (const el of after.elements) {
    const previous = old.get(el.id);
    if (!previous || previous.type !== el.type) {
      diff.added.push(el);
      continue;
    }
    const what = describeChange(previous, el);
    if (what.length > 0) diff.changed.push({ element: el, what });
  }
  const now = new Map(after.elements.map((el) => [el.id, el]));
  for (const el of before.elements) {
    const current = now.get(el.id);
    if (!current || current.type !== el.type) diff.removed.push(el);
  }
  return diff;
}

export function isEmptyDiff(diff: DraftDiff): boolean {
  return diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0;
}

interface TreeNode {
  element: DraftElement;
  bounds: Bounds;
  children: TreeNode[];
}

/** Nests each element under the smallest shape that encloses it, in reading order. */
export function buildTree(elements: readonly DraftElement[]): TreeNode[] {
  const nodes: TreeNode[] = elements
    .filter((el) => el.type !== 'instruction')
    .map((element) => ({ element, bounds: boundsOf(element), children: [] }));
  const roots: TreeNode[] = [];
  for (const node of nodes) {
    let parent: TreeNode | null = null;
    for (const candidate of nodes) {
      if (candidate === node || !isShape(candidate.element)) continue;
      if (!contains(candidate.bounds, node.bounds, 2)) continue;
      const area = candidate.bounds.w * candidate.bounds.h;
      const ownArea = node.bounds.w * node.bounds.h;
      // Two shapes of the same size would each enclose the other; the earlier one is the parent.
      if (area < ownArea || (area === ownArea && nodes.indexOf(candidate) > nodes.indexOf(node))) continue;
      if (!parent || area < parent.bounds.w * parent.bounds.h) parent = candidate;
    }
    (parent ? parent.children : roots).push(node);
  }
  const sort = (list: TreeNode[]): void => {
    list.sort((a, b) => a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x);
    list.forEach((node) => sort(node.children));
  };
  sort(roots);
  return roots;
}

function quote(text: string): string {
  return JSON.stringify(text);
}

function describe(el: DraftElement, origin: { x: number; y: number }): string {
  const round = (n: number): number => Math.round(n);
  if (isLine(el)) {
    const from = `(${round(el.x1 - origin.x)}, ${round(el.y1 - origin.y)})`;
    const to = `(${round(el.x2 - origin.x)}, ${round(el.y2 - origin.y)})`;
    return `${el.type} \`${el.id}\` from ${from} to ${to}, colour ${el.stroke}, ${el.strokeWidth}px`;
  }
  const b = boundsOf(el);
  const place = `at (${round(b.x - origin.x)}, ${round(b.y - origin.y)}), ${round(b.w)}×${round(b.h)}`;
  if (el.type === 'text') {
    const style = [`${el.fontSize}px`, el.bold ? 'bold' : null, el.align !== 'left' ? el.align : null, el.color]
      .filter(Boolean)
      .join(', ');
    return `text \`${el.id}\` ${place}: ${quote(el.text)} (${style})`;
  }
  if (el.type === 'instruction') return `instruction \`${el.id}\``;
  const name = el.type === 'rect' ? 'rectangle' : 'ellipse';
  const style = [
    el.fill === 'none' ? 'no fill' : `fill ${el.fill}`,
    el.stroke === 'none' ? 'no border' : `border ${el.stroke} ${el.strokeWidth}px`,
    el.type === 'rect' && el.radius > 0 ? `corner radius ${el.radius}` : null,
  ]
    .filter(Boolean)
    .join(', ');
  const label = el.text === '' ? '' : `, containing the text ${quote(el.text)} (${el.fontSize}px${el.bold ? ', bold' : ''}, ${el.color})`;
  return `${name} \`${el.id}\` ${place} (${style})${label}`;
}

function shortName(el: DraftElement): string {
  const text = textOf(el);
  const label = text === '' ? '' : ` ${quote(text.length > 40 ? `${text.slice(0, 40)}…` : text)}`;
  return `${el.type} \`${el.id}\`${label}`;
}

function instructionLine(note: InstructionElement, byId: Map<string, DraftElement>): string {
  const target = note.target ? byId.get(note.target) : undefined;
  const about = target ? `About ${shortName(target)}` : 'About the whole sheet';
  return `${about}: ${quote(note.text)} (\`${note.id}\`)`;
}

export interface BriefInput {
  name: string;
  revision: number;
  draft: Draft;
  /** The draft the prototype was last built from, if there is one. */
  previous?: Draft;
}

export function buildBrief({ name, revision, draft, previous }: BriefInput): string {
  const drawn = draft.elements.filter((el) => el.type !== 'instruction');
  const notes = draft.elements.filter((el): el is InstructionElement => el.type === 'instruction');
  const byId = new Map(draft.elements.map((el) => [el.id, el]));
  const sheet = unionBounds(drawn.map(boundsOf)) ?? { x: 0, y: 0, w: 0, h: 0 };
  const origin = { x: sheet.x, y: sheet.y };
  const out: string[] = [];

  out.push(`# ${name}: draft revision ${revision}`, '');
  out.push(
    'This is a drawing of a screen. `snapshot.png` beside this file is the same drawing as a picture,',
    'with each element tagged by its id. `draft.json` is the exact data.',
    '',
  );
  out.push(
    `The drawing is ${Math.round(sheet.w)}×${Math.round(sheet.h)} sheet units (treat one unit as one CSS pixel).`,
    'Positions below are measured from its top-left corner. They show layout and proportion, not exact pixels.',
    '',
  );

  out.push('## What is drawn', '');
  if (drawn.length === 0) {
    out.push('Nothing is drawn yet.', '');
  } else {
    out.push(
      'Elements are nested under the shape that encloses them. Text in quotes is literal: it appears in the prototype as written.',
      '',
    );
    const walk = (nodes: ReturnType<typeof buildTree>, depth: number): void => {
      for (const node of nodes) {
        out.push(`${'  '.repeat(depth)}- ${describe(node.element, origin)}`);
        walk(node.children, depth + 1);
      }
    };
    walk(buildTree(draft.elements), 0);
    out.push('');
  }

  out.push('## Instructions', '');
  const filled = notes.filter((note) => note.text.trim() !== '');
  if (filled.length === 0) {
    out.push('There are none.', '');
  } else {
    out.push('These say how things should behave or look. They are never shown as text in the prototype.', '');
    filled.forEach((note, index) => out.push(`${index + 1}. ${instructionLine(note, byId)}`));
    out.push('');
  }

  if (previous) {
    const diff = diffDrafts(previous, draft);
    out.push(`## Changes since revision ${revision - 1}`, '');
    if (isEmptyDiff(diff)) {
      out.push('Nothing changed in the drawing.', '');
    } else {
      const oldById = new Map(previous.elements.map((el) => [el.id, el]));
      const line = (el: DraftElement, source: Map<string, DraftElement>): string =>
        el.type === 'instruction' ? instructionLine(el, source) : shortName(el);
      for (const el of diff.added) out.push(`- Added: ${line(el, byId)}`);
      for (const el of diff.removed) out.push(`- Removed: ${line(el, oldById)}`);
      for (const change of diff.changed) out.push(`- Changed: ${line(change.element, byId)} (${change.what.join(', ')})`);
      out.push('');
    }
  }

  return out.join('\n');
}
