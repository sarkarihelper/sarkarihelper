/* =========================================================
   SarkariHelper — PDF to JPG
   pdf.js renders each page onto a canvas, the canvas becomes
   a JPEG, JSZip packs the pages. The PDF never leaves the
   browser.
   ========================================================= */

(function () {
  'use strict';

  const WORKER_SRC = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  const MAX_BYTES = 100 * 1024 * 1024;
  const JPEG_QUALITY = 0.92;

  const el = {
    dropzone: document.getElementById('dropzone'),
    fileInput: document.getElementById('fileInput'),
    errorBox: document.getElementById('errorBox'),
    pdfFile: document.getElementById('pdfFile'),
    pdfName: document.getElementById('pdfName'),
    pdfMeta: document.getElementById('pdfMeta'),
    scaleGroup: document.getElementById('scaleGroup'),
    scaleLive: document.getElementById('scaleLive'),
    convertBtn: document.getElementById('convertBtn'),
    status: document.getElementById('status'),
    statusText: document.getElementById('statusText'),
    results: document.getElementById('results'),
    resultMeta: document.getElementById('resultMeta'),
    pdfGrid: document.getElementById('pdfGrid'),
    zipBtn: document.getElementById('zipBtn'),
    resetBtn: document.getElementById('resetBtn')
  };

  const state = {
    file: null,
    pdf: null,
    pageCount: 0,
    scale: 1.5,
    pages: [],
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

  function canvasToBlob(canvas) {
    return new Promise(function (resolve) {
      canvas.toBlob(function (blob) { resolve(blob); }, 'image/jpeg', JPEG_QUALITY);
    });
  }

  function nextFrame() {
    return new Promise(function (resolve) {
      requestAnimationFrame(function () { setTimeout(resolve, 0); });
    });
  }

  function setBusy(busy) {
    state.busy = busy;
    el.convertBtn.disabled = busy || !state.pdf;
    el.convertBtn.textContent = busy ? 'Rendering…' : 'Convert PDF to JPG';
    Array.from(el.scaleGroup.querySelectorAll('button')).forEach(function (button) {
      button.disabled = busy;
    });
  }

  function clearResults() {
    state.pages.forEach(function (page) { URL.revokeObjectURL(page.url); });
    state.pages = [];
    el.pdfGrid.textContent = '';
    el.results.hidden = true;
    el.resultMeta.textContent = '';
    el.zipBtn.hidden = true;
  }

  function resetReader() {
    if (state.pdf) {
      try { state.pdf.destroy(); } catch (error) { /* already closed */ }
    }
    state.pdf = null;
    state.pageCount = 0;
    state.file = null;
    el.pdfFile.hidden = true;
    el.convertBtn.disabled = true;
    el.convertBtn.textContent = 'Convert PDF to JPG';
  }

  /* ---------------- loading the PDF ---------------- */

  async function handleFile(file) {
    if (!file) return;
    clearError();

    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf) {
      showError('That is not a PDF file. Choose a document that ends with .pdf');
      return;
    }
    if (file.size > MAX_BYTES) {
      showError('That PDF is larger than 100 MB. Split it first, then convert.');
      return;
    }
    if (!window.pdfjsLib) {
      showError('The PDF library did not load. Check your internet connection and reload the page.');
      return;
    }

    clearResults();
    resetReader();
    setBusy(true);
    setStatus('Opening the PDF…');

    try {
      const buffer = await file.arrayBuffer();
      const task = window.pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
      const pdf = await task.promise;

      state.pdf = pdf;
      state.pageCount = pdf.numPages;
      state.file = file;

      el.pdfName.textContent = file.name;
      el.pdfMeta.textContent = pdf.numPages + (pdf.numPages === 1 ? ' page' : ' pages') + ' · ' + formatBytes(file.size);
      el.pdfFile.hidden = false;
      el.convertBtn.disabled = false;

      setStatus(pdf.numPages + (pdf.numPages === 1 ? ' page ready' : ' pages ready') + ' — choose a resolution, then convert.');
      setTimeout(hideStatus, 2600);
    } catch (error) {
      console.error(error);
      resetReader();
      hideStatus();
      if (error && (error.name === 'PasswordException' || /password/i.test(error.message || ''))) {
        showError('This PDF is password protected. Remove the password, then try again.');
      } else {
        showError('This PDF could not be opened. It may be damaged or use an unsupported format.');
      }
    } finally {
      setBusy(false);
    }
  }

  /* ---------------- rendering ---------------- */

  function addCard(page) {
    const card = document.createElement('figure');
    card.className = 'pdf-card';
    card.style.alignSelf = 'start';

    const img = document.createElement('img');
    img.src = page.url;
    img.alt = 'Preview of page ' + page.n;
    img.loading = 'lazy';
    /* Match the preview box to the page's own shape, portrait or landscape. */
    img.style.aspectRatio = page.width + ' / ' + page.height;

    const body = document.createElement('div');
    body.className = 'pdf-card-body';

    const title = document.createElement('b');
    title.textContent = 'Page ' + page.n;

    const meta = document.createElement('span');
    meta.className = 'file-meta';
    meta.textContent = page.width + ' × ' + page.height + ' px · ' + formatBytes(page.blob.size);

    const link = document.createElement('a');
    link.className = 'btn btn-ghost btn-sm';
    link.href = page.url;
    link.download = 'sarkarihelper-page-' + String(page.n).padStart(2, '0') + '.jpg';
    link.textContent = 'Download JPG';

    body.append(title, meta, link);
    card.append(img, body);
    el.pdfGrid.append(card);
  }

  async function convert() {
    if (!state.pdf || state.busy) return;
    clearError();
    clearResults();
    setBusy(true);
    el.results.hidden = false;

    let total = 0;

    try {
      const count = state.pageCount;

      if (count > 40) {
        setStatus('This PDF has ' + count + ' pages — rendering them may take a moment…');
        await nextFrame();
      }

      for (let n = 1; n <= count; n++) {
        setStatus('Rendering page ' + n + ' of ' + count + '…');
        await nextFrame();

        const pdfPage = await state.pdf.getPage(n);
        const viewport = pdfPage.getViewport({ scale: state.scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));

        const ctx = canvas.getContext('2d');
        /* JPEG has no transparency; paint paper white first. */
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await pdfPage.render({ canvasContext: ctx, viewport: viewport }).promise;

        const blob = await canvasToBlob(canvas);
        if (!blob) throw new Error('encode');

        const page = {
          n: n,
          blob: blob,
          url: URL.createObjectURL(blob),
          width: canvas.width,
          height: canvas.height
        };
        state.pages.push(page);
        addCard(page);
        total += blob.size;

        pdfPage.cleanup();
      }

      el.resultMeta.textContent = count + (count === 1 ? ' page' : ' pages') +
        ' · ' + state.scale + '× scale · ' + formatBytes(total);
      el.zipBtn.hidden = count < 2;
      setStatus('Done — every page is ready to download.');
      setTimeout(hideStatus, 2600);
    } catch (error) {
      console.error(error);
      hideStatus();
      showError('Rendering stopped after ' + state.pages.length + ' of ' + state.pageCount +
        ' pages. Try the Standard quality, or convert a smaller PDF.');
    } finally {
      setBusy(false);
    }
  }

  /* ---------------- ZIP ---------------- */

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
      const folder = zip.folder('sarkarihelper-jpg-pages');
      state.pages.forEach(function (page) {
        folder.file('page-' + String(page.n).padStart(2, '0') + '.jpg', page.blob);
      });

      /* JPEGs are already compressed, so storing them keeps the ZIP quick. */
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      const url = URL.createObjectURL(blob);

      const link = document.createElement('a');
      link.href = url;
      link.download = 'sarkarihelper-pdf-pages.zip';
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

  el.scaleGroup.addEventListener('click', function (event) {
    const button = event.target.closest('button[data-scale]');
    if (!button || button.disabled) return;

    state.scale = Number(button.dataset.scale);
    Array.from(el.scaleGroup.querySelectorAll('button')).forEach(function (item) {
      const on = item === button;
      item.classList.toggle('is-active', on);
      item.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    el.scaleLive.textContent = state.scale === 1.5 ? 'Standard 1.5×' : 'High 2.5×';

    if (state.pages.length) {
      clearResults();
    }
  });

  el.convertBtn.addEventListener('click', convert);
  el.zipBtn.addEventListener('click', downloadZip);

  el.resetBtn.addEventListener('click', function () {
    clearResults();
    resetReader();
    clearError();
    hideStatus();
    el.fileInput.focus();
  });
})();
