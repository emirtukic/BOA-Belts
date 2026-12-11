const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { renderEmailShell, button, itemsTable, orderTotalsTable, promoCodeBox } = require('./emailTemplate');
const { getTemplate, fillText, renderBody, renderFooter } = require('./mailTemplates');
const { DEFAULT_NEW_CUSTOMER_DAYS } = require('./promoRules');
const { trackingInfo } = require('./carriers');
const { getShippingPrice } = require('./pricing');
const { SITE_URL, CONTACT_EMAIL } = require('./site');
const { escapeHtml: esc } = require('./format');
const NewsletterSubscriber = require('../models/NewsletterSubscriber');

// Tekstualna verzija poruke: dio spam filtera bez nje oznacava mail kao sumnjiv.
function htmlToText(html) {
  return html
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, '$2: $1')
    .replace(/<(br|\/p|\/h[1-6]|\/tr|\/li|\/table)[^>]*>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&middot;/g, '·')
    .replace(/&times;/g, 'x')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

function newsletterFooter(email) {
  const url = `${SITE_URL}/newsletter/odjava?email=${encodeURIComponent(email)}&token=${NewsletterSubscriber.unsubscribeToken(email)}`;
  return {
    url,
    headers: { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    footerHtml: `<br><br>Ovaj e-mail ste dobili jer ste prijavljeni na newsletter Boa Belts.<br><a href="${esc(url)}" style="color:#6a6a6a;">Odjavite se sa newslettera</a>`
  };
}

let transporter;
let transporterConfigured = false;

// Transporter se pravi lijeno (tek kad prvi put zatreba) da app ne puca ako
// SMTP podaci jos nisu podeseni u .env - forma tada samo javi gresku umjesto
// da obori server.
function getTransporter() {
  if (transporterConfigured) return transporter;
  transporterConfigured = true;

  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    transporter = null;
    return null;
  }

  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    // Lokalni test sa lažnim SMTP serverom (bez TLS certifikata).
    ...(process.env.SMTP_INSECURE === 'true' && process.env.NODE_ENV !== 'production' ? { ignoreTLS: true } : {}),
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });

  return transporter;
}

function isConfigured() {
  return !!getTransporter();
}

// Samo za lokalno testiranje: MAIL_PREVIEW_DIR upisuje mailove kao HTML fajlove
// umjesto slanja, da se mogu pregledati bez ikakvog slanja stvarnim ljudima.
const PREVIEW_DIR = process.env.NODE_ENV !== 'production' ? process.env.MAIL_PREVIEW_DIR : '';

function writePreview({ to, subject, html }) {
  fs.mkdirSync(PREVIEW_DIR, { recursive: true });
  const name = `${Date.now()}-${String(subject).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60)}.html`;
  const meta = `<!-- Za: ${esc(to)} | Naslov: ${esc(subject)} -->
`;
  fs.writeFileSync(path.join(PREVIEW_DIR, name), meta + html);
}

async function send({ to, subject, bodyHtml, preheader, replyTo, headers, footerHtml, contactHtml = renderFooter() }) {
  const html = renderEmailShell({ preheader, bodyHtml, footerHtml, contactHtml });
  if (PREVIEW_DIR) {
    writePreview({ to, subject, html });
    return;
  }
  const t = getTransporter();
  if (!t) {
    throw new Error('SMTP nije podešen. Dodajte SMTP_HOST, SMTP_USER i SMTP_PASS u .env fajl.');
  }
  await t.sendMail({
    from: `"Boa Belts" <${process.env.SMTP_USER}>`,
    to,
    subject,
    replyTo,
    headers,
    text: htmlToText(bodyHtml),
    html
  });
}

// Sastavlja mail iz teksta koji admin uređuje (Admin > Mailovi).
function compose(template, vars = {}, blocks = {}) {
  return {
    subject: fillText(template.subject, vars).replace(/\s+/g, ' ').trim(),
    preheader: fillText(template.preheader, vars),
    bodyHtml: renderBody(template, vars, blocks)
  };
}

const ownerEmail = () => process.env.CONTACT_TO_EMAIL || CONTACT_EMAIL;
const telHref = (phone) => esc(String(phone || '').replace(/[^\d+]/g, ''));
const detailRow = (label, value) => `<p style="margin:0 0 6px;"><strong>${label}:</strong> ${value || '-'}</p>`;

function inquiryBlock({ name, email, phone, message }) {
  return `
    ${detailRow('Ime', esc(name))}
    ${detailRow('E-mail', `<a href="mailto:${esc(email)}" style="color:#111111;">${esc(email)}</a>`)}
    ${detailRow('Telefon', phone ? `<a href="tel:${telHref(phone)}" style="color:#111111;">${esc(phone)}</a>` : '')}
    <p style="margin:16px 0 6px;"><strong>Poruka:</strong></p>
    <p style="margin:0 0 14px; white-space:pre-wrap; background:#f6f2ed; border-radius:8px; padding:14px 16px;">${esc(message)}</p>`;
}

async function sendContactEmail({ name, email, phone, message }) {
  const mail = compose(getTemplate('upit'), { ime: name }, { upit: inquiryBlock({ name, email, phone, message }) });
  // "Odgovori" u mail klijentu ide direktno kupcu, a ne nama samima.
  await send({ to: ownerEmail(), ...mail, replyTo: email });
}

// Obavijest vlasniku: novi nalog (registrovan / potvrđen / preko Google-a).
const NEW_CUSTOMER_TEMPLATES = { registered: 'novi-kupac', verified: 'kupac-potvrdio', google: 'novi-kupac-google' };

function customerBlock(customer) {
  return `
    ${detailRow('Ime', esc(customer.name))}
    ${detailRow('E-mail', `<a href="mailto:${esc(customer.email)}" style="color:#111111;">${esc(customer.email)}</a>`)}
    ${detailRow('Telefon', customer.phone ? `<a href="tel:${telHref(customer.phone)}" style="color:#111111;">${esc(customer.phone)}</a>` : '')}
    ${detailRow('Grad', esc(customer.city))}
    ${detailRow('Newsletter', customer.newsletter_opt_in || customer.newsletterOptIn ? 'Da' : 'Ne')}`;
}

async function sendNewCustomerNotificationEmail(customer, stage, adminUrl) {
  const template = getTemplate(NEW_CUSTOMER_TEMPLATES[stage] || NEW_CUSTOMER_TEMPLATES.registered);
  const blocks = { podaci_kupca: customerBlock(customer), dugme: adminUrl ? button(esc(template.buttonLabel), esc(adminUrl)) : '' };
  await send({ to: ownerEmail(), replyTo: customer.email, ...compose(template, { ime: customer.name }, blocks) });
}

async function sendVerificationEmail(customer, verifyUrl) {
  const template = getTemplate('potvrda-naloga');
  await send({ to: customer.email, ...compose(template, { ime: customer.name }, { dugme: button(esc(template.buttonLabel), esc(verifyUrl)) }) });
}

// Promo kod u mailu dobrodošlice: iznos, za koga važi i do kad.
function promoBlock(promo, intro) {
  if (!promo) return '';
  const discount = promo.type === 'percent' ? `${promo.value}%` : `${Number(promo.value).toFixed(2)} KM`;
  const notes = ['Kod unesite u polje "Promo kod" pri završetku narudžbe.'];
  if (promo.audience === 'prva_narudzba') notes.push('Važi za prvu narudžbu.');
  if (promo.audience === 'novi_korisnici') {
    notes.push(`Važi za prijavljene korisnike, ${promo.new_customer_days || DEFAULT_NEW_CUSTOMER_DAYS} dana od otvaranja naloga.`);
  }
  if (promo.expires_at) notes.push(`Ističe ${promo.expires_at.slice(0, 10).split('-').reverse().join('.')}.`);
  return `${intro ? `<p style="margin:16px 0 0;">${esc(fillText(intro, { popust: discount }))}</p>` : ''}${promoCodeBox(promo.code)}<p style="margin:0 0 14px; font-size:13px; color:#6a6a6a;">${notes.join(' ')}</p>`;
}

const collectionButton = (template) => button(esc(template.buttonLabel), `${SITE_URL}/kolekcija`);

async function sendWelcomeEmail(customer, promo = null) {
  const template = getTemplate('dobrodoslica');
  const blocks = { dugme: collectionButton(template), promo_kod: promoBlock(promo, template.promoIntro) };
  await send({ to: customer.email, ...compose(template, { ime: customer.name }, blocks) });
}

async function sendPasswordResetEmail(customer, resetUrl) {
  const template = getTemplate('nova-lozinka');
  await send({ to: customer.email, ...compose(template, { ime: customer.name }, { dugme: button(esc(template.buttonLabel), esc(resetUrl)) }) });
}

const orderVars = (order) => ({
  ime: order.customer_name,
  broj: order.id,
  adresa: `${order.address}, ${order.city}`,
  telefon: order.phone,
  ukupan_iznos: `${Number(order.total_km).toFixed(2)} KM`
});

// Okvir sa kurirom, brojem pošiljke i dugmetom za praćenje.
function trackingBlock(order) {
  const info = trackingInfo(order);
  if (!info) return '';
  const howTo = info.url && !info.isDirect ? `<p style="margin:8px 0 0; font-size:13px; color:#6a6a6a;">Na stranici kurira upišite broj pošiljke u polje za praćenje.</p>` : '';
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px; background:#f6f2ed; border-radius:12px;"><tr><td style="padding:16px 20px;">
      <p style="margin:0 0 4px; font-size:13px; color:#6a6a6a; text-transform:uppercase; letter-spacing:0.04em;">Praćenje pošiljke</p>
      ${info.carrier ? `<p style="margin:0 0 4px;">Kurir: <strong>${esc(info.carrier)}</strong></p>` : ''}
      <p style="margin:0;">Broj pošiljke: <strong style="font-size:16px; letter-spacing:0.03em;">${esc(info.number)}</strong></p>
      ${info.url ? button('Pratite pošiljku', esc(info.url)) : ''}
      ${howTo}
    </td></tr></table>`;
}

const orderBlocks = (order) => ({
  stavke: itemsTable(order.items),
  iznosi: orderTotalsTable(order),
  pracenje: trackingBlock(order),
  podaci_kupca: `
    ${detailRow('Kupac', esc(order.customer_name))}
    ${detailRow('E-mail', order.email ? `<a href="mailto:${esc(order.email)}" style="color:#111111;">${esc(order.email)}</a>` : '')}
    ${detailRow('Telefon', `<a href="tel:${telHref(order.phone)}" style="color:#111111;">${esc(order.phone)}</a>`)}
    ${detailRow('Adresa', `${esc(order.address)}, ${esc(order.city)}`)}
    ${order.notes ? detailRow('Napomena', esc(order.notes)) : ''}`
});

async function sendOrderMail(templateId, order) {
  if (!order.customer_email) return;
  await send({ to: order.customer_email, ...compose(getTemplate(templateId), orderVars(order), orderBlocks(order)) });
}

const sendOrderConfirmationEmail = (order) => sendOrderMail('narudzba', order);

async function sendOrderNotificationEmail(order) {
  const template = getTemplate('nova-narudzba');
  const blocks = { ...orderBlocks(order), dugme: button(esc(template.buttonLabel), esc(order.adminUrl || `${SITE_URL}/admin/narudzbe`)) };
  await send({ to: ownerEmail(), replyTo: order.email || undefined, ...compose(template, orderVars(order), blocks) });
}

const sendOrderShippedEmail = (order) => sendOrderMail('poslano', order);

// Vraća true ako je mail poslan; admin ga može ugasiti u Admin > Mailovi.
async function sendTrackingUpdateEmail(order) {
  if (!order.tracking_number || !getTemplate('pracenje').enabled) return false;
  await sendOrderMail('pracenje', order);
  return true;
}

const sendOrderCancelledEmail = (order) => sendOrderMail('otkazano', order);

// promo: aktivan promo kod (objekat) ili null.
async function sendNewsletterWelcomeEmail(email, promo) {
  const { headers, footerHtml } = newsletterFooter(email);
  const template = getTemplate('newsletter');
  const blocks = { dugme: collectionButton(template), promo_kod: promoBlock(promo, template.promoIntro) };
  await send({ to: email, ...compose(template, {}, blocks), headers, footerHtml });
}

async function sendNewsletterCampaignEmail(to, subject, bodyHtml) {
  const { headers, footerHtml } = newsletterFooter(to);
  await send({ to, subject, bodyHtml, preheader: subject, headers, footerHtml });
}

// Izmišljeni podaci za pregled i probni mail u adminu.
function sampleMail(template) {
  if (template.footer) return { subject: 'Podnožje mailova', preheader: '', bodyHtml: '<p style="margin:0;">Ovdje je tekst maila.</p>' };
  const order = {
    id: 123,
    customer_name: 'Amina Primjer',
    email: 'kupac@primjer.ba',
    phone: '061 000 000',
    address: 'Primjer ulica 1',
    city: 'Travnik',
    notes: '',
    shipping_km: getShippingPrice(),
    discount_km: 0,
    tracking_carrier: 'bh-posta',
    tracking_number: 'RB123456789BA',
    items: [{ name: 'Kožni kaiš (primjer)', size: '85', color: null, detailColor: 'Zlatna', qty: 1, priceKm: 90 }]
  };
  order.total_km = 90 + order.shipping_km;
  const customer = { name: order.customer_name, email: order.email, phone: order.phone, city: order.city, newsletter_opt_in: 1 };
  return compose(template, orderVars(order), {
    ...orderBlocks(order),
    podaci_kupca: ['novi-kupac', 'kupac-potvrdio', 'novi-kupac-google'].includes(template.id) ? customerBlock(customer) : orderBlocks(order).podaci_kupca,
    dugme: button(esc(template.buttonLabel || ''), SITE_URL || '#'),
    promo_kod: promoBlock({ code: 'PRIMJER10', type: 'percent', value: 10 }, template.promoIntro),
    upit: inquiryBlock({ name: order.customer_name, email: order.email, phone: order.phone, message: 'Zdravo, zanima me da li imate kaiš u smeđoj boji.' })
  });
}

function previewMail(template) {
  const mail = sampleMail(template);
  const contactHtml = renderFooter(template.footer ? template : undefined);
  return { subject: template.footer ? '' : mail.subject, html: renderEmailShell({ ...mail, contactHtml }) };
}

async function sendTestMail(template, to) {
  const mail = sampleMail(template);
  await send({ to, ...mail, subject: `[Proba] ${mail.subject}`, contactHtml: renderFooter(template.footer ? template : undefined) });
}

module.exports = {
  previewMail,
  sendTestMail,
  isConfigured,
  sendContactEmail,
  sendVerificationEmail,
  sendNewCustomerNotificationEmail,
  sendWelcomeEmail,
  sendPasswordResetEmail,
  sendOrderConfirmationEmail,
  sendOrderNotificationEmail,
  sendOrderShippedEmail,
  sendTrackingUpdateEmail,
  sendOrderCancelledEmail,
  sendNewsletterWelcomeEmail,
  sendNewsletterCampaignEmail
};
