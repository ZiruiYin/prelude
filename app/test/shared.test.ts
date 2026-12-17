import { describe, expect, it } from 'vitest';
import { buildBrief, buildTree, diffDrafts } from '../src/shared/brief.js';
import {
  DRAFT_FORMAT,
  DRAFT_VERSION,
  type Draft,
  type DraftElement,
  type InstructionElement,
  type ShapeElement,
  type TextElement,
  nextId,
  parseDraft,
} from '../src/shared/draft.js';
import { anchorOn, elementAt, hitTest } from '../src/shared/geometry.js';
import { type Measure, fitToText, wrapText } from '../src/shared/textLayout.js';

/** Every character is 10 units wide, so widths are easy to predict. */
const measure: Measure = (text) => text.length * 10;

const rect = (id: string, x: number, y: number, w: number, h: number, extra: Partial<ShapeElement> = {}): ShapeElement => ({
  id,
  type: 'rect',
  x,
  y,
  w,
  h,
  fill: 'none',
  stroke: '#1F2328',
  strokeWidth: 2,
  radius: 4,
  text: '',
  fontSize: 16,
  bold: false,
  align: 'center',
  color: '#1F2328',
  ...extra,
});

const text = (id: string, x: number, y: number, words: string): TextElement => ({
  id,
  type: 'text',
  x,
  y,
  w: words.length * 10,
  h: 21,
  text: words,
  fontSize: 16,
  bold: false,
  align: 'left',
  color: '#1F2328',
  autoWidth: true,
});

const note = (id: string, target: string | null, words: string): InstructionElement => ({ id, type: 'instruction', x: 500, y: 0, w: 224, h: 40, text: words, target });

const draft = (...elements: DraftElement[]): Draft => ({ format: DRAFT_FORMAT, version: DRAFT_VERSION, elements });

describe('draft', () => {
  it('numbers new ids after the highest in use for that type', () => {
    const elements = [rect('rect-1', 0, 0, 10, 10), rect('rect-7', 0, 0, 10, 10), text('text-2', 0, 0, 'a')];
    expect(nextId('rect', elements)).toBe('rect-8');
    expect(nextId('text', elements)).toBe('text-3');
    expect(nextId('instruction', elements)).toBe('note-1');
  });

  it('refuses a file that is not a draft, and a draft with a repeated id', () => {
    expect(() => parseDraft({ format: 'something-else', version: 1, elements: [] })).toThrow(/Not a prelude/);
    expect(() => parseDraft(draft(rect('rect-1', 0, 0, 1, 1), rect('rect-1', 0, 0, 1, 1)))).toThrow(/twice/);
    expect(parseDraft(draft(rect('rect-1', 0, 0, 1, 1))).elements).toHaveLength(1);
  });

  it('opens a drawing made when Prelude was canvas-ide', () => {
    const old = { ...draft(rect('rect-1', 0, 0, 1, 1)), format: 'canvas-ide/draft' };
    expect(parseDraft(old)).toEqual(draft(rect('rect-1', 0, 0, 1, 1)));
  });
});

describe('geometry', () => {
  it('picks an unfilled rectangle only on its border, and a filled one anywhere', () => {
    const open = rect('rect-1', 0, 0, 200, 100);
    expect(hitTest(open, { x: 100, y: 50 }, 6)).toBe(false);
    expect(hitTest(open, { x: 2, y: 50 }, 6)).toBe(true);
    expect(hitTest({ ...open, fill: '#FFFFFF' }, { x: 100, y: 50 }, 6)).toBe(true);
    expect(hitTest(open, { x: 300, y: 50 }, 6)).toBe(false);
  });

  it('aims an instruction at the smallest element under the pointer', () => {
    const elements = [rect('rect-1', 0, 0, 400, 300), rect('rect-2', 20, 20, 100, 40), note('note-1', null, 'x')];
    expect(elementAt(elements, { x: 50, y: 30 }, 6)?.id).toBe('rect-2');
    expect(elementAt(elements, { x: 300, y: 200 }, 6)?.id).toBe('rect-1');
    expect(elementAt(elements, { x: 900, y: 900 }, 6)).toBeNull();
  });

  it('ends a pointer on the border of its target, on the side it comes from', () => {
    expect(anchorOn(rect('rect-1', 0, 0, 100, 100), { x: 300, y: 50 })).toEqual({ x: 100, y: 50 });
  });
});

describe('text layout', () => {
  it('wraps at spaces, keeps typed line breaks, and breaks a word longer than the line', () => {
    expect(wrapText('one two three', 70, '', measure)).toEqual(['one two', 'three']);
    expect(wrapText('a\nb', 70, '', measure)).toEqual(['a', 'b']);
    expect(wrapText('abcdefghij', 40, '', measure)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('sizes an auto-width text box to its longest line', () => {
    const fitted = fitToText(text('text-1', 0, 0, 'hello\nhi'), measure);
    expect(fitted.w).toBe(52);
    expect(fitted.h).toBe(Math.ceil(2 * 16 * 1.3));
  });

  it('grows an instruction downwards as its text wraps', () => {
    const short = fitToText(note('note-1', null, 'short'), measure);
    const long = fitToText(note('note-1', null, 'word '.repeat(30).trim()), measure);
    expect(short.w).toBe(224);
    expect(long.h).toBeGreaterThan(short.h);
  });
});

describe('brief', () => {
  const header = rect('rect-2', 0, 0, 800, 60);
  const screen = draft(
    rect('rect-1', 0, 0, 800, 600),
    header,
    text('text-1', 20, 20, 'Projects'),
    rect('rect-3', 680, 12, 100, 36, { text: 'Save' }),
    note('note-1', 'rect-3', 'Opens a save dialog'),
    note('note-2', null, 'Dark theme'),
  );

  it('nests each element under the smallest shape that encloses it', () => {
    const [root] = buildTree(screen.elements);
    expect(root?.element.id).toBe('rect-1');
    expect(root?.children.map((child) => child.element.id)).toEqual(['rect-2']);
    expect(root?.children[0]?.children.map((child) => child.element.id)).toEqual(['rect-3', 'text-1']);
  });

  it('states literal text, and lists instructions with what they point at', () => {
    const brief = buildBrief({ name: 'Demo', revision: 1, draft: screen });
    expect(brief).toContain('# Demo: draft revision 1');
    expect(brief).toContain('text `text-1` at (20, 20)');
    expect(brief).toContain('"Projects"');
    expect(brief).toContain('1. About rect `rect-3` "Save": "Opens a save dialog" (`note-1`)');
    expect(brief).toContain('2. About the whole sheet: "Dark theme" (`note-2`)');
    expect(brief).not.toContain('Changes since');
  });

  it('measures positions from the top-left of the drawing, wherever it sits on the sheet', () => {
    const moved = draft(rect('rect-1', 1000, 500, 300, 200), text('text-1', 1010, 520, 'Hi'));
    expect(buildBrief({ name: 'Demo', revision: 1, draft: moved })).toContain('text `text-1` at (10, 20)');
  });

  it('lists what changed since the last built revision', () => {
    const next = draft(
      rect('rect-1', 0, 0, 800, 600),
      { ...header, h: 80 },
      text('text-1', 20, 20, 'All projects'),
      note('note-1', 'rect-2', 'Opens a save dialog'),
      rect('rect-4', 0, 0, 50, 50),
    );
    const diff = diffDrafts(screen, next);
    expect(diff.added.map((el) => el.id)).toEqual(['rect-4']);
    expect(diff.removed.map((el) => el.id).sort()).toEqual(['note-2', 'rect-3']);
    expect(Object.fromEntries(diff.changed.map((change) => [change.element.id, change.what]))).toEqual({
      'rect-2': ['resized'],
      'text-1': ['resized', 'text was "Projects"'],
      'note-1': ['pointed at rect-3 before'],
    });

    const brief = buildBrief({ name: 'Demo', revision: 2, draft: next, previous: screen });
    expect(brief).toContain('## Changes since revision 1');
    expect(brief).toContain('- Removed: rect `rect-3` "Save"');
    expect(brief).toContain('- Removed: About the whole sheet: "Dark theme" (`note-2`)');
  });

  it('says so when nothing changed', () => {
    expect(buildBrief({ name: 'Demo', revision: 2, draft: screen, previous: screen })).toContain('Nothing changed in the drawing.');
  });
});
