// 最初の画面(opening.js)の出す・出さない・必ず開く、を確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../opening.js', import.meta.url), 'utf8');
const motionSrc = readFileSync(new URL('../motion.js', import.meta.url), 'utf8');

function store(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}
function run({ visibility = 'visible', reduce = false, supports = true, search = '', hash = '', session = store(), local = store(), storageThrows = false } = {}) {
  const cls = new Set();
  const on = {};
  const docOn = {};
  const timers = [];
  let removed = false;
  const win = {
    matchMedia: () => ({ matches: reduce }),
    CSS: { supports: () => supports },
    location: { search, hash },
    addEventListener: (t, f, o) => { on[t] = { f, o }; },
    removeEventListener: (t) => { delete on[t]; },
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; },
  };
  Object.defineProperty(win, 'sessionStorage', { get() { if (storageThrows) throw new Error('blocked'); return session; } });
  Object.defineProperty(win, 'localStorage', { get() { if (storageThrows) throw new Error('blocked'); return local; } });
  const document = {
    visibilityState: visibility,
    documentElement: { classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c) } },
    addEventListener: (t, f) => { docOn[t] = f; },
    removeEventListener: (t) => { delete docOn[t]; },
    querySelector: () => ({ remove() { removed = true; } }),
  };
  vm.runInNewContext(src, { window: win, document, CSS: win.CSS });
  return { cls, on, docOn, timers, document, api: win.NexsistOpening, session, removed: () => removed };
}

test('opening shows on the first visit in a tab, then not again', () => {
  const first = run();
  assert.ok(first.cls.has('is-opening'));
  const again = run({ session: first.session });
  assert.equal(again.cls.size, 0);
  assert.equal(again.api, undefined);
  assert.ok(run({ session: first.session, search: '?opening=1' }).cls.has('is-opening'), '確認用の指定では毎回出る');
});

test('opening is not shown when it would get in the way', () => {
  const cases = {
    reduce: { reduce: true },
    hidden: { visibility: 'hidden' },
    hash: { hash: '#contact' },
    paused: { local: store({ 'nexsist-motion-paused': '1' }), search: '?opening=1' },
    oldBrowser: { supports: false },
    noStorage: { storageThrows: true },
  };
  for (const [name, opt] of Object.entries(cases)) assert.equal(run(opt).cls.size, 0, name);
});

test('any click, key, wheel or swipe opens the page at once', () => {
  for (const type of ['click', 'keydown', 'wheel', 'touchmove']) {
    const h = run();
    const got = [];
    h.api.onFinish((skipped) => got.push(skipped));
    assert.equal(h.on[type].o.passive, true);
    h.on[type].f();
    assert.deepEqual([...h.cls], ['is-opened'], type);
    assert.deepEqual(got, [true]);
    assert.equal(Object.keys(h.on).length, 0, '後片付け');
    h.api.finish(false);
    assert.deepEqual(got, [true], '二重に開かない');
  }
});

test('opening always ends: failsafe timer and tab hiding', () => {
  const h = run();
  assert.ok(h.timers[0].ms <= 5000);
  h.timers[0].f();
  assert.equal(h.api.isActive(), false);
  h.timers.at(-1).f();
  assert.equal(h.removed(), true);
  const t = run();
  t.document.visibilityState = 'hidden';
  t.docOn.visibilitychange();
  assert.equal(t.api.isActive(), false);
});

test('a slow page is opened without the opening', () => {
  const win = {};
  const props = [];
  const cls = [];
  vm.runInNewContext(motionSrc, { window: win, document: { addEventListener() {}, documentElement: { clientWidth: 1000, classList: { add: (c) => cls.push(c) } } } });
  const mark = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 300 }), style: { setProperty: (k) => props.push(k) }, querySelector: () => null };
  const hero = { querySelector: () => mark, classList: { add() {} } };
  const got = [];
  win.NexsistMotion.playOpening(hero, { isRunning: () => false, burst() {} }, { isLate: () => true, isActive: () => true, finish: (s) => got.push(s), onFinish() {} });
  win.NexsistMotion.playOpening(hero, { isRunning: () => false, burst() {} }, { isLate: () => false, isActive: () => true, finish: (s) => got.push(s), onFinish() {} });
  assert.deepEqual(got, [true, true]);
  assert.deepEqual([props, cls], [[], []]);
  assert.equal(run().api.isLate(), false);
});

test('logo is placed at the centre and fits the screen', () => {
  const win = {};
  vm.runInNewContext(motionSrc, { window: win, document: { addEventListener() {} } });
  const M = win.NexsistMotion;
  for (const [vw, vh, box] of [[1440, 900, { left: 170, top: 145, width: 390, height: 390 }], [375, 667, { left: 22, top: 97, width: 128, height: 128 }], [844, 390, { left: 22, top: 97, width: 230, height: 230 }]]) {
    const p = M.openingPlacement(box, vw, vh);
    const cx = box.left + box.width / 2 + p.x;
    const cy = box.top + box.height / 2 + p.y;
    const r = (box.width * p.scale) / 2;
    assert.ok(Math.abs(cx - vw / 2) < 0.01);
    assert.ok(cy - r > 0 && cy + r < p.wordTop && p.wordTop < vh - 60, `${vw}x${vh}`);
  }
  assert.ok(M.OPENING_MS > M.INTRO.burst && M.OPENING_MS <= 2500);
});
