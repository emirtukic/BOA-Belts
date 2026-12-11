const express = require('express');
const router = express.Router();
const mailTemplates = require('../../config/mailTemplates');
const { previewMail, sendTestMail } = require('../../config/mailer');
const { upload, processUploadedImages } = require('../../middleware/upload');
const { cleanText, isValidEmail } = require('../../config/format');

const { getTemplate, VAR_LABELS, BLOCK_LABELS } = mailTemplates;

// Sadrzaj forme preko sacuvanog: koristi se za cuvanje, pregled i probni mail.
function fromBody(template, body) {
  const values = {};
  if (template.subject !== undefined) values.subject = cleanText(body.subject, 150).replace(/\s+/g, ' ');
  if (template.preheader !== undefined) values.preheader = cleanText(body.preheader, 150).replace(/\s+/g, ' ');
  if (template.buttonLabel !== undefined) values.buttonLabel = cleanText(body.buttonLabel, 60) || template.buttonLabel;
  if (template.promoIntro !== undefined) values.promoIntro = cleanText(body.promoIntro, 300);
  if (template.enabled !== undefined) values.enabled = body.enabled === '1';
  if (template.showTracking !== undefined) values.showTracking = body.showTracking === '1';
  const required = mailTemplates.withRequiredBlocks({ ...template, ...values }, mailTemplates.cleanHtml(body.body_html));
  values.body = required.body;
  return { values, missing: required.missing };
}

router.get('/', (req, res) => {
  res.render('admin/mails/list', { title: 'Mailovi - Admin', templates: mailTemplates.allTemplates() });
});

router.post('/slika', upload.array('image', 1), processUploadedImages, (req, res) => {
  if (!req.uploadedImages.length) return res.status(400).json({ error: 'Slika nije primljena.' });
  // Mail klijenti ne mogu ucitati relativnu putanju.
  res.json({ url: `${res.locals.siteUrl}/uploads/${req.uploadedImages[0]}` });
});

router.param('id', (req, res, next, id) => {
  req.template = getTemplate(id);
  if (!req.template) return res.redirect('/admin/mailovi');
  next();
});

router.get('/:id', (req, res) => {
  res.render('admin/mails/form', {
    title: `${req.template.label} - Admin`,
    template: req.template,
    varLabels: VAR_LABELS,
    blockLabels: BLOCK_LABELS,
    testEmail: process.env.CONTACT_TO_EMAIL || ''
  });
});

router.post('/:id', (req, res) => {
  const url = `/admin/mailovi/${req.template.id}`;
  const { values, missing } = fromBody(req.template, req.body);
  if (mailTemplates.isEmptyHtml(values.body)) {
    req.flash('error', 'Tekst maila ne može biti prazan.');
    return res.redirect(url);
  }
  if (values.subject === '') {
    req.flash('error', 'Naslov maila je obavezan.');
    return res.redirect(url);
  }
  mailTemplates.saveTemplate(req.template.id, values);
  const note = missing.length
    ? ` Bez dijela "${missing.map((b) => BLOCK_LABELS[b]).join('", "')}" mail ne može, pa je vraćen na kraj.`
    : '';
  req.flash('success', `Mail je sačuvan.${note}`);
  res.redirect(url);
});

router.post('/:id/pregled', (req, res) => {
  const { values } = fromBody(req.template, req.body);
  res.json(previewMail({ ...req.template, ...values }));
});

router.post('/:id/proba', async (req, res) => {
  const to = cleanText(req.body.to, 200);
  if (!isValidEmail(to)) return res.status(400).json({ error: 'Upiši ispravnu e-mail adresu.' });
  try {
    const { values } = fromBody(req.template, req.body);
    await sendTestMail({ ...req.template, ...values }, to);
    res.json({ ok: true });
  } catch (err) {
    console.error('Greška pri slanju probnog maila:', err.message);
    res.status(500).json({ error: 'Probni mail nije poslan. Pokušaj ponovo.' });
  }
});

router.post('/:id/vrati', (req, res) => {
  mailTemplates.resetTemplate(req.template.id);
  req.flash('success', 'Vraćen je početni tekst maila.');
  res.redirect(`/admin/mailovi/${req.template.id}`);
});

module.exports = router;
