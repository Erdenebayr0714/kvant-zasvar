const express = require('express');
const crypto = require('crypto');
const path = require('path');
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const webpush = require('web-push');
const { q, init, pin, seed } = require('./db');
const D = require('./domain');

const app = express();
app.set('trust proxy', 1);
app.use((req, res, next) => req.path === '/api/admin/import' ? next() : express.json({ limit: '6mb' })(req, res, next));
let SECRET = 'dev';

// ---------- auth ----------
function sign(uid) {
  const exp = Date.now() + 60 * 24 * 3600 * 1000; // 60 days
  const body = `${uid}.${exp}`;
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}
function verify(tok) {
  if (!tok) return null;
  const [uid, exp, sig] = tok.split('.');
  if (!sig) return null;
  const good = crypto.createHmac('sha256', SECRET).update(`${uid}.${exp}`).digest('base64url');
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  if (Number(exp) < Date.now()) return null;
  return Number(uid);
}
function cookie(req, name) {
  const m = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}
function setSession(req, res, uid) {
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `qz=${uid ? sign(uid) : ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${uid ? 60 * 24 * 3600 : 0}${secure}`);
}
const userCache = new Map();
async function auth(req, res, next) {
  const uid = verify(cookie(req, 'qz'));
  if (!uid) return res.status(401).json({ error: 'Нэвтэрнэ үү' });
  const { rows } = await q('select id, name, position, branch, role, active, avatar_id from qz_users where id=$1', [uid]);
  if (!rows.length || !rows[0].active) return res.status(401).json({ error: 'Нэвтэрнэ үү' });
  req.user = rows[0];
  next();
}
const admin = (req, res, next) => req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Зөвхөн админ хийх боломжтой' });
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(e => { console.error(e); res.status(500).json({ error: e.message }); });

const attempts = new Map();
app.get('/api/login-users', wrap(async (req, res) => {
  const { rows } = await q('select id, name, branch, position from qz_users where active order by branch, name');
  res.json(rows);
}));
app.post('/api/login', wrap(async (req, res) => {
  const { user_id, password } = req.body || {};
  const k = `${req.ip}|${user_id}`;
  const a = attempts.get(k) || { n: 0, t: Date.now() };
  if (Date.now() - a.t > 15 * 60 * 1000) { a.n = 0; a.t = Date.now(); }
  if (a.n >= 8) return res.status(429).json({ error: 'Олон удаа буруу оролдлоо. 15 минутын дараа дахин оролдоно уу.' });
  const { rows } = await q('select id, pass_hash, active from qz_users where id=$1', [user_id]);
  if (!rows.length || !rows[0].active || !bcrypt.compareSync(String(password || ''), rows[0].pass_hash || '')) {
    a.n++; attempts.set(k, a);
    return res.status(401).json({ error: 'Нууц үг буруу байна' });
  }
  attempts.delete(k);
  setSession(req, res, rows[0].id);
  res.json({ ok: true });
}));
app.post('/api/logout', (req, res) => { setSession(req, res, null); res.json({ ok: true }); });

const api = express.Router();
api.use(wrap(auth));

api.get('/me', (req, res) => res.json(req.user));
api.post('/me/password', wrap(async (req, res) => {
  const { old_password, new_password } = req.body;
  if (!new_password || String(new_password).length < 4) return res.status(400).json({ error: 'Шинэ нууц үг хамгийн багадаа 4 тэмдэгт байна' });
  const { rows } = await q('select pass_hash from qz_users where id=$1', [req.user.id]);
  if (!bcrypt.compareSync(String(old_password || ''), rows[0].pass_hash)) return res.status(400).json({ error: 'Одоогийн нууц үг буруу' });
  await q('update qz_users set pass_hash=$1, init_pin=null where id=$2', [bcrypt.hashSync(String(new_password), 10), req.user.id]);
  res.json({ ok: true });
}));

// ---------- custom holds (statuses) ----------
async function getHolds() {
  const r = await q("select value from qz_settings where key='holds'");
  return r.rows.length ? JSON.parse(r.rows[0].value) : { ...D.HOLDS };
}
api.put('/settings/holds', admin, wrap(async (req, res) => {
  const list = Array.isArray(req.body.holds) ? req.body.holds : [];
  const out = {};
  for (const h of list) {
    const label = String(h.label || '').trim().slice(0, 60);
    if (!label) continue;
    const key = h.key && /^[a-z0-9_]+$/.test(h.key) ? h.key : 'h' + crypto.randomBytes(4).toString('hex');
    out[key] = label;
  }
  await q("insert into qz_settings values('holds',$1) on conflict(key) do update set value=excluded.value", [JSON.stringify(out)]);
  res.json({ holds: out });
}));

// ---------- meta ----------
api.get('/meta', wrap(async (req, res) => {
  const s = await q("select key, value from qz_settings where key in ('models','customers')");
  const set = Object.fromEntries(s.rows.map(r => [r.key, JSON.parse(r.value)]));
  const m = await q('select distinct model from qz_jobs where model is not null');
  const c = await q('select distinct customer from qz_jobs where customer is not null');
  const uniq = a => [...new Set(a.filter(Boolean).map(x => x.trim()))].sort((x, y) => x.localeCompare(y));
  res.json({
    stages: D.STAGES, repairTypes: D.REPAIR_TYPES, warrantyDefault: D.WARRANTY_DEFAULT, partKinds: D.PART_KINDS,
    works: D.WORKS, partDefaultWorks: D.PART_DEFAULT_WORKS, partStatus: D.PART_STATUS, holds: await getHolds(),
    models: uniq([...(set.models || []), ...m.rows.map(r => r.model)]),
    customers: uniq([...(set.customers || []), ...c.rows.map(r => r.customer)]),
  });
}));

// ---------- users ----------
api.get('/users', wrap(async (req, res) => {
  const cols = req.user.role === 'admin' ? ', init_pin' : '';
  const { rows } = await q(`select id, name, position, branch, phone, role, active, avatar_id${cols} from qz_users order by active desc, branch, name`);
  res.json(rows);
}));
api.post('/users', admin, wrap(async (req, res) => {
  const { name, position, branch, phone, role } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Нэр оруулна уу' });
  const p = pin();
  const { rows } = await q('insert into qz_users(name, position, branch, phone, role, pass_hash, init_pin) values($1,$2,$3,$4,$5,$6,$7) returning id',
    [name.trim(), position || 'Техникч', branch || 'Улаанбаатар', phone || null, role === 'admin' ? 'admin' : 'staff', bcrypt.hashSync(p, 10), p]);
  res.json({ id: rows[0].id, init_pin: p });
}));
api.put('/users/:id', admin, wrap(async (req, res) => {
  const { name, position, branch, phone, role, active } = req.body;
  if (Number(req.params.id) === req.user.id && (role !== 'admin' || active === false)) return res.status(400).json({ error: 'Өөрийн админ эрхийг хасах боломжгүй' });
  await q('update qz_users set name=$1, position=$2, branch=$3, phone=$4, role=$5, active=$6 where id=$7',
    [name, position, branch, phone || null, role === 'admin' ? 'admin' : 'staff', active !== false, req.params.id]);
  res.json({ ok: true });
}));
api.delete('/users/:id', admin, wrap(async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'Өөрийгөө устгах боломжгүй' });
  await q('update qz_tasks set assignee_id=null where assignee_id=$1', [id]);
  await q('delete from qz_push where user_id=$1', [id]);
  await q('delete from qz_reads where user_id=$1', [id]);
  await q('delete from qz_users where id=$1', [id]);
  res.json({ ok: true });
}));
async function setAvatar(uid, imageId) {
  if (imageId) {
    const im = await q('select id from qz_images where id=$1', [imageId]);
    if (!im.rows.length) throw new Error('Зураг олдсонгүй');
  }
  await q('update qz_users set avatar_id=$1 where id=$2', [imageId || null, uid]);
}
api.post('/me/avatar', wrap(async (req, res) => { await setAvatar(req.user.id, Number(req.body.image_id) || null); res.json({ ok: true }); }));
api.post('/users/:id/avatar', admin, wrap(async (req, res) => { await setAvatar(Number(req.params.id), Number(req.body.image_id) || null); res.json({ ok: true }); }));
api.post('/users/:id/reset', admin, wrap(async (req, res) => {
  const p = pin();
  await q('update qz_users set pass_hash=$1, init_pin=$2 where id=$3', [bcrypt.hashSync(p, 10), p, req.params.id]);
  res.json({ init_pin: p });
}));

// ---------- jobs ----------
const JOB_COLS = `j.*, to_char(j.received_date,'YYYY-MM-DD') received_date, to_char(j.open_date,'YYYY-MM-DD') open_date,
  to_char(j.done_date,'YYYY-MM-DD') done_date, to_char(j.delivered_date,'YYYY-MM-DD') delivered_date,
  to_char(j.warranty_start,'YYYY-MM-DD') warranty_start, to_char(j.warranty_end,'YYYY-MM-DD') warranty_end`;

async function partsFor(jobIds) {
  if (!jobIds.length) return {};
  const p = await q(`select p.*, to_char(p.sent_date,'YYYY-MM-DD') sent_date, to_char(p.returned_date,'YYYY-MM-DD') returned_date
    from qz_parts p where job_id = any($1) order by id`, [jobIds]);
  const t = await q(`select t.*, u.name assignee_name from qz_tasks t left join qz_users u on u.id=t.assignee_id
    where part_id = any($1) order by t.id`, [p.rows.map(r => r.id)]);
  const tasks = {};
  t.rows.forEach(r => (tasks[r.part_id] = tasks[r.part_id] || []).push(r));
  const out = {};
  p.rows.forEach(r => { r.tasks = tasks[r.id] || []; (out[r.job_id] = out[r.job_id] || []).push(r); });
  return out;
}

api.get('/jobs', wrap(async (req, res) => {
  const scope = req.query.scope || 'active';
  let where = 'true';
  if (scope === 'active') where = "j.stage <> 'delivered'";
  if (scope === 'done') where = "j.stage = 'delivered'";
  const { rows } = await q(`select ${JOB_COLS} from qz_jobs j where ${where}
    order by split_part(j.code,'-',1) desc, nullif(regexp_replace(split_part(j.code,'-',2),'\\D','','g'),'')::int desc nulls last, j.code desc`);
  const parts = scope === 'done' ? {} : await partsFor(rows.map(r => r.id));
  rows.forEach(r => (r.parts = parts[r.id] || []));
  res.json(rows);
}));

api.get('/jobs/:id', wrap(async (req, res) => {
  const { rows } = await q(`select ${JOB_COLS} from qz_jobs j where id=$1`, [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Олдсонгүй' });
  const job = rows[0];
  job.parts = (await partsFor([job.id]))[job.id] || [];
  job.events = (await q(`select e.*, u.name user_name from qz_events e left join qz_users u on u.id=e.user_id
    where job_id=$1 order by e.id desc limit 200`, [job.id])).rows;
  job.history = job.serial_key ? (await q(`select ${JOB_COLS} from qz_jobs j where serial_key=$1 and id<>$2 order by j.received_date desc nulls last`,
    [job.serial_key, job.id])).rows : [];
  res.json(job);
}));

async function serialCheck(serial, date, excludeId) {
  const key = D.serialKey(serial);
  if (!key) return { key: null, visits: [], visit_no: 1, warranty: null };
  const { rows } = await q(`select ${JOB_COLS} from qz_jobs j where serial_key=$1 and ($2::int is null or id<>$2) order by j.received_date desc nulls last, id desc`, [key, excludeId || null]);
  const d = date || new Date().toISOString().slice(0, 10);
  const last = rows[0];
  const warranty = rows.find(r => r.warranty_end && r.warranty_end >= d && r.stage === 'delivered' && !r.outcome) || null;
  return { key, visits: rows, visit_no: rows.length + 1, warranty, last };
}
api.get('/serial-check', wrap(async (req, res) => res.json(await serialCheck(req.query.serial, req.query.date, req.query.exclude))));

async function nextCode() {
  const yy = String(new Date().getFullYear()).slice(2);
  const { rows } = await q(`select max(nullif(regexp_replace(split_part(code,'-',2),'\\D','','g'),'')::int) n from qz_jobs where split_part(code,'-',1)=$1`, [yy]);
  return `${yy}-${String((rows[0].n || 0) + 1).padStart(2, '0')}`;
}
api.get('/next-code', wrap(async (req, res) => res.json({ code: await nextCode() })));

async function event(job_id, user_id, kind, text) {
  await q('insert into qz_events(job_id, user_id, kind, text) values($1,$2,$3,$4)', [job_id, user_id, kind, text]);
  try {
    const j = job_id ? (await q('select code, model from qz_jobs where id=$1', [job_id])).rows[0] : null;
    const u = user_id ? (await q('select name from qz_users where id=$1', [user_id])).rows[0] : null;
    push(user_id, { title: j ? `${j.code} · ${j.model || ''}`.trim() : 'Квант Засвар', body: (u ? u.name + ': ' : '') + text, url: job_id ? `/#/job/${job_id}` : '/#/feed', tag: job_id ? 'job-' + job_id : 'feed' });
  } catch (e) { console.error('push', e.message); }
}

// ---------- web push ----------
let pushReady = false;
async function initPush() {
  let r = await q("select value from qz_settings where key='vapid'");
  if (!r.rows.length) {
    const k = webpush.generateVAPIDKeys();
    await q("insert into qz_settings values('vapid',$1) on conflict do nothing", [JSON.stringify(k)]);
    r = await q("select value from qz_settings where key='vapid'");
  }
  const k = JSON.parse(r.rows[0].value);
  webpush.setVapidDetails('mailto:admin@kvant-zasvar.onrender.com', k.publicKey, k.privateKey);
  pushReady = k.publicKey;
}
function pushTo(userIds, payload) {
  if (!pushReady || !userIds.length) return;
  q('select id, sub from qz_push where user_id = any($1)', [userIds]).then(({ rows }) => {
    for (const r of rows) webpush.sendNotification(r.sub, JSON.stringify(payload), { TTL: 3600 * 24 }).catch(err => {
      if (err.statusCode === 404 || err.statusCode === 410) q('delete from qz_push where id=$1', [r.id]).catch(() => {});
    });
  }).catch(() => {});
}
function push(exceptUserId, payload) {
  if (!pushReady) return;
  q('select id, sub from qz_push where user_id <> $1', [exceptUserId || 0]).then(({ rows }) => {
    for (const r of rows) {
      webpush.sendNotification(r.sub, JSON.stringify(payload), { TTL: 3600 * 12 }).catch(err => {
        if (err.statusCode === 404 || err.statusCode === 410) q('delete from qz_push where id=$1', [r.id]).catch(() => {});
      });
    }
  }).catch(e => console.error('push', e.message));
}
api.get('/push/key', (req, res) => res.json({ key: pushReady || null }));
api.post('/push/subscribe', wrap(async (req, res) => {
  const sub = req.body && req.body.sub;
  if (!sub || !sub.endpoint) return res.status(400).json({ error: 'Буруу' });
  await q('insert into qz_push(user_id, endpoint, sub) values($1,$2,$3) on conflict(endpoint) do update set user_id=excluded.user_id, sub=excluded.sub', [req.user.id, sub.endpoint, sub]);
  res.json({ ok: true });
}));
api.post('/push/unsubscribe', wrap(async (req, res) => {
  await q('delete from qz_push where endpoint=$1', [String(req.body.endpoint || '')]);
  res.json({ ok: true });
}));

api.post('/jobs', admin, wrap(async (req, res) => {
  const b = req.body;
  const code = (b.code || '').trim() || await nextCode();
  const ex = await q('select 1 from qz_jobs where code=$1', [code]);
  if (ex.rows.length) return res.status(400).json({ error: `${code} дугаартай ажил бүртгэлтэй байна` });
  const received = b.received_date || new Date().toISOString().slice(0, 10);
  const chk = await serialCheck(b.serial, received);
  const isWarranty = !!chk.warranty;
  const repairType = b.repair_type || (isWarranty ? 'Баталгаат засвар' : null);
  const { rows } = await q(`insert into qz_jobs(code, serial, serial_key, model, equip_type, customer, repair_type, stage, received_date, received_by,
    visit_no, warranty_return, prev_job_id, note, created_by) values($1,$2,$3,$4,$5,$6,$7,'received',$8,$9,$10,$11,$12,$13,$14) returning id`,
    [code, b.serial || null, chk.key, b.model || null, b.equip_type || D.equipType(b.model), b.customer || null, repairType, received,
      b.received_by || req.user.name, chk.visit_no, isWarranty, chk.warranty ? chk.warranty.id : chk.last ? chk.last.id : null, b.note || null, req.user.id]);
  const id = rows[0].id;
  await event(id, req.user.id, 'created', `${code} ажил бүртгэгдлээ — ${b.model || ''} ${b.serial || ''} (${b.customer || ''})`.trim());
  if (chk.visit_no > 1) await event(id, req.user.id, 'repeat', `Энэ сериал ${chk.visit_no} дахь удаагаа ирлээ (өмнөх: ${chk.last.code})`);
  if (isWarranty) {
    await event(id, req.user.id, 'warranty', `⚠ Баталгаат хугацаанд буцаж ирлээ! ${chk.warranty.code} ажлын баталгаа ${chk.warranty.warranty_end} хүртэл.`);
    await q("insert into qz_messages(channel, user_id, body) values('general', null, $1)",
      [`⚠ ${code} — ${b.model || ''} ${b.serial || ''} баталгаат хугацаандаа буцаж ирлээ (өмнөх ажил ${chk.warranty.code}, баталгаа ${chk.warranty.warranty_end} хүртэл).`]);
  }
  res.json({ id, code });
}));

api.put('/jobs/:id', wrap(async (req, res) => {
  const b = req.body;
  const { rows } = await q(`select ${JOB_COLS} from qz_jobs j where id=$1`, [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Олдсонгүй' });
  const j = rows[0];
  const isAdmin = req.user.role === 'admin';
  const staffFields = ['repair_type', 'hold', 'outcome', 'note'];
  const adminFields = ['code', 'serial', 'model', 'equip_type', 'customer', 'received_date', 'received_by', 'delivered_date', 'delivered_by', 'warranty_days', 'warranty_start'];
  const fields = isAdmin ? [...staffFields, ...adminFields] : staffFields;
  const upd = {};
  for (const f of fields) if (f in b) upd[f] = b[f] === '' ? null : b[f];
  if ('serial' in upd) upd.serial_key = D.serialKey(upd.serial);
  if ('model' in upd && !('equip_type' in upd)) upd.equip_type = D.equipType(upd.model);
  if ('repair_type' in upd && upd.repair_type && j.warranty_days == null && !('warranty_days' in upd)) upd.warranty_days = D.WARRANTY_DEFAULT[upd.repair_type] || null;
  const ws = 'warranty_start' in upd ? upd.warranty_start : j.warranty_start;
  const wd = 'warranty_days' in upd ? upd.warranty_days : j.warranty_days;
  if ('warranty_start' in upd || 'warranty_days' in upd) upd.warranty_end = D.addDays(ws, wd);
  if ('code' in upd) {
    const ex = await q('select 1 from qz_jobs where code=$1 and id<>$2', [upd.code, j.id]);
    if (ex.rows.length) return res.status(400).json({ error: 'Ийм дугаартай ажил бүртгэлтэй байна' });
  }
  const keys = Object.keys(upd);
  if (!keys.length) return res.json({ ok: true });
  await q(`update qz_jobs set ${keys.map((k, i) => `${k}=$${i + 1}`).join(', ')}, needs_review=false, updated_at=now() where id=$${keys.length + 1}`, [...keys.map(k => upd[k]), j.id]);
  const msgs = [];
  if ('repair_type' in upd && upd.repair_type !== j.repair_type) msgs.push(`Засварын төрөл: ${upd.repair_type || 'тодорхойгүй'}`);
  if ('hold' in upd && upd.hold !== j.hold) msgs.push(upd.hold ? `Төлөв: ${(await getHolds())[upd.hold] || upd.hold}` : 'Ажил үргэлжилж эхэллээ');
  if ('outcome' in upd && upd.outcome !== j.outcome) msgs.push(upd.outcome === 'unrepairable' ? 'Засварлах боломжгүй гэж тэмдэглэлээ' : 'Засварлах боломжгүй тэмдэглэгээг хаслаа');
  if (msgs.length) await event(j.id, req.user.id, 'update', msgs.join('. '));
  else if (keys.some(k => !['note'].includes(k))) await event(j.id, req.user.id, 'update', 'Ажлын мэдээлэл засварлагдлаа');
  res.json({ ok: true });
}));

api.delete('/jobs/:id', admin, wrap(async (req, res) => {
  await q('delete from qz_messages where channel=$1', [`job:${req.params.id}`]);
  await q('delete from qz_jobs where id=$1', [req.params.id]);
  res.json({ ok: true });
}));

api.post('/jobs/:id/stage', wrap(async (req, res) => {
  const { stage } = req.body;
  if (!D.STAGE_KEYS.includes(stage)) return res.status(400).json({ error: 'Буруу шат' });
  const { rows } = await q(`select ${JOB_COLS} from qz_jobs j where id=$1`, [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Олдсонгүй' });
  const j = rows[0];
  const today = new Date().toISOString().slice(0, 10);
  const upd = { stage, needs_review: false };
  if (!j.open_date && stage !== 'received') upd.open_date = today;
  if (stage === 'ready' && !j.done_date) upd.done_date = today;
  if (stage === 'delivered') {
    upd.delivered_date = j.delivered_date || today;
    upd.delivered_by = j.delivered_by || req.user.name;
    if (!j.done_date) upd.done_date = today;
    if (!j.outcome) {
      upd.warranty_start = j.warranty_start || upd.delivered_date;
      upd.warranty_days = j.warranty_days != null ? j.warranty_days : (D.WARRANTY_DEFAULT[j.repair_type] || null);
      upd.warranty_end = D.addDays(upd.warranty_start, upd.warranty_days);
    }
  }
  const keys = Object.keys(upd);
  await q(`update qz_jobs set ${keys.map((k, i) => `${k}=$${i + 1}`).join(', ')}, updated_at=now() where id=$${keys.length + 1}`, [...keys.map(k => upd[k]), j.id]);
  const label = D.STAGES.find(s => s.key === stage).label;
  await event(j.id, req.user.id, 'stage', `Шат: ${label}`);
  res.json({ ok: true });
}));

// ---------- parts (Baganuur) ----------
api.post('/jobs/:id/parts', wrap(async (req, res) => {
  const { kind, label, works, note } = req.body;
  if (!D.PART_KINDS.find(k => k.key === kind)) return res.status(400).json({ error: 'Эд ангийн төрөл сонгоно уу' });
  const { rows } = await q(`insert into qz_parts(job_id, kind, label, status, sent_date, note, created_by) values($1,$2,$3,'sent',current_date,$4,$5) returning id`,
    [req.params.id, kind, label || null, note || null, req.user.id]);
  for (const w of (works || [])) if (D.WORKS.find(x => x.key === w.work || x.key === w))
    await q('insert into qz_tasks(part_id, work, assignee_id) values($1,$2,$3)', [rows[0].id, w.work || w, w.assignee_id || null]);
  const kindLabel = label || D.PART_KINDS.find(k => k.key === kind).label;
  const workTxt = (works || []).map(w => D.WORKS.find(x => x.key === (w.work || w))?.label).filter(Boolean).join(', ');
  await event(req.params.id, req.user.id, 'part', `${kindLabel} Багануур руу илгээгдлээ${workTxt ? ` (${workTxt})` : ''}`);
  const j = await q('select stage from qz_jobs where id=$1', [req.params.id]);
  if (['received', 'diagnosis', 'disassembly'].includes(j.rows[0].stage)) {
    await q("update qz_jobs set stage='baganuur', open_date=coalesce(open_date,current_date), updated_at=now() where id=$1", [req.params.id]);
    await event(req.params.id, req.user.id, 'stage', 'Шат: Эд анги Багануурт засварт');
  }
  res.json({ id: rows[0].id });
}));

async function partCtx(id) {
  const { rows } = await q('select p.*, j.code, j.id job_id from qz_parts p join qz_jobs j on j.id=p.job_id where p.id=$1', [id]);
  return rows[0];
}
api.put('/parts/:id', wrap(async (req, res) => {
  const p = await partCtx(req.params.id);
  if (!p) return res.status(404).json({ error: 'Олдсонгүй' });
  const { status, note } = req.body;
  if (status && status !== p.status) {
    if (!D.PART_STATUS.find(s => s.key === status)) return res.status(400).json({ error: 'Буруу төлөв' });
    await q(`update qz_parts set status=$1, returned_date=case when $1='returned' then current_date else null end where id=$2`, [status, p.id]);
    const kindLabel = p.label || D.PART_KINDS.find(k => k.key === p.kind).label;
    await event(p.job_id, req.user.id, 'part', `${kindLabel}: ${D.PART_STATUS.find(s => s.key === status).label}`);
    if (status === 'returned') {
      const left = await q("select count(*)::int n from qz_parts where job_id=$1 and status<>'returned'", [p.job_id]);
      if (left.rows[0].n === 0) await event(p.job_id, null, 'part', 'Багануурт явсан бүх эд анги буцаж ирлээ — угсралтад бэлэн');
    }
  }
  if (note !== undefined) await q('update qz_parts set note=$1 where id=$2', [note || null, p.id]);
  res.json({ ok: true });
}));
api.delete('/parts/:id', admin, wrap(async (req, res) => { await q('delete from qz_parts where id=$1', [req.params.id]); res.json({ ok: true }); }));

api.post('/parts/:id/tasks', wrap(async (req, res) => {
  const p = await partCtx(req.params.id);
  if (!p) return res.status(404).json({ error: 'Олдсонгүй' });
  if (!D.WORKS.find(x => x.key === req.body.work)) return res.status(400).json({ error: 'Ажлын төрөл сонгоно уу' });
  await q('insert into qz_tasks(part_id, work, assignee_id) values($1,$2,$3)', [p.id, req.body.work, req.body.assignee_id || null]);
  res.json({ ok: true });
}));
api.put('/tasks/:id', wrap(async (req, res) => {
  const { rows } = await q('select t.*, p.job_id, p.kind, p.label, p.status pstatus from qz_tasks t join qz_parts p on p.id=t.part_id where t.id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Олдсонгүй' });
  const t = rows[0];
  if ('assignee_id' in req.body) await q('update qz_tasks set assignee_id=$1 where id=$2', [req.body.assignee_id || null, t.id]);
  if ('done' in req.body && !!req.body.done !== t.done) {
    await q('update qz_tasks set done=$1, done_at=case when $1 then now() else null end, done_by=case when $1 then $2::int else null end where id=$3', [!!req.body.done, req.user.id, t.id]);
    const kindLabel = t.label || D.PART_KINDS.find(k => k.key === t.kind).label;
    const work = D.WORKS.find(w => w.key === t.work).label;
    let who = req.user.name;
    if (t.assignee_id && t.assignee_id !== req.user.id) {
      const u = await q('select name from qz_users where id=$1', [t.assignee_id]);
      if (u.rows.length) who = u.rows[0].name;
    }
    await event(t.job_id, req.user.id, 'task', req.body.done ? `${kindLabel} — ${work} хийгдэж дууслаа (${who})` : `${kindLabel} — ${work}: дуусаагүй гэж буцаалаа`);
    if (req.body.done) {
      const left = await q('select count(*)::int n from qz_tasks where part_id=$1 and not done', [t.part_id]);
      if (left.rows[0].n === 0 && ['sent', 'in_repair'].includes(t.pstatus)) {
        await q("update qz_parts set status='repaired' where id=$1", [t.part_id]);
        await event(t.job_id, null, 'part', `${kindLabel}: засвар дууссан, буцаахад бэлэн`);
      }
    } else if (t.pstatus === 'sent') {
      // nothing
    }
    if (req.body.done && t.pstatus === 'sent') await q("update qz_parts set status='in_repair' where id=$1 and status='sent'", [t.part_id]);
  }
  res.json({ ok: true });
}));
api.delete('/tasks/:id', wrap(async (req, res) => { await q('delete from qz_tasks where id=$1', [req.params.id]); res.json({ ok: true }); }));

// ---------- dashboard & feed ----------
api.get('/dashboard', wrap(async (req, res) => {
  const stages = (await q("select stage, count(*)::int n from qz_jobs where stage<>'delivered' and outcome is null group by stage")).rows;
  const today = new Date().toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const one = async (sql, p = []) => (await q(sql, p)).rows[0].n;
  const active = await one("select count(*)::int n from qz_jobs where stage<>'delivered' and outcome is null");
  const unrepairable = await one("select count(*)::int n from qz_jobs where stage<>'delivered' and outcome='unrepairable'");
  const atBn = await one("select count(*)::int n from qz_parts p join qz_jobs j on j.id=p.job_id where p.status<>'returned' and j.stage<>'delivered'");
  const delivMonth = await one("select count(*)::int n from qz_jobs where stage='delivered' and to_char(delivered_date,'YYYY-MM')=$1", [month]);
  const recvMonth = await one("select count(*)::int n from qz_jobs where to_char(received_date,'YYYY-MM')=$1", [month]);
  const yearJobs = await one("select count(*)::int n from qz_jobs where to_char(received_date,'YYYY')=$1", [today.slice(0, 4)]);
  const warrantyOpen = await one("select count(*)::int n from qz_jobs where stage<>'delivered' and (warranty_return or repair_type='Баталгаат засвар')");
  const byType = (await q("select coalesce(repair_type,'Тодорхойгүй') t, count(*)::int n from qz_jobs where stage<>'delivered' and outcome is null group by 1 order by 2 desc")).rows;
  const byCustomer = (await q("select coalesce(customer,'—') c, count(*)::int n from qz_jobs where stage<>'delivered' and outcome is null group by 1 order by 2 desc")).rows;
  const attention = (await q(`select ${JOB_COLS}, (current_date - j.received_date) days from qz_jobs j
    where j.stage<>'delivered' and (j.hold is not null or j.warranty_return or j.needs_review or (current_date - j.received_date) > 60 or j.outcome is not null)
    order by j.warranty_return desc, j.received_date asc limit 40`)).rows;
  res.json({ stages, active, unrepairable, atBn, delivMonth, recvMonth, yearJobs, warrantyOpen, byType, byCustomer, attention });
}));

api.get('/events', wrap(async (req, res) => {
  const { rows } = await q(`select e.*, u.name user_name, j.code job_code, j.model job_model from qz_events e
    left join qz_users u on u.id=e.user_id left join qz_jobs j on j.id=e.job_id order by e.id desc limit $1`, [Math.min(Number(req.query.limit) || 50, 200)]);
  res.json(rows);
}));

api.get('/my-tasks', wrap(async (req, res) => {
  const { rows } = await q(`select t.*, p.kind, p.label, p.status pstatus, j.id job_id, j.code, j.model, j.serial, u.name assignee_name
    from qz_tasks t join qz_parts p on p.id=t.part_id join qz_jobs j on j.id=p.job_id left join qz_users u on u.id=t.assignee_id
    where p.status<>'returned' and j.stage<>'delivered' order by t.done, j.code`);
  res.json(rows);
}));

// ---------- chat ----------
const CHANNELS = [
  { key: 'general', label: 'Нийт компани' },
  { key: 'ub', label: 'Улаанбаатар салбар' },
  { key: 'bn', label: 'Багануур салбар' },
];
api.get('/unread', wrap(async (req, res) => {
  const { rows } = await q(`select m.channel, count(*)::int n, max(m.id) last_id from qz_messages m
    left join qz_reads r on r.user_id=$1 and r.channel=m.channel
    where m.id > coalesce(r.last_id,0) and coalesce(m.user_id,0)<>$1 group by m.channel`, [req.user.id]);
  const ev = await q(`select count(*)::int n from qz_events e left join qz_reads r on r.user_id=$1 and r.channel='_events'
    where e.id > coalesce(r.last_id,0) and coalesce(e.user_id,0)<>$1`, [req.user.id]);
  res.json({ channels: rows, events: ev.rows[0].n });
}));
api.get('/channels', wrap(async (req, res) => {
  const last = (await q(`select distinct on (channel) m.channel, m.body, m.at, u.name from qz_messages m left join qz_users u on u.id=m.user_id
    where channel in ('general','ub','bn') order by channel, m.id desc`)).rows;
  const jobs = (await q(`select distinct on (m.channel) m.channel, m.body, m.at, u.name, j.code, j.model from qz_messages m
    left join qz_users u on u.id=m.user_id join qz_jobs j on 'job:'||j.id = m.channel order by m.channel, m.id desc`)).rows
    .sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 30);
  res.json({ base: CHANNELS.map(c => ({ ...c, last: last.find(l => l.channel === c.key) || null })), jobs });
}));
api.get('/messages', wrap(async (req, res) => {
  const ch = String(req.query.channel || 'general');
  const after = Number(req.query.after) || 0;
  const { rows } = await q(`select m.id, m.channel, m.user_id, m.body, m.image_ids, m.at, u.name user_name, u.position from qz_messages m
    left join qz_users u on u.id=m.user_id where channel=$1 and m.id>$2 order by m.id desc limit 150`, [ch, after]);
  res.json(rows.reverse());
}));
api.post('/messages', wrap(async (req, res) => {
  const { channel, body, image_ids } = req.body;
  if (!channel || !(/^(general|ub|bn|job:\d+)$/.test(channel))) return res.status(400).json({ error: 'Буруу суваг' });
  if (!body?.trim() && !(image_ids || []).length) return res.status(400).json({ error: 'Хоосон мессеж' });
  const { rows } = await q('insert into qz_messages(channel, user_id, body, image_ids) values($1,$2,$3,$4) returning id',
    [channel, req.user.id, (body || '').trim().slice(0, 4000), (image_ids || []).map(Number).slice(0, 10)]);
  await q('insert into qz_reads values($1,$2,$3) on conflict(user_id,channel) do update set last_id=greatest(qz_reads.last_id, excluded.last_id)', [req.user.id, channel, rows[0].id]);
  if (channel.startsWith('job:') && (image_ids || []).length) await event(Number(channel.slice(4)), req.user.id, 'photo', `${image_ids.length} зураг нэмэв`);
  {
    const names = { general: 'Нийт компани', ub: 'Улаанбаатар салбар', bn: 'Багануур салбар' };
    let title = '💬 ' + (names[channel] || 'Чат'), url = '/#/chat/' + channel;
    if (channel.startsWith('job:')) { const j = (await q('select code, model from qz_jobs where id=$1', [Number(channel.slice(4))])).rows[0]; title = '💬 ' + (j ? j.code + ' · ' + (j.model || '') : 'Ажлын яриа'); url = '/#/job/' + channel.slice(4) + '/chat'; }
    push(req.user.id, { title, body: `${req.user.name}: ${(body || '').trim() || '📷 Зураг'}`.slice(0, 180), url, tag: 'chat-' + channel });
  }
  res.json({ id: rows[0].id });
}));
api.delete('/messages/:id', wrap(async (req, res) => {
  const r = await q('delete from qz_messages where id=$1 and (user_id=$2 or $3) returning id', [req.params.id, req.user.id, req.user.role === 'admin']);
  if (!r.rows.length) return res.status(403).json({ error: 'Устгах эрхгүй' });
  res.json({ ok: true });
}));
api.post('/read', wrap(async (req, res) => {
  const { channel, last_id } = req.body;
  await q('insert into qz_reads values($1,$2,$3) on conflict(user_id,channel) do update set last_id=greatest(qz_reads.last_id, excluded.last_id)', [req.user.id, channel, Number(last_id) || 0]);
  res.json({ ok: true });
}));
api.post('/images', wrap(async (req, res) => {
  const { data } = req.body; // data URL
  const m = /^data:(image\/(jpeg|png|webp));base64,(.+)$/.exec(data || '');
  if (!m) return res.status(400).json({ error: 'Зураг буруу' });
  const buf = Buffer.from(m[3], 'base64');
  if (buf.length > 3 * 1024 * 1024) return res.status(400).json({ error: 'Зураг хэт том' });
  const { rows } = await q('insert into qz_images(mime, data, user_id) values($1,$2,$3) returning id', [m[1], buf, req.user.id]);
  checkStorage().catch(() => {});
  res.json({ id: rows[0].id });
}));

api.post('/admin/import', admin, express.json({ limit: '10mb' }), wrap(async (req, res) => {
  try { await seed(req.body); } catch (e) { return res.status(400).json({ error: e.message }); }
  res.json({ ok: true });
}));

// ---------- storage & photo cleanup ----------
const STORAGE_LIMIT = (Number(process.env.STORAGE_LIMIT_MB) || 512) * 1024 * 1024;
async function storageInfo() {
  const db = Number((await q('select pg_database_size(current_database()) n')).rows[0].n);
  const im = (await q('select count(*)::int c, coalesce(sum(length(data)),0)::bigint b from qz_images')).rows[0];
  return { used: db, limit: STORAGE_LIMIT, pct: Math.round(db / STORAGE_LIMIT * 1000) / 10, images: im.c, imageBytes: Number(im.b) };
}
let lastStorageCheck = 0;
async function checkStorage() {
  if (Date.now() - lastStorageCheck < 10 * 60 * 1000) return;
  lastStorageCheck = Date.now();
  const s = await storageInfo();
  if (s.pct < 80) return;
  const r = await q("select value from qz_settings where key='storage_alert'");
  if (r.rows.length && Date.now() - Number(r.rows[0].value) < 24 * 3600 * 1000) return;
  await q("insert into qz_settings values('storage_alert',$1) on conflict(key) do update set value=excluded.value", [String(Date.now())]);
  const admins = (await q("select id from qz_users where role='admin' and active")).rows.map(x => x.id);
  pushTo(admins, { title: '⚠ Багтаамж ' + s.pct + '% дүүрлээ', body: 'Тохиргоо → Багтаамж хэсгээс хүлээлгэн өгсөн ажлуудын зургийг устгаж зай чөлөөлнө үү.', url: '/#/settings', tag: 'storage' });
}
api.get('/admin/storage', admin, wrap(async (req, res) => res.json(await storageInfo())));
api.get('/admin/photos', admin, wrap(async (req, res) => {
  const { rows } = await q(`select j.id, j.code, j.model, j.customer, to_char(j.delivered_date,'YYYY-MM-DD') delivered_date,
      count(i.id)::int photos, coalesce(sum(length(i.data)),0)::bigint bytes
    from qz_jobs j join qz_messages m on m.channel = 'job:'||j.id
    join qz_images i on i.id = any(m.image_ids)
    where j.stage='delivered' group by j.id order by j.delivered_date nulls first, j.code`);
  res.json(rows.map(r => ({ ...r, bytes: Number(r.bytes) })));
}));
async function deleteJobPhotos(jobIds) {
  const ch = jobIds.map(id => 'job:' + Number(id));
  const { rows } = await q('select id, image_ids from qz_messages where channel = any($1) and cardinality(image_ids) > 0', [ch]);
  const ids = rows.flatMap(r => r.image_ids);
  const avatars = new Set((await q('select avatar_id from qz_users where avatar_id is not null')).rows.map(r => r.avatar_id));
  const del = ids.filter(i => !avatars.has(i));
  if (del.length) await q('delete from qz_images where id = any($1)', [del]);
  await q(`update qz_messages set image_ids='{}', body = case when coalesce(body,'')='' then '🗑 Зураг устгагдсан' else body || E'\n🗑 Зураг устгагдсан' end where id = any($1)`, [rows.map(r => r.id)]);
  return del.length;
}
api.post('/admin/photos/delete', admin, wrap(async (req, res) => {
  const ids = (req.body.job_ids || []).map(Number).filter(Boolean);
  if (!ids.length) return res.status(400).json({ error: 'Ажил сонгоно уу' });
  const ok = await q("select id from qz_jobs where id = any($1) and stage='delivered'", [ids]);
  const n = await deleteJobPhotos(ok.rows.map(r => r.id));
  for (const r of ok.rows) await q("insert into qz_events(job_id, user_id, kind, text) values($1,$2,'photo','Ажлын зургууд устгагдлаа (зай чөлөөлөх)')", [r.id, req.user.id]);
  q('vacuum full qz_images').catch(e => console.error('vacuum', e.message));
  res.json({ deleted: n });
}));

// ---------- export ----------
api.get('/export.csv', admin, wrap(async (req, res) => {
  const { rows } = await q(`select ${JOB_COLS} from qz_jobs j order by j.received_date desc nulls last`);
  const HOLDS = await getHolds();
  const stage = k => D.STAGES.find(s => s.key === k)?.label || k;
  const head = ['Ажлын дугаар', 'Сериал', 'Модель', 'Харилцагч', 'Засварын төрөл', 'Шат', 'Тэмдэглэгээ', 'Давтамж', 'Хүлээн авсан огноо', 'Хүлээн авсан ажилтан',
    'Ажил нээсэн', 'Ажил дууссан', 'Хүлээлгэн өгсөн огноо', 'Хүлээлгэн өгсөн ажилтан', 'Баталгаа (хоног)', 'Баталгаа дуусах', 'Тайлбар'];
  const esc = v => v == null ? '' : `"${String(v).replace(/"/g, '""')}"`;
  const lines = rows.map(r => [r.code, r.serial, r.model, r.customer, r.repair_type, stage(r.stage),
    [r.outcome === 'unrepairable' ? 'Засварлах боломжгүй' : '', r.hold ? (HOLDS[r.hold] || r.hold) : '', r.warranty_return ? 'Баталгаат хугацаанд ирсэн' : ''].filter(Boolean).join('; '),
    r.visit_no, r.received_date, r.received_by, r.open_date, r.done_date, r.delivered_date, r.delivered_by, r.warranty_days, r.warranty_end, r.note].map(esc).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="zasvar-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send('﻿' + [head.map(esc).join(','), ...lines].join('\r\n'));
}));

app.use('/api', api);

app.get('/img/:id', wrap(async (req, res) => {
  if (!verify(cookie(req, 'qz'))) return res.status(401).end();
  const { rows } = await q('select mime, data from qz_images where id=$1', [req.params.id]);
  if (!rows.length) return res.status(404).end();
  res.setHeader('Content-Type', rows[0].mime);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(rows[0].data);
}));
app.get('/qr.svg', wrap(async (req, res) => {
  const url = `${req.protocol}://${req.get('host')}/`;
  res.setHeader('Content-Type', 'image/svg+xml');
  res.send(await QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#0B1C36', light: '#ffffff' } }));
}));
app.get('/healthz', (req, res) => res.send('ok'));
const PUBLIC = { '/app.js': 'app.js', '/app.css': 'app.css', '/logo.png': 'logo.png', '/manifest.json': 'manifest.json', '/icon-192.png': 'icon-192.png', '/icon-512.png': 'icon-512.png' };
app.get('/sw.js', (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.setHeader('Content-Type', 'application/javascript'); res.sendFile(path.join(__dirname, 'sw.js')); });
app.get(Object.keys(PUBLIC), (req, res) => { res.setHeader('Cache-Control', 'public, max-age=3600'); res.sendFile(path.join(__dirname, PUBLIC[req.path])); });
app.get('*', (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(__dirname, 'index.html')); });

const PORT = process.env.PORT || 3000;
init().then(async secret => {
  SECRET = process.env.SESSION_SECRET || secret;
  await initPush().catch(e => console.error('push init', e.message));
  app.listen(PORT, () => console.log('Listening on', PORT));
}).catch(e => { console.error('DB init failed', e); process.exit(1); });
