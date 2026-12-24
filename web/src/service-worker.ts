// The page's service worker: it adds to each load of the page the two headers that isolate it (isolated.ts). It answers
// page loads alone, each from the server (the browser's own copy only where the server says it is the same), and keeps
// nothing: a new version of the page shows at once. All else the page loads goes by it. It runs as a separate script
// beside the page (build.mjs).

interface PageLoad extends Event { request: Request; respondWith(answer: Promise<Response>): void }
const host = self as unknown as { skipWaiting(): Promise<void>; addEventListener(kind: 'install' | 'fetch', on: (e: PageLoad) => void): void };

const ISOLATING = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

host.addEventListener('install', () => { void host.skipWaiting(); });
host.addEventListener('fetch', e => { if (e.request.mode === 'navigate' && e.request.method === 'GET') e.respondWith(isolating(e.request)); });

async function isolating(request: Request): Promise<Response> {
  const answer = await fetch(request, { cache: 'no-cache' });
  // (A redirect goes back as it is: the browser follows it, with a load of its own.)
  if (answer.type === 'opaqueredirect') return answer;
  const headers = new Headers(answer.headers);
  Object.entries(ISOLATING).forEach(([name, value]) => headers.set(name, value));
  return new Response(answer.body, { status: answer.status, statusText: answer.statusText, headers });
}

export {};
