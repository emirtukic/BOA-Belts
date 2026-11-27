// Namještanje slika proizvoda: admin povlači i zumira sliku u okviru 4:5 (kao
// kartica u kolekciji), a server je izreže pri čuvanju. Isprekidani kvadrat
// pokazuje dio koji se vidi kao velika slika na stranici proizvoda (1:1).
// Ovdje se šalju samo koordinate dijela (0-1).
(function () {
  const input = document.querySelector('#images[data-crop]');
  if (!input) return;
  const form = input.form;
  const RATIO = 4 / 5;
  const MAX_ZOOM = 5;

  /* --- Prozor --- */
  const modal = document.createElement('div');
  modal.className = 'crop-modal';
  modal.hidden = true;
  modal.innerHTML = `
    <div class="crop-box" role="dialog" aria-modal="true" aria-label="Namjesti sliku">
      <h3>Namjesti sliku <span class="crop-count"></span></h3>
      <p>Povuci sliku i zumiraj. Okvir je slika na kartici u kolekciji, a isprekidani kvadrat je velika slika na stranici proizvoda.</p>
      <div class="crop-frame"><img alt="" draggable="false"><span class="crop-square" aria-hidden="true"></span></div>
      <label class="crop-zoom">Zum <input type="range" min="1" max="${MAX_ZOOM}" step="0.01" value="1"></label>
      <div class="crop-actions">
        <button type="button" class="btn btn-primary crop-save">Potvrdi</button>
        <button type="button" class="btn btn-outline crop-cancel">Otkaži</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  const frame = modal.querySelector('.crop-frame');
  const img = frame.querySelector('img');
  const zoomInput = modal.querySelector('input');
  let state = null;

  function clamp() {
    const s = state;
    s.x = Math.min(0, Math.max(s.fw - s.iw * s.scale, s.x));
    s.y = Math.min(0, Math.max(s.fh - s.ih * s.scale, s.y));
  }
  function draw() {
    clamp();
    img.style.width = `${state.iw * state.scale}px`;
    img.style.height = `${state.ih * state.scale}px`;
    img.style.transform = `translate(${state.x}px, ${state.y}px)`;
    zoomInput.value = state.scale / state.base;
  }
  function zoomTo(zoom, cx, cy) {
    const s = state;
    const next = s.base * Math.min(MAX_ZOOM, Math.max(1, zoom));
    s.x = cx - ((cx - s.x) * next) / s.scale;
    s.y = cy - ((cy - s.y) * next) / s.scale;
    s.scale = next;
    draw();
  }

  // Vraca dio slike koji je izabran, ili null kad admin odustane.
  function openCrop(src, rect, countText) {
    return new Promise((resolve) => {
      img.onload = () => {
        modal.hidden = false;
        document.body.style.overflow = 'hidden';
        const fw = frame.clientWidth;
        const fh = frame.clientHeight;
        const iw = img.naturalWidth;
        const ih = img.naturalHeight;
        const base = Math.max(fw / iw, fh / ih);
        const scale = rect ? Math.max(base, fw / (rect.w * iw)) : base;
        state = { fw, fh, iw, ih, base, scale, resolve };
        state.x = rect ? -rect.x * iw * scale : (fw - iw * scale) / 2;
        state.y = rect ? -rect.y * ih * scale : (fh - ih * scale) / 2;
        modal.querySelector('.crop-count').textContent = countText || '';
        draw();
        modal.querySelector('.crop-save').focus();
      };
      img.onerror = () => {
        alert('Slika se ne može otvoriti.');
        resolve(null);
      };
      img.style.width = '';
      img.style.height = '';
      img.src = src;
    });
  }
  function close(result) {
    if (!state) return;
    const { resolve } = state;
    state = null;
    modal.hidden = true;
    document.body.style.overflow = '';
    resolve(result);
  }
  modal.querySelector('.crop-save').addEventListener('click', () => {
    const s = state;
    const w = s.iw * s.scale;
    const h = s.ih * s.scale;
    close({ x: -s.x / w, y: -s.y / h, w: s.fw / w, h: s.fh / h });
  });
  modal.querySelector('.crop-cancel').addEventListener('click', () => close(null));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close(null);
  });
  zoomInput.addEventListener('input', () => zoomTo(Number(zoomInput.value), state.fw / 2, state.fh / 2));
  frame.addEventListener('wheel', (e) => {
    e.preventDefault();
    const box = frame.getBoundingClientRect();
    zoomTo((state.scale / state.base) * (e.deltaY < 0 ? 1.08 : 1 / 1.08), e.clientX - box.left, e.clientY - box.top);
  }, { passive: false });

  // Jedan prst ili mis pomjera, dva prsta zumiraju.
  const pointers = new Map();
  const distance = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  frame.addEventListener('pointerdown', (e) => {
    frame.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  frame.addEventListener('pointermove', (e) => {
    const last = pointers.get(e.pointerId);
    if (!last || !state) return;
    const before = pointers.size === 2 ? distance() : 0;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      state.x += e.clientX - last.x;
      state.y += e.clientY - last.y;
      draw();
    } else if (pointers.size === 2 && before) {
      const box = frame.getBoundingClientRect();
      const [a, b] = [...pointers.values()];
      zoomTo((state.scale / state.base) * (distance() / before), (a.x + b.x) / 2 - box.left, (a.y + b.y) / 2 - box.top);
    }
  });
  ['pointerup', 'pointercancel'].forEach((name) => frame.addEventListener(name, (e) => pointers.delete(e.pointerId)));

  function showPreview(thumb, source, rect) {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 240;
      canvas.height = 240 / RATIO;
      const { naturalWidth: iw, naturalHeight: ih } = image;
      canvas.getContext('2d').drawImage(image, rect.x * iw, rect.y * ih, rect.w * iw, rect.h * ih, 0, 0, canvas.width, canvas.height);
      thumb.src = canvas.toDataURL('image/jpeg', 0.85);
    };
    image.src = source;
  }
  function hidden(name) {
    const field = document.createElement('input');
    field.type = 'hidden';
    field.name = name;
    form.appendChild(field);
    return field;
  }

  /* --- Postojece slike --- */
  const recrops = {};
  const recropsField = hidden('recrops');
  form.querySelectorAll('.image-crop-btn').forEach((button) => {
    let rect = button.dataset.rect ? JSON.parse(button.dataset.rect) : null;
    button.addEventListener('click', async () => {
      const result = await openCrop(button.dataset.original, rect);
      if (!result) return;
      rect = result;
      recrops[button.dataset.image] = result;
      recropsField.value = JSON.stringify(recrops);
      showPreview(button.closest('.image-thumb-item').querySelector('.image-thumb img'), button.dataset.original, result);
    });
  });

  /* --- Nove slike --- */
  const cropsField = hidden('newCrops');
  const list = document.createElement('div');
  list.className = 'image-thumb-grid new-image-grid';
  input.closest('.image-upload-dropzone').insertAdjacentElement('afterend', list);
  let items = [];

  // Redoslijed fajlova i rezova mora biti isti kad stignu na server.
  function sync() {
    const transfer = new DataTransfer();
    items.forEach((item) => transfer.items.add(item.file));
    input.files = transfer.files;
    cropsField.value = JSON.stringify(items.map((item) => item.rect));
    const label = input.closest('.image-upload-dropzone').querySelector('.dropzone-label');
    if (label && items.length) label.textContent = items.length === 1 ? items[0].file.name : `${items.length} slika izabrano`;
    else if (label) label.textContent = label.dataset.empty;
  }
  async function cropItem(item, countText) {
    const result = await openCrop(item.url, item.rect, countText);
    if (!result) return;
    item.rect = result;
    showPreview(item.el.querySelector('img'), item.url, result);
    sync();
  }
  function addItem(file) {
    const item = { file, rect: null, url: URL.createObjectURL(file) };
    item.el = document.createElement('div');
    item.el.className = 'image-thumb-item';
    item.el.innerHTML = `
      <div class="image-thumb"><img alt=""><button type="button" class="image-thumb-badge" aria-label="Ukloni sliku">&times;</button></div>
      <button type="button" class="image-crop-btn">Namjesti</button>`;
    item.el.querySelector('img').src = item.url;
    item.el.querySelector('.image-crop-btn').addEventListener('click', () => cropItem(item));
    item.el.querySelector('.image-thumb-badge').addEventListener('click', () => {
      items = items.filter((other) => other !== item);
      item.el.remove();
      sync();
    });
    list.appendChild(item.el);
    items.push(item);
    return item;
  }
  const label = input.closest('.image-upload-dropzone').querySelector('.dropzone-label');
  if (label) label.dataset.empty = label.textContent;
  input.addEventListener('change', async () => {
    const all = [...input.files].filter((file) => /^image\/(jpeg|png|webp)$/.test(file.type));
    if (all.length < input.files.length) alert('Dozvoljene su samo JPG, PNG i WEBP slike.');
    const room = 8 - items.length;
    if (all.length > room) alert('Odjednom se može dodati najviše 8 slika.');
    const added = all.slice(0, room).map(addItem);
    sync();
    for (let i = 0; i < added.length; i++) {
      await cropItem(added[i], added.length > 1 ? `(${i + 1} od ${added.length})` : '');
    }
  });
})();
