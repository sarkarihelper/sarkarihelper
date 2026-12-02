/* =========================================================
   SarkariHelper — rotate PDF pages and add page numbers
   pdf-lib rewrites the file in the browser. Rotation is stored as
   page metadata (no re-render) and page numbers are real text.
   Page-number placement is calculated in the rotated view, so the
   stamp stays upright and in the right corner on every page.
   ========================================================= */

(function () {
  'use strict';

  var MAX_BYTES = 100 * 1024 * 1024;
  var MAX_PAGES = 300;
  var FONT_SIZE = 11;
  var MARGIN = 24;

  var el = {};
  var state = {
    file: null,
    bytes: null,
    pageCount: 0,
    rotation: 0,
    numbered: false,
    busy: false,
    url: null
  };

  document.addEventListener('DOMContentLoaded', init);

  /* ---------- Setup ---------- */

  function init() {
    el.dropzone = document.getElementById('dropzone');
    el.fileInput = document.getElementById('fileInput');
    if (!el.dropzone || !el.fileInput) return;

    el.errorBox = document.getElementById('errorBox');
    el.pdfFile = document.getElementById('pdfFile');
    el.pdfName = document.getElementById('pdfName');
    el.pdfMeta = document.getElementById('pdfMeta');
    el.removeBtn = document.getElementById('removeBtn');
    el.rotationButtons = Array.prototype.slice.call(document.querySelectorAll('.segmented [data-rot]'));
    el.rotationLive = document.getElementById('rotationLive');
    el.numberToggle = document.getElementById('numberToggle');
    el.numberLive = document.getElementById('numberLive');
    el.numberOptions = document.getElementById('numberOptions');
    el.positionSelect = document.getElementById('positionSelect');
    el.formatSelect = document.getElementById('formatSelect');
    el.applyBtn = document.getElementById('applyBtn');
    el.status = document.getElementById('status');
    el.statusText = document.getElementById('statusText');
    el.results = document.getElementById('results');
    el.resultMeta = document.getElementById('resultMeta');
    el.downloadBtn = document.getElementById('downloadBtn');
    el.resetBtn = document.getElementById('resetBtn');

    el.fileInput.addEventListener('change', function () {
      if (el.fileInput.files && el.fileInput.files[0]) handleFile(el.fileInput.files[0]);
    });

    ['dragenter', 'dragover'].forEach(function (type) {
      el.dropzone.addEventListener(type, function (event) {
        event.preventDefault();
        el.dropzone.classList.add('is-drag');
      });
    });

    ['dragleave', 'dragend'].forEach(function (type) {
      el.dropzone.addEventListener(type, function () {
        el.dropzone.classList.remove('is-drag');
      });
    });

    el.dropzone.addEventListener('drop', function (event) {
      event.preventDefault();
      el.dropzone.classList.remove('is-drag');
      var files = event.dataTransfer && event.dataTransfer.files;
      if (files && files.length) handleFile(files[0]);
    });

    window.addEventListener('dragover', function (event) { event.preventDefault(); });
    window.addEventListener('drop', function (event) { event.preventDefault(); });

    el.rotationButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        setRotation(parseInt(button.getAttribute('data-rot'), 10));
      });
    });

    el.numberToggle.addEventListener('change', updateNumberState);
    el.positionSelect.addEventListener('change', clearResult);
    el.formatSelect.addEventListener('change', clearResult);

    el.applyBtn.addEventListener('click', apply);
    el.removeBtn.addEventListener('click', reset);
    el.resetBtn.addEventListener('click', reset);
  }

  /* ---------- Helpers ---------- */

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

  function baseName(name) {
    return String(name || 'document').replace(/\.[^.]+$/, '') || 'document';
  }

  function rotationLabel(angle) {
    if (angle === 90) return '90° clockwise';
    if (angle === 180) return '180°';
    if (angle === 270) return '90° counter-clockwise';
    return 'No rotation';
  }

  /* ---------- File handling ---------- */

  function handleFile(file) {
    clearError();

    if (!file) return;

    var isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf) {
      showError('Please choose a PDF file. Images can be turned into a PDF with the JPG to PDF tool.');
      return;
    }

    if (file.size > MAX_BYTES) {
      showError('That PDF is larger than 100 MB. Split it first, then rotate the part you need.');
      return;
    }

    if (!window.PDFLib || !window.PDFLib.PDFDocument) {
      showError('The PDF library did not load. Check your internet connection and reload the page.');
      return;
    }

    clearResult();
    setStatus('Opening your PDF…');

    file.arrayBuffer().then(function (buffer) {
      var bytes = new Uint8Array(buffer);
      return window.PDFLib.PDFDocument.load(bytes).then(function (doc) {
        return { bytes: bytes, pages: doc.getPageCount() };
      });
    }).then(function (result) {
      hideStatus();

      if (!result.pages) {
        showError('That PDF has no pages.');
        return;
      }

      if (result.pages > MAX_PAGES) {
        showError('That PDF has ' + result.pages + ' pages. This tool handles up to ' + MAX_PAGES + ' at a time — split it first.');
        return;
      }

      state.file = file;
      state.bytes = result.bytes;
      state.pageCount = result.pages;

      el.pdfName.textContent = file.name;
      el.pdfMeta.textContent = result.pages + (result.pages === 1 ? ' page' : ' pages') + ' · ' + formatBytes(file.size);
      el.pdfFile.hidden = false;
      el.applyBtn.disabled = false;
      el.applyBtn.focus();
    }).catch(function (error) {
      console.error(error);
      hideStatus();
      showError('This PDF is password protected or damaged, so it cannot be opened. Unlock a copy and try again.');
    });
  }

  /* ---------- Controls ---------- */

  function setRotation(angle) {
    state.rotation = angle;

    el.rotationButtons.forEach(function (button) {
      var active = parseInt(button.getAttribute('data-rot'), 10) === angle;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    el.rotationLive.textContent = rotationLabel(angle);
    clearResult();
  }

  function updateNumberState() {
    state.numbered = el.numberToggle.checked;
    el.numberOptions.classList.toggle('is-disabled', !state.numbered);
    el.positionSelect.disabled = !state.numbered;
    el.formatSelect.disabled = !state.numbered;
    el.numberLive.textContent = state.numbered
      ? (el.formatSelect.value === 'of-n' ? 'Page X of N' : '1, 2, 3…')
      : 'Off';
    clearResult();
  }

  /* ---------- Output ---------- */

  function clearResult() {
    if (state.url) {
      URL.revokeObjectURL(state.url);
      state.url = null;
    }
    el.results.hidden = true;
    el.resultMeta.textContent = '';
    el.downloadBtn.removeAttribute('href');
  }

  function setBusy(busy) {
    state.busy = busy;
    el.applyBtn.disabled = busy || !state.bytes;
    el.applyBtn.textContent = busy ? 'Working…' : 'Apply changes';
  }

  async function apply() {
    if (state.busy || !state.bytes) return;

    clearError();

    if (state.rotation === 0 && !state.numbered) {
      showError('Choose a rotation, turn on page numbers, or both — there is nothing to change yet.');
      return;
    }

    if (!window.PDFLib || !window.PDFLib.PDFDocument) {
      showError('The PDF library did not load. Check your internet connection and reload the page.');
      return;
    }

    clearResult();
    setBusy(true);
    setStatus('Reading the pages…');

    try {
      var PDFLib = window.PDFLib;
      var doc = await PDFLib.PDFDocument.load(state.bytes);
      var pages = doc.getPages();
      var font = state.numbered
        ? await doc.embedFont(PDFLib.StandardFonts.Helvetica)
        : null;

      setStatus('Rotating and numbering ' + pages.length + (pages.length === 1 ? ' page…' : ' pages…'));

      pages.forEach(function (page, index) {
        var current = normalise(page.getRotation().angle);
        var total = (current + state.rotation) % 360;

        if (state.rotation !== 0) page.setRotation(PDFLib.degrees(total));

        if (state.numbered) {
          var text = el.formatSelect.value === 'of-n'
            ? 'Page ' + (index + 1) + ' of ' + pages.length
            : String(index + 1);
          stamp(page, text, font, total, el.positionSelect.value, PDFLib);
        }
      });

      doc.setTitle(baseName(state.file.name) + ' — rotated & numbered');
      doc.setCreator('SarkariHelper — edited in the browser');
      doc.setProducer('pdf-lib');

      setStatus('Building the updated PDF…');
      var out = await doc.save();

      var blob = new Blob([out], { type: 'application/pdf' });
      state.url = URL.createObjectURL(blob);

      el.downloadBtn.href = state.url;
      el.downloadBtn.download = baseName(state.file.name) + '-sarkarihelper.pdf';

      var parts = [state.pageCount + (state.pageCount === 1 ? ' page' : ' pages')];
      if (state.rotation !== 0) parts.push(rotationLabel(state.rotation));
      if (state.numbered) {
        parts.push(el.formatSelect.value === 'of-n' ? 'numbered “Page X of N”' : 'numbered 1, 2, 3…');
        parts.push(el.positionSelect.options[el.positionSelect.selectedIndex].text);
      }
      parts.push(formatBytes(blob.size));

      el.resultMeta.textContent = parts.join(' · ');
      el.results.hidden = false;

      setStatus('Done — your updated PDF is ready.');
      setTimeout(hideStatus, 2600);
    } catch (error) {
      console.error(error);
      hideStatus();
      showError('The PDF could not be updated. Remove the file and try another copy.');
    } finally {
      setBusy(false);
    }
  }

  function normalise(angle) {
    var value = parseInt(angle, 10) || 0;
    value = value % 360;
    return value < 0 ? value + 360 : value;
  }

  /*
    Place the label in the *rotated* view, then convert back to page
    coordinates. Page-space text is rotated by the same angle so it
    always reads upright on screen.
  */
  function stamp(page, text, font, rotation, position, PDFLib) {
    var size = page.getSize();
    var width = size.width;
    var height = size.height;

    var swapped = rotation === 90 || rotation === 270;
    var viewWidth = swapped ? height : width;
    var viewHeight = swapped ? width : height;
    var textWidth = font.widthOfTextAtSize(text, FONT_SIZE);

    var dx;
    var dy;

    if (position === 'bottom-right') {
      dx = viewWidth - MARGIN - textWidth;
      dy = MARGIN;
    } else if (position === 'top-right') {
      dx = viewWidth - MARGIN - textWidth;
      dy = viewHeight - MARGIN - FONT_SIZE;
    } else {
      dx = (viewWidth - textWidth) / 2;
      dy = MARGIN;
    }

    var x;
    var y;

    if (rotation === 90) {
      x = width - dy;
      y = dx;
    } else if (rotation === 180) {
      x = width - dx;
      y = height - dy;
    } else if (rotation === 270) {
      x = dy;
      y = height - dx;
    } else {
      x = dx;
      y = dy;
    }

    page.drawText(text, {
      x: x,
      y: y,
      size: FONT_SIZE,
      font: font,
      color: PDFLib.rgb(0.13, 0.16, 0.22),
      rotate: PDFLib.degrees(rotation)
    });
  }

  function reset() {
    clearResult();
    clearError();
    hideStatus();

    state.file = null;
    state.bytes = null;
    state.pageCount = 0;

    el.pdfFile.hidden = true;
    el.pdfName.textContent = 'document.pdf';
    el.pdfMeta.textContent = '';
    el.applyBtn.disabled = true;
    el.fileInput.value = '';
    el.fileInput.focus();
  }
})();
