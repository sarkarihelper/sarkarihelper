/* =========================================================
   SarkariHelper — JPG / PNG / WebP to PDF
   Everything runs in the browser: pdf-lib builds the file,
   the images are never sent anywhere.
   ========================================================= */

(function () {
  'use strict';

  /* A4 in PostScript points (1 pt = 1/72 inch). */
  const A4 = { w: 595.28, h: 841.89 };
  const MARGIN_PT = { none: 0, small: 10, normal: 24 };
  const MAX_FILES = 30;
  const MAX_BYTES = 25 * 1024 * 1024;
  const PX_PER_PT = 2;          /* ~144 DPI inside the page — sharp text, small file */
  const MAX_RASTER = 2400;      /* longest side of the JPEG we embed */

  const el = {
    dropzone: document.getElementById('dropzone'),
    fileInput: document.getElementById('fileInput'),
    errorBox: document.getElementById('errorBox'),
    fileList: document.getElementById('fileList'),
    emptyNote: document.getElementById('emptyNote'),
    fileCountLive: document.getElementById('fileCountLive'),
    settingsLive: document.getElementById('settingsLive'),
    pageSizeSelect: document.getElementById('pageSizeSelect'),
    marginSelect: document.getElementById('marginSelect'),
    marginControl: document.getElementById('marginControl'),
    orientLabel: document.getElementById('orientLabel'),
    orientGroup: document.getElementById('orientGroup'),
    qualityInput: document.getElementById('qualityInput'),
    qualityLive: document.getElementById('qualityLive'),
    settingsHint: document.getElementById('settingsHint'),
    convertBtn: document.getElementById('convertBtn'),
    status: document.getElementById('status'),
    statusText: document.getElementById('statusText'),
    results: document.getElementById('results'),
    resultMeta: document.getElementById('resultMeta'),
    downloadBtn: document.getElementById('downloadBtn'),
    resetBtn: document.getElementById('resetBtn')
  };

  const state = {
    items: [],
    pageSize: 'a4',
    orient: 'portrait',
    margin: 'small',
    quality: 78,
    url: null,
    busy: false
  };

  /* ---------------- helpers ---------------- */

  function formatBytes(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function newId() {
    return Math.random().toString(36).slice(2, 10);
  }

  function showError(message) {
    el.errorBox.textContent = message;
    el.errorBox.hidden = false;
  }

  function clearError() {
    el.errorBox.textContent = '';
    el.errorBox.hidden = true;
  }

  function setStatus(message) {
    el.statusText.textContent = message;
    el.status.hidden = false;
  }

  function hideStatus() {
    el.status.hidden = true;
  }

  function loadImage(url) {
    return new Promise(function (resolve, reject) {
      const img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('image')); };
      img.src = url;
    });
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise(function (resolve) {
      canvas.toBlob(function (blob) { resolve(blob); }, type, quality);
    });
  }

  function qualityLabel(value) {
    if (value < 65) return value + '% · Small file';
    if (value < 85) return value + '% · Balanced';
    return value + '% · Sharper';
  }

  /* ---------------- page geometry ---------------- */

  function pageGeo(item) {
    if (state.pageSize === 'fit') {
      const base = A4.w;
      const ratio = item.width / item.height;
      return ratio >= 1
        ? { w: base * ratio, h: base }
        : { w: base, h: base / ratio };
    }
    return state.orient === 'portrait'
      ? { w: A4.w, h: A4.h }
      : { w: A4.h, h: A4.w };
  }

  function drawGeo(item, page) {
    const margin = state.pageSize === 'fit' ? 0 : MARGIN_PT[state.margin];
    const availW = page.w - margin * 2;
    const availH = page.h - margin * 2;
    const scale = Math.min(availW / item.width, availH / item.height);
    const w = item.width * scale;
    const h = item.height * scale;
    return {
      x: margin + (availW - w) / 2,
      y: margin + (availH - h) / 2,
      w: w,
      h: h
    };
  }

  async function rasterize(item, box) {
    let targetW = Math.round(box.w * PX_PER_PT);
    let targetH = Math.round(box.h * PX_PER_PT);

    const longest = Math.max(targetW, targetH);
    if (longest > MAX_RASTER) {
      const k = MAX_RASTER / longest;
      targetW = Math.round(targetW * k);
      targetH = Math.round(targetH * k);
    }

    /* Never upscale beyond the source pixels. */
    const fit = Math.min(1, item.width / targetW, item.height / targetH);
    targetW = Math.max(1, Math.round(targetW * fit));
    targetH = Math.max(1, Math.round(targetH * fit));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);

    const img = await loadImage(item.url);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const blob = await canvasToBlob(canvas, 'image/jpeg', state.quality / 100);
    if (!blob) throw new Error('encode');
    const buffer = await blob.arrayBuffer();
    return new Uint8Array(buffer);
  }

  /* ---------------- file list ---------------- */

  function renderList() {
    el.fileList.textContent = '';
    const total = state.items.length;

    state.items.forEach(function (item, index) {
      const li = document.createElement('li');
      li.className = 'file-item';
      li.dataset.id = item.id;

      const thumb = document.createElement('div');
      thumb.className = 'file-thumb';
      const img = document.createElement('img');
      img.src = item.url;
      img.alt = 'Preview of page ' + (index + 1);
      const num = document.createElement('span');
      num.className = 'file-num';
      num.textContent = String(index + 1);
      thumb.append(img, num);

      const info = document.createElement('div');
      info.className = 'file-info';
      const name = document.createElement('b');
      name.className = 'file-name';
      name.textContent = item.name;
      const meta = document.createElement('span');
      meta.className = 'file-meta';
      meta.textContent = formatBytes(item.size) + ' · ' + item.width + ' × ' + item.height + ' px';
      info.append(name, meta);

      const actions = document.createElement('div');
      actions.className = 'file-actions';

      const up = document.createElement('button');
      up.type = 'button';
      up.className = 'icon-btn';
      up.dataset.act = 'up';
      up.textContent = '↑';
      up.setAttribute('aria-label', 'Move page ' + (index + 1) + ' up');
      up.disabled = index === 0;

      const down = document.createElement('button');
      down.type = 'button';
      down.className = 'icon-btn';
      down.dataset.act = 'down';
      down.textContent = '↓';
      down.setAttribute('aria-label', 'Move page ' + (index + 1) + ' down');
      down.disabled = index === total - 1;

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'icon-btn is-danger';
      remove.dataset.act = 'remove';
      remove.textContent = '✕';
      remove.setAttribute('aria-label', 'Remove ' + item.name);

      actions.append(up, down, remove);
      li.append(thumb, info, actions);
      el.fileList.append(li);
    });

    el.emptyNote.hidden = total > 0;
    el.fileCountLive.textContent = total === 1 ? '1 image' : total + ' images';
    el.convertBtn.disabled = total === 0 || state.busy;
  }

  async function addFiles(fileListObj) {
    const incoming = Array.from(fileListObj || []);
    if (!incoming.length) return;
    clearError();

    const problems = [];

    for (const file of incoming) {
      if (state.items.length >= MAX_FILES) {
        problems.push('A PDF can hold up to ' + MAX_FILES + ' images here.');
        break;
      }
      const isImage = /^image\/(jpeg|png|webp)$/.test(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name);
      if (!isImage) {
        problems.push('“' + file.name + '” is not a JPG, PNG or WebP image.');
        continue;
      }
      if (file.size > MAX_BYTES) {
        problems.push('“' + file.name + '” is larger than 25 MB.');
        continue;
      }
      if (state.items.some(function (item) { return item.name === file.name && item.size === file.size; })) {
        problems.push('“' + file.name + '” is already in the list.');
        continue;
      }

      const url = URL.createObjectURL(file);
      try {
        const img = await loadImage(url);
        state.items.push({
          id: newId(),
          file: file,
          name: file.name,
          size: file.size,
          url: url,
          width: img.naturalWidth,
          height: img.naturalHeight
        });
      } catch (error) {
        URL.revokeObjectURL(url);
        problems.push('“' + file.name + '” could not be read as an image.');
      }
    }

    if (problems.length) showError(problems.slice(0, 2).join(' '));
    clearPdf();
    renderList();
  }

  /* ---------------- settings ---------------- */

  function syncSettings() {
    const fit = state.pageSize === 'fit';
    const marginDisabled = fit;

    el.pageSizeSelect.value = state.pageSize;
    el.marginSelect.value = state.margin;
    el.marginSelect.disabled = marginDisabled;
    el.marginControl.classList.toggle('is-disabled', marginDisabled);

    el.orientGroup.classList.toggle('is-disabled', fit);
    Array.from(el.orientGroup.querySelectorAll('button')).forEach(function (button) {
      button.disabled = fit;
      const on = button.dataset.orient === state.orient;
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    el.orientLabel.style.opacity = fit ? '.5' : '1';

    el.qualityInput.value = state.quality;
    el.qualityLive.textContent = qualityLabel(state.quality);

    el.settingsLive.textContent = fit ? 'Fit to image' : 'A4 · ' + (state.orient === 'portrait' ? 'Portrait' : 'Landscape');
    el.settingsHint.textContent = fit
      ? 'Each page takes the shape of its image, so a marksheet fills the whole page. Margins and orientation do not apply here.'
      : 'A4 pages measure 210 × 297 mm, the size every portal and printer expects. Each image is fitted inside the page without stretching — lower the quality slider if your portal caps the PDF size.';
  }

  /* ---------------- output ---------------- */

  function clearPdf() {
    if (state.url) {
      URL.revokeObjectURL(state.url);
      state.url = null;
    }
    el.results.hidden = true;
    el.resultMeta.textContent = '';
    el.resultMeta.classList.remove('is-warn');
    el.downloadBtn.removeAttribute('href');
  }

  function showPdf(blob, pages) {
    state.url = URL.createObjectURL(blob);
    el.downloadBtn.href = state.url;
    el.downloadBtn.download = 'sarkarihelper-documents-' + pages + 'p.pdf';

    const layout = state.pageSize === 'fit'
      ? 'Fit to image'
      : 'A4 ' + (state.orient === 'portrait' ? 'portrait' : 'landscape');

    let message = pages + (pages === 1 ? ' page' : ' pages') + ' · ' + layout + ' · ' + formatBytes(blob.size);
    const heavy = blob.size > 2 * 1024 * 1024;
    if (heavy) {
      message += ' · Some portals cap PDFs at 2 MB — lower the quality slider and convert again.';
    }
    el.resultMeta.textContent = message;
    el.resultMeta.classList.toggle('is-warn', heavy);
    el.results.hidden = false;
  }

  function setBusy(busy) {
    state.busy = busy;
    el.convertBtn.disabled = busy || state.items.length === 0;
    el.convertBtn.textContent = busy ? 'Converting…' : 'Convert to PDF';
    el.pageSizeSelect.disabled = busy;
    el.qualityInput.disabled = busy;
    el.marginSelect.disabled = busy || state.pageSize === 'fit';
    Array.from(el.orientGroup.querySelectorAll('button')).forEach(function (button) {
      button.disabled = busy || state.pageSize === 'fit';
    });
  }

  /* ---------------- convert ---------------- */

  async function convert() {
    if (state.busy) return;
    clearError();

    if (!state.items.length) {
      showError('Add at least one image first.');
      return;
    }
    if (!window.PDFLib || !window.PDFLib.PDFDocument) {
      showError('The PDF library did not load. Check your internet connection and reload the page.');
      return;
    }

    setBusy(true);
    setStatus('Preparing your images…');

    try {
      const PDFDocument = window.PDFLib.PDFDocument;
      const doc = await PDFDocument.create();
      doc.setTitle('SarkariHelper document');
      doc.setCreator('SarkariHelper — converted in the browser');
      doc.setProducer('pdf-lib');

      for (let index = 0; index < state.items.length; index++) {
        const item = state.items[index];
        setStatus('Adding page ' + (index + 1) + ' of ' + state.items.length + '…');

        const geo = pageGeo(item);
        const box = drawGeo(item, geo);
        const page = doc.addPage([geo.w, geo.h]);

        const jpg = await rasterize(item, box);
        const embedded = await doc.embedJpg(jpg);
        page.drawImage(embedded, {
          x: box.x,
          y: box.y,
          width: box.w,
          height: box.h
        });
      }

      setStatus('Building the PDF file…');
      const bytes = await doc.save();
      const blob = new Blob([bytes], { type: 'application/pdf' });
      showPdf(blob, state.items.length);
    } catch (error) {
      console.error(error);
      showError('The PDF could not be created. Try fewer or smaller images, then convert again.');
    } finally {
      setBusy(false);
      hideStatus();
    }
  }

  /* ---------------- events ---------------- */

  el.fileInput.addEventListener('change', function () {
    addFiles(el.fileInput.files);
    el.fileInput.value = '';
  });

  ['dragenter', 'dragover'].forEach(function (type) {
    el.dropzone.addEventListener(type, function (event) {
      event.preventDefault();
      el.dropzone.classList.add('is-drag');
    });
  });

  ['dragleave', 'dragend', 'drop'].forEach(function (type) {
    el.dropzone.addEventListener(type, function (event) {
      event.preventDefault();
      el.dropzone.classList.remove('is-drag');
    });
  });

  el.dropzone.addEventListener('drop', function (event) {
    if (event.dataTransfer && event.dataTransfer.files) {
      addFiles(event.dataTransfer.files);
    }
  });

  el.fileList.addEventListener('click', function (event) {
    const button = event.target.closest('button[data-act]');
    if (!button) return;

    const row = button.closest('li[data-id]');
    if (!row) return;
    const index = state.items.findIndex(function (item) { return item.id === row.dataset.id; });
    if (index < 0) return;

    const act = button.dataset.act;

    if (act === 'remove') {
      URL.revokeObjectURL(state.items[index].url);
      state.items.splice(index, 1);
    } else if (act === 'up' && index > 0) {
      const previous = state.items[index - 1];
      state.items[index - 1] = state.items[index];
      state.items[index] = previous;
    } else if (act === 'down' && index < state.items.length - 1) {
      const next = state.items[index + 1];
      state.items[index + 1] = state.items[index];
      state.items[index] = next;
    } else {
      return;
    }

    clearPdf();
    renderList();
  });

  el.pageSizeSelect.addEventListener('change', function () {
    state.pageSize = el.pageSizeSelect.value;
    clearPdf();
    syncSettings();
  });

  el.marginSelect.addEventListener('change', function () {
    state.margin = el.marginSelect.value;
    clearPdf();
    syncSettings();
  });

  el.orientGroup.addEventListener('click', function (event) {
    const button = event.target.closest('button[data-orient]');
    if (!button || button.disabled) return;
    state.orient = button.dataset.orient;
    clearPdf();
    syncSettings();
  });

  el.qualityInput.addEventListener('input', function () {
    state.quality = Number(el.qualityInput.value);
    el.qualityLive.textContent = qualityLabel(state.quality);
    clearPdf();
  });

  el.convertBtn.addEventListener('click', convert);

  el.resetBtn.addEventListener('click', function () {
    state.items.forEach(function (item) { URL.revokeObjectURL(item.url); });
    state.items = [];
    clearPdf();
    clearError();
    renderList();
    el.pageSizeSelect.focus();
  });

  /* ---------------- start ---------------- */

  syncSettings();
  renderList();
})();
