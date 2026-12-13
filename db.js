const { Pool } = require('pg');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
const D = require('./domain');

const url = process.env.DATABASE_URL || 'postgres://qm:qm@localhost:5432/qm';
const pool = new Pool({
  connectionString: url,
  ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false },
  max: 5,
});
const q = (text, params) => pool.query(text, params);

const SCHEMA = `
create table if not exists qz_settings (key text primary key, value text);
create table if not exists qz_users (
  id serial primary key, name text not null unique, position text, branch text, phone text,
  role text not null default 'staff', pass_hash text, init_pin text, active boolean not null default true,
  created_at timestamptz not null default now());
create table if not exists qz_jobs (
  id serial primary key, code text not null unique, serial text, serial_key text, model text, equip_type text,
  customer text, repair_type text, stage text not null default 'received', hold text, outcome text,
  received_date date, received_by text, open_date date, done_date date, delivered_date date, delivered_by text,
  warranty_days int, warranty_start date, warranty_end date, visit_no int, warranty_return boolean default false,
  prev_job_id int, note text, imported boolean default false, needs_review boolean default false,
  created_by int, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index if not exists qz_jobs_key on qz_jobs(serial_key);
create table if not exists qz_parts (
  id serial primary key, job_id int not null references qz_jobs(id) on delete cascade, kind text not null, label text,
  status text not null default 'sent', sent_date date, returned_date date, note text,
  created_by int, created_at timestamptz not null default now());
create table if not exists qz_tasks (
  id serial primary key, part_id int not null references qz_parts(id) on delete cascade, work text not null,
  assignee_id int, done boolean not null default false, done_at timestamptz, done_by int);
create table if not exists qz_events (
  id serial primary key, job_id int references qz_jobs(id) on delete cascade, user_id int, kind text, text text,
  at timestamptz not null default now());
create index if not exists qz_events_job on qz_events(job_id);
create table if not exists qz_images (id serial primary key, mime text, data bytea, user_id int, at timestamptz not null default now());
create table if not exists qz_messages (
  id serial primary key, channel text not null, user_id int, body text, image_ids int[] default '{}',
  at timestamptz not null default now());
create index if not exists qz_messages_ch on qz_messages(channel, id);
alter table qz_users add column if not exists avatar_id int;
create table if not exists qz_push (id serial primary key, user_id int not null, endpoint text not null unique, sub jsonb not null, created_at timestamptz not null default now());
create table if not exists qz_reads (user_id int, channel text, last_id int, primary key(user_id, channel));
`;

function pin() { return String(crypto.randomInt(100000, 1000000)); }

const STAFF_INFO = {
  'Н.Түвшинбаяр': { position: 'Захирал', branch: 'Удирдлага' },
  'Б.Эрдэнэбаяр': { position: 'ХАБЭА ажилтан', branch: 'Улаанбаатар', role: 'admin' },
  'А.Баасанхүү': { position: 'Засварын ахлах', branch: 'Улаанбаатар' },
  'Б.Ганбаяр': { position: 'Засварын ахлах, токарьчин', branch: 'Багануур' },
  'Б.Өнөрсайхан': { position: 'Инженер', branch: 'Багануур' },
  'Б.Мөнх-Эрдэнэ': { position: 'Гагнуурчин', branch: 'Багануур' },
};

async function bootstrap() {
  const { rows } = await q('select count(*)::int n from qz_users');
  if (rows[0].n > 0) return;
  const file = path.join(__dirname, 'seed.json');
  if (fs.existsSync(file)) return seed(JSON.parse(fs.readFileSync(file, 'utf8')));
  // No data file: create only the admin; data is imported later from the app.
  const p = process.env.ADMIN_PASSWORD || pin();
  await q("insert into qz_users(name, position, branch, role, pass_hash) values('Б.Эрдэнэбаяр','ХАБЭА ажилтан','Улаанбаатар','admin',$1)", [bcrypt.hashSync(p, 10)]);
  console.log('Admin created', process.env.ADMIN_PASSWORD ? '(ADMIN_PASSWORD)' : p);
}

async function seed(data) {
  const ex = await q('select count(*)::int n from qz_jobs');
  if (ex.rows[0].n > 0) throw new Error('Өгөгдөл аль хэдийн орсон байна');
  console.log('Seeding database…');
  const have = new Set((await q('select name from qz_users')).rows.map(r => r.name));
  // users
  for (let name of data.staff) {
    if (have.has(name.replace('Мөнх-эрдэнэ', 'Мөнх-Эрдэнэ'))) continue;
    name = name.replace('Мөнх-эрдэнэ', 'Мөнх-Эрдэнэ');
    const info = STAFF_INFO[name] || { position: 'Техникч', branch: 'Улаанбаатар' };
    let p = pin();
    if (info.role === 'admin' && process.env.ADMIN_PASSWORD) p = process.env.ADMIN_PASSWORD;
    await q('insert into qz_users(name, position, branch, role, pass_hash, init_pin) values($1,$2,$3,$4,$5,$6)',
      [name, info.position, info.branch, info.role || 'staff', bcrypt.hashSync(p, 10), info.role === 'admin' ? null : p]);
    if (info.role === 'admin') console.log(`ADMIN ${name} password: ${process.env.ADMIN_PASSWORD ? '(ADMIN_PASSWORD)' : p}`);
  }
  await q("insert into qz_settings values('models',$1),('customers',$2) on conflict do nothing",
    [JSON.stringify(data.models), JSON.stringify(data.customers)]);

  // jobs — sort by received date so visit numbers are chronological
  const jobs = data.jobs.slice().sort((a, b) => (a.received_date || '0000').localeCompare(b.received_date || '0000') || a.code.localeCompare(b.code, 'en', { numeric: true }));
  const byKey = {};
  for (const j of jobs) {
    const key = D.serialKey(j.serial);
    const st = j.xl_status || '';
    const note = j.note || '';
    let stage = 'delivered', hold = null, outcome = null, review = false;
    if (st === 'Дууссан' || /дууссан/i.test(note)) stage = 'delivered';
    if (st === 'Үргэлжилж байгаа' && !/дууссан/i.test(note)) { stage = 'disassembly'; review = true; }
    if (st === 'Эхлээгүй') stage = 'received';
    if (/сэлбэг хүлээгд/i.test(note)) { stage = 'disassembly'; hold = 'parts'; }
    if (st === 'Засварлах боломжгүй' || /засварлах боломжгүй/i.test(note)) {
      outcome = 'unrepairable';
      stage = /хүлээлгэн өгсөн/i.test(note) || j.delivered_date ? 'delivered' : 'diagnosis';
    }
    if (st === 'Хүлээгдсэн' && !outcome && !hold) { stage = 'disassembly'; review = true; }
    const prev = key ? byKey[key] : null;
    const visit = prev ? prev.visit + 1 : 1;
    const warrantyReturn = !!(prev && prev.warranty_end && j.received_date && j.received_date <= prev.warranty_end);
    let wStart = j.warranty_start || (stage === 'delivered' ? j.delivered_date : null);
    let wDays = j.warranty_days;
    let wEnd = j.warranty_end && j.warranty_end > '2000' ? j.warranty_end : D.addDays(wStart, wDays);
    if (outcome) { wStart = null; wEnd = null; wDays = null; }
    const r = await q(`insert into qz_jobs(code, serial, serial_key, model, equip_type, customer, repair_type, stage, hold, outcome,
      received_date, received_by, open_date, done_date, delivered_date, delivered_by, warranty_days, warranty_start, warranty_end,
      visit_no, warranty_return, prev_job_id, note, imported, needs_review)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,true,$24) returning id`,
      [j.code, j.serial, key, j.model, D.equipType(j.model), j.customer, j.repair_type, stage, hold, outcome,
        j.received_date, j.received_by, j.open_date, j.done_date, j.delivered_date, j.delivered_by, wDays, wStart, wEnd,
        visit, warrantyReturn, prev ? prev.id : null, j.note, review]);
    if (key) byKey[key] = { id: r.rows[0].id, visit, warranty_end: wEnd };
  }
  await q("insert into qz_events(kind, text) values('system', $1)", [`Excel-ээс ${jobs.length} ажлын бүртгэл орж ирлээ.`]);
  console.log('Seed done:', jobs.length, 'jobs');
}

async function init() {
  await q(SCHEMA);
  let s = await q("select value from qz_settings where key='secret'");
  if (!s.rows.length) {
    await q("insert into qz_settings values('secret',$1) on conflict do nothing", [crypto.randomBytes(32).toString('hex')]);
    s = await q("select value from qz_settings where key='secret'");
  }
  await bootstrap();
  return s.rows[0].value;
}

module.exports = { pool, q, init, pin, seed };
