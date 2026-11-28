// けいさんオリパ（keisan/index.html）の かんたんな テスト
// つかいかた：node tools/test_keisan.mjs   （リポジトリの ルートで。playwright と Chromium が いる）
//   1. もんだいづくり：3つの かずの もんだいの はんい・パターン・まざる わりあい（#dbg の フックを つかう）
//   2. がめん：3つの かずの しき・ぶんしょうもんだいが でて、こたえの にゅうりょくと はんていが うごく（#tri で こてい）
//   3. これまでの もんだい（2つの かず・ぶんしょうもんだい）が そのまま うごく
import { createRequire } from 'module';
import { dirname, join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const { chromium } = createRequire(import.meta.url)('playwright');   // グローバルに いれた playwright も つかえる ように require で よむ
const FILE = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'keisan', 'index.html')).href;
const errs = [];
const ok = (cond, msg) => { if (!cond) errs.push(msg); };
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const open = async (hash) => {
  const p = await browser.newPage({ viewport: { width: 1024, height: 640 } });
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  // じごくモードの さそいは「ふつうで つづける」を おす
  await p.addInitScript(() => setInterval(() => { const e = document.querySelector('#hn'); if (e) e.click(); }, 100));
  await p.goto(FILE + (hash || ''));
  return p;
};
// しきの もじ（「3＋4＋2＝？」など）を ひだりから じゅんに けいさんする
const solve = (text) => {
  const m = text.match(/\d+|[＋−×]/g);
  let v = +m[0];
  const steps = [v];
  for (let i = 1; i + 1 < m.length; i += 2) { const n = +m[i + 1]; v = m[i] === '＋' ? v + n : m[i] === '−' ? v - n : v * n; steps.push(v); }
  return { ans: v, steps, terms: (m.length + 1) / 2, ops: m.filter((x) => /[＋−×]/.test(x)).join('') };
};
const coins = async (p) => +(await p.textContent('#coin')).replace(/\D/g, '');
const ready = async (p) => {   // もんだいの ていじが おわるまで まつ
  await p.waitForFunction(() => !document.querySelector('.reel.spin') && !document.querySelector('.tin3') || document.querySelector('.eq.tq'), null, { timeout: 8000 });
  await p.waitForTimeout(1250);
};
const type = async (p, v) => { for (const ch of String(v)) await p.click(`[data-n="${ch}"]`); await p.click('[data-act=ent]'); };

// ───── 1. もんだいづくり ─────
{
  const p = await open('#dbg');
  const r = await p.evaluate(() => {
    const T = window.__keisanTest, out = { max: T.NUM_MAX, rate: T.TRI_RATE, start: T.TRI_START, bad: [], pats: {}, ex: {} };
    for (const mode of ['add', 'sub', 'mix', 'word']) {
      const seen = new Set();
      for (let i = 0; i < 20000; i++) {
        const g = T.genTri(T.TRI_PATS[mode]);
        const mid = g.o1 === '+' ? g.a + g.b : g.a - g.b, ans = g.o2 === '+' ? mid + g.c : mid - g.c;
        seen.add(g.o1 + g.o2);
        if (mid !== g.mid || ans !== g.ans || mid < 0 || ans < 0 || mid > T.NUM_MAX || ans > T.NUM_MAX || g.a < 1 || g.b < 1 || g.c < 1 || g.a > T.NUM_MAX || g.b > 9 || g.c > 9) out.bad.push(JSON.stringify(g));
        if (!out.ex[g.o1 + g.o2]) out.ex[g.o1 + g.o2] = `${g.a}${g.o1}${g.b}${g.o2}${g.c}=${g.ans}`;
      }
      out.pats[mode] = [...seen].sort().join(' ');
    }
    // まざる わりあいと、はじまる タイミング（4000もん × 5かい）
    out.mix = {};
    for (const mode of ['add', 'sub', 'mix', 'word']) {
      let early = 0, tri = 0, n = 0, two = 0;
      for (let k = 0; k < 400; k++) {
        const qs = T.sample(mode, 50);
        for (const q of qs) {
          if (q.i < T.TRI_START) { if (q.tri) early++; continue; }
          n++; if (q.tri) tri++; else two++;
          if (!q.tri && mode !== 'word') {   // これまでの 2つの かずの もんだいは そのまま（たしざん：こたえ 11〜18、ひきざん：11〜18 − 1けた）
            const okQ = q.op === '+' ? (q.a >= 2 && q.a <= 9 && q.b >= 2 && q.b <= 9 && q.ans >= 11 && q.ans <= 18) : (q.a >= 11 && q.a <= 18 && q.b >= 2 && q.b <= 9 && q.ans >= 2 && q.ans <= 9);
            if (!okQ) out.bad.push('2num ' + JSON.stringify(q));
          }
          if (q.tri && mode === 'word') { if (q.o1 !== q.o2) out.bad.push('word mixed ops'); for (const v of [q.a, q.b, q.c]) if (!q.text.includes(String(v))) out.bad.push('word text ' + q.text); }
        }
      }
      out.mix[mode] = { early, rate: tri / n, two };
    }
    out.word = T.sample('word', 400).filter((q) => q.tri).slice(0, 2).map((q) => q.text + ' → ' + q.ans);
    return out;
  });
  console.log(`うわげん NUM_MAX=${r.max}  わりあい TRI_RATE=${r.rate}  かいし TRI_START=${r.start}`);
  console.log('パターン：', JSON.stringify(r.pats), ' れい：', Object.values(r.ex).join('  '));
  console.log('まざる わりあい：', Object.entries(r.mix).map(([k, v]) => `${k} ${(v.rate * 100).toFixed(1)}%（さいしょの ${r.start}もんに でた かず ${v.early}）`).join(' / '));
  r.word.forEach((w) => console.log('ぶんしょう：', w));
  ok(r.bad.length === 0, 'はんいがい：' + r.bad.slice(0, 3).join(' '));
  ok(r.pats.add === '++' && r.pats.sub === '--' && r.pats.mix === '++ +- -+ --' && r.pats.word === '++ --', 'パターンが ちがう ' + JSON.stringify(r.pats));
  for (const [k, v] of Object.entries(r.mix)) { ok(v.early === 0, k + '：さいしょから 3つの かずが でた'); ok(v.rate > 0.2 && v.rate < 0.3, k + '：わりあいが 2〜3わりで ない ' + v.rate); ok(v.two > 0, k + '：2つの かずが でない'); }
  await p.close();
}

// ───── 2. がめん：3つの かず（#tri で まいかい でる） ─────
{
  const p = await open('#tri');
  const seenOps = new Set();
  for (const mode of ['add', 'sub', 'mix']) {
    await p.click(`[data-m=${mode}]`);
    for (let i = 0; i < (mode === 'mix' ? 14 : 4); i++) {
      if (i === 0) {   // ていじの あいだは にゅうりょく できない
        await p.waitForTimeout(300);
        await p.evaluate(() => document.querySelector('[data-n="5"]').click());
        ok((await p.textContent('#ans')) === '？', mode + '：ていじ中に にゅうりょく できた');
      }
      await ready(p);
      const text = await p.textContent('#eq'), q = solve(text);
      seenOps.add(q.ops);
      ok(q.terms === 3 && /＝/.test(text), mode + '：しき ぜんたいが みえない ' + text);
      ok(q.steps.every((v) => v >= 0 && v <= 18), mode + '：とちゅうが はんいがい ' + text);
      ok(mode !== 'add' || q.ops === '＋＋', 'たしざんに ' + text); ok(mode !== 'sub' || q.ops === '−−', 'ひきざんに ' + text);
      if (i === 1) {   // まちがい → ヒント（ひだりから じゅんに。とちゅうの こたえが でる）
        await type(p, q.ans === 1 ? 2 : 1); await p.waitForTimeout(150);
        const hint = await p.textContent('.hint');
        ok(/ひだりから/.test(hint) && hint.includes('＝' + q.steps[1]), mode + '：ヒントが ちがう ' + hint);
      }
      const c0 = await coins(p);
      await type(p, q.ans); await p.waitForTimeout(1500);
      ok((await coins(p)) - c0 >= 10, mode + '：せいかいに ならない ' + text);
    }
    await p.click('[data-act=home]');
  }
  console.log('がめんに でた パターン：', [...seenOps].sort().join(' '));
  ok(['＋＋', '＋−', '−＋', '−−'].every((x) => seenOps.has(x)), '4パターンが そろわない');
  // ぶんしょうもんだい（3つの かず）
  await p.click('[data-m=word]');
  for (let i = 0; i < 4; i++) {
    await p.waitForTimeout(1500);
    const story = await p.textContent('.story'), c0 = await coins(p);
    ok((story.match(/\d+/g) || []).length === 3, 'ぶんしょう：かずが 3つで ない ' + story);
    await p.click('.tok:has(.kw) >> nth=0', { force: true });
    const plus = /みんなで|ぜんぶで/.test(await p.textContent('.tok .kw'));
    await p.click(`[data-o="${plus ? '+' : '-'}"]`, { force: true });
    const text = await p.textContent('#eq'), q = solve(text);
    ok(q.terms === 3 && q.ops === (plus ? '＋＋' : '−−'), 'ぶんしょう：しきが ちがう ' + text);
    if (i === 0) console.log('ぶんしょう（がめん）：', story.replace(/\s+/g, ' ').trim(), '→', text.replace('？', q.ans));
    await type(p, q.ans); await p.waitForTimeout(1500);
    ok((await coins(p)) - c0 >= 30, 'ぶんしょう：コインが たりない ' + ((await coins(p)) - c0));
  }
  await p.close();
}

// ───── 3. これまでの もんだいと まぜて あそぶ ─────
{
  const p = await open('');
  let two = 0, tri = 0;
  for (const mode of ['add', 'sub', 'mix']) {
    await p.click(`[data-m=${mode}]`);
    for (let i = 0; i < 12; i++) {
      await ready(p);
      const text = await p.textContent('#eq'), q = solve(text);
      if (q.terms === 3) tri++; else two++;
      ok(i >= 3 || q.terms === 2, mode + '：さいしょの 3もんに 3つの かずが でた');
      const c0 = await coins(p);
      await type(p, q.ans); await p.waitForTimeout(1800);
      ok((await coins(p)) > c0, mode + '：せいかいに ならない ' + text);
    }
    await p.click('[data-act=home]');
  }
  await p.click('[data-m=word]');
  for (let i = 0; i < 6; i++) {
    await p.waitForTimeout(1500);
    await p.click('.tok:has(.kw) >> nth=0', { force: true });
    const plus = /あわせて|みんなで|もらうと|ぜんぶで|ふえると/.test(await p.textContent('.tok .kw'));
    await p.click(`[data-o="${plus ? '+' : '-'}"]`, { force: true });
    const q = solve(await p.textContent('#eq')), c0 = await coins(p);
    await type(p, q.ans); await p.waitForTimeout(1500);
    ok((await coins(p)) > c0, 'ぶんしょう：せいかいに ならない');
  }
  console.log(`まぜて あそぶ：2つの かず ${two}もん、3つの かず ${tri}もん（けいさん 36もん中）`);
  ok(two > 0, '2つの かずが でない');
  await p.close();
}

await browser.close();
if (errs.length) { console.log('NG', errs); process.exit(1); }
console.log('ok');
