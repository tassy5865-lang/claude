// index.html の約束事(フォーム・CSP・外部読み込み・メタ情報・事実ベースの文言)を固定するテスト。
// 実行: node --test ai-consult-lp/tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

// 2026-11-20 時点の CSP(実行するインラインスクリプトはないので script-src から 'unsafe-inline' を外した)。変えるときはこのテストも意図して直す。
const CSP_CURRENT = "default-src 'self'; base-uri 'self'; object-src 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; media-src 'self'; connect-src 'self' https://script.google.com https://script.googleusercontent.com";

test('form contract is unchanged', () => {
  assert.match(html, /<form id="contact-form"/);
  assert.match(html, /id="form-status"/);
  assert.match(html, /name="name"[^>]*maxlength="40"|maxlength="40"[^>]*name="name"/);
  assert.match(html, /name="email"[^>]*maxlength="200"|maxlength="200"[^>]*name="email"/);
  assert.match(html, /name="message"[^>]*maxlength="2000"|maxlength="2000"[^>]*name="message"/);
  assert.match(html, /class="hp-field"[\s\S]*?name="website"[^>]*tabindex="-1"/);
  assert.match(html, /<script src="main.js" defer><\/script>/);
});

test('csp and external resources unchanged', () => {
  assert.ok(html.includes(CSP_CURRENT));
  const srcs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1].replace(/\?v=\d+$/, ''));
  assert.deepEqual(srcs, ['opening.js', 'main.js', 'motion.js']); // どちらも同じサイト内のファイル(外部スクリプトなし)
  const imgs = [...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(imgs.length > 0);
  assert.ok(imgs.every((s) => s.startsWith('assets/')), imgs.join(','));
});

test('brand and meta are Nexsist', () => {
  assert.match(html, /<title>[^<]*Nexsist[^<]*<\/title>/);
  assert.match(html, /og:site_name" content="Nexsist"/);
  assert.match(html, /rel="canonical" href="https:\/\/tassy5865-lang\.github\.io\/claude\/ai-consult-lp\/"/);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const svc = ld['@graph'].find((n) => n['@type'] === 'ProfessionalService');
  assert.equal(svc.name, 'Nexsist');
  assert.equal(svc.hasOfferCatalog.itemListElement.length, 5);
  assert.ok(ld['@graph'].some((n) => n['@type'] === 'Person' && n.name === '田代 裕貴'));
});

test('five services and works are present', () => {
  for (const s of ['ホームページ制作', '予約システム', 'LINE公式・Lステップ構築', 'Threads投稿の自動化構築', 'AIツール開発・業務自動化']) assert.ok(html.includes(s), s);
  assert.ok(html.includes('https://tassy5865-lang.github.io/kohaku-site/'));
  assert.ok(html.includes('https://tassy5865-lang.github.io/claude/kohaku-booking/index.html'));
  assert.ok(html.includes('本番'));
  for (const u of ['AI-OCR/index.html', '%E9%A2%A8%E8%A2%8B']) assert.ok(html.includes(u), u);
  // 営業AI社員のカードは掲載しない(2026-11-14 本人指示)
  assert.ok(!html.includes('営業AI社員') && !html.includes('%E5%96%B6%E6%A5%ADAI%E7%A4%BE%E5%93%A1'));
});

test('no outcome numbers or prices', () => {
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ');
  assert.doesNotMatch(text, /\d+\s*(%|％|倍|万円|円|社|件)/);
  assert.doesNotMatch(text, /時間短縮|売上アップ|導入実績\d/);
});

test('giant display words are decorative', () => {
  const giants = [...html.matchAll(/<[^>]+class="[^"]*\bgiant\b[^"]*"[^>]*>/g)].map((m) => m[0]);
  assert.ok(giants.length >= 3);
  assert.ok(giants.every((t) => t.includes('aria-hidden="true"')));
});

test('skip link moves focus to main content', () => {
  assert.match(html, /<a class="skip-link" href="#main">/);
  assert.match(html, /id="main"[^>]*tabindex="-1"|tabindex="-1"[^>]*id="main"/);
  const js = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(js, /target\.focus\(\{\s*preventScroll:\s*true\s*\}\)/);
});

test('copy only states verified facts (review 2026-11-14)', () => {
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ');
  assert.doesNotMatch(text, /お客様のご希望/);                 // 匿名は本人判断
  assert.doesNotMatch(text, /実際に作って公開しているもの/);     // Lステップ・予約デモは公開物ではない
  assert.match(text, /予約システムとのLINE連携（開発・テスト済み）/);
  assert.doesNotMatch(html, /alt="[^"]*ご予約ボタン/);           // 画像に予約ボタンは写っていない
});

test('in-page scroll respects prefers-reduced-motion', () => {
  const js = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(js, /matchMedia\(\s*["']\(prefers-reduced-motion: reduce\)["']\s*\)/);
  assert.doesNotMatch(js, /scrollIntoView\(\{\s*behavior:\s*"smooth"\s*\}\)/); // 常に smooth にしない
});

test('threads service keeps a human approval step', () => {
  const card = html.match(/<article class="glass service-card">(?:(?!<\/article>)[\s\S])*?Threads投稿の自動化構築[\s\S]*?<\/article>/);
  assert.ok(card, 'Threads card');
  assert.match(card[0], /承認/);
  assert.equal([...html.matchAll(/class="glass service-card"/g)].length, 5);
});

// codex 評価(2026-11-14)を受けた追加: 料金の考え方・本人紹介・FAQ・相談条件・個人情報
test('page answers pre-inquiry questions (pricing, about, faq)', () => {
  for (const id of ['pricing', 'about', 'faq']) assert.match(html, new RegExp(`<section id="${id}"`), id);
  assert.match(html, /<a class="nav-item" href="#pricing">/);
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ');
  assert.match(text, /ご相談・お見積もりは無料/);
  assert.match(text, /費用が変わる/);
  assert.match(text, /別途/);               // 外部サービス利用料・保守などの扱い
  assert.match(text, /臨床工学技士/);       // 本人紹介
  assert.ok((html.match(/<details/g) || []).length >= 4, 'faq items');
});

test('contact form states conditions and handles personal data', () => {
  const form = html.match(/<form id="contact-form"[\s\S]*?<\/form>/)[0];
  assert.equal((form.match(/必須/g) || []).length >= 3, true, '必須 marks');
  assert.match(form, /placeholder="[^"]+"/);
  assert.match(html, /2営業日以内/);
  assert.match(html, /個人情報/);
  assert.match(html, /機密/);
  assert.match(form, /aria-live="polite"|role="status"/);
});

test('tool screenshots are labeled as sample data', () => {
  for (const f of ['assets/work-ocr.png', 'assets/work-filedata.png']) assert.ok(html.includes(`src="${f}"`), f);
  const caps = [...html.matchAll(/<figcaption>([^<]*)<\/figcaption>/g)].map((m) => m[1]);
  assert.ok(caps.filter((c) => /サンプル|架空/.test(c)).length >= 2, caps.join(' | '));
});

test('form cannot leak input into the URL without JavaScript', () => {
  const form = html.match(/<form id="contact-form"[^>]*>/)[0];
  assert.match(form, /method="post"/);
  assert.match(html, /<button type="submit" class="btn btn-primary" disabled>/);
  assert.match(html, /<noscript>[\s\S]*LINE[\s\S]*<\/noscript>/);
});

test('privacy notice covers both LINE and the form', () => {
  const block = html.match(/<div class="privacy"[\s\S]*?<\/div>/);
  assert.ok(block, 'shared privacy block');
  assert.match(block[0], /LINE/);
  assert.match(block[0], /フォーム/);
  assert.match(block[0], /削除/);
});

// ---- codex 3回目の指摘 + 運営者の決定(2026-11-14: 公開と操作説明までが標準、差し替え・機能追加は別見積もり) ----
test('after-delivery scope is stated plainly', () => {
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ');
  assert.match(text, /公開と操作説明まで/);
  assert.match(text, /文章や画像の差し替え/);
  assert.match(text, /機能の追加/);
  assert.match(text, /別途お見積もり/);
  assert.doesNotMatch(text, /運用まで伴走|設計から運用まで/);
});

test('privacy notice is linked from the hero, LINE and the form', () => {
  assert.ok((html.match(/href="#privacy"/g) || []).length >= 3);
  assert.match(html.match(/<section id="hero"[\s\S]*?<\/section>/)[0], /href="#privacy"/);
  assert.match(html.match(/<div class="glass contact-line">[\s\S]*?<\/div>/)[0], /href="#privacy"/);
  assert.match(html.match(/<form id="contact-form"[\s\S]*?<\/form>/)[0], /href="#privacy"/);
});

test('each pain points to a matching service', () => {
  const pains = [...html.matchAll(/<li class="glass pain-item">[\s\S]*?<\/li>/g)].map((m) => m[0]);
  assert.equal(pains.length, 4);
  assert.ok(pains.every((p) => /class="pain-to"/.test(p)));
});

test('kohaku case explains the problem, scope and design choice', () => {
  const kohaku = html.match(/<article class="case-feature">[\s\S]*?<\/article>/)[0];
  for (const w of ['相談時の課題', '担当範囲', '設計の工夫', '現在']) assert.ok(kohaku.includes(w), w);
});

test('tool screenshots open at full size', () => {
  for (const f of ['assets/work-ocr.png', 'assets/work-filedata.png']) assert.match(html, new RegExp(`<a href="${f}"[^>]*><img src="${f}"`));
});

// codex 4回目の指摘: Threads は「構築」と分かる名前に、納品後に誰が操作するかも明記。琥珀の画像は切り抜かない
test('threads is named as a build service and says who operates it', () => {
  assert.doesNotMatch(html, /Threads自動運用/);
  const card = html.match(/<article class="glass service-card">(?:(?!<\/article>)[\s\S])*?Threads投稿の自動化構築[\s\S]*?<\/article>/)[0];
  assert.match(card, /納品後/);
});

test('kohaku screenshot is not cropped to the text height', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const rule = css.match(/\.case-media img \{[^}]*\}/)[0];
  assert.doesNotMatch(rule, /object-fit:\s*cover/);
});

// 2026-11-15 本人確認: Lステップ事例は琥珀と同じお店。別事例として並べない(実績の水増しに見える)
test('the Lステップ work is part of the 琥珀 case, not a separate case', () => {
  assert.doesNotMatch(html, /CASE 02/);
  assert.doesNotMatch(html, /事業者名は伏せ/);
  const kohaku = html.slice(html.indexOf('class="case-feature"'), html.indexOf('class="case-grid"'));
  assert.match(kohaku, /Lステップ/);
  assert.match(kohaku, /LINEのメッセージで予約/);
  assert.match(kohaku, /本番切替の前/); // 自作の予約システムが稼働中と誤解させない
});

// codex 6回目の残り(2026-11-20): ページ内リンク・狭い画面の目次・琥珀の重複・依頼の組み合わせ例
test('in-page links update the URL and move focus to the target', () => {
  const js = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(js, /history\.pushState\(null, "", hash\)/);
  assert.match(js, /setAttribute\("tabindex", "-1"\)/);
  assert.match(js, /event\.metaKey \|\| event\.ctrlKey/); // 新しいタブで開く操作は邪魔しない
});

test('pricing link stays in the header on narrow phones', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.nav-item\[href="#pricing"\]\s*\{\s*display:\s*none/);
});

test('kohaku case does not repeat the same facts in the story and the list', () => {
  const kohaku = html.slice(html.indexOf('class="case-feature"'), html.indexOf('class="case-grid"'));
  const text = kohaku.replace(/<[^>]+>/g, ' ');
  assert.equal((text.match(/LINEのメッセージで予約|LINEのメッセージで受付/g) || []).length, 1);
  assert.equal((text.match(/地図のクリック/g) || []).length, 1);
});

test('services show example combinations of requests', () => {
  const services = html.match(/<section id="services"[\s\S]*?<\/section>/)[0];
  const items = [...services.matchAll(/class="glass combo-item"/g)];
  assert.ok(items.length >= 3);
  assert.match(services, /ご依頼の組み合わせ例/);
  assert.doesNotMatch(services.match(/class="combo"[\s\S]*$/)[0], /円/); // 料金は載せない方針
});

// ---- 2026-11-21 ヒーローアニメーション(案B) ----
test('hero has a decorative network canvas', () => {
  const hero = html.match(/<section id="hero"[\s\S]*?<\/section>/)[0];
  assert.match(hero, /<canvas class="hero-net" aria-hidden="true"><\/canvas>/);
  assert.match(html, /<script src="motion.js(\?v=\d+)?" defer><\/script>/);
});

test('hero canvas never blocks touch scrolling', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const rule = css.match(/\.hero-net \{[^}]*\}/);
  assert.ok(rule, '.hero-net rule');
  assert.match(rule[0], /pointer-events:\s*none/);
});

test('hero text entrance is CSS-only and ends visible', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /@keyframes hero-in/);
  assert.match(css, /\.giant-stack \.giant \{[^}]*animation:[^}]*hero-in[^}]*both/);
  // 日本語の見出し・ボタンは最初から見せ、位置だけ動かす(読める・押せるまで待たせない、LCPも遅らせない)
  assert.match(css, /\.hero-copy > \* \{[^}]*animation:[^}]*hero-rise/);
  const rise = css.match(/@keyframes hero-rise \{[\s\S]*?\}\s*\}/);
  assert.ok(rise, 'hero-rise keyframes');
  assert.doesNotMatch(rise[0], /opacity/);
  assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\*, \*::before, \*::after \{ animation: none !important/);
});

test('content is hidden only under js-motion', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const rules = css.replace(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, '').replace(/\/\*[\s\S]*?\*\//g, ''); // アニメーション定義とコメントは除く
  const hiding = [...rules.matchAll(/([^{}]+)\{[^}]*opacity:\s*0[;\s]/g)].map((m) => m[1].trim());
  assert.ok(hiding.length > 0, 'reveal rule exists');
  for (const rule of hiding) for (const sel of rule.split(',')) assert.match(sel.trim(), /^(\.js-motion |html\.is-opening |html\.is-opened \.opening)/, sel);
  // 対象: 各セクションの見出しとカード(ヒーロー以外)
  assert.match(css, /\.js-motion \.service-card/);
  assert.match(css, /\.is-in/);
});

// 最終レビュー(2026-11-21): まだ出現していない要素でも、フォーカス時・印刷時は見える
test('unrevealed content becomes visible on keyboard focus', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const i = css.indexOf('.js-motion :not(.is-in):focus-within');
  assert.ok(i > 0, 'focus-within rule');
  assert.match(css.slice(i), /^[^{]*\{[^}]*opacity:\s*1/);
  assert.ok(i > css.lastIndexOf(':not(.is-in) { opacity: 0; }'), 'comes after the hiding rule');
});

test('unrevealed content is printed', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /@media print\s*\{\s*\.js-motion :not\(\.is-in\)\s*\{[^}]*opacity:\s*1 !important/);
});

test('orbs pause with the network, and the contact area is never hidden', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.hero\.is-paused \.orb \{[^}]*animation-play-state:\s*paused/);
  assert.doesNotMatch(css, /contact-grid > :not\(\.is-in\)/);
  const js = readFileSync(new URL('../motion.js', import.meta.url), 'utf8');
  assert.doesNotMatch(js, /contact-grid/);
});

test('a focused element mid-reveal is shown immediately', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.js-motion \.is-in:focus-within \{[^}]*animation:\s*none/);
});

// codex 10回目(2026-11-21): 背景の動きを止めるボタン、ヒーローは便益を先に
test('hero has a hidden-by-default motion toggle button', () => {
  const hero = html.match(/<section id="hero"[\s\S]*?<\/section>/)[0];
  assert.match(hero, /<button type="button" class="motion-toggle" aria-pressed="false" hidden>背景の動きを止める<\/button>/);
});

test('hero sub copy leads with what the shop gets', () => {
  const sub = html.match(/<p class="hero-sub">([\s\S]*?)<\/p>/)[1];
  assert.match(sub, /予約/);
  assert.match(sub, /手作業/);
  assert.doesNotMatch(sub, /Threads|Lステップ/); // 詳細なサービス名はサービス欄へ
});

// codex 11回目(2026-11-22): JSが動かない・読めないときも背景の光は止まっている
test('orbs are still by default and move only when motion.js marks the hero live', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  // .orb-violet などの animation 一括指定が play-state を running に戻すので、それより強い .hero .orb で止める
  assert.match(css, /\.hero \.orb \{[^}]*animation-play-state:\s*paused/);
  assert.match(css, /\.hero\.is-live \.orb \{[^}]*animation-play-state:\s*running/);
});

// 2026-12-21 見た目の仕上げ: 実績の後に相談導線を置く(LINEの相談先は1つ)
test('works section ends with a consult call-to-action to the same LINE link', () => {
  const works = html.match(/<section id="works"[\s\S]*?<\/section>/)[0];
  assert.match(works, /<aside class="mid-cta[\s\S]*?https:\/\/lin\.ee\/5SAPZeC[\s\S]*?<\/aside>/);
  assert.match(works, /相談・お見積もりは無料/);
});

// codex(gpt-6.3-astra) 2026-12-21 高: QRはLINEボタンと同じ宛先、OGP画像は本文の提供範囲(公開まで)と一致させる
test('LINE QR image is the LINE-official one and the old profile QR is gone', () => {
  assert.match(html, /<img class="qr" src="assets\/line-official-qr\.png"/);
  assert.ok(existsSync(new URL('../assets/line-official-qr.png', import.meta.url)));
  assert.ok(!existsSync(new URL('../assets/profile-qr.png', import.meta.url)));
  // 画像の中身: 2026-12-21 に https://lin.ee/5SAPZeC を読み取って確認した版。QRを作り直したらここも更新する(ボタンの宛先と必ず同じに)
  const sha = (f) => createHash('sha256').update(readFileSync(new URL(f, import.meta.url))).digest('hex');
  assert.equal(sha('../assets/line-official-qr.png'), '2d8c4742eeb78b27efb5403d9091c9bdbeb2fffd870ba004e332320d9ab0c6a0');
});

test('OGP card copy does not promise operation beyond delivery', () => {
  const py = readFileSync(new URL('../assets/build-og-card.py', import.meta.url), 'utf8');
  assert.doesNotMatch(py, /運用まで/);
  assert.match(py, /設計から公開まで/);
  assert.match(html, /social-card\.png\?v=2/);
  // 生成済みPNGが、文言を直したあとに作り直した版であること(スクリプトだけ直して画像を忘れる事故の検出)
  const sha = createHash('sha256').update(readFileSync(new URL('../assets/social-card.png', import.meta.url))).digest('hex');
  assert.equal(sha, '3c5cb8741d9c30a0aee0f40a977c21036b2b5b5c57c95aa5e236e51561665230');
});

test('mid-cta form link goes straight to the form', () => {
  assert.match(html, /<aside class="mid-cta[\s\S]*?href="#contact-form"[\s\S]*?<\/aside>/);
  assert.match(html, /<form id="contact-form"/);
});

test('form fields are readable: 16px input text and visible borders', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.contact-form input, \.contact-form textarea \{[^}]*font-size: 16px/);
  assert.match(css, /rgba\(255, 255, 255, 0\.45\)/);
});

// codex 3回目(2026-12-21): リンクと画像の参照先も壊れたら検出する
test('every LINE link goes to the same account as the QR (lin.ee/5SAPZeC)', () => {
  const links = [...html.matchAll(/href="(https:\/\/lin\.ee\/[^"]*)"/g)].map((m) => m[1]);
  assert.ok(links.length >= 4);
  for (const l of links) assert.equal(l, 'https://lin.ee/5SAPZeC');
});

test('og:image, twitter:image and JSON-LD image all point at the same existing card', () => {
  const urls = [
    html.match(/property="og:image" content="([^"]+)"/)[1],
    html.match(/name="twitter:image" content="([^"]+)"/)[1],
    html.match(/"primaryImageOfPage": "([^"]+)"/)[1],
  ];
  assert.equal(new Set(urls).size, 1);
  assert.match(urls[0], /\/ai-consult-lp\/assets\/social-card\.png\?v=2$/);
  assert.ok(existsSync(new URL('../assets/social-card.png', import.meta.url)));
});

test('AI-OCR card says the Gemini API key is needed for reading and mapping', () => {
  const card = html.match(/<h3>AI-OCR<\/h3>[\s\S]*?<\/article>/)[0];
  assert.match(card, /Gemini APIキー/);
  assert.match(card, /振り分け/);
});

// codex 4回目(2026-12-21): 参照先の誤りも検出する
test('social image URLs are exactly the published card URL', () => {
  const want = 'https://tassy5865-lang.github.io/claude/ai-consult-lp/assets/social-card.png?v=2';
  assert.equal(html.match(/property="og:image" content="([^"]+)"/)[1], want);
  assert.equal(html.match(/name="twitter:image" content="([^"]+)"/)[1], want);
  assert.equal(html.match(/"primaryImageOfPage": "([^"]+)"/)[1], want);
});

test('every local <img> and link file in the page exists', () => {
  const refs = [...html.matchAll(/(?:src|href)="(assets\/[^"#?]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 5);
  for (const r of refs) assert.ok(existsSync(new URL('../' + r, import.meta.url)), r);
});

test('JSON-LD sameAs LINE URL is the same account as the buttons', () => {
  const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
  assert.ok(ld.includes('https://lin.ee/5SAPZeC'));
  assert.ok(!/lin\.ee\/(?!5SAPZeC)/.test(ld));
});

test('AI-OCR card warns that data goes to Google AI and asks for sample data', () => {
  const card = html.match(/<h3>AI-OCR<\/h3>[\s\S]*?<\/article>/)[0];
  assert.match(card, /Googleの/);
  assert.match(card, /サンプルデータ/);
});

// ---- ヒーローのロゴ演出 (2026-12-22) ----
test('hero logo is decorative, inline and shares one shape with the header', () => {
  const hero = html.match(/<section id="hero"[\s\S]*?<\/section>/)[0];
  assert.match(hero, /<div class="hero-brand" aria-hidden="true">/);
  assert.equal((html.match(/id="nx-n"/g) || []).length, 1);
  assert.equal((html.match(/id="nx-swoosh"/g) || []).length, 1);
  assert.ok((html.match(/href="#nx-n"/g) || []).length >= 2, 'ヘッダーとヒーローで同じ形を使う');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'id の重複なし');
  for (const [, ref] of html.matchAll(/(?:url\(#|<use href="#)([\w-]+)/g)) assert.ok(ids.includes(ref), ref);
});

test('hero logo rests in its finished form and loops only while live', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  // 隠すのは keyframes の from だけ。素のルールで opacity:0 にすると、動かない環境でロゴが消える
  for (const [rule] of css.matchAll(/^\.(?:mark|hero-brand)[^{@]*\{[^}]*\}/gm)) assert.doesNotMatch(rule, /opacity:\s*0\s*;/, rule);
  assert.match(css, /\.mark-signal, \.mark-dot circle \{ animation-play-state: paused; \}/);
  assert.match(css, /\.hero\.is-live \.mark-signal, \.hero\.is-live \.mark-dot circle \{ animation-play-state: running; \}/);
  assert.match(css, /\.hero\.no-intro \.mark-pen/);
});

// ---- 最初の画面(オープニング) (2026-12-22) ----
test('opening panel is hidden by default, skippable, and decided before first paint', () => {
  assert.match(html, /<div class="opening" hidden>/);
  assert.match(html, /<button type="button" class="opening-skip">スキップ<\/button>/);
  const tag = html.match(/<script src="opening\.js[^>]*>/)[0];
  assert.doesNotMatch(tag, /defer|async/);
  assert.ok(html.indexOf(tag) < html.indexOf('rel="stylesheet" href="styles.css'));
});
