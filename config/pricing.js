// Poštarina za cijelu BiH. Admin je mijenja u Admin > Poštarina; 0 = besplatna
// dostava. Isti iznos ide u korpu, narudžbu, mailove i podatke za Google.
// Već napravljene narudžbe čuvaju svoju poštarinu (kolona shipping_km).
const Settings = require('../models/Settings');

const DEFAULT_SHIPPING_KM = 10;
const MAX_SHIPPING_KM = 500;
const SHIPPING_KEY = 'shipping_price_km';

function getShippingPrice() {
  const saved = Settings.get(SHIPPING_KEY);
  return typeof saved === 'number' && Number.isFinite(saved) && saved >= 0 && saved <= MAX_SHIPPING_KM ? saved : DEFAULT_SHIPPING_KM;
}

function saveShippingPrice(price) {
  Settings.set(SHIPPING_KEY, price);
}

// "10", "12,5" ili "12.50" -> broj; null kad unos nije ispravna cijena.
function parsePrice(value) {
  const text = String(value == null ? '' : value).trim().replace(',', '.');
  if (!/^[0-9]{1,3}([.][0-9]{1,2})?$/.test(text)) return null;
  const price = Number(text);
  return price <= MAX_SHIPPING_KM ? price : null;
}

// Za rečenice: 10 -> "10 KM", 12.5 -> "12,50 KM".
function priceText(price) {
  return `${Number.isInteger(price) ? price : price.toFixed(2).replace('.', ',')} KM`;
}

module.exports = { DEFAULT_SHIPPING_KM, getShippingPrice, saveShippingPrice, parsePrice, priceText };
