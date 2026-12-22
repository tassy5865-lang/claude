// motion.js(ヒーローの網・スクロール出現)のテスト。
// 実行: node --test ai-consult-lp/tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../motion.js', import.meta.url), 'utf8');

// motion.js を読み込む。extra でブラウザの部品(モック)を足せる。DOMContentLoaded は呼ばない
function load(extra = {}) {
  const sandbox = {
    console, Math, JSON,
    document: { addEventListener() {} },
    ...extra,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return sandbox;
}

// 再現できる乱数
function seeded(seed = 1) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

test('nodeCount scales with area and stays within 14..44', () => {
  const { nodeCount } = load().NexsistMotion;
  const phone = nodeCount(375, 700);
  const pc = nodeCount(1280, 800);
  assert.ok(phone >= 16 && phone <= 24, `phone ${phone}`);
  assert.ok(pc >= 36 && pc <= 44, `pc ${pc}`);
  assert.equal(nodeCount(100, 100), 14);
  assert.equal(nodeCount(4000, 3000), 44);
});

test('createNodes keeps nodes inside and slow', () => {
  const { createNodes } = load().NexsistMotion;
  const nodes = createNodes(40, 800, 600, seeded(7));
  assert.equal(nodes.length, 40);
  for (const n of nodes) {
    assert.ok(n.x >= 0 && n.x <= 800 && n.y >= 0 && n.y <= 600);
    assert.ok(Math.abs(n.vx) <= 0.25 && Math.abs(n.vy) <= 0.25);
  }
});

test('stepNodes bounces at edges', () => {
  const { stepNodes } = load().NexsistMotion;
  const n = { x: 799.9, y: 300, vx: 0.2, vy: 0 };
  stepNodes([n], 800, 600, null);
  assert.ok(n.x <= 800, `x ${n.x}`);
  assert.ok(n.vx < 0);
});

test('stepNodes pulls nodes toward the pointer a little', () => {
  const { stepNodes } = load().NexsistMotion;
  const n = { x: 300, y: 300, vx: 0, vy: 0 };
  const pointer = { x: 400, y: 300 };
  const before = Math.hypot(pointer.x - n.x, pointer.y - n.y);
  stepNodes([n], 800, 600, pointer);
  const after = Math.hypot(pointer.x - n.x, pointer.y - n.y);
  assert.ok(after < before, 'moved closer');
  assert.ok(before - after <= 0.6 + 1e-9, `moved ${before - after}`);
  // 遠い点は引き寄せない
  const far = { x: 10, y: 10, vx: 0, vy: 0 };
  stepNodes([far], 800, 600, pointer);
  assert.deepEqual([far.x, far.y], [10, 10]);
});

test('linksFor returns pairs closer than maxDist with fading alpha', () => {
  const { linksFor } = load().NexsistMotion;
  const links = linksFor([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 300, y: 0 }], 120);
  assert.equal(links.length, 1);
  assert.equal(links[0].a, 0);
  assert.equal(links[0].b, 1);
  assert.ok(Math.abs(links[0].alpha - (1 - 50 / 120)) < 1e-9);
});

// ---- Task 2: 描画と停止の制御(ブラウザの部品はモック) ----
function netHarness({ visibility = 'visible', withIO = true, withRO = false } = {}) {
  const calls = { raf: 0, arc: 0, stroke: 0 };
  const rafQueue = [];
  const docListeners = {};
  const heroListeners = {};
  const ios = [];
  const ctx = new Proxy({}, {
    get: (t, k) => {
      if (k === 'arc') return () => { calls.arc++; };
      if (k === 'stroke') return () => { calls.stroke++; };
      if (k in t) return t[k];
      return () => {};
    },
    set: (t, k, v) => { t[k] = v; return true; },
  });
  const rect = { left: 0, top: 0, right: 1200, bottom: 700, width: 1200, height: 700 };
  const hero = {
    clientWidth: 1200,
    clientHeight: 700,
    classList: classList(),
    addEventListener: (type, fn, opts) => { heroListeners[type] = { fn, opts }; },
    querySelector: () => ({ getBoundingClientRect: () => ({ left: 650, top: 200, right: 1150, bottom: 600 }) }),
    getBoundingClientRect: () => rect,
  };
  const canvas = { parentElement: hero, clientWidth: 1200, clientHeight: 700, width: 0, height: 0, getContext: () => ctx, getBoundingClientRect: () => rect, style: {} };
  const doc = {
    visibilityState: visibility,
    addEventListener: (type, fn) => { (docListeners[type] ||= []).push(fn); },
  };
  const winListeners = {};
  const ros = [];
  const extra = {
    document: doc,
    devicePixelRatio: 3,
    requestAnimationFrame: (fn) => { calls.raf++; rafQueue.push(fn); return calls.raf; },
    cancelAnimationFrame: () => { rafQueue.length = 0; },
    addEventListener: (type, fn, opts) => { winListeners[type] = { fn, opts }; },
  };
  if (withIO) extra.IntersectionObserver = class { constructor(cb) { this.cb = cb; ios.push(this); } observe() {} unobserve() {} disconnect() {} };
  if (withRO) extra.ResizeObserver = class { constructor(cb) { this._cb = cb; this.off = false; ros.push(this); this.cb = (e) => { if (!this.off) this._cb(e); }; } observe() {} disconnect() { this.off = true; } };
  const sb = load(extra);
  let clock = 0;
  const frame = (dt = 17) => { clock += dt; const fns = rafQueue.splice(0); fns.forEach((f) => f(clock)); };
  return { M: sb.NexsistMotion, canvas, hero, heroListeners, docListeners, winListeners, ios, ros, calls, frame, doc };
}

test('reduced motion draws one still frame and never loops', () => {
  const h = netHarness();
  const net = h.M.startNet(h.canvas, { reduce: true });
  assert.equal(h.calls.raf, 0);
  assert.ok(h.calls.arc + h.calls.stroke > 0, 'drew something');
  assert.equal(net.isRunning(), false);
  assert.equal(h.heroListeners.pointermove, undefined); // 反応もしない
});

test('canvas buffer is capped at 2x pixel ratio', () => {
  const h = netHarness();
  h.M.startNet(h.canvas, { reduce: true });
  assert.equal(h.canvas.width, 2400);
  assert.equal(h.canvas.height, 1400);
});

test('loop pauses when hidden and resumes when visible', () => {
  const h = netHarness();
  const net = h.M.startNet(h.canvas, { reduce: false });
  assert.equal(net.isRunning(), true);
  h.frame();
  assert.ok(h.calls.raf >= 2, 'keeps requesting frames');
  const io = h.ios[0];
  io.cb([{ isIntersecting: false }]);
  assert.equal(net.isRunning(), false);
  const before = h.calls.raf;
  h.frame();
  assert.equal(h.calls.raf, before, 'no frames while off-screen');
  io.cb([{ isIntersecting: true }]);
  assert.equal(net.isRunning(), true);
  h.doc.visibilityState = 'hidden';
  h.docListeners.visibilitychange.forEach((f) => f());
  assert.equal(net.isRunning(), false);
  h.doc.visibilityState = 'visible';
  h.docListeners.visibilitychange.forEach((f) => f());
  assert.equal(net.isRunning(), true);
  net.stop();
  assert.equal(net.isRunning(), false);
});

test('pointer listeners are passive', () => {
  const h = netHarness();
  h.M.startNet(h.canvas, { reduce: false });
  assert.equal(h.heroListeners.pointermove.opts.passive, true);
  assert.equal(h.heroListeners.pointerleave.opts.passive, true);
});

// ---- Task 3: スクロール出現 ----
function classList() {
  const s = new Set();
  return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c) };
}
function revealHarness({ withIO = true } = {}) {
  const parent = {};
  const els = [0, 1, 2, 3, 4, 5].map(() => ({ classList: classList(), style: {}, parentElement: parent }));
  const root = { documentElement: { classList: classList() }, querySelectorAll: () => els };
  const ios = [];
  const extra = withIO
    ? { IntersectionObserver: class { constructor(cb, opts) { this.cb = cb; this.opts = opts; this.watched = new Set(); ios.push(this); } observe(el) { this.watched.add(el); } unobserve(el) { this.watched.delete(el); } disconnect() {} } }
    : {};
  const M = load(extra).NexsistMotion;
  return { M, root, els, ios };
}

test('reveal is skipped without IntersectionObserver', () => {
  const h = revealHarness({ withIO: false });
  assert.equal(h.M.setupReveal(h.root, { reduce: false }), false);
  assert.equal(h.root.documentElement.classList.contains('js-motion'), false);
});

test('reveal is skipped for reduced motion', () => {
  const h = revealHarness();
  assert.equal(h.M.setupReveal(h.root, { reduce: true }), false);
  assert.equal(h.root.documentElement.classList.contains('js-motion'), false);
  assert.equal(h.ios.length, 0);
});

test('revealed elements stay revealed', () => {
  const h = revealHarness();
  assert.equal(h.M.setupReveal(h.root, { reduce: false }), true);
  assert.equal(h.root.documentElement.classList.contains('js-motion'), true);
  const io = h.ios[0];
  assert.equal(io.watched.size, 6);
  io.cb([{ target: h.els[0], isIntersecting: true }, { target: h.els[1], isIntersecting: false }]);
  assert.equal(h.els[0].classList.contains('is-in'), true);
  assert.equal(h.els[1].classList.contains('is-in'), false);
  assert.equal(io.watched.has(h.els[0]), false, 'unobserved after reveal');
  assert.equal(io.watched.has(h.els[1]), true);
});

test('siblings get a short stagger capped at 280ms', () => {
  const h = revealHarness();
  h.M.setupReveal(h.root, { reduce: false });
  const delays = h.els.map((e) => parseInt(e.style.animationDelay || '0', 10));
  assert.deepEqual(delays, [0, 70, 140, 210, 280, 280]);
});

// ---- 最終レビュー・codex 8回目(2026-11-21) ----
test('hero is marked paused while the loop is stopped (orbs pause too)', () => {
  const h = netHarness();
  const net = h.M.startNet(h.canvas, { reduce: false });
  assert.equal(h.hero.classList.contains('is-paused'), false);
  h.ios[0].cb([{ isIntersecting: false }]);
  assert.equal(h.hero.classList.contains('is-paused'), true);
  h.ios[0].cb([{ isIntersecting: true }]);
  assert.equal(h.hero.classList.contains('is-paused'), false);
  net.stop();
  assert.equal(h.hero.classList.contains('is-paused'), true);
});

test('drawing is capped near 60fps on fast displays', () => {
  const h = netHarness();
  h.M.startNet(h.canvas, { reduce: false });
  h.frame(17);
  const drawn = h.calls.arc;
  h.frame(8); // 120Hz の次のフレーム(8ms後)は描かない
  assert.equal(h.calls.arc, drawn, 'skipped');
  h.frame(9); // 合計17ms後は描く
  assert.ok(h.calls.arc > drawn, 'drew again');
});

test('turning on reduced motion mid-visit stops the net and shows all content', () => {
  const h = netHarness();
  const net = h.M.startNet(h.canvas, { reduce: false });
  const root = { documentElement: { classList: classList() } };
  root.documentElement.classList.add('js-motion');
  let onChange = null;
  const mq = { matches: false, addEventListener: (type, fn) => { if (type === 'change') onChange = fn; } };
  h.M.watchReduce(mq, net, root);
  assert.equal(net.isRunning(), true);
  onChange({ matches: true });
  assert.equal(net.isRunning(), false);
  assert.equal(root.documentElement.classList.contains('js-motion'), false);
});

// ---- 見送っていた細部の改善(2026-11-21) ----
test('segmentHitsRect detects lines inside or crossing the copy box', () => {
  const { segmentHitsRect } = load().NexsistMotion;
  const r = { left: 100, top: 100, right: 200, bottom: 200 };
  assert.equal(segmentHitsRect({ x: 120, y: 120 }, { x: 150, y: 150 }, r), true);  // 中
  assert.equal(segmentHitsRect({ x: 50, y: 150 }, { x: 250, y: 150 }, r), true);   // 横切る(両端は外)
  assert.equal(segmentHitsRect({ x: 0, y: 0 }, { x: 90, y: 300 }, r), false);      // 外
  assert.equal(segmentHitsRect({ x: 0, y: 0 }, { x: 50, y: 50 }, null), false);
});

test('resizeNodes keeps the network when the count is unchanged', () => {
  const { resizeNodes } = load().NexsistMotion;
  const nodes = [{ x: 100, y: 50, vx: 0.1, vy: 0 }, { x: 300, y: 150, vx: 0, vy: 0.1 }];
  const same = resizeNodes(nodes, 400, 200, 400, 220, 2, seeded(1));
  assert.equal(same, nodes, 'same array (no jump)');
  assert.deepEqual([nodes[0].x, nodes[0].y], [100, 55]);
  const more = resizeNodes(nodes, 400, 200, 1200, 800, 40, seeded(1));
  assert.equal(more.length, 40);
});

test('without IntersectionObserver the net draws one still frame instead of looping forever', () => {
  const h = netHarness({ withIO: false });
  const net = h.M.startNet(h.canvas, { reduce: false });
  assert.equal(h.calls.raf, 0);
  assert.equal(net.isRunning(), false);
  assert.ok(h.calls.arc > 0);
});

test('scrolling clears the pointer so lines do not pull to a stale spot', () => {
  const h = netHarness();
  const net = h.M.startNet(h.canvas, { reduce: false });
  h.heroListeners.pointermove.fn({ clientX: 300, clientY: 300 });
  assert.equal(net.hasPointer(), true);
  assert.equal(h.winListeners.scroll.opts.passive, true);
  h.winListeners.scroll.fn();
  assert.equal(net.hasPointer(), false);
});

test('ResizeObserver is used and a paused net redraws on resize', () => {
  const h = netHarness({ withRO: true });
  const net = h.M.startNet(h.canvas, { reduce: false });
  assert.equal(h.ros.length, 1);
  assert.equal(h.winListeners.resize, undefined, 'no duplicate window resize listener');
  h.ios[0].cb([{ isIntersecting: false }]);
  assert.equal(net.isRunning(), false);
  const before = h.calls.arc;
  h.hero.clientHeight = 760; // 大きさはヒーローから取る
  h.ros[0].cb([]);
  assert.ok(h.calls.arc > before, 'redrew while paused');
  assert.equal(h.canvas.height, 1520);
});

test('a tab becoming visible does not start the net while the hero is off-screen', () => {
  const h = netHarness();
  const net = h.M.startNet(h.canvas, { reduce: false });
  h.ios[0].cb([{ isIntersecting: false }]);
  h.doc.visibilityState = 'hidden';
  h.docListeners.visibilitychange.forEach((f) => f());
  h.doc.visibilityState = 'visible';
  h.docListeners.visibilitychange.forEach((f) => f());
  assert.equal(net.isRunning(), false);
});

test('copy box is re-measured after the hero text finishes moving', () => {
  const h = netHarness();
  h.M.startNet(h.canvas, { reduce: false });
  assert.ok(h.heroListeners.animationend, 'listens for animationend');
  assert.equal(h.heroListeners.animationend.opts.passive, true);
});

// 本番で発生(2026-11-21): 古い styles.css がキャッシュされ .hero-net の指定が無いと、
// canvas 自身の表示サイズ→描画サイズ→表示サイズ…と際限なく大きくなった。サイズはヒーローから取る
test('canvas size comes from the hero, never from its own (unstyled) size', () => {
  const h = netHarness({ withRO: true });
  h.canvas.clientWidth = 26843546; // CSSが無いと描画サイズに引きずられて巨大になる
  h.canvas.clientHeight = 99999;
  h.M.startNet(h.canvas, { reduce: false });
  assert.equal(h.canvas.width, 2400);
  assert.equal(h.canvas.height, 1400);
  assert.equal(h.canvas.style.width, '1200px');
  assert.equal(h.canvas.style.height, '700px');
  assert.equal(h.canvas.style.position, 'absolute'); // CSSが無くてもレイアウトを押し下げない
  h.ros[0].cb([]);
  assert.equal(h.canvas.width, 2400, 'stable after a resize notification');
});

// ---- codex 10回目の指摘(2026-11-21) ----
test('without IntersectionObserver the orbs are paused too', () => {
  const h = netHarness({ withIO: false });
  h.M.startNet(h.canvas, { reduce: false });
  assert.equal(h.hero.classList.contains('is-paused'), true);
});

test('when canvas is unavailable the orbs are paused too', () => {
  const h = netHarness();
  h.canvas.getContext = () => null;
  h.M.startNet(h.canvas, { reduce: false });
  assert.equal(h.hero.classList.contains('is-paused'), true);
});

test('a stopped net still follows size changes (still frame stays correct)', () => {
  const h = netHarness({ withRO: true });
  const net = h.M.startNet(h.canvas, { reduce: false });
  net.stop();
  const before = h.calls.arc;
  h.hero.clientWidth = 400;
  h.ros[0].cb([]);
  assert.equal(h.canvas.width, 800);
  assert.ok(h.calls.arc > before, 'redrew');
});

test('stepNodes scales movement by elapsed time', () => {
  const { stepNodes } = load().NexsistMotion;
  const a = { x: 100, y: 100, vx: 0.2, vy: 0 };
  const b = { x: 100, y: 100, vx: 0.2, vy: 0 };
  stepNodes([a], 800, 600, null, 1);
  stepNodes([b], 800, 600, null, 2);
  assert.ok(Math.abs((b.x - 100) - 2 * (a.x - 100)) < 1e-9);
});

test('viewer can pause and resume the background', () => {
  const h = netHarness();
  const net = h.M.startNet(h.canvas, { reduce: false });
  assert.equal(net.canAnimate, true);
  net.setUserPaused(true);
  assert.equal(net.isRunning(), false);
  assert.equal(h.hero.classList.contains('is-paused'), true);
  h.ios[0].cb([{ isIntersecting: true }]); // 画面に入っても勝手に再開しない
  assert.equal(net.isRunning(), false);
  net.setUserPaused(false);
  assert.equal(net.isRunning(), true);
});

test('reduced motion and no-IO nets cannot animate (no toggle shown)', () => {
  assert.equal(netHarness().M.startNet(netHarness().canvas, { reduce: true }).canAnimate, false);
  const h = netHarness({ withIO: false });
  assert.equal(h.M.startNet(h.canvas, { reduce: false }).canAnimate, false);
});

function toggleHarness(saved = null) {
  const store = new Map(saved == null ? [] : [['nexsist-motion-paused', saved]]);
  const attrs = { 'aria-pressed': 'false' };
  let click = null;
  const button = {
    hidden: true, textContent: '背景の動きを止める',
    setAttribute: (k, v) => { attrs[k] = String(v); }, getAttribute: (k) => attrs[k],
    addEventListener: (type, fn) => { if (type === 'click') click = fn; },
  };
  const net = { paused: false, canAnimate: true, setUserPaused(v) { this.paused = v; } };
  const M = load({ localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) } }).NexsistMotion;
  return { M, button, net, attrs, store, click: () => click() };
}

test('motion toggle button pauses, resumes and remembers the choice', () => {
  const t = toggleHarness();
  t.M.setupMotionToggle(t.button, t.net);
  assert.equal(t.button.hidden, false);
  t.click();
  assert.equal(t.net.paused, true);
  assert.equal(t.attrs['aria-pressed'], 'true');
  assert.match(t.button.textContent, /再開/);
  assert.equal(t.store.get('nexsist-motion-paused'), '1');
  t.click();
  assert.equal(t.net.paused, false);
  assert.equal(t.attrs['aria-pressed'], 'false');
  assert.match(t.button.textContent, /止める/);
  const again = toggleHarness('1');
  again.M.setupMotionToggle(again.button, again.net);
  assert.equal(again.net.paused, true, 'restored');
});

test('motion toggle stays hidden when the net cannot animate', () => {
  const t = toggleHarness();
  t.net.canAnimate = false;
  t.M.setupMotionToggle(t.button, t.net);
  assert.equal(t.button.hidden, true);
});

// ---- codex 11回目(2026-11-22) ----
test('pointer pull also scales with elapsed time and never overshoots', () => {
  const { stepNodes } = load().NexsistMotion;
  const pointer = { x: 400, y: 300 };
  const a = { x: 300, y: 300, vx: 0, vy: 0 };
  const b = { x: 300, y: 300, vx: 0, vy: 0 };
  stepNodes([a], 800, 600, pointer, 1);
  stepNodes([b], 800, 600, pointer, 2);
  assert.ok(Math.abs((b.x - 300) - 2 * (a.x - 300)) < 1e-9, `k1 ${a.x - 300} k2 ${b.x - 300}`);
  const near = { x: 399.5, y: 300, vx: 0, vy: 0 };
  stepNodes([near], 800, 600, pointer, 3);
  assert.ok(near.x <= 400 + 1e-9, 'does not pass the pointer');
});

test('hero is marked live only while the net is running', () => {
  const h = netHarness();
  const net = h.M.startNet(h.canvas, { reduce: false });
  assert.equal(h.hero.classList.contains('is-live'), true);
  h.ios[0].cb([{ isIntersecting: false }]);
  assert.equal(h.hero.classList.contains('is-live'), false);
  h.ios[0].cb([{ isIntersecting: true }]);
  net.setUserPaused(true);
  assert.equal(h.hero.classList.contains('is-live'), false);
  const r = netHarness();
  r.M.startNet(r.canvas, { reduce: true });
  assert.equal(r.hero.classList.contains('is-live'), false);
});

// ---- ロゴの登場 (2026-12-22) ----
test('kick pushes nearby nodes outward, fades, and leaves far nodes alone', () => {
  const M = load().NexsistMotion;
  const near = { x: 150, y: 100, vx: 0, vy: 0 };
  const far = { x: 5000, y: 100, vx: 0, vy: 0 };
  M.kickNodes([near, far], 100, 100);
  assert.ok(near.kx > 0 && Math.abs(near.ky) < 1e-9);
  assert.equal(far.kx, undefined);
  for (let i = 0; i < 200; i++) M.stepNodes([near], 4000, 4000, null, 1);
  assert.equal(near.kx, 0);
  assert.ok(near.x > 150 && near.x < 400);
});

test('sparks land exactly on the logo outline, then disappear', () => {
  const M = load().NexsistMotion;
  const { gather } = M.createSparks([[45, 47], [152, 161]], () => 0.5);
  const at = M.gatherAt(gather[0], M.INTRO.gatherEnd);
  assert.ok(Math.hypot(at.x - 45, at.y - 47) < 0.01);
  assert.equal(M.gatherAt(gather[0], M.INTRO.end).alpha, 0);
});

function introHarness({ running = true, clock = { currentTime: 0 } } = {}) {
  const queue = [];
  const added = [];
  const bursts = [];
  const state = { running };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true; } });
  const sb = load({
    document: {
      addEventListener() {},
      getElementById: () => ({ getTotalLength: () => 100, getPointAtLength: (l) => ({ x: l, y: l }) }),
      createElement: () => { const c = { style: {}, removed: false, getContext: () => ctx, setAttribute() {}, remove() { c.removed = true; } }; return c; },
    },
    requestAnimationFrame: (f) => { queue.push(f); return queue.length; },
    cancelAnimationFrame: () => { queue.length = 0; },
  });
  const svg = { getAnimations: () => (clock ? [clock] : []) };
  const mark = { clientWidth: 300, querySelector: () => svg, appendChild: (c) => added.push(c) };
  const hero = { classList: classList(), querySelector: () => mark };
  const net = { isRunning: () => state.running, burst: (p) => bursts.push(p) };
  const intro = sb.NexsistMotion.playIntro(hero, net);
  return { intro, hero, added, bursts, queue, state, clock, tick: (t) => { clock.currentTime = t; queue.splice(0).forEach((f) => f()); }, INTRO: sb.NexsistMotion.INTRO };
}

test('intro bursts once and removes its canvas at the end', () => {
  const h = introHarness();
  assert.equal(h.added.length, 1);
  for (const t of [100, 800, 1200, 1600, 1720, 1900, 2300]) h.tick(t);
  assert.deepEqual(h.bursts, [true]);
  h.tick(h.INTRO.end + 1);
  assert.equal(h.added[0].removed, true);
  assert.equal(h.queue.length, 0);
  assert.deepEqual(h.bursts, [true]);
});

test('intro is skipped when motion is paused, and stops at once when asked', () => {
  const off = introHarness({ running: false });
  assert.equal(off.added.length, 0);
  assert.equal(off.hero.classList.contains('no-intro'), true);
  assert.deepEqual(off.bursts, [false]);
  const h = introHarness();
  h.tick(300);
  h.intro.stop();
  assert.equal(h.added[0].removed, true);
  assert.equal(h.hero.classList.contains('no-intro'), true);
  assert.equal(h.queue.length, 0);
  assert.equal(introHarness({ clock: null }).added.length, 0); // 古いCSSなど、時計が取れないとき
});
