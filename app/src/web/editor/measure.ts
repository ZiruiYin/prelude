import type { Measure } from '../../shared/textLayout.js';

const context = document.createElement('canvas').getContext('2d')!;
const cache = new Map<string, number>();

/** Measures text with the browser's own font metrics. */
export const measure: Measure = (text, font) => {
  const key = `${font}\n${text}`;
  const known = cache.get(key);
  if (known !== undefined) return known;
  context.font = font;
  const width = context.measureText(text).width;
  if (cache.size > 5000) cache.clear();
  cache.set(key, width);
  return width;
};

/** Widths measured before the drawing fonts arrived are wrong; forget them. */
export function forgetMeasurements(): void {
  cache.clear();
}
