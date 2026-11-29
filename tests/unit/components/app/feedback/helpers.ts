/**
 * What the feedback component tests share: the routes `fetch` answers, as
 * t-114's do, and the calls a test reads back.
 */
import type { ReactNode } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { vi } from 'vitest';
import type { FeedbackReportWire } from '@/lib/app/feedback/wire';

export const urlOf = (u: RequestInfo | URL): string =>
  typeof u === 'string' ? u : u instanceof URL ? u.href : u.url;

export const bodyOf = (init?: RequestInit): unknown =>
  JSON.parse(typeof init?.body === 'string' ? init.body : 'null');

export const ok = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify({ success: true, data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

export const refused = (status: number, code: string, message: string): Response =>
  new Response(JSON.stringify({ success: false, error: { code, message } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

export const report = (over: Partial<FeedbackReportWire> = {}): FeedbackReportWire => ({
  id: 'fb_1',
  kind: 'review',
  message: 'The verdict misses the point.',
  summary: null,
  assessmentId: 'asm_1',
  rewriteId: null,
  conversationId: null,
  workspaceId: 'ws_a',
  section: 'verdict',
  item: null,
  contextAccess: false,
  contextAccessChangedAt: null,
  status: 'new',
  createdAt: '2026-11-29T10:00:00.000Z',
  ...over,
});

/** A `fetch` answering `POST /api/v1/feedback` and `PATCH /api/v1/feedback/{id}`. */
export function feedbackFetch(answers: {
  post?: (body: unknown) => Response;
  patch?: (id: string, body: unknown) => Response;
}) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlOf(input);
    const method = init?.method ?? 'GET';
    if (url === '/api/v1/feedback' && method === 'POST') {
      return (answers.post ?? ((b) => ok(report(b as Partial<FeedbackReportWire>), 201)))(
        bodyOf(init)
      );
    }
    const m = /^\/api\/v1\/feedback\/([^/?]+)$/.exec(url);
    if (m && method === 'PATCH' && answers.patch) return answers.patch(m[1], bodyOf(init));
    throw new Error(`unexpected ${method} ${url}`);
  });
}

/** The bodies a fetch mock was sent for one method and URL. */
export const sent = (fetchMock: ReturnType<typeof feedbackFetch>, method: string, url: string) =>
  fetchMock.mock.calls
    .filter(([u, init]) => urlOf(u) === url && (init?.method ?? 'GET') === method)
    .map(([, init]) => bodyOf(init));

/**
 * Renders a tree the way the server does and puts its HTML in the document,
 * where Testing Library's `screen` reads it. For a tree holding an async
 * server component, which React's client renderer (`render`) refuses.
 */
export async function renderOnServer(node: ReactNode): Promise<HTMLElement> {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  const container = document.createElement('div');
  container.innerHTML = await new Response(stream).text();
  document.body.replaceChildren(container);
  return container;
}
