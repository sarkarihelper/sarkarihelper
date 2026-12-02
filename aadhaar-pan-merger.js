/* =========================================================
   SarkariHelper — Aadhaar / PAN front & back merger
   Both photos are drawn onto one canvas, labelled and laid out
   with a thin border. The JPG is encoded from that canvas and
   the PDF is assembled with pdf-lib. Nothing is uploaded.
   ========================================================= */

(function () {
  'use strict';

  const CARD_RATIO = 1.586;              /* 85.6 × 54 mm */
  const MAX_BYTES = 20 * 1024 * 1024;
  const A4_PX = { w: 1240, h: 1754 };    /* A4 at ~150 DPI */
  const A4_PT = { w: 595.28, h: 841.89 };
  const A4_MARGIN = 70;
  const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';

  const DOCS = {
    aadhaar: { label: 'Aadhaar card', slug: 'aadhaar' },
    pan: { label: 'PAN card', slug: 'pan' },
    voter: { label: 'Voter ID', slug: 'voter-id' },
    dl: { label: 'Driving licence', slug: 'driving-licence' }
  };

  const el = {
    frontInput: document.getElementById('frontInput'),
    backInput: document.getElementById('backInput'),
    frontPick: document.getElementById('frontPick'),
    backPick: document.getElementById('backPick'),
    frontImg: document.getElementById('frontImg'),
    backImg: document.getElementById('backImg'),
    frontEmpty: document.getElementById('frontEmpty'),
    backEmpty: document.getElementById('backEmpty'),
    errorBox: document.getElementById('errorBox'),
    docSelect: document.getElementById('docSelect'),
    kbSelect: document.getElementById('kbSelect'),
    layoutGroup: document.getElementById('layoutGroup'),
    canvasGroup: document.getElementById('canvasGroup'),
    labelCheck: document.getElementById('labelCheck'),
    settingsLive: document.getElementById('settingsLive'),
    preview: document.getElementById('preview'),
    previewMeta: document.getElementById('previewMeta'),
    jpgBtn: document.getElementById('jpgBtn'),
    pdfBtn: document.getElementById('pdfBtn'),
    status: document.getElementById('status'),
    statusText: document.getElementById('statusText'),
    resultMeta: document.getElementById('resultMeta')
  };

  const state = {
    front: null,
    back: null,
    doc: 'aadhaar',
    layout: 'vertical',
    canvas: 'card',
    labels: true,
    maxKb: '200',
    content: null,
    output: null,
    busy: false
  };

  /* ---------------- helpers ---------------- */

  function formatBytes(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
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

  function canvasToBlob(canvas, quality) {
    return new Promise(function (resolve) {
      canvas.toBlob(function (blob) { resolve(blob); }, 'image/jpeg', quality);
    });
  }

  function downscale(canvas, factor) {
    const copy = document.createElement('canvas');
    copy.width = Math.max(1, Math.round(canvas.width * factor));
    copy.height = Math.max(1, Math.round(canvas.height * factor));
    const ctx = copy.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, copy.width, copy.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, copy.width, copy.height);
    return copy;
  }

  function ready() {
    return !!(state.front && state.back);
  }

  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  /* ---------------- drawing ---------------- */

  function drawSlot(ctx, image, x, y, w, h, label) {
    const fontSize = Math.round(w * 0.026);

    if (state.labels) {
      ctx.fillStyle = '#5b6779';
      ctx.font = '700 ' + fontSize + 'px ' + FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(label, x + w / 2, y - Math.round(fontSize * 0.7));
    }

    if (!image) {
      ctx.save();
      ctx.strokeStyle = '#c7d9f7';
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 10]);
      ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
      ctx.restore();

      ctx.fillStyle = '#8b96a8';
      ctx.font = '600 ' + Math.round(fontSize * 1.05) + 'px ' + FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Add ' + label.toLowerCase() + ' image', x + w / 2, y + h / 2);
      return;
    }

    /* Contain fit: the whole card stays visible, nothing is cropped. */
    const scale = Math.min(w / image.naturalWidth, h / image.naturalHeight);
    const dw = image.naturalWidth * scale;
    const dh = image.naturalHeight * scale;
    const dx = x + (w - dw) / 2;
    const dy = y + (h - dh) / 2;

    ctx.drawImage(image, dx, dy, dw, dh);

    ctx.strokeStyle = '#d5dde9';
    ctx.lineWidth = Math.max(2, Math.round(w * 0.0022));
    ctx.strokeRect(dx, dy, dw, dh);
  }

  function buildContent() {
    const labelSize = Math.round((state.layout === 'vertical' ? 1040 : 720) * 0.03);
    const labelSpace = state.labels ? Math.round(labelSize * 2) : 0;
    const gap = 34;
    const pad = 42;
    const cardW = state.layout === 'vertical' ? 1040 : 720;
    const cardH = Math.round(cardW / CARD_RATIO);

    let width, height;
    if (state.layout === 'vertical') {
      width = cardW + pad * 2;
      height = pad * 2 + cardH * 2 + labelSpace * 2 + gap;
    } else {
      width = cardW * 2 + gap + pad * 2;
      height = pad * 2 + cardH + labelSpace;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    if (state.layout === 'vertical') {
      const firstY = pad + labelSpace;
      drawSlot(ctx, state.front && state.front.img, pad, firstY, cardW, cardH, 'Front side');
      drawSlot(ctx, state.back && state.back.img, pad, firstY + cardH + gap + labelSpace, cardW, cardH, 'Back side');
    } else {
      const y = pad + labelSpace;
      drawSlot(ctx, state.front && state.front.img, pad, y, cardW, cardH, 'Front side');
      drawSlot(ctx, state.back && state.back.img, pad + cardW + gap, y, cardW, cardH, 'Back side');
    }

    return canvas;
  }

  function placeOnA4(content) {
    const canvas = document.createElement('canvas');
    canvas.width = A4_PX.w;
    canvas.height = A4_PX.h;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const availW = canvas.width - A4_MARGIN * 2;
    const availH = canvas.height - A4_MARGIN * 2;
    const scale = Math.min(availW / content.width, availH / content.height);
    const w = content.width * scale;
    const h = content.height * scale;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(content, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);

    return canvas;
  }

  function render() {
    const content = buildContent();
    const output = state.canvas === 'a4' ? placeOnA4(content) : content;

    state.content = content;
    state.output = output;

    el.preview.width = output.width;
    el.preview.height = output.height;
    const ctx = el.preview.getContext('2d');
    ctx.clearRect(0, 0, output.width, output.height);
    ctx.drawImage(output, 0, 0);

    const layoutLabel = state.layout === 'vertical' ? 'Top & bottom' : 'Side by side';
    el.previewMeta.textContent = ready()
      ? (state.canvas === 'a4' ? 'A4 page · ' : layoutLabel + ' · ') + output.width + ' × ' + output.height + ' px'
      : 'Waiting for images';

    el.settingsLive.textContent = DOCS[state.doc].label + ' · ' + layoutLabel;
    el.jpgBtn.disabled = !ready() || state.busy;
    el.pdfBtn.disabled = !ready() || state.busy;
  }

  /* ---------------- images ---------------- */

  async function handleImage(file, side) {
    if (!file) return;
    clearError();

    const isImage = /^image\/(jpeg|png|webp)$/.test(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name);
    if (!isImage) {
      showError('“' + file.name + '” is not a JPG, PNG or WebP image.');
      return;
    }
    if (file.size > MAX_BYTES) {
      showError('“' + file.name + '” is larger than 20 MB. Use a smaller photo of the card.');
      return;
    }

    const url = URL.createObjectURL(file);

    try {
      const img = await loadImage(url);

      if (state[side]) URL.revokeObjectURL(state[side].url);
      state[side] = { img: img, url: url, name: file.name };

      const image = side === 'front' ? el.frontImg : el.backImg;
      const empty = side === 'front' ? el.frontEmpty : el.backEmpty;
      const pick = side === 'front' ? el.frontPick : el.backPick;

      image.src = url;
      image.alt = (side === 'front' ? 'Front side' : 'Back side') + ': ' + file.name;
      image.hidden = false;
      empty.hidden = true;
      pick.classList.add('has-img');
      pick.title = file.name;

      el.resultMeta.hidden = true;
      render();
    } catch (error) {
      URL.revokeObjectURL(url);
      showError('That image could not be read. Try a JPG or PNG exported from your gallery.');
    }
  }

  /* ---------------- encoding to a KB limit ---------------- */

  async function encodeWithin(canvas, maxBytes) {
    if (!maxBytes) return canvasToBlob(canvas, 0.92);

    let work = canvas;

    for (let round = 0; round < 4; round++) {
      let low = 30;
      let high = 95;
      let best = null;

      for (let step = 0; step < 6 && low <= high; step++) {
        const quality = Math.round((low + high) / 2);
        const blob = await canvasToBlob(work, quality / 100);
        if (!blob) break;
        if (blob.size <= maxBytes) {
          best = blob;
          low = quality + 1;
        } else {
          high = quality - 1;
        }
      }

      if (best) return best;
      work = downscale(work, 0.78);
    }

    return canvasToBlob(work, 0.3);
  }

  /* ---------------- downloads ---------------- */

  function showResult(message, warn) {
    el.resultMeta.textContent = message;
    el.resultMeta.hidden = false;
    el.resultMeta.classList.toggle('is-warn', !!warn);
  }

  function setBusy(busy) {
    state.busy = busy;
    el.jpgBtn.disabled = busy || !ready();
    el.pdfBtn.disabled = busy || !ready();
    el.jpgBtn.textContent = busy ? 'Preparing…' : 'Download JPG';
  }

  async function downloadJpg() {
    if (!ready() || state.busy) return;
    clearError();
    setBusy(true);
    setStatus('Encoding the JPG…');

    try {
      const limit = state.maxKb === 'none' ? 0 : Number(state.maxKb) * 1024;
      const blob = await encodeWithin(state.output, limit);
      if (!blob) throw new Error('encode');

      saveBlob(blob, 'sarkarihelper-' + DOCS[state.doc].slug + '-front-back.jpg');

      let message = 'JPG · ' + state.output.width + ' × ' + state.output.height + ' px · ' + formatBytes(blob.size);
      let warn = false;
      if (limit) {
        if (blob.size <= limit) {
          message += ' · under your ' + state.maxKb + ' KB limit';
        } else {
          message += ' · could not reach ' + state.maxKb + ' KB — this is the best readable copy';
          warn = true;
        }
      }

      showResult(message, warn);
      setStatus('Done — your JPG is saved.');
      setTimeout(hideStatus, 2400);
    } catch (error) {
      console.error(error);
      hideStatus();
      showError('The JPG could not be created. Try smaller images and download again.');
    } finally {
      setBusy(false);
    }
  }

  async function downloadPdf() {
    if (!ready() || state.busy) return;
    clearError();

    if (!window.PDFLib || !window.PDFLib.PDFDocument) {
      showError('The PDF library did not load. Check your internet connection and reload the page.');
      return;
    }

    setBusy(true);
    setStatus('Building the A4 PDF…');

    try {
      const a4 = placeOnA4(state.content);
      const blob = await canvasToBlob(a4, 0.92);
      if (!blob) throw new Error('encode');

      const pdf = await window.PDFLib.PDFDocument.create();
      pdf.setTitle(DOCS[state.doc].label + ' — front and back');
      pdf.setCreator('SarkariHelper — merged in the browser');
      pdf.setProducer('pdf-lib');

      const image = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()));
      const page = pdf.addPage([A4_PT.w, A4_PT.h]);
      page.drawImage(image, { x: 0, y: 0, width: A4_PT.w, height: A4_PT.h });

      const bytes = await pdf.save();
      const file = new Blob([bytes], { type: 'application/pdf' });
      saveBlob(file, 'sarkarihelper-' + DOCS[state.doc].slug + '-front-back.pdf');

      showResult('A4 PDF · 1 page · ' + formatBytes(file.size) + ' · both sides on one sheet', false);
      setStatus('Done — your A4 PDF is saved.');
      setTimeout(hideStatus, 2400);
    } catch (error) {
      console.error(error);
      hideStatus();
      showError('The PDF could not be created. Try again, or use the JPG download.');
    } finally {
      setBusy(false);
    }
  }

  /* ---------------- events ---------------- */

  el.frontInput.addEventListener('change', function () {
    handleImage(el.frontInput.files && el.frontInput.files[0], 'front');
    el.frontInput.value = '';
  });

  el.backInput.addEventListener('change', function () {
    handleImage(el.backInput.files && el.backInput.files[0], 'back');
    el.backInput.value = '';
  });

  el.docSelect.addEventListener('change', function () {
    state.doc = el.docSelect.value;
    el.resultMeta.hidden = true;
    render();
  });

  el.kbSelect.addEventListener('change', function () {
    state.maxKb = el.kbSelect.value;
  });

  el.layoutGroup.addEventListener('click', function (event) {
    const button = event.target.closest('button[data-layout]');
    if (!button) return;
    state.layout = button.dataset.layout;
    Array.from(el.layoutGroup.querySelectorAll('button')).forEach(function (item) {
      const on = item === button;
      item.classList.toggle('is-active', on);
      item.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    el.resultMeta.hidden = true;
    render();
  });

  el.canvasGroup.addEventListener('click', function (event) {
    const button = event.target.closest('button[data-canvas]');
    if (!button) return;
    state.canvas = button.dataset.canvas;
    Array.from(el.canvasGroup.querySelectorAll('button')).forEach(function (item) {
      const on = item === button;
      item.classList.toggle('is-active', on);
      item.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    el.resultMeta.hidden = true;
    render();
  });

  el.labelCheck.addEventListener('change', function () {
    state.labels = el.labelCheck.checked;
    el.resultMeta.hidden = true;
    render();
  });

  el.jpgBtn.addEventListener('click', downloadJpg);
  el.pdfBtn.addEventListener('click', downloadPdf);

  render();
})();
