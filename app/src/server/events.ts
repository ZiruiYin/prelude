/** One stream of server-sent events that every open page listens to. */
import type { ServerResponse } from 'node:http';
import type { ServerEvent } from '../shared/protocol.js';
import { pageClosed, pageOpened } from './lifetime.js';

const listeners = new Set<ServerResponse>();

export function subscribe(res: ServerResponse): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });
  res.write(': connected\n\n');
  listeners.add(res);
  pageOpened();
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
  res.on('close', () => {
    clearInterval(heartbeat);
    listeners.delete(res);
    pageClosed();
  });
}

export function publish(event: ServerEvent): void {
  const frame = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of listeners) res.write(frame);
}
