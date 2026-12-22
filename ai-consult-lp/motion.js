// ヒーローの「つながる網」とスクロール出現。
// 計算部分(nodeCount/createNodes/stepNodes/linksFor)は画面に依存しないので、テストから直接呼べる。
(function () {
  "use strict";

  const MIN_NODES = 14;
  const MAX_NODES = 44;
  const MAX_SPEED = 0.25; // 1フレームあたりの最大の速さ(px)
  const PULL_RADIUS = 140; // 指・マウスがこの距離以内なら点を引き寄せる
  const PULL_MAX = 0.6; // 1フレームで引き寄せる最大量(px)

  // 画面の広さに応じた点の数(面積の平方根に比例させ、スマホ約20・PC約40)
  function nodeCount(width, height) {
    const n = Math.round(0.04 * Math.sqrt(Math.max(0, width * height)));
    return Math.min(MAX_NODES, Math.max(MIN_NODES, n));
  }

  function createNodes(count, width, height, rand) {
    const nodes = [];
    for (let i = 0; i < count; i++) {
      nodes.push({
        x: rand() * width,
        y: rand() * height,
        vx: (rand() * 2 - 1) * MAX_SPEED,
        vy: (rand() * 2 - 1) * MAX_SPEED,
      });
    }
    return nodes;
  }

  // k = 経過時間 ÷ 60Hzの1フレーム。画面の更新頻度が違っても同じ速さで動く
  function stepNodes(nodes, width, height, pointer, k = 1) {
    for (const n of nodes) {
      if (pointer) {
        const dx = pointer.x - n.x;
        const dy = pointer.y - n.y;
        const d = Math.hypot(dx, dy);
        if (d > 0 && d < PULL_RADIUS) {
          // 引き寄せも経過時間に合わせる。指先を通り越さないよう距離までで止める
          const pull = Math.min(d, Math.min(PULL_MAX, d * 0.01) * k);
          n.x += (dx / d) * pull;
          n.y += (dy / d) * pull;
        }
      }
      n.x += n.vx * k;
      n.y += n.vy * k;
      // ロゴの波紋で押された分。少しずつ弱まり、元の速さに戻る
      if (n.kx || n.ky) {
        n.x += n.kx * k;
        n.y += n.ky * k;
        const damp = Math.pow(0.93, k);
        n.kx = Math.abs(n.kx) < 0.02 ? 0 : n.kx * damp;
        n.ky = Math.abs(n.ky) < 0.02 ? 0 : n.ky * damp;
      }
      if (n.x < 0 || n.x > width) {
        n.vx = -n.vx;
        n.x = Math.min(width, Math.max(0, n.x));
      }
      if (n.y < 0 || n.y > height) {
        n.vy = -n.vy;
        n.y = Math.min(height, Math.max(0, n.y));
      }
    }
  }

  // (x, y) を中心に外へ押す。近い点ほど強い
  const KICK_RADIUS = 620;
  const KICK_MAX = 9;
  function kickNodes(nodes, x, y) {
    for (const n of nodes) {
      const dx = n.x - x;
      const dy = n.y - y;
      const d = Math.hypot(dx, dy) || 1;
      if (d >= KICK_RADIUS) continue;
      const power = KICK_MAX * (1 - d / KICK_RADIUS);
      n.kx = (dx / d) * power;
      n.ky = (dy / d) * power;
    }
  }

  function linksFor(nodes, maxDist) {
    const links = [];
    for (let a = 0; a < nodes.length; a++) {
      for (let b = a + 1; b < nodes.length; b++) {
        const d = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);
        if (d < maxDist) links.push({ a, b, alpha: 1 - d / maxDist });
      }
    }
    return links;
  }

  // 線分 p-q が四角形 r に入るか横切るか(見出し・本文の上の線を弱めるため)
  function segmentHitsRect(p, q, r) {
    if (!r) return false;
    const inside = (a) => a.x >= r.left && a.x <= r.right && a.y >= r.top && a.y <= r.bottom;
    if (inside(p) || inside(q)) return true;
    // 線分を四角形で切り取れるか(Liang–Barsky)
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    let t0 = 0;
    let t1 = 1;
    const edges = [[-dx, p.x - r.left], [dx, r.right - p.x], [-dy, p.y - r.top], [dy, r.bottom - p.y]];
    for (const [pe, qe] of edges) {
      if (pe === 0) {
        if (qe < 0) return false;
      } else {
        const t = qe / pe;
        if (pe < 0) t0 = Math.max(t0, t);
        else t1 = Math.min(t1, t);
        if (t0 > t1) return false;
      }
    }
    return true;
  }

  // 画面サイズが変わったとき、点の数が同じなら位置を拡大縮小して網を保つ(フォント読込などで飛ばない)
  function resizeNodes(nodes, oldW, oldH, newW, newH, count, rand) {
    if (nodes.length !== count || !oldW || !oldH) return createNodes(count, newW, newH, rand);
    for (const n of nodes) {
      n.x = (n.x * newW) / oldW;
      n.y = (n.y * newH) / oldH;
    }
    return nodes;
  }

  // ---- ヒーローの網を描く ----
  const LINK_DIST = 170;
  const VIOLET = [123, 92, 255];
  const CYAN = [34, 211, 238];
  function mix(t) {
    const k = Math.min(1, Math.max(0, t));
    return VIOLET.map((v, i) => Math.round(v + (CYAN[i] - v) * k)).join(",");
  }

  // canvas に網を描き、画面外・タブが裏のときは止める。reduce なら止まった1枚だけ描く
  function startNet(canvas, opts) {
    const reduce = !!(opts && opts.reduce);
    const hero = canvas.parentElement;
    const ctx = canvas.getContext && canvas.getContext("2d");
    const idle = { stop() {}, isRunning: () => false, hasPointer: () => false, setUserPaused() {}, burst() {}, canAnimate: false };
    if (!hero) return idle;
    // 網を動かさないときは、背景の光(orb)も止める
    const pauseOrbs = () => { if (hero.classList) hero.classList.add("is-paused"); };
    if (!ctx) {
      pauseOrbs();
      return idle;
    }

    let w = 0;
    let h = 0;
    let nodes = [];
    let hub = null; // ロゴの中心と半径。登場が終わると、近くの点がロゴにつながる
    let hubAlpha = 0;
    let copy = null; // 見出し・本文の範囲(この下の線は弱める)
    let pointer = null;
    let running = false;
    let stopped = false;
    let onScreen = true;
    let rafId = 0;

    function measureCopy() {
      const box = canvas.getBoundingClientRect();
      const el = hero.querySelector(".hero-copy");
      const r = el && el.getBoundingClientRect();
      copy = r ? { left: r.left - box.left, top: r.top - box.top, right: r.right - box.left, bottom: r.bottom - box.top } : null;
      const m = hero.querySelector(".mark");
      const b = m && m.getBoundingClientRect();
      hub = b && b.width ? { x: b.left - box.left + b.width / 2, y: b.top - box.top + b.height / 2, r: b.width / 2 } : null;
    }

    function resize() {
      const oldW = w;
      const oldH = h;
      // 大きさはヒーローから取り、canvas の位置と大きさもここで決める。
      // canvas 自身の表示サイズを使うと、CSSが古い・読めないときに描画サイズとの間で際限なく大きくなる
      w = hero.clientWidth;
      h = hero.clientHeight;
      const st = canvas.style;
      st.position = "absolute";
      st.left = "0";
      st.top = "0";
      st.width = w + "px";
      st.height = h + "px";
      st.pointerEvents = "none";
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      if (ctx.setTransform) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      nodes = resizeNodes(nodes, oldW, oldH, w, h, nodeCount(w, h), Math.random);
      measureCopy();
    }

    // 見出し・本文にかかる線・点は半分以下の濃さにする
    const DIM = 0.45;
    function draw() {
      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = 1;
      for (const l of linksFor(nodes, LINK_DIST)) {
        const p = nodes[l.a];
        const q = nodes[l.b];
        const alpha = l.alpha * 0.45 * (segmentHitsRect(p, q, copy) ? DIM : 1);
        ctx.strokeStyle = "rgba(" + mix((p.x + q.x) / 2 / w) + "," + alpha.toFixed(3) + ")";
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
      }
      if (hub && hubAlpha > 0) {
        for (const n of nodes) {
          const d = Math.hypot(n.x - hub.x, n.y - hub.y) - hub.r;
          if (d <= 0 || d >= LINK_DIST) continue;
          const alpha = (1 - d / LINK_DIST) * 0.55 * hubAlpha * (segmentHitsRect(n, hub, copy) ? DIM : 1);
          ctx.strokeStyle = "rgba(" + mix(n.x / w) + "," + alpha.toFixed(3) + ")";
          ctx.beginPath();
          ctx.moveTo(n.x, n.y);
          ctx.lineTo(hub.x, hub.y);
          ctx.stroke();
        }
      }
      if (pointer) {
        for (const n of nodes) {
          const d = Math.hypot(n.x - pointer.x, n.y - pointer.y);
          if (d >= PULL_RADIUS) continue;
          const alpha = (1 - d / PULL_RADIUS) * 0.5 * (segmentHitsRect(n, pointer, copy) ? DIM : 1);
          ctx.strokeStyle = "rgba(" + mix(n.x / w) + "," + alpha.toFixed(3) + ")";
          ctx.beginPath();
          ctx.moveTo(n.x, n.y);
          ctx.lineTo(pointer.x, pointer.y);
          ctx.stroke();
        }
      }
      for (const n of nodes) {
        const a = segmentHitsRect(n, n, copy) ? 0.8 * DIM : 0.8;
        ctx.fillStyle = "rgba(" + mix(n.x / w) + "," + a + ")";
        ctx.beginPath();
        ctx.arc(n.x, n.y, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 120Hzなどの画面でも約60回/秒に抑える。動く量は経過時間で決め、速さを画面の更新頻度によらずそろえる
    const MIN_FRAME_MS = 15;
    const BASE_FRAME_MS = 1000 / 60;
    let last = -Infinity;
    function tick(t) {
      if (!running) return;
      rafId = window.requestAnimationFrame(tick);
      if (t - last < MIN_FRAME_MS) return;
      // 再開直後など間が空いたときに一気に飛ばないよう、最大3フレーム分まで
      const k = last === -Infinity ? 1 : Math.min(3, (t - last) / BASE_FRAME_MS);
      last = t;
      stepNodes(nodes, w, h, pointer, k);
      if (linked && hubAlpha < 1) hubAlpha = Math.min(1, hubAlpha + 0.02 * k);
      draw();
    }

    // 止まっている間は .hero に is-paused を付け、CSSの光(orb)も止める
    function setPaused(on) {
      if (!hero.classList) return;
      hero.classList[on ? "add" : "remove"]("is-paused");
      // 背景の光は標準で止めておき、網が動いている間だけ is-live で動かす(JSが動かなければ止まったまま)
      hero.classList[on ? "remove" : "add"]("is-live");
    }

    let linked = false;
    let userPaused = false; // 見ている人が「背景の動きを止める」を押した
    function start() {
      if (running || stopped || userPaused || reduce || !onScreen || document.visibilityState === "hidden") return;
      running = true;
      setPaused(false);
      last = -Infinity;
      rafId = window.requestAnimationFrame(tick);
    }

    function pause() {
      running = false;
      setPaused(true);
      window.cancelAnimationFrame(rafId);
    }

    resize();
    draw();

    // 画面サイズが変わったら点を作り直す(スマホの回転など)
    const onResize = () => {
      resize();
      if (!running) draw();
    };
    let ro = null;
    if (typeof window.ResizeObserver === "function") {
      ro = new window.ResizeObserver(onResize);
      ro.observe(hero);
    } else {
      window.addEventListener("resize", onResize);
    }

    // 見出しの登場(位置の移動)が終わったら、文字の範囲を測り直す
    hero.addEventListener("animationend", measureCopy, { passive: true });

    // 画面外で止める手段がない古いブラウザでは、動かし続けずに止まった1枚にする(光も止める)
    if (reduce || typeof window.IntersectionObserver !== "function") {
      pauseOrbs();
      return idle;
    }

    hero.addEventListener("pointermove", (e) => {
      const box = canvas.getBoundingClientRect();
      pointer = { x: e.clientX - box.left, y: e.clientY - box.top };
    }, { passive: true });
    hero.addEventListener("pointerleave", () => { pointer = null; }, { passive: true });
    // マウスを動かさずにスクロールしたときは、古い位置へ引き寄せない
    window.addEventListener("scroll", () => { pointer = null; }, { passive: true });

    const io = new window.IntersectionObserver((entries) => {
      onScreen = entries[entries.length - 1].isIntersecting;
      if (onScreen) start();
      else pause();
    });
    io.observe(hero);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") pause();
      else start();
    });

    start();
    return {
      // 動きを止める。大きさの変化には引き続き追従し、止まった絵を描き直す(スマホの回転など)
      stop() {
        stopped = true;
        pause();
        io.disconnect();
      },
      setUserPaused(on) {
        userPaused = !!on;
        if (userPaused) pause();
        else start();
      },
      // ロゴが完成した合図。push なら波紋で点を押し広げ、以後は近くの点をロゴにつなぐ
      burst(push) {
        measureCopy(); // 最初の画面から定位置へ動いたあとなので、測り直す
        linked = true;
        if (push && hub) kickNodes(nodes, hub.x, hub.y);
      },
      isRunning: () => running,
      hasPointer: () => pointer !== null,
      canAnimate: true,
    };
  }

  // ---- ロゴの登場 ----
  // ロゴ自体の動きはCSS。ここでは、CSSの時計に合わせて光の粒・火花・波紋を上に重ねる。
  // 位置はすべて時刻から計算するので、コマ落ちしてもロゴとずれない
  const INTRO = { gatherEnd: 950, swooshStart: 980, swooshEnd: 1480, burst: 1700, end: 2600 };
  const SWOOSH = [[38, 152], [54, 127], [86, 101], [130, 80]];
  const DOT3 = [162.8, 52.4];
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);

  function bezier(p, t) {
    const u = 1 - t;
    return [0, 1].map((i) => u * u * u * p[0][i] + 3 * u * u * t * p[1][i] + 3 * u * t * t * p[2][i] + t * t * t * p[3][i]);
  }

  // 粒の一覧。targets はロゴの輪郭上の点(200四方の座標)
  function createSparks(targets, rand) {
    const gather = targets.map(([x, y]) => {
      const a = rand() * Math.PI * 2;
      const r = 120 + rand() * 75;
      const delay = rand() * 260;
      return { x, y, a, r, turn: 0.9 + rand() * 0.9, delay, dur: INTRO.gatherEnd - 150 - delay, size: 0.6 + rand() * 0.9 };
    });
    const burst = [];
    for (let i = 0; i < 46; i++) {
      burst.push({ a: rand() * Math.PI * 2, r: 30 + rand() * 105, size: 0.6 + rand() * 1.3, life: 420 + rand() * 480 });
    }
    return { gather, burst };
  }

  // 集まる粒の時刻 t での位置と濃さ(渦を巻いて輪郭に収まる)
  function gatherAt(s, t) {
    const p = clamp01((t - s.delay) / s.dur);
    const e = p * p * (3 - 2 * p);
    const left = 1 - e;
    const a = s.a + s.turn * e;
    const sx = 100 + Math.cos(a) * s.r;
    const sy = 100 + Math.sin(a) * s.r;
    const fade = 1 - clamp01((t - INTRO.gatherEnd) / 260);
    return { x: s.x + (sx - s.x) * left, y: s.y + (sy - s.y) * left, alpha: clamp01(p * 4) * fade };
  }

  function drawIntro(ctx, sparks, t) {
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    if (t < INTRO.gatherEnd + 260) {
      for (const s of sparks.gather) {
        const now = gatherAt(s, t);
        if (now.alpha <= 0) continue;
        const was = gatherAt(s, t - 55); // 尾を引かせる
        ctx.strokeStyle = "rgba(" + mix(s.x / 200) + "," + (now.alpha * 0.85).toFixed(3) + ")";
        ctx.lineWidth = s.size * 1.5;
        ctx.beginPath();
        ctx.moveTo(was.x, was.y);
        ctx.lineTo(now.x + 0.01, now.y);
        ctx.stroke();
      }
    }
    // 線の先頭の光: 線を駆け上がり、そのまま3つめの点まで飛ぶ
    if (t > INTRO.swooshStart + 120 && t < INTRO.burst + 60) {
      const p = clamp01((t - INTRO.swooshStart - 120) / (INTRO.swooshEnd - INTRO.swooshStart - 120));
      const q = clamp01((t - INTRO.swooshEnd) / (INTRO.burst - INTRO.swooshEnd));
      const b = bezier(SWOOSH, p);
      const x = b[0] + (DOT3[0] - b[0]) * q;
      const y = b[1] + (DOT3[1] - b[1]) * q;
      const g = ctx.createRadialGradient(x, y, 0, x, y, 24);
      g.addColorStop(0, "rgba(255,255,255,0.95)");
      g.addColorStop(0.25, "rgba(126,231,255,0.6)");
      g.addColorStop(1, "rgba(34,211,238,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, 24, 0, Math.PI * 2);
      ctx.fill();
    }
    if (t >= INTRO.burst) {
      const since = t - INTRO.burst;
      for (const s of sparks.burst) {
        const p = since / s.life;
        if (p >= 1) continue;
        const r = s.r * easeOut(p);
        const tail = s.r * easeOut(Math.max(0, p - 0.12));
        ctx.strokeStyle = "rgba(126,240,255," + ((1 - p) * 0.9).toFixed(3) + ")";
        ctx.lineWidth = s.size * (1 - p * 0.6);
        ctx.beginPath();
        ctx.moveTo(DOT3[0] + Math.cos(s.a) * tail, DOT3[1] + Math.sin(s.a) * tail);
        ctx.lineTo(DOT3[0] + Math.cos(s.a) * r, DOT3[1] + Math.sin(s.a) * r);
        ctx.stroke();
      }
      for (const [late, width] of [[0, 2.4], [130, 1.1]]) {
        const p = clamp01((since - late) / 760);
        if (p <= 0 || p >= 1) continue;
        ctx.strokeStyle = "rgba(" + mix(p) + "," + (0.75 * (1 - p)).toFixed(3) + ")";
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.arc(100, 100, 98 + 96 * easeOut(p), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = "source-over";
  }

  // 輪郭の上に等間隔の点を取る
  function outlinePoints(path, count) {
    if (!path || typeof path.getTotalLength !== "function") return [];
    const len = path.getTotalLength();
    const pts = [];
    for (let i = 0; i < count; i++) {
      const p = path.getPointAtLength((len * i) / count);
      pts.push([p.x, p.y]);
    }
    return pts;
  }

  function playIntro(hero, net, zoom) {
    const none = { stop() {} };
    const mark = hero && hero.querySelector(".mark");
    if (!mark || !net) return none;
    // 動きを止めている人・裏で開いたタブには、完成形をそのまま見せる
    if (!net.isRunning()) {
      hero.classList.add("no-intro");
      net.burst(false);
      return none;
    }
    const svg = mark.querySelector(".mark-svg");
    // CSSが古い・時計が取れないときは粒を重ねない(ロゴだけで成り立つ)
    const clock = svg && typeof svg.getAnimations === "function" ? svg.getAnimations()[0] : null;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext && canvas.getContext("2d");
    if (!clock || !ctx) {
      net.burst(false);
      return none;
    }
    // ロゴの2倍の広さ。大きさはロゴから取り、ここで直接決める
    const size = mark.clientWidth * 2;
    const dpr = Math.min((window.devicePixelRatio || 1) * (zoom || 1), 2.5);
    canvas.width = canvas.height = Math.round(size * dpr);
    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, { position: "absolute", left: "-50%", top: "-50%", width: size + "px", height: size + "px", maxWidth: "none", pointerEvents: "none" });
    mark.appendChild(canvas);
    const unit = (size * dpr) / 400;
    const sparks = createSparks(outlinePoints(document.getElementById("nx-n"), 130), Math.random);
    let burst = false;
    let raf = 0;
    const finish = () => {
      window.cancelAnimationFrame(raf);
      canvas.remove();
      if (!burst) net.burst(false);
      burst = true;
    };
    const frame = () => {
      const t = Number(clock.currentTime);
      if (!(t < INTRO.end) || !net.isRunning()) return finish();
      raf = window.requestAnimationFrame(frame);
      if (!burst && t >= INTRO.burst) {
        burst = true;
        net.burst(true);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(unit, 0, 0, unit, 100 * unit, 100 * unit);
      drawIntro(ctx, sparks, t);
    };
    raf = window.requestAnimationFrame(frame);
    return {
      stop() {
        hero.classList.add("no-intro");
        finish();
      },
    };
  }

  // ---- 最初の画面(オープニング) ----
  // 出すかどうかは opening.js が決める。ここではロゴを画面の中央に置いて登場を見せ、終わったら定位置へ飛ばす
  const OPENING_MS = 2250; // ロゴの完成(1.7秒)と火花を見せてから開く
  const LANDING_MS = 800; // 飛び始めから着地まで(styles.css の .85s にほぼ合わせる)

  // 中央に置くための移動量と倍率。box は定位置のロゴ、vw/vh は画面の大きさ
  function openingPlacement(box, vw, vh) {
    const size = Math.min(vw * 0.62, vh * 0.46, 460);
    const cy = vh * 0.42;
    return {
      x: vw / 2 - (box.left + box.width / 2),
      y: cy - (box.top + box.height / 2),
      scale: size / box.width,
      wordTop: cy + size / 2 + Math.min(44, vh * 0.05),
    };
  }

  function playOpening(hero, net, opening) {
    const root = document.documentElement;
    const mark = hero.querySelector(".mark");
    const box = mark && mark.getBoundingClientRect();
    if (!box || !box.width || !net.isRunning() || opening.isLate()) {
      opening.finish(true);
      return playIntro(hero, net);
    }
    const at = openingPlacement(box, root.clientWidth, window.innerHeight);
    mark.style.setProperty("--open-x", at.x.toFixed(1) + "px");
    mark.style.setProperty("--open-y", at.y.toFixed(1) + "px");
    mark.style.setProperty("--open-s", at.scale.toFixed(4));
    const panel = document.querySelector(".opening");
    if (panel) panel.style.setProperty("--open-word", at.wordTop.toFixed(1) + "px");
    root.classList.add("opening-ready");
    const clock = mark.querySelector(".mark-svg").getAnimations()[0];
    const now = () => (clock ? Number(clock.currentTime) || 0 : 0);
    // 波紋は、ロゴが定位置に着いてから網へ伝える
    const intro = playIntro(hero, { isRunning: net.isRunning, burst() {} }, at.scale);
    opening.onFinish((skipped) => {
      hero.style.setProperty("--opened-at", Math.round(now()) + "ms");
      if (skipped) intro.stop();
      window.setTimeout(() => net.burst(true), LANDING_MS);
    });
    // 読み込みが重くてもロゴの途中で開かないよう、時計はCSSの再生時刻を使う
    const watch = () => {
      if (!opening.isActive()) return;
      if (now() >= OPENING_MS) opening.finish(false);
      else window.requestAnimationFrame(watch);
    };
    window.requestAnimationFrame(watch);
    return intro;
  }

  // マウスの位置に合わせてロゴをわずかに傾ける(マウスのある環境だけ)
  const TILT_MAX = 9;
  function setupTilt(hero, net) {
    const mark = hero && hero.querySelector(".mark");
    if (!mark || !window.matchMedia || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const set = (x, y) => {
      mark.style.setProperty("--tilt-x", x.toFixed(2) + "deg");
      mark.style.setProperty("--tilt-y", y.toFixed(2) + "deg");
    };
    hero.addEventListener("pointermove", (e) => {
      if (!net.isRunning()) return set(0, 0);
      const b = hero.getBoundingClientRect();
      set((0.5 - (e.clientY - b.top) / b.height) * 2 * TILT_MAX, ((e.clientX - b.left) / b.width - 0.5) * 2 * TILT_MAX);
    }, { passive: true });
    hero.addEventListener("pointerleave", () => set(0, 0), { passive: true });
  }

  // ---- スクロール出現 ----
  const REVEAL_TARGETS = ".section-head, .pain-item, .service-card, .combo-item, .case-feature, .case, .price-card, .scope, .about-body, .flow-step, .faq-item";
  const STAGGER_MS = 70;
  const STAGGER_MAX_MS = 280;

  // 画面に入った要素に is-in を付ける。使えない環境・動きを減らす設定では何もしない(最初から全部見える)
  function setupReveal(root, opts) {
    if ((opts && opts.reduce) || typeof window.IntersectionObserver !== "function") return false;
    const els = Array.prototype.slice.call(root.querySelectorAll(REVEAL_TARGETS));
    const seen = new Map(); // 親ごとの何番目か
    for (const el of els) {
      const i = seen.get(el.parentElement) || 0;
      seen.set(el.parentElement, i + 1);
      if (i > 0) el.style.animationDelay = Math.min(i * STAGGER_MS, STAGGER_MAX_MS) + "ms";
    }
    const io = new window.IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("is-in");
        io.unobserve(e.target);
      }
    }, { rootMargin: "0px 0px -8% 0px" });
    root.documentElement.classList.add("js-motion");
    els.forEach((el) => io.observe(el));
    return true;
  }

  // 閲覧中に「動きを減らす」がオンになったら、網を止めて出現待ちの要素も全部見せる
  function watchReduce(mq, net, root) {
    if (!mq || typeof mq.addEventListener !== "function") return;
    mq.addEventListener("change", (e) => {
      if (!e.matches) return;
      if (net) net.stop();
      root.documentElement.classList.remove("js-motion");
      // 止めた後は「背景の動きを止める」ボタンも不要
      const toggle = root.querySelector && root.querySelector(".motion-toggle");
      if (toggle) toggle.hidden = true;
    });
  }

  // 「背景の動きを止める／再開する」ボタン。選んだ状態はこの端末に覚えておく(保存できなくても動く)
  const MOTION_KEY = "nexsist-motion-paused";
  function setupMotionToggle(button, net) {
    if (!button || !net || !net.canAnimate) return;
    const render = (paused) => {
      button.setAttribute("aria-pressed", paused ? "true" : "false");
      button.textContent = paused ? "背景の動きを再開する" : "背景の動きを止める";
    };
    let paused = false;
    try {
      paused = window.localStorage.getItem(MOTION_KEY) === "1";
    } catch (e) {
      paused = false;
    }
    if (paused) net.setUserPaused(true);
    render(paused);
    button.hidden = false;
    button.addEventListener("click", () => {
      paused = !paused;
      net.setUserPaused(paused);
      render(paused);
      try {
        if (paused) window.localStorage.setItem(MOTION_KEY, "1");
        else window.localStorage.removeItem(MOTION_KEY);
      } catch (e) {
        /* 保存できない環境では、このページを開いている間だけ有効 */
      }
    });
  }

  window.NexsistMotion = { nodeCount, createNodes, stepNodes, kickNodes, createSparks, gatherAt, playIntro, playOpening, openingPlacement, OPENING_MS, INTRO, linksFor, segmentHitsRect, resizeNodes, startNet, setupReveal, watchReduce, setupMotionToggle };

  document.addEventListener("DOMContentLoaded", () => {
    const mq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const reduce = !!(mq && mq.matches);
    const canvas = document.querySelector(".hero-net");
    const net = canvas ? startNet(canvas, { reduce }) : null;
    setupReveal(document, { reduce });
    const toggle = document.querySelector(".motion-toggle");
    setupMotionToggle(toggle, net);
    if (net && net.canAnimate) {
      const hero = canvas.parentElement;
      const opening = window.NexsistOpening;
      const intro = opening && opening.isActive() ? playOpening(hero, net, opening) : playIntro(hero, net);
      setupTilt(hero, net);
      // 登場の途中で「止める」を押したら、すぐ完成形にする
      if (toggle) toggle.addEventListener("click", () => intro.stop(), { once: true });
    } else if (window.NexsistOpening) {
      window.NexsistOpening.finish(true); // 動かせない環境では待たせない
    }
    if (!reduce) watchReduce(mq, net, document);
  });
})();
