// けいさんオリパ（keisan/index.html）の かんたんな テスト
// つかいかた：node tools/test_keisan.mjs   （リポジトリの ルートで。playwright と Chromium が いる）
//   1. もんだいづくり：3つの かずの もんだいの はんい・パターン・まざる わりあい（#dbg の フックを つかう）
//   2. がめん：3つの かずの しき・ぶんしょうもんだいが でて、こたえの にゅうりょくと はんていが うごく（#tri で こてい）
//   3. これまでの もんだい（2つの かず・ぶんしょうもんだい）が そのまま うごく
//   4. スーパーフィーバーモード：えらんだ ときだけ 1ねんせいの はんいの そとの もんだいが でる
//   5. えんしゅつ：コンボで だんだん はでに なる・いちばん まえに でる・まちがいは やさしく・さいこうレアだけ にじいろ
import { createRequire } from 'module';
import { dirname, join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const { chromium } = createRequire(import.meta.url)('playwright');   // グローバルに いれた playwright も つかえる ように require で よむ
const FILE = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'keisan', 'index.html')).href;
const errs = [];
const run = (n) => !process.env.ONLY || process.env.ONLY.includes(String(n));   // ONLY=5 node tools/test_keisan.mjs で 5ばんだけ うごかす
const ok = (cond, msg) => { if (!cond) errs.push(msg); };
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const open = async (hash, manual) => {   // manual：スーパーフィーバーの さそいを じぶんで おす
  const p = await browser.newPage({ viewport: { width: 1024, height: 640 } });
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  // スーパーフィーバーの さそいは「はいらない」を おす
  if (!manual) await p.addInitScript(() => setInterval(() => { const e = document.querySelector('#hn'); if (e) e.click(); }, 100));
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
// 1ねんせいの はんいの なかの しきか（2つの かず：1けた＋1けた／18まで−1けた、3つの かず：とちゅうも こたえも 0〜18）
const inGrade1 = (text) => {
  const m = text.match(/\d+|[＋−×]/g), q = solve(text), n = m.filter((x) => /\d/.test(x)).map(Number);
  if (/×/.test(text)) return false;
  if (q.terms === 3) return n.every((v) => v <= 18) && n[1] <= 9 && n[2] <= 9 && q.steps.every((v) => v >= 0 && v <= 18);
  return m[1] === '＋' ? n[0] <= 9 && n[1] <= 9 : n[0] <= 18 && n[1] <= 9 && q.ans >= 0;
};
const coins = async (p) => +(await p.textContent('#coin')).replace(/\D/g, '');
const ready = async (p) => {   // もんだいの ていじが おわるまで まつ
  await p.waitForFunction(() => !document.querySelector('.reel.spin') && !document.querySelector('.tin3') || document.querySelector('.eq.tq'), null, { timeout: 8000 });
  await p.waitForTimeout(1250);
};
// ぶんしょうの「だいじな ことば」が しめす けいさん（テストがわで べつに もって いる たいおうひょう）
const KW_OP = (k) => (/きました|もらいました|のりました|あわせて|みんなで|もらうと|ぜんぶで|ふえると/.test(k) ? '+' : /たべました|つかいました|あげました|おりました|のこりは|ちがいは|おおい/.test(k) ? '-' : '?');
// ぶんしょうもんだいを 1もん とく（①ことば → ②たす？ひく？（3つの かずは 2かい）→ ③けいさん）。しきの じょうほうを かえす
const solveWord = async (p) => {
  await p.click('.tok:has(.kw) >> nth=0', { force: true });
  const kws = await p.$$eval('.tok .kw', (els) => els.map((e) => e.textContent));
  const nums = ((await p.textContent('.story')).match(/\d+/g) || []).length;
  const ops = nums === 3 ? [KW_OP(kws[0]), KW_OP(kws[1])] : [KW_OP(kws[0])];
  for (const o of ops) { await p.click(`[data-o="${o}"]`, { force: true }); await p.waitForTimeout(60); }
  const text = await p.textContent('#eq'), q = solve(text);
  await type(p, q.ans);
  return { ...q, text, nums, kws, want: ops.map((o) => (o === '+' ? '＋' : '−')).join('') };
};
const type = async (p, v) => { for (const ch of String(v)) await p.click(`[data-n="${ch}"]`); await p.click('[data-act=ent]'); };

// ───── 1. もんだいづくり ─────
if (run(1)) {
  const p = await open('#dbg');
  const r = await p.evaluate(() => {
    const T = window.__keisanTest, out = { max: T.NUM_MAX, rate: T.TRI_RATE, start: T.TRI_START, wordOk: T.WORD_TRI_OK, bad: [], pats: {}, ex: {} };
    const kwOp = (k) => (/きました|もらいました|のりました/.test(k) ? '+' : /たべました|つかいました|あげました|おりました/.test(k) ? '-' : '?');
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
      const from = mode === 'word' ? T.WORD_TRI_OK : T.TRI_START;   // ぶんしょうは 5もん せいかい してから、けいさんは 3もん といて から
      const wp = new Set();
      for (let k = 0; k < 400; k++) {
        const qs = T.sample(mode, 50);
        for (const q of qs) {
          if (q.i < from) { if (q.tri) early++; continue; }
          n++; if (q.tri) tri++; else two++;
          if (!q.tri && mode !== 'word') {   // これまでの 2つの かずの もんだいは そのまま（たしざん：こたえ 11〜18、ひきざん：11〜18 − 1けた）
            const okQ = q.op === '+' ? (q.a >= 2 && q.a <= 9 && q.b >= 2 && q.b <= 9 && q.ans >= 11 && q.ans <= 18) : (q.a >= 11 && q.a <= 18 && q.b >= 2 && q.b <= 9 && q.ans >= 2 && q.ans <= 9);
            if (!okQ) out.bad.push('2num ' + JSON.stringify(q));
          }
          if (q.tri && mode === 'word') {   // ぶんしょう：かずが 3つ・ことばが しめす けいさんが しきと おなじ・こたえが はんいない
            wp.add(q.o1 + q.o2);
            const nums = (q.text.match(/\d+/g) || []).map(Number);
            if (nums.length !== 3 || nums[0] !== q.a || nums[1] !== q.b || nums[2] !== q.c) out.bad.push('word nums ' + q.text);
            if (q.kw.length !== 2 || kwOp(q.kw[0]) !== q.o1 || kwOp(q.kw[1]) !== q.o2) out.bad.push('word kw ' + q.text + ' ' + q.o1 + q.o2);
            if (q.mid < 0 || q.ans < 0 || q.mid > T.NUM_MAX || q.ans > T.NUM_MAX) out.bad.push('word range ' + q.text);
            if (!out.wex) out.wex = {}; if (!out.wex[q.o1 + q.o2]) out.wex[q.o1 + q.o2] = q.text + ' → ' + q.a + q.o1 + q.b + q.o2 + q.c + '=' + q.ans;
          }
        }
      }
      out.mix[mode] = { early, rate: tri / n, two, from };
      if (mode === 'word') out.wordPats = [...wp].sort().join(' ');
    }
    // スーパーフィーバー：ふつうの ときは はんいの そと（tier）が 0。モード中は SF_RATE の わりあいで まざる
    out.sf = { rate: T.SF_RATE, combo: T.SF_COMBO, tm: T.TM, normalTier: 0, kinds: {} };
    for (const mode of ['add', 'sub', 'mix', 'word']) out.sf.normalTier += T.sample(mode, 6000).filter((q) => q.tier).length;
    let n = 0, hard = 0, tri3 = 0, two = 0;
    for (const mode of ['add', 'sub', 'mix']) for (let k = 0; k < 300; k++) for (const q of T.sample(mode, 40, true)) {
      n++; if (q.tier) { hard++; out.sf.kinds[q.tier] = (out.sf.kinds[q.tier] || 0) + 1; } else if (q.tri) tri3++; else two++;
    }
    out.sf.share = hard / n; out.sf.tri = tri3 / n; out.sf.two = two / n;
    for (const k in out.sf.kinds) out.sf.kinds[k] = Math.round(out.sf.kinds[k] / hard * 100) + '%';
    out.sf.wordTier = T.sample('word', 3000, true).filter((q) => q.tier).length;
    // 3けた（ティア3）は れんぞく せいかいが THREE_DIGIT_COMBO いじょうの ときだけ
    out.d3 = { at: T.THREE_DIGIT_COMBO, rows: [] };
    for (const c of [5, 10, 19, 20, 21, 40]) {
      let n3 = 0, hardN = 0, all = 0, big = 0; const kinds = {};
      for (const mode of ['add', 'sub', 'mix']) for (let k = 0; k < 500; k++) for (const q of T.sample(mode, 40, true, c)) {
        all++; if (!q.tier) continue; hardN++; kinds[q.tier] = (kinds[q.tier] || 0) + 1;
        if (q.tier === 3) n3++;
        if (q.tier !== 3 && (q.a >= 100 || q.b >= 100 || q.ans >= 100)) big++;   // ほかの しゅるいに 3けたが まぎれて いないか
      }
      for (const k in kinds) kinds[k] = Math.round(kinds[k] / hardN * 100) + '%';
      out.d3.rows.push({ combo: c, all, hard: hardN, share: hardN / all, three: n3, big, kinds });
    }
    return out;
  });
  console.log(`スーパーフィーバー：ふつうの ときの はんいの そと ${r.sf.normalTier}もん ／ モード中 はんいの そと ${(r.sf.share * 100).toFixed(1)}%・3つの かず ${(r.sf.tri * 100).toFixed(1)}%・2つの かず ${(r.sf.two * 100).toFixed(1)}%`);
  console.log('  しゅるい（ティア1=2けたと1けた、2=2けたと2けた、3=3けた、4=九九）：', JSON.stringify(r.sf.kinds), ' ばいりつ：', r.sf.tm.slice(1).join('/'));
  ok(r.sf.normalTier === 0, 'ふつうの ときに はんいの そとが でた');
  ok(r.sf.share > 0.2 && r.sf.share < 0.4, 'スーパーフィーバー中の わりあいが 2〜4わりで ない ' + r.sf.share);
  ok(r.sf.wordTier === 0, 'ぶんしょうもんだいに はんいの そとが でた');
  console.log(`3けたの かいほう：れんぞく ${r.d3.at} いじょう`);
  for (const x of r.d3.rows) {
    console.log(`  れんぞく ${x.combo}：${x.all}もん中 はんいの そと ${x.hard}もん（${(x.share * 100).toFixed(1)}%）、3けた ${x.three}もん　しゅるい ${JSON.stringify(x.kinds)}`);
    ok(x.share > 0.27 && x.share < 0.33, `れんぞく ${x.combo}：はんいの そとの わりあいが かわった ${x.share}`);
    ok(x.big === 0, `れんぞく ${x.combo}：ほかの しゅるいに 3けたが まざった`);
    if (x.combo < r.d3.at) ok(x.three === 0, `れんぞく ${x.combo}：3けたが でた（${x.three}もん）`);
    else ok(x.three > x.hard * 0.07 && x.three < x.hard * 0.13, `れんぞく ${x.combo}：3けたが 1わりで ない（${x.three}/${x.hard}）`);
  }
  console.log(`うわげん NUM_MAX=${r.max}  わりあい TRI_RATE=${r.rate}  かいし TRI_START=${r.start}`);
  console.log('パターン：', JSON.stringify(r.pats), ' れい：', Object.values(r.ex).join('  '));
  console.log('まざる わりあい：', Object.entries(r.mix).map(([k, v]) => `${k} ${(v.rate * 100).toFixed(1)}%（さいしょの ${v.from}もんに でた かず ${v.early}）`).join(' / '));
  console.log(`ぶんしょうの かいほう：${r.wordOk}もん せいかい してから。パターン：${r.wordPats}`);
  Object.entries(r.wex).sort().forEach(([k, w]) => console.log(`ぶんしょう ${k}：`, w));
  ok(r.wordPats === '++ +- -+ --', 'ぶんしょうの 4パターンが そろわない ' + r.wordPats);
  ok(r.bad.length === 0, 'はんいがい：' + r.bad.slice(0, 3).join(' '));
  ok(r.pats.add === '++' && r.pats.sub === '--' && r.pats.mix === '++ +- -+ --' && r.pats.word === '++ +- -+ --', 'パターンが ちがう ' + JSON.stringify(r.pats));
  for (const [k, v] of Object.entries(r.mix)) { ok(v.early === 0, k + '：さいしょから 3つの かずが でた'); ok(v.rate > 0.2 && v.rate < 0.3, k + '：わりあいが 2〜3わりで ない ' + v.rate); ok(v.two > 0, k + '：2つの かずが でない'); }
  await p.close();
}

// ───── 2. がめん：3つの かず（#tri で まいかい でる） ─────
if (run(2)) {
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
  // ぶんしょうもんだい（3つの かず）：4パターンが でて、たす／ひくを 2かい えらび、しきが ことばと あう
  await p.click('[data-m=word]');
  const wseen = new Set();
  for (let i = 0; i < 30 && wseen.size < 4; i++) {
    await p.waitForTimeout(1600);
    const story = await p.textContent('.story'), c0 = await coins(p);
    if (i === 0) {   // 1つめを わざと まちがえる → すすまない
      await p.click('.tok:has(.kw) >> nth=0', { force: true });
      const k0 = await p.$eval('.tok .kw', (e) => e.textContent);
      await p.click(`[data-o="${KW_OP(k0) === '+' ? '-' : '+'}"]`, { force: true }); await p.waitForTimeout(80);
      ok(!(await p.locator('#eq').count()) && (await p.locator('[data-act=op]').count()) === 2, 'ぶんしょう：まちがえても すすんだ');
    }
    const q = await solveWord(p);
    ok(q.nums === 3 && q.terms === 3, 'ぶんしょう：かずが 3つで ない ' + story);
    ok(q.ops === q.want, 'ぶんしょう：しきが ことばと あわない ' + story + ' / ' + q.text);
    ok(q.steps.every((v) => v >= 0 && v <= 18), 'ぶんしょう：はんいがい ' + q.text);
    if (!wseen.has(q.ops)) console.log(`ぶんしょう（がめん）${q.ops}：`, story.replace(/\s+/g, ' ').trim(), '→', q.text.replace('？', q.ans));
    wseen.add(q.ops);
    await p.waitForTimeout(1500);
    ok((await coins(p)) - c0 >= (i === 0 ? 20 : 30), 'ぶんしょう：コインが たりない ' + ((await coins(p)) - c0));
  }
  ok(wseen.size === 4, 'ぶんしょう：がめんで 4パターンが そろわない ' + [...wseen].join(' '));
  await p.close();
}

// ───── 3. これまでの もんだいと まぜて あそぶ ─────
if (run(3)) {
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
  let w2 = 0, w3 = 0;
  for (let i = 0; i < 16; i++) {
    await p.waitForTimeout(1600);
    const c0 = await coins(p), q = await solveWord(p);
    if (q.nums === 3) w3++; else w2++;
    ok(i >= 5 || q.nums === 2, 'ぶんしょう：5もん せいかいする まえに 3つの かずが でた');
    ok(q.ops === q.want, 'ぶんしょう：しきが ことばと あわない ' + q.text);
    await p.waitForTimeout(1500);
    ok((await coins(p)) - c0 >= 30, 'ぶんしょう：せいかいに ならない ' + q.text);
  }
  console.log(`ぶんしょう 16もん：2つの かず ${w2}もん、3つの かず ${w3}もん`);
  console.log(`まぜて あそぶ：2つの かず ${two}もん、3つの かず ${tri}もん（けいさん 36もん中）`);
  ok(two > 0, '2つの かずが でない');
  await p.close();
}

// ───── 4. スーパーフィーバーモード ─────
if (run(4)) {
  const p = await open('', true);
  const sfOn = () => p.evaluate(() => document.querySelector('#stage').classList.contains('hell'));
  const asked = () => p.locator('.hq').count();
  const playOne = async (expectRange) => {   // 1もん せいかいする。{out：はんいの そとか, gain}
    await ready(p);
    const text = await p.textContent('#eq'), q = solve(text), out = !inGrade1(text), c0 = await coins(p);
    if (expectRange) ok(!out, 'はんいの そとが でた ' + text);
    await type(p, q.ans); await p.waitForTimeout(1700);
    return { out, text, gain: (await coins(p)) - c0, ans: q.ans };
  };
  await p.click('[data-m=mix]');
  for (let i = 0; i < 4; i++) { await playOne(true); ok(!(await asked()), 'はやく きかれた'); }
  await playOne(true);                         // 5れんぞく → きかれる
  await p.waitForSelector('.hq', { timeout: 4000 });
  const ask = (await p.textContent('.hq')).replace(/\s+/g, ' ');
  ok(/スーパーフィーバーモード はいる？/.test(ask) && (await p.textContent('#hy')) === 'はいる' && (await p.textContent('#hn')) === 'はいらない', 'さそいの もじが ちがう ' + ask);
  await p.screenshot({ path: process.env.SHOT ? process.env.SHOT + '/sf_ask.png' : undefined }).catch(() => {});
  // はいらない → ふつうの まま。おなじ フィーバーの あいだは もう きかれない
  await p.click('#hn'); await p.waitForTimeout(300);
  ok(!(await sfOn()), 'はいらないのに モードに なった');
  for (let i = 0; i < 12; i++) { await playOne(true); ok(!(await asked()) && !(await sfOn()), 'はいらないの あとに また きかれた／モードに なった'); }
  await p.click('[data-act=home]'); await p.click('[data-m=add]');
  for (let i = 0; i < 3; i++) { await playOne(true); ok(!(await asked()), 'たんげんを かえたら また きかれた'); }
  // まちがえる → フィーバーが きれる → また 5れんぞくで きかれる
  await ready(p); await type(p, 0); await p.waitForTimeout(200);
  let q0 = solve(await p.textContent('#eq')); await type(p, q0.ans); await p.waitForTimeout(1700);
  for (let i = 0; i < 4; i++) { await playOne(true); ok(!(await asked()), 'フィーバーの まえに きかれた'); }
  await playOne(true);
  await p.waitForSelector('.hq', { timeout: 4000 });
  // はいる → モードの ひょうじ。はんいの そとは いちぶだけ まざる
  await p.click('#hy'); await p.waitForTimeout(2200);
  ok(await sfOn(), 'はいるのに モードに ならない');
  ok(/スーパーフィーバー/.test(await p.textContent('.top h2')), 'モードの ひょうじが ない');
  let hard = 0, norm = 0; const ex = [];
  for (let i = 0; i < 40; i++) {
    ok(await sfOn(), 'モードの ひょうじが きえた');
    const r = await playOne(false);
    if (r.out) { hard++; if (ex.length < 6) ex.push(r.text.replace('？', r.ans) + ' +' + r.gain); ok(r.gain >= 40, 'はんいの そとの コインが すくない ' + r.text + ' ' + r.gain); }
    else { norm++; ok(r.gain >= 20 && r.gain <= 30, 'ふつうの もんだいの コインが フィーバーばいりつで ない ' + r.text + ' ' + r.gain); }
    ok(r.gain > 0, 'せいかいに ならない ' + r.text);
    ok(!(await asked()), 'モード中に きかれた');
  }
  console.log(`スーパーフィーバー（がめん）40もん：はんいの そと ${hard}もん、ふつう ${norm}もん。れい：${ex.join('  ')}`);
  ok(hard >= 4 && hard <= 22 && norm > 0, 'まざりかたが おかしい ' + hard);
  // まちがえる → その もんだいの あとは ふつうに もどる（はんいの そとは でない）
  await ready(p); q0 = solve(await p.textContent('#eq')); await type(p, q0.ans + 1); await p.waitForTimeout(200);
  await type(p, q0.ans); await p.waitForTimeout(1700);
  for (let i = 0; i < 4; i++) { await playOne(true); ok(!(await sfOn()), 'まちがえた あとも モードの まま'); }
  // 「ふつうに もどる」でも やめられる。やめた あとは おなじ フィーバーでは きかれない
  await playOne(true); await p.waitForSelector('.hq', { timeout: 4000 }); await p.click('#hy'); await p.waitForTimeout(2200);
  ok(await sfOn(), 'もういちど はいれない');
  await p.click('[data-act=unhell]'); await p.waitForTimeout(200);
  for (let i = 0; i < 6; i++) { await playOne(true); ok(!(await sfOn()) && !(await asked()), 'やめた あとに また きかれた／モードに なった'); }
  // ひらきなおすと モードは おわって いる
  await p.reload(); await p.click('[data-m=sub]'); await ready(p);
  ok(!(await sfOn()), 'ひらきなおしても モードの まま');
  await p.close();
}

// ───── 5. えんしゅつ ─────
if (run(5)) {
  const p = await open('');
  // にじいろ フラッシュ（#glow が ほぼ まっしろに ひかる）と ひかりの うごきを かぞえる
  await p.addInitScript(() => {
    window.__fx = { rainbow: 0, glow: 0 };
    const orig = Element.prototype.animate;
    Element.prototype.animate = function (kf, opt) { if (this.id === 'glow') { window.__fx.glow++; if (kf[0].opacity >= 0.9) window.__fx.rainbow++; } return orig.call(this, kf, opt); };
  });
  const seed = async (o) => { await p.evaluate((o) => localStorage.setItem('keisan-oripa-v1', JSON.stringify(Object.assign({ coins: 50, cards: {}, boxNo: 1, combo: 0 }, o))), o); await p.reload(); };
  // せいかいした ちょくごの えんしゅつを しらべる
  const correct = async () => {
    await ready(p);
    const q = solve(await p.textContent('#eq'));
    await p.waitForTimeout(3200);   // ラッキーもんだいの かみふぶきが きえるまで まつ
    await p.evaluate(() => { window.__fx.glow = 0; document.querySelector('#stage').classList.remove('quake'); });
    await type(p, q.ans); await p.waitForTimeout(250);
    const r = await p.evaluate(() => {
      const pop = [...document.querySelectorAll('.pop')].pop(), z = (e) => +getComputedStyle(e).zIndex;
      return { cls: pop ? pop.className : '', text: pop ? pop.textContent : '', size: pop ? parseFloat(getComputedStyle(pop).fontSize) : 0, zPop: pop ? z(pop) : 0, zOv: z(document.querySelector('#ov')),
        cf: document.querySelectorAll('.cf').length, zCf: document.querySelector('.cf') ? z(document.querySelector('.cf')) : 0, beams: document.querySelectorAll('.beams').length, zBeams: document.querySelector('.beams') ? z(document.querySelector('.beams')) : 0,
        zGlow: z(document.querySelector('#glow')), glow: window.__fx.glow, quake: document.querySelector('#stage').classList.contains('quake'), qdur: getComputedStyle(document.querySelector('#stage')).animationDuration };
    });
    await p.waitForTimeout(950);
    r.gone = !(await p.locator('.pop.p1,.pop.p2,.pop.p3').count());   // おおきい もじは 1.2びょう いないに きえる
    await p.waitForTimeout(700);
    return r;
  };
  const steps = [];
  for (const [start, want] of [[0, 0], [1, 0], [2, 1], [3, 1], [4, 2], [6, 2], [7, 3], [11, 3], [19, 3]]) {
    await seed({ combo: start }); await p.click('[data-m=add]');
    const r = await correct(), c = start + 1;
    steps.push(`${c}れんぞく→だんかい${want}「${r.text.replace(/🪙.*/, '').trim()}」${Math.round(r.size)}px`);
    ok(r.cls === 'pop p' + want, `${c}れんぞく：だんかいが ちがう ${r.cls}`);
    ok(r.zPop > r.zOv && r.zGlow > r.zOv, `${c}れんぞく：えんしゅつが まえに でて いない`);
    if (want === 0) ok(/できた/.test(r.text) && r.size <= 40 && !r.quake && r.cf === 0 && r.beams === 0 && r.glow === 0, `${c}れんぞく：ひかえめで ない ` + JSON.stringify(r));
    if (want >= 1) { ok(r.text.includes(c + 'コンボ') && r.size >= 70 && r.gone, `${c}れんぞく：おおきい もじが ちがう／きえない ` + JSON.stringify(r)); ok(r.quake && r.qdur === '0.25s', `${c}れんぞく：ゆれが 0.25びょうで ない ${r.qdur}`); }
    if (want === 1) ok(r.cf === 0 && r.beams === 0 && r.glow === 0, `${c}れんぞく：はですぎる`);
    if (want >= 2) ok(r.cf > 0 && r.beams === 1 && r.zCf > r.zOv && r.zBeams > r.zOv, `${c}れんぞく：ほし・かみふぶき・ひかりの すじが ない`);
    if (want === 2) ok(r.glow === 0, `${c}れんぞく：がめん ぜんたいの ひかりが でた`);
    if (want === 3) ok(r.glow > 0, `${c}れんぞく：がめん ぜんたいの ひかりが ない`);
  }
  console.log('コンボの だんかい：', steps.join(' / '));
  // まちがい：おおきい もじ・ゆれ なし。ちいさい ひょうじ だけ
  await seed({ combo: 6 }); await p.click('[data-m=sub]'); await ready(p);
  const qm = solve(await p.textContent('#eq'));
  await p.evaluate(() => document.querySelector('#stage').classList.remove('quake'));
  await type(p, qm.ans + 1); await p.waitForTimeout(200);
  const miss = await p.evaluate(() => ({ big: document.querySelectorAll('.pop.p1,.pop.p2,.pop.p3').length, mini: (document.querySelector('.pop.mini') || {}).textContent, size: document.querySelector('.pop.mini') ? parseFloat(getComputedStyle(document.querySelector('.pop.mini')).fontSize) : 0,
    quake: document.querySelector('#stage').classList.contains('quake'), shake: !!document.querySelector('.shake'), cf: document.querySelectorAll('.cf').length }));
  console.log('まちがい：', JSON.stringify(miss));
  ok(miss.big === 0 && /おしい/.test(miss.mini || '') && miss.size <= 30 && !miss.quake && !miss.shake && miss.cf === 0, 'まちがいの ひょうじが やさしく ない');
  // スーパーフィーバー：さそいは おちついた がめん（かみふぶき なし）。はでな えんしゅつは「はいる」の あと
  await p.close();
  {
    const p2 = await open('', true);
    await p2.evaluate(() => localStorage.setItem('keisan-oripa-v1', JSON.stringify({ coins: 50, cards: {}, boxNo: 1, combo: 4 }))); await p2.reload();
    await p2.click('[data-m=add]'); await ready(p2);
    await type(p2, solve(await p2.textContent('#eq')).ans);
    await p2.waitForSelector('.hq', { timeout: 4000 }); await p2.waitForTimeout(300);
    const calm = await p2.evaluate(() => ({ cf: document.querySelectorAll('.cf').length, beams: document.querySelectorAll('.beams').length, big: document.querySelectorAll('.pop').length,
      anim: [...document.querySelectorAll('.hq .oni,.hq .hbtn')].map((e) => getComputedStyle(e).animationName).join(',') }));
    ok(calm.cf === 0 && calm.beams === 0 && calm.big === 0 && /^(none,?)+$/.test(calm.anim), 'さそいの がめんが おちついて いない ' + JSON.stringify(calm));
    await p2.click('#hy'); await p2.waitForTimeout(650);
    const ent = await p2.evaluate(() => { const pop = document.querySelector('.pop.p3'); return { text: pop ? pop.textContent : '', size: pop ? parseFloat(getComputedStyle(pop).fontSize) : 0, beams: document.querySelectorAll('.beams').length, cf: document.querySelectorAll('.cf').length,
      dark: +getComputedStyle(document.querySelector('#dark')).opacity, quake: getComputedStyle(document.querySelector('#stage')).animationDuration }; });
    console.log('スーパーフィーバーの にゅうじょう：', JSON.stringify(ent));
    ok(/スーパーフィーバー！/.test(ent.text) && ent.size >= 90 && ent.beams === 1 && ent.cf > 0 && ent.dark > 0.3, 'にゅうじょう えんしゅつが たりない');
    await p2.close();
  }
  // パック：さいこうレア（UR）が でた ときだけ にじいろ フラッシュ
  const packFx = async (box, coins) => {
    const p3 = await open('');
    await p3.addInitScript(() => { window.__fx = { rainbow: 0 }; const o = Element.prototype.animate; Element.prototype.animate = function (kf, opt) { if (this.id === 'glow' && kf[0].opacity >= 0.9) window.__fx.rainbow++; return o.call(this, kf, opt); }; });
    await p3.evaluate(([box, coins]) => localStorage.setItem('keisan-oripa-v1', JSON.stringify({ coins, cards: {}, boxNo: 1, box, last: '2000-1-1' })), [box, coins]); await p3.reload();
    await p3.click('[data-act=gacha]'); await p3.click('[data-act=draw]'); await p3.waitForTimeout(300); await p3.click('#ov');
    await p3.waitForFunction(() => document.querySelector('.flip') || document.querySelector('.cardin'), null, { timeout: 15000 });
    let before = await p3.evaluate(() => window.__fx.rainbow), top = 0, sustained = false;
    if (await p3.locator('.flip').count()) {
      const n = await p3.locator('.flip').count();
      for (let i = 0; i < n; i++) { await p3.click(`.flip >> nth=${i}`, { force: true }); await p3.waitForTimeout(2400); }
      top = await p3.locator('.flip.top').count();
    } else await p3.waitForTimeout(600);
    const rainbow = await p3.evaluate(() => window.__fx.rainbow);
    await p3.waitForTimeout(1200);
    sustained = await p3.evaluate(() => +getComputedStyle(document.querySelector('#glow')).opacity > 0.05 || document.querySelector('#rays').className === 'ur');
    await p3.close();
    return { before, rainbow, top, sustained };
  };
  const ur1 = await packFx({ N: 0, R: 0, SR: 0, SSR: 0, UR: 1, pad: 1 }, 50);            // UR 1まい（1まいびき。さいごの 1くち なので ラストワンも つづく）
  const urGrid = await packFx({ N: 1, R: 0, SR: 0, SSR: 1, UR: 1, pad: 1 }, 100);        // 2まい（グリッド）
  const low = await packFx({ N: 3, R: 2, SR: 2, SSR: 3, UR: 0 }, 250);                   // UR なし（SSR までは にじいろに ならない）
  console.log('にじいろ フラッシュ：UR 1まい', JSON.stringify(ur1), ' グリッド', JSON.stringify(urGrid), ' UR なし', JSON.stringify(low));
  ok(ur1.rainbow >= 1 && !ur1.sustained, 'UR で にじいろ フラッシュが でない／のこる');
  ok(low.rainbow === 0 && low.top === 0, 'UR いがいで にじいろ フラッシュが でた');
  ok(!urGrid.sustained && !low.sustained, 'にじいろが のこった');
}

await browser.close();
if (errs.length) { console.log('NG', errs); process.exit(1); }
console.log('ok');
