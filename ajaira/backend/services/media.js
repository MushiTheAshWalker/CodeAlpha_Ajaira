const fs = require('fs/promises'), path = require('path'), crypto = require('crypto');
const multer = require('multer');
const { imageSize: sizeOf } = require('image-size');
const env = require('../config/env');
const { fail } = require('./errors');
const cloudinary = require('cloudinary').v2; // reads CLOUDINARY_URL itself
const LOCAL_DIR = path.join(__dirname, '../uploads');
const IMAGE_MAX = 8 * 1024 * 1024, VIDEO_MAX = 30 * 1024 * 1024;

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: VIDEO_MAX, files: 6, fields: 20 } });

// Trust the file's bytes, never its name or declared MIME type.
function sniff(b) {
  const at = (i, s) => b.subarray(i, i + s.length).toString('latin1') === s;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: 'image', ext: 'jpg' };
  if (at(0, '\x89PNG\r\n\x1a\n')) return { type: 'image', ext: 'png' };
  if (at(0, 'GIF87a') || at(0, 'GIF89a')) return { type: 'image', ext: 'gif' };
  if (at(0, 'RIFF') && at(8, 'WEBP')) return { type: 'image', ext: 'webp' };
  if (at(4, 'ftyp')) return { type: 'video', ext: 'mp4' };
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { type: 'video', ext: 'webm' };
  return null;
}
function check(file, { video = false } = {}) {
  const kind = sniff(file.buffer);
  if (!kind || (kind.type === 'video' && !video)) fail(415, video ? 'Use a JPG, PNG, GIF, WebP, MP4 or WebM file.' : 'Use a JPG, PNG, GIF or WebP image.');
  if (kind.type === 'image' && file.size > IMAGE_MAX) fail(413, 'Images must be 8 MB or smaller.');
  return kind;
}
async function store(file, options) {
  const kind = check(file, options);
  if (env.cloudinaryUrl) {
    const r = await new Promise((resolve, reject) => cloudinary.uploader.upload_stream(
      { folder: 'ajaira', resource_type: kind.type, transformation: kind.type === 'image' ? [{ width: 2048, height: 2048, crop: 'limit' }] : undefined },
      (err, res) => err ? reject(err) : resolve(res)).end(file.buffer));
    return { url: r.secure_url, publicId: `${kind.type}:${r.public_id}`, type: kind.type, width: r.width || null, height: r.height || null };
  }
  // Development fallback only (env.js requires Cloudinary in production).
  await fs.mkdir(LOCAL_DIR, { recursive: true });
  const name = `${crypto.randomUUID()}.${kind.ext}`;
  await fs.writeFile(path.join(LOCAL_DIR, name), file.buffer);
  let dim = {};
  if (kind.type === 'image') try { dim = sizeOf(file.buffer); } catch { /* unreadable header: dimensions stay unknown */ }
  return { url: '/uploads/' + name, publicId: 'local:' + name, type: kind.type, width: dim.width || null, height: dim.height || null };
}
async function remove(publicIds) {
  for (const key of publicIds.filter(Boolean)) {
    const [type, id] = key.split(/:(.+)/);
    try {
      if (type === 'local') await fs.unlink(path.join(LOCAL_DIR, path.basename(id)));
      else await cloudinary.uploader.destroy(id, { resource_type: type });
    } catch (e) { console.error('media cleanup failed', key, e.message); }
  }
}
module.exports = { upload, store, check, remove, LOCAL_DIR };
