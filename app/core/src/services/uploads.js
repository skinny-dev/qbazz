import fs from 'node:fs/promises';
import path from 'node:path';
import { COLLECTIONS } from '../models/schemas.js';
import { ConflictError, ValidationError } from '../errors.js';
import { newId } from '../util/ids.js';
import { randomToken } from '../util/crypto.js';
import { telegramFetch } from '../util/telegramFetch.js';
import { isTelegramPhoto, parsePage } from '../util/telegramPublic.js';

const MAX_BYTES = 1_500_000; // after decoding; the web client resizes well below this

/**
 * A Telegram file link, raw (it holds the bot token) or in its public /media/tg form. Telegram only promises such a
 * link for about an hour, so a picture stored as one goes blank soon after - it has to be kept here instead.
 */
const TG_PATH = /(?:api\.telegram\.org\/file\/bot[^/\s]+\/|\/media\/tg\?p=)([^\s&#]+)/;
export const telegramPathOf = (url) => {
  const m = TG_PATH.exec(String(url || ''));
  return m ? decodeURIComponent(m[1]) : null;
};

/** What the file really is, from its first bytes — never from what the client says it is. */
function sniff(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', type: 'image/png' };
  if (buffer.length > 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  return null;
}

/**
 * Images uploaded from the website (a product photo during onboarding, later a
 * logo). They are written to disk next to the data file and served back from
 * `/media/u/<name>`; the URL is what products store, exactly like a Telegram
 * photo URL. Only JPEG, PNG and WebP are accepted, identified by content.
 */
export function createUploadsService(ctx) {
  const { store: db, config } = ctx;
  const rows = db.collection(COLLECTIONS.uploads);
  const dir = config.uploads.dir;

  // `maxBytes`: a picture this server fetched itself (an AI result, a channel photo) may be larger than what a browser sends
  async function saveImage(accountId, base64, { maxBytes = MAX_BYTES } = {}) {
    if (typeof base64 !== 'string' || !base64) throw ValidationError.of('data', 'validation.required', { field: 'Image' });
    const buffer = Buffer.from(base64.replace(/^data:[^,]*,/, ''), 'base64');
    if (!buffer.length || buffer.length > maxBytes) throw ValidationError.of('data', 'err.upload_size');
    const kind = sniff(buffer);
    if (!kind) throw ValidationError.of('data', 'err.upload_type');
    if ((await rows.count({ accountId })) >= (config.uploads.maxPerAccount || 3000)) throw new ConflictError('err.upload_limit');

    const name = `${randomToken(12).replace(/[^A-Za-z0-9]/g, '').slice(0, 16)}${Date.now().toString(36)}.${kind.ext}`;
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, name), buffer);
    const record = await rows.insert({ id: newId('upl'), accountId, name, type: kind.type, bytes: buffer.length });
    return { id: record.id, name, url: `${config.platform.apiBaseUrl}/media/u/${name}`, bytes: buffer.length, type: kind.type };
  }

  async function read(name) {
    if (!/^[A-Za-z0-9]+\.(jpg|png|webp)$/.test(name)) return null;
    try {
      const buffer = await fs.readFile(path.join(dir, name));
      return { buffer, type: sniff(buffer)?.type || 'application/octet-stream' };
    } catch {
      return null;
    }
  }

  /**
   * Uploaded images are stored with the address they were served from. When the site moves (a new host or port),
   * point them at where this core serves them now; anything not ours (a Telegram photo URL) is left alone.
   */
  async function rebase() {
    const base = `${config.platform.apiBaseUrl}/media/u/`;
    const ours = /^https?:\/\/[^?#]*?\/media\/u\//;
    const fix = (url) => (typeof url === 'string' && ours.test(url) && !url.startsWith(base) ? url.replace(ours, base) : url);
    let changed = 0;
    const apply = async (collection, fields) => {
      for (const row of await db.collection(collection).find({ where: (r) => fields.some((f) => (Array.isArray(r[f]) ? r[f].some((u) => fix(u) !== u) : fix(r[f]) !== r[f])) })) {
        const patch = {};
        for (const f of fields) patch[f] = Array.isArray(row[f]) ? row[f].map(fix) : fix(row[f]);
        await db.collection(collection).update(row.id, patch);
        changed++;
      }
    };
    await apply(COLLECTIONS.products, ['images', 'videoUrl', 'videoPoster']);
    await apply(COLLECTIONS.stores, ['logoUrl', 'bannerUrl']);
    await apply(COLLECTIONS.accounts, ['avatarUrl']);
    return changed;
  }

  const tg = () => {
    const t = config.telegram || {};
    return { token: t.botToken, base: String(t.apiBase || 'https://api.telegram.org').replace(/\/+$/, ''), fetch: config.uploads.fetch || telegramFetch(t.proxy) };
  };

  async function download(filePath) {
    const { token, base, fetch: get } = tg();
    if (!token || !/^[\w\-./]+$/.test(filePath) || filePath.includes('..')) return null;
    const res = await get(`${base}/file/bot${token}/${filePath}`, { signal: AbortSignal.timeout(30_000) });
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  }

  /**
   * `url` as something that lasts: a Telegram link is downloaded now and kept here. `fileId` (which never expires)
   * is used when the link is already dead. Anything else, and anything that cannot be fetched, is returned unchanged.
   */
  async function localize(accountId, url, fileId = null) {
    const filePath = telegramPathOf(url);
    if (!filePath) return url;
    try {
      let bytes = await download(filePath);
      const { token, base, fetch: get } = tg();
      if (!bytes && fileId && token) {
        const res = await get(`${base}/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`, { signal: AbortSignal.timeout(30_000) });
        const found = await res.json().catch(() => null);
        if (found?.ok) bytes = await download(found.result.file_path);
      }
      if (!bytes) return url;
      return (await saveImage(accountId, bytes.toString('base64'), { maxBytes: 10_000_000 })).url;
    } catch (err) {
      ctx.log?.warn?.(`telegram picture not kept: ${err.message}`);
      return url;
    }
  }

  const localizeAll = (accountId, urls, fileIds = []) => Promise.all((urls || []).map((u, i) => localize(accountId, u, fileIds?.[i] || null)));

  /**
   * The last resort for a picture whose link died and which has no file id left: the product's post is still on the
   * channel's public page, with its photos. They are read from there, in order, and kept.
   */
  async function fromChannelPost(product, store, ownerId) {
    const link = product.channelLink;
    const username = store?.channels?.telegram?.username;
    const ids = (link?.messageIds?.length ? link.messageIds : [link?.messageId]).map(Number).filter(Boolean);
    if (!username || !ids.length) return [];
    const get = config.channelImport?.fetch || telegramFetch(config.telegram?.webProxy || config.telegram?.proxy);
    const res = await get(`https://t.me/s/${username}?before=${Math.max(...ids) + 1}`, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; Qbazz/1.0)' }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return [];
    const photos = parsePage(await res.text(), username).posts.filter((p) => ids.includes(p.id)).flatMap((p) => p.photos).filter(isTelegramPhoto);
    const kept = [];
    for (const url of photos.slice(0, 10)) {
      const pic = await get(url, { signal: AbortSignal.timeout(30_000) });
      if (pic.ok) kept.push((await saveImage(ownerId, Buffer.from(await pic.arrayBuffer()).toString('base64'), { maxBytes: 10_000_000 })).url);
    }
    return kept;
  }

  /** Pictures saved as Telegram links before this: fetch them again and keep them. Safe to run at every start. */
  async function repairTelegramMedia() {
    let fixed = 0;
    let lost = 0;
    const products = db.collection(COLLECTIONS.products);
    const stores = db.collection(COLLECTIONS.stores);
    for (const p of await products.find({ where: (r) => (r.images || []).some(telegramPathOf) })) {
      const store = await stores.get(p.storeId);
      const owner = store?.ownerAccountId;
      if (!owner) continue;
      let images = await localizeAll(owner, p.images, p.telegramFileIds);
      if (images.some(telegramPathOf)) {
        const found = await fromChannelPost(p, store, owner).catch((err) => { ctx.log?.warn?.(`post photos of ${p.id} not read: ${err.message}`); return []; });
        // only the dead ones are replaced, by position
        if (found.length) images = images.map((u, i) => (telegramPathOf(u) ? found[i] || u : u));
      }
      images.forEach((u, i) => { if (telegramPathOf(u)) lost += 1; else if (u !== p.images[i]) fixed += 1; });
      if (images.some((u, i) => u !== p.images[i])) await products.update(p.id, { images });
    }
    for (const s of await stores.find({ where: (r) => telegramPathOf(r.logoUrl) || telegramPathOf(r.bannerUrl) })) {
      const patch = {};
      for (const f of ['logoUrl', 'bannerUrl']) {
        if (!telegramPathOf(s[f])) continue;
        const next = await localize(s.ownerAccountId, s[f]);
        if (next !== s[f]) { patch[f] = next; fixed += 1; } else lost += 1;
      }
      if (Object.keys(patch).length) await stores.update(s.id, patch);
    }
    return { fixed, lost };
  }

  return { saveImage, read, rebase, localize, localizeAll, repairTelegramMedia };
}
