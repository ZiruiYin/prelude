/** The drawing sheet: renders the elements and turns pointer and key input into edits. */
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import { type DraftElement, type ElementId, isLine, isShape, textOf } from '../../shared/draft.js';
import {
  type Bounds,
  type Point,
  anchorOn,
  boundsOf,
  elementAt,
  hitTest,
  intersects,
  normalize,
  translate,
  unionBounds,
} from '../../shared/geometry.js';
import { LINE_HEIGHT, fitToText, fontOf, linesOf } from '../../shared/textLayout.js';
import { ElementView, NOTE_LINE, leaderOf } from './ElementView.js';
import { TextEditor, type View } from './TextEditor.js';
import { measure } from './measure.js';
import { duplicate, newInstruction, newLine, newShape, newText, removeElements, reorder, snap, withFollowers } from './ops.js';
import type { Editor } from './useEditor.js';

export type Tool = 'select' | 'hand' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'instruction';

type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw' | 'start' | 'end';

type Gesture =
  | { kind: 'none' }
  | { kind: 'pan'; client: Point; view: View }
  | { kind: 'move'; start: Point; from: DraftElement[]; ids: Set<ElementId>; clicked: ElementId; shift: boolean; moved: boolean }
  | { kind: 'marquee'; start: Point; base: ElementId[] }
  | { kind: 'draw'; el: DraftElement; start: Point; from: DraftElement[] }
  | { kind: 'resize'; el: DraftElement; handle: Handle; from: DraftElement[]; moved: boolean }
  | { kind: 'text'; at: Point }
  | { kind: 'note'; start: Point; target: ElementId | null; from: DraftElement[] }
  | { kind: 'retarget'; id: ElementId; target: ElementId | null };

interface Editing {
  id: ElementId;
  /** The drawing before this edit began (before the element existed, if it is new). */
  from: DraftElement[];
  isNew: boolean;
}

/** Where an instruction is being pointed while the pointer is down or hovering. */
interface Aim {
  target: ElementId | null;
  to: Point | null;
}

const MIN_SIZE = 8;
const HOME: View = { x: 120, y: 96, zoom: 1 };
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

let clipboard: DraftElement[] = [];

/** The topmost element under a point. Instructions are drawn above everything else. */
function pick(elements: readonly DraftElement[], p: Point, tolerance: number): DraftElement | null {
  const ordered = [...elements.filter((el) => el.type !== 'instruction'), ...elements.filter((el) => el.type === 'instruction')];
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const el = ordered[index]!;
    if (hitTest(el, p, tolerance)) return el;
    // An unfilled shape is picked on its border, and also on the words inside it.
    if (isShape(el) && el.text !== '') {
      const lines = linesOf(el, measure);
      const width = Math.max(...lines.map((line) => measure(line, fontOf(el))));
      const height = lines.length * el.fontSize * LINE_HEIGHT;
      const cx = el.x + el.w / 2;
      const cy = el.y + el.h / 2;
      if (Math.abs(p.x - cx) <= width / 2 + tolerance && Math.abs(p.y - cy) <= height / 2 + tolerance) return el;
    }
  }
  return null;
}

function resizeBox(b: Bounds, handle: Handle, p: Point): Bounds {
  let left = b.x;
  let top = b.y;
  let right = b.x + b.w;
  let bottom = b.y + b.h;
  if (handle.includes('w')) left = Math.min(p.x, right - MIN_SIZE);
  if (handle.includes('e')) right = Math.max(p.x, left + MIN_SIZE);
  if (handle.includes('n')) top = Math.min(p.y, bottom - MIN_SIZE);
  if (handle.includes('s')) bottom = Math.max(p.y, top + MIN_SIZE);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

function handlesFor(el: DraftElement): { handle: Handle; x: number; y: number }[] {
  if (isLine(el)) {
    return [
      { handle: 'start', x: el.x1, y: el.y1 },
      { handle: 'end', x: el.x2, y: el.y2 },
    ];
  }
  const { x, y, w, h } = el;
  const sides: { handle: Handle; x: number; y: number }[] = [
    { handle: 'w', x, y: y + h / 2 },
    { handle: 'e', x: x + w, y: y + h / 2 },
  ];
  if (!isShape(el)) return sides;
  return [
    ...sides,
    { handle: 'n', x: x + w / 2, y },
    { handle: 's', x: x + w / 2, y: y + h },
    { handle: 'nw', x, y },
    { handle: 'ne', x: x + w, y },
    { handle: 'sw', x, y: y + h },
    { handle: 'se', x: x + w, y: y + h },
  ];
}

const HANDLE_CURSOR: Record<Handle, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
  start: 'move',
  end: 'move',
};

const TOOL_KEYS: Record<string, Tool> = { v: 'select', h: 'hand', r: 'rect', o: 'ellipse', l: 'line', a: 'arrow', t: 'text', i: 'instruction' };

interface Props {
  editor: Editor;
  tool: Tool;
  onTool(tool: Tool): void;
  /** False while the sheet is hidden behind another view, so it ignores the keyboard. */
  active: boolean;
}

export function Canvas({ editor, tool, onTool, active }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<View>(HOME);
  const [marquee, setMarquee] = useState<Bounds | null>(null);
  const [aim, setAim] = useState<Aim | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [panning, setPanning] = useState(false);
  const gesture = useRef<Gesture>({ kind: 'none' });
  const spaceHeld = useRef(false);

  // Handlers that outlive a render read the latest values through these.
  const viewRef = useRef(view);
  viewRef.current = view;
  const editorRef = useRef(editor);
  editorRef.current = editor;
  const editingRef = useRef(editing);
  editingRef.current = editing;

  const byId = new Map(editor.elements.map((el) => [el.id, el]));
  const selected = new Set(editor.selection);

  const toSheet = (event: { clientX: number; clientY: number }): Point => {
    const rect = svgRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (event.clientX - rect.left - v.x) / v.zoom, y: (event.clientY - rect.top - v.y) / v.zoom };
  };

  const fit = (): void => {
    const rect = svgRef.current?.getBoundingClientRect();
    const box = unionBounds(editorRef.current.elements.map(boundsOf));
    if (!rect || !box || rect.width === 0) return setView(HOME);
    const zoom = clamp(Math.min((rect.width - 160) / Math.max(box.w, 1), (rect.height - 160) / Math.max(box.h, 1)), 0.1, 1);
    setView({ zoom, x: (rect.width - box.w * zoom) / 2 - box.x * zoom, y: (rect.height - box.h * zoom) / 2 - box.y * zoom });
  };

  const zoomAround = (factor: number, center?: Point): void => {
    const rect = svgRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    const c = center ?? { x: rect.width / 2, y: rect.height / 2 };
    const zoom = clamp(v.zoom * factor, 0.1, 4);
    const k = zoom / v.zoom;
    setView({ zoom, x: c.x - (c.x - v.x) * k, y: c.y - (c.y - v.y) * k });
  };

  useEffect(fit, []); // eslint-disable-line react-hooks/exhaustive-deps

  // When the sheet changes size (the prototype opens beside it), keep the same spot in the middle.
  useEffect(() => {
    const svg = svgRef.current!;
    let last = svg.getBoundingClientRect();
    const observer = new ResizeObserver(() => {
      const next = svg.getBoundingClientRect();
      if (next.width === 0 || next.height === 0) return; // Hidden behind another view.
      const dx = (next.width - last.width) / 2;
      const dy = (next.height - last.height) / 2;
      last = next;
      if (dx !== 0 || dy !== 0) setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const svg = svgRef.current!;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        const rect = svg.getBoundingClientRect();
        zoomAround(Math.exp(-event.deltaY * 0.002), { x: event.clientX - rect.left, y: event.clientY - rect.top });
      } else {
        const v = viewRef.current;
        setView({ ...v, x: v.x - event.deltaX, y: v.y - event.deltaY });
      }
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // --- Text editing -------------------------------------------------------

  const beginEdit = (id: ElementId): void => {
    const el = byId.get(id);
    if (!el || isLine(el)) return;
    editor.select([id]);
    setEditing({ id, from: editor.elements, isNew: false });
  };

  const changeText = (text: string): void => {
    const current = editingRef.current;
    const ed = editorRef.current;
    if (!current) return;
    ed.preview(
      ed.elements.map((el) => {
        if (el.id !== current.id || isLine(el)) return el;
        return isShape(el) ? { ...el, text } : fitToText({ ...el, text }, measure);
      }),
    );
  };

  const finishEdit = (): void => {
    const current = editingRef.current;
    if (!current) return;
    editingRef.current = null;
    setEditing(null);
    const ed = editorRef.current;
    const el = ed.elements.find((candidate) => candidate.id === current.id);
    if (!el) return;
    // A text box or an instruction with nothing in it is not kept.
    if (!isShape(el) && textOf(el).trim() === '') {
      if (current.isNew) return ed.preview(current.from, []);
      ed.preview(removeElements(ed.elements, new Set([el.id])));
    }
    ed.commit(current.from);
  };

  // --- Pointer ------------------------------------------------------------

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (editingRef.current) return finishEdit();
    // Keys now belong to the sheet, not to whichever button was clicked last.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const p = toSheet(event);
    const snapOn = !event.altKey;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (event.button === 1 || tool === 'hand' || spaceHeld.current) {
      gesture.current = { kind: 'pan', client: { x: event.clientX, y: event.clientY }, view };
      setPanning(true);
      return;
    }
    if (event.button !== 0) return;
    const elements = editor.elements;
    const tolerance = 6 / view.zoom;
    const at = { x: snap(p.x, snapOn), y: snap(p.y, snapOn) };

    if (tool === 'select') {
      const hit = pick(elements, p, tolerance);
      if (!hit) {
        if (!event.shiftKey) editor.select([]);
        gesture.current = { kind: 'marquee', start: p, base: event.shiftKey ? editor.selection : [] };
        return;
      }
      let selection = editor.selection;
      if (event.shiftKey) {
        selection = selection.includes(hit.id) ? selection.filter((id) => id !== hit.id) : [...selection, hit.id];
        editor.select(selection);
        if (!selection.includes(hit.id)) return;
      } else if (!selection.includes(hit.id)) {
        selection = [hit.id];
        editor.select(selection);
      }
      gesture.current = {
        kind: 'move',
        start: p,
        from: elements,
        ids: withFollowers(elements, new Set(selection)),
        clicked: hit.id,
        shift: event.shiftKey,
        moved: false,
      };
    } else if (tool === 'rect' || tool === 'ellipse' || tool === 'line' || tool === 'arrow') {
      const el = tool === 'rect' || tool === 'ellipse' ? newShape(tool, at, elements) : newLine(tool, at, elements);
      editor.preview([...elements, el], [el.id]);
      gesture.current = { kind: 'draw', el, start: at, from: elements };
    } else if (tool === 'text') {
      gesture.current = { kind: 'text', at };
    } else if (tool === 'instruction') {
      const target = elementAt(elements, p, tolerance)?.id ?? null;
      gesture.current = { kind: 'note', start: p, target, from: elements };
      setAim({ target, to: p });
    }
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    const g = gesture.current;
    const p = toSheet(event);
    const snapOn = !event.altKey;
    const at = { x: snap(p.x, snapOn), y: snap(p.y, snapOn) };
    const tolerance = 6 / view.zoom;

    switch (g.kind) {
      case 'none': {
        if (tool !== 'instruction') return;
        const target = elementAt(editor.elements, p, tolerance)?.id ?? null;
        setAim((previous) => (previous && previous.target === target && previous.to === null ? previous : { target, to: null }));
        return;
      }
      case 'pan':
        setView({ ...g.view, x: g.view.x + event.clientX - g.client.x, y: g.view.y + event.clientY - g.client.y });
        return;
      case 'move': {
        if (!g.moved && Math.hypot(p.x - g.start.x, p.y - g.start.y) < 3 / view.zoom) return;
        g.moved = true;
        const dx = snap(p.x - g.start.x, snapOn);
        const dy = snap(p.y - g.start.y, snapOn);
        editor.preview(g.from.map((el) => (g.ids.has(el.id) ? translate(el, dx, dy) : el)));
        return;
      }
      case 'marquee': {
        const box = normalize(g.start, p);
        setMarquee(box);
        const inside = editor.elements.filter((el) => intersects(box, boundsOf(el))).map((el) => el.id);
        editor.select([...new Set([...g.base, ...inside])]);
        return;
      }
      case 'draw': {
        let el = g.el;
        if (isLine(el)) {
          let to = at;
          // Shift keeps a line level or upright.
          if (event.shiftKey) to = Math.abs(at.x - g.start.x) >= Math.abs(at.y - g.start.y) ? { x: at.x, y: g.start.y } : { x: g.start.x, y: at.y };
          el = { ...el, x2: to.x, y2: to.y };
        } else {
          el = { ...el, ...normalize(g.start, at) };
        }
        editor.preview([...g.from, el], [el.id]);
        return;
      }
      case 'resize': {
        g.moved = true;
        let el = g.el;
        if (isLine(el)) {
          el = g.handle === 'start' ? { ...el, x1: at.x, y1: at.y } : { ...el, x2: at.x, y2: at.y };
        } else {
          const box = resizeBox(boundsOf(el), g.handle, at);
          if (el.type === 'text') el = fitToText({ ...el, ...box, autoWidth: false }, measure);
          else if (el.type === 'instruction') el = fitToText({ ...el, x: box.x, w: Math.max(box.w, 96) }, measure);
          else el = { ...el, ...box };
        }
        const next = el;
        editor.preview(g.from.map((candidate) => (candidate.id === next.id ? next : candidate)));
        return;
      }
      case 'note':
        setAim({ target: g.target, to: p });
        return;
      case 'retarget':
        g.target = elementAt(editor.elements, p, tolerance)?.id ?? null;
        setAim({ target: g.target, to: p });
        return;
      case 'text':
        return;
    }
  };

  const onPointerUp = (event: ReactPointerEvent<SVGSVGElement>): void => {
    const g = gesture.current;
    gesture.current = { kind: 'none' };
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const p = toSheet(event);

    switch (g.kind) {
      case 'pan':
        setPanning(false);
        return;
      case 'move':
        if (g.moved) editor.commit(g.from);
        else if (!g.shift && editor.selection.length > 1) editor.select([g.clicked]);
        return;
      case 'marquee':
        setMarquee(null);
        return;
      case 'draw': {
        let el = editor.elements.find((candidate) => candidate.id === g.el.id) ?? g.el;
        const b = boundsOf(el);
        // A click without a drag places the tool's usual size.
        if (b.w < MIN_SIZE && b.h < MIN_SIZE) {
          if (isLine(el)) el = { ...el, x2: el.x1 + 160, y2: el.y1 };
          else el = { ...el, w: el.type === 'ellipse' ? 96 : 160, h: 96 };
        }
        editor.preview([...g.from, el], [el.id]);
        editor.commit(g.from);
        onTool('select');
        return;
      }
      case 'resize':
        if (g.moved) editor.commit(g.from);
        return;
      case 'text': {
        const el = newText(g.at, editor.elements);
        const from = editor.elements;
        editor.preview([...from, el], [el.id]);
        setEditing({ id: el.id, from, isNew: true });
        onTool('select');
        return;
      }
      case 'note': {
        const dragged = Math.hypot(p.x - g.start.x, p.y - g.start.y) > 8 / view.zoom;
        const target = g.target ? g.from.find((el) => el.id === g.target) : undefined;
        let at = { x: snap(p.x), y: snap(p.y) };
        // A click on an element puts the note beside it rather than on top of it.
        if (!dragged && target) {
          const b = boundsOf(target);
          at = { x: snap(b.x + b.w + 48), y: snap(p.y - 16) };
        }
        const note = newInstruction(at, g.target, g.from);
        editor.preview([...g.from, note], [note.id]);
        setEditing({ id: note.id, from: g.from, isNew: true });
        setAim(null);
        onTool('select');
        return;
      }
      case 'retarget':
        editor.apply(editor.elements.map((el) => (el.id === g.id && el.type === 'instruction' ? { ...el, target: g.target } : el)));
        setAim(null);
        return;
      case 'none':
        return;
    }
  };

  const startHandle = (event: ReactPointerEvent, el: DraftElement, handle: Handle): void => {
    event.stopPropagation();
    if (event.button !== 0) return;
    svgRef.current!.setPointerCapture(event.pointerId);
    gesture.current = { kind: 'resize', el, handle, from: editor.elements, moved: false };
  };

  const startRetarget = (event: ReactPointerEvent, id: ElementId, target: ElementId | null): void => {
    event.stopPropagation();
    if (event.button !== 0) return;
    svgRef.current!.setPointerCapture(event.pointerId);
    gesture.current = { kind: 'retarget', id, target };
    setAim({ target, to: toSheet(event) });
  };

  // --- Keyboard -----------------------------------------------------------

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
      // A focused button keeps the keys that press it.
      if (target.closest('button, a') && (event.key === ' ' || event.key === 'Enter')) return;
      const ed = editorRef.current;
      const ids = new Set(ed.selection);
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (event.key === ' ') {
        spaceHeld.current = true;
        event.preventDefault();
        return;
      }
      if (mod && key === 'z') {
        event.preventDefault();
        return event.shiftKey ? ed.redo() : ed.undo();
      }
      if (mod && key === 'y') {
        event.preventDefault();
        return ed.redo();
      }
      if (mod && key === 'a') {
        event.preventDefault();
        return ed.select(ed.elements.map((el) => el.id));
      }
      if (mod && key === 'c') {
        clipboard = ed.elements.filter((el) => ids.has(el.id));
        return;
      }
      if (mod && (key === 'v' || key === 'd')) {
        const sources = key === 'd' ? ed.elements.filter((el) => ids.has(el.id)) : clipboard;
        if (sources.length === 0) return;
        event.preventDefault();
        const copy = duplicate(ed.elements, sources, { x: 16, y: 16 });
        ed.apply(copy.elements, copy.ids);
        // Pasting again steps on from the last paste.
        if (key === 'v') clipboard = copy.elements.filter((el) => copy.ids.includes(el.id));
        return;
      }
      if (mod) return;

      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (ids.size === 0) return;
        event.preventDefault();
        return ed.apply(removeElements(ed.elements, ids), []);
      }
      if (event.key === 'Escape') {
        ed.select([]);
        return onTool('select');
      }
      if (event.key === 'Enter' && ed.selection.length === 1) {
        event.preventDefault();
        return beginEdit(ed.selection[0]!);
      }
      if (event.key === ']' || event.key === '[') {
        if (ids.size > 0) ed.apply(reorder(ed.elements, ids, event.key === ']' ? 'front' : 'back'));
        return;
      }
      if (event.key.startsWith('Arrow') && ids.size > 0) {
        event.preventDefault();
        const step = event.shiftKey ? 8 : 1;
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
        const moving = withFollowers(ed.elements, ids);
        return ed.apply(ed.elements.map((el) => (moving.has(el.id) ? translate(el, dx, dy) : el)));
      }
      const nextTool = TOOL_KEYS[key];
      if (nextTool) onTool(nextTool);
    };
    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.key === ' ') spaceHeld.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }); // Re-attached every render so the handler sees the current drawing.

  // --- Render -------------------------------------------------------------

  const drawn = editor.elements.filter((el) => el.type !== 'instruction');
  const notes = editor.elements.filter((el) => el.type === 'instruction');
  const single = editor.selection.length === 1 ? byId.get(editor.selection[0]!) : undefined;
  const editingEl = editing ? byId.get(editing.id) : undefined;
  const px = 1 / view.zoom;
  const step = (view.zoom < 0.5 ? 32 : 16) * view.zoom;
  const aimed = aim?.target ? byId.get(aim.target) : undefined;
  const cursor = panning ? 'grabbing' : tool === 'hand' ? 'grab' : tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair';

  const outline = (el: DraftElement) => {
    if (isLine(el)) return <line key={el.id} x1={el.x1} y1={el.y1} x2={el.x2} y2={el.y2} className="selection-line" strokeWidth={el.strokeWidth + 4 * px} />;
    return <rect key={el.id} x={el.x} y={el.y} width={el.w} height={el.h} className="selection-box" strokeWidth={px} />;
  };

  return (
    <div className="canvas">
      <svg
        ref={svgRef}
        className="sheet"
        style={{ cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => tool === 'instruction' && gesture.current.kind === 'none' && setAim(null)}
        onDoubleClick={(event) => {
          if (tool !== 'select') return;
          const hit = pick(editor.elements, toSheet(event), 6 / view.zoom);
          if (hit) beginEdit(hit.id);
        }}
      >
        <defs>
          <pattern id="sheet-grid" width={step} height={step} patternUnits="userSpaceOnUse" x={view.x % step} y={view.y % step}>
            <circle cx={1} cy={1} r={1} className="grid-dot" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#sheet-grid)" />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`}>
          {drawn.map((el) => (
            <ElementView key={el.id} el={el} hideText={editing?.id === el.id} />
          ))}
          {notes.map((el) => (
            <ElementView key={el.id} el={el} target={el.type === 'instruction' && el.target ? byId.get(el.target) : undefined} hideText={editing?.id === el.id} />
          ))}

          {aimed && (() => {
            const b = boundsOf(aimed);
            return <rect x={b.x - 3 * px} y={b.y - 3 * px} width={b.w + 6 * px} height={b.h + 6 * px} rx={4 * px} fill="none" stroke={NOTE_LINE} strokeWidth={2 * px} />;
          })()}
          {aim?.to && (() => {
            const from = aimed ? anchorOn(aimed, aim.to) : null;
            return (
              <g pointerEvents="none">
                {from && <line x1={from.x} y1={from.y} x2={aim.to.x} y2={aim.to.y} stroke={NOTE_LINE} strokeWidth={1.5 * px} strokeDasharray={`${4 * px} ${4 * px}`} />}
                <circle cx={aim.to.x} cy={aim.to.y} r={4 * px} fill={NOTE_LINE} />
              </g>
            );
          })()}

          {!editing && editor.elements.filter((el) => selected.has(el.id)).map(outline)}
          {!editing && single && gesture.current.kind !== 'move' && (
            <g>
              {handlesFor(single).map(({ handle, x, y }) => (
                <rect
                  key={handle}
                  className="handle"
                  x={x - 4 * px}
                  y={y - 4 * px}
                  width={8 * px}
                  height={8 * px}
                  strokeWidth={px}
                  style={{ cursor: HANDLE_CURSOR[handle] }}
                  onPointerDown={(event) => startHandle(event, single, handle)}
                />
              ))}
              {single.type === 'instruction' && (() => {
                const leader = leaderOf(single, single.target ? byId.get(single.target) : undefined);
                const at = leader ? leader.end : { x: single.x - 16 * px, y: single.y + single.h / 2 };
                return (
                  <circle
                    className="handle pointer-handle"
                    cx={at.x}
                    cy={at.y}
                    r={6 * px}
                    strokeWidth={1.5 * px}
                    onPointerDown={(event) => startRetarget(event, single.id, single.target)}
                  >
                    <title>Drag onto the element this instruction is about</title>
                  </circle>
                );
              })()}
            </g>
          )}
          {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} className="marquee" strokeWidth={px} />}
        </g>
      </svg>

      {editingEl && !isLine(editingEl) && <TextEditor key={editingEl.id} el={editingEl} view={view} onChange={changeText} onDone={finishEdit} />}

      {editor.elements.length === 0 && !editing && (
        <p className="canvas-hint">
          Pick a tool and drag on the sheet. Use Instruction to point a note at something and tell the agent how it should behave.
        </p>
      )}

      <div className="zoom">
        <button type="button" onClick={() => zoomAround(1 / 1.25)} title="Zoom out">
          −
        </button>
        <button type="button" className="zoom-level" onClick={() => zoomAround(1 / view.zoom)} title="Back to 100%">
          {Math.round(view.zoom * 100)}%
        </button>
        <button type="button" onClick={() => zoomAround(1.25)} title="Zoom in">
          +
        </button>
        <button type="button" onClick={fit} title="Show the whole drawing">
          Fit
        </button>
      </div>
    </div>
  );
}
