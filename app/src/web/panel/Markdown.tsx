/** A small Markdown renderer for the agent's replies: paragraphs, lists, code, bold and inline code. */
import type { ReactNode } from 'react';

function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const token = match[0];
    parts.push(token.startsWith('`') ? <code key={match.index}>{token.slice(1, -1)}</code> : <strong key={match.index}>{token.slice(2, -2)}</strong>);
    last = match.index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.split('\n');
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    if (line.startsWith('```')) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index]!.startsWith('```')) code.push(lines[index++]!);
      index += 1;
      blocks.push(<pre key={blocks.length}>{code.join('\n')}</pre>);
    } else if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: string[] = [];
      while (index < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[index]!)) items.push(lines[index++]!.replace(/^\s*([-*]|\d+\.)\s+/, ''));
      const children = items.map((item, itemIndex) => <li key={itemIndex}>{inline(item)}</li>);
      blocks.push(ordered ? <ol key={blocks.length}>{children}</ol> : <ul key={blocks.length}>{children}</ul>);
    } else if (/^#{1,6}\s/.test(line)) {
      blocks.push(
        <p key={blocks.length} className="md-heading">
          {inline(line.replace(/^#{1,6}\s+/, ''))}
        </p>,
      );
      index += 1;
    } else if (line.trim() === '') {
      index += 1;
    } else {
      const paragraph: string[] = [];
      while (index < lines.length && lines[index]!.trim() !== '' && !lines[index]!.startsWith('```') && !/^\s*([-*]|\d+\.)\s+/.test(lines[index]!)) {
        paragraph.push(lines[index++]!);
      }
      blocks.push(<p key={blocks.length}>{inline(paragraph.join(' '))}</p>);
    }
  }
  return <div className="md">{blocks}</div>;
}
