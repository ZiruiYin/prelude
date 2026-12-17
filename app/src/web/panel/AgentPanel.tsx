/** The conversation with the build agent. */
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { type ChatEntry, MODELS } from '../../shared/protocol.js';
import { Markdown } from './Markdown.js';

interface Props {
  entries: ChatEntry[];
  /** The reply the agent is writing right now, not yet finished. */
  live: string;
  busy: boolean;
  /** Errors from the prototype's page that the agent has not been told about. */
  runtimeErrors: string[];
  model: string;
  onModel(model: string): void;
  onSend(text: string): void;
  onStop(): void;
}

function Entry({ entry }: { entry: ChatEntry }) {
  switch (entry.kind) {
    case 'user':
      return <div className="entry entry-user">{entry.text}</div>;
    case 'assistant':
      return (
        <div className="entry entry-agent">
          <Markdown text={entry.text} />
        </div>
      );
    case 'tool':
      return (
        <div className="entry entry-step">
          <span>{entry.name}</span> {entry.detail && <code>{entry.detail}</code>}
        </div>
      );
    case 'notice':
      return <div className="entry entry-notice">{entry.text}</div>;
    case 'error':
      return <div className="entry entry-error">{entry.text}</div>;
    case 'done':
      return <div className="entry entry-done">Finished in {entry.seconds < 60 ? `${entry.seconds} s` : `${Math.floor(entry.seconds / 60)} min ${entry.seconds % 60} s`}</div>;
  }
}

export function AgentPanel({ entries, live, busy, runtimeErrors, model, onModel, onSend, onStop }: Props) {
  const [text, setText] = useState('');
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.length, live, busy]);

  const submit = (event?: FormEvent): void => {
    event?.preventDefault();
    const message = text.trim();
    if (message === '' || busy) return;
    onSend(message);
    setText('');
  };

  return (
    <aside className="panel" aria-label="Agent">
      <header className="panel-head">
        <h2>Agent</h2>
        <label>
          <span className="visually-hidden">Model</span>
          <select value={model} onChange={(event) => onModel(event.target.value)} disabled={busy}>
            {MODELS.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.label}
              </option>
            ))}
          </select>
        </label>
      </header>

      <div className="panel-log" ref={log}>
        {entries.length === 0 && !busy && (
          <p className="panel-empty">
            Draw the screen, then choose Build prototype. The agent reads the drawing and its instructions, writes the prototype, and you can talk it
            through changes here.
          </p>
        )}
        {entries.map((entry, index) => (
          <Entry key={index} entry={entry} />
        ))}
        {live !== '' && (
          <div className="entry entry-agent">
            <Markdown text={live} />
          </div>
        )}
        {busy && live === '' && <div className="entry entry-working">Working</div>}
      </div>

      {runtimeErrors.length > 0 && !busy && (
        <div className="panel-alert">
          <p>The prototype reported {runtimeErrors.length === 1 ? 'an error' : `${runtimeErrors.length} errors`}.</p>
          <button type="button" onClick={() => onSend(`The prototype's page reported this error. Find the cause and fix it.\n\n${runtimeErrors.join('\n\n')}`)}>
            Ask the agent to fix it
          </button>
        </div>
      )}

      <form className="panel-form" onSubmit={submit}>
        <textarea
          value={text}
          rows={3}
          placeholder={busy ? 'The agent is working' : 'Ask for a change, or ask a question'}
          aria-label="Message to the agent"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) submit(event);
          }}
        />
        {busy ? (
          <button type="button" className="button" onClick={onStop}>
            Stop
          </button>
        ) : (
          <button type="submit" className="button" disabled={text.trim() === ''}>
            Send
          </button>
        )}
      </form>
    </aside>
  );
}
