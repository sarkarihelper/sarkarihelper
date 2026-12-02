/* =========================================================
   SarkariHelper — image format converter (JPG / PNG / WebP)
   HTML5 Canvas re-encodes the image at its original pixel size.
   Transparent PNG/WebP files are flattened onto white for JPG.
   Plain ES6+, zero uploads.
   ========================================================= */

(function () {
  'use strict';

  var MAX_FILE_BYTES = 25 * 1024 * 1024;
  var MAX_SIDE = 12000;
  var ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp', 'image/x-ms-bmp'];
  var EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  var LABELS = { 'image/jpeg': 'JPG', 'image/png': 'PNG', 'image/webp': 'WebP' };

  var el = {};
  var state = {
    file: null,
    image: null,
    origUrl: null,
    convUrl: null,
    format: 'image/jpeg',
    quality: 0.9,
    busy: false,
    timer: 0,
    job: 0
  };

  document.addEventListener('DOMContentLoaded', init);

  /* ---------- Setup ---------- */

  function init() {
    el.dropzone = document.getElementById('dropzone');
    el.fileInput = document.getElementById('fileInput');
    if (!el.dropzone || !el.fileInput) return;

    el.errorBox = document.getElementById('errorBox');
    el.formatButtons = Array.prototype.slice.call(document.querySelectorAll('.segmented [data-format]'));
    el.formatLive = document.getElementById('formatLive');
    el.formatHint = document.getElementById('formatHint');
    el.qualityField = document.getElementById('qualityField');
    el.qualityInput = document.getElementById('qualityInput');
    el.qualityValue = document.getElementById('qualityValue');
    el.status = document.getElementById('status');
    el.statusText = document.getElementById('statusText');
    el.results = document.getElementById('results');
    el.origPreview = document.getElementById('origPreview');
    el.convPreview = document.getElementById('convPreview');
    el.origSize = document.getElementById('origSize');
    el.compSize = document.getElementById('convSize');
    el.origDim = document.getElementById('origDim');
    el.convDim = document.getElementById('convDim');
    el.compareOrig = document.getElementById('compareOrig');
    el.compareConv = document.getElementById('compareConv');
    el.compareConvBox = document.getElementById('compareConvBox');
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

    el.formatButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        setFormat(button.getAttribute('data-format'));
      });
    });

    el.qualityInput.addEventListener('input', function () {
      state.quality = parseInt(el.qualityInput.value, 10) / 100;
      el.qualityValue.textContent = el.qualityInput.value + '%';
      scheduleConvert();
    });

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
    return String(name || 'image').replace(/\.[^.]+$/, '') || 'image';
  }

  /* ---------- File handling ---------- */

  function handleFile(file) {
    clearError();

    if (!file) return;

    var type = (file.type || '').toLowerCase();
    var looksLikeImage = type.indexOf('image/') === 0 || /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name);
    if (!looksLikeImage || (type && ALLOWED.indexOf(type) === -1 && type.indexOf('image/') !== 0)) {
      showError('Please choose a JPG, PNG, WebP, GIF or BMP image.');
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      showError('That image is larger than 25 MB. Pick a smaller file and try again.');
      return;
    }

    clearResult();
    setStatus('Reading your image…');

    var url = URL.createObjectURL(file);

    loadImage(url).then(function (image) {
      if (image.naturalWidth > MAX_SIDE || image.naturalHeight > MAX_SIDE) {
        URL.revokeObjectURL(url);
        hideStatus();
        showError('That image is larger than ' + MAX_SIDE + ' px on one side. Resize it first, then convert.');
        return;
      }

      if (state.origUrl) URL.revokeObjectURL(state.origUrl);
      state.origUrl = url;
      state.file = file;
      state.image = image;

      el.origPreview.src = url;
      el.origSize.textContent = formatBytes(file.size);
      el.origDim.textContent = image.naturalWidth + ' × ' + image.naturalHeight + ' px';

      convert();
    }).catch(function (error) {
      console.error(error);
      URL.revokeObjectURL(url);
      hideStatus();
      showError('This file could not be read as an image. Try re-saving it as a JPG and upload again.');
    });
  }

  function loadImage(url) {
    return new Promise(function (resolve, reject) {
      var image = new Image();
      image.onload = function () { resolve(image); };
      image.onerror = function () { reject(new Error('decode failed')); };
      image.src = url;
    });
  }

  /* ---------- Format controls ---------- */

  function setFormat(format) {
    if (!LABELS[format]) return;
    state.format = format;

    el.formatButtons.forEach(function (button) {
      var active = button.getAttribute('data-format') === format;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    el.formatLive.textContent = LABELS[format];

    var lossless = format === 'image/png';
    el.qualityField.classList.toggle('is-disabled', lossless);
    el.qualityInput.disabled = lossless;
    el.qualityField.setAttribute('aria-disabled', lossless ? 'true' : 'false');

    el.formatHint.textContent = lossless
      ? 'PNG is lossless, so the quality slider is off. Expect a larger file than JPG — sharp text and transparency stay perfect.'
      : format === 'image/webp'
        ? 'WebP keeps transparency and is usually the smallest file, but some older exam portals reject the type — check the accepted formats first.'
        : 'JPG has no transparency, so a transparent PNG or WebP is flattened onto a solid white background.';

    scheduleConvert();
  }

  function scheduleConvert() {
    if (!state.image) return;
    clearTimeout(state.timer);
    state.timer = setTimeout(convert, 160);
  }

  /* ---------- Conversion ---------- */

  function convert() {
    if (!state.image) return;

    var image = state.image;
    var format = state.format;
    var job = ++state.job;

    setStatus('Converting to ' + LABELS[format] + '…');

    var canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;

    var ctx = canvas.getContext('2d');
    if (!ctx) {
      hideStatus();
      showError('This browser could not create a canvas for the conversion. Try another browser.');
      return;
    }

    if (format === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ctx.drawImage(image, 0, 0);

    canvasToBlob(canvas, format, state.quality).then(function (blob) {
      if (job !== state.job) return;

      if (state.convUrl) URL.revokeObjectURL(state.convUrl);
      state.convUrl = URL.createObjectURL(blob);

      el.convPreview.src = state.convUrl;
      el.compSize.textContent = formatBytes(blob.size);
      el.convDim.textContent = canvas.width + ' × ' + canvas.height + ' px';

      el.downloadBtn.href = state.convUrl;
      el.downloadBtn.textContent = 'Download ' + LABELS[format] + ' (' + EXTENSIONS[format] + ')';
      el.downloadBtn.setAttribute('download',
        baseName(state.file && state.file.name) + '-sarkarihelper.' + EXTENSIONS[format]);

      updateCompare(blob.size);
      el.results.hidden = false;
      setStatus('Converted — ' + LABELS[format] + ' file ready.');
      setTimeout(hideStatus, 2200);
    }).catch(function (error) {
      console.error(error);
      hideStatus();
      showError('This image could not be converted to ' + LABELS[format] + '. Try the JPG format.');
    });
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise(function (resolve, reject) {
      if (!canvas.toBlob) {
        reject(new Error('toBlob unsupported'));
        return;
      }
      canvas.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error('empty blob'));
      }, type, quality);
    });
  }

  function updateCompare(convertedSize) {
    var originalSize = state.file ? state.file.size : 0;
    el.compareOrig.textContent = formatBytes(originalSize);
    el.compareConv.textContent = formatBytes(convertedSize);

    var parts = [LABELS[state.format]];
    if (state.format !== 'image/png') parts.push(Math.round(state.quality * 100) + '% quality');
    parts.push(formatBytes(convertedSize));

    if (originalSize && convertedSize) {
      var change = Math.round((1 - convertedSize / originalSize) * 100);
      if (change > 0) {
        parts.push(change + '% smaller than the original');
        el.compareConvBox.classList.add('is-good');
      } else if (change < 0) {
        parts.push(Math.abs(change) + '% larger than the original');
        el.compareConvBox.classList.remove('is-good');
      } else {
        parts.push('same size as the original');
        el.compareConvBox.classList.remove('is-good');
      }
    }

    if (state.format === 'image/png') {
      parts.push('PNG is lossless, so it can be larger than the original — use JPG if a portal caps the file size.');
    }

    el.resultMeta.textContent = parts.join(' · ');
  }

  /* ---------- Reset ---------- */

  function clearResult() {
    if (state.convUrl) {
      URL.revokeObjectURL(state.convUrl);
      state.convUrl = null;
    }
    el.results.hidden = true;
    el.resultMeta.textContent = '';
    el.downloadBtn.removeAttribute('href');
  }

  function reset() {
    clearResult();
    clearError();
    hideStatus();

    if (state.origUrl) URL.revokeObjectURL(state.origUrl);
    state.origUrl = null;
    state.file = null;
    state.image = null;
    state.job += 1;

    el.origPreview.removeAttribute('src');
    el.convPreview.removeAttribute('src');
    el.fileInput.value = '';
    el.fileInput.focus();
  }
})();
