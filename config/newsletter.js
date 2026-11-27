const NewsletterSubscriber = require('../models/NewsletterSubscriber');
const { sendNewsletterWelcomeEmail } = require('./mailer');
const { newsletterPromo } = require('./newsletterTexts');

// Ista prijava za formu u podnozju i za checkbox pri registraciji: novi
// pretplatnik uvijek dobija dobrodoslicu i promo kod, ako je kod jos aktivan.
function subscribeWithWelcome(email) {
  const { created } = NewsletterSubscriber.subscribe(email);
  if (!created) return { created: false, promoCode: null };

  // Admin pali kod za ovaj mail u Promo kodovi; bez koda ide obična dobrodošlica.
  const promo = newsletterPromo();
  sendNewsletterWelcomeEmail(email, promo).catch((err) =>
    console.error('Greška pri slanju newsletter dobrodošlice:', err.message)
  );
  return { created: true, promoCode: promo ? promo.code : null };
}

module.exports = { subscribeWithWelcome };
