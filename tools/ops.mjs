// 管理の操作を GitHub の上から行う（手で動かす）
//  stop  ：開戦準備中にする（ふつうの人は、仕官もマスを取ることもできない。地図は見られる。GMモードは使える）
//  open  ：開戦準備中を外す
//  reset ：マス・戦況・仕えた人・掲示板・質問を全部消して最初の地図に戻す（開戦準備中のまま）
//  launch：公開。マス・戦況・仕えた人・掲示板・質問を全部消して最初の地図に戻し、開戦準備中を外す
import fs from 'fs';
import { token, api } from './fb.mjs';
import { build } from './mapseed.mjs';
const op = process.argv[2], tok = await token();
// 地図（名所・天守閣）と武将の名前
globalThis.window = globalThis; await import('../js/mapdata.js'); await import('../js/data.js');
const RULE4000 = '【天下統一】毎日24時に4000マスの軍が天下統一。届かねば11/30の23:59に安土城を押さえている軍が天下人。最終日21時〜は全軍2分！ 天下人予想も開催中';
const MAP = globalThis.TK_MAP; globalThis.TK_FNAME = L => { const f = (globalThis.TK.F || []).find(x => x.L === L); return f ? f.nm[0] : L; };
if (op === 'stop') { await api('PATCH', '/tk/s.json', { stop: true }, tok); console.log('開戦準備中にしました'); }
else if (op === 'notice') {
  // お知らせを掲示板に書いてピン止めする（11/24）。q：data/notice/ のファイル名。all の並びのとおり上から出るよう、時刻を1秒ずつずらす
  const nt = JSON.parse(fs.readFileSync('data/notice/' + (process.argv[3] || '').trim() + '.json', 'utf8')), now = Date.now(), w = {};
  const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', id = k => 'gm' + now.toString(36) + k + Array.from({ length: 8 }, () => AZ[Math.floor(Math.random() * 62)]).join('');
  // del：前に出したなすPのお知らせ（番号が del で始まるもの）を、書きこみもピン止めも消す
  if (nt.del) for (const room of ['all', ...'abcdefghijklmnopqrst']) for (const pre of ['b', 'bp']) {
    const v = JSON.parse(await api('GET', '/tk/' + pre + '/' + room + '.json?shallow=true', undefined, tok)) || {};
    for (const i of Object.keys(v)) if (i.startsWith(nt.del)) w[pre + '/' + room + '/' + i] = null;
  }
  nt.all.forEach((m, k) => { const i = id(k), e = { t: now - k * 1000, u: 'gm', n: 'なすP', m, g: true }; w['b/all/' + i] = e; if (!nt.nopin) w['bp/all/' + i] = { t: e.t, n: e.n, m, g: true }; });   // nopin：ピン止めしない
  for (const [L, m] of Object.entries(nt.rooms || {})) { const i = id(L), e = { t: now, u: 'gm', n: 'なすP', m, g: true }; w['b/' + L + '/' + i] = e; w['bp/' + L + '/' + i] = { t: now, n: e.n, m, g: true }; }
  // edit：すでに出したなすPの書きこみ（全体）のうち、find をふくむものの文を書きかえる（ピン止めの写しも）
  if (nt.edit) { const [b, bp] = await Promise.all([api('GET', '/tk/b/all.json', undefined, tok), api('GET', '/tk/bp/all.json', undefined, tok)].map(p => p.then(x => JSON.parse(x) || {})));
    for (const ed of nt.edit) for (const [src, pre] of [[b, 'b/all/'], [bp, 'bp/all/']]) for (const [i, e] of Object.entries(src)) if (e && e.g && String(e.m).includes(ed.find)) w[pre + i + '/m'] = ed.m; }
  // swap：全部の板（全体と20家の軍議）の、なすPの書きこみの中の文字を置きかえる（ピン止めの写しも）
  if (nt.swap) for (const room of ['all', ...'abcdefghijklmnopqrst']) for (const pre of ['b', 'bp']) {
    const v = JSON.parse(await api('GET', '/tk/' + pre + '/' + room + '.json' + (pre === 'b' ? '?orderBy="t"&limitToLast=60' : ''), undefined, tok)) || {};
    for (const [i, e] of Object.entries(v)) if (e && e.g && !w[pre + '/' + room + '/' + i + '/m']) { let m = String(e.m); for (const [x, y] of nt.swap) m = m.split(x).join(y); if (m !== e.m) w[pre + '/' + room + '/' + i + '/m'] = m; }
  }
  if (Object.keys(w).length) await api('PATCH', '/tk.json', w, tok); console.log('書いた・ピン止めした・書きかえた：' + Object.keys(w).length + 'か所');
}
else if (op === 'merge') {
  // 三つ巴（11/24 23:59）：マスの多い上位3家を「軍」にして、ほかの17家を城の近い軍にまとめる。q に go と入れたときだけ本当に動かす（空なら下見だけ）
  //  近さが同じくらい（差が1マス未満）なら、家臣の少ない軍へ。家（h）と家紋はそのまま。前の地図と所属は tkbak/{時刻} に控える
  const go = (process.argv[3] || '').trim() === 'go', get = async p => JSON.parse(await api('GET', p, undefined, tok));
  const LS = 'abcdefghijklmnopqrst'.split(''), FN = globalThis.TK_FNAME;
  // h に 2359 のような時刻を入れると、日本時間のその時刻まで待ってから動かす（12時間より先なら、もう過ぎたとみなしてすぐ動かす）
  // 2355-0000 のように書くと、23:55 に止めてまとめ、0:00 まで止めたままにしてから再開する（11/24）
  const [at, reopen] = (process.argv[4] || '').trim().split('-');
  if (/^\d{4}$/.test(at)) { const HR = 3600000, JST = 9 * HR, d0 = Math.floor((Date.now() + JST) / 86400000) * 86400000 - JST, tg = d0 + (+at.slice(0, 2)) * HR + (+at.slice(2)) * 60000, ms = tg - Date.now();
    if (ms > 0 && ms < 12 * HR) { console.log('日本時間 ' + at + ' まで ' + Math.round(ms / 1000) + '秒待ちます'); await new Promise(r => setTimeout(r, ms)); } }
  let s = await get('/tk/s.json');
  if (s.mg) { console.log('もうまとまっています：' + JSON.stringify(s.mg)); process.exit(0); }
  if (go) { await api('PATCH', '/tk/s.json', { stop: true }, tok); console.log('止めました。書きこみが落ちつくのを待ちます'); await new Promise(r => setTimeout(r, 12000)); s = await get('/tk/s.json'); }
  const [c0, u] = await Promise.all([get('/tk/c.json'), go ? get('/tk/u.json') : Promise.resolve({})]);
  const c = Array.isArray(c0) ? c0.slice() : Object.assign([], c0);
  const top = LS.slice().sort((a, b) => (s.n[b] || 0) - (s.n[a] || 0)).slice(0, 3);
  const xy = L => [MAP.cells[2 * MAP.castle[L]], MAP.cells[2 * MAP.castle[L] + 1]], mg = {};
  const mem = {}; for (const T of top) mem[T] = s.m[T] || 0;
  // 家臣の多い家から順に決める（同じくらいの近さのときに、人数をならせるように）
  for (const L of LS.filter(L => !top.includes(L)).sort((a, b) => (s.m[b] || 0) - (s.m[a] || 0))) {
    const [x, y] = xy(L), ds = top.map(T => { const [a, b2] = xy(T); return [Math.hypot(a - x, b2 - y), T]; }).sort((p, q) => p[0] - q[0]);
    const near = ds.filter(d => d[0] - ds[0][0] < 1).sort((p, q) => mem[p[1]] - mem[q[1]]);
    mg[L] = near[0][1]; mem[mg[L]] += s.m[L] || 0;
    console.log('  ' + FN(L) + ' → ' + FN(mg[L]) + '　' + ds.map(d => FN(d[1]) + d[0].toFixed(2)).join(' '));
  }
  for (const T of top) mg[T] = T;
  const n2 = { w: 0 }, m2 = {}; for (const L of LS) { n2[L] = 0; m2[L] = 0; }
  const cw = {}; c.forEach((L, i) => { if (L && L !== 'w' && mg[L] !== L) { cw['c/' + i] = mg[L]; c[i] = mg[L]; } }); c.forEach(L => { if (L) n2[L] = (n2[L] || 0) + 1; });
  for (const L of LS) m2[mg[L]] += s.m[L] || 0;
  for (const T of top) console.log(FN(T) + '軍：' + LS.filter(L => mg[L] === T).map(FN).join('・') + '｜' + n2[T] + 'マス｜家臣' + m2[T] + '人');
  if (top.some(T => n2[T] >= 2500)) { console.log('2500マスをこえる軍があるので、止めます'); if (go) await api('DELETE', '/tk/s/stop.json', undefined, tok); process.exit(1); }
  if (!go) { console.log('下見だけです（q に go と入れると本当に動かします）'); process.exit(0); }
  const now = Date.now();
  await api('PUT', '/tkbak/' + now + '.json', { c: c0, s, uf: Object.fromEntries(Object.entries(u).filter(([, x]) => x && x.f).map(([id, x]) => [id, x.f])) }, tok);
  console.log('控えを tkbak/' + now + ' に残しました');
  const w = Object.assign({}, cw);
  for (const [id, x] of Object.entries(u)) if (x && x.f && mg[x.f] !== x.f) w['u/' + id + '/f'] = mg[x.f];
  for (const L of LS) { w['s/n/' + L] = n2[L]; w['s/m/' + L] = m2[L]; } w['s/n/w'] = n2.w;
  Object.assign(w, { 's/mg': mg, 's/mt': now, 's/ver': now, 's/av': now, 's/hk': Object.fromEntries(LS.map(L => [L, 0])) });
  // 「見込み」のピン止めを外し、確定のお知らせを出す
  const bp = (await get('/tk/bp.json')) || {};
  for (const [room, list] of Object.entries(bp)) for (const [i, e] of Object.entries(list || {})) if (e && e.g && /見込み|三つ巴へ|23:5|今夜0時/.test(String(e.m))) w['bp/' + room + '/' + i] = null;
  const pid = k => 'gm' + now.toString(36) + k + Math.random().toString(36).slice(2, 10), post = (room, k, m, pin) => { const i = pid(k), e = { t: now - k * 1000, u: 'gm', n: 'なすP', m, g: true }; w['b/' + room + '/' + i] = e; if (pin) w['bp/' + room + '/' + i] = { t: e.t, n: e.n, m, g: true }; };
  const SN = L => FN(L).replace(/(氏康|元就|昌幸|信長|信玄|謙信|政宗|家康|秀吉|義久|義元|道三|義景|長政|義光|義重|経久|元親|宗麟|隆信)$/, '');
  post('all', 0, '【三つ巴、開戦】天下は三つに割れた！ ' + top.map(T => SN(T) + '軍（' + n2[T] + 'マス）').join('・') + '。ここからは軍と軍の戦い。寝返りはできない。2500マスを取った軍が天下統一！', true);
  post('all', 1, top.map(T => SN(T) + '軍←' + LS.filter(L => mg[L] === T && L !== T).map(SN).join('・')).join('　'), true);
  for (const T of top) post(T, 0, '【三つ巴、開戦】' + LS.filter(L => mg[L] === T && L !== T).map(SN).join('・') + 'の与力の皆の者、よくぞ来た！ 今日からこの軍議で、ともに天下を取りにいく。', true);
  await api('PATCH', '/tk.json', w, tok);
  console.log('まとめました：マス ' + Object.keys(cw).length + '・家臣 ' + Object.keys(w).filter(k => /^u\//.test(k)).length + '人');
  await ensureSched(true);
  if (/^\d{4}$/.test(reopen || '')) {   // 再開の時刻まで止めたままにする（0000 なら次の日の0時。12時間より先なら待たない）
    const HR = 3600000, JST = 9 * HR, DAY = 86400000, d0 = Math.floor((Date.now() + JST) / DAY) * DAY - JST;
    let tg = d0 + (+reopen.slice(0, 2)) * HR + (+reopen.slice(2)) * 60000; if (tg < Date.now() - HR) tg += DAY;
    const ms = tg - Date.now(); if (ms > 0 && ms < 12 * HR) { console.log('再開の ' + reopen + ' まで ' + Math.round(ms / 1000) + '秒、止めたまま待ちます'); await new Promise(r => setTimeout(r, ms + 2000)); }
  }
  await api('DELETE', '/tk/s/stop.json', undefined, tok); console.log('止めるのを外しました（開戦）');
}
else if (op === 'nodf') { await api('PATCH', '/tk/s.json', { nodf: true }, tok); console.log('寝返りの受付をやめました'); }
else if (op === 'ver') { await api('PATCH', '/tk/s.json', { ver: Date.now(), av: Date.now() }, tok); console.log('地図の版の番号を上げました（みんなのスマホの地図が読みなおされます）'); }
else if (op === 'open') { await api('DELETE', '/tk/s/stop.json', undefined, tok); console.log('開戦準備中を外しました'); }
else if (op === 'launch' || op === 'reset') {
  const d = build(JSON.parse(fs.readFileSync('data/map.json', 'utf8'))); d.s.ver = Date.now(); if (op === 'reset') d.s.stop = true;   // ver を変えると、みんなのスマホに残った古い地図も読みなおされる
  await api('PUT', '/tk.json', d, tok);
  const after = JSON.parse(await api('GET', '/tk/s.json', undefined, tok));
  console.log('全部消して、最初の地図に戻しました', JSON.stringify(after.n), '開戦準備中：', !!after.stop);
} else if (op === 'find' || op === 'ban') {
  // 荒らし対応。find：名前で探して、書きこみの数と中身を出すだけ／ban：見つけた人を止め（マスも板も書けなくする）、板の書きこみを消す
  const q = (process.argv[3] || '').trim(), h = (process.argv[4] || '').trim();
  if (!q) { console.log('探す名前（q）を入れてください'); process.exit(1); }
  const FN = 'abcdefghijklmnopqrst'.split('');
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)) || {};
  const u = await get('/tk/u.json');
  const hit = Object.entries(u).filter(([id, x]) => x && typeof x.n === 'string' && x.n.includes(q) && (!h || x.h === h));
  console.log('名前に「' + q + '」をふくむ人' + (h ? '（本拠 ' + h + '）' : '') + '：' + hit.length + '人');
  const ids = new Set(hit.map(([id]) => id));
  const banned = await get('/tk/ban.json');
  for (const [id, x] of hit) console.log('  ' + id + '　名前：' + x.n + '　本拠：' + x.h + '　陣営：' + x.f + '　寝返り：' + (x.r ? 'あり' : 'なし') + '　止め済み：' + (banned[id] ? 'はい' : 'いいえ'));
  let posts = [];
  for (const room of ['all', ...FN]) {
    const b = await get('/tk/b/' + room + '.json');
    for (const [pid, m] of Object.entries(b)) if (m && (ids.has(m.u) || (typeof m.n === 'string' && m.n.includes(q) && (!h || m.h === h)))) posts.push({ room, pid, ...m });
  }
  posts.sort((a, b) => a.t - b.t);
  console.log('掲示板の書きこみ：' + posts.length + '件');
  for (const m of posts) console.log('  [' + m.room + '] ' + new Date(m.t + 9 * 3600000).toISOString().slice(5, 16).replace('T', ' ') + '　' + m.n + '（' + (m.u || '?') + '）：' + String(m.m).slice(0, 100));
  const ask = await get('/tk/ask.json'); const asks = Object.values(ask).filter(a => a && ids.has(a.u));
  console.log('なすPへの質問・要望：' + asks.length + '件'); for (const a of asks) console.log('  ' + String(a.m).slice(0, 100));
  const log = await get('/tk/log.json?orderBy="t"&limitToLast=3000'); const takes = Object.values(log).filter(e => e && ids.has(e.u));
  console.log('マスを取った回数（最近の記録の中）：' + takes.length + '回');
  for (const m of posts) { if (!ids.has(m.u) && m.u) ids.add(m.u); }
  if (op === 'ban') {
    const w = {};
    for (const id of ids) w['ban/' + id] = true;
    for (const m of posts) w['b/' + m.room + '/' + m.pid] = null;
    if (Object.keys(w).length) await api('PATCH', '/tk.json', w, tok);
    console.log('止めました：' + ids.size + '人（マスを取る・板に書く・質問を送るができなくなる）。消した書きこみ：' + posts.length + '件（中身は上に残しています）');
  }
} else if (op === 'revert') {
  // 止めた人（名前 q・本拠 h で探して、止め済みの人だけ）が取ったマスを、取られる前の持ち主に戻す。
  // そのあと誰かが取りなおしたマスはそのまま。勢力の数と家臣の数は数えなおす（何回流しても同じ結果になる）
  const q = (process.argv[3] || '').trim(), h = (process.argv[4] || '').trim();
  if (!q) { console.log('探す名前（q）を入れてください'); process.exit(1); }
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)) || {};
  const [u, ban, logo, c0] = await Promise.all([get('/tk/u.json'), get('/tk/ban.json'), get('/tk/log.json'), get('/tk/c.json')]);
  const ids = new Set(Object.entries(u).filter(([id, x]) => x && typeof x.n === 'string' && x.n.includes(q) && (!h || x.h === h) && ban[id]).map(([id]) => id));
  console.log('戻す対象（止め済みの人）：' + ids.size + '人');
  await revertIds(ids, u, ban, logo, c0);
} else if (op === 'quick') {
  // 仕官してすぐ寝返った人を探す。q：何分以内の寝返りを対象にするか（ふだんは60）。h に go と入れたときだけ、止めて取ったマスも戻す（入れなければ一覧だけ）
  const lim = (+(process.argv[3] || '') || 60) * 60000, go = (process.argv[4] || '').trim() === 'go';
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)) || {};
  const [u, ban0, logo, c0] = await Promise.all([get('/tk/u.json'), get('/tk/ban.json'), get('/tk/log.json'), get('/tk/c.json')]);
  const first = {}, firstD = {}, takes = {};
  for (const e of Object.values(logo)) {
    if (!e || !e.u || typeof e.t !== 'number') continue;
    if (first[e.u] == null || e.t < first[e.u]) first[e.u] = e.t;
    if (e.y === 'd' && (firstD[e.u] == null || e.t < firstD[e.u])) firstD[e.u] = e.t;
    if (e.y === 't') takes[e.u] = (takes[e.u] || 0) + 1;
  }
  const hist = {}, hit = [];
  for (const [id, x] of Object.entries(u)) {
    if (!x || !x.r) continue;
    const d = firstD[id] != null ? firstD[id] : x.d, j = typeof x.j === 'number' ? x.j : first[id];
    if (typeof d !== 'number' || typeof j !== 'number') continue;
    const dt = d - j, b = dt < 600000 ? '10分未満' : dt < 3600000 ? '1時間未満' : dt < 6 * 3600000 ? '6時間未満' : dt < 86400000 ? '1日未満' : '1日以上';
    hist[b] = (hist[b] || 0) + 1;
    if (dt <= lim) hit.push({ id, x, dt, tk: takes[id] || 0 });
  }
  console.log('寝返った人全部の、仕官から寝返りまでの時間：' + JSON.stringify(hist));
  console.log((lim / 60000) + '分以内に寝返った人：' + hit.length + '人（止め済み ' + hit.filter(o => ban0[o.id]).length + '人）');
  hit.sort((a, b) => a.dt - b.dt);
  for (const o of hit) console.log('  ' + o.id + '　名前：' + o.x.n + '　本拠：' + o.x.h + '→いま：' + o.x.f + '　寝返りまで：' + Math.round(o.dt / 60000) + '分　取ったマス：' + o.tk + (ban0[o.id] ? '　止め済み' : ''));
  const byName = {}; for (const o of hit) byName[o.x.n] = (byName[o.x.n] || 0) + 1;
  console.log('名前ごと：' + JSON.stringify(Object.entries(byName).sort((a, b) => b[1] - a[1]).slice(0, 40)));
  if (go) {
    const ids = new Set(hit.map(o => o.id)), w = {};
    for (const id of ids) w['ban/' + id] = true;
    let posts = 0;
    for (const room of ['all', ...'abcdefghijklmnopqrst']) { const b = await get('/tk/b/' + room + '.json'); for (const [pid, m] of Object.entries(b)) if (m && ids.has(m.u)) { w['b/' + room + '/' + pid] = null; posts++; } }
    await api('PATCH', '/tk.json', w, tok);
    console.log('止めました：' + ids.size + '人。消した書きこみ：' + posts + '件');
    const ban = Object.assign({}, ban0); for (const id of ids) ban[id] = true;
    const all = new Set(Object.keys(ban).filter(k => ban[k]));   // 前に止めた人のマスと続いていても、まとめて戻せるように
    await revertIds(all, u, ban, logo, await get('/tk/c.json'));
  }
} else if (op === 'sched') {
  await ensureSched((process.argv[3] || '').trim() === 'redo');
} else if (op === 'daily') {
  // 毎日0時すぎに自動で動く（.github/workflows/daily.yml）。何回流しても同じ結果になる
  //  ①これからの日の時間割・米俵・決戦地がそろっているか ②きのうの決戦地の結果（勝った陣営は今日の早取りの番が2時間）③きのうの一番槍の発表
  await ensureSched(false);
  const HR = 3600000, DAY = 86400000, JST = 9 * HR, now = Date.now(), d = Math.floor((now + JST) / DAY) * DAY - JST, y = d - DAY;
  await sweepRice(d);
  await ensureKishu(false);   // 奇襲（11/26から、毎日9回）
  await pickKessen(d + 86400000, false);
  // 複数持ちの見回りは、別の自動の処理（.github/workflows/multi.yml）が15分ごとに行う（11/26）
  // await ensureNoroshi(false);   // 狼煙は11/26にいったん止めた（中身を考えなおす）
  const get = async p => JSON.parse(await api('GET', p, undefined, tok));
  const pid = () => 'D' + now.toString(36) + Math.random().toString(36).slice(2, 10);
  const FN = globalThis.TK_FNAME, w = {};
  const [ys, ts, kz, s, ban] = await Promise.all([get('/tk/schd/' + y + '.json'), get('/tk/schd/' + d + '.json'), get('/tk/kz/' + y + '.json'), get('/tk/s.json'), get('/tk/ban.json')]);
  const H = i => i + '時';
  let logo = null; const getLog = async () => logo || (logo = (await get('/tk/log.json?orderBy="t"&startAt=' + (y - 7 * DAY))) || {});
  // ② 決戦地
  if (ys && ys.k && !kz) {
    const lm = MAP.lm.find(l => l.id === ys.k), lg = Object.values(await getLog()).filter(e => e && e.y === 't'), c = (await get('/tk/c.json')) || {};
    const own = {}; for (const i of lm.c) {
      const es = lg.filter(e => +e.c === i).sort((a, b) => a.t - b.t), before = es.filter(e => e.t < d), after = es.filter(e => e.t >= d);
      own[i] = before.length ? before[before.length - 1].f : after.length ? after[0].p : c[i];
    }
    const vals = lm.c.map(i => own[i] && s && s.mg && s.mg[own[i]] ? s.mg[own[i]] : own[i]), L = vals.every(v => v === vals[0]) && vals[0] !== 'w' ? vals[0] : '';   // 三つ巴のあとは、家を軍に読みかえる
    // ほうびの1時間：自分の番のとなりの時間。この処理がおくれて、となりがもう始まっていたら、これから始まる時間のうち一番早いものにする（11/21）
    const e = L && ts && ts.h ? pickBonusHour(ts.h, L, Math.floor((now - d) / HR)) : -1;
    if (e >= 0) { w['sch/' + (d + e * HR) + '/f2'] = L; w['schd/' + d + '/x'] = { [e]: L }; }
    w['kz/' + y] = { L, e, t: now };
    const nm = lm.n[0];
    const mine = L && ts && ts.h ? ts.h.indexOf(L) : -1, adj = e >= 0 && Math.abs(e - mine) === 1 && ts.h.split(L).length === 2;
    const m = !L ? `お知らせ：きのうの決戦地「${nm}」は、24時にどの陣営も押さえきれなかった。`
      : adj ? `お知らせ：きのうの決戦地「${nm}」は${FN(L)}が守りぬいた！ ほうびに、本日の${FN(L)}の早取りの番は2時間（${H(Math.min(mine, e))}〜${H(Math.max(mine, e) + 1)}）。`
        : `お知らせ：きのうの決戦地「${nm}」は${FN(L)}が守りぬいた！ ほうびに、本日の${H(e)}〜${H(e + 1)}も、${FN(L)}は2分で1マス取れる。`;
    if (e >= 0 || !L) w['b/all/' + pid()] = { t: now, u: 'gm', n: 'なすP', m, g: true };
    else w['b/all/' + pid()] = { t: now, u: 'gm', n: 'なすP', m: `お知らせ：きのうの決戦地「${nm}」は${FN(L)}が守りぬいた！`, g: true };
    console.log('決戦地 ' + nm + '：' + (L ? FN(L) + '（2時間目：' + e + '時）' : 'だれも押さえていない'));
  } else console.log('決戦地：' + (kz ? 'もう出しています' : 'きのうの決戦地がありません'));
  // ③ 一番槍
  if (!(s && s.ich && s.ich.d === d)) {
    const cnt = {}, last = {}; for (const e of Object.values(await getLog())) if (e && e.y === 't' && e.u && e.t >= y && e.t < d && !(ban && ban[e.u])) { cnt[e.u] = (cnt[e.u] || 0) + 1; last[e.u] = e; }
    const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    if (top) {
      const e = last[top[0]], u = (await get('/tk/u/' + top[0] + '.json')) || {};
      w['s/ich'] = { d, u: top[0], n: u.n || e.n, h: u.h || e.h, f: u.f || e.f, c: top[1] };
      w['b/all/' + pid() + 'i'] = { t: now + 1, u: 'gm', n: 'なすP', m: `お知らせ：きのうの一番槍は「${u.n || e.n}」（${FN(u.f || e.f)}軍）！ 1日で${top[1]}マスを取った。本日一日、名前に「一番槍」がつく。`, g: true };
      console.log('一番槍：' + (u.n || e.n) + ' ' + top[1] + 'マス');
    } else { w['s/ich'] = { d, u: '', c: 0 }; console.log('一番槍：きのうはだれも取っていません'); }
  } else console.log('一番槍：もう出しています');
  // ④ 与力の手柄番付（三つ巴のあと、11/24）：三つ巴になってから取ったマスを、家（h）ごとに数える。止めた人はのぞく
  if (s && s.mt) {
    const lg = (await get('/tk/log.json?orderBy="t"&startAt=' + s.mt)) || {}, hk = {};
    for (const L of 'abcdefghijklmnopqrst') hk[L] = 0;
    for (const e of Object.values(lg)) if (e && e.y === 't' && e.h && hk[e.h] !== undefined && !(ban && ban[e.u])) hk[e.h]++;
    w['s/hk'] = hk; console.log('与力の手柄：' + JSON.stringify(hk));
  }
  // ⑤ 天下統一の判定（11/25から）：きのうの24時ちょうどのマスの数を、いまの数から24時より後の記録を差し引いて求める。4000マス以上の軍が天下統一
  if (s && s.mt && !(s.end && s.end.k !== 'half')) {
    const n0 = Object.assign({}, s.n), lg = (await get('/tk/log.json?orderBy="t"&startAt=' + d)) || {};
    for (const e of Object.values(lg)) if (e && e.y === 't' && e.t >= d) { n0[e.f] = (n0[e.f] || 0) - 1; n0[e.p] = (n0[e.p] || 0) + 1; }
    const win = Object.keys(n0).filter(L => L !== 'w' && n0[L] >= 4000)[0];
    console.log('24時のマス：' + JSON.stringify(n0) + (win ? '　→ 天下統一：' + FN(win) : '　→ 4000マスの軍なし'));
    // 下剋上（11/27から）：24時にいちばんマスの少ない軍は、今日いっぱい早取りが半分。お知らせはその軍の軍議にだけ
    if (!win && d >= Date.UTC(2026, 10, 26, 15) && s.mg && !(await get('/tk/gk/' + d + '.json'))) {
      const arm = Object.keys(s.mg).filter(L => s.mg[L] === L).sort((a, b) => (n0[a] || 0) - (n0[b] || 0) || ((s.m || {})[a] || 0) - ((s.m || {})[b] || 0));
      const G = arm[0]; w['gk/' + d] = G;
      const gkm = '【下剋上】0時の時点で、当軍は天下で最もマスの少ない軍となった。本日いっぱい、当軍の早取りは1分で1マス、全軍の時間は2分半で1マス。いざ、下剋上！', gid = pid() + 'g';
      w['b/' + G + '/' + gid] = { t: now + 3, u: 'gm', n: 'なすP', m: gkm, g: true };
      w['bp/' + G + '/' + gid] = { t: now + 3, u: 'gm', n: 'なすP', m: gkm, g: true, x: d + 86400000 };   // 11/27：ピン止めも（0時まで。x を過ぎると画面に出ない）
      console.log('下剋上：' + FN(G) + '軍（24時のマス ' + (n0[G] || 0) + '）');
    }
    if (win) { w['s/end'] = { f: win, t: d, k: 'day' }; w['b/all/' + pid() + 'w'] = { t: now + 2, u: 'gm', n: 'なすP', m: `お知らせ：24時、${FN(win)}軍が${n0[win]}マスを治め、天下統一を果たした！ 天下取りマース、これにて終戦。`, g: true }; }
  }
  if (s && s.end && s.end.k === 'half' && !w['s/end']) w['s/end'] = null;   // 前の版の画面が書いた2500マスの印は消す
  // 終わっていたら（天下統一か、11/30 23:59 の終戦）、エンドロールの元を作る（まだなら）
  { const ended = w['s/end'] || (s && s.end && s.end.k !== 'half') || now > Date.UTC(2026, 10, 30, 14, 59, 59, 999);
    if (ended) { const rp = await get('/tk/rp/fin.json'); if (!rp) { if (Object.keys(w).length) { await api('PATCH', '/tk.json', w, tok); for (const k in w) delete w[k]; }
      const s2 = await get('/tk/s.json'); await buildReplay(s2); await api('PUT', '/tk/rp/fin.json', true, tok); } } }
  // 一番槍のピン止めを、今日の分に入れかえる（全体と3軍の軍議）
  if (w['s/ich'] && w['s/ich'].u && Date.now() <= Date.UTC(2026, 10, 30, 14, 59, 59, 999)) {   // 終戦のあとは一番槍のピンを出さない
    const ich = w['s/ich'], m = `お知らせ：きのうの一番槍は「${ich.n}」（${FN(ich.f)}軍）！ 1日で${ich.c}マスを取った。本日一日、名前に「一番槍」がつく。`;
    for (const room of pinRooms(s)) { const v = (await get('/tk/bp/' + room + '.json?shallow=true')) || {}; for (const i of Object.keys(v)) if (i.startsWith('ich')) w['bp/' + room + '/' + i] = null; w['bp/' + room + '/ich' + d] = { t: now + 1, n: 'なすP', m, g: true }; }
  }
  if (Object.keys(w).length) await api('PATCH', '/tk.json', w, tok);
  // 終戦のあと（11/30 23:59 すぎ）：軍議のピンを「天下を取った軍」と「軍議が閉じる時刻」の2つだけにする（1回だけ。11/30 なすP）
  if (Date.now() > Date.UTC(2026, 10, 30, 14, 59, 59, 999) && !(await get('/tk/s/epin.json'))) await endPins();
} else if (op === 'setwin') {
  // 天下人を決める（12/1 なすP：安土城を最も多く押さえた軍）。q：軍の記号（n）。終わりの画面・エンドロール・予想の当たりがこの軍になる
  const L = (process.argv[3] || '').trim(); if (!/^[a-t]$/.test(L)) { console.log('q に軍の記号'); process.exit(1); }
  await api('PATCH', '/tk.json', { 's/end': { f: L, t: Date.UTC(2026, 10, 30, 14, 59, 59, 999), k: 'gm' }, 's/av': Date.now() }, tok);
  console.log('天下人：' + globalThis.TK_FNAME(L) + '軍');
} else if (op === 'endcheck') {
  // 終戦の確かめ（12/1）：天下人の印・終戦のピン・エンドロールの元・各軍議のピン
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)), FN = globalThis.TK_FNAME;
  const [s, fin, rp] = await Promise.all([get('/tk/s.json'), get('/tk/rp/fin.json'), get('/tk/rp.json?shallow=true')]);
  console.log('ENDCHK end=' + JSON.stringify(s.end || null).replace(/[{}]/g, ' ') + ' epin=' + (s.epin ? new Date(s.epin + 9 * 3600000).toISOString().slice(11, 19) : 'なし') + ' fin=' + fin + ' rp=' + Object.keys(rp || {}).join(','));
  for (const room of pinRooms(s)) { const v = (await get('/tk/bp/' + room + '.json')) || {}; console.log('ENDCHK ピン ' + room + '：' + Object.values(v).map(e => String(e.m).slice(0, 40)).join(' ／ ')); }
} else if (op === 'endpins') {
  // 終戦のピンを手で入れなおす（q に go）
  if ((process.argv[3] || '').trim() === 'go') await endPins(); else console.log('q に go と入れると、ピンを2つだけにします');
} else if (op === 'final') {
  // 最終決戦と安土城（11/26）：11/30 の21〜23時を '!'（全軍2分）にし、その時間の番は20時へ移す。11/30 の決戦地を安土城にする
  const HR = 3600000, d = Date.UTC(2026, 10, 29, 15), get = async p => JSON.parse(await api('GET', p, undefined, tok));
  const x = await get('/tk/schd/' + d + '.json'); if (!x || !x.h) { console.log('11/30 の時間割がありません'); process.exit(1); }
  const h = x.h.split(''), moved = [];
  for (const i of [21, 22, 23]) { const L = h[i]; if (L !== '-' && L !== '*' && L !== '!') moved.push(L); h[i] = '!'; }
  for (const L of moved) { const k = [20, 16, 15, 14, 13, 10, 9, 8].find(i => h[i] === '-'); if (k != null) h[k] = L; }
  const w = { ['schd/' + d + '/h']: h.join(''), ['schd/' + d + '/k']: 'azuchi' };
  for (let i = 0; i < 24; i++) w['sch/' + (d + i * HR)] = Object.assign({ a: d + i * HR, f: h[i] }, (await get('/tk/sch/' + (d + i * HR) + '/f2.json')) ? { f2: await get('/tk/sch/' + (d + i * HR) + '/f2.json') } : {});
  await api('PATCH', '/tk.json', w, tok); console.log('11/30 の時間割：' + x.h + ' → ' + h.join('') + '（決戦地：安土城）');
} else if (op === 'kishu') {
  await ensureKishu(true);
} else if (op === 'multifix') {
  // 11/27：これまで見回りで止めた人（data/multi_banned.json）のうち、つながりのない人の止めを外す。q に go で外す（10日分の記録で調べる）
  const ids = new Set(JSON.parse(fs.readFileSync('data/multi_banned.json', 'utf8')));
  await multiCheck((process.argv[3] || '').trim() === 'go', 10, ids);
} else if (op === 'reban') {
  // 止めを外した人を、また止める（名前 q はぴったり同じ名前）。「止めない人」からも外す
  const q = (process.argv[3] || '').trim(), get = async p => JSON.parse(await api('GET', p, undefined, tok)) || {}, u = await get('/tk/u.json'), w = {};
  for (const [id, x] of Object.entries(u)) if (x && x.n === q) { w['ban/' + id] = true; w['banok/' + id] = null; console.log('止める：' + x.n + '（本拠 ' + x.h + '・陣営 ' + x.f + '）' + id); }
  if (Object.keys(w).length) await api('PATCH', '/tk.json', w, tok); else console.log('その名前の人はいませんでした');
} else if (op === 'gkpin') {
  // 今日の下剋上のお知らせを、その軍の軍議にピン止めする（0時まで）。終わったピンも消す（11/27）
  const DAY = 86400000, JST = 9 * 3600000, d = Math.floor((Date.now() + JST) / DAY) * DAY - JST, get = async p => JSON.parse(await api('GET', p, undefined, tok)), w = {};
  const G = await get('/tk/gk/' + d + '.json'); if (!G) { console.log('今日の下剋上の軍がありません'); process.exit(0); }
  const b = (await get('/tk/b/' + G + '.json?orderBy="t"&startAt=' + d)) || {};
  const hit = Object.entries(b).find(([, e]) => e && e.g && String(e.m).includes('【下剋上】'));
  if (hit) { w['bp/' + G + '/' + hit[0]] = Object.assign({}, hit[1], { x: d + DAY }); console.log('ピン止め：' + G + '／' + hit[1].m); } else console.log('今日の下剋上の書きこみが見つかりません');
  if (Object.keys(w).length) await api('PATCH', '/tk.json', w, tok);
} else if (op === 'hv') {
  // 待ち時間が半分の時間（11/28）。q：軍（i）、h：今日の時刻 1600-2400。q に off で消す
  const HR = 3600000, DAY = 86400000, JST = 9 * HR, d = Math.floor((Date.now() + JST) / DAY) * DAY - JST, q = (process.argv[3] || '').trim(), [x, y] = (process.argv[4] || '').trim().split('-');
  if (q === 'off') { await api('PATCH', '/tk.json', { 's/hv': null }, tok); console.log('半分の時間を消しました'); process.exit(0); }
  const at = v => d + (+v.slice(0, 2)) * HR + (+v.slice(2)) * 60000;
  if (!/^[a-t]$/.test(q) || !/^\d{4}$/.test(x || '') || !/^\d{4}$/.test(y || '')) { console.log('q（i）と h（1600-2400）を確かめてください'); process.exit(1); }
  await api('PATCH', '/tk.json', { 's/hv': { f: q, a: at(x), b: at(y) }, 's/av': Date.now() }, tok);
  console.log('半分の時間：' + globalThis.TK_FNAME(q) + '軍　' + x + '〜' + y + '（今日）');
} else if (op === 'pinpost') {
  // 軍議にお知らせを書き、今日の24時までピン止めする（11/28）。q：軍議（all か軍の記号）、h：文
  const DAY = 86400000, JST = 9 * 3600000, d = Math.floor((Date.now() + JST) / DAY) * DAY - JST, room = (process.argv[3] || '').trim(), m = (process.argv[4] || '').trim(), now = Date.now();
  if (!/^(all|[a-t])$/.test(room) || !m) { console.log('q（軍議）と h（文）を確かめてください'); process.exit(1); }
  const id = 'gm' + now.toString(36) + 'p' + Math.random().toString(36).slice(2, 10);
  await api('PATCH', '/tk.json', { ['b/' + room + '/' + id]: { t: now, u: 'gm', n: 'なすP', m, g: true }, ['bp/' + room + '/' + id]: { t: now, u: 'gm', n: 'なすP', m, g: true, x: d + DAY } }, tok);
  console.log('書いてピン止めしました（24時まで）：' + room + '／' + m);
} else if (op === 'gkcheck') {
  // 下剋上が効いているかの確かめ（11/29）：今日の下剋上の軍と、早取りの時間に下剋上の間隔（自軍の番は2分未満・全軍の時間は5分未満）で取れた回数
  const HR = 3600000, DAY = 86400000, JST = 9 * HR, now = Date.now(), d = Math.floor((now + JST) / DAY) * DAY - JST, get = async p => JSON.parse(await api('GET', p, undefined, tok)), FN = globalThis.TK_FNAME;
  const [G, sd, s] = await Promise.all([get('/tk/gk/' + d + '.json'), get('/tk/schd/' + d + '.json'), get('/tk/s.json')]);
  console.log('今日の下剋上：' + (G ? FN(G) + '軍' : 'なし') + '／ 時間割：' + (sd && sd.h) + '／ r：' + (sd && sd.r === d ? 'OK' : String(sd && sd.r)) + '／ 半分の時間：' + JSON.stringify(s.hv || null));
  const lg = Object.values((await get('/tk/log.json?orderBy="t"&startAt=' + d)) || {}).filter(e => e && e.y === 't').sort((a, b) => a.t - b.t), last = {}, st = {};
  for (const e of lg) {
    const h = Math.floor((e.t - d) / HR), c = sd && sd.h ? sd.h[h] : '', kind = c === e.f ? '番' : c === '*' ? '全軍' : c === '!' ? '決戦' : '';
    if (kind && last[e.u] && last[e.u] >= d + h * HR) { const iv = e.t - last[e.u], k = e.f + kind, x = st[k] = st[k] || { n: 0, fast: 0, min: 1e12 }; x.n++; x.min = Math.min(x.min, iv); if ((kind === '全軍' && iv < 300000) || (kind !== '全軍' && iv < 120000)) x.fast++; }
    last[e.u] = e.t;
  }
  for (const [k, x] of Object.entries(st)) console.log(FN(k[0]) + '軍・' + k.slice(1) + 'の時間：続けて取った ' + x.n + '回／ふつうより短い間隔（下剋上の効果） ' + x.fast + '回／一番短い間隔 ' + Math.round(x.min / 1000) + '秒');
} else if (op === 'addslot') {
  // 早取りの番を足す（11/29）。q：軍（i）、h：明日の時刻（14,18 のように時。空なら一覧だけ）。ふだんの時間（'-'）で、決戦地のほうびのない時間だけ
  const HR = 3600000, DAY = 86400000, JST = 9 * HR, d = Math.floor((Date.now() + JST) / DAY) * DAY - JST + DAY, get = async p => JSON.parse(await api('GET', p, undefined, tok));
  const L = (process.argv[3] || '').trim(), hrs = (process.argv[4] || '').trim().split(',').filter(Boolean).map(Number), sd = await get('/tk/schd/' + d + '.json');
  if (!sd || !sd.h) { console.log('明日の時間割がまだありません'); process.exit(1); }
  const xs = sd.x || {}, h = sd.h.split('');
  console.log('明日の時間割：' + sd.h + '　ふだんの時間：' + h.map((c, i) => c === '-' && !xs[i] ? i : null).filter(v => v !== null).join(','));
  if (!/^[a-t]$/.test(L) || !hrs.length) process.exit(0);
  const w = {};
  for (const k of hrs) { if (h[k] !== '-' || xs[k]) { console.log(k + '時はふだんの時間ではないので飛ばします'); continue; } h[k] = L; w['sch/' + (d + k * HR)] = { a: d + k * HR, f: L }; }
  w['schd/' + d + '/h'] = h.join(''); await api('PATCH', '/tk.json', w, tok);
  console.log('明日の時間割：' + sd.h + ' → ' + h.join(''));
} else if (op === 'unban') {
  // 止めを外す（11/26）：名前 q（ぴったり同じ名前）・本拠 h で探して、止め済みの人だけ外す。外した人は「止めない人」（banok）に入れ、見回りがまた止めないようにする
  const q = (process.argv[3] || '').trim(), h = (process.argv[4] || '').trim(); if (!q) { console.log('q に名前を入れてください'); process.exit(1); }
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)) || {};
  const [u, ban] = await Promise.all([get('/tk/u.json'), get('/tk/ban.json')]), w = {};
  for (const [id, x] of Object.entries(u)) if (x && x.n === q && (!h || x.h === h) && ban[id]) { w['ban/' + id] = null; w['banok/' + id] = true; console.log('止めを外す：' + x.n + '（本拠 ' + x.h + '・陣営 ' + x.f + '）' + id); }
  if (Object.keys(w).length) { await api('PATCH', '/tk.json', w, tok); console.log('外しました：' + Object.keys(w).length / 2 + '人（見回りの「止めない人」にも入れました）'); } else console.log('その名前で止められている人はいませんでした');
} else if (op === 'multi') {
  await multiCheck((process.argv[3] || '').trim() === 'go');
} else if (op === 'kessen') {
  // 明日の決戦地を、いまの地図で選びなおす（q に today と入れると今日の分。11/26）
  const DAY = 86400000, JST = 9 * 3600000, d = Math.floor((Date.now() + JST) / DAY) * DAY - JST;
  await pickKessen((process.argv[3] || '').trim() === 'today' ? d : d + DAY, true);
} else if (op === 'kiadd') {
  // 奇襲を1回足す（11/26）。q：日本時間の時刻（1300）、h：仕掛ける軍と仕掛けられる軍（n>g）。今日の追加の枠（9番）に入れる
  const HR = 3600000, DAY = 86400000, JST = 9 * HR, d = Math.floor((Date.now() + JST) / DAY) * DAY - JST, q = (process.argv[3] || '').trim(), [pr, sl] = (process.argv[4] || '').trim().split('@'), [f, g] = pr.split('>'), slot = sl === '10' ? '10' : '9';   // h：n>g（9番）か n>g@10（10番）
  const a = d + (+q.slice(0, 2)) * HR + (+q.slice(2)) * 60000, FN = globalThis.TK_FNAME;
  if (!/^\d{4}$/.test(q) || !/^[a-t]$/.test(f) || !/^[a-t]$/.test(g) || f === g) { console.log('q（1300）と h（n>g）を確かめてください'); process.exit(1); }
  await api('PATCH', '/tk.json', { ['ki/' + a]: { a, f, g }, ['kid/' + d + '/' + slot]: { a, f, g, k: String(a) } }, tok);
  console.log('奇襲を足しました：' + q.slice(0, 2) + ':' + q.slice(2) + ' ' + FN(f) + '→' + FN(g));
} else if (op === 'kiunpost') {
  // 前もって軍議に書いた奇襲のお知らせ（番号が ki で始まるもの）を消す（11/26）
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)), w = {};
  for (const room of 'abcdefghijklmnopqrst') { const v = (await get('/tk/b/' + room + '.json?shallow=true')) || {}; for (const i of Object.keys(v)) if (/^ki[0-9]{13}[a-t]$/.test(i)) w['b/' + room + '/' + i] = null; else if (/^ki/.test(i)) console.log('ki で始まるが形のちがう番号：' + room + ' ' + i); }
  if (Object.keys(w).length) await api('PATCH', '/tk.json', w, tok); console.log('奇襲のお知らせを消しました：' + Object.keys(w).length + '件');
} else if (op === 'kipost') {
  // 今日の奇襲のお知らせを、その2軍の軍議に書く（まだ書いていない回だけ。11/26 の作りなおし）
  const HR = 3600000, DAY = 86400000, JST = 9 * HR, now = Date.now(), d = Math.floor((now + JST) / DAY) * DAY - JST, get = async p => JSON.parse(await api('GET', p, undefined, tok));
  const kd = Object.values((await get('/tk/kid/' + d + '.json')) || {}).filter(Boolean), w = {};
  for (const v of kd) { const ex = (await get('/tk/b/' + v.f + '/ki' + v.a + v.f + '.json')); if (!ex) Object.assign(w, kishuPosts(v.a, v.f, v.g)); }
  if (Object.keys(w).length) await api('PATCH', '/tk.json', w, tok); console.log('奇襲のお知らせを書きました：' + Object.keys(w).length + '件');
} else if (op === 'kicheck') {
  // 奇襲の確かめ（11/26）：今日の予定と、奇襲中に1分台で相手のマスを取った回数
  const HR = 3600000, DAY = 86400000, JST = 9 * HR, now = Date.now(), d = Math.floor((now + JST) / DAY) * DAY - JST, get = async p => JSON.parse(await api('GET', p, undefined, tok)), FN = globalThis.TK_FNAME;
  const kd = Object.fromEntries(Object.entries((await get('/tk/kid/' + d + '.json')) || {}).filter(([, v]) => v)); console.log('今日の奇襲：' + Object.entries(kd).map(([b, v]) => b + ' ' + new Date(v.a + JST).toISOString().slice(11, 16) + ' ' + FN(v.f) + '→' + FN(v.g) + '（ki ' + (v.k) + '）').join('、'));
  const lg = Object.values((await get('/tk/log.json?orderBy="t"&startAt=' + (now - 3 * HR))) || {}).filter(e => e && e.y === 't').sort((a, b) => a.t - b.t);
  for (const v of Object.values(kd)) { if (v.a > now) continue; const inK = lg.filter(e => e.t >= v.a && e.t < v.a + 1800000), hit = inK.filter(e => e.f === v.f && e.p === v.g);
    const last = {}; let fast = 0; for (const e of inK) { if (last[e.u] && e.t - last[e.u] < 110000 && e.f === v.f && e.p === v.g) fast++; last[e.u] = e.t; }
    console.log(new Date(v.a + JST).toISOString().slice(11, 16) + '：奇襲中に' + FN(v.f) + '軍が' + FN(v.g) + '軍のマスを取った ' + hit.length + '回（うち2分未満の間隔 ' + fast + '回）／ 奇襲中の全部の取りあい ' + inK.length + '回'); }
  const ki = await get('/tk/ki.json?shallow=true'); console.log('決まり用の奇襲データ：' + Object.keys(ki || {}).length + '件');
} else if (op === 'nrclear') {
  // 狼煙をいったん止める（11/26）：予定（nr・nrd）と、全体の掲示板の狼煙のお知らせを消す
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)), w = { nr: null, nrd: null };
  const b = (await get('/tk/b/all.json?orderBy="t"&limitToLast=200')) || {}; for (const [i, e] of Object.entries(b)) if (e && e.g && String(e.m).includes('【狼煙】')) w['b/all/' + i] = null;
  await api('PATCH', '/tk.json', w, tok); console.log('狼煙を止めました（消した書きこみ：' + (Object.keys(w).length - 2) + '件）');
} else if (op === 'noroshi') {
  await ensureNoroshi(true);
} else if (op === 'pvdata') {
  // PV用：今までのマスの動き（1時間ごと）を書き出すだけ（保存しない）
  await buildReplay(JSON.parse(await api('GET', '/tk/s.json', undefined, tok)), true);
} else if (op === 'replay') {
  // エンドロールの元を、いまの記録で作る（試し・作りなおし）
  await buildReplay(JSON.parse(await api('GET', '/tk/s.json', undefined, tok)));
} else if (op === 'pins') {
  // ピン止めを「一番槍」と「天下統一の決まり」だけにする（早取りの時間割は画面が自動で一番上に出す。11/25）
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)), s = await get('/tk/s.json'), FN = globalThis.TK_FNAME, w = {}, now = Date.now();
  for (const room of ['all', ...'abcdefghijklmnopqrst']) { const v = (await get('/tk/bp/' + room + '.json')) || {}; for (const [i, e] of Object.entries(v)) if (!(e && e.x && e.x > now)) w['bp/' + room + '/' + i] = null; }   // 期限つきのピン（下剋上など）は、期限まで残す（11/27）
  for (const room of pinRooms(s)) {
    w['bp/' + room + '/rule4000'] = { t: now, n: 'なすP', m: RULE4000, g: true };
    if (s.ich && s.ich.u) w['bp/' + room + '/ich' + s.ich.d] = { t: now + 1, n: 'なすP', m: `お知らせ：きのうの一番槍は「${s.ich.n}」（${FN(s.ich.f)}軍）！ 1日で${s.ich.c}マスを取った。本日一日、名前に「一番槍」がつく。`, g: true };
  }
  if (s.end && s.end.k === 'half') w['s/end'] = null;
  w['s/av'] = now;   // 開いている画面を新しい版に読みなおさせる
  await api('PATCH', '/tk.json', w, tok); console.log('ピン止めをそろえました：' + pinRooms(s).join(','));
} else if (op === 'bots') {
  // Bot らしい人を探す（11/18）。q：何点以上を対象にするか（ふだん 3）。h に go と入れたときだけ、止めて取ったマスも戻す
  //  見るところ：①決まりの最短の間隔ぴったりで取りつづける ②眠らない（24時間のうち20時間以上で取っている） ③間隔のばらつきが小さすぎる（機械のように一定）
  //             ④同じ名前・似た名前の人が短い間にたくさん仕官 ⑤仕官してちょうど1時間で最初の1マス
  const lim = +(process.argv[3] || '') || 3, go = (process.argv[4] || '').trim() === 'go';
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)) || {};
  const [u, ban0, logo, schd] = await Promise.all([get('/tk/u.json'), get('/tk/ban.json'), get('/tk/log.json'), get('/tk/schd.json')]);
  const HR = 3600000, DAYM = 86400000, JST = 9 * HR, day = t => Math.floor((t + JST) / DAYM) * DAYM - JST;
  const need = e => { const d = day(e.t), h = schd[d] && schd[d].h; const L = h ? h[Math.floor((e.t - d) / HR)] : ''; return L === e.f ? 120000 : L === '*' ? 300000 : HR; };
  const by = {}; for (const e of Object.values(logo)) if (e && e.y === 't' && e.u) (by[e.u] = by[e.u] || []).push(e);
  const nameCnt = {}; for (const x of Object.values(u)) if (x && x.n) { const k = String(x.n).replace(/[0-9０-９_\-ー]+$/, ''); nameCnt[k] = (nameCnt[k] || 0) + 1; }
  const res = [];
  for (const [id, list] of Object.entries(by)) {
    if (ban0[id]) continue; const x = u[id] || {}; list.sort((a, b) => a.t - b.t);
    const n = list.length; let tight = 0, ivs = []; const hrs = new Set();
    for (let i = 0; i < n; i++) { hrs.add(Math.floor((list[i].t - day(list[i].t)) / HR) + ':' + day(list[i].t));
      if (i) { const iv = list[i].t - list[i - 1].t, nd = need(list[i]); ivs.push(iv); if (iv >= nd && iv <= nd + 60000) tight++; } }
    // 24時間の窓で、何時間に取っているか（いちばん多い窓）
    let wake = 0; for (let i = 0; i < n; i++) { const hs = new Set(); for (let j = i; j < n && list[j].t - list[i].t < DAYM; j++) hs.add(Math.floor(list[j].t / HR)); wake = Math.max(wake, hs.size); }
    const nm = ivs.filter(v => v >= HR && v < HR + 600000); const mean = nm.reduce((a, b) => a + b, 0) / (nm.length || 1);
    const sd = Math.sqrt(nm.reduce((a, b) => a + (b - mean) ** 2, 0) / (nm.length || 1));
    const nk = String(x.n || '').replace(/[0-9０-９_\-ー]+$/, '');
    let sc = 0, why = [];
    if (ivs.length >= 8 && tight / ivs.length >= 0.85) { sc += 2; why.push('最短ぴったり' + tight + '/' + ivs.length); }
    if (wake >= 20) { sc += 2; why.push('24時間で' + wake + '時間'); } else if (wake >= 17) { sc += 1; why.push('24時間で' + wake + '時間'); }
    if (nm.length >= 6 && sd < 8000) { sc += 2; why.push('間隔のぶれ' + (sd / 1000).toFixed(1) + '秒'); }
    if (nk && nameCnt[nk] >= 5) { sc += 1; why.push('同じ名前' + nameCnt[nk] + '人'); }
    if (x.j && list[0] && list[0].t - x.j >= HR && list[0].t - x.j < HR + 20000) { sc += 1; why.push('仕官ちょうど1時間で最初'); }
    if (sc >= 1) res.push({ id, n: x.n, f: x.f, take: n, sc, why: why.join('・') });
  }
  res.sort((a, b) => b.sc - a.sc || b.take - a.take);
  console.log('調べた人（マスを取ったことがある人）：' + Object.keys(by).length + '人');
  console.log(lim + '点以上：' + res.filter(r => r.sc >= lim).length + '人');
  for (const r of res.slice(0, 80)) console.log('  ' + r.sc + '点　' + r.id + '　' + r.n + '（' + r.f + '）　取った' + r.take + '回　' + r.why);
  if (go) {
    const ids = new Set(res.filter(r => r.sc >= lim).map(r => r.id)), w = {};
    for (const id of ids) w['ban/' + id] = true;
    if (ids.size) await api('PATCH', '/tk.json', w, tok);
    console.log('止めました：' + ids.size + '人');
    const ban = Object.assign({}, ban0); for (const id of ids) ban[id] = true;
    await revertIds(new Set(ids), u, ban, logo, await get('/tk/c.json'));
  }
} else if (op === 'fac') {
  // 陣営の家臣を調べる（11/18）。q：陣営の記号（毛利＝g）
  const L = (process.argv[3] || '').trim();
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)) || {};
  const [u, ban, logo, on] = await Promise.all([get('/tk/u.json'), get('/tk/ban.json'), get('/tk/log.json'), get('/tk/on.json')]);
  const takes = {}; for (const e of Object.values(logo)) if (e && e.y === 't' && e.u) takes[e.u] = (takes[e.u] || 0) + 1;
  const all = Object.entries(u).filter(([id, x]) => x && x.f);
  const cnt = {}; for (const [id, x] of all) if (!ban[id]) cnt[x.f] = (cnt[x.f] || 0) + 1;
  console.log('陣営ごとの家臣（止めた人をのぞく）：' + JSON.stringify(Object.entries(cnt).sort((a, b) => b[1] - a[1])));
  const mem = all.filter(([id, x]) => x.f === L);
  const jst = t => t ? new Date(t + 9 * 3600000).toISOString().slice(5, 16).replace('T', ' ') : '—';
  console.log(L + ' の家臣：' + mem.length + '人（止めた人 ' + mem.filter(([id]) => ban[id]).length + '人）／ 1マスも取っていない人 ' + mem.filter(([id]) => !takes[id]).length + '人 ／ 本拠が別の陣営（寝返ってきた）' + mem.filter(([id, x]) => x.h !== L).length + '人');
  const hist = {}; for (const [id, x] of mem) { const k = jst(x.j).slice(0, 11) + '0'; hist[k] = (hist[k] || 0) + 1; }
  console.log('仕官した時刻（10分ごと）：'); for (const [k, v] of Object.entries(hist).sort()) console.log('  ' + k + '  ' + '■'.repeat(Math.min(v, 60)) + ' ' + v);
  const nm = {}; for (const [id, x] of mem) nm[x.n] = (nm[x.n] || 0) + 1;
  console.log('名前（多い順）：' + JSON.stringify(Object.entries(nm).sort((a, b) => b[1] - a[1]).slice(0, 40)));
  for (const [id, x] of mem.sort((a, b) => (a[1].j || 0) - (b[1].j || 0))) console.log('  ' + jst(x.j) + '　' + id + '　' + x.n + '　本拠' + x.h + '　取った' + (takes[id] || 0) + '回　最後に取った' + jst(x.t) + (x.r ? '　寝返り' : '') + (ban[id] ? '　止め済み' : '') + (on[id] ? '　いま開いている' : ''));
} else if (op === 'rice') {
  // 領内の米俵を、いますぐ蔵に入れる（毎日の処理と同じ）
  const DAY = 86400000, JST = 9 * 3600000; await sweepRice(Math.floor((Date.now() + JST) / DAY) * DAY - JST);
} else if (op === 'status') {
  // いまの戦況を書き出す（投稿用の画像を作るため、11/19）
  const HR = 3600000, DAY = 86400000, JST = 9 * HR, now = Date.now(), d = Math.floor((now + JST) / DAY) * DAY - JST;
  const get = async p => JSON.parse(await api('GET', p, undefined, tok));
  const [s, c, td, yd, kz, rice, rg, ban] = await Promise.all([get('/tk/s.json'), get('/tk/c.json'), get('/tk/schd/' + d + '.json'), get('/tk/schd/' + (d - DAY) + '.json'), get('/tk/kz/' + (d - DAY) + '.json'), get('/tk/rice/' + d + '.json'), get('/tk/rg/' + d + '.json?shallow=true'), get('/tk/ban.json?shallow=true')]);
  const cells = Array.isArray(c) ? c : Object.assign([], c);
  const out = { now, d, n: s.n, m: s.m, ich: s.ich || null, end: s.end || null, today: td ? { h: td.h, k: td.k, x: td.x || null } : null, yk: yd ? yd.k : null, kz, rice, rgTaken: Object.keys(rg || {}).length, ban: Object.keys(ban || {}).length, gk: await get('/tk/gk/' + d + '.json') };   // gk：今日の下剋上の軍
  console.log('STATUS ' + JSON.stringify(out));
  console.log('CELLS ' + cells.map(x => x || 'w').join(''));
} else { console.log('op は stop / open / reset / launch / find / ban / revert / quick / sched / bots / fac / daily のどれかにしてください'); process.exit(1); }

// 領内の米俵（11/23）：いま色のついたマスにある、まだだれも取っていない今日の米俵を、その陣営の蔵に入れる（その陣営のだれも開いていないときのため）
async function sweepRice(d) {
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)) || {};
  const [rc, rg, c] = await Promise.all([get('/tk/rc/' + d + '.json'), get('/tk/rg/' + d + '.json'), get('/tk/c.json')]);
  const w = {}, cnt = {}, now = Date.now();
  for (const i of Object.keys(rc)) { const L = c[i]; if (rg[i] || !L || L === 'w') continue; w['rg/' + d + '/' + i] = { f: L, t: now }; cnt[L] = (cnt[L] || 0) + 1; }
  for (const [L, n] of Object.entries(cnt)) w['rice/' + d + '/' + L] = { '.sv': { increment: n } };
  if (Object.keys(w).length) await api('PATCH', '/tk.json', w, tok);
  console.log('領内の米俵を蔵に入れた：' + JSON.stringify(cnt) + '（まだ白いマスにある米俵：' + Object.keys(rc).filter(i => !rg[i] && !w['rg/' + d + '/' + i]).length + '俵）');
}
// 決戦地のほうびの1時間を決める。h：今日の時間割（24文字）、L：ほうびの陣営、cur：いまの時（0〜23）。まだ始まっていない時間から選ぶ。なければ -1
export function pickBonusHour(h, L, cur) {
  const i = h.indexOf(L), free = k => k > cur && k < 24 && h[k] !== L;
  for (const k of [i + 1, i - 1]) if (k >= 0 && free(k)) return k;
  for (let k = cur + 1; k < 24; k++) if (free(k) && h[k] !== '*') return k;
  for (let k = cur + 1; k < 24; k++) if (free(k)) return k;
  return -1;
}
// 時間割・米俵・決戦地を、今日から 11/30 まで作る（まだない日・足りない日だけ。すでに見えている日の時間割は変えない）
async function ensureSched(redo) {
  const HR = 3600000, DAY = 86400000, JST = 9 * HR, END = Date.UTC(2026, 10, 30, 14, 59, 59, 999);
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)) || {};
  const have = await get('/tk/schd.json'), now = Date.now();
  // 三つ巴（11/24）：s/mg があれば、早取りは軍ごとに1日2時間（ほかの時間は '-'＝ふだん）。米俵は20俵
  const mg = await get('/tk/s/mg.json'), ARM = Object.keys(mg).length ? 'abcdefghijklmnopqrst'.split('').filter(L => mg[L] === L) : null, RICE = ARM ? 20 : 40;
  const d0 = Math.floor((now + JST) / DAY) * DAY - JST, FAST = [0, 6, 12, 18];
  const slots = [...Array(24).keys()].filter(i => !FAST.includes(i));
  const castle = new Set(Object.values(MAP.castle)), LMS = MAP.lm.filter(l => l.id !== 'azuchi').map(l => l.id);
  let prev = have[d0 - DAY] ? have[d0 - DAY].h : null, prevK = have[d0 - DAY] ? have[d0 - DAY].k : null;
  const w = {}, made = [];
  for (let d = d0; d <= END; d += DAY) {
    const old = have[d]; let h = old && old.h;
    const keep = old && !(redo && d > now);
    if (!keep) {
      for (let tries = 0; tries < 5000; tries++) {   // くじ。前の日と同じ時間に同じ陣営が来ないようにする
        const L = ARM ? [...ARM, ...ARM, ...Array(slots.length - 2 * ARM.length).fill('-')] : 'abcdefghijklmnopqrst'.split(''); for (let i = L.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [L[i], L[j]] = [L[j], L[i]]; }
        const a = Array(24).fill('*'); slots.forEach((i, k) => a[i] = L[k]);
        if (ARM && ARM.some(A => { const ix = a.flatMap((x, i) => x === A ? [i] : []); return ix[1] - ix[0] < 3; })) continue;   // 同じ軍の2回は、3時間以上あける
        if (!prev || a.every((x, i) => x === '*' || x === '-' || prev[i] !== x)) { h = a.join(''); break; }
      }
      w['schd/' + d + '/r'] = d; w['schd/' + d + '/h'] = h; for (let i = 0; i < 24; i++) w['sch/' + (d + i * HR)] = { a: d + i * HR, f: h[i] };
    }
    if (!(old && old.k && old.rc) || (redo && d > now)) {   // 米俵と決戦地（11/18 から）。redo のときは、まだ来ていない日も作りなおす
      let k; do { k = LMS[Math.floor(Math.random() * LMS.length)]; } while (k === prevK && LMS.length > 1);
      const rc = new Set(); while (rc.size < RICE) { const i = Math.floor(Math.random() * MAP.n); if (!castle.has(i)) rc.add(i); }
      w['schd/' + d + '/k'] = k; w['schd/' + d + '/rc'] = [...rc].join(',');
      w['rc/' + d] = Object.fromEntries([...rc].map(i => [i, true]));
      w['rice/' + d] = Object.fromEntries('abcdefghijklmnopqrst'.split('').map(L => [L, 0]));
      made.push(new Date(d + JST).toISOString().slice(5, 10) + ' ' + h + ' 決戦地 ' + k + (keep ? '（時間割はそのまま）' : ''));
      prevK = k;
    } else prevK = old.k;
    prev = h;
  }
  if (Object.keys(w).length) await api('PATCH', '/tk.json', w, tok);
  console.log('作った・足した日：' + made.length + '日'); for (const m of made) console.log('  ' + m);
}

async function revertIds(ids, u, ban, logo, c0) {
  const c = Array.isArray(c0) ? c0.slice() : Object.assign([], c0);
  const byCell = {};
  for (const e of Object.values(logo).filter(e => e && e.y === 't' && e.c != null).sort((a, b) => a.t - b.t)) (byCell[+e.c] = byCell[+e.c] || []).push(e);
  const w = {}, moved = {}; let n = 0, skip = 0;
  for (const [cell, list] of Object.entries(byCell)) {
    let k = list.length - 1; if (!ids.has(list[k].u)) continue;
    if (c[cell] !== list[k].f) { skip++; continue; }   // 記録といまの持ち主が合わないマスはさわらない
    while (k > 0 && ids.has(list[k - 1].u)) k--;
    const back = list[k].p || 'w';
    w['c/' + cell] = back; w['ct/' + cell] = null; c[cell] = back; n++;
    const key = list[list.length - 1].f + '→' + back; moved[key] = (moved[key] || 0) + 1;
  }
  const cnt = {}; for (const x of c) if (x) cnt[x] = (cnt[x] || 0) + 1;
  for (const L of ['w', ...'abcdefghijklmnopqrst']) w['s/n/' + L] = cnt[L] || 0;
  const mem = {}; for (const [id, x] of Object.entries(u)) if (x && x.f && !ban[id]) mem[x.f] = (mem[x.f] || 0) + 1;
  for (const L of 'abcdefghijklmnopqrst') w['s/m/' + L] = mem[L] || 0;
  w['s/ver'] = Date.now();   // みんなのスマホに残った古い地図を読みなおさせる
  await api('PATCH', '/tk.json', w, tok);
  console.log('戻したマス：' + n + '（記録と合わずさわらなかったマス：' + skip + '）');
  for (const [k2, v] of Object.entries(moved).sort((a, b) => b[1] - a[1])) console.log('  ' + k2 + '：' + v);
  console.log('勢力の数：' + JSON.stringify(cnt));
  console.log('家臣の数（止めた人をのぞく）：' + JSON.stringify(mem));
}

// ピン止めを置く板：全体と、軍の軍議（三つ巴のあと）
// 終戦のピン（11/30）：天下を取った軍（4000マス → 安土城を全部 → 安土城のマスが一番多い軍 → 並んだら天下太平）と、軍議が閉じる時刻。ほかのピンは全部消す
async function endPins() {
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)), FN = globalThis.TK_FNAME, now = Date.now();
  const [s, c0] = await Promise.all([get('/tk/s.json'), get('/tk/c.json')]), cur = Array.isArray(c0) ? c0 : Object.assign([], c0);
  let win = s.end && s.end.k !== 'half' ? s.end.f : '', how = s.end && s.end.k === 'gm' ? 'most' : 'day';
  const az = MAP.lm.find(l => l.id === 'azuchi');
  if (!win && az) { const o = cur[az.c[0]]; if (o && o !== 'w' && az.c.every(i => cur[i] === o)) { win = o; how = 'all'; } }
  if (!win && az) { const cnt = {}; for (const i of az.c) { const L = cur[i]; if (L && L !== 'w') cnt[L] = (cnt[L] || 0) + 1; } const top = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]); if (top[0] && !(top[1] && cnt[top[1]] === cnt[top[0]])) { win = top[0]; how = 'most'; } }
  const m1 = !win ? '【天下太平】11月30日23時59分、どの軍も安土城を押さえきれず、天下は太平となった。15日間の国盗り、これにて終戦。遊んでくれて、ありがとう！'
    : how === 'day' ? `【天下統一】${FN(win)}軍が4000マスを治め、天下統一を果たした！ 15日間の国盗り、これにて終戦。遊んでくれて、ありがとう！`
    : how === 'all' ? `【天下人】11月30日23時59分、安土城を押さえた${FN(win)}軍が天下人となった！ 15日間の国盗り、これにて終戦。遊んでくれて、ありがとう！`
    : `【天下人】11月30日23時59分、安土城のマスを最も多く押さえた${FN(win)}軍が天下人となった！ 15日間の国盗り、これにて終戦。遊んでくれて、ありがとう！`;
  const m2 = '【お知らせ】軍議（この掲示板）は12月1日23時59分に閉じる。それまでは書きこめる。閉じたあとも、読むことはできる。';
  const w = {};
  for (const room of ['all', ...'abcdefghijklmnopqrst']) { const v = (await get('/tk/bp/' + room + '.json?shallow=true')) || {}; for (const i of Object.keys(v)) w['bp/' + room + '/' + i] = null; }
  for (const room of pinRooms(s)) { w['bp/' + room + '/end1'] = { t: now + 2, u: 'gm', n: 'なすP', m: m1, g: true }; w['bp/' + room + '/end2'] = { t: now + 1, u: 'gm', n: 'なすP', m: m2, g: true }; }
  w['b/all/gm' + now.toString(36) + 'end'] = { t: now, u: 'gm', n: 'なすP', m: m1, g: true };
  w['s/epin'] = now;
  await api('PATCH', '/tk.json', w, tok); console.log('終戦のピン：' + m1 + '／' + m2 + '（' + pinRooms(s).join(',') + '）');
}
function pinRooms(s) { const mg = (s && s.mg) || null; return ['all', ...(mg ? 'abcdefghijklmnopqrst'.split('').filter(L => mg[L] === L) : [])]; }

// エンドロールの元（11/25）：開戦から終わりまでの地図の移り変わりを1時間ごとのコマにし、マスを多く取った人と合わせて rp に置く
//  コマ：前のコマから変わったマスだけを「マス番号（36進3けた）＋持ち主1文字」で並べる。三つ巴の切りかえ（mt）は控え（tkbak）の地図を軍にまとめて入れる
async function buildReplay(s, dump) {   // dump：保存せずに書き出すだけ（PV用、11/30）
  const HR = 3600000, get = async p => JSON.parse(await api('GET', p, undefined, tok));
  const [lg0, c0, ban, u] = await Promise.all([get('/tk/log.json'), get('/tk/c.json'), get('/tk/ban.json'), get('/tk/u.json')]);
  const lg = Object.values(lg0 || {}).filter(e => e && e.y === 't' && e.c != null && typeof e.t === 'number').sort((a, b) => a.t - b.t);
  const cur = Array.isArray(c0) ? c0 : Object.assign([], c0), N = MAP.n;
  const endT = s.end && s.end.k !== 'half' ? Math.max(s.end.t, ...(lg.length ? [] : [0])) : Math.min(Date.now(), Date.UTC(2026, 10, 30, 14, 59, 59, 999));
  const t0 = Math.floor((lg.length ? lg[0].t : endT) / HR) * HR, nF = Math.max(1, Math.ceil((endT - t0) / HR));
  let bak = null; if (s.mt) bak = await get('/tk/tkbak/' + s.mt + '/c.json');
  const st = MAP.own.split(''), prev = st.slice(), frames = []; let k = 0, mi = -1;
  const snap = () => { let o = ''; for (let i = 0; i < N; i++) if (st[i] !== prev[i]) { o += i.toString(36).padStart(3, '0') + st[i]; prev[i] = st[i]; } frames.push(o); };
  for (let f = 0; f < nF; f++) {
    const e1 = t0 + (f + 1) * HR;
    while (k < lg.length && lg[k].t < e1) {
      if (s.mt && mi < 0 && lg[k].t >= s.mt) break;
      st[+lg[k].c] = lg[k].f; k++;
    }
    if (s.mt && mi < 0 && s.mt < e1) {   // 三つ巴の切りかえ
      if (bak) for (let i = 0; i < N; i++) { const L = bak[i] || MAP.own[i]; st[i] = L === 'w' ? 'w' : (s.mg[L] || L); }
      else for (let i = 0; i < N; i++) if (st[i] !== 'w') st[i] = s.mg[st[i]] || st[i];
      mi = f;
      while (k < lg.length && lg[k].t < e1) { st[+lg[k].c] = lg[k].f; k++; }
    }
    if (f === nF - 1) for (let i = 0; i < N; i++) st[i] = cur[i] || MAP.own[i];   // 最後のコマは、いまの地図にそろえる（止めた人のマスを戻した分など）
    snap();
  }
  const cnt = {}; for (const e of lg) if (e.u && !(ban && ban[e.u])) cnt[e.u] = (cnt[e.u] || 0) + 1;
  const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([id, n]) => { const x = (u && u[id]) || {}; const e = lg.find(z => z.u === id) || {}; return [x.n || e.n || '?', x.h || e.h || '', x.f || e.f || '', n]; });
  // 天下人予想（11/26〜）：天下人を当てた人（早く予想した順に50人）と人数。天下人は、天下統一ならその軍、終戦なら安土城を押さえた軍、いなければマスのいちばん多い軍
  let win = s.end && s.end.k !== 'half' ? s.end.f : '';
  if (!win) { const az = MAP.lm.find(l => l.id === 'azuchi'), o = az ? cur[az.c[0]] : ''; if (az && o && o !== 'w' && az.c.every(i => cur[i] === o)) win = o; }
  if (!win) { const az = MAP.lm.find(l => l.id === 'azuchi'), c = {}; if (az) for (const i of az.c) { const L = cur[i]; if (L && L !== 'w') c[L] = (c[L] || 0) + 1; } const top = Object.keys(c).sort((a, b) => c[b] - c[a]); win = top[0] && !(top[1] && c[top[1]] === c[top[0]]) ? top[0] : ''; }   // 裏の決まり（11/27）：安土城のマスが一番多い軍。同じ数なら天下太平（天下人なし。予想の当たりもなし）
  const pr = (await get('/tk/pred.json')) || {}, hit = Object.values(pr).filter(x => x && x.f === win).sort((a, b) => a.t - b.t);
  const pred = { w: win, n: hit.length, all: Object.keys(pr).length, names: hit.slice(0, 50).map(x => [x.n, x.h]) };
  const rp = { t0, hr: HR, nf: nF, mi, f: frames.join('|'), top, pred, at: Date.now(), ver: 1 };
  if (dump) { console.log('RPJSON ' + JSON.stringify({ t0, hr: HR, nf: nF, mi, f: rp.f, n: s.n, top: top.slice(0, 3), pn: pred.n, pall: pred.all })); return; }
  await api('PUT', '/tk/rp.json', rp, tok);
  console.log('エンドロールの元を作りました：' + nF + 'コマ（' + new Date(t0 + 9 * HR).toISOString().slice(0, 16) + '〜）・三つ巴は' + mi + 'コマ目・' + rp.f.length + '文字・上位' + top.length + '人（1位 ' + (top[0] || []).join(' ') + '）');
}

// 狼煙（11/26から、毎日3回×3か国）：1日を8時間ずつ3つに分け、それぞれのランダムな時刻に、3つの国で同時に30分。今日の分がまだなければ作る（今日の途中なら、いまから1時間後より後の回だけ）
//  国は、2つ以上の軍が入りまじる国から、その日まだ選んでいない国を選ぶ
async function ensureNoroshi(force) {
  const HR = 3600000, MIN = 60000, DAY = 86400000, JST = 9 * HR, now = Date.now(), d = Math.floor((now + JST) / DAY) * DAY - JST, END = Date.UTC(2026, 10, 30, 14, 59, 59, 999);
  const get = async p => JSON.parse(await api('GET', p, undefined, tok));
  if (now > END) return; const have = (await get('/tk/nrd/' + d + '.json')) || {};
  if (Object.keys(have).length && !force) { console.log('今日の狼煙：もう決まっています（' + Object.keys(have).length + '回）'); return; }
  const c0 = await get('/tk/c.json'), c = Array.isArray(c0) ? c0 : Object.assign([], c0), castle = new Set(Object.values(MAP.castle));
  const byP = {}; for (let i = 0; i < MAP.n; i++) { if (castle.has(i)) continue; const p = MAP.prov[i]; (byP[p] = byP[p] || []).push(i); }
  const mixed = Object.keys(byP).filter(p => { const own = new Set(byP[p].map(i => c[i] || MAP.own[i]).filter(L => L !== 'w')); return own.size >= 2 && byP[p].length >= 15; });
  let pool = (mixed.length >= 9 ? mixed : Object.keys(byP).filter(p => byP[p].length >= 15)).slice();
  for (const v of Object.values(have)) pool = pool.filter(p => !(v.p || []).includes(+p));
  const nm = p => { const pv = MAP.provs[p]; return Array.isArray(pv) ? pv[0] : pv; }, w = {}, out = [];
  for (let b = 0; b < 3; b++) {
    if (have[b] && have[b].a <= now) continue;   // もう上がった回はそのまま
    const lo = Math.max(d + b * 8 * HR, Math.ceil((now + HR) / (5 * MIN)) * 5 * MIN), hi = d + (b + 1) * 8 * HR - 30 * MIN; if (lo > hi) continue;
    const a = lo + Math.floor(Math.random() * ((hi - lo) / (5 * MIN) + 1)) * 5 * MIN, ps = [], cells = {};
    for (let k = 0; k < 3 && pool.length; k++) { const p = +pool.splice(Math.floor(Math.random() * pool.length), 1)[0]; ps.push(p); for (const i of byP[p]) cells[i] = true; }
    if (!ps.length) break;
    w['nr/' + a] = { a, p: ps, c: cells }; w['nrd/' + d + '/' + b] = { a, p: ps, k: String(a) };
    out.push(new Date(a + JST).toISOString().slice(11, 16) + ' ' + ps.map(nm).join('・'));
  }
  if (Object.keys(w).length) await api('PATCH', '/tk.json', w, tok);
  console.log('今日の狼煙：' + (out.length ? out.join('、') : 'なし'));
}

// 奇襲（11/26から、毎日9回）：1日を160分ずつ9つに分け、それぞれのランダムな時刻に30分。仕掛ける軍と仕掛けられる軍はランダム（前の回と同じ組み合わせは続けない）
//  今日の分がまだなければ作る（今日の途中なら、いまから20分後より後の回だけ）。お知らせは遊ぶ画面が、始まった時刻にその2軍の軍議に出す
async function ensureKishu(force) {
  const HR = 3600000, MIN = 60000, DAY = 86400000, JST = 9 * HR, BAND = 160 * MIN, now = Date.now(), d = Math.floor((now + JST) / DAY) * DAY - JST, END = Date.UTC(2026, 10, 30, 14, 59, 59, 999);
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)), FN = globalThis.TK_FNAME;
  if (now > END) return; const [have0, s, sd] = await Promise.all([get('/tk/kid/' + d + '.json'), get('/tk/s.json'), get('/tk/schd/' + d + '.json')]), have = have0 || {};
  // 11/29 なすP：早取りの時間（番・全軍・決戦・決戦地のほうびの1時間）と奇襲の30分は重ねない。ふだんの時間（'-'）の中だけで始めて終わる
  const hs = (sd && sd.h) || '', xs = (sd && sd.x) || {}, free = t => { const h = Math.floor((t - d) / HR); return h >= 0 && h < 24 && hs[h] === '-' && !xs[h]; };
  if (Object.keys(have).length && !force) { console.log('今日の奇襲：もう決まっています（' + Object.keys(have).length + '回）'); return; }
  if (!s || !s.mg || (s.end && s.end.k !== 'half')) { console.log('今日の奇襲：三つ巴の前か、終わったあとなので、なし'); return; }
  const arm = Object.keys(s.mg).filter(L => s.mg[L] === L), pairs = []; for (const f of arm) for (const g of arm) if (f !== g) pairs.push([f, g]);
  // 巻き返しの奇襲（11/27 なすP：北条にも楽しんでほしい）：一番小さい軍のマスが一番大きい軍の半分より少ない日は、
  //  朝（3番の枠 8:00〜10:10）と夜（7番の枠 18:40〜20:50）の2回、「一番小さい軍 → 一番大きい軍」にする。ほかの7回はくじのまま
  const sz = arm.slice().sort((x, y) => ((s.n || {})[x] || 0) - ((s.n || {})[y] || 0)), small = sz[0], big = sz[sz.length - 1];
  const catchup = arm.length > 1 && ((s.n || {})[small] || 0) * 2 < ((s.n || {})[big] || 0);
  if (catchup) console.log('巻き返しの奇襲：' + FN(small) + '（' + s.n[small] + 'マス）→ ' + FN(big) + '（' + s.n[big] + 'マス）を朝と夜に');
  const w = {}, out = []; let last = '';
  for (let b = 0; b < 9; b++) {
    if (have[b]) { last = have[b].f + have[b].g; if (have[b].a <= now) continue; }
    const lo = Math.max(d + b * BAND, Math.ceil((now + 20 * MIN) / (5 * MIN)) * 5 * MIN), hi = Math.min(d + (b + 1) * BAND - 30 * MIN, END - 30 * MIN); if (lo > hi) continue;
    const ok = []; for (let t = lo; t <= hi; t += 5 * MIN) if (free(t) && free(t + 30 * MIN - 1)) ok.push(t);
    if (!ok.length) { if (have[b]) { w['kid/' + d + '/' + b] = null; w['ki/' + have[b].a] = null; } continue; }   // この枠にふだんの時間がなければ、奇襲はなし
    const a = ok[Math.floor(Math.random() * ok.length)];
    if (have[b] && have[b].a !== a) w['ki/' + have[b].a] = null;   // 組みなおした前の時刻は消す
    const cand = pairs.filter(p => p.join('') !== last), [f, g] = catchup && (b === 3 || b === 7) ? [small, big] : cand[Math.floor(Math.random() * cand.length)]; last = f + g;
    w['ki/' + a] = { a, f, g }; w['kid/' + d + '/' + b] = { a, f, g, k: String(a) };   // お知らせは、奇襲の30分だけ遊ぶ画面が軍議の一番上に出す（11/26）
    out.push(new Date(a + JST).toISOString().slice(11, 16) + ' ' + FN(f) + '→' + FN(g));
  }
  if (Object.keys(w).length) await api('PATCH', '/tk.json', w, tok);
  console.log('今日の奇襲：' + (out.length ? out.join('、') : 'なし'));
}

// 奇襲のお知らせ（その2軍の軍議に、始まる時刻 t で書いておく。遊ぶ画面は t が来るまで出さない）
function kishuPosts(a, f, g) {
  const FN = globalThis.TK_FNAME, x = new Date(a + 1800000 + 9 * 3600000), hm = x.getUTCHours() + ':' + String(x.getUTCMinutes()).padStart(2, '0');
  return { ['b/' + f + '/ki' + a + f]: { t: a, u: 'gm', n: 'なすP', m: `【奇襲】好機到来！ ${hm}まで、${FN(g)}軍のマスは1分で取れる。討て！`, g: true },
    ['b/' + g + '/ki' + a + g]: { t: a, u: 'gm', n: 'なすP', m: `【奇襲】${FN(f)}軍が奇襲をしかけてきた！ ${hm}まで、敵は当軍のマスを1分で奪える。守れ！`, g: true } };
}

// 決戦地を国境の近くから選ぶ（11/26）：名所ごとに、まわり（名所のマスから5マス以内）にある軍のマスを数え、
//  2番目に多い軍のマスの数（＝2つの軍がどれだけせめぎ合っているか）が大きい名所ほどよい。上位3つからくじ。3日以内に使った名所は選ばない。11/30（最終日）は安土城のまま
async function pickKessen(d, force) {
  const DAY = 86400000, JST = 9 * 3600000, END = Date.UTC(2026, 10, 30, 14, 59, 59, 999), get = async p => JSON.parse(await api('GET', p, undefined, tok));
  if (d > END || d >= Date.UTC(2026, 10, 29, 15)) { console.log('決戦地：最終日は安土城のまま'); return; }
  const [x, p1, p2, p3, s, c0] = await Promise.all([get('/tk/schd/' + d + '.json'), get('/tk/schd/' + (d - DAY) + '/k.json'), get('/tk/schd/' + (d - 2 * DAY) + '/k.json'), get('/tk/schd/' + (d - 3 * DAY) + '/k.json'), get('/tk/s.json'), get('/tk/c.json')]), recent = [p1, p2, p3];   // 3日以内に使った名所は選ばない
  if (!x) { console.log('決戦地：その日の時間割がありません'); return; }
  if (x.kp && !force) { console.log('決戦地：もう国境から選んであります（' + x.k + '）'); return; }
  const c = Array.isArray(c0) ? c0 : Object.assign([], c0), mg = (s && s.mg) || {}, arm = L => mg[L] || L;
  const R = 5, sc = [];
  for (const lm of MAP.lm) {
    if (lm.id === 'azuchi' || recent.includes(lm.id)) continue;
    const xs = lm.c.map(i => MAP.cells[2 * i]), ys = lm.c.map(i => MAP.cells[2 * i + 1]), x0 = Math.min(...xs) - R, x1 = Math.max(...xs) + R, y0 = Math.min(...ys) - R, y1 = Math.max(...ys) + R, cnt = {};
    for (let i = 0; i < MAP.n; i++) { const cx = MAP.cells[2 * i], cy = MAP.cells[2 * i + 1]; if (cx < x0 || cx > x1 || cy < y0 || cy > y1) continue; const L = c[i] || MAP.own[i]; if (!L || L === 'w') continue; const A = arm(L); cnt[A] = (cnt[A] || 0) + 1; }
    const v = Object.entries(cnt).sort((a, b) => b[1] - a[1]); sc.push({ id: lm.id, n: lm.n[0], s: v[1] ? v[1][1] : 0, who: v.slice(0, 2).map(e => globalThis.TK_FNAME(e[0]) + e[1]).join('・') });
  }
  sc.sort((a, b) => b.s - a.s); const top = sc.slice(0, 3).filter(e => e.s > 0), pick = top.length ? top[Math.floor(Math.random() * top.length)] : sc[0];
  await api('PATCH', '/tk/schd/' + d + '.json', { k: pick.id, kp: 1 }, tok);
  console.log('決戦地（' + new Date(d + JST).toISOString().slice(5, 10) + '）：' + pick.n + '（' + pick.who + '）／ 候補：' + sc.slice(0, 5).map(e => e.n + e.s).join('、'));
}

// 複数持ちの検査（11/26）：op multi と、毎日の処理（1時間ごと）から呼ぶ。go のときだけ「確実」の組の2つめ以降を止める
async function multiCheck(go, days, fix) {
  // 複数持ちの見回り（11/27 なすP：「自分に証拠があるアカウントだけ止める」）
  //  同じ端末の指紋の組の中で、次のどちらかの「つながり」があるアカウントどうしを1つのかたまりと見る。
  //   ・ふだんの時間（早取りでない時間）に、5分以内に続けてマスを取ったことが、別々の時間に5回以上ある
  //   ・同じ家で、仕官した時刻の差が10分以内　・同じ名前（よくある名前はのぞく）
  //  かたまりの中で一番先に仕官した1つを残し、ほかを止める。つながりのない人（同じ機種の別人のことが多い）は止めない。
  //  1マスも取っていない人・止めを外した人（banok）は見ない。go のときだけ止める。
  //  fix（ids の集まり）：これまで見回りで止めた人のうち、つながりのない人の止めを外す（11/27 の直し）
  days = days || 3; const LINK_T = 10 * 60000;   // 同じ機種のiPhoneは指紋がよく重なるので、仕官の差は「同じ家で10分以内」だけをつながりと見る
  const get = async p => JSON.parse(await api('GET', p, undefined, tok)) || {}, FN = globalThis.TK_FNAME, JST = 9 * 3600000;
  const [u, ban, logo, schd, ok] = await Promise.all([get('/tk/u.json'), get('/tk/ban.json'), get('/tk/log.json?orderBy="t"&startAt=' + (Date.now() - days * 86400000)), get('/tk/schd.json'), get('/tk/banok.json')]);
  const lg = Object.values(logo).filter(e => e && e.y === 't' && e.u).sort((a, b) => a.t - b.t), takes = {}, tl = {}, nt = {};
  const DAYM = 86400000, slotOf = t => { const d = Math.floor((t + JST) / DAYM) * DAYM - JST, h = schd[d] && schd[d].h; return h ? h[Math.floor((t - d) / 3600000)] : '*'; };
  for (const e of lg) { takes[e.u] = (takes[e.u] || 0) + 1; const c = slotOf(e.t); if (c === '*' || c === '!' || c === e.f || c === e.h) continue; (tl[e.u] = tl[e.u] || []).push(e.t); nt[e.u] = (nt[e.u] || 0) + 1; }
  const jst = t => t ? new Date(t + JST).toISOString().slice(5, 16).replace('T', ' ') : '—';
  const near = (a, b) => { const A = tl[a] || [], B = tl[b] || []; let i = 0; const hrs = new Set(); for (const t of A) { while (i < B.length && B[i] < t - 300000) i++; if (i < B.length && Math.abs(B[i] - t) <= 300000) hrs.add(Math.floor(t / 3600000)); } return hrs.size; };
  // 同じ名前：よくある名前（与作など、3人以上が使っている名前）は数えない
  const nc = {}; for (const x of Object.values(u)) if (x && x.n) nc[x.n] = (nc[x.n] || 0) + 1;
  const sameName = (a, b) => { a = String(a || ''); b = String(b || ''); return a.length >= 2 && a === b && nc[a] < 3; };
  const g = {}; for (const [id, x] of Object.entries(u)) if (x && x.fp && !ok[id]) (g[x.fp] = g[x.fp] || []).push([id, x]);
  const w = {}, keepBan = new Set(); let groups = 0;
  for (const [fp, v0] of Object.entries(g)) {
    // 止め済みの人も、つながりを調べるのには入れる（止めた人と続けて作られた新しいアカウントを見つけるため）
    const v = v0.filter(([id]) => ban[id] || (takes[id] || 0) > 0).sort((a, b) => (a[1].j || 0) - (b[1].j || 0)); if (v.length < 2) continue;
    // つながりを調べて、かたまりに分ける（先に仕官した人が親）
    const par = v.map((_, i) => i), root = i => par[i] === i ? i : (par[i] = root(par[i])), why = v.map(() => []);
    for (let i = 0; i < v.length; i++) for (let k = i + 1; k < v.length; k++) {
      const A = v[i][1], B = v[k][1], dj = Math.abs((B.j || 0) - (A.j || 0)), n = near(v[i][0], v[k][0]), r = [];
      if (n >= 5) r.push('続けて取った ' + n + '回');
      if (dj <= LINK_T && A.h === B.h) r.push('同じ家で仕官の差 ' + Math.round(dj / 60000) + '分');
      if (sameName(A.n, B.n)) r.push('同じ名前');
      if (r.length) { const ri = root(i), rk = root(k); if (ri !== rk) par[Math.max(ri, rk)] = Math.min(ri, rk); why[k].push(A.n + 'と' + r.join('・')); }
    }
    const cl = {}; v.forEach((m, i) => (cl[root(i)] = cl[root(i)] || []).push(i));
    for (const idx of Object.values(cl)) {
      if (idx.length < 2) continue;
      const hit = idx.slice(1).filter(i => !ban[v[i][0]] && (takes[v[i][0]] || 0) > 0);
      idx.slice(1).forEach(i => keepBan.add(v[i][0]));
      if (fix) continue;
      if (!hit.length) continue; groups++;
      console.log('■ ' + fp + '　つながりのある' + idx.length + '人');
      for (const i of idx) { const [id, x] = v[i]; console.log('   ' + (i === idx[0] ? '残す　　' : ban[id] ? '止め済み' : '止める　') + '　' + jst(x.j) + '　' + x.n + '（' + FN(x.f) + '軍・家 ' + FN(x.h) + '）　取った' + (takes[id] || 0) + '回　' + (why[i].join('／') || '') + '　' + id); }
      for (const i of hit) w['ban/' + v[i][0]] = true;
    }
  }
  if (fix) {
    const out = [...fix].filter(id => ban[id] && !keepBan.has(id) && !ok[id]);
    console.log('見回りで止めた人：' + fix.size + '人 ／ つながりがあって止めたままにする：' + [...fix].filter(id => keepBan.has(id)).length + '人 ／ つながりがなく外す：' + out.length + '人');
    for (const id of out) { const x = u[id] || {}; console.log('   外す　' + jst(x.j) + '　' + x.n + '（' + FN(x.f) + '軍）　取った' + (takes[id] || 0) + '回　' + id); w['ban/' + id] = null; }
    if (go && out.length) { await api('PATCH', '/tk.json', w, tok); console.log('外しました：' + out.length + '人'); } else console.log(go ? '外す人はいませんでした' : '一覧だけです（q に go で外します）');
    return;
  }
  console.log('指紋を記録した人：' + Object.values(u).filter(x => x && x.fp).length + '人 ／ 止める組：' + groups + '組');
  if (go && Object.keys(w).length) { await api('PATCH', '/tk.json', w, tok); console.log('つながりのあるアカウントを止めました：' + Object.keys(w).length + '人（かたまりの最初の1つは残しています）'); }
  else console.log(go ? '止める人はいませんでした' : '一覧だけです（q に go と入れると止めます）。止める候補：' + Object.keys(w).length + '人');
}
