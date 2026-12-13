/* Квант Майнинг — Засварын платформ (SPA) */
(() => {
'use strict';

// ---------------- helpers ----------------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = v => v == null ? '' : String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { me: null, meta: null, users: [], unread: { channels: [], events: 0 }, timers: [] };

async function api(path, opts = {}) {
  const o = { method: opts.method || 'GET', headers: {}, credentials: 'same-origin' };
  if (opts.body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
  const r = await fetch('/api' + path, o);
  if (r.status === 401 && path !== '/login') { S.me = null; renderLogin(); throw new Error('Нэвтэрнэ үү'); }
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error((data && data.error) || 'Алдаа гарлаа');
  return data;
}
function toast(msg, err) {
  const d = document.createElement('div');
  d.textContent = msg; if (err) d.className = 'err';
  $('#toast').appendChild(d);
  setTimeout(() => d.remove(), 2800);
}
const fail = e => toast(e.message || String(e), true);

const MONTHS = ['1-р сар', '2-р сар', '3-р сар', '4-р сар', '5-р сар', '6-р сар', '7-р сар', '8-р сар', '9-р сар', '10-р сар', '11-р сар', '12-р сар'];
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
function fmtDate(iso) { if (!iso) return '—'; const [y, m, d] = iso.slice(0, 10).split('-'); return `${y}.${m}.${d}`; }
function daysBetween(a, b) { if (!a) return null; return Math.round((new Date((b || today()) + 'T00:00:00') - new Date(a.slice(0, 10) + 'T00:00:00')) / 864e5); }
function ago(ts) {
  const s = (Date.now() - new Date(ts)) / 1000;
  if (s < 60) return 'дөнгөж сая';
  if (s < 3600) return `${Math.floor(s / 60)} мин өмнө`;
  if (s < 86400) return `${Math.floor(s / 3600)} цагийн өмнө`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} өдрийн өмнө`;
  return fmtDate(new Date(ts).toISOString());
}
function hhmm(ts) { const d = new Date(ts); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
const COLORS = ['#0EA5E9', '#6366F1', '#F59E0B', '#10B981', '#EF4444', '#8B5CF6', '#EC4899', '#14B8A6', '#F97316', '#0B1C36'];
function avatar(name, size = 36) {
  const n = name || '?';
  const u = (S.users || []).find(x => x.name === n) || (S.me && S.me.name === n ? S.me : null);
  if (u && u.avatar_id) return `<img class="av" src="/img/${u.avatar_id}" alt="" style="width:${size}px;height:${size}px;object-fit:cover;padding:0;background:#e6ebf2">`;
  const base = n.includes('.') ? n.split('.').slice(1).join('.') : n;
  let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `<div class="av" style="width:${size}px;height:${size}px;background:${COLORS[h % COLORS.length]};font-size:${Math.round(size * .36)}px">${esc(base.slice(0, 2))}</div>`;
}
// square crop + compress for profile photos
function squareImage(file, size = 320) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => { const im = new Image(); im.onload = () => {
      const s = Math.min(im.width, im.height); const c = document.createElement('canvas'); c.width = c.height = size;
      c.getContext('2d').drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, size, size);
      res(c.toDataURL('image/jpeg', .82)); }; im.onerror = rej; im.src = fr.result; };
    fr.onerror = rej; fr.readAsDataURL(file);
  });
}
async function uploadAvatar(file, userId) {
  const data = await squareImage(file);
  const { id } = await api('/images', { method: 'POST', body: { data } });
  await api(userId && userId !== S.me.id ? `/users/${userId}/avatar` : '/me/avatar', { method: 'POST', body: { image_id: id } });
  S.users = await api('/users'); S.me = await api('/me');
}
const isAdmin = () => S.me && S.me.role === 'admin';
const stageLabel = k => (S.meta.stages.find(s => s.key === k) || {}).label || k;
const partLabel = p => p.label || (S.meta.partKinds.find(k => k.key === p.kind) || {}).label || p.kind;
const workLabel = k => (S.meta.works.find(w => w.key === k) || {}).label || k;
const partStatusLabel = k => (S.meta.partStatus.find(s => s.key === k) || {}).label || k;

// ---------------- icons ----------------
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  board: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="11" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/>',
  truck: '<path d="M2 6h11v10H2zM13 10h4l4 4v2h-8z"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.6A8 8 0 1 1 21 12z"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 21a2 2 0 0 0 4 0"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2 .7 3.2 2.4 3.5 5.2"/>',
  archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  img: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.8"/><path d="M21 16l-5-5-9 9"/>',
  send: '<path d="M4 12l16-8-6 16-2.5-6.5z"/>',
  phone: '<path d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.5"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0 5 5L21 13l-8 8-3-3 8-8-1.3-1.3a4 4 0 0 1-5-5L13 2z" transform="rotate(0)"/>',
  cog: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  done: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
  repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  print: '<path d="M6 9V3h12v6M6 18H4a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2"/><rect x="6" y="14" width="12" height="7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
};
const ic = (n, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[n] || ''}</svg>`;

// ---------------- modal ----------------
function modal(html, onMount) {
  const root = $('#modal-root');
  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.innerHTML = `<div class="md">${html}</div>`;
  ov.addEventListener('click', e => { if (e.target === ov) close(); });
  root.appendChild(ov);
  function close() { ov.remove(); }
  $$('[data-close]', ov).forEach(b => b.onclick = close);
  if (onMount) onMount(ov.firstChild, close);
  return close;
}
function confirmBox(text, okText = 'Тийм', danger) {
  return new Promise(res => {
    modal(`<h3>Баталгаажуулах</h3><p>${text}</p><div class="acts"><button class="btn" data-close>Болих</button><button class="btn ${danger ? 'danger' : 'pri'}" id="ok">${okText}</button></div>`,
      (el, close) => { $('#ok', el).onclick = () => { close(); res(true); }; $$('[data-close]', el).forEach(b => b.addEventListener('click', () => res(false))); });
  });
}
function lightbox(src) {
  const d = document.createElement('div'); d.className = 'lightbox'; d.innerHTML = `<img src="${src}">`;
  d.onclick = () => d.remove(); document.body.appendChild(d);
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') { const ovs = $$('#modal-root .ov'); if (ovs.length) ovs[ovs.length - 1].remove(); const lb = $('.lightbox'); if (lb) lb.remove(); } });
document.addEventListener('click', e => { const im = e.target.closest('img[data-zoom]'); if (im) lightbox(im.src); });

// image compress & upload
function compress(file, max = 1400, q = 0.72) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => {
      const im = new Image();
      im.onload = () => {
        let { width: w, height: h } = im;
        const k = Math.min(1, max / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k);
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(im, 0, 0, w, h);
        res(c.toDataURL('image/jpeg', q));
      };
      im.onerror = rej; im.src = fr.result;
    };
    fr.onerror = rej; fr.readAsDataURL(file);
  });
}


// ---------------- push notifications ----------------
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function b64ToU8(b) { const p = '='.repeat((4 - b.length % 4) % 4); const s = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...s].map(c => c.charCodeAt(0))); }
async function swReg() { if (!('serviceWorker' in navigator)) return null; try { return await navigator.serviceWorker.register('/sw.js'); } catch (e) { return null; } }
async function pushState() {
  if (!pushSupported()) return isIOS() && !isStandalone() ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await swReg(); const sub = reg && await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}
async function enablePush() {
  const reg = await swReg(); if (!reg) throw new Error('Энэ төхөөрөмж мэдэгдэл дэмжихгүй байна');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Мэдэгдлийн зөвшөөрөл өгөөгүй байна');
  const { key } = await api('/push/key');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(key) });
  await api('/push/subscribe', { method: 'POST', body: { sub: sub.toJSON() } });
}
async function disablePush() {
  const reg = await swReg(); const sub = reg && await reg.pushManager.getSubscription();
  if (sub) { await api('/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }); await sub.unsubscribe(); }
}
async function pushBanner(el) {
  const st = await pushState();
  if (st === 'on' || st === 'unsupported' || localStorage.getItem('qz_push_dismiss') === '1') return;
  const msg = st === 'ios-install' ? 'Мэдэгдэл авахын тулд эхлээд аппыг нүүр дэлгэцэндээ нэмнэ үү: Safari → «Хуваалцах» → «Add to Home Screen». Дараа нь нүүр дэлгэцнээс нээгээд энд мэдэгдлээ асаана.'
    : st === 'denied' ? 'Мэдэгдэл хаалттай байна. Утасныхаа тохиргооноос энэ апп/сайтын мэдэгдлийг зөвшөөрнө үү.'
    : 'Шинэ чат, ажлын шинэчлэлийн мэдэгдлийг утсандаа авах уу?';
  const d = document.createElement('div');
  d.className = 'alert blue mb';
  d.innerHTML = `${ic('bell')}<div style="flex:1">${msg}${st === 'off' ? `<div class="row mt" style="gap:8px;margin-top:8px"><button class="btn pri sm" id="pon">Мэдэгдэл асаах</button></div>` : ''}</div><button class="btn ghost sm" id="pdis" title="Хаах">${ic('x')}</button>`;
  el.prepend(d);
  $('#pdis', d).onclick = () => { localStorage.setItem('qz_push_dismiss', '1'); d.remove(); };
  if ($('#pon', d)) $('#pon', d).onclick = async () => { try { await enablePush(); toast('Мэдэгдэл асаалаа 🔔'); d.remove(); } catch (e) { fail(e); } };
}

// ---------------- login ----------------
async function renderLogin() {
  stopTimers();
  const users = await fetch('/api/login-users').then(r => r.json()).catch(() => []);
  const groups = {};
  users.forEach(u => (groups[u.branch || 'Бусад'] = groups[u.branch || 'Бусад'] || []).push(u));
  const saved = localStorage.getItem('qz_last_user');
  $('#root').innerHTML = `<div class="login"><div class="login-card">
    <img class="login-logo" src="/logo.png" alt="Квант Майнинг">
    <h1>Засварын платформ</h1>
    <p class="sub">Цахилгаан хөдөлгүүр, генераторын засвар үйлчилгээ</p>
    <form id="lf">
      <div class="field"><label class="f">Ажилтан</label>
        <select class="in" id="lu" required><option value="">— Нэрээ сонгоно уу —</option>
        ${Object.entries(groups).map(([g, us]) => `<optgroup label="${esc(g)}">${us.map(u => `<option value="${u.id}" ${String(u.id) === saved ? 'selected' : ''}>${esc(u.name)} — ${esc(u.position || '')}</option>`).join('')}</optgroup>`).join('')}
        </select></div>
      <div class="field"><label class="f">Нууц үг</label>
        <input class="in" id="lp" type="password" inputmode="numeric" autocomplete="current-password" required placeholder="••••••"></div>
      <button class="btn pri block" id="lb">Нэвтрэх</button>
      <p class="hint" style="text-align:center;margin-top:12px">Нууц үгээ мэдэхгүй бол админаас авна уу.</p>
    </form></div>
    <div class="foot">© Квант Майнинг ХХК · Улаанбаатар · Багануур</div></div>`;
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    const b = $('#lb'); b.disabled = true;
    try {
      await api('/login', { method: 'POST', body: { user_id: Number($('#lu').value), password: $('#lp').value } });
      localStorage.setItem('qz_last_user', $('#lu').value);
      await boot();
    } catch (er) { fail(er); b.disabled = false; }
  };
  if (saved) $('#lp').focus();
}

// ---------------- shell ----------------
const NAV = [
  { grp: 'Үндсэн' },
  { h: '#/', k: 'home', t: 'Хяналтын самбар', i: 'home' },
  { h: '#/jobs', k: 'jobs', t: 'Засварын ажлууд', i: 'board' },
  { h: '#/bn', k: 'bn', t: 'Багануур салбар', i: 'truck' },
  { h: '#/chat', k: 'chat', t: 'Чат', i: 'chat', badge: 'chat' },
  { h: '#/feed', k: 'feed', t: 'Мэдэгдэл', i: 'bell', badge: 'events' },
  { grp: 'Бүртгэл' },
  { h: '#/archive', k: 'archive', t: 'Засварын түүх', i: 'archive' },
  { h: '#/staff', k: 'staff', t: 'Ажилтнууд', i: 'users' },
  { grp: 'Систем' },
  { h: '#/share', k: 'share', t: 'Хуваалцах (QR)', i: 'qr' },
  { h: '#/settings', k: 'settings', t: 'Тохиргоо', i: 'gear' },
];
function badgeCount(b) {
  if (b === 'chat') return S.unread.channels.reduce((a, c) => a + c.n, 0);
  if (b === 'events') return S.unread.events;
  return 0;
}
function shell(key, title, opts = {}) {
  const nav = NAV.map(n => n.grp ? `<div class="grp">${n.grp}</div>` :
    `<a class="nav ${n.k === key ? 'on' : ''}" href="${n.h}">${ic(n.i)}<span>${n.t}</span>${n.badge && badgeCount(n.badge) ? `<span class="cnt">${badgeCount(n.badge)}</span>` : ''}</a>`).join('');
  const bn = [['#/', 'home', 'Самбар', 'home'], ['#/jobs', 'jobs', 'Ажлууд', 'board'], ['#/bn', 'bn', 'Багануур', 'truck'], ['#/chat', 'chat', 'Чат', 'chat'], ['#/menu', 'menu', 'Цэс', 'menu']];
  const chatN = badgeCount('chat');
  $('#root').innerHTML = `<div class="shell">
    <aside class="side"><div class="brand"><img src="/logo.png" alt=""><small>ЗАСВАРЫН ПЛАТФОРМ · УБ · БАГАНУУР</small></div>
      <nav>${nav}</nav>
      <div class="me">${avatar(S.me.name, 34)}<div><b>${esc(S.me.name)}</b><small>${esc(S.me.position || '')}${isAdmin() ? ' · Админ' : ''}</small></div></div></aside>
    <div class="main">
      <header class="top">
        ${opts.back ? `<a class="iconbtn back" href="${opts.back}" style="display:grid">${ic('back')}</a>` : `<img class="mtop-logo" src="/logo.png" alt="" style="filter:brightness(0) invert(1);opacity:.95">`}
        <h2>${esc(title)}</h2><div class="sp"></div>${opts.actions || ''}
        <a class="iconbtn" href="#/feed" title="Мэдэгдэл">${ic('bell')}${S.unread.events ? `<span class="cnt dot">${S.unread.events > 99 ? '99+' : S.unread.events}</span>` : ''}</a>
      </header>
      <div class="page" id="page"></div>
    </div>
    <nav class="bottom">${bn.map(([h, k, t, i]) => `<a href="${h}" class="${k === key || (k === 'menu' && ['staff', 'archive', 'share', 'settings', 'feed'].includes(key)) ? 'on' : ''}">${ic(i)}<span>${t}</span>${k === 'chat' && chatN ? `<span class="cnt">${chatN}</span>` : ''}</a>`).join('')}</nav>
  </div>`;
  return $('#page');
}
function refreshBadges() {
  // lightweight in-place update of counters
  const ev = S.unread.events, ch = badgeCount('chat');
  $$('.side a.nav').forEach(a => {
    const n = NAV.find(x => x.h === a.getAttribute('href'));
    if (!n || !n.badge) return;
    let c = $('.cnt', a); const v = badgeCount(n.badge);
    if (v) { if (!c) { c = document.createElement('span'); c.className = 'cnt'; a.appendChild(c); } c.textContent = v; } else if (c) c.remove();
  });
  const bell = $('.top a[href="#/feed"]');
  if (bell) { let c = $('.cnt', bell); if (ev) { if (!c) { c = document.createElement('span'); c.className = 'cnt dot'; bell.appendChild(c); } c.textContent = ev > 99 ? '99+' : ev; } else if (c) c.remove(); }
  const bc = $('.bottom a[href="#/chat"]');
  if (bc) { let c = $('.cnt', bc); if (ch) { if (!c) { c = document.createElement('span'); c.className = 'cnt'; bc.appendChild(c); } c.textContent = ch; } else if (c) c.remove(); }
}
async function pollUnread() {
  try { S.unread = await api('/unread'); refreshBadges(); } catch (e) { }
}
function stopTimers() { S.timers.forEach(t => clearInterval(t)); S.timers = []; }
function every(ms, fn) { S.timers.push(setInterval(fn, ms)); }

// ---------------- router ----------------
async function route() {
  if (!S.me) return;
  stopTimers();
  $('#modal-root').innerHTML = '';
  every(20000, pollUnread);
  const h = (location.hash.replace(/^#/, '') || '/').split('?')[0];
  const parts = h.split('/').filter(Boolean);
  window.scrollTo(0, 0);
  try {
    if (!parts.length) return await pageHome();
    switch (parts[0]) {
      case 'jobs': return await pageJobs();
      case 'job': return await pageJob(Number(parts[1]), parts[2]);
      case 'new': return await pageNew();
      case 'bn': return await pageBn();
      case 'chat': return await pageChat(parts[1] ? decodeURIComponent(parts[1]) : null);
      case 'feed': return await pageFeed();
      case 'archive': return await pageArchive();
      case 'staff': return await pageStaff();
      case 'share': return pageShare();
      case 'settings': return pageSettings();
      case 'menu': return pageMenu();
      default: return await pageHome();
    }
  } catch (e) { if (S.me) { console.error(e); fail(e); } }
}
window.addEventListener('hashchange', route);
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (S.me && hiddenAt && Date.now() - hiddenAt > 30000 && !$('#modal-root .ov') && !(document.activeElement && /TEXTAREA|INPUT/.test(document.activeElement.tagName))) { pollUnread(); route(); }
});

// ---------------- job card ----------------
function jobFlags(j) {
  const bnOut = (j.parts || []).filter(p => p.status !== 'returned');
  const days = j.stage === 'delivered' ? daysBetween(j.received_date, j.delivered_date) : daysBetween(j.received_date);
  return { bnOut, days };
}
function jobChips(j, full) {
  const { bnOut } = jobFlags(j);
  const out = [];
  if (j.warranty_return) out.push(`<span class="chip red">${ic('shield', 'ic')} Баталгаат хугацаанд ирсэн</span>`);
  if (j.repair_type) out.push(`<span class="chip ${j.repair_type === 'Баталгаат засвар' ? 'red' : 'blue'}">${esc(j.repair_type)}</span>`);
  else if (j.stage !== 'delivered') out.push(`<span class="chip">Төрөл тодорхойгүй</span>`);
  if (j.visit_no > 1) out.push(`<span class="chip yellow">${j.visit_no} дахь удаа</span>`);
  if (bnOut.length) out.push(`<span class="chip orange">Багануурт ${bnOut.length} эд анги</span>`);
  if (j.hold) out.push(`<span class="chip purple">${esc(S.meta.holds[j.hold] || j.hold)}</span>`);
  if (j.outcome === 'unrepairable') out.push(`<span class="chip">Засварлах боломжгүй</span>`);
  if (j.needs_review && full) out.push(`<span class="chip yellow">Шатыг шалгана уу</span>`);
  return out.join('');
}
function jobCard(j) {
  const { bnOut, days } = jobFlags(j);
  const cls = j.outcome ? 'unr' : j.warranty_return || j.repair_type === 'Баталгаат засвар' ? 'warr' : j.hold ? 'hold' : bnOut.length ? 'bn' : '';
  return `<a class="jc ${cls}" href="#/job/${j.id}">
    <div class="t"><span class="code">${esc(j.code)}</span>${j.equip_type === 'generator' ? '<span class="chip">Генератор</span>' : j.equip_type === 'part' ? '<span class="chip">Эд анги</span>' : ''}
      ${days != null ? `<span class="days" title="Ирснээс хойш">${ic('clock', 'ic')} ${days} хоног</span>` : ''}</div>
    <div class="model">${esc(j.model || 'Модель тодорхойгүй')}</div>
    <div class="ser">${esc(j.serial || '—')} · ${esc(j.customer || '')}</div>
    <div class="chips">${jobChips(j)}</div></a>`;
}

// ---------------- dashboard ----------------
const EV_STYLE = {
  created: ['plus', '#E5F7FD', '#0B7EA6'], stage: ['board', '#EEF2FF', '#4F46E5'], part: ['truck', '#FFF2E3', '#C2620A'],
  task: ['check', '#E8F7EE', '#16A34A'], warranty: ['shield', '#FDECEC', '#DC2626'], repeat: ['repeat', '#FEF6E0', '#B7791F'],
  photo: ['img', '#F1EBFE', '#7C3AED'], update: ['edit', '#F2F5F9', '#475569'], system: ['bolt', '#F2F5F9', '#475569'],
};
function feedItem(e, showJob = true) {
  const [i, bg, fg] = EV_STYLE[e.kind] || EV_STYLE.update;
  const inner = `<div class="dot" style="background:${bg};color:${fg}">${ic(i)}</div><div><div class="tx">${showJob && e.job_code ? `<b>${esc(e.job_code)}</b> · ` : ''}${esc(e.text)}</div>
    <div class="meta">${e.user_name ? esc(e.user_name) + ' · ' : ''}${ago(e.at)}</div></div>`;
  return showJob && e.job_id ? `<a class="it" href="#/job/${e.job_id}">${inner}</a>` : `<div class="it">${inner}</div>`;
}
async function pageHome() {
  const page = shell('home', 'Хяналтын самбар', { actions: isAdmin() ? `<a class="btn pri sm" href="#/new">${ic('plus')}<span class="hide-m">Ажил нэмэх</span></a>` : '' });
  page.innerHTML = '<div class="spinner"></div>';
  const [d, ev] = await Promise.all([api('/dashboard'), api('/events?limit=12')]);
  const hour = new Date().getHours();
  const greet = hour >= 5 && hour < 12 ? 'Өглөөний мэнд' : hour >= 12 && hour < 18 ? 'Өдрийн мэнд' : 'Оройн мэнд';
  const order = S.meta.stages.filter(s => s.key !== 'delivered');
  const max = Math.max(1, ...d.stages.map(s => s.n));
  const sn = k => (d.stages.find(s => s.key === k || s.stage === k) || {}).n || 0;
  const now = new Date();
  page.innerHTML = `
    <div class="hello">${avatar(S.me.name, 44)}<div><h1>${greet}, ${esc(S.me.name.split('.').pop())}!</h1>
      <p>${now.getFullYear()} оны ${MONTHS[now.getMonth()]}ын ${now.getDate()} · Засварт одоо <b style="color:#fff">${d.active}</b> ажил явж байна</p></div></div>
    <div class="grid g4">
      ${kpi('Засварт байгаа', d.active, 'Идэвхтэй ажил', 'wrench', '#E5F7FD', '#0B7EA6', '#/jobs')}
      ${kpi('Багануурт байгаа', d.atBn, 'Засварт явсан эд анги', 'truck', '#FFF2E3', '#C2620A', '#/bn')}
      ${kpi('Энэ сард ирсэн', d.recvMonth, `${now.getFullYear()} онд нийт ${d.yearJobs}`, 'box', '#EEF2FF', '#4F46E5', '#/archive')}
      ${kpi('Энэ сард хүлээлгэн өгсөн', d.delivMonth, 'Засвар дууссан', 'done', '#E8F7EE', '#16A34A', '#/archive')}
    </div>
    <div class="grid g2 mt">
      <div class="card pad"><h3 class="sec">${ic('board')} Ажлууд аль шатандаа явж байна<span class="sp"></span><a class="btn sm" href="#/jobs">Самбар харах</a></h3>
        <div class="pipe">${order.map(s => `<a href="#/jobs?stage=${s.key}"><span>${esc(s.label)}</span><span class="bar"><i style="width:${sn(s.key) / max * 100}%;${s.key === 'baganuur' ? 'background:var(--orange)' : ''}"></i></span><span class="n">${sn(s.key)}</span></a>`).join('')}
        ${d.unrepairable ? `<a href="#/jobs?stage=unrepairable"><span>Засварлах боломжгүй</span><span class="bar"><i style="width:${d.unrepairable / max * 100}%;background:#94a3b8"></i></span><span class="n">${d.unrepairable}</span></a>` : ''}</div>
        <hr class="sep"><div class="row wrap" style="gap:6px">${d.byType.map(t => `<span class="chip ${t.t === 'Баталгаат засвар' ? 'red' : 'blue'}">${esc(t.t)}: ${t.n}</span>`).join('')}</div>
      </div>
      <div class="card pad"><h3 class="sec">${ic('alert')} Анхаарах ажлууд</h3>
        ${d.attention.length ? `<div class="list">${d.attention.slice(0, 8).map(j => {
          const why = [];
          if (j.warranty_return) why.push('<span class="chip red">Баталгаат хугацаанд</span>');
          if (j.hold) why.push(`<span class="chip purple">${esc(S.meta.holds[j.hold])}</span>`);
          if (j.outcome) why.push('<span class="chip">Засварлах боломжгүй — шийдвэр хүлээж байна</span>');
          if (j.needs_review) why.push('<span class="chip yellow">Шатыг тохируулна уу</span>');
          if (j.days > 60) why.push(`<span class="chip orange">${j.days} хоног болж байна</span>`);
          return `<a class="att" href="#/job/${j.id}"><b class="code">${esc(j.code)}</b><div style="min-width:0;flex:1"><div class="small" style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(j.model || '')}</div><div class="row wrap" style="gap:4px;margin-top:3px">${why.join('')}</div></div></a>`;
        }).join('')}</div>${d.attention.length > 8 ? `<div class="hint mt">Нийт ${d.attention.length} ажил анхаарал шаардаж байна.</div>` : ''}` : '<div class="empty">Анхаарах зүйл алга 👍</div>'}
      </div>
    </div>
    <div class="grid g2 mt">
      <div class="card pad"><h3 class="sec">${ic('bell')} Сүүлийн үйл явдал<span class="sp"></span><a class="btn sm" href="#/feed">Бүгд</a></h3>
        <div class="feed">${ev.length ? ev.map(e => feedItem(e)).join('') : '<div class="empty">Одоогоор үйл явдал алга</div>'}</div></div>
      <div class="card pad"><h3 class="sec">${ic('users')} Захиалагчаар (засварт байгаа)</h3>
        <div class="pipe">${d.byCustomer.map(c => `<a href="#/jobs?customer=${encodeURIComponent(c.c)}"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.c)}</span><span class="bar"><i style="width:${c.n / Math.max(1, d.byCustomer[0]?.n || 1) * 100}%;background:#6366F1"></i></span><span class="n">${c.n}</span></a>`).join('') || '<div class="empty">—</div>'}</div></div>
    </div>`;
  pushBanner(page).catch(() => {});
  every(60000, () => { if (location.hash === '' || location.hash === '#/') pageHome(); });
}
function kpi(lbl, val, sub, i, bg, fg, href) {
  return `<a class="card kpi" href="${href}"><span class="lbl">${lbl}</span><span class="val">${val}</span><span class="sub">${sub}</span><span class="ico" style="background:${bg};color:${fg}">${ic(i)}</span></a>`;
}

// ---------------- jobs board ----------------
async function pageJobs() {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const view = localStorage.getItem('qz_view') || (innerWidth < 700 ? 'list' : 'board');
  const page = shell('jobs', 'Засварын ажлууд', { actions: isAdmin() ? `<a class="btn pri sm" href="#/new">${ic('plus')}<span class="hide-m">Ажил нэмэх</span></a>` : '' });
  page.innerHTML = '<div class="spinner"></div>';
  const jobs = await api('/jobs?scope=active');
  const st = { q: params.get('q') || '', customer: params.get('customer') || '', type: '', stage: params.get('stage') || '', view };
  page.innerHTML = `<div class="toolbar">
      <input class="in" id="fq" placeholder="Хайх: дугаар, сериал, модель…" value="${esc(st.q)}">
      <select class="in" id="fc"><option value="">Бүх захиалагч</option>${[...new Set(jobs.map(j => j.customer).filter(Boolean))].sort().map(c => `<option ${c === st.customer ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <select class="in" id="ft"><option value="">Бүх төрөл</option>${S.meta.repairTypes.map(t => `<option>${t}</option>`).join('')}<option value="none">Төрөл тодорхойгүй</option></select>
      <div class="seg" id="fv"><button data-v="board" class="${view === 'board' ? 'on' : ''}">${ic('board', 'ic')} Самбар</button><button data-v="list" class="${view === 'list' ? 'on' : ''}">${ic('list', 'ic')} Жагсаалт</button></div>
    </div>
    ${st.stage ? `<div class="alert blue mb">${ic('board')}<div>Шүүлтүүр: <b>${st.stage === 'unrepairable' ? 'Засварлах боломжгүй' : esc(stageLabel(st.stage))}</b> <a href="#/jobs" class="b" style="margin-left:8px;text-decoration:underline">Арилгах</a></div></div>` : ''}
    <div id="jl"></div>`;
  const draw = () => {
    const qq = st.q.trim().toLowerCase();
    let list = jobs.filter(j => (!qq || [j.code, j.serial, j.model, j.customer, j.note].some(v => (v || '').toLowerCase().includes(qq)))
      && (!st.customer || j.customer === st.customer)
      && (!st.type || (st.type === 'none' ? !j.repair_type : j.repair_type === st.type))
      && (!st.stage || (st.stage === 'unrepairable' ? j.outcome : (j.stage === st.stage && !j.outcome))));
    const el = $('#jl');
    if (st.view === 'board') {
      const cols = S.meta.stages.filter(s => s.key !== 'delivered').map(s => ({ ...s, jobs: list.filter(j => j.stage === s.key && !j.outcome) }));
      cols.push({ key: 'unr', label: 'Засварлах боломжгүй', jobs: list.filter(j => j.outcome) });
      const color = { baganuur: 'var(--orange)', unr: '#94a3b8', ready: 'var(--green)' };
      el.innerHTML = `<div class="board">${cols.filter(c => c.jobs.length || !st.stage).map(c => `<div class="colm"><div class="hd"><i style="background:${color[c.key] || 'var(--brand)'}"></i>${esc(c.label)}<span class="n">${c.jobs.length}</span></div>
        ${c.jobs.map(jobCard).join('') || '<div class="empty xs">Хоосон</div>'}</div>`).join('')}</div>`;
    } else {
      el.innerHTML = list.length ? `<div class="list">${list.map(j => `<a class="lrow" href="#/job/${j.id}">
        <span class="code">${esc(j.code)}</span>
        <div style="min-width:0"><div class="b small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(j.model || '—')}</div><div class="xs muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(j.serial || '')} · ${esc(j.customer || '')}</div>
          <div class="row wrap" style="gap:4px;margin-top:5px">${j.outcome ? '<span class="chip">Засварлах боломжгүй</span>' : `<span class="chip navy">${esc(stageLabel(j.stage))}</span>`}${jobChips(j)}</div></div>
        <span class="hide-m small">${esc(j.customer || '')}</span>
        <span class="hide-m small">${esc(j.repair_type || '—')}</span>
        <span class="hide-m small muted">${fmtDate(j.received_date)} · ${jobFlags(j).days ?? '—'} хоног</span></a>`).join('')}</div>` : '<div class="empty">Ажил олдсонгүй</div>';
    }
  };
  $('#fq').oninput = e => { st.q = e.target.value; draw(); };
  $('#fc').onchange = e => { st.customer = e.target.value; draw(); };
  $('#ft').onchange = e => { st.type = e.target.value; draw(); };
  $$('#fv button').forEach(b => b.onclick = () => { st.view = b.dataset.v; localStorage.setItem('qz_view', st.view); $$('#fv button').forEach(x => x.classList.toggle('on', x === b)); draw(); });
  draw();
}

// ---------------- job detail ----------------
async function pageJob(id, tab) {
  const j = await api('/jobs/' + id);
  tab = tab || 'work';
  const page = shell('jobs', `${j.code} · ${j.model || ''}`, {
    back: j.stage === 'delivered' ? '#/archive' : '#/jobs',
    actions: isAdmin() ? `<button class="btn sm" id="edj">${ic('edit')}<span class="hide-m">Засах</span></button>` : '',
  });
  const stages = S.meta.stages;
  const curIdx = stages.findIndex(s => s.key === j.stage);
  const bnOut = j.parts.filter(p => p.status !== 'returned');
  const hasParts = j.parts.length > 0;
  let next = stages[curIdx + 1];
  if (next && next.key === 'baganuur' && !hasParts) next = stages[curIdx + 2];
  const blocked = j.stage === 'baganuur' && bnOut.length > 0;
  const w = j.warranty_end;
  const wActive = w && w >= today() && j.stage === 'delivered' && !j.outcome;
  const chatCh = 'job:' + j.id;

  page.innerHTML = `
  ${j.warranty_return ? `<div class="alert red mb">${ic('shield')}<div><b>Баталгаат хугацаанд буцаж ирсэн!</b> ${(() => { const w = j.history.find(h => h.id === j.prev_job_id) || j.history.find(h => h.warranty_end); return w ? `Өмнөх ажил <a href="#/job/${w.id}" class="b" style="text-decoration:underline">${esc(w.code)}</a>${w.repair_type ? ' (' + esc(w.repair_type) + ')' : ''}${w.warranty_end ? ', баталгаа ' + fmtDate(w.warranty_end) + ' хүртэл' : ''}.` : ''; })()}</div></div>` : ''}
  ${j.needs_review ? `<div class="alert yellow mb">${ic('alert')}<div>Энэ ажил Excel-ээс «Үргэлжилж байгаа» төлөвтэй орж ирсэн. Яг аль шатанд байгааг доорх шатуудаас сонгож тохируулна уу.</div></div>` : ''}
  <div class="card jhead">
    <div class="row wrap" style="gap:8px;align-items:flex-start">
      <div style="flex:1;min-width:200px"><div class="code">${esc(j.code)}</div><div class="model">${esc(j.model || 'Модель тодорхойгүй')}</div>
        <div class="muted small">Сериал: <b style="color:var(--text)">${esc(j.serial || '—')}</b></div></div>
      <div class="row wrap" style="gap:6px">${j.outcome ? '<span class="chip">Засварлах боломжгүй</span>' : `<span class="chip navy">${esc(stageLabel(j.stage))}</span>`}${jobChips(j, true)}${wActive ? `<span class="chip green">${ic('shield', 'ic')} Баталгаа ${fmtDate(w)} хүртэл</span>` : ''}</div>
    </div>
    <div class="kv">
      <div><small>Захиалагч</small><span>${esc(j.customer || '—')}</span></div>
      <div><small>Төрөл</small><span>${j.equip_type === 'generator' ? 'Генератор' : j.equip_type === 'part' ? 'Эд анги (ротор / якорь)' : 'Цахилгаан хөдөлгүүр'}</span></div>
      <div><small>Хүлээн авсан</small><span>${fmtDate(j.received_date)}${j.received_by ? ' · ' + esc(j.received_by) : ''}</span></div>
      <div><small>Засварт байгаа хугацаа</small><span>${jobFlags(j).days ?? '—'} хоног</span></div>
      <div><small>Давтамж</small><span>${j.visit_no > 1 ? `${j.visit_no} дахь удаа ирсэн` : 'Анх удаа ирсэн'}</span></div>
      ${j.delivered_date ? `<div><small>Хүлээлгэн өгсөн</small><span>${fmtDate(j.delivered_date)}${j.delivered_by ? ' · ' + esc(j.delivered_by) : ''}</span></div>` : ''}
      ${j.warranty_days ? `<div><small>Баталгаат хугацаа</small><span>${j.warranty_days} хоног${w ? ' (' + fmtDate(w) + ' хүртэл)' : ''}</span></div>` : ''}
    </div>
    ${j.note ? `<div class="alert blue mt">${ic('edit')}<div>${esc(j.note)}</div></div>` : ''}
  </div>

  <div class="card pad mt">
    <h3 class="sec">${ic('board')} Засварын явц</h3>
    <div class="stepper">${stages.map((s, i) => {
      const skip = s.key === 'baganuur' && !hasParts && i > curIdx;
      const cls = j.outcome ? '' : i < curIdx ? 'done' : i === curIdx ? 'cur' : skip ? 'skip' : '';
      return `<button class="step ${cls}" data-st="${s.key}" title="${esc(s.label)}"><span class="c">${i < curIdx && !j.outcome ? ic('check', 'ic') : i + 1}</span><span class="l">${esc(s.short)}</span></button>`;
    }).join('')}</div>
    ${j.stage !== 'delivered' && !j.outcome ? `<div class="row wrap mt" style="gap:8px">
      ${next ? `<button class="btn pri" id="nxt" ${blocked ? 'disabled' : ''}>${ic('check')} «${esc(next.label)}» шат руу шилжүүлэх</button>` : ''}
      ${blocked ? `<span class="small muted">Багануурт ${bnOut.length} эд анги байна. Бүгд буцаж ирсний дараа үргэлжилнэ.</span>` : ''}
    </div>` : ''}
    <div class="hint">Шатыг гараар өөрчлөх бол дээрх шатан дээр дарна уу.</div>
    <hr class="sep">
    <div class="row wrap" style="gap:14px;align-items:flex-start">
      <div style="flex:1;min-width:240px"><label class="f">Засварын төрөл (оношлогооны дараа)</label>
        <div class="pick" id="rt">${S.meta.repairTypes.map(t => `<button class="${j.repair_type === t ? 'on' : ''}" data-v="${t}">${t}</button>`).join('')}</div></div>
      <div><label class="f">Төлөв</label><div class="pick">
        ${Object.entries(S.meta.holds).map(([k, l]) => `<button data-hold="${esc(k)}" class="${j.hold === k ? 'on' : ''}">${ic('pause', 'ic')} ${esc(l)}</button>`).join('')}
        ${j.hold && !S.meta.holds[j.hold] ? `<button data-hold="${esc(j.hold)}" class="on">${esc(j.hold)}</button>` : ''}
        <button id="unr" class="${j.outcome ? 'on' : ''}">${ic('x', 'ic')} Засварлах боломжгүй</button></div></div>
    </div>
  </div>

  <div class="tabs mt2" id="tabs">
    <button data-t="work" class="${tab === 'work' ? 'on' : ''}">Эд анги, Багануур</button>
    <button data-t="chat" class="${tab === 'chat' ? 'on' : ''}">Яриа, зураг</button>
    <button data-t="log" class="${tab === 'log' ? 'on' : ''}">Түүх (${j.events.length})</button>
    <button data-t="hist" class="${tab === 'hist' ? 'on' : ''}">Өмнөх засварууд (${j.history.length})</button>
  </div>
  <div id="tabc"></div>`;

  { const cur = $('.step.cur'); if (cur) cur.parentElement.scrollLeft = cur.offsetLeft - cur.parentElement.clientWidth / 2 + cur.clientWidth / 2; }
  // stage controls
  const setStage = async (key) => {
    try { await api(`/jobs/${j.id}/stage`, { method: 'POST', body: { stage: key } }); toast(`Шат: ${stageLabel(key)}`); pageJob(id, tab); } catch (e) { fail(e); }
  };
  if ($('#nxt')) $('#nxt').onclick = async () => {
    if (next.key === 'delivered' && !(await confirmBox(`<b>${esc(j.code)}</b> ажлыг захиалагчид хүлээлгэн өгсөн гэж тэмдэглэх үү? Баталгаат хугацаа өнөөдрөөс эхэлж тоологдоно.`, 'Хүлээлгэн өгсөн'))) return;
    setStage(next.key);
  };
  $$('.step').forEach(b => b.onclick = async () => {
    const k = b.dataset.st; if (k === j.stage) return;
    if (await confirmBox(`Ажлын шатыг <b>«${esc(stageLabel(k))}»</b> болгож өөрчлөх үү?`)) setStage(k);
  });
  $$('#rt button').forEach(b => b.onclick = async () => {
    const v = b.dataset.v === j.repair_type ? '' : b.dataset.v;
    try { await api('/jobs/' + j.id, { method: 'PUT', body: { repair_type: v } }); pageJob(id, tab); } catch (e) { fail(e); }
  });
  $$('[data-hold]').forEach(b => b.onclick = async () => { try { await api('/jobs/' + j.id, { method: 'PUT', body: { hold: j.hold === b.dataset.hold ? '' : b.dataset.hold } }); pageJob(id, tab); } catch (e) { fail(e); } });
  $('#unr').onclick = async () => {
    if (!j.outcome && !(await confirmBox('Энэ ажлыг <b>засварлах боломжгүй</b> гэж тэмдэглэх үү?'))) return;
    try { await api('/jobs/' + j.id, { method: 'PUT', body: { outcome: j.outcome ? '' : 'unrepairable' } }); pageJob(id, tab); } catch (e) { fail(e); }
  };
  if ($('#edj')) $('#edj').onclick = () => editJob(j);
  $$('#tabs button').forEach(b => b.onclick = () => { history.replaceState(null, '', `#/job/${j.id}/${b.dataset.t}`); tab = b.dataset.t; $$('#tabs button').forEach(x => x.classList.toggle('on', x === b)); drawTab(); });

  function drawTab() {
    stopTimers(); every(20000, pollUnread);
    const el = $('#tabc');
    if (tab === 'work') return drawParts(el, j, () => pageJob(id, 'work'));
    if (tab === 'chat') {
      chatView(el, chatCh, true);
      if (isAdmin() && j.stage === 'delivered') {
        const b = document.createElement('button'); b.className = 'btn danger sm mt'; b.innerHTML = `${ic('trash')} Энэ ажлын бүх зургийг устгах`;
        b.onclick = async () => { if (!(await confirmBox('Энэ ажлын чатад илгээсэн бүх зургийг устгах уу? Бичвэр хэвээр үлдэнэ.', 'Устгах', true))) return; try { const r = await api('/admin/photos/delete', { method: 'POST', body: { job_ids: [j.id] } }); toast(`${r.deleted} зураг устгагдлаа`); pageJob(id, 'chat'); } catch (e) { fail(e); } };
        el.appendChild(b);
      }
      return;
    }
    if (tab === 'log') { el.innerHTML = `<div class="card pad"><div class="feed">${j.events.map(e => feedItem(e, false)).join('') || '<div class="empty">Түүх алга</div>'}</div></div>`; return; }
    if (tab === 'hist') {
      el.innerHTML = j.history.length ? `<div class="hist">${j.history.map(h => `<a href="#/job/${h.id}"><b>${esc(h.code)}</b><div style="flex:1;min-width:0"><div class="small b">${esc(h.repair_type || 'Төрөл тодорхойгүй')} · ${esc(h.customer || '')}</div>
        <div class="xs muted">Ирсэн ${fmtDate(h.received_date)} · Өгсөн ${fmtDate(h.delivered_date)}${h.warranty_end ? ' · Баталгаа ' + fmtDate(h.warranty_end) + ' хүртэл' : ''}</div></div>${h.outcome ? '<span class="chip">Засварлах боломжгүй</span>' : ''}</a>`).join('')}</div>`
        : `<div class="card"><div class="empty">Энэ сериалаар өмнө нь ирж байгаагүй.${!j.serial_key ? '<br>Сериал дугаар бүртгэгдээгүй тул шалгах боломжгүй.' : ''}</div></div>`;
    }
  }
  drawTab();
}

function drawParts(el, j, reload) {
  const staff = S.users.filter(u => u.active);
  const bnStaff = staff.filter(u => u.branch === 'Багануур');
  const userOpts = (sel) => `<option value="">— Гүйцэтгэгч —</option>${[...bnStaff, ...staff.filter(u => u.branch !== 'Багануур')].map(u => `<option value="${u.id}" ${u.id === sel ? 'selected' : ''}>${esc(u.name)}${u.branch === 'Багануур' ? '' : ' (' + esc(u.branch || '') + ')'}</option>`).join('')}`;
  const statusFlow = { sent: ['in_repair', 'Багануурт хүлээн авсан'], in_repair: ['repaired', 'Засвар дууссан'], repaired: ['returned', 'УБ-д буцаж ирсэн'] };
  const chipCls = { sent: 'orange', in_repair: 'orange', repaired: 'blue', returned: 'green' };
  el.innerHTML = `<div class="card pad">
    <h3 class="sec">${ic('truck')} Багануур руу явуулсан эд анги<span class="sp"></span>${j.stage !== 'delivered' && !j.outcome ? `<button class="btn pri sm" id="addp">${ic('plus')} Эд анги явуулах</button>` : ''}</h3>
    <p class="small muted" style="margin:-4px 0 12px">Задаргааны дараа зөвхөн засвар шаардлагатай эд ангийг нэмнэ. Хэвийн эд анги УБ-д үлдэнэ.</p>
    ${j.parts.length ? j.parts.map(p => `<div class="part mt">
      <div class="ph"><b>${esc(partLabel(p))}</b><span class="chip ${chipCls[p.status]}">${esc(partStatusLabel(p.status))}</span>
        <span class="xs muted">Илгээсэн ${fmtDate(p.sent_date)}${p.returned_date ? ' · Ирсэн ' + fmtDate(p.returned_date) : ''}</span>
        <span style="flex:1"></span>${statusFlow[p.status] ? `<button class="btn sm dark" data-ps="${p.id}" data-to="${statusFlow[p.status][0]}">${ic('check')} ${statusFlow[p.status][1]}</button>` : ''}
        ${isAdmin() ? `<button class="btn sm ghost" data-pdel="${p.id}" title="Устгах">${ic('trash')}</button>` : ''}</div>
      ${p.note ? `<div class="small muted mt" style="margin-top:6px">${esc(p.note)}</div>` : ''}
      ${p.tasks.map(t => `<div class="task"><button class="chk ${t.done ? 'on' : ''}" data-td="${t.id}" data-v="${t.done ? 0 : 1}">${t.done ? ic('check') : ''}</button>
        <div style="flex:1;min-width:0"><div class="w">${esc(workLabel(t.work))}</div>${t.done ? `<div class="xs muted">Дууссан ${t.done_at ? ago(t.done_at) : ''}</div>` : ''}</div>
        <select class="in" data-ta="${t.id}">${userOpts(t.assignee_id)}</select></div>`).join('')}
      ${p.status !== 'returned' ? `<button class="btn sm ghost mt" data-addt="${p.id}" style="margin-top:6px">${ic('plus')} Ажил нэмэх</button>` : ''}
    </div>`).join('') : '<div class="empty">Багануур руу эд анги явуулаагүй байна.</div>'}
  </div>`;
  if ($('#addp', el)) $('#addp', el).onclick = () => addPart(j, reload);
  $$('[data-ps]', el).forEach(b => b.onclick = async () => { try { await api('/parts/' + b.dataset.ps, { method: 'PUT', body: { status: b.dataset.to } }); toast('Шинэчлэгдлээ'); reload(); } catch (e) { fail(e); } });
  $$('[data-pdel]', el).forEach(b => b.onclick = async () => { if (await confirmBox('Энэ эд ангийн бүртгэлийг устгах уу?', 'Устгах', true)) { try { await api('/parts/' + b.dataset.pdel, { method: 'DELETE' }); reload(); } catch (e) { fail(e); } } });
  $$('[data-td]', el).forEach(b => b.onclick = async () => { try { await api('/tasks/' + b.dataset.td, { method: 'PUT', body: { done: b.dataset.v === '1' } }); reload(); } catch (e) { fail(e); } });
  $$('[data-ta]', el).forEach(s => s.onchange = async () => { try { await api('/tasks/' + s.dataset.ta, { method: 'PUT', body: { assignee_id: Number(s.value) || null } }); toast('Гүйцэтгэгч сонгогдлоо'); } catch (e) { fail(e); } });
  $$('[data-addt]', el).forEach(b => b.onclick = () => {
    modal(`<h3>Ажил нэмэх</h3><div class="field"><label class="f">Ажил</label><div class="pick" id="w">${S.meta.works.map(w => `<button data-v="${w.key}">${esc(w.label)}</button>`).join('')}</div></div>
      <div class="field"><label class="f">Гүйцэтгэгч</label><select class="in" id="a">${userOpts(null)}</select></div>
      <div class="acts"><button class="btn" data-close>Болих</button><button class="btn pri" id="ok">Нэмэх</button></div>`, (m, close) => {
      let wv = null; $$('#w button', m).forEach(x => x.onclick = () => { wv = x.dataset.v; $$('#w button', m).forEach(y => y.classList.toggle('on', y === x)); });
      $('#ok', m).onclick = async () => { if (!wv) return toast('Ажлаа сонгоно уу', true); try { await api(`/parts/${b.dataset.addt}/tasks`, { method: 'POST', body: { work: wv, assignee_id: Number($('#a', m).value) || null } }); close(); reload(); } catch (e) { fail(e); } };
    });
  });
}

function suggestAssignee(work) {
  const find = re => (S.users.find(u => u.active && re.test(u.position || '')) || {}).id || null;
  if (work === 'weld') return find(/гагнуур/i);
  if (work === 'lathe') return find(/токар/i);
  if (work === 'rewind') return find(/инженер/i);
  return null;
}
function addPart(j, reload) {
  const kinds = S.meta.partKinds.filter(k => k.key !== 'staken' || j.equip_type !== 'motor');
  const staff = S.users.filter(u => u.active);
  const userOpts = sel => `<option value="">— Гүйцэтгэгч —</option>${staff.map(u => `<option value="${u.id}" ${u.id === sel ? 'selected' : ''}>${esc(u.name)} · ${esc(u.position || '')}</option>`).join('')}`;
  modal(`<h3>Багануур руу эд анги явуулах<span class="sp"></span><button class="btn ghost sm" data-close>${ic('x')}</button></h3>
    <div class="field"><label class="f">Эд анги</label><div class="pick" id="k">${kinds.map(k => `<button data-v="${k.key}">${esc(k.label)}</button>`).join('')}</div></div>
    <div class="field" id="lblf" style="display:none"><label class="f">Эд ангийн нэр</label><input class="in" id="lbl" placeholder="Жишээ: Арын таг"></div>
    <div class="field"><label class="f">Хийх ажил, гүйцэтгэгч</label><div id="ws" class="col" style="gap:8px">
      ${S.meta.works.map(w => `<div class="task" style="margin:0"><button class="chk" data-w="${w.key}"></button><div class="w" style="flex:1">${esc(w.label)}</div><select class="in" data-wa="${w.key}">${userOpts(suggestAssignee(w.key))}</select></div>`).join('')}
    </div><div class="hint">Эвдрэлийн байдлаас хамаарч нэгээс олон ажил сонгож болно (жишээ нь гагнуур + токарь).</div></div>
    <div class="field"><label class="f">Эвдрэлийн тайлбар</label><textarea class="in" id="nt" placeholder="Жишээ: Ороомог шатсан / Гол элэгдэж ховил суусан"></textarea></div>
    <div class="acts"><button class="btn" data-close>Болих</button><button class="btn pri" id="ok">${ic('truck')} Илгээсэн гэж бүртгэх</button></div>`, (m, close) => {
    let kind = null; const sel = new Set();
    const setW = (k, on) => { const b = $(`[data-w="${k}"]`, m); on ? sel.add(k) : sel.delete(k); b.classList.toggle('on', on); b.innerHTML = on ? ic('check') : ''; };
    $$('#k button', m).forEach(b => b.onclick = () => {
      kind = b.dataset.v; $$('#k button', m).forEach(x => x.classList.toggle('on', x === b));
      $('#lblf', m).style.display = kind === 'other' ? '' : 'none';
      S.meta.works.forEach(w => setW(w.key, (S.meta.partDefaultWorks[kind] || []).includes(w.key)));
    });
    $$('[data-w]', m).forEach(b => b.onclick = () => setW(b.dataset.w, !sel.has(b.dataset.w)));
    $('#ok', m).onclick = async () => {
      if (!kind) return toast('Эд ангиа сонгоно уу', true);
      if (!sel.size) return toast('Хийх ажлаа сонгоно уу', true);
      const works = [...sel].map(w => ({ work: w, assignee_id: Number($(`[data-wa="${w}"]`, m).value) || null }));
      try { await api(`/jobs/${j.id}/parts`, { method: 'POST', body: { kind, label: kind === 'other' ? $('#lbl', m).value : null, works, note: $('#nt', m).value } }); close(); toast('Багануур руу илгээгдлээ'); reload(); } catch (e) { fail(e); }
    };
  });
}

function editJob(j) {
  modal(`<h3>Ажлын мэдээлэл засах<span class="sp"></span><button class="btn ghost sm" data-close>${ic('x')}</button></h3>
    <div class="grid g2" style="gap:0 12px">
      <div class="field"><label class="f">Ажлын дугаар</label><input class="in" id="e_code" value="${esc(j.code)}"></div>
      <div class="field"><label class="f">Сериал дугаар</label><input class="in" id="e_serial" value="${esc(j.serial || '')}"></div>
      <div class="field"><label class="f">Модель</label><input class="in" id="e_model" list="dl_models" value="${esc(j.model || '')}"></div>
      <div class="field"><label class="f">Захиалагч</label><input class="in" id="e_customer" list="dl_cust" value="${esc(j.customer || '')}"></div>
      <div class="field"><label class="f">Төрөл</label><select class="in" id="e_equip_type"><option value="motor">Цахилгаан хөдөлгүүр</option><option value="generator" ${j.equip_type === 'generator' ? 'selected' : ''}>Генератор</option><option value="part" ${j.equip_type === 'part' ? 'selected' : ''}>Эд анги (ротор / якорь)</option></select></div>
      <div class="field"><label class="f">Хүлээн авсан огноо</label><input class="in" type="date" id="e_received_date" value="${j.received_date || ''}"></div>
      <div class="field"><label class="f">Хүлээлгэн өгсөн огноо</label><input class="in" type="date" id="e_delivered_date" value="${j.delivered_date || ''}"></div>
      <div class="field"><label class="f">Баталгаат хугацаа (хоног)</label><input class="in" type="number" id="e_warranty_days" value="${j.warranty_days ?? ''}"></div>
      <div class="field"><label class="f">Баталгаа эхлэх огноо</label><input class="in" type="date" id="e_warranty_start" value="${j.warranty_start || ''}"></div>
    </div>
    <div class="field"><label class="f">Тайлбар</label><textarea class="in" id="e_note">${esc(j.note || '')}</textarea></div>
    ${dataLists()}
    <div class="acts"><button class="btn danger" id="del">${ic('trash')} Устгах</button><span style="flex:1"></span><button class="btn" data-close>Болих</button><button class="btn pri" id="ok">Хадгалах</button></div>`, (m, close) => {
    $('#ok', m).onclick = async () => {
      const b = {}; ['code', 'serial', 'model', 'customer', 'equip_type', 'received_date', 'delivered_date', 'warranty_days', 'warranty_start', 'note'].forEach(k => b[k] = $('#e_' + k, m).value);
      b.warranty_days = b.warranty_days === '' ? null : Number(b.warranty_days);
      try { await api('/jobs/' + j.id, { method: 'PUT', body: b }); close(); toast('Хадгалагдлаа'); route(); } catch (e) { fail(e); }
    };
    $('#del', m).onclick = async () => {
      if (!(await confirmBox(`<b>${esc(j.code)}</b> ажлыг бүх түүх, ярианы хамт бүр мөсөн устгах уу? Буцаах боломжгүй.`, 'Устгах', true))) return;
      try { await api('/jobs/' + j.id, { method: 'DELETE' }); close(); toast('Устгагдлаа'); location.hash = '#/jobs'; } catch (e) { fail(e); }
    };
  });
}
const dataLists = () => `<datalist id="dl_models">${S.meta.models.map(m => `<option value="${esc(m)}">`).join('')}</datalist><datalist id="dl_cust">${S.meta.customers.map(m => `<option value="${esc(m)}">`).join('')}</datalist>`;

// ---------------- new job ----------------
async function pageNew() {
  if (!isAdmin()) { location.hash = '#/jobs'; return; }
  const page = shell('jobs', 'Шинэ ажил бүртгэх', { back: '#/jobs' });
  const { code } = await api('/next-code');
  page.innerHTML = `<div class="card pad" style="max-width:720px">
    <div class="grid g2" style="gap:0 14px">
      <div class="field"><label class="f">Ажлын дугаар</label><input class="in" id="n_code" value="${esc(code)}"><div class="hint">Автоматаар өгөгдсөн. Шаардлагатай бол өөрчилж болно.</div></div>
      <div class="field"><label class="f">Хүлээн авсан огноо</label><input class="in" type="date" id="n_received_date" value="${today()}"></div>
      <div class="field"><label class="f">Сериал дугаар</label><input class="in" id="n_serial" placeholder="Жишээ: ДК-724 УХЛ2 №УЕТА-0411" autocomplete="off"></div>
      <div class="field"><label class="f">Модель</label><input class="in" id="n_model" list="dl_models" placeholder="Жишээ: ДК-724 цахилгаан хөдөлгүүр"></div>
    </div>
    <div id="sc"></div>
    <div class="grid g2" style="gap:0 14px">
      <div class="field"><label class="f">Захиалагч</label><input class="in" id="n_customer" list="dl_cust" placeholder="Жишээ: МАК ХХК"></div>
      <div class="field"><label class="f">Төрөл</label><select class="in" id="n_equip_type"><option value="">Модельоос автоматаар</option><option value="motor">Цахилгаан хөдөлгүүр</option><option value="generator">Генератор</option><option value="part">Эд анги (ротор / якорь)</option></select></div>
      <div class="field"><label class="f">Хүлээн авсан ажилтан</label><select class="in" id="n_received_by">${S.users.filter(u => u.active).map(u => `<option ${u.id === S.me.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></div>
      <div class="field"><label class="f">Засварын төрөл</label><select class="in" id="n_repair_type"><option value="">Оношлогооны дараа шийднэ</option>${S.meta.repairTypes.map(t => `<option>${t}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label class="f">Тайлбар</label><textarea class="in" id="n_note" placeholder="Гэмтэл, гомдол, нэмэлт мэдээлэл"></textarea></div>
    ${dataLists()}
    <div class="row" style="justify-content:flex-end;gap:8px"><a class="btn" href="#/jobs">Болих</a><button class="btn pri" id="save">${ic('check')} Бүртгэх</button></div></div>`;
  let tm;
  const check = async () => {
    const s = $('#n_serial').value.trim(); const el = $('#sc');
    if (!s) { el.innerHTML = ''; return; }
    const r = await api(`/serial-check?serial=${encodeURIComponent(s)}&date=${$('#n_received_date').value}`);
    if (!r.key) { el.innerHTML = `<div class="alert yellow mb">${ic('alert')}<div>Сериал дугаар танигдсангүй. Давтан ирэлтийг шалгах боломжгүй.</div></div>`; return; }
    if (!r.visits.length) { el.innerHTML = `<div class="alert green mb">${ic('check')}<div><b>Анх удаа ирж байна.</b> Энэ сериалаар өмнө бүртгэл байхгүй.</div></div>`; return; }
    const l = r.visits[0];
    if (!$('#n_model').value && l.model) $('#n_model').value = l.model;
    if (!$('#n_customer').value && l.customer) $('#n_customer').value = l.customer;
    el.innerHTML = `${r.warranty ? `<div class="alert red mb">${ic('shield')}<div><b>Баталгаат хугацаанд буцаж ирсэн!</b><br>${esc(r.warranty.code)} ажил${r.warranty.repair_type ? ' (' + esc(r.warranty.repair_type) + ')' : ''} — баталгаа <b>${fmtDate(r.warranty.warranty_end)}</b> хүртэл. Засварын төрөл «Баталгаат засвар» болж бүх ажилтанд мэдэгдэл очно.</div></div>` : ''}
      <div class="alert yellow mb">${ic('repeat')}<div><b>${r.visit_no} дахь удаагаа ирж байна.</b> Өмнөх засварууд:<br>${r.visits.slice(0, 5).map(v => `${esc(v.code)} · ${esc(v.repair_type || '—')} · ${fmtDate(v.received_date)}–${fmtDate(v.delivered_date)}`).join('<br>')}</div></div>`;
    if (r.warranty) $('#n_repair_type').value = 'Баталгаат засвар';
  };
  $('#n_serial').oninput = () => { clearTimeout(tm); tm = setTimeout(() => check().catch(fail), 400); };
  $('#n_received_date').onchange = () => check().catch(fail);
  $('#save').onclick = async () => {
    const b = {}; ['code', 'received_date', 'serial', 'model', 'customer', 'equip_type', 'received_by', 'repair_type', 'note'].forEach(k => b[k] = $('#n_' + k).value.trim());
    if (!b.model && !b.serial) return toast('Модель эсвэл сериал оруулна уу', true);
    $('#save').disabled = true;
    try { const r = await api('/jobs', { method: 'POST', body: b }); toast(`${r.code} бүртгэгдлээ`); location.hash = '#/job/' + r.id; } catch (e) { fail(e); $('#save').disabled = false; }
  };
}

// ---------------- Baganuur ----------------
async function pageBn() {
  const page = shell('bn', 'Багануур салбар');
  page.innerHTML = '<div class="spinner"></div>';
  const tasks = await api('/my-tasks');
  const byPart = {};
  tasks.forEach(t => { (byPart[t.part_id] = byPart[t.part_id] || { ...t, list: [] }).list.push(t); });
  const parts = Object.values(byPart);
  const groups = [
    ['sent', 'Илгээсэн — замд / хүлээн аваагүй', 'orange'],
    ['in_repair', 'Багануурт засварт байгаа', 'orange'],
    ['repaired', 'Засвар дууссан — УБ руу буцаахад бэлэн', 'blue'],
  ];
  const mine = tasks.filter(t => t.assignee_id === S.me.id && !t.done);
  page.innerHTML = `
    <div class="grid g3">
      ${kpi('Багануурт байгаа эд анги', parts.length, 'Буцаж ирээгүй', 'truck', '#FFF2E3', '#C2620A', '#/bn')}
      ${kpi('Хийгдээгүй ажил', tasks.filter(t => !t.done).length, 'Гагнуур, токарь, ороолт гэх мэт', 'wrench', '#EEF2FF', '#4F46E5', '#/bn')}
      ${kpi('Миний ажил', mine.length, 'Надад оноогдсон, дуусаагүй', 'check', '#E8F7EE', '#16A34A', '#/bn')}
    </div>
    ${mine.length ? `<div class="card pad mt"><h3 class="sec">${ic('check')} Надад оноогдсон ажил</h3><div class="list">${mine.map(t => taskRow(t)).join('')}</div></div>` : ''}
    ${groups.map(([k, label, c]) => {
      const ps = parts.filter(p => p.pstatus === k);
      return `<div class="card pad mt"><h3 class="sec"><span class="chip ${c}">${ps.length}</span> ${label}</h3>
      ${ps.length ? `<div class="list">${ps.map(p => `<a class="part" href="#/job/${p.job_id}" style="display:block"><div class="ph"><b>${esc(p.code)}</b><span>${esc(partLabel(p))}</span><span class="xs muted">${esc(p.model || '')}</span></div>
        <div class="row wrap" style="gap:6px;margin-top:8px">${p.list.map(t => `<span class="chip ${t.done ? 'green' : ''}">${t.done ? '✓ ' : ''}${esc(workLabel(t.work))}${t.assignee_name ? ' · ' + esc(t.assignee_name) : ''}</span>`).join('')}</div></a>`).join('')}</div>` : '<div class="empty">Байхгүй</div>'}</div>`;
    }).join('')}
    <p class="hint mt">Эд анги дээр дарж ажлын хуудас руу орж, ажлыг дууссан гэж тэмдэглэнэ үү.</p>`;
  function taskRow(t) {
    return `<a class="lrow" href="#/job/${t.job_id}" style="grid-template-columns:70px 1fr auto"><span class="code">${esc(t.code)}</span><div><div class="b small">${esc(workLabel(t.work))} — ${esc(partLabel(t))}</div><div class="xs muted">${esc(t.model || '')}</div></div><span class="chip orange">Хийх</span></a>`;
  }
}

// ---------------- chat ----------------
const CH_LABEL = { general: 'Нийт компани', ub: 'Улаанбаатар салбар', bn: 'Багануур салбар' };
async function pageChat(ch) {
  const page = shell('chat', ch ? (CH_LABEL[ch] || 'Ажлын яриа') : 'Чат', { back: ch ? '#/chat' : null });
  const data = await api('/channels');
  const un = c => (S.unread.channels.find(x => x.channel === c) || {}).n || 0;
  const chIcon = { general: ['users', '#0B1C36'], ub: ['home', '#0EA5E9'], bn: ['truck', '#EA7A0C'] };
  page.innerHTML = `<div class="chatwrap ${ch ? 'inconv' : ''}">
    <div class="chl">${data.base.map(c => `<a href="#/chat/${c.key}" class="${c.key === ch ? 'on' : ''}"><div class="av" style="background:${chIcon[c.key][1]}">${ic(chIcon[c.key][0])}</div>
      <div style="flex:1;min-width:0"><div class="nm">${esc(c.label)}</div><div class="lst">${c.last ? esc((c.last.name ? c.last.name + ': ' : '') + (c.last.body || '📷 Зураг')) : 'Мессеж алга'}</div></div>${un(c.key) ? `<span class="cnt">${un(c.key)}</span>` : ''}</a>`).join('')}
      ${data.jobs.length ? `<div class="grp xs muted b" style="padding:14px 12px 4px">АЖЛЫН ЯРИА</div>${data.jobs.map(c => `<a href="#/job/${c.channel.slice(4)}/chat"><div class="av" style="background:#64748b;font-size:11px">${esc(c.code)}</div>
      <div style="flex:1;min-width:0"><div class="nm">${esc(c.code)} · ${esc(c.model || '')}</div><div class="lst">${esc((c.name ? c.name + ': ' : '') + (c.body || '📷 Зураг'))}</div></div>${un(c.channel) ? `<span class="cnt">${un(c.channel)}</span>` : ''}</a>`).join('')}` : ''}
    </div>
    <div class="card conv" id="conv">${ch ? '' : '<div class="empty" style="margin:auto">Суваг сонгоно уу</div>'}</div></div>`;
  if (!ch && innerWidth > 900) { location.replace('#/chat/general'); return; }
  if (ch) chatView($('#conv'), ch, false);
  fitConv();
}
function chatView(el, ch, embedded) {
  let lastId = 0, pending = [];
  el.innerHTML = `${embedded ? '' : `<div class="hd">${esc(CH_LABEL[ch] || ch)}</div>`}<div class="msgs" id="msgs"><div class="spinner"></div></div>
    <div class="pend" id="pend" style="display:none"></div>
    <div class="composer"><label class="iconbtn" title="Зураг">${ic('img')}<input type="file" accept="image/*" multiple hidden id="fi"></label>
      <textarea class="in" id="tx" rows="1" placeholder="${embedded ? 'Энэ ажлын талаар бичих…' : 'Мессеж бичих…'}"></textarea>
      <button class="btn pri" id="sd" style="height:42px">${ic('send')}</button></div>`;
  if (embedded) el.classList.add('jobchat');
  const box = $('#msgs', el);
  let lastDay = '';
  const render = (ms, initial) => {
    if (initial) { box.innerHTML = ms.length ? '' : '<div class="empty" id="nomsg">Одоогоор мессеж алга. Эхний мессежээ бичээрэй.</div>'; lastDay = ''; }
    else if (ms.length) { const nm = $('#nomsg', box); if (nm) nm.remove(); }
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    for (const m of ms) {
      const day = new Date(m.at).toDateString();
      if (day !== lastDay) { lastDay = day; const d = new Date(m.at); box.insertAdjacentHTML('beforeend', `<div class="daysep">${day === new Date().toDateString() ? 'Өнөөдөр' : `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`}</div>`); }
      const me = m.user_id === S.me.id, sys = !m.user_id;
      const imgs = (m.image_ids || []).length ? `<div class="imgs">${m.image_ids.map(i => `<img src="/img/${i}" data-zoom loading="lazy">`).join('')}</div>` : '';
      box.insertAdjacentHTML('beforeend', `<div class="msg ${me ? 'me' : ''} ${sys ? 'sys' : ''}" data-id="${m.id}">${sys ? '' : avatar(m.user_name || '?', 32)}<div style="min-width:0">
        ${!sys ? `<div class="who">${esc(m.user_name || 'Хасагдсан ажилтан')}${m.position ? ` <span>· ${esc(m.position)}</span>` : ''}</div>` : ''}<div class="bub">${esc(m.body || '')}${imgs}</div><div class="when">${hhmm(m.at)}</div></div></div>`);
      lastId = Math.max(lastId, m.id);
    }
    if (initial || nearBottom || ms.some(m => m.user_id === S.me.id)) box.scrollTop = box.scrollHeight;
    if (ms.length) api('/read', { method: 'POST', body: { channel: ch, last_id: lastId } }).then(pollUnread).catch(() => { });
  };
  const load = async initial => { const ms = await api(`/messages?channel=${encodeURIComponent(ch)}&after=${initial ? 0 : lastId}`); render(ms, initial); };
  load(true).catch(fail);
  every(4000, () => load(false).catch(() => { }));
  const tx = $('#tx', el);
  tx.oninput = () => { tx.style.height = 'auto'; tx.style.height = Math.min(130, tx.scrollHeight) + 'px'; };
  tx.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && innerWidth > 900) { e.preventDefault(); send(); } };
  const drawPend = () => { const p = $('#pend', el); p.style.display = pending.length ? 'flex' : 'none'; p.innerHTML = pending.map((d, i) => `<div><img src="${d}"><button data-i="${i}">×</button></div>`).join(''); $$('button', p).forEach(b => b.onclick = () => { pending.splice(+b.dataset.i, 1); drawPend(); }); };
  $('#fi', el).onchange = async e => { for (const f of [...e.target.files].slice(0, 6)) { try { pending.push(await compress(f)); } catch (er) { toast('Зураг уншиж чадсангүй', true); } } e.target.value = ''; drawPend(); };
  const send = async () => {
    const body = tx.value.trim();
    if (!body && !pending.length) return;
    const b = $('#sd', el); b.disabled = true;
    try {
      const ids = [];
      for (const d of pending) ids.push((await api('/images', { method: 'POST', body: { data: d } })).id);
      await api('/messages', { method: 'POST', body: { channel: ch, body, image_ids: ids } });
      tx.value = ''; tx.style.height = ''; pending = []; drawPend();
      await load(false);
    } catch (e) { fail(e); } finally { b.disabled = false; }
  };
  $('#sd', el).onclick = send;
}

function fitConv() {
  const c = $('#conv'); if (!c) return;
  if (innerWidth > 900) { c.style.cssText = ''; return; }
  const top = $('.top').getBoundingClientRect().bottom;
  const nav = $('.bottom'); const vv = window.visualViewport;
  const visBottom = vv ? vv.height + vv.offsetTop : innerHeight;
  const navTop = nav ? nav.getBoundingClientRect().top : innerHeight;
  const bottom = Math.max(0, innerHeight - Math.min(navTop, visBottom));
  c.style.cssText = `position:fixed;left:0;right:0;top:${top}px;bottom:${bottom}px;height:auto;margin:0;border-radius:0;border:0;z-index:5`;
}
window.addEventListener('resize', () => fitConv());
if (window.visualViewport) visualViewport.addEventListener('resize', () => fitConv());

// ---------------- feed ----------------
async function pageFeed() {
  const page = shell('feed', 'Мэдэгдэл');
  const ev = await api('/events?limit=150');
  page.innerHTML = `<div class="card pad" style="max-width:820px"><p class="small muted" style="margin-top:0">Компани даяар болж буй бүх өөрчлөлт: шинэ ажил, шат солигдох, эд анги явуулах, засвар дуусах, баталгаат буцалт.</p>
    <div class="feed">${ev.map(e => feedItem(e)).join('') || '<div class="empty">Алга</div>'}</div></div>`;
  if (ev.length) { await api('/read', { method: 'POST', body: { channel: '_events', last_id: ev[0].id } }); pollUnread(); }
}

// ---------------- archive ----------------
async function pageArchive() {
  const page = shell('archive', 'Засварын түүх');
  page.innerHTML = '<div class="spinner"></div>';
  const jobs = await api('/jobs?scope=done');
  const years = [...new Set(jobs.map(j => (j.received_date || '').slice(0, 4)).filter(Boolean))].sort().reverse();
  const st = { q: '', y: '', t: '', c: '' };
  page.innerHTML = `<div class="toolbar"><input class="in" id="aq" placeholder="Хайх: дугаар, сериал, модель, захиалагч…">
    <select class="in" id="ay"><option value="">Бүх он</option>${years.map(y => `<option>${y}</option>`).join('')}</select>
    <select class="in" id="at"><option value="">Бүх төрөл</option>${S.meta.repairTypes.map(t => `<option>${t}</option>`).join('')}</select>
    <select class="in" id="ac"><option value="">Бүх захиалагч</option>${[...new Set(jobs.map(j => j.customer).filter(Boolean))].sort().map(c => `<option>${esc(c)}</option>`).join('')}</select>
    ${isAdmin() ? `<a class="btn sm" href="/api/export.csv">${ic('download')} Excel (CSV) татах</a>` : ''}</div><div id="al"></div>`;
  const draw = () => {
    const qq = st.q.toLowerCase();
    const list = jobs.filter(j => (!qq || [j.code, j.serial, j.model, j.customer, j.note].some(v => (v || '').toLowerCase().includes(qq)))
      && (!st.y || (j.received_date || '').startsWith(st.y)) && (!st.t || j.repair_type === st.t) && (!st.c || j.customer === st.c));
    $('#al').innerHTML = `<div class="small muted mb">${list.length} ажил</div>` + (list.length ? `<div class="list">${list.slice(0, 300).map(j => `<a class="lrow" href="#/job/${j.id}">
      <span class="code">${esc(j.code)}</span>
      <div style="min-width:0"><div class="b small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(j.model || '—')}</div><div class="xs muted">${esc(j.serial || '')}</div>
        <div class="row wrap" style="gap:4px;margin-top:4px">${j.outcome ? '<span class="chip">Засварлах боломжгүй</span>' : ''}${j.repair_type ? `<span class="chip ${j.repair_type === 'Баталгаат засвар' ? 'red' : 'blue'}">${esc(j.repair_type)}</span>` : ''}${j.visit_no > 1 ? `<span class="chip yellow">${j.visit_no} дахь</span>` : ''}</div></div>
      <span class="hide-m small">${esc(j.customer || '')}</span>
      <span class="hide-m small muted">Ирсэн ${fmtDate(j.received_date)}</span>
      <span class="hide-m small muted">Өгсөн ${fmtDate(j.delivered_date)}</span></a>`).join('')}</div>` : '<div class="empty">Олдсонгүй</div>');
  };
  $('#aq').oninput = e => { st.q = e.target.value; draw(); };
  $('#ay').onchange = e => { st.y = e.target.value; draw(); };
  $('#at').onchange = e => { st.t = e.target.value; draw(); };
  $('#ac').onchange = e => { st.c = e.target.value; draw(); };
  draw();
}

// ---------------- staff ----------------
async function pageStaff() {
  const page = shell('staff', 'Ажилтнууд', { actions: isAdmin() ? `<button class="btn pri sm" id="addu">${ic('plus')}<span class="hide-m">Ажилтан нэмэх</span></button>` : '' });
  S.users = await api('/users');
  const groups = ['Удирдлага', 'Улаанбаатар', 'Багануур'];
  const other = [...new Set(S.users.map(u => u.branch))].filter(b => !groups.includes(b));
  page.innerHTML = [...groups, ...other].map(g => {
    const us = S.users.filter(u => u.branch === g && u.active);
    if (!us.length) return '';
    return `<h3 class="sec mt">${esc(g === 'Удирдлага' ? 'Удирдлага' : g + ' салбар')} <span class="chip">${us.length}</span></h3><div class="grid g2">${us.map(card).join('')}</div>`;
  }).join('') + (isAdmin() && S.users.some(u => !u.active) ? `<h3 class="sec mt2 muted">Идэвхгүй</h3><div class="grid g2">${S.users.filter(u => !u.active).map(card).join('')}</div>` : '');
  function card(u) {
    return `<div class="card staff">${avatar(u.name, 44)}<div style="min-width:0"><div class="nm">${esc(u.name)} ${u.role === 'admin' ? '<span class="chip navy">Админ</span>' : ''}</div><div class="pos">${esc(u.position || '')}</div>
      ${u.phone ? `<a class="small b" href="tel:${esc(u.phone)}" style="color:var(--brand-d)">${esc(u.phone)}</a>` : '<span class="xs muted">Утас бүртгэгдээгүй</span>'}
      ${isAdmin() && u.init_pin ? `<div class="xs" style="margin-top:4px">Анхны нууц үг: <span class="pinbox">${esc(u.init_pin)}</span></div>` : ''}</div>
      <div class="acts">${u.phone ? `<a class="iconbtn" href="tel:${esc(u.phone)}" title="Залгах">${ic('phone')}</a>` : ''}${isAdmin() ? `<button class="iconbtn" data-eu="${u.id}" title="Засах">${ic('edit')}</button>` : ''}</div></div>`;
  }
  $$('[data-eu]').forEach(b => b.onclick = () => editUser(S.users.find(u => u.id === Number(b.dataset.eu))));
  if ($('#addu')) $('#addu').onclick = () => editUser(null);
}
function editUser(u) {
  const nu = !u; u = u || { name: '', position: 'Техникч', branch: 'Улаанбаатар', phone: '', role: 'staff', active: true };
  modal(`<h3>${nu ? 'Шинэ ажилтан' : 'Ажилтны мэдээлэл'}<span class="sp"></span><button class="btn ghost sm" data-close>${ic('x')}</button></h3>
    <div class="field"><label class="f">Нэр (овгийн үсэгтэй)</label><input class="in" id="u_name" value="${esc(u.name)}" placeholder="Жишээ: Б.Болд"></div>
    <div class="field"><label class="f">Албан тушаал</label><input class="in" id="u_position" value="${esc(u.position || '')}" list="dl_pos">
      <datalist id="dl_pos">${['Техникч', 'Засварын ахлах', 'Инженер', 'Гагнуурчин', 'Токарьчин', 'Захирал'].map(p => `<option value="${p}">`).join('')}</datalist></div>
    <div class="field"><label class="f">Салбар</label><select class="in" id="u_branch">${['Улаанбаатар', 'Багануур', 'Удирдлага'].map(b => `<option ${u.branch === b ? 'selected' : ''}>${b}</option>`).join('')}</select></div>
    <div class="field"><label class="f">Утасны дугаар</label><input class="in" id="u_phone" type="tel" inputmode="tel" value="${esc(u.phone || '')}" placeholder="99xxxxxx"></div>
    <div class="field"><label class="f">Эрх</label><select class="in" id="u_role"><option value="staff">Ажилтан</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Админ</option></select></div>
    ${!nu ? `<div class="field row" style="gap:10px">${avatar(u.name, 48)}<label class="btn sm">${ic('img')} Зураг солих<input type="file" accept="image/*" hidden id="u_av"></label></div>` : ''}
    ${!nu ? `<div class="field"><label class="row" style="gap:8px"><input type="checkbox" id="u_active" ${u.active ? 'checked' : ''}> Идэвхтэй (нэвтрэх эрхтэй)</label></div>` : ''}
    ${!nu && u.id !== S.me.id ? `<div class="row wrap mb" style="gap:8px">${u.active ? `<button class="btn danger sm" id="udeact">${ic('x')} Ажилтныг хасах</button>` : ''}<button class="btn danger sm" id="udel">${ic('trash')} Бүр мөсөн устгах</button></div>` : ''}
    <div class="acts">${!nu ? `<button class="btn" id="rst">Нууц үг шинэчлэх</button><span style="flex:1"></span>` : ''}<button class="btn" data-close>Болих</button><button class="btn pri" id="ok">Хадгалах</button></div>`, (m, close) => {
    $('#ok', m).onclick = async () => {
      const b = { name: $('#u_name', m).value.trim(), position: $('#u_position', m).value.trim(), branch: $('#u_branch', m).value, phone: $('#u_phone', m).value.trim(), role: $('#u_role', m).value, active: nu ? true : $('#u_active', m).checked };
      try {
        if (nu) { const r = await api('/users', { method: 'POST', body: b }); close(); modal(`<h3>Ажилтан нэмэгдлээ</h3><p><b>${esc(b.name)}</b>-ийн анхны нууц үг:</p><p style="font-size:28px;text-align:center"><span class="pinbox">${r.init_pin}</span></p><p class="small muted">Ажилтанд өгнө үү. Нэвтэрсний дараа «Тохиргоо» хэсгээс өөрчилж болно.</p><div class="acts"><button class="btn pri" data-close>Ойлголоо</button></div>`); }
        else { await api('/users/' + u.id, { method: 'PUT', body: b }); close(); toast('Хадгалагдлаа'); }
        S.users = await api('/users'); if (location.hash.startsWith('#/staff')) pageStaff();
      } catch (e) { fail(e); }
    };
    if ($('#udeact', m)) $('#udeact', m).onclick = async () => {
      if (!(await confirmBox(`<b>${esc(u.name)}</b>-г ажилтнуудын жагсаалтаас хасах уу? Нэвтрэх эрхгүй болно. Түүний хийсэн ажлын түүх хадгалагдана, хүсвэл дахин идэвхжүүлж болно.`, 'Хасах', true))) return;
      try { await api('/users/' + u.id, { method: 'PUT', body: { name: u.name, position: u.position, branch: u.branch, phone: u.phone, role: u.role, active: false } }); close(); toast('Ажилтан хасагдлаа'); S.users = await api('/users'); pageStaff(); } catch (e) { fail(e); }
    };
    if ($('#udel', m)) $('#udel', m).onclick = async () => {
      if (!(await confirmBox(`<b>${esc(u.name)}</b>-г бүр мөсөн устгах уу? Буцаах боломжгүй. Түүнд оноогдсон ажлууд гүйцэтгэгчгүй болно, чатын мессеж нь «Хасагдсан ажилтан» гэж харагдана.`, 'Устгах', true))) return;
      try { await api('/users/' + u.id, { method: 'DELETE' }); close(); toast('Ажилтан устгагдлаа'); S.users = await api('/users'); pageStaff(); } catch (e) { fail(e); }
    };
    if ($('#u_av', m)) $('#u_av', m).onchange = async e => { const f = e.target.files[0]; if (!f) return; try { await uploadAvatar(f, u.id); close(); toast('Зураг солигдлоо'); if (location.hash.startsWith('#/staff')) pageStaff(); } catch (er) { fail(er); } };
    if ($('#rst', m)) $('#rst', m).onclick = async () => {
      if (!(await confirmBox(`${esc(u.name)}-ийн нууц үгийг шинээр үүсгэх үү?`))) return;
      try { const r = await api(`/users/${u.id}/reset`, { method: 'POST' }); close(); modal(`<h3>Шинэ нууц үг</h3><p style="font-size:28px;text-align:center"><span class="pinbox">${r.init_pin}</span></p><div class="acts"><button class="btn pri" data-close>Ойлголоо</button></div>`); S.users = await api('/users'); pageStaff(); } catch (e) { fail(e); }
    };
  });
}

// ---------------- storage ----------------
const mb = b => b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' MB';
async function drawStorage() {
  const [s, list] = await Promise.all([api('/admin/storage'), api('/admin/photos')]);
  const col = s.pct >= 80 ? 'var(--red)' : s.pct >= 60 ? 'var(--orange)' : 'var(--green)';
  $('#stg').innerHTML = `<div class="row" style="justify-content:space-between"><b style="color:var(--text);font-size:15px">${mb(s.used)} / ${mb(s.limit)}</b><b style="color:${col}">${s.pct}%</b></div>
    <div class="pipe" style="margin-top:6px"><span class="bar" style="display:block"><i style="width:${Math.min(100, s.pct)}%;background:${col}"></i></span></div>
    <div class="mt" style="margin-top:8px">Нийт ${s.images} зураг (${mb(s.imageBytes)}). ${s.pct >= 80 ? '<b style="color:var(--red)">Багтаамж дүүрч байна — зураг устгаж зай чөлөөлнө үү.</b>' : '80% хүрэхэд танд мэдэгдэл ирнэ.'}</div>`;
  const total = list.reduce((a, x) => a + x.bytes, 0);
  $('#phl').innerHTML = list.length ? `<div class="row wrap" style="justify-content:space-between;gap:8px"><b>Хүлээлгэн өгсөн ажлуудын зураг: ${list.length} ажил, ${mb(total)}</b>
      <div class="row" style="gap:6px"><button class="btn sm" id="phall">Бүгдийг сонгох</button><button class="btn danger sm" id="phdel" disabled>${ic('trash')} Сонгосныг устгах</button></div></div>
    <div class="list mt">${list.map(j => `<label class="lrow" style="grid-template-columns:28px 64px 1fr auto;cursor:pointer"><input type="checkbox" data-ph="${j.id}" style="width:20px;height:20px">
      <span class="code">${esc(j.code)}</span><div style="min-width:0"><div class="small b" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(j.model || '')}</div><div class="xs muted">Өгсөн ${fmtDate(j.delivered_date)} · ${j.photos} зураг</div></div><span class="small b">${mb(j.bytes)}</span></label>`).join('')}</div>`
    : '<div class="small muted">Хүлээлгэн өгсөн ажлуудад устгах зураг алга.</div>';
  if (!list.length) return;
  const upd = () => { const n = $$('[data-ph]:checked').length; $('#phdel').disabled = !n; $('#phdel').innerHTML = `${ic('trash')} ${n ? n + ' ажлын зургийг устгах' : 'Сонгосныг устгах'}`; };
  $$('[data-ph]').forEach(c => c.onchange = upd);
  $('#phall').onclick = () => { const all = $$('[data-ph]'); const on = all.some(c => !c.checked); all.forEach(c => c.checked = on); upd(); };
  $('#phdel').onclick = async () => {
    const ids = $$('[data-ph]:checked').map(c => Number(c.dataset.ph));
    const bytes = list.filter(j => ids.includes(j.id)).reduce((a, x) => a + x.bytes, 0);
    if (!(await confirmBox(`${ids.length} ажлын бүх зургийг (${mb(bytes)}) устгах уу? Ажлын бүртгэл, түүх, чатын бичвэр хэвээр үлдэнэ. Зургийг сэргээх боломжгүй.`, 'Устгах', true))) return;
    try { const r = await api('/admin/photos/delete', { method: 'POST', body: { job_ids: ids } }); toast(`${r.deleted} зураг устгагдлаа`); setTimeout(drawStorage, 1500); } catch (e) { fail(e); }
  };
}

// ---------------- share / settings / menu ----------------
function pageShare() {
  const page = shell('share', 'Хуваалцах');
  const url = location.origin + '/';
  page.innerHTML = `<div class="card pad" style="max-width:520px;text-align:center">
    <h3 class="sec" style="justify-content:center">Аппыг хамт олондоо хуваалцах</h3>
    <p class="small muted">Утасныхаа камераар QR кодыг уншуулж нээнэ. Нэвтрэхэд өөрийн нэр, нууц үгээ ашиглана.</p>
    <img class="qr" src="/qr.svg" alt="QR">
    <div class="in mt" style="font-weight:600;word-break:break-all">${esc(url)}</div>
    <div class="row wrap mt" style="justify-content:center;gap:8px">
      <button class="btn" id="cp">${ic('copy')} Хуулах</button>${navigator.share ? `<button class="btn" id="sh">${ic('share')} Илгээх</button>` : ''}<button class="btn" onclick="print()">${ic('print')} Хэвлэх</button></div>
    <hr class="sep"><p class="small muted" style="text-align:left">💡 Утасны нүүр дэлгэцэнд нэмбэл апп шиг нээгдэнэ: iPhone — Safari → «Хуваалцах» → «Add to Home Screen». Android — Chrome → ⋮ → «Нүүр дэлгэцэнд нэмэх».</p></div>`;
  $('#cp').onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Хуулагдлаа'); } catch (e) { toast(url); } };
  if ($('#sh')) $('#sh').onclick = () => navigator.share({ title: 'Квант Майнинг — Засварын платформ', url }).catch(() => { });
}
function pageSettings() {
  const page = shell('settings', 'Тохиргоо');
  page.innerHTML = `<div class="grid g2" style="max-width:900px">
    <div class="card pad"><h3 class="sec">${ic('users')} Миний мэдээлэл</h3><div class="row">${avatar(S.me.name, 48)}<div><div class="b">${esc(S.me.name)}</div><div class="small muted">${esc(S.me.position || '')} · ${esc(S.me.branch || '')}${isAdmin() ? ' · Админ' : ''}</div></div></div>
      <div class="row wrap mt" style="gap:8px"><label class="btn">${ic('img')} Профайл зураг солих<input type="file" accept="image/*" hidden id="avf"></label>
        ${S.me.avatar_id ? `<button class="btn ghost" id="avdel">Зураг устгах</button>` : ''}</div>
      <button class="btn danger mt" id="lo">${ic('logout')} Аппаас гарах</button></div>
    <div class="card pad"><h3 class="sec">${ic('bell')} Мэдэгдэл</h3><p class="small muted" style="margin-top:0">Шинэ чат, ажлын шат солигдох, эд анги явах, засвар дуусах, баталгаат буцалтын мэдэгдлийг энэ төхөөрөмж дээр авна.</p><div id="pst" class="small b mb">Шалгаж байна…</div><div id="pbt"></div></div>
    <div class="card pad"><h3 class="sec">${ic('shield')} Нууц үг солих</h3>
      <div class="field"><label class="f">Одоогийн нууц үг</label><input class="in" type="password" id="op"></div>
      <div class="field"><label class="f">Шинэ нууц үг</label><input class="in" type="password" id="np"></div>
      <button class="btn pri" id="sp">Солих</button></div>
    ${isAdmin() ? `<div class="card pad" style="grid-column:1/-1"><h3 class="sec">${ic('box')} Багтаамж ба зураг цэвэрлэх</h3>
      <div id="stg" class="small muted">Ачаалж байна…</div>
      <div id="phl" class="mt"></div></div>` : ''}
    ${isAdmin() ? `<div class="card pad"><h3 class="sec">${ic('pause')} Ажлын төлөвүүд</h3><p class="small muted" style="margin-top:0">Ажлын хуудасны «Төлөв» хэсэгт гарах сонголтууд. Нэмэх, нэр засах, устгах боломжтой.</p>
      <div id="hl" class="col" style="gap:8px"></div>
      <div class="row wrap mt" style="gap:8px"><button class="btn" id="hadd">${ic('plus')} Төлөв нэмэх</button><button class="btn pri" id="hsave">Хадгалах</button></div></div>` : ''}
    ${isAdmin() ? `<div class="card pad"><h3 class="sec">${ic('download')} Өгөгдөл</h3><p class="small muted">Бүх ажлын бүртгэлийг Excel-д нээгддэг CSV файлаар татна.</p><a class="btn" href="/api/export.csv">${ic('download')} Татах</a></div>` : ''}
  </div>`;
  $('#lo').onclick = async () => { await api('/logout', { method: 'POST' }); S.me = null; renderLogin(); };
  const drawPush = async () => {
    const st = await pushState();
    const txt = { on: '🔔 Асаалттай', off: '🔕 Унтраалттай', denied: '⛔ Утасны тохиргоонд хаалттай байна', unsupported: 'Энэ браузер мэдэгдэл дэмжихгүй', 'ios-install': 'iPhone дээр эхлээд аппыг нүүр дэлгэцэнд нэмэх шаардлагатай (Safari → Хуваалцах → Add to Home Screen)' }[st];
    $('#pst').textContent = txt;
    $('#pbt').innerHTML = st === 'off' ? `<button class="btn pri" id="pon2">${ic('bell')} Мэдэгдэл асаах</button>` : st === 'on' ? `<button class="btn" id="poff">Унтраах</button>` : '';
    if ($('#pon2')) $('#pon2').onclick = async () => { try { await enablePush(); toast('Мэдэгдэл асаалаа 🔔'); drawPush(); } catch (e) { fail(e); } };
    if ($('#poff')) $('#poff').onclick = async () => { try { await disablePush(); drawPush(); } catch (e) { fail(e); } };
  };
  drawPush();
  $('#avf').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { toast('Зураг хуулж байна…'); await uploadAvatar(f); toast('Профайл зураг солигдлоо'); pageSettings(); } catch (er) { fail(er); } };
  if ($('#avdel')) $('#avdel').onclick = async () => { try { await api('/me/avatar', { method: 'POST', body: { image_id: null } }); S.users = await api('/users'); S.me = await api('/me'); pageSettings(); } catch (er) { fail(er); } };
  if (isAdmin()) drawStorage();
  if (isAdmin()) {
    let hs = Object.entries(S.meta.holds).map(([key, label]) => ({ key, label }));
    const drawH = () => {
      $('#hl').innerHTML = hs.map((h, i) => `<div class="row" style="gap:6px"><input class="in" data-hi="${i}" value="${esc(h.label)}" placeholder="Жишээ: Төлбөр хүлээж байгаа"><button class="iconbtn" data-hd="${i}" title="Устгах">${ic('trash')}</button></div>`).join('') || '<div class="small muted">Төлөв алга</div>';
      $$('[data-hi]').forEach(x => x.oninput = () => { hs[+x.dataset.hi].label = x.value; });
      $$('[data-hd]').forEach(x => x.onclick = () => { hs.splice(+x.dataset.hd, 1); drawH(); });
    };
    drawH();
    $('#hadd').onclick = () => { hs.push({ key: '', label: '' }); drawH(); const ins = $$('[data-hi]'); ins[ins.length - 1].focus(); };
    $('#hsave').onclick = async () => { try { const r = await api('/settings/holds', { method: 'PUT', body: { holds: hs } }); S.meta.holds = r.holds; hs = Object.entries(r.holds).map(([key, label]) => ({ key, label })); drawH(); toast('Төлөвүүд хадгалагдлаа'); } catch (er) { fail(er); } };
  }
  $('#sp').onclick = async () => { try { await api('/me/password', { method: 'POST', body: { old_password: $('#op').value, new_password: $('#np').value } }); toast('Нууц үг солигдлоо'); $('#op').value = $('#np').value = ''; } catch (e) { fail(e); } };
}
function pageMenu() {
  const page = shell('menu', 'Цэс');
  page.innerHTML = `<div class="card" style="overflow:hidden">${NAV.filter(n => !n.grp).map(n => `<a href="${n.h}" class="row" style="padding:15px 16px;border-bottom:1px solid var(--line);font-weight:600">${ic(n.i)}<span style="flex:1">${n.t}</span>${n.badge && badgeCount(n.badge) ? `<span class="cnt">${badgeCount(n.badge)}</span>` : ''}</a>`).join('')}
    <a href="#" id="lo2" class="row" style="padding:15px 16px;font-weight:600;color:var(--red)">${ic('logout')}<span>Аппаас гарах</span></a></div>
    <div class="row mt" style="gap:12px">${avatar(S.me.name, 40)}<div><div class="b">${esc(S.me.name)}</div><div class="small muted">${esc(S.me.position || '')}${isAdmin() ? ' · Админ' : ''}</div></div></div>`;
  $('#lo2').onclick = async e => { e.preventDefault(); await api('/logout', { method: 'POST' }); S.me = null; renderLogin(); };
}

// ---------------- boot ----------------
async function boot() {
  try {
    const r = await fetch('/api/me', { credentials: 'same-origin' });
    if (r.status !== 200) return renderLogin();
    S.me = await r.json();
    [S.meta, S.users, S.unread] = await Promise.all([api('/meta'), api('/users'), api('/unread')]);
    swReg();
    route();
  } catch (e) { console.error(e); renderLogin(); }
}
boot();
})();
