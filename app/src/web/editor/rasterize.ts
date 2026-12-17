/**
 * Draws a draft as a PNG for the agent to look at: the same picture as the sheet,
 * plus each element's id beside it so the picture can be matched to the brief.
 */
import { type DraftElement, isLine, isShape } from '../../shared/draft.js';
import { arrowHead, boundsOf, unionBounds } from '../../shared/geometry.js';
import { LINE_HEIGHT, NOTE_FONT_SIZE, NOTE_PADDING, SHAPE_PADDING, TEXT_FAMILY, fontOf, linesOf } from '../../shared/textLayout.js';
import { NOTE_FILL, NOTE_LINE, NOTE_TEXT, leaderOf } from './ElementView.js';
import { measure } from './measure.js';

const MARGIN = 48;
const MAX_SIDE = 1800;

function drawLines(ctx: CanvasRenderingContext2D, lines: string[], x: number, top: number, lineHeight: number): void {
  lines.forEach((line, index) => ctx.fillText(line, x, top + (index + 0.5) * lineHeight));
}

function drawElement(ctx: CanvasRenderingContext2D, el: DraftElement, byId: Map<string, DraftElement>): void {
  ctx.textBaseline = 'middle';
  if (isLine(el)) {
    ctx.strokeStyle = el.stroke;
    ctx.fillStyle = el.stroke;
    ctx.lineWidth = el.strokeWidth;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(el.x1, el.y1);
    ctx.lineTo(el.x2, el.y2);
    ctx.stroke();
    if (el.type === 'arrow') {
      const [tip, left, right] = arrowHead({ x: el.x1, y: el.y1 }, { x: el.x2, y: el.y2 }, 8 + el.strokeWidth * 2);
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.lineTo(left.x, left.y);
      ctx.lineTo(right.x, right.y);
      ctx.closePath();
      ctx.fill();
    }
    return;
  }

  if (el.type === 'instruction') {
    const leader = leaderOf(el, el.target ? byId.get(el.target) : undefined);
    ctx.strokeStyle = NOTE_LINE;
    ctx.fillStyle = NOTE_LINE;
    ctx.lineWidth = 1.5;
    if (leader) {
      ctx.beginPath();
      ctx.moveTo(leader.start.x, leader.start.y);
      ctx.lineTo(leader.end.x, leader.end.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(leader.end.x, leader.end.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = NOTE_FILL;
    ctx.beginPath();
    ctx.roundRect(el.x, el.y, el.w, el.h, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = NOTE_TEXT;
    ctx.textAlign = 'left';
    ctx.font = fontOf(el);
    drawLines(ctx, linesOf(el, measure), el.x + NOTE_PADDING, el.y + NOTE_PADDING, NOTE_FONT_SIZE * LINE_HEIGHT);
    return;
  }

  const lineHeight = el.fontSize * LINE_HEIGHT;
  const lines = linesOf(el, measure);
  ctx.font = fontOf(el);
  ctx.textAlign = el.align;

  if (isShape(el)) {
    ctx.beginPath();
    if (el.type === 'rect') ctx.roundRect(el.x, el.y, el.w, el.h, Math.min(el.radius, el.w / 2, el.h / 2));
    else ctx.ellipse(el.x + el.w / 2, el.y + el.h / 2, el.w / 2, el.h / 2, 0, 0, Math.PI * 2);
    if (el.fill !== 'none') {
      ctx.fillStyle = el.fill;
      ctx.fill();
    }
    if (el.stroke !== 'none') {
      ctx.strokeStyle = el.stroke;
      ctx.lineWidth = el.strokeWidth;
      ctx.stroke();
    }
    ctx.fillStyle = el.color;
    const x = el.align === 'left' ? el.x + SHAPE_PADDING : el.align === 'right' ? el.x + el.w - SHAPE_PADDING : el.x + el.w / 2;
    drawLines(ctx, lines, x, el.y + el.h / 2 - (lines.length * lineHeight) / 2, lineHeight);
    return;
  }

  ctx.fillStyle = el.color;
  const x = el.align === 'left' ? el.x : el.align === 'right' ? el.x + el.w : el.x + el.w / 2;
  drawLines(ctx, lines, x, el.y, lineHeight);
}

function drawTag(ctx: CanvasRenderingContext2D, el: DraftElement): void {
  const b = boundsOf(el);
  ctx.font = `500 10px ${TEXT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  const width = ctx.measureText(el.id).width;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.fillRect(b.x - 1, b.y - 13, width + 4, 12);
  ctx.fillStyle = '#8A4FBF';
  ctx.fillText(el.id, b.x + 1, b.y - 2);
}

/** Returns the drawing as a PNG data URL, or null when nothing is drawn. */
export function rasterize(elements: readonly DraftElement[]): string | null {
  const box = unionBounds(elements.map(boundsOf));
  if (!box) return null;
  const width = box.w + MARGIN * 2;
  const height = box.h + MARGIN * 2;
  const scale = Math.min(2, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.translate(MARGIN - box.x, MARGIN - box.y);

  const byId = new Map(elements.map((el) => [el.id, el]));
  const drawn = elements.filter((el) => el.type !== 'instruction');
  const notes = elements.filter((el) => el.type === 'instruction');
  for (const el of drawn) drawElement(ctx, el, byId);
  for (const el of notes) drawElement(ctx, el, byId);
  for (const el of drawn) drawTag(ctx, el);
  return canvas.toDataURL('image/png');
}
