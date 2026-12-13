// Domain constants and helpers shared by server and seed
const STAGES = [
  { key: 'received', label: 'Хүлээн авсан', short: 'Хүлээн авсан' },
  { key: 'diagnosis', label: 'Үзлэг, оношлогоо', short: 'Оношлогоо' },
  { key: 'disassembly', label: 'Задаргаа', short: 'Задаргаа' },
  { key: 'baganuur', label: 'Эд анги Багануурт засварт', short: 'Багануурт' },
  { key: 'insulation', label: 'Изоляцын будаг', short: 'Изоляц' },
  { key: 'assembly', label: 'Угсралт', short: 'Угсралт' },
  { key: 'testing', label: 'Туршилт', short: 'Туршилт' },
  { key: 'painting', label: 'Гадаргуу будах', short: 'Будаг' },
  { key: 'ready', label: 'Хүлээлгэн өгөхөд бэлэн', short: 'Бэлэн' },
  { key: 'delivered', label: 'Хүлээлгэн өгсөн', short: 'Өгсөн' },
];
const STAGE_KEYS = STAGES.map(s => s.key);

const REPAIR_TYPES = ['Их засвар', 'Дунд шатны засвар', 'Урсгал засвар', 'Баталгаат засвар'];
const WARRANTY_DEFAULT = { 'Их засвар': 365, 'Дунд шатны засвар': 180, 'Урсгал засвар': 90, 'Баталгаат засвар': 365 };

const PART_KINDS = [
  { key: 'stator', label: 'Статор' },
  { key: 'rotor', label: 'Якорь / ротор' },
  { key: 'shaft', label: 'Якорь, роторын гол' },
  { key: 'staken', label: 'Урд тагны холхивчийн суудал (стакан)' },
  { key: 'oilcap', label: 'Тосны таг' },
  { key: 'other', label: 'Бусад эд анги' },
];
const WORKS = [
  { key: 'rewind', label: 'Цахилгаан засвар (ороолт)' },
  { key: 'weld', label: 'Гагнуур' },
  { key: 'lathe', label: 'Токарь (зорох)' },
  { key: 'repair', label: 'Засвар' },
  { key: 'other', label: 'Бусад ажил' },
];
// Default works suggested per part kind
const PART_DEFAULT_WORKS = {
  stator: ['rewind'], rotor: ['rewind'], shaft: ['weld', 'lathe'], staken: ['weld', 'lathe'], oilcap: ['repair'], other: ['repair'],
};
const PART_STATUS = [
  { key: 'sent', label: 'Багануур руу илгээсэн' },
  { key: 'in_repair', label: 'Багануурт засварт' },
  { key: 'repaired', label: 'Засвар дууссан, буцаахад бэлэн' },
  { key: 'returned', label: 'УБ-д буцаж ирсэн' },
];

const HOLDS = { parts: 'Сэлбэг хүлээгдэж байгаа', customer: 'Захиалагчийн шийдвэр хүлээж байгаа' };

// Normalise a serial number to a comparable key.
const LOOKALIKE = { 'А': 'A', 'В': 'B', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T', 'У': 'Y', 'Х': 'X', 'Ё': 'E' };
function serialKey(serial) {
  if (!serial) return null;
  let s = String(serial).toUpperCase();
  if (/БИРК|BIRK/.test(s)) return null; // "Биркгүй" = no tag
  const i = s.lastIndexOf('№');
  if (i >= 0) s = s.slice(i + 1);
  s = s.replace(/^(N|NO)\s*[.:]?\s*/, '');
  s = s.split('').map(c => LOOKALIKE[c] || c).join('');
  s = s.replace(/[^0-9A-ZА-ЯӨҮ]/g, '');
  return s.length >= 3 ? s : null;
}

function equipType(model) {
  const m = (model || '').toLowerCase();
  if (/ротор|якорь|статор/.test(m) && !/хөдөлгүүр|генератор/.test(m)) return 'part';
  if (/генератор|гсн|сгт/.test(m)) return 'generator';
  return 'motor';
}

function addDays(iso, days) {
  if (!iso || days == null) return null;
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + Number(days));
  return d.toISOString().slice(0, 10);
}

module.exports = { STAGES, STAGE_KEYS, REPAIR_TYPES, WARRANTY_DEFAULT, PART_KINDS, WORKS, PART_DEFAULT_WORKS, PART_STATUS, HOLDS, serialKey, equipType, addDays };
