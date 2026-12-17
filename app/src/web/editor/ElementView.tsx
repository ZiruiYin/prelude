/** How each element is drawn on the sheet. */
import { memo } from 'react';
import type { DraftElement, InstructionElement, LineElement, ShapeElement, TextElement } from '../../shared/draft.js';
import { type Point, anchorOn, arrowHead, borderPoint, boundsOf, centerOf } from '../../shared/geometry.js';
import { LINE_HEIGHT, NOTE_FAMILY, NOTE_FONT_SIZE, NOTE_PADDING, SHAPE_PADDING, TEXT_FAMILY, linesOf } from '../../shared/textLayout.js';
import { measure } from './measure.js';

export const NOTE_FILL = '#DDF1F8';
export const NOTE_LINE = '#2B9CC4';
export const NOTE_TEXT = '#0E5A78';

function Lines({ lines, x, top, lineHeight, anchor }: { lines: string[]; x: number; top: number; lineHeight: number; anchor: 'start' | 'middle' | 'end' }) {
  return (
    <>
      {lines.map((line, index) => (
        <tspan key={index} x={x} y={top + (index + 0.5) * lineHeight} textAnchor={anchor}>
          {line === '' ? ' ' : line}
        </tspan>
      ))}
    </>
  );
}

const ANCHOR = { left: 'start', center: 'middle', right: 'end' } as const;

function Shape({ el, hideText }: { el: ShapeElement; hideText: boolean }) {
  const lines = hideText ? [] : linesOf(el, measure);
  const lineHeight = el.fontSize * LINE_HEIGHT;
  const x = el.align === 'left' ? el.x + SHAPE_PADDING : el.align === 'right' ? el.x + el.w - SHAPE_PADDING : el.x + el.w / 2;
  const top = el.y + el.h / 2 - (lines.length * lineHeight) / 2;
  const paint = { fill: el.fill, stroke: el.stroke, strokeWidth: el.stroke === 'none' ? 0 : el.strokeWidth };
  return (
    <g>
      {el.type === 'rect' ? (
        <rect x={el.x} y={el.y} width={el.w} height={el.h} rx={Math.min(el.radius, el.w / 2, el.h / 2)} {...paint} />
      ) : (
        <ellipse cx={el.x + el.w / 2} cy={el.y + el.h / 2} rx={el.w / 2} ry={el.h / 2} {...paint} />
      )}
      {lines.length > 0 && (
        <text fontFamily={TEXT_FAMILY} fontSize={el.fontSize} fontWeight={el.bold ? 600 : 400} fill={el.color} dominantBaseline="central">
          <Lines lines={lines} x={x} top={top} lineHeight={lineHeight} anchor={ANCHOR[el.align]} />
        </text>
      )}
    </g>
  );
}

function Line({ el }: { el: LineElement }) {
  const from = { x: el.x1, y: el.y1 };
  const to = { x: el.x2, y: el.y2 };
  const head = el.type === 'arrow' ? arrowHead(from, to, 8 + el.strokeWidth * 2) : null;
  return (
    <g>
      <line x1={el.x1} y1={el.y1} x2={el.x2} y2={el.y2} stroke={el.stroke} strokeWidth={el.strokeWidth} strokeLinecap="round" />
      {head && <polygon points={head.map((p) => `${p.x},${p.y}`).join(' ')} fill={el.stroke} stroke={el.stroke} strokeWidth={1} strokeLinejoin="round" />}
    </g>
  );
}

function Text({ el, hideText }: { el: TextElement; hideText: boolean }) {
  if (hideText) return null;
  const lines = linesOf(el, measure);
  const x = el.align === 'left' ? el.x : el.align === 'right' ? el.x + el.w : el.x + el.w / 2;
  return (
    <text fontFamily={TEXT_FAMILY} fontSize={el.fontSize} fontWeight={el.bold ? 600 : 400} fill={el.color} dominantBaseline="central">
      <Lines lines={lines} x={x} top={el.y} lineHeight={el.fontSize * LINE_HEIGHT} anchor={ANCHOR[el.align]} />
    </text>
  );
}

/** Where an instruction's pointer starts and ends. `end` is null when it is about the whole sheet. */
export function leaderOf(note: InstructionElement, target: DraftElement | undefined): { start: Point; end: Point } | null {
  if (!target) return null;
  const noteBounds = boundsOf(note);
  const end = anchorOn(target, centerOf(noteBounds));
  return { start: borderPoint(noteBounds, end), end };
}

function Note({ el, target, hideText }: { el: InstructionElement; target: DraftElement | undefined; hideText: boolean }) {
  const leader = leaderOf(el, target);
  const lines = hideText ? [] : linesOf(el, measure);
  const lineHeight = NOTE_FONT_SIZE * LINE_HEIGHT;
  const placeholder = !hideText && el.text === '';
  return (
    <g>
      {leader && (
        <>
          <line x1={leader.start.x} y1={leader.start.y} x2={leader.end.x} y2={leader.end.y} stroke={NOTE_LINE} strokeWidth={1.5} />
          <circle cx={leader.end.x} cy={leader.end.y} r={4} fill={NOTE_LINE} />
        </>
      )}
      <rect x={el.x} y={el.y} width={el.w} height={el.h} rx={3} fill={NOTE_FILL} stroke={NOTE_LINE} strokeWidth={1.5} />
      {!target && (
        <text x={el.x} y={el.y - 7} fontFamily={TEXT_FAMILY} fontSize={11} fontWeight={600} fill={NOTE_TEXT}>
          Whole sheet
        </text>
      )}
      <text fontFamily={NOTE_FAMILY} fontSize={NOTE_FONT_SIZE} fill={NOTE_TEXT} opacity={placeholder ? 0.55 : 1} dominantBaseline="central">
        <Lines lines={placeholder ? ['Instruction for the agent'] : lines} x={el.x + NOTE_PADDING} top={el.y + NOTE_PADDING} lineHeight={lineHeight} anchor="start" />
      </text>
    </g>
  );
}

interface Props {
  el: DraftElement;
  /** For an instruction: the element it points at. */
  target?: DraftElement;
  /** True while the element's text is being typed, so the editor is not drawn over it. */
  hideText: boolean;
}

export const ElementView = memo(function ElementView({ el, target, hideText }: Props) {
  switch (el.type) {
    case 'rect':
    case 'ellipse':
      return <Shape el={el} hideText={hideText} />;
    case 'line':
    case 'arrow':
      return <Line el={el} />;
    case 'text':
      return <Text el={el} hideText={hideText} />;
    case 'instruction':
      return <Note el={el} target={target} hideText={hideText} />;
  }
});
