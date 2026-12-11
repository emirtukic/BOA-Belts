// Test za Admin > Mailovi, namještanje slika proizvoda, Admin > Poštarina i
// namještanje hero slika/videa. Pokreće svoj server sa privremenom bazom i
// lažnim SMTP serverom (mailovi nikad ne izlaze sa računara).
// Upotreba: node tools/admin-features-test.js <privremeni-folder> <folder-za-snimke>
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const sharp = require('sharp');
const puppeteer = require('puppeteer-core');

const TMP = path.resolve(process.argv[2] || 'tmp-admin-test');
const OUT = path.resolve(process.argv[3] || path.join(TMP, 'snimke'));
const PORT = 3122;
const BASE = `http://localhost:${PORT}`;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
fs.mkdirSync(OUT, { recursive: true });

let fails = 0;
let passes = 0;
function check(name, ok, detail = '') {
  if (ok) passes++;
  else fails++;
  console.log(`${ok ? 'OK    ' : 'GRESKA'} ${name}${!ok && detail ? ` - ${String(detail).slice(0, 300)}` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* --- Lažni SMTP server: prima mailove u memoriju --- */
const received = [];
function decodeMail(raw) {
  const [head, ...rest] = raw.split(/\r?\n\r?\n/);
  const subjectLine = (/^Subject: (.*(?:\r?\n[ \t].*)*)/im.exec(head) || ['', ''])[1].replace(/\r?\n[ \t]/g, ' ');
  const subject = subjectLine.replace(/=\?utf-8\?([bq])\?([^?]*)\?=/gi, (m, enc, text) =>
    enc.toLowerCase() === 'b' ? Buffer.from(text, 'base64').toString('utf8') : Buffer.from(text.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (x, h) => String.fromCharCode(parseInt(h, 16))), 'binary').toString('utf8')
  ).replace(/\s+/g, ' ');
  let body = rest.join('\n\n');
  // Quoted-printable dijelovi (nodemailer) u čitljiv tekst.
  body = body.replace(/=\r?\n/g, '');
  body = Buffer.from(body.replace(/=([0-9A-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))), 'binary').toString('utf8');
  return { subject, body, raw };
}
const smtp = net.createServer((socket) => {
  let data = false;
  let buffer = '';
  let mail = { to: [] };
  socket.write('220 lazni-smtp\r\n');
  socket.on('data', (chunk) => {
    buffer += chunk.toString('binary');
    let idx;
    while (true) {
      if (data) {
        idx = buffer.indexOf('\r\n.\r\n');
        if (idx === -1) return;
        const raw = Buffer.from(buffer.slice(0, idx), 'binary').toString('utf8');
        buffer = buffer.slice(idx + 5);
        data = false;
        received.push({ ...mail, ...decodeMail(raw) });
        mail = { to: [] };
        socket.write('250 OK\r\n');
        continue;
      }
      idx = buffer.indexOf('\r\n');
      if (idx === -1) return;
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === 'EHLO' || cmd === 'HELO') socket.write('250-lazni-smtp\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n');
      else if (cmd === 'AUTH') socket.write('235 OK\r\n');
      else if (cmd === 'MAIL') socket.write('250 OK\r\n');
      else if (cmd === 'RCPT') {
        mail.to.push((/<([^>]+)>/.exec(line) || [])[1]);
        socket.write('250 OK\r\n');
      } else if (cmd === 'DATA') {
        data = true;
        socket.write('354 Pocni\r\n');
      } else if (cmd === 'QUIT') {
        socket.write('221 Bye\r\n');
        socket.end();
      } else socket.write('250 OK\r\n');
    }
  });
});

async function waitForMail(match, ms = 8000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const found = received.find(match);
    if (found) return found;
    await sleep(150);
  }
  return null;
}

/* --- Server sa privremenom bazom (nikad pravi .env ni prava baza) --- */
function startServer(smtpPort) {
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    DATA_DIR: path.join(TMP, 'data'),
    PORT: String(PORT),
    APP_URL: BASE,
    SESSION_SECRET: 'lokalni-test',
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'test-admin-123',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(smtpPort),
    SMTP_USER: 'test@lazni.smtp',
    SMTP_PASS: 'lazna-lozinka',
    SMTP_INSECURE: 'true',
    CONTACT_TO_EMAIL: 'vlasnik@lazni.smtp',
    GOOGLE_CLIENT_ID: '',
    GOOGLE_CLIENT_SECRET: '',
    MAIL_PREVIEW_DIR: ''
  };
  const child = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = fs.createWriteStream(path.join(TMP, 'server.log'));
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  return child;
}

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${BASE}/healthz`);
      if (res.ok) return true;
    } catch (e) {
      /* jos se pali */
    }
    await sleep(500);
  }
  return false;
}

const go = (page, url) => page.goto(BASE + url, { waitUntil: 'networkidle2' });
const jsClick = (page, selector) => page.$eval(selector, (el) => el.click());
async function submitAndWait(page, selector) {
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), jsClick(page, selector)]);
}
async function setValue(page, selector, value) {
  await page.$eval(selector, (el, v) => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}
const bodyText = (page) => page.$eval('body', (el) => el.innerText);

async function login(page) {
  await go(page, '/admin/prijava');
  if (!(await page.$('#username'))) return; // već prijavljen (isti preglednik)
  await page.type('#username', 'admin');
  await page.type('#password', 'test-admin-123');
  await submitAndWait(page, 'button[type=submit]');
}

async function previewHtml(page) {
  await page.waitForFunction(() => (document.getElementById('previewFrame').srcdoc || '').length > 200, { timeout: 10000 });
  await sleep(700);
  return page.$eval('#previewFrame', (f) => f.srcdoc);
}

/* ============ 1) MAILOVI ============ */
async function mailsTest(browser) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  page.on('dialog', (d) => d.accept());
  await login(page);

  await go(page, '/admin/mailovi');
  const ids = await page.$$eval('table a[href^="/admin/mailovi/"] strong', (els) => els.map((e) => e.closest('a').getAttribute('href').split('/').pop()));
  check('Mailovi: lista ima 14 mailova (+ podnožje)', ids.length === 14, ids.join(','));
  await page.screenshot({ path: path.join(OUT, 'mailovi-lista.png'), fullPage: true });

  for (const id of ids) {
    await go(page, `/admin/mailovi/${id}`);
    const before = await previewHtml(page);
    const leftovers = before.match(/\{[a-z_]+\}/g);
    check(`Mailovi: "${id}" nema ostataka {oznaka} u pregledu`, !leftovers, leftovers && leftovers.join(','));
    await submitAndWait(page, '#mailForm button[type=submit]');
    const after = await previewHtml(page);
    check(`Mailovi: "${id}" isti je nakon čuvanja bez izmjena`, before === after, 'pregled se promijenio');
  }

  // Pregled i snimak urednika.
  await go(page, '/admin/mailovi/narudzba');
  await previewHtml(page);
  await page.screenshot({ path: path.join(OUT, 'mailovi-urednik.png') });

  // Probni mail šalje NESAČUVANE izmjene, sa [Proba] u naslovu.
  await page.click('#mailBody .ql-editor');
  await page.keyboard.down('Control');
  await page.keyboard.press('End');
  await page.keyboard.up('Control');
  await page.keyboard.type(' NESACUVANA-PROBA');
  await setValue(page, '#testTo', 'proba@lazni.smtp');
  await jsClick(page, '#testSend');
  const test = await waitForMail((m) => m.to.includes('proba@lazni.smtp'));
  check('Mailovi: probni mail stiže, sa [Proba] u naslovu', !!test && test.subject.startsWith('[Proba] Potvrda narudžbe #123'), test && test.subject);
  check('Mailovi: probni mail ima nesačuvane izmjene', !!test && test.body.includes('NESACUVANA-PROBA'));
  await page.waitForFunction(() => /poslan/.test(document.getElementById('testMsg').textContent), { timeout: 5000 }).catch(() => {});
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => d.accept());
  await go(page, '/admin/mailovi/narudzba');
  const saved = await previewHtml(page);
  check('Mailovi: probni mail nije sačuvao izmjene', !saved.includes('NESACUVANA-PROBA'));

  // Sanitizacija na serveru.
  const cleaned = await page.evaluate(async () => {
    const body = new URLSearchParams({
      subject: 'Naslov',
      preheader: '',
      buttonLabel: 'Dugme',
      promoIntro: '',
      body_html: '<p onclick="alert(1)" style="color:red" class="ql-align-center">Tekst<script>alert(1)</script><a href="javascript:alert(1)">loš link</a><img src="x" onerror="alert(1)"><img src="https://primjer.ba/slika.png"><iframe src="https://x"></iframe><a href="https://primjer.ba">dobar</a></p><style>p{}</style>'
    });
    const res = await fetch('/admin/mailovi/dobrodoslica/pregled', { method: 'POST', body });
    return (await res.json()).html;
  });
  check(
    'Mailovi: sanitizacija uklanja script, on*, style, javascript: i iframe',
    !/<script|onclick|onerror|javascript:|<iframe|color:red|p\{\}/i.test(cleaned) && cleaned.includes('src="https://primjer.ba/slika.png"') && cleaned.includes('href="https://primjer.ba"'),
    cleaned.slice(cleaned.indexOf('Tekst') - 200, cleaned.indexOf('Tekst') + 400)
  );
  check('Mailovi: Quill poravnanje postaje inline text-align', /text-align:center/.test(cleaned));

  // Obavezan blok: dugme se vraća na kraj ako ga admin obriše.
  await go(page, '/admin/mailovi/potvrda-naloga');
  await page.evaluate(() => {
    const editor = document.querySelector('#mailBody .ql-editor');
    editor.innerHTML = '<p>Samo tekst bez dugmeta.</p>';
  });
  await sleep(300);
  await submitAndWait(page, '#mailForm button[type=submit]');
  const note = await bodyText(page);
  const afterRequired = await previewHtml(page);
  check('Mailovi: obrisano obavezno dugme vraća se na kraj, uz poruku', note.includes('vraćen na kraj') && afterRequired.includes('Potvrdite e-mail'), note.slice(0, 300));

  // Praćenje pošiljke u mailu "poslano" se pali i gasi kvačicom.
  await go(page, '/admin/mailovi/poslano');
  const trackOn = await previewHtml(page);
  await jsClick(page, 'input[name="showTracking"]');
  await sleep(1500);
  const trackLive = await previewHtml(page);
  check('Mailovi: kvačica odmah sklanja praćenje iz pregleda', trackOn.includes('RB123456789BA') && !trackLive.includes('RB123456789BA'));
  await submitAndWait(page, '#mailForm button[type=submit]');
  const trackOff = await previewHtml(page);
  check('Mailovi: praćenje ostaje isključeno nakon čuvanja', !trackOff.includes('RB123456789BA') && !(await page.$eval('input[name="showTracking"]', (i) => i.checked)));
  await page.screenshot({ path: path.join(OUT, 'mail-poslano-bez-pracenja.png'), fullPage: true });
  // I kad je oznaka obrisana iz teksta: isključeno se ne vraća, uključeno se vraća.
  await page.evaluate(() => {
    document.querySelector('#mailBody .ql-editor').innerHTML = '<p>Poslano bez oznake.</p>';
  });
  await sleep(300);
  await submitAndWait(page, '#mailForm button[type=submit]');
  check('Mailovi: isključeno praćenje se ne vraća u tekst', !(await page.$eval('#mailBody .ql-editor', (e) => e.innerText)).includes('{pracenje}'));
  await jsClick(page, 'input[name="showTracking"]');
  await sleep(300);
  await submitAndWait(page, '#mailForm button[type=submit]');
  check('Mailovi: ponovo uključeno praćenje se vraća u mail', (await previewHtml(page)).includes('RB123456789BA'));
  await go(page, '/admin/mailovi/potvrda-naloga');

  // Prazan mail se ne može sačuvati.
  await page.evaluate(() => {
    document.querySelector('#mailBody .ql-editor').innerHTML = '<p><br></p>';
  });
  await sleep(300);
  await jsClick(page, '#mailForm button[type=submit]');
  await sleep(600);
  const stillThere = page.url().endsWith('/admin/mailovi/potvrda-naloga');
  await go(page, '/admin/mailovi/potvrda-naloga');
  const notEmpty = await previewHtml(page);
  check('Mailovi: prazan mail se ne čuva', stillThere && notEmpty.includes('Samo tekst bez dugmeta.'));

  // Vrati početni tekst.
  await submitAndWait(page, 'form[action$="/vrati"] button');
  const reset = await previewHtml(page);
  check('Mailovi: "Vrati početni tekst" vraća original', reset.includes('Hvala što ste se registrovali na Boa Belts'));

  // Izmijenjen mail ide pravim tokom (kontakt forma), a "{upit}" u imenu ostaje tekst.
  await go(page, '/admin/mailovi/upit');
  await page.evaluate(() => {
    const editor = document.querySelector('#mailBody .ql-editor');
    editor.innerHTML = '<h2>Novi upit sa sajta</h2><p>IZMIJENJENI-UPIT za {ime}</p><p>{upit}</p>';
  });
  await sleep(300);
  await submitAndWait(page, '#mailForm button[type=submit]');
  const visitor = await browser.newPage();
  await go(visitor, '/kontakt');
  await visitor.type('input[name="name"]', '{upit} Kupac');
  await visitor.type('input[name="email"]', 'kupac@lazni.smtp');
  await visitor.type('textarea[name="message"]', 'Poruka za test.');
  await submitAndWait(visitor, 'form button[type=submit]');
  const inquiry = await waitForMail((m) => m.to.includes('vlasnik@lazni.smtp') && /Novi upit/.test(m.subject));
  check('Mailovi: izmijenjen tekst stiže u pravom mailu', !!inquiry && inquiry.body.includes('IZMIJENJENI-UPIT'), inquiry && inquiry.subject);
  check(
    'Mailovi: oznaka koju kupac upiše ({upit}) ostaje običan tekst',
    !!inquiry && inquiry.subject.includes('{upit} Kupac') && (inquiry.body.match(/Poruka za test\./g) || []).length === 2,
    inquiry && inquiry.subject
  );
  await visitor.close();

  // Promo kod u mailu dobrodošlice nakon prijave na newsletter.
  await go(page, '/admin/promo-kodovi/novi');
  await page.type('#code', 'DOBRODOSLI15');
  await page.select('#type', 'percent');
  await setValue(page, '#value', '15');
  await jsClick(page, 'input[name="mail_newsletter"]');
  await page.screenshot({ path: path.join(OUT, 'promo-kod-forma.png'), fullPage: true });
  await submitAndWait(page, 'form button[type=submit].btn-primary');
  const sub = await browser.newPage();
  await go(sub, '/');
  await sub.type('#newsletterEmail', 'pretplatnik1@lazni.smtp');
  await jsClick(sub, '#newsletterPrivacy');
  await jsClick(sub, '#newsletterForm button[type=submit]');
  const welcome = await waitForMail((m) => m.to.includes('pretplatnik1@lazni.smtp'));
  check('Promo: mail nakon prijave na newsletter ima kod i iznos 15%', !!welcome && welcome.body.includes('DOBRODOSLI15') && welcome.body.includes('15%'), welcome && welcome.body.slice(0, 200));
  // Ugašen kod: mail ide bez koda.
  const promoId = await page.$eval('a[href$="/izmijeni"]', (a) => a.getAttribute('href'));
  await go(page, promoId);
  await jsClick(page, 'input[name="active"]');
  await submitAndWait(page, 'form button[type=submit].btn-primary');
  await go(sub, '/');
  await sub.type('#newsletterEmail', 'pretplatnik2@lazni.smtp');
  await jsClick(sub, '#newsletterPrivacy');
  await jsClick(sub, '#newsletterForm button[type=submit]');
  const welcome2 = await waitForMail((m) => m.to.includes('pretplatnik2@lazni.smtp'));
  check('Promo: ugašen kod se ne šalje', !!welcome2 && !welcome2.body.includes('DOBRODOSLI15'));
  await sub.close();
  await page.close();
}

/* ============ 2) NAMJEŠTANJE SLIKA PROIZVODA ============ */
async function makeTestImage(file) {
  // Lijeva polovina crvena, desna plava.
  const half = await sharp({ create: { width: 500, height: 1000, channels: 3, background: '#ff0000' } }).png().toBuffer();
  await sharp({ create: { width: 1000, height: 1000, channels: 3, background: '#0000ff' } })
    .composite([{ input: half, left: 0, top: 0 }])
    .jpeg({ quality: 95 })
    .toFile(file);
}

async function centerColor(url) {
  const res = await fetch(BASE + url);
  const buf = Buffer.from(await res.arrayBuffer());
  const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
  const i = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels;
  return { r: data[i], g: data[i + 1], b: data[i + 2], width: info.width, height: info.height };
}

async function dragFrame(page, dx) {
  const box = await (await page.$('.crop-frame')).boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 8 });
  await page.mouse.up();
}

async function cropTest(browser, mobilePage) {
  const img = path.join(TMP, 'pola-crveno-pola-plavo.jpg');
  await makeTestImage(img);
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  page.on('dialog', (d) => d.accept());
  await login(page);

  await go(page, '/admin/proizvodi/novi');
  await page.type('input[name="name"]', 'Test kaiš za rez');
  await setValue(page, 'input[name="price_km"]', '50');
  const category = await page.$eval('select[name="category"] option:not([value=""])', (o) => o.value);
  await page.select('select[name="category"]', category);
  const input = await page.$('#images');
  await input.uploadFile(img);
  await page.waitForSelector('.crop-modal:not([hidden])', { timeout: 5000 });
  await page.screenshot({ path: path.join(OUT, 'slika-namjesti-racunar.png') });
  // Zum do kraja i povuci sliku udesno: u okviru ostaje lijeva (crvena) strana.
  await setValue(page, '.crop-zoom input', '5');
  await dragFrame(page, 600);
  await jsClick(page, '.crop-save');
  await sleep(300);
  check('Rez: nova slika ima sličicu sa "Namjesti" i ×', !!(await page.$('.new-image-grid .image-crop-btn')) && !!(await page.$('.new-image-grid .image-thumb-badge')));
  await submitAndWait(page, 'button.btn-primary[type=submit]');
  await go(page, '/admin/proizvodi');
  const editHref = await page.$$eval('a[href$="/izmijeni"]', (as) => as.map((a) => a.getAttribute('href')).find((h) => /proizvodi\/\d+\/izmijeni/.test(h)));
  // Najnoviji proizvod: tražimo po imenu.
  const productId = await page.evaluate(() => {
    const row = [...document.querySelectorAll('tr')].find((tr) => tr.innerText.includes('Test kaiš za rez'));
    const link = row && row.querySelector('a[href$="/izmijeni"]');
    return link ? link.getAttribute('href').split('/')[3] : null;
  });
  check('Rez: proizvod je sačuvan', !!productId, editHref);
  await go(page, `/admin/proizvodi/${productId}/izmijeni`);
  const first = await page.$eval('.image-crop-btn[data-image]', (b) => ({ image: b.dataset.image, original: b.dataset.original, rect: b.dataset.rect }));
  const red = await centerColor(first.image);
  check('Rez: izrezan je izabrani dio (crven)', red.r > 200 && red.b < 60, JSON.stringify(red));
  check('Rez: izrezana slika je oblika 4:5', Math.abs(red.width / red.height - 0.8) < 0.02, `${red.width}x${red.height}`);
  check('Rez: original je sačuvan', first.original !== first.image && (await fetch(BASE + first.original)).ok && !!first.rect);

  // Ponovo namjesti iz originala: sada desna (plava) strana.
  await jsClick(page, '.image-crop-btn[data-image]');
  await page.waitForSelector('.crop-modal:not([hidden])', { timeout: 5000 });
  const zoomOpen = await page.$eval('.crop-zoom input', (i) => Number(i.value));
  check('Rez: prozor se otvara na zadnjem izboru (zum)', zoomOpen > 4, String(zoomOpen));
  await dragFrame(page, -2000);
  await jsClick(page, '.crop-save');
  await sleep(300);
  await submitAndWait(page, 'button.btn-primary[type=submit]');
  await go(page, `/admin/proizvodi/${productId}/izmijeni`);
  const second = await page.$eval('.image-crop-btn[data-image]', (b) => ({ image: b.dataset.image, original: b.dataset.original }));
  const blue = await centerColor(second.image);
  check('Rez: ponovno namještanje radi iz originala (plavo)', blue.b > 200 && blue.r < 60, JSON.stringify(blue));
  check('Rez: ponovo izrezana slika ima novu putanju, isti original', second.image !== first.image && second.original === first.original);
  check('Rez: proizvod na sajtu koristi novu sliku', (await (await fetch(`${BASE}/kolekcija/test-kais-za-rez`)).text()).includes(second.image.replace(/\.webp$/, '')));

  // Otkaži = slika ostaje cijela.
  await (await page.$('#images')).uploadFile(img);
  await page.waitForSelector('.crop-modal:not([hidden])', { timeout: 5000 });
  await page.keyboard.press('Escape');
  await sleep(200);
  await submitAndWait(page, 'button.btn-primary[type=submit]');
  await go(page, `/admin/proizvodi/${productId}/izmijeni`);
  const images = await page.$$eval('.image-crop-btn[data-image]', (bs) => bs.map((b) => b.dataset.image));
  const whole = await centerColor(images[images.length - 1]);
  check('Rez: Otkaži (Esc) ostavlja cijelu sliku', images.length === 2 && Math.abs(whole.width / whole.height - 1) < 0.02, `${whole.width}x${whole.height}`);

  // Loš JSON i putanja sa "../" ne ruše server i ne režu tuđe fajlove.
  const status = await page.evaluate(async (id, img2) => {
    const form = document.querySelector('form[action*="_method=PUT"]') || document.querySelector('form[enctype]');
    const data = new FormData(form);
    data.set('recrops', JSON.stringify({ '../../server.js': { x: 0, y: 0, w: 0.5, h: 0.5 }, '/images/../../server.js': { x: 0, y: 0, w: 1, h: 1 }, [img2]: 'los' }));
    data.set('newCrops', '{ovo nije json');
    const res = await fetch(form.action, { method: 'POST', body: data });
    return res.status;
  }, productId, images[0]);
  check('Rez: loš JSON i "../" putanje ne ruše server', status === 200 && (await fetch(`${BASE}/healthz`)).ok, String(status));

  // Prozor na mobitelu.
  await mobilePage.bringToFront();
  await login(mobilePage);
  await go(mobilePage, `/admin/proizvodi/${productId}/izmijeni`);
  await jsClick(mobilePage, '.image-crop-btn[data-image]');
  await mobilePage.waitForSelector('.crop-modal:not([hidden])', { timeout: 5000 });
  const fits = await mobilePage.evaluate(() => {
    const box = document.querySelector('.crop-box').getBoundingClientRect();
    return box.width <= window.innerWidth && box.bottom <= window.innerHeight + 1 && box.top >= -1;
  });
  check('Rez: prozor "Namjesti sliku" staje na mobitel', fits);
  await mobilePage.screenshot({ path: path.join(OUT, 'slika-namjesti-mobitel.png') });
  await mobilePage.keyboard.press('Escape');
  await page.close();
}

/* ============ 3) POŠTARINA ============ */
async function placeOrder(page, email) {
  await go(page, '/kolekcija/maya-bag');
  await jsClick(page, 'form[action="/korpa/dodaj"] button[type="submit"]');
  await page.waitForSelector('#cartDrawer.open', { timeout: 5000 }).catch(() => {});
  await go(page, '/narudzba');
  await page.type('#customer_name', 'Kupac Poštarina');
  await page.type('#email', email);
  await page.type('#phone', '060 000 000');
  await page.type('#address', 'Testna 1');
  await page.type('#city', 'Travnik');
  await jsClick(page, '#termsCheckbox');
  await jsClick(page, '#reviewBtn');
  await sleep(300);
}

async function shippingTest(browser) {
  const admin = await browser.newPage();
  await admin.setViewport({ width: 1440, height: 900 });
  await login(admin);
  const buyer = await browser.newPage();

  // Narudžba po staroj poštarini (10 KM).
  await placeOrder(buyer, 'stara@lazni.smtp');
  await submitAndWait(buyer, '#placeOrderBtn');
  const oldOrderId = buyer.url().split('/').pop();
  check('Poštarina: prva narudžba napravljena (10 KM)', /^\d+$/.test(oldOrderId) && (await bodyText(buyer)).includes('10.00 KM'));

  // Neispravan unos se odbija.
  for (const bad of ['abc', '-1', '501', '1.234']) {
    await go(admin, '/admin/postarina');
    await admin.$eval('#price', (el, v) => {
      el.removeAttribute('pattern');
      el.value = v;
    }, bad);
    await submitAndWait(admin, 'form[action="/admin/postarina"] button[type=submit]');
    check(`Poštarina: "${bad}" se odbija`, (await bodyText(admin)).includes('mora biti broj'));
  }
  await go(admin, '/admin/postarina');
  await setValue(admin, '#price', '12,50');
  await admin.screenshot({ path: path.join(OUT, 'postarina-admin.png') });
  await submitAndWait(admin, 'form[action="/admin/postarina"] button[type=submit]');
  check('Poštarina: "12,50" je sačuvano', (await bodyText(admin)).includes('Poštarina je sada 12,50 KM'));

  const pages = {
    '/kolekcija/maya-bag': '12,50 KM',
    '/o-nama': '12,50 KM',
    '/uslovi-koristenja': '12,50 KM'
  };
  for (const [url, text] of Object.entries(pages)) {
    const html = await (await fetch(BASE + url)).text();
    check(`Poštarina: ${url} prikazuje ${text}`, html.includes(text) && !/poštarin[^<]{0,40}10 KM/i.test(html));
  }
  const productHtml = await (await fetch(`${BASE}/kolekcija/maya-bag`)).text();
  check('Poštarina: podaci za Google imaju 12.50', productHtml.includes('"value":"12.50"'));

  // Nova narudžba ide po novoj cijeni; stara ostaje ista.
  await placeOrder(buyer, 'nova@lazni.smtp');
  check('Poštarina: korpa/narudžba prikazuje 12.50 KM', (await bodyText(buyer)).includes('12.50 KM'));
  await submitAndWait(buyer, '#placeOrderBtn');
  const newOrderId = buyer.url().split('/').pop();
  const confirm = await bodyText(buyer);
  check('Poštarina: nova narudžba ima 12.50 KM', confirm.includes('12.50 KM'));
  const orderMail = await waitForMail((m) => m.to.includes('nova@lazni.smtp'));
  check('Poštarina: mail narudžbe ima 12.50 KM', !!orderMail && orderMail.body.includes('12.50 KM'));
  await go(admin, `/admin/narudzbe/${oldOrderId}`);
  check('Poštarina: stara narudžba zadržava 10.00 KM', (await bodyText(admin)).includes('10.00 KM'));
  await go(admin, `/admin/narudzbe/${newOrderId}`);
  check('Poštarina: nova narudžba u adminu 12.50 KM', (await bodyText(admin)).includes('12.50 KM'));

  // Cijena promijenjena dok kupac naručuje: narudžba se ne pravi.
  await placeOrder(buyer, 'kasno@lazni.smtp');
  await go(admin, '/admin/postarina');
  await setValue(admin, '#price', '0');
  await submitAndWait(admin, 'form[action="/admin/postarina"] button[type=submit]');
  await submitAndWait(buyer, '#placeOrderBtn');
  const changed = await bodyText(buyer);
  check('Poštarina: promijenjena cijena traži novu potvrdu', changed.includes('Poštarina je u međuvremenu promijenjena') && !/potvrda/.test(buyer.url()), changed.slice(0, 300));
  check('Poštarina: 0 = "Besplatna" pri narudžbi', changed.includes('Besplatna'));
  const freeProduct = await (await fetch(`${BASE}/kolekcija/maya-bag`)).text();
  const freeTerms = await (await fetch(`${BASE}/uslovi-koristenja`)).text();
  check('Poštarina: 0 = "besplatna dostava" u tekstovima, ne "0 KM"', /dostava je besplatna/i.test(freeProduct) && /Dostava je besplatna/.test(freeTerms) && !/poštarin[^<]{0,40}0 KM/i.test(freeProduct));
  await buyer.screenshot({ path: path.join(OUT, 'postarina-promijenjena.png'), fullPage: true });
  await go(admin, '/admin/postarina');
  await setValue(admin, '#price', '10');
  await submitAndWait(admin, 'form[action="/admin/postarina"] button[type=submit]');
  await admin.close();
  await buyer.close();
}

/* ============ Mail "Broj za praćenje": uključen / isključen ============ */
async function trackingMailTest(browser) {
  const buyer = await browser.newPage();
  await placeOrder(buyer, 'pracenje@lazni.smtp');
  await submitAndWait(buyer, '#placeOrderBtn');
  const id = buyer.url().split('/').pop();
  await buyer.close();
  const admin = await browser.newPage();
  await admin.setViewport({ width: 1440, height: 900 });
  await login(admin);
  const saveOrder = async (number) => {
    await go(admin, `/admin/narudzbe/${id}`);
    await admin.evaluate((value) => {
      const status = document.querySelector('select[name="status"], input[name="status"][value="poslano"]');
      if (status.tagName === 'SELECT') status.value = 'poslano';
      else status.checked = true;
      document.getElementById('tracking_number').value = value;
    }, number);
    await admin.$eval('#tracking_number', (el) => (el.form.id = 'testOrderForm'));
    await submitAndWait(admin, '#testOrderForm button[type=submit]');
  };
  const toggle = async () => {
    await go(admin, '/admin/mailovi/pracenje');
    await jsClick(admin, 'input[name="enabled"]');
    await submitAndWait(admin, '#mailForm button[type=submit]');
  };
  const isFor = (text) => (m) => m.to.includes('pracenje@lazni.smtp') && m.subject.startsWith(text);

  await saveOrder('');
  const shipped = await waitForMail(isFor(`Narudžba #${id} je poslana`));
  check('Praćenje: narudžba bez broja šalje mail bez okvira za praćenje', !!shipped && !/Broj pošiljke:/.test(shipped.body));

  await toggle();
  await go(admin, '/admin/mailovi');
  check('Praćenje: lista mailova pokazuje "Isključen"', (await bodyText(admin)).toLowerCase().includes('isključen'));
  await saveOrder('RB000000001BA');
  const text = await bodyText(admin);
  await sleep(1500);
  check('Praćenje: isključen mail se ne šalje, broj je sačuvan', !received.some(isFor('Praćenje narudžbe')) && !text.includes('poslan e-mail sa brojem') && (await admin.$eval('#tracking_number', (i) => i.value)) === 'RB000000001BA');
  check('Praćenje: narudžba kaže da je mail isključen', text.includes('isključen u Mailovi'));

  await toggle();
  await saveOrder('RB000000002BA');
  const sent = await waitForMail(isFor('Praćenje narudžbe'));
  check('Praćenje: uključen mail se šalje sa brojem', !!sent && sent.body.includes('RB000000002BA'));
  await admin.close();
}

/* ============ 4) HERO TAČKA I ZUM ============ */
async function clickStage(page, fx, fy) {
  const box = await (await page.$('.focus-stage img, .focus-stage video')).boundingBox();
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
}

async function heroTest(browser, mobilePage) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  page.on('dialog', (d) => d.accept());
  await login(page);
  await go(page, '/admin/pocetna');
  const firstImage = await page.$eval('.hero-images .focus-btn', (b) => b.dataset.src);

  // Postojeća slika: tačka 20% / 80% i zum 1.5.
  await jsClick(page, '.hero-images .focus-btn');
  await page.waitForSelector('.crop-modal:not([hidden]) .focus-stage img', { timeout: 5000 });
  await sleep(500);
  await clickStage(page, 0.2, 0.8);
  await setValue(page, '.focus-box .crop-zoom input', '1.5');
  await page.screenshot({ path: path.join(OUT, 'hero-namjesti-racunar.png') });
  await jsClick(page, '.focus-box .crop-save');

  // Nova slika: prozor se sam otvara.
  const heroImg = path.join(TMP, 'hero-test.jpg');
  await sharp({ create: { width: 1920, height: 1080, channels: 3, background: '#335577' } }).jpeg().toFile(heroImg);
  await (await page.$('#images')).uploadFile(heroImg);
  await page.waitForSelector('.crop-modal:not([hidden]) .focus-stage img', { timeout: 5000 });
  await sleep(400);
  await clickStage(page, 0.9, 0.1);
  await jsClick(page, '.focus-box .crop-save');

  // Novi video napravljen u pregledniku (canvas + MediaRecorder).
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(15);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
    const chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    const done = new Promise((r) => (rec.onstop = r));
    rec.start();
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = i % 2 ? '#aa3300' : '#003366';
      ctx.fillRect(0, 0, 320, 180);
      await new Promise((r) => setTimeout(r, 60));
    }
    rec.stop();
    await done;
    const file = new File([new Blob(chunks, { type: 'video/webm' })], 'test.webm', { type: 'video/webm' });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    const input = document.getElementById('video');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForSelector('.crop-modal:not([hidden]) .focus-stage video', { timeout: 5000 });
  await sleep(600);
  await clickStage(page, 0.3, 0.6);
  await setValue(page, '.focus-box .crop-zoom input', '2');
  await jsClick(page, '.focus-box .crop-save');

  // Pregled prije čuvanja prikazuje tačku i zum.
  const [preview] = await Promise.all([
    new Promise((r) => browser.once('targetcreated', async (t) => r(await t.page()))),
    jsClick(page, 'button[formaction="/admin/pocetna/pregled"]')
  ]);
  await preview.waitForSelector('.preview-bar', { timeout: 15000 });
  const previewStyle = await preview.$eval('.home-hero-slide', (el) => el.getAttribute('style'));
  check('Hero: pregled prije čuvanja ima tačku i zum', /object-position:20% 80%/.test(previewStyle) && /--hero-z:1\.5/.test(previewStyle), previewStyle);
  await preview.close();
  await page.bringToFront();

  await submitAndWait(page, 'button.btn-primary[type=submit]');
  const saved = await page.$$eval('.hero-images .focus-btn', (bs) => bs.map((b) => ({ src: b.dataset.src, focus: b.dataset.focus })));
  const first = saved.find((s) => s.src === firstImage);
  const added = saved[saved.length - 1];
  check('Hero: postojeća slika ima tačku 20/80 i zum 1.5', first && JSON.parse(first.focus).x === 20 && JSON.parse(first.focus).y === 80 && JSON.parse(first.focus).z === 1.5, first && first.focus);
  check('Hero: nova slika ima svoju tačku 90/10', added && added.src !== firstImage && /"x":90/.test(added.focus) && /"y":10/.test(added.focus), added && added.focus);
  const videoFocus = await page.$eval('.focus-video .focus-btn', (b) => b.dataset.focus).catch(() => '');
  check('Hero: video ima tačku 30/60 i zum 2', /"x":30/.test(videoFocus) && /"y":60/.test(videoFocus) && /"z":2/.test(videoFocus), videoFocus);

  const home = await (await fetch(`${BASE}/`)).text();
  check('Hero: početna ima object-position i zum za sliku', home.includes('object-position:20% 80%; --hero-z:1.5; transform-origin:20% 80%;'));
  check('Hero: animacija karusela koristi zum (--hero-z)', home.includes('scale(calc(1.1 * var(--hero-z, 1)))'));

  // Čuvanje bez izmjena ne briše tačke.
  await submitAndWait(page, 'button.btn-primary[type=submit]');
  const again = await page.$$eval('.hero-images .focus-btn', (bs) => bs.map((b) => b.dataset.focus));
  const videoAgain = await page.$eval('.focus-video .focus-btn', (b) => b.dataset.focus).catch(() => '');
  check('Hero: čuvanje bez izmjena zadržava tačke', JSON.stringify(again) === JSON.stringify(saved.map((s) => s.focus)) && videoAgain === videoFocus);

  // Video na početnoj dobija svoj stil.
  await jsClick(page, 'input[name="media_type"][value="video"]');
  await submitAndWait(page, 'button.btn-primary[type=submit]');
  const homeVideo = await (await fetch(`${BASE}/`)).text();
  check('Hero: video na početnoj ima tačku i zum', /<video class="home-hero-slide is-static" style="object-position:30% 60%; --hero-z:2;/.test(homeVideo));
  await jsClick(page, 'input[name="media_type"][value="images"]');
  await submitAndWait(page, 'button.btn-primary[type=submit]');

  // Na stranici: zum stvarno vidljiv i nema skakanja na prelazu karusela.
  const site = await browser.newPage();
  await site.setViewport({ width: 1440, height: 900 });
  await go(site, '/');
  const transform = await site.$eval('.home-hero-slide', (el) => getComputedStyle(el).transform);
  check('Hero: zum se primjenjuje na stranici', transform !== 'none', transform);
  await site.screenshot({ path: path.join(OUT, 'hero-pocetna-racunar.png') });
  await site.close();

  // Loš unos ne ruši server.
  const status = await page.evaluate(async () => {
    const form = document.querySelector('form[data-hero-focus]');
    const data = new FormData(form);
    data.set('focus_existing', '{nije json');
    data.set('focus_new', '"tekst"');
    data.set('video_focus', '{"x":"abc","y":500}');
    const res = await fetch(form.action, { method: 'POST', body: data });
    return res.status;
  });
  check('Hero: loš unos ne ruši server', status === 200 && (await fetch(`${BASE}/healthz`)).ok, String(status));

  // Prozor na mobitelu.
  await mobilePage.bringToFront();
  await go(mobilePage, '/admin/pocetna');
  await jsClick(mobilePage, '.hero-images .focus-btn');
  await mobilePage.waitForSelector('.crop-modal:not([hidden]) .focus-stage img', { timeout: 5000 });
  await sleep(500);
  const fits = await mobilePage.evaluate(() => {
    const box = document.querySelector('.focus-box').getBoundingClientRect();
    return box.width <= window.innerWidth + 1;
  });
  check('Hero: prozor "Namjesti" staje u širinu mobitela', fits);
  await mobilePage.screenshot({ path: path.join(OUT, 'hero-namjesti-mobitel.png'), fullPage: false });
  await mobilePage.keyboard.press('Escape');
  await page.close();
}

async function main() {
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  const server = startServer(smtp.address().port);
  try {
    if (!(await waitForServer())) throw new Error('Server se nije pokrenuo (vidi server.log).');
    const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
    const mobile = await browser.newPage();
    await mobile.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const steps = [
      ['mailovi', mailsTest],
      ['slike', (b) => cropTest(b, mobile)],
      ['postarina', shippingTest],
      ['pracenje', trackingMailTest],
      ['hero', (b) => heroTest(b, mobile)]
    ];
    const only = process.env.ONLY;
    for (const [name, step] of steps) {
      if (only && only !== name) continue;
      try {
        await step(browser);
      } catch (err) {
        check(`${name}: test je pao`, false, err.stack);
      }
    }
    await browser.close();
  } finally {
    server.kill();
    smtp.close();
  }
  console.log(`\n${passes}/${passes + fails} provjera prošlo.`);
  if (fails) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
