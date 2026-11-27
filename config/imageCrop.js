// Rezanje slika proizvoda po izboru admina (Admin > Proizvodi > Namjesti).
// Original uvijek ostaje na disku, a ovdje pamtimo iz koje slike i kojeg
// dijela je rez nastao, da se ista slika može kasnije drugačije namjestiti.
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const Settings = require('../models/Settings');
const { UPLOADS_DIR } = require('./paths');
const { saveUploadedImage } = require('./images');

const KEY = 'image_crops';
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_WIDTH = 1400;

// Putanja na disku, samo unutar uploads ili public foldera (bez "../").
function diskPath(src) {
  if (typeof src !== 'string' || !src.startsWith('/') || src.includes('\0')) return null;
  const isUpload = src.startsWith('/uploads/');
  const root = isUpload ? UPLOADS_DIR : PUBLIC_DIR;
  const file = path.resolve(root, isUpload ? src.slice('/uploads/'.length) : `.${src}`);
  return file.startsWith(root + path.sep) ? file : null;
}

function cropInfo() {
  const saved = Settings.get(KEY, {});
  return saved && typeof saved === 'object' ? saved : {};
}

// Dio slike u procentima (0-1); null kad podaci nisu ispravni.
function parseRect(rect) {
  if (!rect || typeof rect !== 'object') return null;
  const [x, y, w, h] = ['x', 'y', 'w', 'h'].map((k) => Number(rect[k]));
  if (![x, y, w, h].every(Number.isFinite) || w < 0.02 || h < 0.02) return null;
  const width = Math.min(1, w);
  const height = Math.min(1, h);
  return { x: Math.min(Math.max(0, x), 1 - width), y: Math.min(Math.max(0, y), 1 - height), w: width, h: height };
}

function parseJson(text, fallback) {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : fallback;
  } catch (e) {
    return fallback;
  }
}

// Vraća putanju nove, izrezane slike. Već izrezana slika se reže iz svog originala.
async function cropImage(src, rawRect) {
  const rect = parseRect(rawRect);
  if (!rect) return src;
  const saved = cropInfo()[src];
  const original = saved && typeof saved.original === 'string' ? saved.original : src;
  const file = diskPath(original);
  if (!file) return src;
  try {
    const { data, info } = await sharp(await fs.promises.readFile(file))
      .rotate()
      .flatten({ background: '#ffffff' })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const left = Math.min(info.width - 1, Math.round(rect.x * info.width));
    const top = Math.min(info.height - 1, Math.round(rect.y * info.height));
    const cut = await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
      .extract({
        left,
        top,
        width: Math.max(1, Math.min(info.width - left, Math.round(rect.w * info.width))),
        height: Math.max(1, Math.min(info.height - top, Math.round(rect.h * info.height)))
      })
      .png()
      .toBuffer();
    // Isti format kao ostale slike: velika i mala WebP verzija.
    const name = await saveUploadedImage(cut, UPLOADS_DIR, { width: MAX_WIDTH, quality: 85 });
    const result = `/uploads/${name}`;
    Settings.set(KEY, { ...cropInfo(), [result]: { original, rect } });
    return result;
  } catch (err) {
    console.error(`Slika ${original} nije izrezana:`, err.message);
    return src;
  }
}

module.exports = { cropImage, cropInfo, parseJson, parseRect };
