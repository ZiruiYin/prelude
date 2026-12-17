/** The tool rail beside the sheet. */
import type { ReactNode } from 'react';
import type { Tool } from './Canvas.js';

interface ToolSpec {
  tool: Tool;
  name: string;
  hint: string;
  shortcut: string;
  icon: ReactNode;
}

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const TOOLS: ToolSpec[] = [
  { tool: 'select', name: 'Select', hint: 'Select, move and resize', shortcut: 'V', icon: <path d="M5 3l12 7-5.2 1.4L9.4 17z" {...stroke} /> },
  {
    tool: 'hand',
    name: 'Pan',
    hint: 'Drag the sheet (or hold Space)',
    shortcut: 'H',
    icon: <path d="M7 10V5.5a1.3 1.3 0 012.6 0V9m0-4.5V4a1.3 1.3 0 012.6 0v5m0-3.7a1.3 1.3 0 012.6 0V11c0 3.5-1.6 6-4.6 6-2.4 0-3.6-1.2-5-3.6L4.2 11a1.2 1.2 0 012-1.2z" {...stroke} />,
  },
  { tool: 'rect', name: 'Rectangle', hint: 'A panel, a button, a field', shortcut: 'R', icon: <rect x="3.5" y="5" width="13" height="10" rx="1.5" {...stroke} /> },
  { tool: 'ellipse', name: 'Ellipse', hint: 'An avatar, a badge', shortcut: 'O', icon: <ellipse cx="10" cy="10" rx="6.5" ry="5.5" {...stroke} /> },
  { tool: 'line', name: 'Line', hint: 'A divider (Shift keeps it straight)', shortcut: 'L', icon: <path d="M4 16L16 4" {...stroke} /> },
  { tool: 'arrow', name: 'Arrow', hint: 'A flow from one thing to another', shortcut: 'A', icon: <path d="M4 16L16 4m-6 0h6v6" {...stroke} /> },
  { tool: 'text', name: 'Text', hint: 'Words that appear in the prototype', shortcut: 'T', icon: <path d="M5 5h10M10 5v11" {...stroke} /> },
];

const INSTRUCTION: ToolSpec = {
  tool: 'instruction',
  name: 'Instruction',
  hint: 'A note to the agent: drag from the thing it is about',
  shortcut: 'I',
  icon: (
    <>
      <path d="M8 4h8.5v7H8z" {...stroke} />
      <path d="M8 9.5L3.5 16" {...stroke} />
      <circle cx="3.5" cy="16" r="1.4" fill="currentColor" />
    </>
  ),
};

function ToolButton({ spec, current, onTool }: { spec: ToolSpec; current: Tool; onTool(tool: Tool): void }) {
  return (
    <button
      type="button"
      className={`tool${spec.tool === 'instruction' ? ' tool-instruction' : ''}`}
      aria-pressed={current === spec.tool}
      aria-label={spec.name}
      title={`${spec.name} (${spec.shortcut}): ${spec.hint}`}
      onClick={() => onTool(spec.tool)}
    >
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
        {spec.icon}
      </svg>
      <kbd>{spec.shortcut}</kbd>
    </button>
  );
}

interface Props {
  tool: Tool;
  onTool(tool: Tool): void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo(): void;
  onRedo(): void;
}

export function Toolbar({ tool, onTool, canUndo, canRedo, onUndo, onRedo }: Props) {
  return (
    <nav className="toolbar" aria-label="Drawing tools">
      {TOOLS.map((spec) => (
        <ToolButton key={spec.tool} spec={spec} current={tool} onTool={onTool} />
      ))}
      <hr />
      <ToolButton spec={INSTRUCTION} current={tool} onTool={onTool} />
      <div className="toolbar-end">
        <button type="button" className="tool" disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl+Z)" onClick={onUndo}>
          <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
            <path d="M7 5L3.5 8.5 7 12M4 8.5h8a4 4 0 010 8h-2" {...stroke} />
          </svg>
        </button>
        <button type="button" className="tool" disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)" onClick={onRedo}>
          <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
            <path d="M13 5l3.5 3.5L13 12m3-3.5H8a4 4 0 000 8h2" {...stroke} />
          </svg>
        </button>
      </div>
    </nav>
  );
}
