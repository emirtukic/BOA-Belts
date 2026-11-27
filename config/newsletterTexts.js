// Tekstovi o newsletteru i promo kodovi u mailovima dobrodošlice: admin ih
// mijenja u Newsletter > Tekstovi i u Promo kodovi.
const Settings = require('../models/Settings');
const PromoCode = require('../models/PromoCode');

const KEY = 'newsletter_texts';

const DEFAULTS = {
  heading: 'Prijavite se na newsletter',
  text: 'Prvi saznajte za nove modele, priče iz radionice i posebne ponude.',
  registerLabel: 'Želim primati newsletter sa novim modelima i ponudama',
  // Kod u mailu nakon prijave na newsletter i kod u mailu nakon registracije naloga.
  welcomeCode: '',
  registerCode: ''
};

// Checkbox pri registraciji mora imati neki tekst i kad admin obrise svoj.
const REGISTER_FALLBACK = 'Želim primati newsletter sa novim kolekcijama i ponudama';

// Promo kod za mail, ili null ako nije izabran, ugašen je, obrisan ili je istekao.
function activeCode(code) {
  const check = code ? PromoCode.validate(code) : { ok: false };
  return check.ok ? check.promo : null;
}

function getNewsletterTexts() {
  const saved = Settings.get(KEY, {}) || {};
  const texts = { ...DEFAULTS };
  Object.keys(DEFAULTS).forEach((field) => {
    if (typeof saved[field] === 'string') texts[field] = saved[field];
  });
  return { ...texts, registerLabelShown: texts.registerLabel || REGISTER_FALLBACK };
}

// Čuva samo poslana polja, ostala ostaju kakva jesu.
function saveNewsletterTexts(texts) {
  const saved = { ...(Settings.get(KEY, {}) || {}) };
  Object.keys(DEFAULTS).forEach((field) => {
    if (typeof texts[field] === 'string') saved[field] = texts[field];
  });
  Settings.set(KEY, saved);
}

// Koji kod ide u koji mail: 'register' = potvrđen nalog, 'newsletter' = prijava na newsletter.
const MAIL_FIELDS = { register: 'registerCode', newsletter: 'welcomeCode' };

function mailsForCode(code) {
  const texts = getNewsletterTexts();
  return { register: !!code && texts.registerCode === code, newsletter: !!code && texts.welcomeCode === code };
}

// Jedan mail ima najviše jedan kod: uključen kod zamjenjuje prethodni.
function setMailsForCode(oldCode, code, mails) {
  const texts = getNewsletterTexts();
  Object.entries(MAIL_FIELDS).forEach(([mail, field]) => {
    if (mails[mail]) saveNewsletterTexts({ [field]: code });
    else if (texts[field] && (texts[field] === oldCode || texts[field] === code)) saveNewsletterTexts({ [field]: '' });
  });
}

const registerPromo = () => activeCode(getNewsletterTexts().registerCode);
const newsletterPromo = () => activeCode(getNewsletterTexts().welcomeCode);

module.exports = {
  getNewsletterTexts,
  saveNewsletterTexts,
  mailsForCode,
  setMailsForCode,
  registerPromo,
  newsletterPromo,
  NEWSLETTER_DEFAULTS: DEFAULTS
};
