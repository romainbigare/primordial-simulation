// The page isolates itself with its service worker (web/src/isolated.ts, service-worker.ts). Run after `npx tsc -p .`:
// `node --test test/isolated.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

/** A tab of a browser: each `visit` is a load of the page, which says whether it started, whether it asked to be loaded again,
 * and why it is not isolated. `workers` stands for `navigator.serviceWorker`. */
function tab(workers) {
  const kept = new Map(), sessionStorage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) };
  return async (crossOriginIsolated, controller = null) => {
    const seen = { started: false, again: false };
    const page = new Function('self', 'navigator', 'sessionStorage', 'location', 'setTimeout', `${plain('isolated')}\nreturn { isolate, whyNotIsolated };`)(
      { crossOriginIsolated }, { serviceWorker: workers && { ...workers, controller } }, sessionStorage, { reload: () => { seen.again = true; } }, f => setTimeout(f, 1));
    void page.isolate().then(() => { seen.started = true; });
    await new Promise(r => setTimeout(r, 20));
    return { ...seen, why: page.whyNotIsolated() };
  };
}
const INSTALLS = { register: async () => {}, ready: Promise.resolve({}) }, NEVER = new Promise(() => {});

test('a page that is not isolated loads once more, and never again where that did not help', async () => {
  const visit = tab(INSTALLS);
  assert.deepEqual(await visit(false), { started: false, again: true, why: '' });
  assert.deepEqual(await visit(true), { started: true, again: false, why: '' });
  // (A load that goes by the service worker, as a forced one does, is put right by one more.)
  assert.ok((await visit(false)).again);
  for (const controller of [null, {}]) {
    const stays = await visit(false, controller);
    assert.ok(stays.started && !stays.again && stays.why);
  }
});

test('the page starts, and says why it is not isolated, where its service worker cannot be there', async () => {
  const blocked = { register: async () => { throw new Error('blocked'); }, ready: NEVER };
  for (const workers of [undefined, blocked, { register: async () => {}, ready: NEVER }]) {
    const seen = await tab(workers)(false);
    assert.ok(seen.started && !seen.again && seen.why, JSON.stringify(seen));
  }
});

test('the service worker answers loads of the page alone, asks the server each time and adds the two headers', async () => {
  const on = {}, asked = [], page = new Response('page', { status: 404, headers: { 'content-type': 'text/html' } }), redirect = { type: 'opaqueredirect' };
  let answer = page;
  new Function('self', 'fetch', plain('service-worker'))({ skipWaiting: async () => {}, addEventListener: (kind, f) => { on[kind] = f; } },
    async (request, init) => { asked.push(init.cache); return answer; });
  const load = async request => { let given; on.fetch({ request, respondWith: a => { given = a; } }); return given; };
  assert.equal(await load({ mode: 'cors', method: 'GET' }), undefined);
  const given = await load({ mode: 'navigate', method: 'GET' });
  assert.deepEqual([given.status, await given.text(), given.headers.get('content-type')], [404, 'page', 'text/html']);
  assert.deepEqual([given.headers.get('cross-origin-opener-policy'), given.headers.get('cross-origin-embedder-policy')], ['same-origin', 'require-corp']);
  answer = redirect;
  assert.equal(await load({ mode: 'navigate', method: 'GET' }), redirect);
  assert.deepEqual(asked, ['no-cache', 'no-cache']);
});
