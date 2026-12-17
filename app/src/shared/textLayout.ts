import { type DraftElement, type InstructionElement, type TextElement, isLine } from './draft.js';

/** Returns the width of a string set in a CSS font shorthand. */
export type Measure = (text: string, font: string) => number;

export const TEXT_FAMILY = "'Barlow', 'Segoe UI', system-ui, sans-serif";
export const NOTE_FAMILY = "'Architects Daughter', 'Segoe Print', 'Comic Sans MS', cursive";
export const NOTE_FONT_SIZE = 15;
export const NOTE_PADDING = 10;
export const NOTE_MIN_HEIGHT = 40;
export const SHAPE_PADDING = 8;
export const LINE_HEIGHT = 1.3;

export function fontOf(el: DraftElement): string {
  if (el.type === 'instruction') return `400 ${NOTE_FONT_SIZE}px ${NOTE_FAMILY}`;
  if (isLine(el)) return `400 14px ${TEXT_FAMILY}`;
  return `${el.bold ? 600 : 400} ${el.fontSize}px ${TEXT_FAMILY}`;
}

export function fontSizeOf(el: DraftElement): number {
  if (el.type === 'instruction') return NOTE_FONT_SIZE;
  if (isLine(el)) return 14;
  return el.fontSize;
}

function breakWord(word: string, maxWidth: number, font: string, measure: Measure): string[] {
  const parts: string[] = [];
  let current = '';
  for (const char of word) {
    if (current !== '' && measure(current + char, font) > maxWidth) {
      parts.push(current);
      current = char;
    } else {
      current += char;
    }
  }
  if (current !== '') parts.push(current);
  return parts;
}

/** Breaks text into lines no wider than `maxWidth`. Line breaks typed by the person are kept. */
export function wrapText(text: string, maxWidth: number, font: string, measure: Measure): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    if (!Number.isFinite(maxWidth) || measure(paragraph, font) <= maxWidth) {
      lines.push(paragraph);
      continue;
    }
    let current = '';
    for (const word of paragraph.split(' ')) {
      const candidate = current === '' ? word : `${current} ${word}`;
      if (measure(candidate, font) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current !== '') lines.push(current);
      if (measure(word, font) <= maxWidth) {
        current = word;
      } else {
        const pieces = breakWord(word, maxWidth, font, measure);
        current = pieces.pop() ?? '';
        lines.push(...pieces);
      }
    }
    lines.push(current);
  }
  return lines;
}

/** The lines an element's text is drawn as. */
export function linesOf(el: DraftElement, measure: Measure): string[] {
  if (isLine(el)) return [];
  if (el.text === '') return [];
  const font = fontOf(el);
  if (el.type === 'text') return wrapText(el.text, el.autoWidth ? Infinity : el.w, font, measure);
  if (el.type === 'instruction') return wrapText(el.text, el.w - NOTE_PADDING * 2, font, measure);
  return wrapText(el.text, Math.max(el.w - SHAPE_PADDING * 2, el.fontSize), font, measure);
}

/** Sizes a text box or an instruction to its text. Shapes keep the size they were drawn at. */
export function fitToText<T extends TextElement | InstructionElement>(el: T, measure: Measure): T {
  const font = fontOf(el);
  const lineHeight = fontSizeOf(el) * LINE_HEIGHT;
  if (el.type === 'instruction') {
    const lines = wrapText(el.text, el.w - NOTE_PADDING * 2, font, measure);
    const h = Math.max(NOTE_MIN_HEIGHT, Math.ceil(lines.length * lineHeight + NOTE_PADDING * 2));
    return { ...el, h };
  }
  const lines = wrapText(el.text, el.autoWidth ? Infinity : el.w, font, measure);
  const h = Math.ceil(Math.max(1, lines.length) * lineHeight);
  if (!el.autoWidth) return { ...el, h };
  const widest = Math.max(0, ...lines.map((line) => measure(line, font)));
  return { ...el, w: Math.max(Math.ceil(widest) + 2, 8), h };
}
