/* 最初の画面(オープニング)を出すかどうかを、ページが描かれる前に決める。
   中央でロゴが組み上がる動きそのものは motion.js の playIntro、見た目は styles.css。
   ここが動かない・途中で失敗したときは、ふつうにページが見える */
(() => {
  "use strict";
  const SEEN_KEY = "nexsist-opening-seen"; // 同じタブでは最初の1回だけ
  const PAUSED_KEY = "nexsist-motion-paused"; // 「背景の動きを止める」を選んだ人には出さない
  const FAILSAFE_MS = 5000; // 何かが読み込めなくても、必ずこの時間で開く
  const LATE_MS = 2500; // 用意にこれ以上かかったら、もう待たせず本編を見せる
  const LEAVE_MS = 1000;
  const root = document.documentElement;

  function wanted() {
    if (document.visibilityState === "hidden") return false;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
    if (!(window.CSS && CSS.supports && CSS.supports("translate", "1px"))) return false;
    try {
      if (window.localStorage.getItem(PAUSED_KEY) === "1") return false;
      if (/[?&]opening=1(&|$)/.test(window.location.search)) return true; // 確認用
      if (window.location.hash) return false; // 途中の見出しへ直接来た人は待たせない
      if (window.sessionStorage.getItem(SEEN_KEY)) return false;
      window.sessionStorage.setItem(SEEN_KEY, "1");
      return true;
    } catch (e) {
      return false; // 覚えておけない環境で毎回出すより、出さない
    }
  }
  if (!wanted()) return;

  let done = false;
  const startedAt = Date.now();
  const listeners = [];
  const skip = () => finish(true);
  const onHide = () => { if (document.visibilityState === "hidden") finish(true); };
  const skipEvents = ["click", "keydown", "wheel", "touchmove"];

  function finish(skipped) {
    if (done) return;
    done = true;
    skipEvents.forEach((type) => window.removeEventListener(type, skip));
    document.removeEventListener("visibilitychange", onHide);
    listeners.forEach((fn) => fn(!!skipped)); // クラスを外す前に知らせる
    root.classList.remove("is-opening");
    root.classList.add("is-opened");
    window.setTimeout(() => {
      const el = document.querySelector(".opening");
      if (el) el.remove();
    }, LEAVE_MS);
  }

  root.classList.add("is-opening");
  skipEvents.forEach((type) => window.addEventListener(type, skip, { passive: true }));
  document.addEventListener("visibilitychange", onHide);
  window.setTimeout(() => finish(true), FAILSAFE_MS);
  window.NexsistOpening = {
    isActive: () => !done,
    isLate: () => Date.now() - startedAt > LATE_MS,
    finish,
    onFinish: (fn) => { listeners.push(fn); },
  };
})();
