// GASウェブアプリのデプロイ後、発行されたURLに差し替える（手順は gas/contact-form.gs 冒頭）
const GAS_ENDPOINT = "https://script.google.com/macros/s/AKfycbzcjBaZo5FLa2SxVHC9H3OexsY4wlLmicdN5pjzpSYjt4bjJiS1OQLcLhp8hDBk01YIew/exec";
const SEND_TIMEOUT_MS = 20000;
const LINE_HINT = "お急ぎの場合はLINE公式アカウントからもご連絡いただけます。";

// 受け口の返事(または通信の失敗)を、画面に出す文言と「入力を消すか」に変える。
// 受付できた(ok:true)と確認できた時だけ成功扱いにし、それ以外は入力を残す。
function describeResult(result) {
  if (result && result.type === "response" && result.httpOk === false) {
    return { ok: false, clear: false, text: "受付の完了を確認できませんでした（サーバーのエラー）。重複を避けるため、LINEから「フォームを送った」とお知らせください。" };
  }
  if (result && result.type === "response" && result.body && result.body.ok === true) {
    return { ok: true, clear: true, text: "ご相談を受け付けました。2営業日以内に、ご入力のメールアドレスへご返信します。" };
  }
  if (result && result.type === "response" && result.body) {
    switch (result.body.error) {
      case "bad_email":
        return { ok: false, clear: false, field: "email", text: "メールアドレスの形式をご確認ください。入力内容はそのまま残しています。" };
      case "missing_field": {
        const field = result.body.field === "message" ? "message" : "name";
        return { ok: false, clear: false, field, text: field === "message" ? "相談内容を入力してください。" : "お名前を入力してください。" };
      }
      case "too_long":
        return { ok: false, clear: false, field: ["name", "email", "message"].includes(result.body.field) ? result.body.field : undefined, text: "入力が長すぎるため受け付けられませんでした。入力内容はそのまま残しているので、短くして再度お送りください。" };
      case "storage_unavailable":
        return { ok: false, clear: false, text: "いま受付の状況を確認できません。入力内容は残しています。すでに送信を試された場合は、重複を避けるためLINEからお知らせください。" };
      case "busy":
        return { ok: false, clear: false, text: "ただいま送信が集中しています。少し時間をおいて再度お送りいただくか、LINEからご連絡ください。" };
      default:
        return { ok: false, clear: false, text: "送信内容を受け付けられませんでした。お手数ですが、LINEからご連絡ください。" };
    }
  }
  if (result && result.type === "timeout") {
    return { ok: false, clear: false, text: "送信に時間がかかり、受付を確認できませんでした。受け付けられている可能性もあります。もう一度「送信する」を押すと、同じ送信として照合するので重複しにくくなっています。心配な場合はLINEからお知らせください。" };
  }
  if (result && result.type === "unreadable") {
    return { ok: false, clear: false, text: "受付の完了を確認できませんでした。重複を避けるため、LINEから「フォームを送った」とお知らせください。" };
  }
  return { ok: false, clear: false, text: "通信が途切れ、受付を確認できませんでした。受け付けられている可能性もあります。入力内容は残しているので、接続を確かめてもう一度「送信する」を押してください（同じ送信として照合するので、重複しにくくなっています）。心配な場合はLINEからお知らせください。" };
}

// 同じ内容かどうかの照合用に、入力の指紋(短い数値)を作る。入力そのものはブラウザに残さない
function fingerprint(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return String(4294967296 * (2097151 & h2) + (h1 >>> 0));
}

// 送信ごとの受付ID。受け口は同じIDの再送を1件として扱う
function newRequestId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
  return "r" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
}

// 受付を確認できなかった送信のIDを、ページを開き直しても同じ内容なら使えるように一時保存する
const PENDING_KEY = "nexsist-form-pending";
function loadPending() {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(PENDING_KEY) || "null");
    if (!v || typeof v.key !== "string" || typeof v.id !== "string") return null;
    // 旧版は入力そのもの(JSON配列の文字列)を保存していた。受付IDは保ったまま指紋に置き換え、平文を残さない
    if (v.key.charAt(0) === "[") {
      const migrated = { key: fingerprint(v.key), id: v.id };
      savePending(migrated); // 書けなければ保存ごと消える。受付IDはこのページ内(メモリ)で使い続ける
      return migrated;
    }
    return v;
  } catch (e) {
    return null;
  }
}
function savePending(v) {
  try {
    if (v) window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(v));
    else window.sessionStorage.removeItem(PENDING_KEY);
    return true;
  } catch (e) {
    /* 保存できない環境では、このページを開いている間だけIDを使い回す。書けないときは古い保存も消しておく */
    try {
      window.sessionStorage.removeItem(PENDING_KEY);
    } catch (e2) {
      /* 消せないときは何もしない */
    }
    return false;
  }
}

window.NexsistForm = { describeResult };

// キーボードや読み上げの位置を移動先へ移す。フォーカスできない要素は一時的に可能にする
function focusSection(target) {
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
}

document.addEventListener("DOMContentLoaded", () => {
  // ページ内リンクのスムーススクロール
  document.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.addEventListener("click", (event) => {
      const hash = link.getAttribute("href");
      let target = null;
      try {
        target = hash.length > 1 ? document.querySelector(hash) : null;
      } catch (e) {
        target = null;
      }
      if (!target) return;
      // 新しいタブで開く操作などは、ブラウザに任せる
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      // 「動きを減らす」設定の人には、なめらかなスクロールをせずに一瞬で移動する
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
      // URLにも移動先を残す(戻るボタン・リンクの共有で同じ場所に戻れる)
      if (window.location.hash !== hash) window.history.pushState(null, "", hash);
      focusSection(target);
    });
  });

  // 戻る・進むでページ内を移動したときも、フォーカスを移動先に合わせる(スクロールはブラウザに任せる)
  window.addEventListener("popstate", () => {
    let target = null;
    try {
      target = window.location.hash.length > 1 ? document.querySelector(window.location.hash) : document.getElementById("main");
    } catch (e) {
      target = null;
    }
    if (target) focusSection(target);
  });

  // 問い合わせフォーム送信
  const form = document.getElementById("contact-form");
  const status = document.getElementById("form-status");
  if (!form) return;
  const button = form.querySelector('button[type="submit"]');
  // HTMLでは送信ボタンを無効にしておき、この処理の準備ができてから押せるようにする
  // (JavaScriptが動かないときに、入力内容がURLに付いて送られるのを防ぐ)
  button.disabled = false;
  // 受付を確認できなかった送信の内容とID。同じ内容の再送には同じIDを使う
  let pending = loadPending();
  const fields = ["name", "email", "message"].map((k) => form.elements[k]).filter(Boolean);
  // 送信中は入力欄を書き換えられないようにする(送った内容と画面の内容を食い違わせない)
  const lockFields = (on) => fields.forEach((el) => { el.readOnly = on; });

  const show = (message, state) => {
    status.textContent = message;
    status.dataset.state = state;
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return; // 連打による二重送信を防ぐ

    if (GAS_ENDPOINT.includes("REPLACE_WITH")) {
      show("現在フォームは準備中です。お手数ですがLINEからご連絡ください。", "error");
      return;
    }

    const formData = new FormData(form);
    const payload = {
      name: formData.get("name"),
      email: formData.get("email"),
      message: formData.get("message"),
      website: formData.get("website"), // ボット対策の見えない欄(人は入力しない)
    };
    // 見えない欄が埋まっていたら(ブラウザの自動入力など)送らずに空にして、もう一度の送信を案内する。
    // 入力内容は残すので、人が押し直せばそのまま届く
    if (payload.website) {
      if (form.elements.website) form.elements.website.value = "";
      show("入力内容をもう一度ご確認のうえ、「送信する」を押してください。", "error");
      return;
    }
    // 空白だけの入力は送らずに、その欄へ案内する(受け口でも同じ確認をする)
    const blank = ["name", "message"].find((k) => !String(payload[k] || "").trim());
    if (blank) {
      show(blank === "message" ? "相談内容を入力してください。" : "お名前を入力してください。", "error");
      form.elements[blank].focus();
      return;
    }
    const contentKey = fingerprint(JSON.stringify([payload.name, payload.email, payload.message]));
    if (!pending || pending.key !== contentKey) pending = { key: contentKey, id: newRequestId() };
    payload.requestId = pending.id;
    savePending(pending);

    button.disabled = true;
    lockFields(true);
    form.setAttribute("aria-busy", "true");
    show("送信中です…", "pending");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
    let result;
    try {
      // text/plain の単純なPOSTにして、GASの返事(JSON)を読めるようにする
      const res = await fetch(GAS_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      try {
        result = { type: "response", httpOk: res.ok, body: await res.json() };
      } catch (parseError) {
        result = { type: "unreadable" };
      }
    } catch (error) {
      result = { type: error && error.name === "AbortError" ? "timeout" : "network" };
    } finally {
      clearTimeout(timer);
    }

    const view = describeResult(result);
    show(view.ok ? view.text : view.text + (view.text.includes("LINE") ? "" : " " + LINE_HINT), view.ok ? "success" : "error");
    if (view.clear) {
      form.reset();
      pending = null;
      savePending(null);
    }
    if (view.field && form.elements[view.field]) form.elements[view.field].focus();
    lockFields(false);
    button.disabled = false;
    form.removeAttribute("aria-busy");
  });
});
