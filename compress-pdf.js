/* =========================================================
   SarkariHelper — Compress PDF
   pdf.js renders every page, the page is stored as a JPEG and
   pdf-lib writes the new file. We search for the highest
   quality that still fits the user's KB limit. Nothing is
   uploaded.
   ========================================================= */

(function () {
  'use strict';

  const WORKER_SRC = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  const MAX_BYTES = 100 * 1024 * 1024;
  const MAX_PAGES = 15;
  const Q_MIN = 24;
  const Q_MAX = 92;

  const el = {
    dropzone: document.getElementById('dropzone'),
    fileInput: document.getElementById('fileInput'),
    errorBox: document.getElementById('errorBox'),
    pdfFile: document.getElementById('pdfFile'),
    pdfName: document.getElementById('pdfName'),
    pdfMeta: document.getElementById('pdfMeta'),
    presetRow: document.getElementById('presetRow'),
    customKb: document.getElementById('customKb'),
    customHint: document.getElementById('customHint'),
    targetLive: document.getElementById('targetLive'),
    convertBtn: document.getElementById('convertBtn'),
    status: document.getElementById('status'),
    statusText: document.getElementById('statusText'),
    results: document.getElementById('results'),
    origSize: document.getElementById('origSize'),
    newSize: document.getElementById('newSize'),
    resultMeta: document.getElementById('resultMeta'),
    downloadBtn: document.getElementById('downloadBtn'),
    resetBtn: document.getElementById('resetBtn')
  };

  const state = {
    file: null,
    pdf: null,
    pageCount: 0,
    renders: [],
    targetKb: 200,
    url: null,
    busy: false
  };

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = WORKER_SRC;
  }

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

  /* Yield to the UI between pages. A timer also works in a background tab,
     where requestAnimationFrame would pause a long conversion. */
  function nextFrame() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
  }

  function canvasToBlob(canvas, quality) {
    return new Promise(function (resolve) {
      canvas.toBlob(function (blob) { resolve(blob); }, 'image/jpeg', quality);
    });
  }

  function targetBytes() {
    return state.targetKb * 1024;
  }

  /* ---------------- target size ---------------- */

  function syncTarget() {
    el.targetLive.textContent = state.targetKb + ' KB';
    Array.from(el.presetRow.querySelectorAll('button')).forEach(function (button) {
      const on = Number(button.dataset.kb) === state.targetKb;
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  /* ---------------- loading ---------------- */

  function clearResults() {
    if (state.url) {
      URL.revokeObjectURL(state.url);
      state.url = null;
    }
    el.results.hidden = true;
    el.resultMeta.textContent = '';
    el.resultMeta.classList.remove('is-warn');
    el.downloadBtn.removeAttribute('href');
  }

  function resetReader() {
    if (state.pdf) {
      try { state.pdf.destroy(); } catch (error) { /* already closed */ }
    }
    state.pdf = null;
    state.pageCount = 0;
    state.renders = [];
    state.file = null;
    el.pdfFile.hidden = true;
    el.convertBtn.textContent = 'Compress PDF';
    el.convertBtn.disabled = true;
  }

  async function handleFile(file) {
    if (!file) return;
    clearError();

    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf) {
      showError('That is not a PDF file. Choose a document that ends with .pdf');
      return;
    }
    if (file.size > MAX_BYTES) {
      showError('That PDF is larger than 100 MB. Split it first, then compress.');
      return;
    }
    if (!window.pdfjsLib) {
      showError('The PDF library did not load. Check your internet connection and reload the page.');
      return;
    }

    clearResults();
    resetReader();
    el.convertBtn.disabled = true;
    el.convertBtn.textContent = 'Opening…';
    setStatus('Opening the PDF…');

    try {
      const buffer = await file.arrayBuffer();
      const task = window.pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
      const pdf = await task.promise;

      if (pdf.numPages > MAX_PAGES) {
        pdf.destroy();
        throw new Error('too-many-pages');
      }

      state.pdf = pdf;
      state.pageCount = pdf.numPages;
      state.file = file;

      el.pdfName.textContent = file.name;
      el.pdfMeta.textContent = pdf.numPages + (pdf.numPages === 1 ? ' page' : ' pages') + ' · ' + formatBytes(file.size);
      el.pdfFile.hidden = false;
      el.convertBtn.disabled = false;
      el.convertBtn.textContent = 'Compress PDF';

      hideStatus();
    } catch (error) {
      console.error(error);
      resetReader();
      hideStatus();
      if (error && error.message === 'too-many-pages') {
        showError('This PDF has more than ' + MAX_PAGES + ' pages. Split it first, then compress the part you need.');
      } else if (error && (error.name === 'PasswordException' || /password/i.test(error.message || ''))) {
        showError('This PDF is password protected. Remove the password, then try again.');
      } else {
        showError('This PDF could not be opened. It may be damaged or use an unsupported format.');
      }
    }
  }

  /* ---------------- rendering ---------------- */

  async function renderPages() {
    if (state.renders.length) return;

    const count = state.pageCount;
    const targetPx = count <= 3 ? 1240 : count <= 8 ? 1000 : 850;

    for (let n = 1; n <= count; n++) {
      setStatus('Preparing page ' + n + ' of ' + count + '…');
      await nextFrame();

      const pdfPage = await state.pdf.getPage(n);
      const base = pdfPage.getViewport({ scale: 1 });
      const scale = Math.min(3, targetPx / base.width);
      const viewport = pdfPage.getViewport({ scale: scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));

      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await pdfPage.render({ canvasContext: ctx, viewport: viewport }).promise;

      state.renders.push({ canvas: canvas, w: base.width, h: base.height });
      pdfPage.cleanup();
    }
  }

  function scaleCanvas(source, factor) {
    if (factor === 1) return source;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(source.width * factor));
    canvas.height = Math.max(1, Math.round(source.height * factor));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  async function buildPdf(factor, quality) {
    const doc = await window.PDFLib.PDFDocument.create();
    doc.setTitle('SarkariHelper compressed document');
    doc.setCreator('SarkariHelper — compressed in the browser');
    doc.setProducer('pdf-lib');

    for (const page of state.renders) {
      const work = scaleCanvas(page.canvas, factor);
      const blob = await canvasToBlob(work, quality / 100);
      if (!blob) throw new Error('encode');

      const jpg = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
      /* Keep the original page size in points so the layout does not change. */
      const pdfPage = doc.addPage([page.w, page.h]);
      pdfPage.drawImage(jpg, { x: 0, y: 0, width: page.w, height: page.h });
    }

    return doc.save();
  }

  /* Highest quality whose output still fits the target. */
  async function searchQuality(factor) {
    let low = Q_MIN;
    let high = Q_MAX;
    let best = null;
    const limit = targetBytes();

    for (let step = 0; step < 6 && low <= high; step++) {
      const quality = Math.round((low + high) / 2);
      setStatus('Testing quality ' + quality + '%…');
      await nextFrame();

      const bytes = await buildPdf(factor, quality);
      if (bytes.length <= limit) {
        best = { bytes: bytes, quality: quality, factor: factor };
        low = quality + 1;
      } else {
        high = quality - 1;
      }
    }

    return best;
  }

  /* ---------------- output ---------------- */

  function showResult(payload, underTarget) {
    if (state.url) URL.revokeObjectURL(state.url);

    const blob = new Blob([payload.bytes], { type: 'application/pdf' });
    state.url = URL.createObjectURL(blob);

    el.downloadBtn.href = state.url;
    el.downloadBtn.download = 'sarkarihelper-compressed.pdf';

    el.origSize.textContent = formatBytes(state.file.size);
    el.newSize.textContent = formatBytes(blob.size);

    const count = state.pageCount;
    const drop = Math.round((1 - blob.size / state.file.size) * 100);

    let message = count + (count === 1 ? ' page' : ' pages') + ' · ' + payload.quality + '% quality';

    if (underTarget) {
      message += drop > 0
        ? ' · ' + drop + '% smaller'
        : ' · target met';
    } else {
      message += ' · could not reach ' + state.targetKb + ' KB — this is the smallest copy worth reading';
    }

    if (blob.size > state.file.size) {
      message += ' · the original was already smaller, so keep the original if the portal accepts it';
    }

    el.resultMeta.textContent = message;
    el.resultMeta.classList.toggle('is-warn', !underTarget || blob.size > state.file.size);
    el.results.hidden = false;
  }

  function setBusy(busy) {
    state.busy = busy;
    el.convertBtn.disabled = busy || !state.pdf;
    el.convertBtn.textContent = busy
      ? 'Compressing…'
      : 'Compress PDF';
    el.customKb.disabled = busy;
    Array.from(el.presetRow.querySelectorAll('button')).forEach(function (button) {
      button.disabled = busy;
    });
  }

  async function convert() {
    if (!state.pdf || state.busy) return;
    clearError();

    if (!window.PDFLib || !window.PDFLib.PDFDocument) {
      showError('The PDF library did not load. Check your internet connection and reload the page.');
      return;
    }

    clearResults();
    setBusy(true);

    try {
      await renderPages();

      let chosen = null;
      const factors = [1, 0.78, 0.6];
      for (const factor of factors) {
        chosen = await searchQuality(factor);
        if (chosen) break;
      }

      if (!chosen) {
        setStatus('Building the smallest readable copy…');
        const bytes = await buildPdf(0.6, Q_MIN);
        chosen = { bytes: bytes, quality: Q_MIN, factor: 0.6 };
      }

      const under = chosen.bytes.length <= targetBytes();
      showResult(chosen, under);
      setStatus(under
        ? 'Done — your PDF is under ' + state.targetKb + ' KB.'
        : 'Done — smallest copy created.');
      setTimeout(hideStatus, 2600);
    } catch (error) {
      console.error(error);
      hideStatus();
      showError('This PDF could not be compressed. Try a smaller PDF, or remove pages you do not need and try again.');
    } finally {
      setBusy(false);
    }
  }

  /* ---------------- events ---------------- */

  el.fileInput.addEventListener('change', function () {
    handleFile(el.fileInput.files && el.fileInput.files[0]);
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
    if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]) {
      handleFile(event.dataTransfer.files[0]);
    }
  });

  el.presetRow.addEventListener('click', function (event) {
    const button = event.target.closest('button[data-kb]');
    if (!button || button.disabled) return;
    state.targetKb = Number(button.dataset.kb);
    el.customKb.value = '';
    clearResults();
    syncTarget();
  });

  el.customKb.addEventListener('input', function () {
    const value = Number(el.customKb.value);
    const valid = el.customKb.value !== '' && value >= 20 && value <= 10240;
    el.customHint.classList.toggle('is-bad', el.customKb.value !== '' && !valid);
    if (valid) {
      state.targetKb = Math.round(value);
      clearResults();
      syncTarget();
    }
  });

  el.convertBtn.addEventListener('click', convert);

  el.resetBtn.addEventListener('click', function () {
    clearResults();
    resetReader();
    clearError();
    hideStatus();
    el.fileInput.focus();
  });

  syncTarget();
})();
