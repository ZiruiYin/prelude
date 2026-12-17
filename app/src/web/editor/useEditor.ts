/** The drawing being edited: its elements, the selection, and undo history. */
import { useMemo, useReducer } from 'react';
import type { DraftElement, ElementId } from '../../shared/draft.js';

export interface EditorState {
  elements: DraftElement[];
  selection: ElementId[];
  past: DraftElement[][];
  future: DraftElement[][];
}

type Action =
  | { type: 'load'; elements: DraftElement[] }
  /** A finished change: it can be undone. */
  | { type: 'apply'; elements: DraftElement[]; selection?: ElementId[] }
  /** A change still in progress, such as a drag: no history yet. */
  | { type: 'preview'; elements: DraftElement[]; selection?: ElementId[] }
  /** Ends a run of previews: `from` is what the drawing was before them. */
  | { type: 'commit'; from: DraftElement[] }
  | { type: 'select'; ids: ElementId[] }
  | { type: 'undo' }
  | { type: 'redo' };

const HISTORY_LIMIT = 200;

function prune(selection: ElementId[], elements: DraftElement[]): ElementId[] {
  const ids = new Set(elements.map((el) => el.id));
  const kept = selection.filter((id) => ids.has(id));
  return kept.length === selection.length ? selection : kept;
}

function reduce(state: EditorState, action: Action): EditorState {
  switch (action.type) {
    case 'load':
      return { elements: action.elements, selection: [], past: [], future: [] };
    case 'apply':
      return {
        elements: action.elements,
        selection: prune(action.selection ?? state.selection, action.elements),
        past: [...state.past, state.elements].slice(-HISTORY_LIMIT),
        future: [],
      };
    case 'preview':
      return { ...state, elements: action.elements, selection: prune(action.selection ?? state.selection, action.elements) };
    case 'commit':
      if (action.from === state.elements) return state;
      return { ...state, past: [...state.past, action.from].slice(-HISTORY_LIMIT), future: [] };
    case 'select':
      return { ...state, selection: prune(action.ids, state.elements) };
    case 'undo': {
      const previous = state.past.at(-1);
      if (!previous) return state;
      return {
        elements: previous,
        selection: prune(state.selection, previous),
        past: state.past.slice(0, -1),
        future: [state.elements, ...state.future],
      };
    }
    case 'redo': {
      const next = state.future[0];
      if (!next) return state;
      return {
        elements: next,
        selection: prune(state.selection, next),
        past: [...state.past, state.elements],
        future: state.future.slice(1),
      };
    }
  }
}

export interface Editor extends EditorState {
  load(elements: DraftElement[]): void;
  apply(elements: DraftElement[], selection?: ElementId[]): void;
  preview(elements: DraftElement[], selection?: ElementId[]): void;
  commit(from: DraftElement[]): void;
  select(ids: ElementId[]): void;
  undo(): void;
  redo(): void;
}

export function useEditor(): Editor {
  const [state, dispatch] = useReducer(reduce, { elements: [], selection: [], past: [], future: [] });
  const actions = useMemo(
    () => ({
      load: (elements: DraftElement[]) => dispatch({ type: 'load', elements }),
      apply: (elements: DraftElement[], selection?: ElementId[]) => dispatch({ type: 'apply', elements, selection }),
      preview: (elements: DraftElement[], selection?: ElementId[]) => dispatch({ type: 'preview', elements, selection }),
      commit: (from: DraftElement[]) => dispatch({ type: 'commit', from }),
      select: (ids: ElementId[]) => dispatch({ type: 'select', ids }),
      undo: () => dispatch({ type: 'undo' }),
      redo: () => dispatch({ type: 'redo' }),
    }),
    [],
  );
  return useMemo(() => ({ ...state, ...actions }), [state, actions]);
}
