/** The box you type in, laid over the element whose text is being edited. */
import { useEffect, useRef } from 'react';
import type { InstructionElement, ShapeElement, TextElement } from '../../shared/draft.js';
import { LINE_HEIGHT, NOTE_PADDING, SHAPE_PADDING, fontOf, fontSizeOf, wrapText } from '../../shared/textLayout.js';
import { NOTE_TEXT } from './ElementView.js';
import { measure } from './measure.js';

export interface View {
  x: number;
  y: number;
  zoom: number;
}

interface Props {
  el: ShapeElement | TextElement | InstructionElement;
  view: View;
  onChange(text: string): void;
  onDone(): void;
}

export function TextEditor({ el, view, onChange, onDone }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const area = ref.current;
    if (!area) return;
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
  }, []);

  const lineHeight = fontSizeOf(el) * LINE_HEIGHT;
  let box: { x: number; y: number; w: number; h: number };
  let align: 'left' | 'center' | 'right' = 'left';
  let color = NOTE_TEXT;
  let wrap = true;
  if (el.type === 'instruction') {
    box = { x: el.x + NOTE_PADDING, y: el.y + NOTE_PADDING, w: el.w - NOTE_PADDING * 2, h: el.h - NOTE_PADDING * 2 };
  } else if (el.type === 'text') {
    wrap = !el.autoWidth;
    // An auto-width box grows as you type; leave room for the next character.
    box = { x: el.x, y: el.y, w: el.autoWidth ? el.w + el.fontSize * 2 : el.w, h: el.h };
    align = el.autoWidth ? 'left' : el.align;
    color = el.color;
  } else {
    const inner = Math.max(el.w - SHAPE_PADDING * 2, el.fontSize);
    const lines = wrapText(el.text, inner, fontOf(el), measure);
    const h = Math.max(1, lines.length) * lineHeight;
    box = { x: el.x + (el.w - inner) / 2, y: el.y + el.h / 2 - h / 2, w: inner, h };
    align = el.align;
    color = el.color;
  }

  return (
    <textarea
      ref={ref}
      className="text-editor"
      value={el.text}
      spellCheck={false}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onDone}
      onKeyDown={(event) => {
        if (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey)) {
          event.preventDefault();
          onDone();
        }
        event.stopPropagation();
      }}
      style={{
        left: view.x + box.x * view.zoom,
        top: view.y + box.y * view.zoom,
        width: box.w,
        height: Math.max(box.h, lineHeight),
        transform: `scale(${view.zoom})`,
        font: fontOf(el),
        lineHeight: LINE_HEIGHT,
        textAlign: align,
        color,
        whiteSpace: wrap ? 'pre-wrap' : 'pre',
      }}
    />
  );
}
