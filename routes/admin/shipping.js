// Admin > Poštarina: jedna cijena za cijelu BiH; 0 = besplatna dostava.
const express = require('express');
const router = express.Router();
const { getShippingPrice, saveShippingPrice, parsePrice, priceText } = require('../../config/pricing');

router.get('/', (req, res) => {
  res.render('admin/shipping', { title: 'Poštarina - Admin', price: getShippingPrice() });
});

router.post('/', (req, res) => {
  const price = parsePrice(req.body.price);
  if (price === null) {
    req.flash('error', 'Poštarina mora biti broj od 0 do 500, sa najviše dvije decimale, npr. 10 ili 12,50.');
    return res.redirect('/admin/postarina');
  }
  saveShippingPrice(price);
  req.flash('success', price ? `Poštarina je sada ${priceText(price)}.` : 'Dostava je sada besplatna.');
  res.redirect('/admin/postarina');
});

module.exports = router;
