/**
 * The draft format: what is on the drawing sheet, saved as JSON.
 *
 * A draft is a flat list of elements in drawing order (later elements are on top).
 * There are three kinds of content:
 *  - shapes and lines: structure (a panel, a button, a divider)
 *  - text, and the text typed inside a shape: literal words that appear in the prototype
 *  - instructions: notes to the agent, pointed at one element or at the whole sheet.
 *    They never appear in the prototype as text.
 */

export const DRAFT_FORMAT = 'prelude/draft';
/** What the format was called when Prelude was canvas-ide. Those drawings still open. */
const OLD_FORMAT = 'canvas-ide/draft';
export const DRAFT_VERSION = 1;

export type ElementId = string;
export type TextAlign = 'left' | 'center' | 'right';

interface Box {
  id: ElementId;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface TextStyle {
  fontSize: number;
  bold: boolean;
  align: TextAlign;
  color: string;
}

export interface ShapeElement extends Box, TextStyle {
  type: 'rect' | 'ellipse';
  /** A colour, or 'none'. */
  fill: string;
  /** A colour, or 'none'. */
  stroke: string;
  strokeWidth: number;
  /** Corner radius; rectangles only. */
  radius: number;
  /** Literal text shown centred inside the shape. */
  text: string;
}

export interface LineElement {
  id: ElementId;
  type: 'line' | 'arrow';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  strokeWidth: number;
}

export interface TextElement extends Box, TextStyle {
  type: 'text';
  text: string;
  /** True until the box is resized by hand: the box is as wide as its longest line. */
  autoWidth: boolean;
}

export interface InstructionElement extends Box {
  type: 'instruction';
  text: string;
  /** The element this instruction is about, or null when it is about the whole sheet. */
  target: ElementId | null;
}

export type DraftElement = ShapeElement | LineElement | TextElement | InstructionElement;
export type ElementType = DraftElement['type'];

export interface Draft {
  format: typeof DRAFT_FORMAT;
  version: typeof DRAFT_VERSION;
  elements: DraftElement[];
}

export function emptyDraft(): Draft {
  return { format: DRAFT_FORMAT, version: DRAFT_VERSION, elements: [] };
}

export function isLine(el: DraftElement): el is LineElement {
  return el.type === 'line' || el.type === 'arrow';
}

export function isShape(el: DraftElement): el is ShapeElement {
  return el.type === 'rect' || el.type === 'ellipse';
}

/** The literal or instruction text an element carries, if any. */
export function textOf(el: DraftElement): string {
  return isLine(el) ? '' : el.text;
}

const ID_PREFIX: Record<ElementType, string> = {
  rect: 'rect',
  ellipse: 'ellipse',
  line: 'line',
  arrow: 'arrow',
  text: 'text',
  instruction: 'note',
};

/** A short readable id such as `rect-3`, unique among the given elements. */
export function nextId(type: ElementType, elements: readonly DraftElement[]): ElementId {
  const prefix = ID_PREFIX[type];
  let max = 0;
  for (const el of elements) {
    const match = /^([a-z]+)-(\d+)$/.exec(el.id);
    if (match && match[1] === prefix) max = Math.max(max, Number(match[2]));
  }
  return `${prefix}-${max + 1}`;
}

/** Checks that a value read from disk or the network is a draft this version understands. */
export function parseDraft(value: unknown): Draft {
  if (typeof value !== 'object' || value === null) throw new Error('The draft is not an object.');
  const draft = { ...value } as Partial<Draft>;
  if ((draft.format as string | undefined) === OLD_FORMAT) draft.format = DRAFT_FORMAT;
  if (draft.format !== DRAFT_FORMAT) throw new Error(`Not a ${DRAFT_FORMAT} file.`);
  if (draft.version !== DRAFT_VERSION) throw new Error(`Draft version ${String(draft.version)} is not supported.`);
  if (!Array.isArray(draft.elements)) throw new Error('The draft has no list of elements.');
  const seen = new Set<string>();
  for (const el of draft.elements as Partial<DraftElement>[]) {
    if (typeof el?.id !== 'string' || typeof el.type !== 'string' || !(el.type in ID_PREFIX)) {
      throw new Error('The draft has an element without an id or with an unknown type.');
    }
    if (seen.has(el.id)) throw new Error(`The draft uses the id ${el.id} twice.`);
    seen.add(el.id);
  }
  return draft as Draft;
}
