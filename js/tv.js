import { Game, T, flipStep } from './game.js?v=20261231j';
import { createHost, makeCode } from './net.js?v=20261231j';
import { STR, num } from './i18n.js?v=20261231j';
import * as sfx from './sfx.js?v=20261231j';
import { $, $$, h, loadAvatars, AV, av, avImg, fImg, ico, timer, fit, settings, confetti, keepAwake } from './ui.js?v=20261231j';
import qrcode from '../vendor/qrcode.mjs?v=20261231j';

const Q = new URLSearchParams(location.search), stage = $('#stage'), wait = ms => new Promise(r => setTimeout(r, ms));
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } } };
let W = 1920, H = 1080;
function size() { const s = Math.min(innerWidth / 1600, innerHeight / 1000); const k = Math.min(s, innerHeight / 1000, innerWidth / 1600); W = Math.round(innerWidth / k); H = Math.round(innerHeight / k); if (H > 1080 && W / H > 1.2) { const q = innerHeight / 1080; if (innerWidth / q >= 1600) { H = 1080; W = Math.round(innerWidth / q); } }
  Object.assign(stage.style, { width: W + 'px', height: H + 'px', transform: `scale(${innerWidth / W})` }); stage.style.setProperty('--H', H); stage.style.setProperty('--pw', Math.round(Math.min(660, W * 0.34)) + 'px'); }

// V jednom prehliadači beží hra len raz, druhá karta dostane vlastný kód.
const owner = await new Promise(r => { if (!navigator.locks) return r(true); navigator.locks.request('kdv-tv', { ifAvailable: true }, l => { r(!!l); return l ? new Promise(() => { }) : null; }).catch(() => r(true)); });
const [people] = await Promise.all([fetch('data/people.json?v=20261231j').then(r => r.json()), loadAvatars(), document.fonts.load('80px "Jersey 10"', 'Kľť')]);
const old = owner && !Q.has('nova') ? store.get('kdv-game') : null, saved = old && Date.now() - old.at < 14 * 36e5 ? old.s : null;
// ?nova platí iba raz, aby obnovenie stránky uprostred párty nezahodilo hru.
if (Q.has('nova')) { const u = new URL(location.href); u.searchParams.delete('nova'); history.replaceState(null, '', u); }
const d = new Date(); let midnightAt = d.getMonth() === 11 && d.getDate() === 31 ? new Date(d.getFullYear() + 1, 0, 1).getTime() : null;
if (Q.has('polnoc')) midnightAt = Date.now() + (+Q.get('polnoc') || 70) * 1000; // skúška: ?polnoc=70
const game = new Game({ people, code: makeCode(), saved, seen: store.get('kdv-seen') || [], midnightAt });
if (Q.has('polnoc')) game.s.didMidnight = false;
const s = () => game.s, L = () => STR[s().set.lang], boom = confetti($('#confetti'));
const base = Q.get('base') || location.href.split(/[?#]/)[0].replace(/index\.html$/, ''), joinUrl = `${base}play.html#${s().code}`;
const net = createHost({ code: s().code, onMessage: (pid, m) => { game.handle(pid, m); flush(); }, onStatus: st => { netUp = st.online; $('.net').hidden = st.online || Date.now() - t0 < 8000; } });
let netUp = false; const t0 = Date.now(); setInterval(() => { $('.net').hidden = netUp || Date.now() - t0 < 8000; }, 2000);

function qr() { const q = qrcode(0, 'M'); q.addData(joinUrl); q.make(); return q.createSvgTag({ cellSize: 8, margin: 0, scalable: true }).replace(/fill="white"/, 'fill="none"').replace(/fill="black"/, 'fill="#000"'); }
const STAGES = ['chata', 'dedina', 'panelak', 'lyze'], bars = timer(); $('.tim').append(bars.el);
$$('.qr').forEach(e => { e.innerHTML = qr(); }); const svg = $$('.qr svg'); svg.forEach(e => { e.style.width = e.style.height = '100%'; });

/* ---------- vykresľovanie ---------- */
let was = {}; const name = id => s().players[id]?.name ?? '?', joined = a => a.sort((x, y) => x.joined - y.joined);
// Keď si dvaja vyberú rovnakého bojovníka, druhý dostane iné farby, ako na automate.
function skins() { const n = {}, o = {}; for (const p of joined(game.list)) { const k = n[p.av] = (n[p.av] || 0) + 1; o[p.id] = k > 1 ? '.p' + Math.min(4, k) : ''; } return o; }
const portrait = (id, sk) => h('div.cell', { style: { '--c': av(s().players[id].av).bg } }, h('div' + (sk || ''), avImg(s().players[id].av)));
function scene(n, dim) { const b = $('.bg'), v = n || ''; if (b.dataset.v !== v) { b.dataset.v = v; b.className = 'bg ' + (n ? 'pic' : 'stripes'); b.style.backgroundImage = n ? `url(img/bg/${n}.webp)` : ''; } b.style.setProperty('--dim', dim || 'none'); }
const flash = () => { const f = $('.flash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); }, hit = e => { e.classList.remove('hit'); void e.offsetWidth; e.classList.add('hit'); };
function render() {
  const g = s(), l = L(), ph = g.ph, scr = { lobby: 'lobby', water: 'water', midnight: 'midnight', final: 'final' }[ph] || 'round', key = ph + g.r, fresh = was.key !== key;
  document.documentElement.lang = g.set.lang; stage.dataset.scr = scr; sfx.setOn(g.set.sound); if (fresh && scr !== was.scr && was.scr) flash();
  if (scr === 'lobby') scene(''); if (scr === 'water') scene('lyze', '#0b3a8a88'); if (scr === 'midnight') scene('polnoc'); if (scr === 'final') scene('chata', '#120B2Ed0');
  if (scr === 'lobby' || was.lang !== g.set.lang) lobby();
  if (scr === 'round') round(fresh);
  if (fresh) { if (ph === 'water') { $('.water .T').textContent = l.water; $('.water p').textContent = l.waterSub; sfx.fanfare(); say(l.water); } if (ph === 'final') final(); if (ph === 'midnight') { was.sec = null; $('.midnight').classList.remove('ny'); $('.party').replaceChildren(); $('.midnight .lbl').textContent = l.midnightIn; } }
  if (!$('.panel').hidden) panel(); controls(); was = { ...was, key, ph, scr, r: g.r, lang: g.set.lang };
}
const say = t => { if (s().set.voice) sfx.say(t, s().set.lang); };
function lobby() {
  const l = L(), list = joined(game.list), n = list.length, sk = skins(), grid = $('.grid'), taken = new Map(); list.forEach(p => taken.set(p.av, [...(taken.get(p.av) || []), p]));
  $('.how').replaceChildren(...l.how.map(t => h('li', t))); $('.join .t').textContent = l.scan; $('.join .or').replaceChildren(l.orOpen + ' ', h('b', base.replace(/^https?:\/\//, '').replace(/\/$/, '') + '/play.html'), ' ' + l.andCode);
  $$('.code').forEach(e => { e.textContent = s().code; }); $('.jl').textContent = l.joinLate;
  if (!grid.children.length) grid.append(...AV.map(a => h('div.pickc', { 'data-a': a.id, style: { '--c': a.bg } }, h('div.cell', avImg(a.id)), h('div.names'))));
  $$('.pickc', grid).forEach(e => { const ps = taken.get(e.dataset.a) || [], sig = ps.map(p => p.id + p.name + (s().boss === p.id) + game.playing(p)).join('|'); if (e.dataset.sig === sig) return; const more = ps.length > (+e.dataset.n || 0); e.dataset.sig = sig; e.dataset.n = ps.length; e.classList.toggle('own', !!ps.length); e.classList.remove('new'); if (more && was.key) { void e.offsetWidth; e.classList.add('new'); sfx.pop(n); }
    const max = Math.max(1, ...ps.map(p => p.name.length)), w = grid.clientWidth / 6 - 10;
    $('.names', e).replaceChildren(...ps.map(p => { const b = h('button' + (game.playing(p) ? '' : '.off'), { style: { fontSize: Math.max(17, Math.min(ps.length > 1 ? 46 / ps.length + 4 : 46, w * 2.5 / max)) + 'px' }, onclick: () => { if (b.classList.contains('sure')) { game.kick(p.id); flush(); } else { b.classList.add('sure'); setTimeout(() => b.classList.remove('sure'), 2500); } } }, p.name); return b; })); });
  const last = list[n - 1], hero = $('.hero'), hs = last ? last.id + last.av + last.name + (sk[last.id] || '') : '-'; if (hero.dataset.v !== hs) { hero.dataset.v = hs; hero.classList.remove('in'); void hero.offsetWidth; hero.classList.add('in');
    if (last) { const nm = h('div.n.o', last.name); hero.replaceChildren(h('div.box' + sk[last.id], fImg(last.av)), nm); fit(nm, 84, 36); } else hero.replaceChildren(h('div.q.o', '?')); }
  const act = game.active.length, st = $('.lobby .status'); st.classList.toggle('go', false); st.replaceChildren(n === 0 ? l.waiting : act < 2 ? l.needTwo : l.startBy(name(s().boss)), act >= 2 ? h('small', l.startKey) : ''); st.style.whiteSpace = 'nowrap'; st.style.fontSize = ''; fit(st, 56, 26);
}
const roster = () => joined(game.list.filter(p => game.playing(p) || p.id in s().cur.votes));
// Rozostaví bojovníkov. Do desať stoja celí na zemi, väčšia partia sa zmestí ako portréty.
function team(order, hot, talkMin = 300) {
  const g = s(), c = g.cur, l = L(), box = $('.team'), list = order || roster(), n = list.length, R = box.clientWidth, HH = $('.side').clientHeight - 164, cells = n > 10, k = hot ? hot.size : 0, grow = !cells && k > 0 && k <= 3 && k < n, sk = skins(), res = g.ph === 'result';
  box.classList.toggle('cells', cells); let tall, wn, wh = 0, hn, hh = 0, hotR = 0;
  if (cells) { let z = 170; for (; z > 56; z -= 2) if (Math.ceil(n / Math.floor((R + 14) / (z + 14))) * (z + Math.min(34, z * 0.3) + 18) - 12 <= HH - talkMin) break; wn = z; hn = z; tall = Math.ceil(n / Math.floor((R + 14) / (z + 14))) * (z + Math.min(34, z * 0.3) + 18); if (k && k <= 2 && k < n) hotR = k === 1 ? 400 : 640; }
  else { if (grow) wh = Math.min(400, R * 0.48 / k); wn = Math.min(215, (R - k * wh * (grow ? 1 : 0)) / Math.max(1, n - (grow ? k : 0))); hn = Math.min(275, wn * 1.36, HH * 0.42); hh = Math.min(470, wh * 1.2, HH * 0.62); tall = hn + 150; if (grow) hotR = k * wh; }
  const ids = new Set(list.map(p => p.id)); $$('.fi', box).forEach(e => { if (!ids.has(e.dataset.id)) e.remove(); });
  list.forEach((p, i) => { let e = $$('.fi', box).find(x => x.dataset.id === p.id); const sig = p.name + p.av + sk[p.id] + cells, big = grow && hot.has(p.id), w = big ? wh : wn;
    if (!e || e.dataset.sig !== sig) { const x = h('div.fi', { 'data-id': p.id, 'data-sig': sig, style: { '--c': av(p.av).bg, '--d': `-${(i * 0.23) % 0.8}s` } }, h('div.num.o'), h('div.tag'), h('div.w', { style: { width: '100%' } }, h('div.pic', cells ? portrait(p.id, sk[p.id]) : h('div' + sk[p.id], { style: { position: 'absolute', inset: 0 } }, fImg(p.av), fImg(p.av, true)))), h('span.n.o', p.name)); e ? e.replaceWith(x) : box.append(x); e = x; }
    if (order && box.children[i] !== e) box.insertBefore(e, box.children[i] || null);
    const st = { '--w': w + 'px', '--h': (big ? hh : hn) + 'px', '--nf': (cells ? w * 0.7 : Math.min(120, wn * 0.8)) + 'px', '--f': Math.max(20, Math.min(cells ? w * 0.3 : big ? 72 : 46, w * 2.5 / Math.max(3, p.name.length))) + 'px' }; for (const a in st) e.style.setProperty(a, st[a]); e.classList.toggle('eq', !!hot && !grow); e.classList.toggle('tg', c.rule === 'guess' && c.guess === p.id);
    const up = p.id in c.votes; if (up && !e.classList.contains('up') && !res) sfx.pop(Object.keys(c.votes).length); e.classList.toggle('up', up); $('.tag', e).textContent = up ? l.done : '. . .'; });
  const tk = $('.talk'); tk.style.width = R - (order && hot ? hotR + (hotR ? 56 : 0) : 0) + 'px'; tk.style.height = Math.max(180, HH - tall - 10) + 'px'; return { room: Math.max(180, HH - tall - 10), hotR, cells };
}
// Fotky osoby sa striedajú každé 4 s. Keď sa prvá nenačíta, tvár sa preskočí; zlá ďalšia fotka iba vypadne zo striedania.
const rot = { id: null, i: 0, list: [], t: 0 };
function showPhoto(p) {
  clearInterval(rot.t); Object.assign(rot, { id: p.id, i: 0, list: p.imgs?.length ? p.imgs.slice() : [p.img] });
  const [a, b] = $$('.photo .im'); b.classList.remove('on'); b.removeAttribute('src'); a.style.transition = 'none'; a.classList.add('on'); void a.offsetWidth; a.style.transition = '';
  a.onerror = () => { if (s().cur?.id === p.id && ['look', 'vote'].includes(s().ph) && (was.bad = (was.bad || 0) + 1) < 5) { game.skip(); flush(); } }; a.onload = () => { was.bad = 0; }; a.src = rot.list[0];
  dots(); if (rot.list.length > 1) rot.t = setInterval(stepPhoto, 4000);
}
function stepPhoto() {
  const g = s(), id = rot.id; if (!g.cur || g.cur.id !== id || !['look', 'vote', 'gavel', 'result'].includes(g.ph) || document.hidden) return;
  const n = (rot.i + 1) % rot.list.length, all = $$('.photo .im'), front = all.find(x => x.classList.contains('on')) || all[0], back = all.find(x => x !== front), u = rot.list[n];
  back.onerror = () => { if (rot.id !== id) return; rot.list = rot.list.filter(x => x !== u); if (rot.i >= rot.list.length) rot.i = 0; if (rot.list.length < 2) clearInterval(rot.t); dots(); };
  back.onload = () => { if (rot.id !== id) return; back.classList.add('on'); front.classList.remove('on'); rot.i = n; dots(); };
  back.src = u;
}
function dots() { const d = $('.photo .dots'); d.hidden = rot.list.length < 2; d.replaceChildren(...rot.list.map((_, i) => h('i' + (i === rot.i ? '.on' : '')))); }
function round(fresh) {
  const g = s(), l = L(), c = g.cur, p = game.byId.get(c.id), el = $('.rnd'), lang = g.set.lang; el.dataset.ph = g.ph; el.dataset.my = +c.mystery; const t1 = $('.t1'), t2 = $('.t2'), gs = c.rule === 'guess', gn = gs ? name(c.guess) : '';
  scene(c.mystery ? 'pivnica' : STAGES[g.r % STAGES.length]);
  if (was.shown !== g.r + c.id) { was.shown = g.r + c.id; showPhoto(p);
    const ph = $('.photo'); ph.classList.remove('in'); void ph.offsetWidth; ph.classList.add('in'); setTimeout(sfx.slap, 200); flash(); $('.team').replaceChildren(); $('.solo').replaceChildren(); game.peek(3).forEach(x => (x.imgs || [x.img]).forEach(u => { new Image().src = u; })); }
  if (fresh && g.ph !== 'result') { el.classList.remove('stats'); $('.team').classList.remove('settled'); $('.solo').replaceChildren(); $$('.fi').forEach(e => e.classList.remove('flip', 'hot', 'dr', 'eq')); if (g.ph === 'look' && (c.mystery || gs)) setTimeout(sfx.mystery, 700); }
  $('.no').textContent = l.round(g.r); const nm = $('.cap .nm'), nv = p.name + lang + W + H; $('.desc').textContent = p[lang]; if (nm.dataset.v !== nv) { nm.dataset.v = nv; nm.textContent = p.name; const cap = $('.cap'); let z = 92; nm.style.fontSize = z + 'px'; while (z > 44 && cap.scrollWidth > cap.clientWidth) nm.style.fontSize = (z -= 3) + 'px'; }
  $('.bars').dataset.t = l.generous; const a = $('.photo .avg'); a.hidden = g.ph !== 'result' || c.avg == null; if (!a.hidden) a.replaceChildren(h('b', num(c.avg, lang)), gs ? l.gsBox(gn) : l.avg);
  $('.sack').hidden = !(c.mystery && g.ph === 'look');
  if (g.ph !== 'result') { const { room } = team(); $('.tick .l').textContent = gs ? l.rule.guess : c.mystery ? l.mysteryHint : l.rule.high; const v = Object.keys(c.votes).length; $('.tick .r').textContent = g.ph === 'look' ? '' : l.voted(v, Math.max(game.active.length, v));
    if (g.ph === 'look' && (fresh || t1.dataset.v !== room + lang + gn)) { t1.dataset.v = room + lang + gn; const sp = c.mystery || gs; t1.textContent = gs ? l.gsTitle : c.mystery ? l.mystery : l.round(g.r); t2.textContent = gs ? l.gsLook(gn) : c.mystery ? l.mysteryHint : l.look; fit(t1, sp ? 200 : 300, 70, room * (sp ? 0.45 : 0.72)); if (fresh) hit(t1); }
    if (g.ph === 'vote' && (fresh || t1.dataset.v !== 'v' + room + lang)) { t1.dataset.v = 'v' + room + lang; t1.textContent = gs ? l.gsVote(gn) : l.voteNow; fit(t1, 230, 70, room * 0.4); $('.secs').style.fontSize = Math.min(330, room * 0.5) + 'px'; } }
  if (g.ph === 'vote' && fresh) { sfx.strike(); was.t = null; hit(t1); } if (g.ph === 'gavel' && fresh) knocks(); if (g.ph === 'result' && fresh) reveal();
}
async function knocks() {
  const l = L(), t1 = $('.t1'), n = $('.secs'), at = s().cur.gavelAt; t1.dataset.v = ''; $('.t2').textContent = ''; const room = $('.talk').clientHeight;
  for (let i = 0; i < 3; i++) { if (s().ph !== 'gavel' || s().cur.gavelAt !== at) return; t1.textContent = l.beats[i]; fit(t1, 230, 70, room * 0.45); n.textContent = i + 1; n.style.fontSize = Math.min(400, room * 0.6) + 'px'; hit(t1); hit(n); say(l.beatsSay[i]);
    setTimeout(() => { sfx.knock(1 - i * 0.09); const r = $('.rnd'); r.classList.remove('shake'); void r.offsetWidth; r.classList.add('shake'); }, 90); await wait(T.gavel / 3 - 30); }
}
async function reveal() {
  const g = s(), l = L(), c = g.cur, r = g.r, lang = g.set.lang, live = () => s().ph === 'result' && s().r === r, box = $('.team'), t1 = $('.t1'), t2 = $('.t2'), solo = $('.solo');
  t1.textContent = t2.textContent = ''; t1.dataset.v = ''; solo.replaceChildren(); $('.rnd').classList.remove('stats'); box.classList.remove('settled'); $$('.fi').forEach(e => e.classList.remove('flip', 'hot', 'dr', 'eq')); $('.tick .l').textContent = $('.tick .r').textContent = '';
  const val = id => id in c.votes ? c.votes[id] : -1, order = joined(game.list.filter(p => game.playing(p) || p.id in c.votes || c.asleep.includes(p.id))).sort((a, b) => val(a.id) - val(b.id)); team(order);
  const els = $$('.fi', box); els.forEach(e => { const v = val(e.dataset.id); $('.num', e).replaceChildren(v < 0 ? ico('budik') : String(v)); e.classList.toggle('sup', v === 11); });
  stats(); await wait(250); const step = flipStep(els.length);
  for (let i = 0; i < els.length; i++) { if (!live()) return; els[i].classList.add('flip'); if (els[i].classList.contains('sup')) { sfx.fanfare(); flash(); } else sfx.flip(i); await wait(step); }
  await wait(420); if (!live()) return;
  const dr = c.drink, awake = dr.filter(i => !c.asleep.includes(i)), gift = c.rule === 'gift' && !c.same;
  if (c.rule === 'guess' && c.avg != null) { t1.textContent = l.gsGives(name(c.guess), c.avg); fit(t1, 230, 60, $('.talk').clientHeight * 0.8); hit(t1); sfx.mystery(); say(t1.textContent); await wait(1900); if (!live()) return; }
  if (c.mystery && !c.same) { t1.textContent = l.rule[c.rule]; fit(t1, 190, 60, $('.talk').clientHeight * 0.8); hit(t1); sfx.mystery(); await wait(1900); if (!live()) return; }
  const who = awake.map(name), all = dr.length > 2 && dr.length >= els.length, txt = !dr.length ? l.drinksNone : gift && awake.length ? (awake.length < 4 ? l.gives(who) : l.gives([who.length + '×'])) : all ? l.drinksAll : dr.length === 1 ? l.drinks1(name(dr[0])) : dr.length === 2 ? l.drinks2(dr.map(name)) : l.drinksN(dr.length);
  // Kto pije, prejde úplne doprava a narastie.
  const hot = new Set(dr), now = [...order.filter(p => !hot.has(p.id)), ...order.filter(p => hot.has(p.id))]; flash(); const { room, hotR, cells } = team(cells10(order) ? order : now, hot), sk = skins();
  $$('.fi', box).forEach(e => { const d = hot.has(e.dataset.id); e.classList.toggle('hot', d); e.classList.toggle('dr', d && !(gift && !c.asleep.includes(e.dataset.id))); }); box.classList.add('settled');
  if (cells && hotR) { const sw = hotR / dr.length; solo.style.height = Math.min(sw / 0.97, room + 10) + 'px'; solo.replaceChildren(...dr.map(i => h('div' + sk[i], { style: { width: sw + 'px', display: 'grid', justifyItems: 'center', height: '100%' } }, fImg(s().players[i].av, !gift)))); }
  t2.textContent = [c.rule === 'guess' ? (c.avg == null ? l.gsNone(name(c.guess)) : c.allRight ? l.gsAll(c.avg) : l.gsGives(name(c.guess), c.avg)) : c.avg == null ? l.noVotes : c.same ? l.same : c.mystery ? l.rule[c.rule] : dr.length > 2 && !all ? dr.map(name).join(', ') : '', c.asleep.length && c.avg != null && !all ? l.asleep(c.asleep.map(name)) : '', c.sup?.length ? l.slBy(c.sup.map(name)) : ''].filter(Boolean).join(' '); t2.style.fontSize = ''; fit(t2, 52, 30, room * 0.36);
  t1.textContent = txt; fit(t1, 300, 60, room - (t2.textContent ? t2.offsetHeight + 34 : 0)); hit(t1); say(txt);
  if (dr.length) { sfx.clink(); setTimeout(sfx.fanfare, 180); } else sfx.womp(); if (all || (c.avg ?? 0) >= 9) boom(150, 0.68, 0.7);
  await wait(900); if (live()) { $('.rnd').classList.add('stats'); $$('.bar .n').forEach(e => fit(e, 36, 14)); requestAnimationFrame(() => requestAnimationFrame(() => $$('.bars i').forEach(e => { e.style.width = e.dataset.v + '%'; }))); facts(); }
}
const cells10 = a => a.length > 10;
function stats() {
  const lang = s().set.lang; $('.bars').replaceChildren(h('h3', L().generous), ...game.stats().generous.slice(0, 6).map(x => h('div.bar', h('span.n.o', name(x.id)), h('div.e', h('i', { 'data-v': Math.min(100, Math.max(2, x.avg * 10)) }), h('b.o', num(x.avg, lang))))));
}
function facts() {
  const st = game.stats(), l = L(), lang = s().set.lang, g = st.generous, F = [], star = st.stars[0]; if (star) F.push(l.fStar(game.byId.get(star.id).name, num(star.avg, lang))); if (st.thirsty[0]?.drinks) F.push(l.fThirsty(name(st.thirsty[0].id), st.thirsty[0].drinks)); if (st.twins) F.push(l.fTwins(name(st.twins.a), name(st.twins.b), st.twins.match)); if (g.length > 2) F.push(l.fCold(name(g[g.length - 1].id), num(g[g.length - 1].avg, lang)));
  $('.tick .l').textContent = F.length ? F[s().r % F.length] : ''; const by = s().players[s().boss]; $('.tick .r').textContent = by && !s().set.auto ? l.nextBy(by.name) : '';
}
// Na konci sa striedajú výsledky a karty s typom každého hráča (po 4 na stranu): vľavo čísla, vpravo výrazné vlastnosti.
let finT = 0;
function typeCards(ids, ty) {
  const l = L(), lang = s().set.lang, sk = skins(), box = $('.typy'), n1 = x => num(x, lang); box.style.gridTemplateColumns = `repeat(${Math.min(2, ids.length)},minmax(0,1fr))`;
  box.replaceChildren(...ids.map((id, i) => { const t = ty[id], ages = ['y', 'm', 'o'].filter(k => t.A?.[k] != null).map(k => `${l.ageL[k]}: ${n1(t.A[k])}`).join(' · ');
    return h('div.ty1', { style: { '--c': av(s().players[id].av).bg, animationDelay: i * 0.1 + 's' } }, portrait(id, sk[id]), h('div.nn.o', name(id)), h('div.tt.o', l.typeOf(t)),
      h('div.bd', h('ul', t.F != null && t.M != null ? h('li', l.tSex(n1(t.F), n1(t.M))) : '', t.h != null && t.w != null ? h('li', l.tReg(n1(t.h), n1(t.w))) : '', ages ? h('li', ages) : '', h('li', l.tTop + ': ', h('b', t.top + ' ' + t.tv)), t.low ? h('li', l.tLow + ': ', h('b', t.low + ' ' + t.lv)) : ''),
        h('div.trs', ...(t.tr || []).map(x => h('span', l.trait(x))), t.odd ? h('p', l.tOdd(t.odd.id, t.odd.v, n1(t.odd.o))) : ''))); }));
  $$('.ty1 .nn').forEach(e => fit(e, 48, 24)); $$('.ty1 .tt').forEach(e => fit(e, 40, 20)); $$('.ty1 li').forEach(e => fit(e, 30, 16)); $$('.trs span').forEach(e => fit(e, 28, 16)); $$('.trs p').forEach(e => fit(e, 24, 14, 56));
}
function final() {
  const st = game.stats(), l = L(), lang = s().set.lang, g = st.generous, sk = skins(), h1 = $('.final h1'); h1.textContent = l.final;
  clearInterval(finT); const fin = $('.final'), ty = game.typesPub(), ids = joined(Object.keys(ty).map(i => s().players[i])).map(p => p.id), pages = []; fin.classList.remove('ty');
  for (let i = 0; i < ids.length; i += 4) pages.push(ids.slice(i, i + 4));
  let k = 0; if (pages.length) finT = setInterval(() => { if (s().ph !== 'final') { clearInterval(finT); fin.classList.remove('ty'); return; } k = (k + 1) % (pages.length + 1); const L2 = L(); if (k) { fin.classList.add('ty'); h1.textContent = L2.typesTitle; typeCards(pages[k - 1], ty); } else { fin.classList.remove('ty'); h1.textContent = L2.final; } sfx.flip(0); }, 12000); sfx.fanfare(); boom(200, 0.5, 0.75); setTimeout(() => boom(120, 0.8, 0.8), 700);
  const rows = g.slice(0, 8), rh = Math.min(96, (H - 300 - 48 - 70) / Math.max(5, rows.length)), tb = $('.table'); tb.style.setProperty('--rh', rh + 'px'); const nd = id => s().players[id].drinks;
  tb.replaceChildren(h('div.tr.hd', h('span'), h('span'), ...l.cols.map(x => h('span', x))), ...rows.map((x, i) => h('div.tr.o', { style: { animationDelay: i * 0.12 + 's', '--c': av(s().players[x.id].av).bg } }, h('span.rk', i + 1 + '.'), portrait(x.id, sk[x.id]), h('span.nn', name(x.id)), h('span', num(x.avg, lang)), h('span.dr', String(nd(x.id)), ico('pohar')))));
  const aw = (cls, t, ids, v, ...more) => h('div.aw' + cls, h('div.t', t), h('div.nm.o', ids.map(name).join(' + ')), h('div.v.o', v), ...more), A = [], th = st.thirsty[0], co = g[g.length - 1];
  if (th?.drinks) A.push(aw('.big', l.aThirsty, [th.id], l.times(th.drinks), fImg(s().players[th.id].av, true), ico('koruna', '.cr'))); if (g.length > 1) A.push(aw('', l.aCold, [co.id], l.points(num(co.avg, lang)))); if (st.rebel) A.push(aw('', l.aRebel, [st.rebel.id], '±' + num(st.rebel.d, lang))); if (st.twins) A.push(aw(st.rebel ? '.wide' : '', l.aTwins, [st.twins.a, st.twins.b], l.match(st.twins.match))); if (g[0] && A.length < 4) A.push(aw(A.length === 3 ? '.wide' : '', l.aGenerous, [g[0].id], l.points(num(g[0].avg, lang))));
  $('.aws').replaceChildren(...A); $$('.aw .nm').forEach(e => fit(e, e.closest('.big') ? 130 : 60, 28, e.closest('.big') ? 130 : 62));
  $('.stars').replaceChildren(h('h3.o', l.topStars), ...st.stars.slice(0, 3).map(x => { const p = game.byId.get(x.id); return h('div.star', h('img', { src: p.img, alt: '' }), h('b', p.name), h('span.o', num(x.avg, lang))); })); $$('.star b').forEach(e => fit(e, 34, 18)); }
function party() { const sk = skins(), a = joined(game.list).slice(0, 10), w = Math.min(230, (W - 80) / Math.max(1, a.length)); $('.party').replaceChildren(...a.map((p, i) => h('div.fi.dr', { style: { '--w': w + 'px', '--h': Math.min(270, w * 1.4) + 'px', '--d': `-${i * 0.17}s`, '--f': Math.min(44, w * 2.2 / Math.max(3, p.name.length)) + 'px' } }, h('div.w', { style: { width: '100%' } }, h('div.pic', h('div' + sk[p.id], { style: { position: 'absolute', inset: 0 } }, fImg(p.av, true)))), h('span.n.o', p.name)))); }
/* ---------- priebežné ---------- */
function frame() {
  const g = s(), now = Date.now(); if (g.ph === 'vote') { const left = g.until - now; bars.set(left / g.total); const sec = Math.max(0, Math.ceil(left / 1000)), sx = $('.secs'); if (sx.textContent !== String(sec)) { sx.textContent = sec; if (sec <= 5) hit(sx); } if (sec <= 5 && sec > 0 && was.t !== sec) { was.t = sec; sfx.tick(); } }
  if (g.ph === 'midnight') { const left = g.zero - now, sec = Math.ceil(left / 1000), c = $('.midnight .cnt'), l = L(); if (sec !== was.sec) { const first = was.sec == null || was.sec > 0; was.sec = sec; if (sec > 0) { c.className = 'cnt T'; c.style.fontSize = ''; c.textContent = sec; if (sec <= 10) { void c.offsetWidth; c.classList.add('hit'); sfx.knock(); say(String(sec)); } } else { if (first) { $('.midnight .lbl').textContent = ''; const y = new Date(g.zero + 36e5).getFullYear(); c.className = 'cnt T year hit'; $('.midnight').classList.add('ny'); party(); flash(); c.textContent = `${l.newYear} ${y}!`; fit(c, 270, 90, 480); say(`${l.newYear}!`); $('.midnight .lbl').textContent = l.midnightSub; } if (sec > -45 && sec % 2 === 0) { sfx.boom(); boom(90, 0.15 + Math.random() * 0.7, 0.45 + Math.random() * 0.3); } } } }
  const ck = $('.clock'), left = midnightAt ? midnightAt - now : -1, on = g.set.midnight && left > 0 && left < 36e5 * 3 && g.ph !== 'midnight'; if (ck.hidden === on) { ck.hidden = !on; stage.classList.toggle('has-clock', on); } if (on) { const t = Math.floor(left / 1000), tx = [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map(x => String(x).padStart(2, '0')).join(':').replace(/^00:/, ''); if (was.ck !== tx) { was.ck = tx; ck.replaceChildren(L().midnightIn, h('b', tx)); } }
  requestAnimationFrame(frame);
}
let saveAt = 0;
function flush() { if (!game.dirty) return; game.dirty = false; render(); net.setState(game.pub()); if (owner) { clearTimeout(saveAt); saveAt = setTimeout(save, 400); } }
const save = () => { if (owner) { store.set('kdv-game', { at: Date.now(), s: game.s }); store.set('kdv-seen', [...game.seen]); } };
/* ---------- ovládanie ---------- */
function controls() { const l = L(), b = $$('.ctl button'); b[0].textContent = l.soundTap; b[0].hidden = sfx.ready() || !s().set.sound; b[1].textContent = l.skipTv; b[1].hidden = !['look', 'vote'].includes(s().ph); b[2].textContent = l.settings; b[3].textContent = l.fullscreen; b[3].hidden = !!document.fullscreenElement; }
function panel() {
  const l = L(), sure = h('button', { onclick: () => { if (sure.dataset.y) { game.restart(); $('.panel').hidden = true; flush(); } else { sure.dataset.y = 1; sure.textContent = l.newGameSure; } } }, l.newGame), top = $('.panel').scrollTop;
  $('.panel').replaceChildren(h('h2.T', l.settings), settings(s().set, l, (k, v) => { game.setOpt(k, v); flush(); }), h('div', l.people(people.length)), h('div.acts', h('button', { onclick: () => { $('.panel').hidden = true; } }, l.close), s().hist.length ? h('button', { onclick: () => { $('.panel').hidden = true; game.finish(); flush(); } }, l.endGame) : '', sure, h('a', { href: 'credits.html', target: '_blank' }, l.credits))); $('.panel').scrollTop = top;
}
const toggle = () => { const p = $('.panel'); p.hidden = !p.hidden; if (!p.hidden) panel(); };
addEventListener('pointerdown', () => { sfx.unlock(); setTimeout(controls, 200); }); addEventListener('keydown', () => { sfx.unlock(); setTimeout(controls, 200); });
$('.ctl').onclick = e => { const a = e.target.dataset.a; if (a === 'set') toggle(); if (a === 'skip') { game.skip(); flush(); } if (a === 'fs') document.documentElement.requestFullscreen?.().catch(() => { }); };
addEventListener('fullscreenchange', controls);
addEventListener('keydown', e => { if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return; const inp = e.target.closest?.('button,a'); if ([' ', 'Enter', 'ArrowRight', 'PageDown'].includes(e.key) && !inp) { e.preventDefault(); if ($('.panel').hidden) { game.next(); flush(); } } else if (e.key === 'n' || e.key === 's') toggle(); else if ((e.key === 'x' || e.key === 'Delete') && $('.panel').hidden) { game.skip(); flush(); } else if (e.key === 'Escape') $('.panel').hidden = true; else if (e.key === 'f') document.documentElement.requestFullscreen?.().catch(() => { }); else if (e.key === 'x') { game.skip(); flush(); } });
let idle; const wake = () => { document.body.classList.remove('idle'); document.body.classList.add('live'); clearTimeout(idle); idle = setTimeout(() => { document.body.classList.remove('live'); if ($('.panel').hidden) document.body.classList.add('idle'); }, 3000); }; addEventListener('pointermove', wake);
addEventListener('resize', () => { size(); $('.t1').dataset.v = ''; if (s().ph === 'result') was.key = null; if (s().ph === 'final') was.key = null; game.mark(); flush(); });
addEventListener('pagehide', save);
// Časovač vo workeri beží aj vtedy, keď je karta na chvíľu v pozadí.
const beat = () => { game.tick(); flush(); };
try { new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),100)']))).onmessage = beat; } catch { setInterval(beat, 100); }
keepAwake(); size(); [...STAGES, 'pivnica', 'polnoc'].forEach(x => { new Image().src = `img/bg/${x}.webp`; }); if (s().cur && s().ph === 'result') was.key = null; game.mark(); flush(); requestAnimationFrame(frame);
if (Q.has('test')) window.__game = game;
