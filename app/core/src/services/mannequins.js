import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Qbazz's own mannequins: a small library of full-body shop mannequins (both genders, four builds, several poses) that a
 * seller's garment can be put on, instead of an AI-made model. The pictures live next to the code (assets/mannequins);
 * each is a plain mannequin in plain underwear - the neutral base the try-on works from.
 */
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'mannequins');

const BODY = { sexy: { fa: 'اندام‌دار', en: 'Curvy' }, medium: { fa: 'متوسط', en: 'Medium' }, fat: { fa: 'سایز بزرگ', en: 'Plus size' }, skinny: { fa: 'لاغر', en: 'Slim' } };
const MALE_SEXY = { fa: 'عضلانی', en: 'Muscular' };
const POSE = { hips: { fa: 'دست به کمر', en: 'Hands on hips' }, walk: { fa: 'راه‌رفتن', en: 'Walking' }, turn: { fa: 'چرخیده', en: 'Turned' }, cross: { fa: 'دست‌ها روی سینه', en: 'Arms crossed' }, raise: { fa: 'یک دست بالا', en: 'One arm up' }, front: { fa: 'ایستاده', en: 'Standing' } };

const ENTRIES = [
  ['f-medium-front', 'f', 'medium', 'front'], ['f-sexy-front', 'f', 'sexy', 'front'], ['f-fat-front', 'f', 'fat', 'front'], ['f-skinny-front', 'f', 'skinny', 'front'],
  ['f-medium-walk', 'f', 'medium', 'walk'], ['f-sexy-hips', 'f', 'sexy', 'hips'], ['f-sexy-turn', 'f', 'sexy', 'turn'], ['f-fat-hips', 'f', 'fat', 'hips'],
  ['f-fat-walk', 'f', 'fat', 'walk'], ['f-skinny-cross', 'f', 'skinny', 'cross'], ['f-skinny-raise', 'f', 'skinny', 'raise'],
  ['m-medium-front', 'm', 'medium', 'front'], ['m-sexy-front', 'm', 'sexy', 'front'], ['m-fat-front', 'm', 'fat', 'front'], ['m-skinny-front', 'm', 'skinny', 'front'],
  ['m-medium-walk', 'm', 'medium', 'walk'], ['m-sexy-hips', 'm', 'sexy', 'hips'], ['m-fat-turn', 'm', 'fat', 'turn'],
];
// special finishes, named for what they look like
const SPECIAL = [
  ['f-beige-curvy', 'f', 'مانکن بژ، سایز بزرگ', 'Beige, plus size'], ['f-gold', 'f', 'مانکن طلایی', 'Gold'],
  ['f-gray-sport', 'f', 'مانکن خاکستری، ورزشی', 'Grey, athletic'], ['f-black', 'f', 'مانکن مشکی', 'Black'],
];

export const MANNEQUINS = [
  ...ENTRIES.map(([id, gender, body, pose]) => {
    const b = gender === 'm' && body === 'sexy' ? MALE_SEXY : BODY[body];
    return { id, gender, body, pose, fa: `${b.fa} · ${POSE[pose].fa}`, en: `${b.en} · ${POSE[pose].en}` };
  }),
  ...SPECIAL.map(([id, gender, fa, en]) => ({ id, gender, body: 'special', pose: 'front', fa, en })),
].map((m) => ({ ...m, finish: { 'f-gold': 'gold', 'f-black': 'black', 'f-beige-curvy': 'beige', 'f-gray-sport': 'gray' }[m.id] || 'white' }));

// "special" mannequins have a build of their own
const SPECIAL_BUILD = { 'f-beige-curvy': 'fat', 'f-gold': 'sexy', 'f-gray-sport': 'medium', 'f-black': 'skinny' };
for (const m of MANNEQUINS) if (m.body === 'special') m.body = SPECIAL_BUILD[m.id];

export const BODIES = ['skinny', 'medium', 'sexy', 'fat'];
const has = (text, words) => words.some((w) => text.includes(w));
const squash = (t) => String(t || '').toLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\s]+/g, ' ');

/**
 * What a few words say about the mannequin wanted ("مانکن مشکی لاغر", "plus size, male"): the same reading is used for
 * a seller's note and, with no AI to ask, for the product's own title. Anything not said stays null - the caller decides.
 */
export function readNote(text) {
  const t = squash(text);
  const out = { gender: null, bodies: [], finish: null };
  if (has(t, ['مردانه', 'آقایان', 'مرد ', 'پسرانه', ' men', 'male', 'mens']) || /(^|\s)مرد($|\s)/.test(t)) out.gender = 'm';
  if (has(t, ['زنانه', 'بانوان', 'خانم', 'دخترانه', 'women', 'female']) && out.gender !== 'm') out.gender = 'f';
  if (has(t, ['لاغر', 'باریک', 'اسلیم', 'slim', 'skinny', 'petite'])) out.bodies.push('skinny');
  if (has(t, ['متوسط', 'مدیوم', 'medium', 'average'])) out.bodies.push('medium');
  if (has(t, ['اندام دار', 'اندامدار', 'ساعت شنی', 'curvy', 'hourglass', 'عضلانی', 'ورزشکار', 'muscular'])) out.bodies.push('sexy');
  if (has(t, ['سایز بزرگ', 'چاق', 'پلاس', 'درشت', 'فری سایز بزرگ', 'xl', 'plus size', 'plus-size', 'large size', 'بزرگ سایز'])) out.bodies.push('fat');
  if (has(t, ['طلایی', 'gold'])) out.finish = 'gold';
  else if (has(t, ['مشکی', 'black'])) out.finish = 'black';
  else if (has(t, ['بژ', 'beige', 'پوست'])) out.finish = 'beige';
  else if (has(t, ['خاکستری', 'طوسی', 'grey', 'gray'])) out.finish = 'gray';
  else if (has(t, ['سفید', 'white'])) out.finish = 'white';
  out.bodies = [...new Set(out.bodies)];
  return out;
}

/**
 * Which mannequins to use for `count` pictures: they fit what is wanted (gender, builds, finish), and differ from each
 * other (a different build or pose each time) so several pictures are several looks, not one repeated. A wish that
 * matches nothing is relaxed rather than failing: finish first, then builds, then gender.
 */
export function plan({ gender = null, bodies = [], finish = null, count = 1, seed = 0 } = {}) {
  const rank = (m) => (m.pose === 'front' ? 0 : 1);
  const pool = (g, b, f) => MANNEQUINS.filter((m) => (!g || m.gender === g) && (!b?.length || b.includes(m.body)) && (!f || m.finish === f));
  let list = pool(gender, bodies, finish);
  if (!list.length) list = pool(gender, bodies, null);
  if (!list.length) list = pool(gender, null, null);
  if (!list.length) list = MANNEQUINS;
  // the white ones first unless a finish was asked for; then plain standing before posed; a stable shuffle by seed
  const order = [...list].sort((a, b) => (finish ? 0 : (a.finish === 'white' ? 0 : 1) - (b.finish === 'white' ? 0 : 1)) || rank(a) - rank(b) || ((a.id.charCodeAt(2) * 7 + seed) % 5) - ((b.id.charCodeAt(2) * 7 + seed) % 5));
  const picked = [];
  const seenBody = new Set();
  const seenPose = new Set();
  // first pass: a new build and a new pose each; then whatever is left
  for (const m of order) { if (picked.length < count && !seenBody.has(m.body) && !seenPose.has(m.pose)) { picked.push(m); seenBody.add(m.body); seenPose.add(m.pose); } }
  for (const m of order) { if (picked.length < count && !picked.includes(m) && !seenPose.has(m.pose)) { picked.push(m); seenPose.add(m.pose); } }
  for (const m of order) { if (picked.length < count && !picked.includes(m)) picked.push(m); }
  return picked.slice(0, count).map((m) => m.id);
}

export const mannequinById = (id) => MANNEQUINS.find((m) => m.id === id) || null;

export function createMannequinsService({ config }) {
  const base = () => `${config.platform.apiBaseUrl}/media/m/`;
  const present = (m) => ({ id: m.id, gender: m.gender, body: m.body, pose: m.pose, finish: m.finish, label: m.fa, labelEn: m.en, url: `${base()}${m.id}.jpg` });

  /** The picture as bytes, or null for a name that is not in the library. */
  async function read(name) {
    const id = String(name || '').replace(/\.jpg$/, '');
    if (!mannequinById(id)) return null;
    try { return await fs.readFile(path.join(DIR, `${id}.jpg`)); } catch { return null; }
  }

  return { list: () => MANNEQUINS.map(present), plan, readNote, get: (id) => (mannequinById(id) ? present(mannequinById(id)) : null), read };
}
