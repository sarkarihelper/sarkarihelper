/* =========================================================
   SarkariHelper — Split PDF / extract pages
   pdf-lib copies the chosen pages into a new document. The
   source PDF is read from the device and never uploaded.
   ========================================================= */

(function () {
  'use strict';

  const MAX_BYTES = 80 * 1024 * 1024;
  const MAX_PAGES = 60;

  const el = {
    dropzone: document.getElementById('dropzone'),
    fileInput: document.getElementById('fileInput'),
    errorBox: document.getElementById('errorBox'),
    pdfFile: document.getElementById('pdfFile'),
    pdfName: document.getElementById('pdfName'),
    pdfMeta: document.getElementById('pdfMeta'),
    modeGroup: document.getElementById('modeGroup'),
    modeLive: document.getElementById('modeLive'),
    modeHint: document.getElementById('modeHint'),
    rangeBlock: document.getElementById('rangeBlock'),
    rangeInput: document.getElementById('rangeInput'),
    rangeHint: document.getElementById('rangeHint'),
    convertBtn: document.getElementById('convertBtn'),
    status: document.getElementById('status'),
    statusText: document.getElementById('statusText'),
    singleResult: document.getElementById('singleResult'),
    singleMeta: document.getElementById('singleMeta'),
    downloadBtn: document.getElementById('downloadBtn'),
    splitResult: document.getElementById('splitResult'),
    splitMeta: document.getElementById('splitMeta'),
    pageGrid: document.getElementById('pageGrid'),
    zipBtn: document.getElementById('zipBtn'),
    resetBtn: document.getElementById('resetBtn'),
    resetBtn2: document.getElementById('resetBtn2')
  };

  const HINT_DEFAULT = el.rangeHint.textContent;

  const state = {
    file: null,
    doc: null,
    pageCount: 0,
    mode: 'range',
    pages: [],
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

  /* Yield to the UI between pages. A timer also works in a background tab,
     where requestAnimationFrame would pause a long split. */
  function nextFrame() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
  }

  function clearResults() {
    state.pages.forEach(function (page) { URL.revokeObjectURL(page.url); });
    state.pages = [];

    el.pageGrid.textContent = '';
    el.singleResult.hidden = true;
    el.splitResult.hidden = true;
    el.singleMeta.textContent = '';
    el.splitMeta.textContent = '';
    el.zipBtn.hidden = true;
    el.downloadBtn.removeAttribute('href');
  }

  /* ---------------- range parsing ---------------- */

  function parseRange(text, max) {
    const tokens = String(text || '').split(',').map(function (part) { return part.trim(); }).filter(Boolean);
    const out = [];
    const bad = [];

    if (!tokens.length) return { pages: [], bad: bad, empty: true };

    tokens.forEach(function (token) {
      const range = token.match(/^(\d+)\s*[-–]\s*(\d+)$/);
      if (range) {
        let start = Number(range[1]);
        let end = Number(range[2]);
        if (start > end) { const swap = start; start = end; end = swap; }
        if (start < 1 || end > max) {
          bad.push(token);
          return;
        }
        for (let n = start; n <= end; n++) out.push(n);
        return;
      }
      if (/^\d+$/.test(token)) {
        const n = Number(token);
        if (n < 1 || n > max) { bad.push(token); return; }
        out.push(n);
        return;
      }
      bad.push(token);
    });

    const unique = out.filter(function (value, index) { return out.indexOf(value) === index; });
    return { pages: unique, bad: bad, empty: false };
  }

  function validateRange() {
    if (!state.doc) return null;
    const parsed = parseRange(el.rangeInput.value, state.pageCount);

    if (parsed.empty) {
      el.rangeHint.textContent = HINT_DEFAULT;
      el.rangeHint.classList.remove('is-bad');
      return null;
    }
    if (parsed.bad.length) {
      el.rangeHint.textContent = 'Page ' + parsed.bad[0] + ' does not exist — this PDF has ' +
        state.pageCount + (state.pageCount === 1 ? ' page' : ' pages') + '.';
      el.rangeHint.classList.add('is-bad');
      return null;
    }
    if (!parsed.pages.length) {
      el.rangeHint.textContent = HINT_DEFAULT;
      el.rangeHint.classList.remove('is-bad');
      return null;
    }

    el.rangeHint.textContent = parsed.pages.length + (parsed.pages.length === 1 ? ' page' : ' pages') +
      ' selected: ' + parsed.pages.join(', ');
    el.rangeHint.classList.remove('is-bad');
    return parsed.pages;
  }

  /* ---------------- loading ---------------- */

  function resetReader() {
    state.doc = null;
    state.file = null;
    state.pageCount = 0;
    el.pdfFile.hidden = true;
    el.convertBtn.textContent = state.mode === 'range' ? 'Extract pages' : 'Split all pages';
    el.convertBtn.disabled = true;
    el.rangeInput.value = '';
    el.rangeHint.textContent = HINT_DEFAULT;
    el.rangeHint.classList.remove('is-bad');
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
      showError('That PDF is larger than 80 MB. Try a smaller file.');
      return;
    }
    if (!window.PDFLib || !window.PDFLib.PDFDocument) {
      showError('The PDF library did not load. Check your internet connection and reload the page.');
      return;
    }

    clearResults();
    resetReader();
    setStatus('Opening the PDF…');

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const doc = await window.PDFLib.PDFDocument.load(bytes);
      const count = doc.getPageCount();

      if (!count) throw new Error('empty');
      if (count > MAX_PAGES) {
        showError('This PDF has ' + count + ' pages. Splitting is limited to ' + MAX_PAGES + ' pages at a time.');
      }

      state.doc = doc;
      state.file = file;
      state.pageCount = count;

      el.pdfName.textContent = file.name;
      el.pdfMeta.textContent = count + (count === 1 ? ' page' : ' pages') + ' · ' + formatBytes(file.size);
      el.pdfFile.hidden = false;
      el.convertBtn.disabled = false;
      syncMode();

      setStatus(count + (count === 1 ? ' page ready' : ' pages ready') + ' — choose what to extract.');
      setTimeout(hideStatus, 2600);
    } catch (error) {
      console.error(error);
      resetReader();
      hideStatus();
      if (error && (error.name === 'EncryptedPDFError' || /encrypt/i.test(error.message || ''))) {
        showError('This PDF is password protected. Remove the password, then try again.');
      } else {
        showError('This PDF could not be opened. It may be damaged or use an unsupported format.');
      }
    }
  }

  /* ---------------- modes ---------------- */

  function syncMode() {
    const range = state.mode === 'range';

    el.modeLive.textContent = range ? 'Extract range' : 'Split all pages';
    el.rangeBlock.hidden = !range;
    el.modeHint.textContent = range
      ? 'A new PDF is built with only the pages you list.'
      : 'Every page becomes its own single-page PDF, ready to download one by one or all together as a ZIP.';
    el.convertBtn.textContent = range ? 'Extract pages' : 'Split all pages';

    Array.from(el.modeGroup.querySelectorAll('button')).forEach(function (button) {
      const on = button.dataset.mode === state.mode;
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    clearResults();
  }

  /* ---------------- output ---------------- */

  async function downloadSinglePdf() {
    const pages = validateRange();
    if (!pages || !pages.length) {
      showError('Enter the pages to keep, for example 1-3, 5.');
      el.rangeInput.focus();
      return;
    }

    state.busy = true;
    el.convertBtn.disabled = true;
    clearResults();
    setStatus('Extracting ' + pages.length + (pages.length === 1 ? ' page…' : ' pages…'));

    try {
      const out = await window.PDFLib.PDFDocument.create();
      out.setTitle('SarkariHelper extracted pages');
      out.setCreator('SarkariHelper — pages extracted in the browser');
      const copied = await out.copyPages(state.doc, pages.map(function (n) { return n - 1; }));
      copied.forEach(function (page) { out.addPage(page); });

      const bytes = await out.save();
      const blob = new Blob([bytes], { type: 'application/pdf' });

      el.downloadBtn.href = URL.createObjectURL(blob);
      el.downloadBtn.download = 'sarkarihelper-pages-' + pages.join('-') + '.pdf';
      el.singleMeta.textContent = pages.length + (pages.length === 1 ? ' page' : ' pages') +
        ' · ' + pages.join(', ') + ' · ' + formatBytes(blob.size);
      el.singleResult.hidden = false;

      setStatus('Done — your PDF is ready to download.');
      setTimeout(hideStatus, 2400);
    } catch (error) {
      console.error(error);
      hideStatus();
      showError('Those pages could not be extracted. Check the page numbers and try again.');
    } finally {
      state.busy = false;
      el.convertBtn.disabled = !state.doc;
    }
  }

  function addPageCard(page) {
    const card = document.createElement('figure');
    card.className = 'pdf-card';

    const number = document.createElement('div');
    number.className = 'page-num';
    const big = document.createElement('span');
    big.textContent = String(page.n);
    const small = document.createElement('small');
    small.textContent = 'page';
    number.append(big, small);

    const body = document.createElement('div');
    body.className = 'pdf-card-body';

    const title = document.createElement('b');
    title.textContent = page.name;

    const meta = document.createElement('span');
    meta.className = 'file-meta';
    meta.textContent = page.width + ' × ' + page.height + ' pt · ' + formatBytes(page.blob.size);

    const link = document.createElement('a');
    link.className = 'btn btn-ghost btn-sm';
    link.href = page.url;
    link.download = page.name;
    link.textContent = 'Download';

    body.append(title, meta, link);
    card.append(number, body);
    el.pageGrid.append(card);
  }

  async function splitAll() {
    if (!state.doc) return;

    state.busy = true;
    el.convertBtn.disabled = true;
    clearResults();
    setStatus('Splitting page 1 of ' + state.pageCount + '…');

    try {
      for (let index = 0; index < state.pageCount; index++) {
        setStatus('Splitting page ' + (index + 1) + ' of ' + state.pageCount + '…');
        if (index % 4 === 0) await nextFrame();

        const size = state.doc.getPage(index).getSize();
        const out = await window.PDFLib.PDFDocument.create();
        const copied = await out.copyPages(state.doc, [index]);
        out.addPage(copied[0]);

        const bytes = await out.save();
        const blob = new Blob([bytes], { type: 'application/pdf' });

        const page = {
          n: index + 1,
          name: 'page-' + String(index + 1).padStart(2, '0') + '.pdf',
          width: Math.round(size.width),
          height: Math.round(size.height),
          blob: blob,
          url: URL.createObjectURL(blob)
        };

        state.pages.push(page);
        addPageCard(page);
      }

      el.splitMeta.textContent = state.pageCount + ' single-page PDFs created · ' + state.file.name;
      el.zipBtn.hidden = state.pages.length < 2;
      el.splitResult.hidden = false;

      setStatus('Done — every page is ready to download.');
      setTimeout(hideStatus, 2400);
    } catch (error) {
      console.error(error);
      hideStatus();
      showError('Splitting stopped after ' + state.pages.length + ' of ' + state.pageCount +
        ' pages. Try a smaller PDF.');
    } finally {
      state.busy = false;
      el.convertBtn.disabled = !state.doc;
    }
  }

  async function downloadZip() {
    if (!state.pages.length) return;
    if (!window.JSZip) {
      showError('The ZIP library did not load. Check your internet connection, or download the pages one by one.');
      return;
    }

    const label = el.zipBtn.textContent;
    el.zipBtn.disabled = true;
    el.zipBtn.textContent = 'Zipping…';

    try {
      const zip = new window.JSZip();
      const folder = zip.folder('sarkarihelper-split-pages');
      state.pages.forEach(function (page) {
        folder.file(page.name, page.blob);
      });

      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      const url = URL.createObjectURL(blob);

      const link = document.createElement('a');
      link.href = url;
      link.download = 'sarkarihelper-split-pages.zip';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    } catch (error) {
      console.error(error);
      showError('The ZIP could not be created. Download the pages one by one instead.');
    } finally {
      el.zipBtn.disabled = false;
      el.zipBtn.textContent = label;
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

  el.modeGroup.addEventListener('click', function (event) {
    const button = event.target.closest('button[data-mode]');
    if (!button || button.disabled || state.busy) return;
    if (state.mode === button.dataset.mode) return;
    state.mode = button.dataset.mode;
    clearError();
    syncMode();
    if (state.mode === 'range' && state.doc) validateRange();
  });

  el.rangeInput.addEventListener('input', function () {
    if (state.doc) validateRange();
  });

  el.convertBtn.addEventListener('click', function () {
    if (state.busy || !state.doc) return;
    clearError();
    if (state.mode === 'range') {
      downloadSinglePdf();
    } else {
      splitAll();
    }
  });

  el.zipBtn.addEventListener('click', downloadZip);

  function reset() {
    clearResults();
    resetReader();
    clearError();
    hideStatus();
    el.fileInput.focus();
  }

  el.resetBtn.addEventListener('click', reset);
  el.resetBtn2.addEventListener('click', reset);

  syncMode();
})();
