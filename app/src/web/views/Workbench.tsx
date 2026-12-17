/** One design: the drawing sheet, the prototype, and the agent beside them. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { DRAFT_FORMAT, DRAFT_VERSION, type DraftElement } from '../../shared/draft.js';
import { type ChatEntry, DEFAULT_MODEL, MODELS, type ProjectMeta, prototypeUrl } from '../../shared/protocol.js';
import { api, useServerEvents } from '../api.js';
import { Canvas, type Tool } from '../editor/Canvas.js';
import { Inspector } from '../editor/Inspector.js';
import { Toolbar } from '../editor/Toolbar.js';
import { rasterize } from '../editor/rasterize.js';
import { useEditor } from '../editor/useEditor.js';
import { AgentPanel } from '../panel/AgentPanel.js';

type Mode = 'draw' | 'prototype' | 'both';
type SaveState = 'saved' | 'saving' | 'failed';

const MODE_LABELS: Record<Mode, string> = { draw: 'Draw', prototype: 'Prototype', both: 'Side by side' };
const MODEL_KEY = 'prelude.model';

function storedModel(): string {
  const stored = localStorage.getItem(MODEL_KEY);
  return MODELS.some((choice) => choice.id === stored) ? stored! : DEFAULT_MODEL;
}

export function Workbench({ id, onHome }: { id: string; onHome(): void }) {
  const editor = useEditor();
  const [meta, setMeta] = useState<ProjectMeta | null>(null);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [live, setLive] = useState('');
  const [busy, setBusy] = useState(false);
  const [runtimeErrors, setRuntimeErrors] = useState<string[]>([]);
  const [mode, setMode] = useState<Mode>('draw');
  const [tool, setTool] = useState<Tool>('select');
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [model, setModel] = useState(storedModel);
  const [frame, setFrame] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);

  /** The elements as last written to disk, to tell when there is something to save. */
  const saved = useRef<DraftElement[] | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    api.open(id).then(
      (detail) => {
        if (cancelled) return;
        saved.current = detail.draft.elements;
        editor.load(detail.draft.elements);
        setMeta(detail.meta);
        setEntries(detail.chat);
        setBusy(detail.busy);
        if (detail.meta.revision > 0) setMode('both');
      },
      (reason: Error) => setError(reason.message),
    );
    return () => {
      cancelled = true;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useCallback(
    async (elements: DraftElement[]): Promise<boolean> => {
      window.clearTimeout(timer.current);
      if (elements === saved.current) return true;
      setSaveState('saving');
      try {
        await api.saveDraft(id, { format: DRAFT_FORMAT, version: DRAFT_VERSION, elements });
        saved.current = elements;
        setSaveState('saved');
        return true;
      } catch {
        setSaveState('failed');
        return false;
      }
    },
    [id],
  );

  // Save shortly after each change, so the draft on disk is always the drawing on screen.
  useEffect(() => {
    if (saved.current === null || editor.elements === saved.current) return;
    setSaveState('saving');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(editor.elements), 500);
    return () => window.clearTimeout(timer.current);
  }, [editor.elements, save]);

  // Closing the page stops Prelude, so a change not saved yet goes with it.
  const latest = useRef(editor.elements);
  latest.current = editor.elements;
  useEffect(() => {
    const unsaved = (): boolean => saved.current !== null && latest.current !== saved.current;
    const onClose = (event: BeforeUnloadEvent): void => {
      if (!unsaved()) return;
      const elements = latest.current;
      if (api.saveDraftClosing(id, { format: DRAFT_FORMAT, version: DRAFT_VERSION, elements })) return;
      void save(elements);
      event.preventDefault();
    };
    window.addEventListener('beforeunload', onClose);
    return () => window.removeEventListener('beforeunload', onClose);
  }, [id, save]);

  useServerEvents((event) => {
    if (event.type === 'projects' || event.project !== id) return;
    switch (event.type) {
      case 'meta':
        return setMeta(event.meta);
      case 'chat':
        if (event.entry.kind === 'assistant') setLive('');
        return setEntries((list) => [...list, event.entry]);
      case 'delta':
        return setLive((text) => text + event.text);
      case 'agent':
        setLive('');
        return setBusy(event.busy);
      case 'runtime':
        return setRuntimeErrors(event.errors);
    }
  });

  const fail = (reason: unknown): void => setError((reason as Error).message);

  const build = async (): Promise<void> => {
    setError(null);
    const snapshot = rasterize(editor.elements);
    if (!snapshot) return setError('Draw something first: the sheet is empty.');
    if (!(await save(editor.elements))) return setError('The drawing could not be saved, so it was not built.');
    try {
      setMeta(await api.build(id, snapshot, model));
      setFrame((count) => count + 1);
      if (mode === 'draw') setMode('both');
    } catch (reason) {
      fail(reason);
    }
  };

  const send = (text: string): void => {
    setError(null);
    api.chat(id, text, model).catch(fail);
  };

  const pickModel = (next: string): void => {
    localStorage.setItem(MODEL_KEY, next);
    setModel(next);
  };

  const rename = (name: string): void => {
    setRenaming(false);
    if (!meta || name.trim() === '' || name.trim() === meta.name) return;
    api.rename(id, name).then(setMeta, fail);
  };

  if (!meta) {
    return (
      <main className="loading">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button type="button" className="button" onClick={onHome}>
              Back to designs
            </button>
          </>
        ) : (
          <p>Opening the design</p>
        )}
      </main>
    );
  }

  const built = meta.revision > 0;

  return (
    <div className="workbench">
      <header className="titleblock">
        <button type="button" className="titleblock-cell titleblock-home" onClick={onHome}>
          Designs
        </button>
        <div className="titleblock-cell titleblock-name">
          <span className="cell-label">Design</span>
          {renaming ? (
            <input
              autoFocus
              defaultValue={meta.name}
              aria-label="Design name"
              onBlur={(event) => rename(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') rename(event.currentTarget.value);
                if (event.key === 'Escape') setRenaming(false);
              }}
            />
          ) : (
            <button type="button" className="cell-value cell-rename" title="Rename" onClick={() => setRenaming(true)}>
              {meta.name}
            </button>
          )}
        </div>
        <div className="titleblock-cell">
          <span className="cell-label">Revision</span>
          <span className="cell-value">{built ? `r${meta.revision}` : 'Not built'}</span>
        </div>
        <div className="titleblock-cell">
          <span className="cell-label">Draft</span>
          <span className="cell-value" role="status">
            {saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving' : 'Not saved'}
          </span>
        </div>
        <div className="titleblock-cell titleblock-modes" role="group" aria-label="View">
          {(Object.keys(MODE_LABELS) as Mode[]).map((option) => (
            <button key={option} type="button" aria-pressed={mode === option} onClick={() => setMode(option)}>
              {MODE_LABELS[option]}
            </button>
          ))}
        </div>
        <div className="titleblock-cell titleblock-build">
          <button type="button" className="button button-primary" disabled={busy} onClick={() => void build()}>
            {built ? 'Update prototype' : 'Build prototype'}
          </button>
        </div>
      </header>

      {error && (
        <div className="banner" role="alert">
          <span>{error}</span>
          <button type="button" className="link-button" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="body">
        <div className="stage" data-mode={mode}>
          <section className="draw" aria-label="Drawing">
            <Toolbar tool={tool} onTool={setTool} canUndo={editor.past.length > 0} canRedo={editor.future.length > 0} onUndo={editor.undo} onRedo={editor.redo} />
            <div className="draw-area">
              <Canvas editor={editor} tool={tool} onTool={setTool} active={mode !== 'prototype'} />
              <Inspector editor={editor} />
            </div>
          </section>

          <section className="proto" aria-label="Prototype">
            {built ? (
              <>
                <div className="proto-bar">
                  <span className="proto-address">{window.location.host + prototypeUrl(id)}</span>
                  <button type="button" className="link-button" onClick={() => setFrame((count) => count + 1)}>
                    Reload
                  </button>
                  <a className="link-button" href={prototypeUrl(id)} target="_blank" rel="noreferrer">
                    Open in a tab
                  </a>
                </div>
                <iframe key={frame} title="Prototype" src={prototypeUrl(id)} />
              </>
            ) : (
              <div className="proto-empty">
                <p>No prototype yet.</p>
                <p>Draw the screen, add instructions where behaviour matters, then choose Build prototype.</p>
              </div>
            )}
          </section>
        </div>

        <AgentPanel
          entries={entries}
          live={live}
          busy={busy}
          runtimeErrors={runtimeErrors}
          model={model}
          onModel={pickModel}
          onSend={send}
          onStop={() => void api.stop(id).catch(fail)}
        />
      </div>
    </div>
  );
}
