// Hero slika ili video popunjava širok okvir na računaru i uzak i visok na
// mobitelu, pa se ne reže jednom zauvijek: admin bira tačku koja uvijek ostaje
// vidljiva (x, y u procentima) i zum (1-3). Isto važi za sliku i za video.
const MAX_ZOOM = 3;

function parseFocus(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const [x, y, z] = ['x', 'y', 'z'].map((key) => Number(value[key]));
  if (![x, y].every(Number.isFinite)) return null;
  const round = (n) => Math.round(n * 10) / 10;
  return {
    x: round(Math.min(100, Math.max(0, x))),
    y: round(Math.min(100, Math.max(0, y))),
    z: Number.isFinite(z) ? Math.round(Math.min(MAX_ZOOM, Math.max(1, z)) * 100) / 100 : 1
  };
}

function parseJson(text, fallback) {
  if (typeof text !== 'string' || !text) return fallback;
  try {
    const value = JSON.parse(text);
    return value === null || value === undefined ? fallback : value;
  } catch (e) {
    return fallback;
  }
}

// Iz forme: focus_existing = { putanja: {x,y,z} }, focus_new = [{x,y,z}, ...] po redu novih slika.
// Slika koja nije dirana zadržava staru tačku; uklonjena slika gubi svoju.
function focusFromBody(body, keptImages, newImages, current = {}) {
  const existing = parseJson(body.focus_existing, {});
  const added = parseJson(body.focus_new, []);
  const focus = {};
  keptImages.forEach((image) => {
    const chosen = existing && typeof existing === 'object' && Object.prototype.hasOwnProperty.call(existing, image) ? existing[image] : null;
    const value = parseFocus(chosen) || parseFocus((current || {})[image]);
    if (value) focus[image] = value;
  });
  newImages.forEach((image, index) => {
    const value = Array.isArray(added) ? parseFocus(added[index]) : null;
    if (value) focus[image] = value;
  });
  return focus;
}

// Tačka za video iz forme: prazno polje = bez promjene (undefined).
function videoFocusFromBody(body) {
  if (!body.video_focus) return undefined;
  return parseFocus(parseJson(body.video_focus, null));
}

// Inline stil za <img>/<video>; prazno kad tačka nije birana, pa izgled ostaje kao do sada.
// Zum ide preko --hero-z, jer animacija karusela već koristi transform.
function focusStyle(focus) {
  const f = parseFocus(focus);
  if (!f) return '';
  const zoom = f.z > 1 ? ` --hero-z:${f.z}; transform-origin:${f.x}% ${f.y}%;` : '';
  return `object-position:${f.x}% ${f.y}%;${zoom}`;
}

module.exports = { MAX_ZOOM, parseFocus, parseJson, focusFromBody, videoFocusFromBody, focusStyle };
