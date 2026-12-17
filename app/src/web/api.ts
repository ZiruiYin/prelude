/** Calls to the server, and the live event stream. */
import { useEffect, useRef, useState } from 'react';
import type { Draft } from '../shared/draft.js';
import type { Place, ProjectDetail, ProjectMeta, ServerEvent } from '../shared/protocol.js';

/** Browsers finish a request from a closed page only if it is under 64 KB. */
const KEEPALIVE_LIMIT = 60_000;

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(payload.error ?? `The server answered ${response.status}.`);
  return payload as T;
}

export const api = {
  place: () => request<Place>('GET', '/api/info'),
  projects: () => request<ProjectMeta[]>('GET', '/api/projects'),
  create: (name: string) => request<ProjectMeta>('POST', '/api/projects', { name }),
  open: (id: string) => request<ProjectDetail>('GET', `/api/projects/${id}`),
  rename: (id: string, name: string) => request<ProjectMeta>('PATCH', `/api/projects/${id}`, { name }),
  remove: (id: string) => request<{ ok: true }>('DELETE', `/api/projects/${id}`),
  saveDraft: (id: string, draft: Draft) => request<{ ok: true }>('PUT', `/api/projects/${id}/draft`, draft),
  /** Saves as the page closes, when there is no waiting for an answer. False if the drawing is too big for that. */
  saveDraftClosing: (id: string, draft: Draft): boolean => {
    const body = JSON.stringify(draft);
    if (new Blob([body]).size > KEEPALIVE_LIMIT) return false;
    void fetch(`/api/projects/${id}/draft`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => undefined);
    return true;
  },
  build: (id: string, snapshot: string, model: string) => request<ProjectMeta>('POST', `/api/projects/${id}/build`, { snapshot, model }),
  chat: (id: string, text: string, model: string) => request<{ ok: true }>('POST', `/api/projects/${id}/chat`, { text, model }),
  stop: (id: string) => request<{ stopped: boolean }>('POST', `/api/projects/${id}/stop`),
};

type Handler = (event: ServerEvent) => void;
const handlers = new Set<Handler>();

/** One connection for as long as the page is open. Prelude stops when it goes. */
const source = new EventSource('/events');
source.onmessage = (message) => {
  const event = JSON.parse(message.data as string) as ServerEvent;
  for (const handler of handlers) handler(event);
};

/** Listens to the server's events for as long as the component is mounted. */
export function useServerEvents(onEvent: Handler): void {
  const latest = useRef(onEvent);
  latest.current = onEvent;
  useEffect(() => {
    const handler: Handler = (event) => latest.current(event);
    handlers.add(handler);
    return () => void handlers.delete(handler);
  }, []);
}

/** Whether Prelude has stopped while this page was still open. */
export function useStopped(): boolean {
  const [stopped, setStopped] = useState(false);
  useEffect(() => {
    let timer: number | undefined;
    const lost = (): void => {
      // The browser keeps trying to connect again, so a short break is not worth a message.
      timer ??= window.setTimeout(() => setStopped(true), 4_000);
    };
    const back = (): void => {
      window.clearTimeout(timer);
      timer = undefined;
      setStopped(false);
    };
    source.addEventListener('error', lost);
    source.addEventListener('open', back);
    return () => {
      window.clearTimeout(timer);
      source.removeEventListener('error', lost);
      source.removeEventListener('open', back);
    };
  }, []);
  return stopped;
}
