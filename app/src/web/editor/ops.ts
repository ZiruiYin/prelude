/** Pure operations on the list of elements. */
import {
  type DraftElement,
  type ElementId,
  type ElementType,
  type InstructionElement,
  type LineElement,
  type ShapeElement,
  type TextElement,
  nextId,
} from '../../shared/draft.js';
import { type Point, translate } from '../../shared/geometry.js';
import { NOTE_MIN_HEIGHT } from '../../shared/textLayout.js';

export const INK = '#1F2328';
export const GRID = 8;

export const snap = (value: number, on = true): number => (on ? Math.round(value / GRID) * GRID : Math.round(value));

export function newShape(type: 'rect' | 'ellipse', at: Point, elements: readonly DraftElement[]): ShapeElement {
  return {
    id: nextId(type, elements),
    type,
    x: at.x,
    y: at.y,
    w: 0,
    h: 0,
    fill: 'none',
    stroke: INK,
    strokeWidth: 2,
    radius: type === 'rect' ? 4 : 0,
    text: '',
    fontSize: 16,
    bold: false,
    align: 'center',
    color: INK,
  };
}

export function newLine(type: 'line' | 'arrow', at: Point, elements: readonly DraftElement[]): LineElement {
  return { id: nextId(type, elements), type, x1: at.x, y1: at.y, x2: at.x, y2: at.y, stroke: INK, strokeWidth: 2 };
}

export function newText(at: Point, elements: readonly DraftElement[]): TextElement {
  return {
    id: nextId('text', elements),
    type: 'text',
    x: at.x,
    y: at.y,
    w: 8,
    h: 21,
    text: '',
    fontSize: 16,
    bold: false,
    align: 'left',
    color: INK,
    autoWidth: true,
  };
}

export function newInstruction(at: Point, target: ElementId | null, elements: readonly DraftElement[]): InstructionElement {
  return { id: nextId('instruction', elements), type: 'instruction', x: at.x, y: at.y, w: 224, h: NOTE_MIN_HEIGHT, text: '', target };
}

/** Removes elements. An instruction that pointed at one of them now points at the whole sheet. */
export function removeElements(elements: readonly DraftElement[], ids: ReadonlySet<ElementId>): DraftElement[] {
  return elements
    .filter((el) => !ids.has(el.id))
    .map((el) => (el.type === 'instruction' && el.target && ids.has(el.target) ? { ...el, target: null } : el));
}

/** Copies elements, offset from the originals. A copied instruction follows a copied target. */
export function duplicate(
  elements: readonly DraftElement[],
  sources: readonly DraftElement[],
  offset: Point,
): { elements: DraftElement[]; ids: ElementId[] } {
  const result = [...elements];
  const renamed = new Map<ElementId, ElementId>();
  const copies: DraftElement[] = [];
  for (const source of sources) {
    const id = nextId(source.type as ElementType, [...result, ...copies]);
    renamed.set(source.id, id);
    copies.push({ ...translate(source, offset.x, offset.y), id });
  }
  for (const copy of copies) {
    if (copy.type === 'instruction' && copy.target) {
      const target = renamed.get(copy.target) ?? copy.target;
      result.push({ ...copy, target: result.some((el) => el.id === target) || renamed.has(copy.target) ? target : null });
    } else {
      result.push(copy);
    }
  }
  return { elements: result, ids: copies.map((copy) => copy.id) };
}

export function reorder(elements: readonly DraftElement[], ids: ReadonlySet<ElementId>, to: 'front' | 'back'): DraftElement[] {
  const picked = elements.filter((el) => ids.has(el.id));
  const rest = elements.filter((el) => !ids.has(el.id));
  return to === 'front' ? [...rest, ...picked] : [...picked, ...rest];
}

/** The ids that move together: the selection, and every instruction pointing into it. */
export function withFollowers(elements: readonly DraftElement[], ids: ReadonlySet<ElementId>): Set<ElementId> {
  const moving = new Set(ids);
  for (const el of elements) {
    if (el.type === 'instruction' && el.target && ids.has(el.target)) moving.add(el.id);
  }
  return moving;
}
