// Hero: admin bira tačku slike ili videa koja uvijek ostaje vidljiva i zum,
// uz pregled kako to izgleda na računaru i na mobitelu (isti omjeri i
// zatamnjenje kao na početnoj).
(function () {
  const form = document.querySelector('form[data-hero-focus]');
  if (!form) return;
  const MAX_ZOOM = 3;

  const modal = document.createElement('div');
  modal.className = 'crop-modal';
  modal.hidden = true;
  modal.innerHTML = `
    <div class="crop-box focus-box" role="dialog" aria-modal="true" aria-label="Namjesti hero">
      <h3>Namjesti <span class="focus-kind">sliku</span> <span class="crop-count"></span></h3>
      <p>Klikni ili povuci tačku na ono što mora uvijek ostati vidljivo, npr. kaiš. Ispod vidiš kako izgleda na računaru i na mobitelu.</p>
      <div class="focus-source"><div class="focus-stage"></div><span class="focus-dot"></span></div>
      <label class="crop-zoom">Zum <input type="range" min="1" max="${MAX_ZOOM}" step="0.01" value="1"></label>
      <div class="focus-previews">
        <figure><div class="focus-frame is-desktop"><span class="focus-shade"></span></div><figcaption>Računar</figcaption></figure>
        <figure><div class="focus-frame is-mobile"><span class="focus-shade"></span></div><figcaption>Mobitel</figcaption></figure>
      </div>
      <div class="crop-actions">
        <button type="button" class="btn btn-primary crop-save">Potvrdi</button>
        <button type="button" class="btn btn-outline crop-cancel">Otkaži</button>
        <button type="button" class="btn btn-outline focus-reset">Sredina</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  const stage = modal.querySelector('.focus-stage');
  const source = modal.querySelector('.focus-source');
  const dot = modal.querySelector('.focus-dot');
  const zoom = modal.querySelector('.crop-zoom input');
  const frames = [...modal.querySelectorAll('.focus-frame')];
  let state = null;

  const media = (src, isVideo) => {
    const el = document.createElement(isVideo ? 'video' : 'img');
    if (isVideo) Object.assign(el, { muted: true, loop: true, autoplay: true, playsInline: true });
    el.src = src;
    return el;
  };
  const shade = () => {
    const el = document.createElement('span');
    el.className = 'focus-shade';
    return el;
  };
  function draw() {
    const { x, y, z } = state.focus;
    dot.style.left = `${x}%`;
    dot.style.top = `${y}%`;
    zoom.value = z;
    frames.forEach((frame) => {
      const el = frame.querySelector('img, video');
      el.style.objectPosition = `${x}% ${y}%`;
      el.style.transformOrigin = `${x}% ${y}%`;
      el.style.transform = `scale(${z})`;
    });
  }

  function openFocus(src, isVideo, focus, countText) {
    return new Promise((resolve) => {
      state = { focus: { x: 50, y: 50, z: 1, ...(focus || {}) }, resolve };
      modal.querySelector('.focus-kind').textContent = isVideo ? 'video' : 'sliku';
      modal.querySelector('.crop-count').textContent = countText || '';
      stage.replaceChildren(media(src, isVideo));
      frames.forEach((frame) => frame.replaceChildren(media(src, isVideo), shade()));
      modal.hidden = false;
      document.body.style.overflow = 'hidden';
      draw();
      modal.querySelector('.crop-save').focus();
    });
  }
  function close(result) {
    if (!state) return;
    const { resolve } = state;
    state = null;
    modal.hidden = true;
    document.body.style.overflow = '';
    stage.replaceChildren();
    frames.forEach((frame) => frame.replaceChildren(shade()));
    resolve(result);
  }
  modal.querySelector('.crop-save').addEventListener('click', () => close({ ...state.focus }));
  modal.querySelector('.crop-cancel').addEventListener('click', () => close(null));
  modal.querySelector('.focus-reset').addEventListener('click', () => {
    state.focus = { x: 50, y: 50, z: 1 };
    draw();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close(null);
  });
  zoom.addEventListener('input', () => {
    if (!state) return;
    state.focus.z = Number(zoom.value);
    draw();
  });
  const move = (e) => {
    if (!state || !stage.firstChild) return;
    const box = stage.firstChild.getBoundingClientRect();
    state.focus.x = Math.round(Math.min(100, Math.max(0, ((e.clientX - box.left) / box.width) * 100)) * 10) / 10;
    state.focus.y = Math.round(Math.min(100, Math.max(0, ((e.clientY - box.top) / box.height) * 100)) * 10) / 10;
    draw();
  };
  source.addEventListener('pointerdown', (e) => {
    source.setPointerCapture(e.pointerId);
    move(e);
  });
  source.addEventListener('pointermove', (e) => {
    if (source.hasPointerCapture(e.pointerId)) move(e);
  });

  function hidden(name, value) {
    const field = document.createElement('input');
    field.type = 'hidden';
    field.name = name;
    field.value = value;
    form.appendChild(field);
    return field;
  }
  const showOn = (el, f) => {
    if (!el || !f) return;
    el.style.objectPosition = `${f.x}% ${f.y}%`;
    if (el.tagName === 'VIDEO') Object.assign(el.style, { aspectRatio: '16 / 9', objectFit: 'cover' });
  };

  /* --- Postojece slike i video --- */
  const existing = {};
  const existingField = hidden('focus_existing', '{}');
  form.querySelectorAll('.focus-btn[data-src]').forEach((button) => {
    let focus = button.dataset.focus ? JSON.parse(button.dataset.focus) : null;
    const isVideo = button.dataset.kind === 'video';
    button.addEventListener('click', async () => {
      const result = await openFocus(button.dataset.src, isVideo, focus);
      if (!result) return;
      focus = result;
      if (isVideo) {
        form.querySelector('[name=video_focus]').value = JSON.stringify(result);
      } else {
        existing[button.dataset.src] = result;
        existingField.value = JSON.stringify(existing);
      }
      showOn(button.closest('.image-thumb-item, .focus-video') && button.closest('.image-thumb-item, .focus-video').querySelector('img, video'), result);
    });
  });

  /* --- Nove slike --- */
  const images = form.querySelector('#images');
  const newField = hidden('focus_new', '[]');
  const list = document.createElement('div');
  list.className = 'image-thumb-grid new-image-grid';
  images.closest('.image-upload-dropzone').insertAdjacentElement('afterend', list);
  let items = [];
  const label = images.closest('.image-upload-dropzone').querySelector('.dropzone-label');
  const emptyLabel = label ? label.textContent : '';

  function sync() {
    const transfer = new DataTransfer();
    items.forEach((item) => transfer.items.add(item.file));
    images.files = transfer.files;
    newField.value = JSON.stringify(items.map((item) => item.focus));
    if (label) label.textContent = items.length ? (items.length === 1 ? items[0].file.name : `${items.length} slika izabrano`) : emptyLabel;
  }
  async function focusItem(item, countText) {
    const result = await openFocus(item.url, false, item.focus, countText);
    if (!result) return;
    item.focus = result;
    showOn(item.el.querySelector('img'), result);
    sync();
  }
  images.addEventListener('change', async () => {
    const files = [...images.files].filter((file) => /^image\/(jpeg|png|webp)$/.test(file.type));
    if (files.length < images.files.length) alert('Dozvoljene su samo JPG, PNG i WEBP slike.');
    const added = files.slice(0, 12 - items.length).map((file) => {
      const item = { file, focus: null, url: URL.createObjectURL(file) };
      item.el = document.createElement('div');
      item.el.className = 'image-thumb-item';
      item.el.innerHTML = `
        <div class="image-thumb"><img alt=""><button type="button" class="image-thumb-badge" aria-label="Ukloni sliku">&times;</button></div>
        <button type="button" class="image-crop-btn">Namjesti</button>`;
      item.el.querySelector('img').src = item.url;
      item.el.querySelector('.image-crop-btn').addEventListener('click', () => focusItem(item));
      item.el.querySelector('.image-thumb-badge').addEventListener('click', () => {
        items = items.filter((other) => other !== item);
        item.el.remove();
        sync();
      });
      list.appendChild(item.el);
      items.push(item);
      return item;
    });
    sync();
    for (let i = 0; i < added.length; i++) {
      await focusItem(added[i], added.length > 1 ? `(${i + 1} od ${added.length})` : '');
    }
  });

  /* --- Novi video --- */
  const video = form.querySelector('#video');
  if (video) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'image-crop-btn focus-new-video';
    button.textContent = 'Namjesti novi video';
    button.hidden = true;
    video.insertAdjacentElement('afterend', button);
    let url = null;
    let focus = null;
    const pick = async () => {
      const result = await openFocus(url, true, focus);
      if (!result) return;
      focus = result;
      form.querySelector('[name=video_focus]').value = JSON.stringify(result);
    };
    button.addEventListener('click', pick);
    video.addEventListener('change', () => {
      if (url) URL.revokeObjectURL(url);
      url = video.files[0] ? URL.createObjectURL(video.files[0]) : null;
      focus = null;
      form.querySelector('[name=video_focus]').value = '';
      button.hidden = !url;
      if (url) pick();
    });
  }
})();
