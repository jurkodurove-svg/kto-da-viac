export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
// h('div.card', { onclick }, 'text', child): text ide vždy cez textContent, mená hráčov nemôžu vložiť HTML
export function h(sel, props, ...kids) {
  const [tag, ...cls] = sel.split('.'), e = document.createElement(tag || 'div'); if (cls.length) e.className = cls.join(' ');
  if (props && (typeof props !== 'object' || props.nodeType || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) { if (v == null || v === false) continue; if (k === 'style') for (const [a, b] of Object.entries(v)) a.startsWith('--') ? e.style.setProperty(a, b) : (e.style[a] = b); else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v); }
  for (const c of kids.flat(9)) if (c != null && c !== false) e.append(c); return e;
}
export let AV = []; const avBy = new Map();
export async function loadAvatars() { AV = await (await fetch('img/avatars.json')).json(); AV.forEach(a => avBy.set(a.id, a)); return AV; }
export const av = id => avBy.get(id) || AV[0] || { id: 'diviak', bg: '#E22B3C', sk: 'Diviak', en: 'Wild boar' };
// Bojovník v dvoch pózach (drink = práve pije), jeho portrét a ikonky predmetov.
export const avImg = id => h('img.av', { src: `img/h/${av(id).id}.webp`, alt: '', draggable: false });
export const fImg = (id, drink) => h('img.ft' + (drink ? '.dk' : ''), { src: `img/f/${av(id).id}${drink ? '-d' : ''}.webp`, alt: '', draggable: false });
export const ico = (n, cls = '') => h('img.ic' + cls, { src: `img/i/${n}.webp`, alt: '', draggable: false });
// Ubúdajúci pás energie. set(0..1) = koľko času zostáva.
export function timer() { const e = h('div.timer', { 'aria-hidden': 'true' }, h('i')); return { el: e, set: p => e.style.setProperty('--p', Math.max(0, Math.min(1, p)).toFixed(4)) }; }
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export async function keepAwake() { let l = null; const get = async () => { try { if (document.visibilityState === 'visible' && navigator.wakeLock) l = await navigator.wakeLock.request('screen'); } catch { } }; document.addEventListener('visibilitychange', get); document.addEventListener('pointerdown', () => { if (!l || l.released) get(); }); get(); }
// Zmenší písmo, kým sa text nezmestí.
export function fit(el, max, min = 40, maxH = Infinity) { let s = max; el.style.fontSize = s + 'px'; while (s > min && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > maxH)) el.style.fontSize = (s -= Math.max(2, s * 0.05)) + 'px'; }
// Spoločné nastavenia: TV panel aj mobil toho, kto má joystick.
export function settings(set, L, onSet) {
  return h('div.opts', Object.entries(L.set).map(([k, [label, opts]]) => h('div.opt', h('b', label), h('div.seg', Object.keys(opts).sort((a, b) => k === 'who' || k === 'where' || k === 'lang' ? 0 : k === 'time' ? a - b : 0).map(o => {
    const v = o === 'true' ? true : o === 'false' ? false : k === 'time' ? +o : o;
    return h('button', { type: 'button', 'aria-pressed': String(set[k] === v), onclick: () => onSet(k, v) }, opts[o]);
  })))));
}
// Konfety: štvorčeky ako z hracieho automatu.
export function confetti(canvas) {
  const c = canvas.getContext('2d'), col = ['#E22B3C', '#FFE600', '#19A35B', '#2D7BE8', '#FFFFFF', '#FF8A1F', '#C04BE8']; let P = [], raf = 0, last = 0;
  const step = t => { const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t; const W = canvas.width, H = canvas.height; c.clearRect(0, 0, W, H);
    P = P.filter(p => p.y < H + 60); for (const p of P) { p.vy += 900 * dt; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.w * dt; p.f += p.fw * dt; const q = p.s; c.save(); c.translate(Math.round(p.x / 6) * 6, Math.round(p.y / 6) * 6); c.fillStyle = p.c; c.fillRect(-q / 2, -q / 2, q, Math.max(4, q * Math.abs(Math.cos(p.f)))); c.restore(); }
    raf = P.length ? requestAnimationFrame(step) : 0; if (!raf) c.clearRect(0, 0, W, H); };
  return (n = 120, fx = 0.5, fy = 0.6) => { if (reduced()) return; canvas.width = canvas.clientWidth; canvas.height = canvas.clientHeight; const W = canvas.width, H = canvas.height;
    for (let i = 0; i < n && P.length < 500; i++) { const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.1, v = H * (0.7 + Math.random() * 1.1);
      P.push({ x: W * fx, y: H * fy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, a: 0, w: (Math.random() - 0.5) * 9, f: 0, fw: 4 + Math.random() * 8, c: col[i % col.length], s: 12 + Math.floor(Math.random() * 4) * 6 }); }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } };
}
