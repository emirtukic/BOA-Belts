// Tekstovi svih automatskih mailova: admin ih mijenja u Admin > Mailovi.
// Oznake u vitičastim zagradama mailer mijenja pravim podacima. "blocks" su
// veći dijelovi (tabela proizvoda, dugme...), "vars" su običan tekst.
// Dok admin ništa ne promijeni, mailovi koriste ove početne tekstove.
const Settings = require('../models/Settings');
const { escapeHtml: esc } = require('./format');
const { styleRichEmailHtml } = require('./emailTemplate');
const { CONTACT_EMAIL, PHONES, CHAT_NUMBER } = require('./site');

const KEY = 'mail_templates';

const VAR_LABELS = { ime: 'Ime kupca', broj: 'Broj narudžbe', adresa: 'Adresa', telefon: 'Telefon', ukupan_iznos: 'Ukupan iznos' };
const BLOCK_LABELS = {
  dugme: 'Dugme',
  promo_kod: 'Promo kod',
  stavke: 'Naručeni proizvodi',
  iznosi: 'Cijene i ukupno',
  pracenje: 'Praćenje pošiljke',
  podaci_kupca: 'Podaci kupca',
  upit: 'Podaci i poruka upita'
};
const PROMO_INTRO = 'Kao dobrodošlicu, evo promo koda za {popust} popusta koji možete iskoristiti pri narudžbi:';
const WHATSAPP = `https://wa.me/${CHAT_NUMBER}`;
const ORDER_VARS = ['ime', 'broj', 'adresa', 'telefon', 'ukupan_iznos'];

const TEMPLATES = [
  {
    id: 'potvrda-naloga',
    label: 'Potvrda e-maila',
    when: 'Kad kupac napravi nalog, da potvrdi e-mail adresu.',
    vars: ['ime'],
    blocks: ['dugme'],
    required: ['dugme'],
    subject: 'Potvrdite svoj nalog - Boa Belts',
    preheader: 'Samo još jedan korak do aktivacije naloga',
    buttonLabel: 'Potvrdite e-mail',
    body: '<h2>Potvrdite svoju e-mail adresu</h2><p>Zdravo {ime},</p><p>Hvala što ste se registrovali na Boa Belts. Kliknite na dugme ispod da potvrdite svoju e-mail adresu i aktivirate nalog.</p><p>{dugme}</p><p>Ako niste vi tražili kreiranje naloga, slobodno ignorišite ovaj e-mail.</p>'
  },
  {
    id: 'dobrodoslica',
    label: 'Dobrodošlica nakon registracije',
    when: 'Kad kupac potvrdi nalog ili se prijavi preko Google-a.',
    vars: ['ime'],
    blocks: ['dugme', 'promo_kod'],
    required: [],
    subject: 'Dobrodošli u Boa Belts',
    preheader: 'Vaš nalog je uspješno kreiran',
    buttonLabel: 'Pogledajte kolekciju',
    promoIntro: PROMO_INTRO,
    body: '<h2>Dobrodošli, {ime}!</h2><p>Vaš nalog na Boa Belts je uspješno kreiran. Sada možete pratiti svoje narudžbe, čuvati podatke za dostavu i brže naručivati.</p><p>Hvala što ste dio naše priče i ručno rađenih kožnih dodataka iz Travnika.</p><p>{dugme}</p><p>{promo_kod}</p>'
  },
  {
    id: 'newsletter',
    label: 'Dobrodošlica na newsletter',
    when: 'Kad se neko prijavi na newsletter.',
    vars: [],
    blocks: ['dugme', 'promo_kod'],
    required: [],
    subject: 'Dobrodošli u Boa Belts newsletter',
    preheader: 'Hvala na prijavi',
    buttonLabel: 'Pogledajte kolekciju',
    promoIntro: PROMO_INTRO,
    body: '<h2>Dobrodošli u Boa Belts porodicu!</h2><p>Hvala što ste se prijavili na naš newsletter - sada ćete prvi saznati za nove kolekcije, priče iz radionice i posebne ponude.</p><p>{dugme}</p><p>{promo_kod}</p>'
  },
  {
    id: 'nova-lozinka',
    label: 'Zaboravljena lozinka',
    when: 'Kad kupac traži novu lozinku.',
    vars: ['ime'],
    blocks: ['dugme'],
    required: ['dugme'],
    subject: 'Resetovanje lozinke - Boa Belts',
    preheader: 'Postavite novu lozinku za vaš nalog',
    buttonLabel: 'Postavite novu lozinku',
    body: '<h2>Zaboravili ste lozinku?</h2><p>Zdravo {ime},</p><p>Kliknite na dugme ispod da postavite novu lozinku. Link vrijedi 1 sat.</p><p>{dugme}</p><p>Ako niste vi tražili promjenu lozinke, slobodno ignorišite ovaj e-mail.</p>'
  },
  {
    id: 'narudzba',
    label: 'Potvrda narudžbe',
    when: 'Kad kupac završi narudžbu.',
    vars: ORDER_VARS,
    blocks: ['stavke', 'iznosi'],
    required: ['stavke', 'iznosi'],
    subject: 'Potvrda narudžbe #{broj} - Boa Belts',
    preheader: 'Vaša narudžba #{broj} je primljena',
    body: `<h2>Hvala na narudžbi, {ime}!</h2><p>Vaša narudžba <strong>#{broj}</strong> je uspješno primljena i uskoro krećemo u izradu.</p><p>Plaćanje: pouzećem prilikom preuzimanja.</p><p>{stavke}</p><p>{iznosi}</p><p><br></p><p>Dostava na: {adresa}<br>Telefon: {telefon}</p><p>Vašu narudžbu sada izrađujemo. Kad je pošaljemo, javit ćemo vam e-mailom broj pošiljke, a dostava širom BiH tada traje 3-4 radna dana.</p><p>Imate pitanje? Odgovorite na ovaj e-mail ili nam pišite na <a href="${WHATSAPP}">WhatsApp</a>.</p>`
  },
  {
    id: 'poslano',
    // Admin kvačicom pali i gasi okvir sa praćenjem; ugašen se ne vraća ni kao obavezan dio.
    showTracking: true,
    label: 'Narudžba je poslana',
    when: 'Kad u adminu narudžbu označiš kao poslanu.',
    vars: ORDER_VARS,
    blocks: ['pracenje', 'stavke', 'iznosi'],
    required: ['pracenje'],
    subject: 'Narudžba #{broj} je poslana - Boa Belts',
    preheader: 'Narudžba #{broj} je na putu ka vama',
    body: '<h2>Vaša narudžba je poslana!</h2><p>Zdravo {ime}, narudžba <strong>#{broj}</strong> je upravo poslana na adresu:</p><p>{adresa}</p><p>{pracenje}</p><p>{stavke}</p><p>Hvala što ste odabrali Boa Belts. Javite nam se ako imate bilo kakvo pitanje.</p>'
  },
  {
    id: 'pracenje',
    // Admin može ugasiti cijeli mail.
    enabled: true,
    label: 'Broj za praćenje',
    when: 'Kad kupcu naknadno pošalješ broj pošiljke.',
    vars: ORDER_VARS,
    blocks: ['pracenje', 'stavke', 'iznosi'],
    required: ['pracenje'],
    subject: 'Praćenje narudžbe #{broj} - Boa Belts',
    preheader: 'Broj pošiljke za narudžbu #{broj}',
    body: '<h2>Broj za praćenje vaše narudžbe</h2><p>Zdravo {ime}, evo podataka za praćenje narudžbe <strong>#{broj}</strong>:</p><p>{pracenje}</p><p>Javite nam se ako imate bilo kakvo pitanje.</p>'
  },
  {
    id: 'otkazano',
    label: 'Narudžba je otkazana',
    when: 'Kad u adminu otkažeš narudžbu.',
    vars: ORDER_VARS,
    blocks: ['stavke', 'iznosi'],
    required: [],
    subject: 'Narudžba #{broj} je otkazana - Boa Belts',
    preheader: 'Narudžba #{broj} je otkazana',
    body: `<h2>Narudžba #{broj} je otkazana</h2><p>Zdravo {ime}, vaša narudžba <strong>#{broj}</strong> je otkazana i neće biti poslana.</p><p>{stavke}</p><p>Ako mislite da je došlo do greške ili imate pitanje, javite nam se na <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.</p>`
  },
  {
    id: 'nova-narudzba',
    label: 'Nova narudžba (stiže tebi)',
    when: 'Obavijest tebi kad stigne narudžba.',
    vars: ORDER_VARS,
    blocks: ['podaci_kupca', 'stavke', 'iznosi', 'dugme'],
    required: ['podaci_kupca', 'stavke', 'iznosi', 'dugme'],
    subject: 'Nova narudžba #{broj} - {ime}',
    preheader: 'Nova narudžba od {ime}, {ukupan_iznos}',
    buttonLabel: 'Otvorite narudžbu u adminu',
    body: '<h2>Nova narudžba #{broj}</h2><p>{podaci_kupca}</p><p>{stavke}</p><p>{iznosi}</p><p>{dugme}</p>'
  },
  {
    id: 'upit',
    label: 'Upit sa sajta (stiže tebi)',
    when: 'Kad neko pošalje poruku preko stranice Kontakt.',
    vars: ['ime'],
    blocks: ['upit'],
    required: ['upit'],
    subject: 'Novi upit sa sajta - {ime}',
    preheader: 'Upit od {ime}',
    body: '<h2>Novi upit sa sajta</h2><p>{upit}</p><p>Kliknite "Odgovori" u svom mailu - odgovor ide direktno kupcu.</p>'
  },
  {
    id: 'novi-kupac',
    label: 'Nova registracija (stiže tebi)',
    when: 'Kad neko napravi nalog na sajtu.',
    vars: ['ime'],
    blocks: ['podaci_kupca', 'dugme'],
    required: ['podaci_kupca'],
    subject: 'Nova registracija - {ime}',
    preheader: 'Nova registracija: {ime}',
    buttonLabel: 'Pogledajte kupce u adminu',
    body: '<h2>Nova registracija</h2><p>{podaci_kupca}</p><p>Kupac je napravio nalog. Nalog postaje aktivan kad kupac potvrdi e-mail adresu.</p><p>{dugme}</p>'
  },
  {
    id: 'kupac-potvrdio',
    label: 'Kupac je potvrdio nalog (stiže tebi)',
    when: 'Kad kupac potvrdi e-mail adresu svog naloga.',
    vars: ['ime'],
    blocks: ['podaci_kupca', 'dugme'],
    required: ['podaci_kupca'],
    subject: 'Kupac je potvrdio nalog - {ime}',
    preheader: 'Kupac je potvrdio nalog: {ime}',
    buttonLabel: 'Pogledajte kupce u adminu',
    body: '<h2>Kupac je potvrdio nalog</h2><p>{podaci_kupca}</p><p>Kupac je potvrdio e-mail adresu i nalog je aktivan.</p><p>{dugme}</p>'
  },
  {
    id: 'novi-kupac-google',
    label: 'Registracija preko Google-a (stiže tebi)',
    when: 'Kad neko napravi nalog preko Google-a.',
    vars: ['ime'],
    blocks: ['podaci_kupca', 'dugme'],
    required: ['podaci_kupca'],
    subject: 'Nova registracija preko Google-a - {ime}',
    preheader: 'Nova registracija preko Google-a: {ime}',
    buttonLabel: 'Pogledajte kupce u adminu',
    body: '<h2>Nova registracija preko Google-a</h2><p>{podaci_kupca}</p><p>Kupac je napravio nalog preko Google-a; e-mail je već potvrđen.</p><p>{dugme}</p>'
  },
  {
    id: 'podnozje',
    label: 'Podnožje svih mailova',
    when: 'Piše na dnu svakog maila. Adresa sajta i link za odjavu sa newslettera dodaju se sami.',
    footer: true,
    vars: [],
    blocks: [],
    required: [],
    body: `<p><strong>Boa Belts</strong><br>Travnik, Bosna i Hercegovina<br><a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a> · ${PHONES[0].replace(/ /g, ' ')}<br><a href="${WHATSAPP}">Pišite nam na WhatsApp</a></p>`
  }
];
const FIELDS = ['subject', 'preheader', 'buttonLabel', 'promoIntro', 'body'];

const definition = (id) => TEMPLATES.find((t) => t.id === id) || null;

function savedAll() {
  const saved = Settings.get(KEY, {});
  return saved && typeof saved === 'object' ? saved : {};
}

function getTemplate(id) {
  const def = definition(id);
  if (!def) return null;
  const saved = savedAll()[id] || {};
  const result = { ...def, edited: Object.keys(saved).length > 0 };
  FIELDS.forEach((field) => {
    if (def[field] !== undefined && typeof saved[field] === 'string') result[field] = saved[field];
  });
  ['showTracking', 'enabled'].forEach((field) => {
    if (def[field] !== undefined && typeof saved[field] === 'boolean') result[field] = saved[field];
  });
  return result;
}

const allTemplates = () => TEMPLATES.map((t) => getTemplate(t.id));

function saveTemplate(id, values) {
  Settings.set(KEY, { ...savedAll(), [id]: values });
}

function resetTemplate(id) {
  const saved = { ...savedAll() };
  delete saved[id];
  Settings.set(KEY, saved);
}

// Iz editora propuštamo samo ono što mail treba; sve ostalo (stilovi, skripte) otpada.
const ALLOWED = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'h2', 'h3', 'ul', 'ol', 'li', 'a', 'img']);
function attr(text, name) {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(text);
  return match ? match[1] || match[2] || '' : '';
}
// Vrijednost atributa: bez navodnika i znakova koji bi izašli iz atributa.
const safeAttr = (value) => value.replace(/["<>\s]/g, '');

function cleanHtml(html) {
  return String(html || '')
    .slice(0, 100000)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|svg|math)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(\/?)([a-z0-9]+)((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi, (match, close, rawTag, attrs) => {
      const tag = rawTag.toLowerCase();
      if (!ALLOWED.has(tag)) return '';
      if (close) return `</${tag}>`;
      const align = /ql-align-(center|right|justify)/.exec(attr(attrs, 'class'));
      const keep = align ? ` class="ql-align-${align[1]}"` : '';
      if (tag === 'a') {
        const href = safeAttr(attr(attrs, 'href'));
        return /^(https?:\/\/|mailto:|tel:)/i.test(href) ? `<a href="${href}">` : '<a>';
      }
      if (tag === 'img') {
        const src = safeAttr(attr(attrs, 'src'));
        return /^https?:\/\//i.test(src) ? `<img src="${src}" alt="">` : '';
      }
      return `<${tag}${keep}>`;
    })
    .replace(/<(?![/a-z])/gi, '&lt;');
}

// Slika ili tekst: prazan editor ostavlja samo <p><br></p>.
const isEmptyHtml = (html) => !/<img /.test(html) && !html.replace(/<[^>]+>|&nbsp;/g, '').trim();

// Praćenje koje je admin ugasio za ovaj mail.
const isHiddenBlock = (template, block) => block === 'pracenje' && template.showTracking === false;

// Dio bez kojeg mail nema smisla (npr. dugme za potvrdu) vraćamo na kraj ako je obrisan.
function withRequiredBlocks(def, body) {
  const missing = def.required.filter((block) => !isHiddenBlock(def, block) && !body.includes(`{${block}}`));
  return { body: body + missing.map((block) => `<p>{${block}}</p>`).join(''), missing };
}

// Mail klijenti ne poznaju Quill klase: poravnanje ide u inline stil.
function alignedStyles(html) {
  return html.replace(/(<[a-z0-9]+)((?: style="[^"]*")?) class="ql-align-(center|right|justify)"((?: style="[^"]*")?)/g, (m, tag, s1, align, s2) => {
    const style = (/style="([^"]*)"/.exec(s1 || s2) || ['', ''])[1];
    return `${tag} style="${style} text-align:${align};"`;
  });
}

// Slika u centriranom pasusu: display:block se centrira marginom, ne text-alignom.
function alignImages(html) {
  return html.replace(/(<p style="[^"]*text-align:(center|right);"[^>]*>)([\s\S]*?)<\/p>/g, (m, open, align, inner) =>
    `${open}${inner.replace(/margin:12px 0;/g, align === 'center' ? 'margin:12px auto;' : 'margin:12px 0 12px auto;')}</p>`
  );
}

// Jedan prolaz: tekst koji dođe iz podataka (npr. ime "{dugme}") se više ne mijenja.
const fillText = (text, vars) => text.replace(/\{(\w+)\}/g, (match, name) => (vars[name] !== undefined ? String(vars[name]) : match));

// vars: običan tekst (ovdje se escape-uje), blocks: gotov HTML.
function renderBody(template, vars = {}, blocks = {}) {
  const names = template.blocks.join('|');
  let html = template.body;
  if (names) {
    // Blok sam u pasusu zamjenjuje pasus; usred teksta prekida pasus, jer tabela ne smije u <p>.
    html = html
      .replace(/<p[^>]*>([\s\S]*?)<\/p>/g, (p) => {
        const open = /^<p[^>]*>/.exec(p)[0];
        return p.replace(new RegExp(`\\s*(?:<br>)*\\{(${names})\\}(?:<br>)*\\s*`, 'g'), (m, name) => `</p>{${name}}${open}`);
      })
      .replace(/<p[^>]*>(?:\s|&nbsp;|<(?:strong|em|u|s)>|<\/(?:strong|em|u|s)>)*<\/p>/g, '');
  }
  html = alignImages(alignedStyles(styleRichEmailHtml(html)));
  return html.replace(/\{(\w+)\}/g, (match, name) => {
    if (template.blocks.includes(name)) return isHiddenBlock(template, name) ? '' : blocks[name] || '';
    return vars[name] !== undefined ? esc(String(vars[name])) : match;
  });
}

function renderFooter(template = getTemplate('podnozje')) {
  return alignedStyles(
    template.body
      .replace(/<p>/g, '<p style="margin:0;">')
      .replace(/<p class=/g, '<p style="margin:0;" class=')
      .replace(/<a /g, '<a style="color:#9a7048; text-decoration:none;" ')
      .replace(/<strong>/g, '<strong style="color:#1f1f1f;">')
      .replace(/<img /g, '<img style="max-width:100%; height:auto;" ')
  );
}

module.exports = {
  VAR_LABELS,
  BLOCK_LABELS,
  FIELDS,
  getTemplate,
  allTemplates,
  saveTemplate,
  resetTemplate,
  cleanHtml,
  isEmptyHtml,
  withRequiredBlocks,
  fillText,
  renderBody,
  renderFooter
};
