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
];

export const mannequinById = (id) => MANNEQUINS.find((m) => m.id === id) || null;

export function createMannequinsService({ config }) {
  const base = () => `${config.platform.apiBaseUrl}/media/m/`;
  const present = (m) => ({ id: m.id, gender: m.gender, body: m.body, pose: m.pose, label: m.fa, labelEn: m.en, url: `${base()}${m.id}.jpg` });

  /** The picture as bytes, or null for a name that is not in the library. */
  async function read(name) {
    const id = String(name || '').replace(/\.jpg$/, '');
    if (!mannequinById(id)) return null;
    try { return await fs.readFile(path.join(DIR, `${id}.jpg`)); } catch { return null; }
  }

  return { list: () => MANNEQUINS.map(present), get: (id) => (mannequinById(id) ? present(mannequinById(id)) : null), read };
}
