/** The strip of settings for whatever is selected. */
import { type DraftElement, type ElementId, type TextAlign, isLine, isShape, textOf } from '../../shared/draft.js';
import { fitToText } from '../../shared/textLayout.js';
import { measure } from './measure.js';
import { INK, duplicate, removeElements, reorder } from './ops.js';
import type { Editor } from './useEditor.js';

const FILLS = ['none', '#FFFFFF', '#EEF1F4', '#C9D0D8', INK, '#FBE3A1', '#F6CFC9', '#CDE8D5'];
const STROKES = [INK, '#7B8591', '#C4392F', '#2C7A4B', 'none'];
const TEXT_COLORS = [INK, '#7B8591', '#FFFFFF', '#C4392F', '#2C7A4B'];
const SIZES = [12, 14, 16, 20, 28, 40];
const WIDTHS = [1, 2, 4];
const RADII: { label: string; value: number }[] = [
  { label: 'Square', value: 0 },
  { label: 'Soft', value: 4 },
  { label: 'Round', value: 12 },
  { label: 'Pill', value: 999 },
];

function Swatches({ label, colors, value, onPick }: { label: string; colors: string[]; value: string | null; onPick(color: string): void }) {
  return (
    <div className="field" role="group" aria-label={label}>
      <span className="field-label">{label}</span>
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          className={`swatch${color === 'none' ? ' swatch-none' : ''}`}
          style={color === 'none' ? undefined : { background: color }}
          aria-pressed={value === color}
          aria-label={color === 'none' ? `No ${label.toLowerCase()}` : `${label} ${color}`}
          title={color === 'none' ? 'None' : color}
          onClick={() => onPick(color)}
        />
      ))}
    </div>
  );
}

/** The value every element shares, or null when they differ. */
function shared<T>(values: T[]): T | null {
  return values.length > 0 && values.every((value) => value === values[0]) ? values[0]! : null;
}

export function Inspector({ editor }: { editor: Editor }) {
  const ids = new Set<ElementId>(editor.selection);
  const picked = editor.elements.filter((el) => ids.has(el.id));
  if (picked.length === 0) return null;

  const patch = (change: (el: DraftElement) => DraftElement): void => {
    editor.apply(editor.elements.map((el) => (ids.has(el.id) ? change(el) : el)));
  };

  const shapes = picked.filter(isShape);
  const lines = picked.filter(isLine);
  const texts = picked.filter((el) => el.type === 'text');
  const lettered = [...shapes, ...texts];
  const stroked = [...shapes, ...lines];
  const note = picked.length === 1 && picked[0]!.type === 'instruction' ? picked[0] : null;
  const target = note?.target ? editor.elements.find((el) => el.id === note.target) : undefined;

  const restyleText = (change: Partial<{ fontSize: number; bold: boolean; align: TextAlign; color: string }>): void =>
    patch((el) => {
      if (isShape(el)) return { ...el, ...change };
      if (el.type === 'text') return fitToText({ ...el, ...change }, measure);
      return el;
    });

  return (
    <div className="inspector" role="toolbar" aria-label="Selection settings">
      {shapes.length > 0 && (
        <Swatches label="Fill" colors={FILLS} value={shared(shapes.map((el) => el.fill))} onPick={(fill) => patch((el) => (isShape(el) ? { ...el, fill } : el))} />
      )}
      {stroked.length > 0 && (
        <>
          <Swatches
            label={shapes.length > 0 ? 'Border' : 'Colour'}
            colors={shapes.length > 0 ? STROKES : STROKES.filter((color) => color !== 'none')}
            value={shared(stroked.map((el) => el.stroke))}
            onPick={(stroke) => patch((el) => (isShape(el) || isLine(el) ? { ...el, stroke } : el))}
          />
          <div className="field" role="group" aria-label="Line weight">
            {WIDTHS.map((width) => (
              <button
                key={width}
                type="button"
                className="chip"
                aria-pressed={shared(stroked.map((el) => el.strokeWidth)) === width}
                title={`${width}px line`}
                onClick={() => patch((el) => (isShape(el) || isLine(el) ? { ...el, strokeWidth: width } : el))}
              >
                <span className="weight" style={{ height: width }} />
              </button>
            ))}
          </div>
        </>
      )}
      {shapes.some((el) => el.type === 'rect') && (
        <label className="field">
          <span className="field-label">Corners</span>
          <select
            value={shared(shapes.map((el) => el.radius)) ?? ''}
            onChange={(event) => {
              const radius = Number(event.target.value);
              patch((el) => (el.type === 'rect' ? { ...el, radius } : el));
            }}
          >
            <option value="" disabled>
              Mixed
            </option>
            {RADII.map((radius) => (
              <option key={radius.value} value={radius.value}>
                {radius.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {lettered.length > 0 && (
        <>
          <label className="field">
            <span className="field-label">Text</span>
            <select value={shared(lettered.map((el) => el.fontSize)) ?? ''} onChange={(event) => restyleText({ fontSize: Number(event.target.value) })}>
              <option value="" disabled>
                Mixed
              </option>
              {SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
          <div className="field" role="group" aria-label="Text style">
            <button
              type="button"
              className="chip chip-bold"
              aria-pressed={shared(lettered.map((el) => el.bold)) === true}
              title="Bold"
              onClick={() => restyleText({ bold: shared(lettered.map((el) => el.bold)) !== true })}
            >
              B
            </button>
            {(['left', 'center', 'right'] as const).map((align) => (
              <button
                key={align}
                type="button"
                className="chip"
                aria-pressed={shared(lettered.map((el) => el.align)) === align}
                title={`Align ${align}`}
                onClick={() => restyleText({ align })}
              >
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <path
                    d={align === 'left' ? 'M2 4h12M2 8h7M2 12h10' : align === 'center' ? 'M2 4h12M4.5 8h7M3 12h10' : 'M2 4h12M7 8h7M4 12h10'}
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            ))}
          </div>
          <Swatches label="Ink" colors={TEXT_COLORS} value={shared(lettered.map((el) => el.color))} onPick={(color) => restyleText({ color })} />
        </>
      )}
      {note && (
        <div className="field">
          <span className="note-about">
            {target ? `About ${target.type}${textOf(target) ? ` “${textOf(target).slice(0, 24)}”` : ` ${target.id}`}` : 'About the whole sheet'}
          </span>
          {target && (
            <button type="button" className="chip chip-word" onClick={() => patch((el) => (el.type === 'instruction' ? { ...el, target: null } : el))}>
              Detach
            </button>
          )}
        </div>
      )}
      <div className="field field-end">
        <button type="button" className="chip chip-word" title="Bring to front (])" onClick={() => editor.apply(reorder(editor.elements, ids, 'front'))}>
          Front
        </button>
        <button type="button" className="chip chip-word" title="Send to back ([)" onClick={() => editor.apply(reorder(editor.elements, ids, 'back'))}>
          Back
        </button>
        <button
          type="button"
          className="chip chip-word"
          title="Duplicate (Ctrl+D)"
          onClick={() => {
            const copy = duplicate(editor.elements, picked, { x: 16, y: 16 });
            editor.apply(copy.elements, copy.ids);
          }}
        >
          Duplicate
        </button>
        <button type="button" className="chip chip-word" title="Delete (Del)" onClick={() => editor.apply(removeElements(editor.elements, ids), [])}>
          Delete
        </button>
      </div>
    </div>
  );
}
