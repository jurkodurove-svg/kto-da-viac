import { joinRoom, normalizeCode } from './net.js?v=20261231k';
import { STR, num } from './i18n.js?v=20261231k';
import { $, $$, h, loadAvatars, AV, av, avImg, fImg, ico, timer, fit, settings, keepAwake } from './ui.js?v=20261231k';

const app = $('#app'), Q = new URLSearchParams(location.search), ns = Q.get('p') || ''; // ?p=1 dovolí skúšať viac hráčov v jednom prehliadači
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k + ns)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k + ns, JSON.stringify(v)); } catch { } } };
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), b => (b % 36).toString(36)).join('');
let pid = store.get('kdv-pid'); if (!pid) store.set('kdv-pid', pid = 'p' + rid());
let me = store.get('kdv-me'), code = normalizeCode(decodeURIComponent(location.hash.slice(1))), st = null, at = 0, link = null, alive = true, online = false, inside = false, out = false, sentJoin = 0, sheet = null, my = {}, vn = Date.now() % 1e9, scr = '', edit = false, t0 = Date.now(), lang = /^(sk|cs)/.test(navigator.language || 'sk') ? 'sk' : 'en';
const last = store.get('kdv-last'); if (!code && last && Date.now() - last.at < 14 * 36e5) code = last.code;
const L = () => STR[st?.set?.lang || lang], send = m => link?.send(m), buzz = p => { try { navigator.vibrate?.(p); } catch { } };
await Promise.all([loadAvatars(), document.fonts.load('60px "Jersey 10"', 'Kľť')]);
if (!me) me = { name: '', av: AV[Math.floor(Math.random() * AV.length)].id };
const row = () => st?.pl.find(p => p[0] === pid), who = id => st?.pl.find(p => p[0] === id), gsName = () => who(st?.gs)?.[1] || '?', guesser = () => !!st?.gs && st.gs !== pid, boss = () => st?.boss === pid, bossName = () => who(st?.boss)?.[1] || '?';

function connect() {
  link?.close(); st = null; inside = false; alive = true; t0 = Date.now(); history.replaceState(null, '', location.pathname + location.search + '#' + code); store.set('kdv-last', { code, at: Date.now() });
  link = joinRoom({ code, pid, onState: (o, m) => { st = o; at = Date.now() - (m?.ageMs || 0); lang = o.set.lang; seat(); draw(); }, onStatus: x => { online = x.online; const a = x.hostAlive !== false; if (a !== alive) { alive = a; draw(); } lost(); } });
}
// Ak ma TV nepozná a chcem hrať, prihlásim sa sám. Ak ma niekto vyhodil, čakám na ťuknutie.
function seat() { if (row()) { inside = true; sentJoin = 0; return; } if (inside) { inside = false; out = true; return; } if (!out && me.ok && Date.now() - sentJoin > 4000) { sentJoin = Date.now(); send({ t: 'join', name: me.name, av: me.av }); } }
function lost() { let e = $('.lost'); const bad = code && !online && Date.now() - t0 > 6000; if (bad && !e) app.append(h('div.lost', { role: 'status' }, L().reconnect)); else if (!bad && e) e.remove(); }
const btn = (t, f, cls = '') => h('button.btn' + cls, { type: 'button', onclick: f }, t);
const art = (n, cls = '') => ico(n, '.art' + cls), fig = drink => { const e = fImg(row()[2], drink); e.classList.add('art'); return e; };

function show(key, bg, ...kids) { if (scr === key) return false; scr = key; const l = $('.lost'); app.className = bg; app.replaceChildren(...kids.flat().filter(Boolean)); if (l) app.append(l); if (sheet) app.append(sheet); $('meta[name=theme-color]').content = getComputedStyle(app).getPropertyValue('--bar').trim(); $$('.mid h1', app).forEach(e => fit(e, Math.min(innerWidth * (e.classList.contains('l') ? 0.2 : 0.46), innerHeight * 0.19, 190), 34, innerHeight * 0.3)); return true; }
const top = () => { const r = row(); return h('div.top', avImg(r[2]), h('span.me', r[1]), boss() ? ico('joystick', '.gv') : '', h('button', { type: 'button', onclick: menu }, L().menu)); };
const go = (t, extra) => btn(t, e => { e.currentTarget.disabled = true; setTimeout(() => { scr = ''; draw(); }, 1500); send({ t: 'next', r: st.r, ph: st.ph, ...extra }); });

function codeScreen(err) { const i = h('input.codein', { type: 'text', inputMode: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, maxLength: 7, 'aria-label': L().codeTitle }), er = h('div.err', err || ''); const f = h('form.form', { onsubmit: e => { e.preventDefault(); const c = normalizeCode(i.value); if (!c) { er.textContent = L().codeBad; return; } code = c; out = false; scr = ''; connect(); draw(); } }, h('div', h('label', L().codeTitle), i), er, btn(L().codeGo, null)); $('.btn', f).type = 'submit'; show('code' + (err || ''), 'on-navy', h('h1.logo.T', 'Kto dá viac?'), ico('tv', '.art.codetv'), f); }
function joinScreen() {
  const l = L(), full = st && st.pl.length >= 30 && !row();
  if (!show('join' + lang + (edit ? 1 : 0), 'on-navy', h('div.pose', fImg(me.av)), h('form.form', { onsubmit: e => { e.preventDefault(); const n = $('.nm').value.trim(); if (!n) { $('.nm').focus(); return; } me = { name: n.slice(0, 14), av: me.av, ok: true }; store.set('kdv-me', me); out = false; edit = false; document.activeElement?.blur(); sentJoin = Date.now(); send({ t: 'join', name: me.name, av: me.av }); draw(); } },
    h('div', h('label', { htmlFor: 'nm' }, l.yourName), h('input.nm', { id: 'nm', type: 'text', maxLength: 14, value: me.name, placeholder: l.namePh, autocomplete: 'nickname', enterKeyHint: 'done' })), h('div.lb', l.pick),
    h('div.pick', AV.map(a => h('button', { type: 'button', 'data-a': a.id, 'aria-label': a[lang], onclick: () => { me.av = a.id; mark(); } }, avImg(a.id)))), h('div.foot', btn(edit ? l.save : l.join, null), h('div.note', full ? l.full : l.drinkWhat))))) return mark();
  $('.foot .btn').type = 'submit'; mark(); setTimeout(() => $('.pick [aria-pressed=true]')?.scrollIntoView({ block: 'nearest' }), 50);
}
function mark() { const used = new Set((st?.pl || []).filter(p => p[0] !== pid).map(p => p[2])); if (!me.ok && !my.picked && used.has(me.av)) { const free = AV.filter(a => !used.has(a.id)); if (free.length) me.av = free[Math.floor(Math.random() * free.length)].id; } $$('.pick button').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.a === me.av)); b.classList.toggle('tk', used.has(b.dataset.a)); b.title = used.has(b.dataset.a) ? L().taken : ''; }); const p = $('.pose'); if (p && p.dataset.a !== me.av) { p.dataset.a = me.av; p.replaceChildren(fImg(me.av)); } }

const COL = v => v > 8 ? '#E22B3C' : v > 6 ? '#FF8A1F' : v > 4 ? '#E9B800' : v > 2 ? '#19A35B' : '#2D7BE8'; let bar = null;
function voteScreen() {
  const l = L(), s11 = slOk() && !st.gs, key = 'vote' + st.r + lang + s11 + st.gs; if (my.r !== st.r) my = { r: st.r, v: null };
  if (show(key, 'on-navy', top(), h('div.vote', h('div.scr', h('b'), h('i.o')), h('div.tm', (bar = timer()).el), h('div.keys', (s11 ? [10, 11, 7, 8, 9, 4, 5, 6, 1, 2, 3, 0] : [10, 7, 8, 9, 4, 5, 6, 1, 2, 3, 0]).map(v => h('button.k.o' + (v === 10 ? (s11 ? '.w2' : '.w') : v === 0 ? '.w' : v === 11 ? '.sl' : ''), { type: 'button', disabled: v === 11 && slWait() > 0, 'data-v': v, 'aria-label': v === 11 ? '11 ' + l.slKey : String(v), style: { '--c': COL(v) }, onclick: () => { my.v = v; vn++; buzz(v === 11 ? [30, 40, 30, 40, 90] : 18); paint(); send({ t: 'vote', r: st.r, v, n: vn }); } }, v === 11 ? [h('span', '11'), h('small', slWait() ? l.slIn(slWait()) : l.slKey)] : String(v)))), h('div.note', '')), boss() ? h('div.foot.two', h('button.btn.alt', { type: 'button', onclick: () => send({ t: 'skip' }) }, l.skipShort), h('button.btn.alt', { type: 'button', onclick: () => send({ t: 'next', r: st.r, ph: 'vote' }) }, l.lockNow)) : '')) buzz(35);
  paint();
}
// Telka staršej verzie neposiela 7. údaj a 11 by zahodila, vtedy sa kláves neukáže.
const slOk = () => (row()?.length || 0) > 6, slWait = () => row()?.[6] || 0;
function paint() { const l = L(), sc = $('.vote .scr'); if (!sc) return; const no = my.v == null; $('b', sc).textContent = guesser() ? (no ? l.gsBid(gsName()) : l.gsTip) : no ? l.bid : l.yourBid('').trim(); $('i', sc).replaceChildren(no ? (st.my ? ico('vrece') : '?') : String(my.v)); sc.classList.toggle('q', no); sc.classList.toggle('sup', my.v === 11); $$('.k').forEach(b => b.classList.toggle('sel', +b.dataset.v === my.v)); $('.vote .note').textContent = no ? (st.gs ? (guesser() ? l.gsForSub(gsName()) : l.gsMeSub) : st.my ? l.mysteryHint : slWait() || !slOk() ? l.rule.high : l.slHint) : my.v === 11 ? l.slKey + '! ' + l.change : l.change; }
function resultScreen() {
  const l = L(), r = st.res, v = r.v[pid], dr = r.dr.includes(pid), slept = r.zz.includes(pid), gift = r.rule === 'gift' && !r.same && dr && !slept, nx = boss() ? h('div.foot', go(l.next)) : '';
  if (v == null && !slept) return show('res-idle' + st.r + boss(), 'on-navy', top(), h('div.mid', art('tv'), h('h1.l.T', l.lookTv)), nx);
  const [bg, pic, t, sub] = gift ? ['on-lemon', 'darcek', l.youGive, l.youGiveSub] : dr ? ['on-red', 1, l.youDrink, slept ? l.youSlept : r.rule === 'guess' && r.gs === pid ? l.gsMeAll : r.rule !== 'high' && !r.same ? l.rule[r.rule] : ''] : ['on-teal', 0, l.youDry, r.rule !== 'high' && !(r.rule === 'guess' && r.gs === pid) ? l.rule[r.rule] : ''];
  if (show('res' + st.r + boss() + lang, bg, top(), h('div.mid', h('h1.T', t), pic === 'darcek' ? art(pic) : fig(pic), !dr && r.dr.length && r.dr.length < 4 && r.rule !== 'gift' ? h('p.big', l.drinksNow(r.dr.map(i => who(i)?.[1] || '?'))) : '', sub ? h('p', sub) : '', v != null ? h('p.vs', r.rule === 'guess' ? (r.gs === pid ? l.gsMeVs(v) : r.avg == null ? l.gsNone(gsName()) : l.gsVs(v, gsName(), r.avg)) : l.youVs(v, num(r.avg, lang))) : ''), nx)) buzz(dr ? [120, 60, 120, 60, 300] : 25);
}
function draw() {
  if (sheet && !row()) closeSheet(); if (!code) return codeScreen(); const l = L(), r = row();
  if (!st) return Date.now() - t0 > 12000 ? show('nohost', 'on-navy', h('div.mid', art('tv'), h('h1.l.T', l.noHost), h('p', l.noHostSub)), h('div.foot', btn(l.otherCode, () => { link?.close(); code = ''; draw(); }))) : me.ok ? show('conn', 'on-navy', h('div.mid', art('tv'), h('h1.l.T', l.joining))) : joinScreen();
  if (edit) return joinScreen(); if (out) return show('out', 'on-navy', h('div.mid', art('kava'), h('h1.l.T', l.left)), h('div.foot', btn(l.rejoin, () => { out = false; me.ok = true; sentJoin = 0; seat(); scr = ''; draw(); }), h('button.btn.alt', { type: 'button', onclick: () => { link?.close(); st = null; code = ''; draw(); } }, l.otherCode)));
  if (!r) return me.ok && Date.now() - (sentJoin || Date.now()) < 6000 ? show('conn', 'on-navy', h('div.mid', art('tv'), h('h1.l.T', l.joining))) : joinScreen();
  if (!alive) return show('dead', 'on-navy', top(), h('div.mid', art('tv'), h('h1.l.T', l.noHost), h('p', l.noHostSub)));
  if (r[3] & 2) return show('away', 'on-sky', top(), h('div.mid', art('kava'), h('h1.l.T', l.pauseOn), h('p', l.pauseSub)), h('div.foot', btn(l.back, () => { send({ t: 'away', on: false }); })));
  const on = st.pl.filter(p => !(p[3] & 6)).length, B = boss(), sfxKey = [r[1], r[2], B, lang].join();
  switch (st.ph) {
    case 'lobby': return show('lobby' + sfxKey + (on > 1) + bossName(), 'on-red', top(), h('div.mid', fig(), h('h1.l.T', B ? l.gavelYours : l.youAreIn), h('p', B ? (on > 1 ? '' : l.startNeed) : l.waitStart(bossName()))), B ? h('div.foot', on > 1 ? go(l.start) : '', h('button.btn.alt', { type: 'button', onclick: () => setSheet() }, l.settings)) : '');
    case 'look': return show('look' + st.r + sfxKey + st.gs, st.my || st.gs ? 'on-lemon' : 'on-navy', top(), h('div.mid', art(st.my ? 'vrece' : 'tv'), h('h1.l.T', st.gs ? (guesser() ? l.gsFor(gsName()) : l.gsMe) : st.my ? l.mystery : l.lookTv), st.gs ? h('p', guesser() ? l.gsForSub(gsName()) : l.gsMeSub) : st.my ? h('p', l.mysteryHint) : ''), B ? h('div.foot', h('button.btn.alt', { type: 'button', onclick: () => send({ t: 'skip' }) }, l.skipPerson)) : '');
    case 'vote': return voteScreen();
    case 'gavel': case 'result': { const el = Date.now() - at; if (st.ph === 'result' && el >= st.res.wait) return resultScreen(); const i = st.ph === 'result' ? 2 : Math.min(2, Math.max(0, Math.floor((st.total - st.left + el) / (st.total / 3)))); if (my.r !== st.r) my = { r: st.r, v: null };
      if (show('g' + st.r + i, i % 2 ? 'on-lemon' : 'on-red', top(), h('div.mid', h('h1.T', l.beats[i]), h('div.cn.o', String(i + 1)), h('p.vs', my.v == null ? l.noBid : guesser() ? l.gsTip + ' ' + my.v : l.yourBid(my.v))))) buzz(40); return; }
    case 'water': return show('water' + sfxKey, 'on-sky', top(), h('div.mid', art('voda'), h('h1.T', l.waterYou), h('p', l.waterYouSub)), B ? h('div.foot', go(l.waterDone)) : '');
    case 'midnight': { const left = Math.ceil((st.zero - (Date.now() - at)) / 1000); if (left > 0) { show('mid' + sfxKey, 'on-navy', h('div.mid', h('p.vs', l.left10), h('h1.T', { id: 'mc' }, ''))); $('#mc').textContent = left; return; } if (show('ny' + sfxKey, 'on-navy', h('div.mid', h('h1.T', l.happy), fig(1)), B ? h('div.foot', go(l.keepPlaying)) : '')) { app.classList.add('ny'); buzz([200, 100, 200, 100, 600]); } return; }
    case 'final': { const ty = st.fin?.ty?.[pid], tw = st.fin?.twins, o = tw && (tw.a === pid ? tw.b : tw.b === pid ? tw.a : null); return show('final' + sfxKey, 'on-teal', top(), h('div.mid', h('h1.l.T', l.finalTitle), h('div.recap', fImg(r[2], r[5] > 0), h('div.nm2', r[1]), h('dl', h('dt', l.myAvg), h('dd', r[4] == null ? '0' : num(r[4], lang)), h('dt', l.myDrinks), h('dd', String(r[5])), o ? [h('dt', `${l.aTwins}: ${who(o)?.[1] || ''}`), h('dd', tw.match + ' %')] : ''), ty ? h('div.typ', h('div.t', l.yourType), h('div.v.T', l.typeOf(ty)), ty.tr?.length ? h('div.chips', ...ty.tr.map(x => h('span', l.trait(x)))) : '', h('p', `${l.tTop}: ${ty.top} ${ty.tv}`), ty.low ? h('p', `${l.tLow}: ${ty.low} ${ty.lv}`) : '', ty.odd ? h('p.odd', l.tOdd(ty.odd.id, ty.odd.v, num(ty.odd.o, lang))) : '') : '')), B ? h('div.foot', go(l.keepPlaying)) : ''); }
  }
}
/* ---------- menu ---------- */
function closeSheet() { sheet?.remove(); sheet = null; }
function openSheet(...kids) { closeSheet(); sheet = h('div.sheet', { onclick: e => { if (e.target === sheet) closeSheet(); } }, h('div.in', { role: 'dialog' }, ...kids)); app.append(sheet); }
const it = (t, f, cls = '') => h('button.it' + cls, { type: 'button', onclick: () => { closeSheet(); f(); } }, t);
function menu() {
  const l = L(), r = row(), B = boss();
  openSheet(h('h2', l.menu), it(r[3] & 2 ? l.back : l.pause, () => send({ t: 'away', on: !(r[3] & 2) })), it(l.changeMe, () => { edit = true; scr = ''; draw(); }),
    B ? [it(l.settings, setSheet), st.pl.length > 1 ? it(l.giveGavel, giveSheet) : '', st.r > 0 && st.ph === 'result' ? it(l.endGame, () => send({ t: 'end' })) : ''] : '', it(l.leave, () => { me.ok = false; inside = false; out = true; send({ t: 'leave' }); scr = ''; draw(); }, '.red'), it(l.close, () => { }));
}
function setSheet() { const l = L(), local = { ...st.set }; const body = h('div'); const hd = h('h2', l.settings), re = () => { hd.textContent = STR[local.lang].settings; body.replaceChildren(settings(local, STR[local.lang], (k, v) => { local[k] = v; send({ t: 'set', k, v }); re(); })); }; re(); openSheet(hd, body, it(l.close, () => { })); }
function giveSheet() { openSheet(h('h2', L().giveGavel), ...st.pl.filter(p => p[0] !== pid && !(p[3] & 6)).map(p => it([avImg(p[2]), p[1]], () => send({ t: 'boss', to: p[0] })))); }

setInterval(() => { if (!st || ['gavel', 'result', 'midnight'].includes(st.ph) || !row()) { if (st) seat(); draw(); } lost(); }, 200);
(function f() { if (bar && st?.ph === 'vote') bar.set((st.left - (Date.now() - at)) / st.total); requestAnimationFrame(f); })();
const ping = () => { if (document.visibilityState === 'visible' && row()) send({ t: 'hi' }); };
setInterval(ping, 12000); document.addEventListener('visibilitychange', ping);
addEventListener('hashchange', () => { const c = normalizeCode(decodeURIComponent(location.hash.slice(1))); if (c && c !== code) { code = c; out = false; scr = ''; connect(); draw(); } });
if (code) connect(); draw(); keepAwake();
