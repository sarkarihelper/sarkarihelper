/* =========================================================
   SarkariHelper — resize image to exact pixels (px / cm / mm)
   Plain ES6+ JavaScript. HTML5 Canvas only, zero uploads.
   ========================================================= */

(function () {
  'use strict';

  var MAX_FILE_BYTES = 25 * 1024 * 1024;
  var DPI = 300;               // 1 inch = 2.54 cm = 25.4 mm = 300 px
  var MIN_DIM = 10;
  var MAX_DIM = 5000;
  var MIN_TARGET_KB = 5;
  var MAX_TARGET_KB = 2000;
  var QUALITY_LOW = 0.05;
  var QUALITY_HIGH = 0.95;
  var FULL_QUALITY = 0.92;     // used when the KB limit is switched off
  var SEARCH_STEPS = 7;
  var ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

  var el = {};
  var state = {
    file: null,
    image: null,
    fileUrl: null,
    resultUrl: null,
    unit: 'px',
    width: 413,
    height: 531,
    ratio: 413 / 531,
    keepRatio: false,
    useLimit: true,
    targetKB: 50,
    format: 'jpeg',
    presetName: 'Passport photo',
    job: 0,
    timer: 0
  };

  document.addEventListener('DOMContentLoaded', init);

  /* ---------- Setup ---------- */

  function init() {
    if (!document.getElementById('fileInput')) return;

    el.dropzone = document.getElementById('dropzone');
    el.fileInput = document.getElementById('fileInput');
    el.errorBox = document.getElementById('errorBox');
    el.presets = toArray(document.querySelectorAll('.preset-card'));
    el.presetLive = document.getElementById('presetLive');
    el.unitButtons = toArray(document.querySelectorAll('.segmented [data-unit]'));
    el.widthInput = document.getElementById('widthInput');
    el.heightInput = document.getElementById('heightInput');
    el.suffixes = toArray(document.querySelectorAll('.unit-suffix'));
    el.dimLive = document.getElementById('dimLive');
    el.aspectToggle = document.getElementById('aspectToggle');
    el.limitToggle = document.getElementById('limitToggle');
    el.targetControl = document.getElementById('targetControl');
    el.targetInput = document.getElementById('targetKB');
    el.formatSelect = document.getElementById('formatSelect');
    el.outputLive = document.getElementById('outputLive');
    el.status = document.getElementById('status');
    el.statusText = document.getElementById('statusText');
    el.results = document.getElementById('results');
    el.origPreview = document.getElementById('origPreview');
    el.compPreview = document.getElementById('compPreview');
    el.origSize = document.getElementById('origSize');
    el.compSize = document.getElementById('compSize');
    el.origDim = document.getElementById('origDim');
    el.compDim = document.getElementById('compDim');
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

    // Stop the browser from opening a file dropped outside the dropzone.
    window.addEventListener('dragover', function (event) { event.preventDefault(); });
    window.addEventListener('drop', function (event) { event.preventDefault(); });

    el.presets.forEach(function (button) {
      button.addEventListener('click', function () { applyPreset(button); });
    });

    el.unitButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        setUnit(button.getAttribute('data-unit'));
      });
    });

    el.widthInput.addEventListener('input', function () { onDimensionInput('width'); });
    el.heightInput.addEventListener('input', function () { onDimensionInput('height'); });

    el.aspectToggle.addEventListener('change', function () {
      state.keepRatio = el.aspectToggle.checked;
      if (state.keepRatio) state.ratio = state.width / state.height;
      el.dimLive.textContent = state.width + ' × ' + state.height + ' px';
    });

    el.limitToggle.addEventListener('change', function () {
      state.useLimit = el.limitToggle.checked;
      el.targetInput.disabled = !state.useLimit;
      el.targetControl.classList.toggle('is-disabled', !state.useLimit);
      updateOutputLive();
      schedule();
    });

    el.targetInput.addEventListener('input', function () {
      var kb = parseInt(el.targetInput.value, 10);
      if (!isFinite(kb) || kb < MIN_TARGET_KB || kb > MAX_TARGET_KB) return;
      state.targetKB = kb;
      updateOutputLive();
      schedule();
    });

    el.formatSelect.addEventListener('change', function () {
      state.format = el.formatSelect.value === 'png' ? 'png' : 'jpeg';
      updateOutputLive();
      schedule();
    });

    el.resetBtn.addEventListener('click', resetTool);

    setUnit('px');
    updateOutputLive();
  }

  /* ---------- Units ---------- */

  function setUnit(unit) {
    if (unit !== 'px' && unit !== 'cm' && unit !== 'mm') return;
    state.unit = unit;

    el.unitButtons.forEach(function (button) {
      var active = button.getAttribute('data-unit') === unit;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    el.suffixes.forEach(function (node) { node.textContent = unit; });

    var step = unit === 'px' ? '1' : '0.01';
    el.widthInput.step = step;
    el.heightInput.step = step;

    syncInputs();
  }

  function syncInputs() {
    el.widthInput.value = formatDimension(state.width, state.unit);
    el.heightInput.value = formatDimension(state.height, state.unit);
    el.dimLive.textContent = state.width + ' × ' + state.height + ' px';
  }

  function formatDimension(px, unit) {
    if (unit === 'px') return String(px);
    var value = unit === 'cm' ? (px / DPI) * 2.54 : (px / DPI) * 25.4;
    return String(parseFloat(value.toFixed(2)));
  }

  function toPixels(value, unit) {
    if (unit === 'cm') return (value / 2.54) * DPI;
    if (unit === 'mm') return (value / 25.4) * DPI;
    return value;
  }

  /* ---------- Dimension inputs ---------- */

  function onDimensionInput(which) {
    var field = which === 'width' ? el.widthInput : el.heightInput;
    var typed = parseFloat(field.value);
    if (!isFinite(typed) || typed <= 0) return;

    var px = clamp(Math.round(toPixels(typed, state.unit)), MIN_DIM, MAX_DIM);

    if (which === 'width') {
      state.width = px;
      if (state.keepRatio) {
        state.height = clamp(Math.round(px / state.ratio), MIN_DIM, MAX_DIM);
        el.heightInput.value = formatDimension(state.height, state.unit);
      }
    } else {
      state.height = px;
      if (state.keepRatio) {
        state.width = clamp(Math.round(px * state.ratio), MIN_DIM, MAX_DIM);
        el.widthInput.value = formatDimension(state.width, state.unit);
      }
    }

    if (!state.keepRatio) state.ratio = state.width / state.height;

    markCustom();
    el.dimLive.textContent = state.width + ' × ' + state.height + ' px';
    schedule();
  }

  function markCustom() {
    state.presetName = 'Custom size';
    el.presetLive.textContent = state.presetName;
    el.presets.forEach(function (button) { button.classList.remove('is-active'); });
  }

  function applyPreset(button) {
    state.width = clamp(parseInt(button.getAttribute('data-w'), 10), MIN_DIM, MAX_DIM);
    state.height = clamp(parseInt(button.getAttribute('data-h'), 10), MIN_DIM, MAX_DIM);
    state.ratio = state.width / state.height;
    state.keepRatio = false;
    el.aspectToggle.checked = false;
    state.presetName = button.getAttribute('data-name') || 'Exam preset';
    el.presetLive.textContent = state.presetName;

    el.presets.forEach(function (node) {
      node.classList.toggle('is-active', node === button);
    });

    setUnit('px');
    schedule();
  }

  function updateOutputLive() {
    var format = state.format === 'png' ? 'PNG' : 'JPG';
    var size = state.useLimit ? state.targetKB + ' KB' : 'full quality';
    el.outputLive.textContent = format + ' · ' + size;
  }

  /* ---------- File handling ---------- */

  function handleFile(file) {
    clearError();

    if (ALLOWED_TYPES.indexOf(file.type) === -1) {
      showError('Please choose a JPG, PNG or WebP image. Other formats are not supported.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      showError('This image is larger than 25 MB. Please pick a smaller file.');
      return;
    }

    showStatus('Reading photo…');

    var url = URL.createObjectURL(file);
    var image = new Image();

    image.onload = function () {
      if (state.fileUrl) URL.revokeObjectURL(state.fileUrl);
      state.file = file;
      state.image = image;
      state.fileUrl = url;
      render();
    };

    image.onerror = function () {
      URL.revokeObjectURL(url);
      hideStatus();
      showError('This file could not be read as an image. Try re-saving it as a JPG and upload again.');
    };

    image.src = url;
  }

  /* ---------- Rendering ---------- */

  function schedule() {
    clearTimeout(state.timer);
    state.timer = setTimeout(render, 320);
  }

  function render() {
    if (!state.image) return;

    var job = ++state.job;
    showStatus('Resizing to ' + state.width + ' × ' + state.height + ' px…');
    clearError();

    buildResult()
      .then(function (result) {
        if (job !== state.job) return;
        paint(result);
        hideStatus();
      })
      .catch(function () {
        if (job !== state.job) return;
        hideStatus();
        showError('Sorry, this image could not be resized in your browser. Try a JPG or PNG file.');
      });
  }

  async function buildResult() {
    var width = state.width;
    var height = state.height;
    var canvas = drawToCanvas(state.image, width, height);
    var blob;
    var quality = null;
    var oversize = false;

    if (state.format === 'png') {
      blob = await encode(canvas, 'image/png');
      oversize = state.useLimit && blob.size > state.targetKB * 1024;
    } else if (state.useLimit) {
      var found = await searchQuality(canvas, state.targetKB * 1024);
      blob = found.blob;
      quality = found.quality;
      oversize = found.oversize;
    } else {
      blob = await encode(canvas, 'image/jpeg', FULL_QUALITY);
      quality = FULL_QUALITY;
    }

    return { blob: blob, width: width, height: height, quality: quality, oversize: oversize };
  }

  /** Highest JPEG quality that fits targetBytes; the lowest-quality blob if nothing fits. */
  async function searchQuality(canvas, targetBytes) {
    var cache = {};

    async function blobAt(q) {
      var key = q.toFixed(3);
      if (!cache[key]) cache[key] = await encode(canvas, 'image/jpeg', q);
      return cache[key];
    }

    var highBlob = await blobAt(QUALITY_HIGH);
    if (highBlob.size <= targetBytes) return { blob: highBlob, quality: QUALITY_HIGH, oversize: false };

    var lowBlob = await blobAt(QUALITY_LOW);
    if (lowBlob.size > targetBytes) return { blob: lowBlob, quality: QUALITY_LOW, oversize: true };

    var best = { blob: lowBlob, quality: QUALITY_LOW, oversize: false };
    var low = QUALITY_LOW;
    var high = QUALITY_HIGH;

    for (var i = 0; i < SEARCH_STEPS; i++) {
      var mid = (low + high) / 2;
      var blob = await blobAt(mid);
      if (blob.size <= targetBytes) {
        best = { blob: blob, quality: mid, oversize: false };
        low = mid;
      } else {
        high = mid;
      }
    }

    return best;
  }

  function drawToCanvas(image, width, height) {
    var canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, width, height);

    return canvas;
  }

  function encode(canvas, type, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error('Canvas encoding failed'));
      }, type, quality);
    });
  }

  /* ---------- Result box ---------- */

  function paint(result) {
    if (state.resultUrl) URL.revokeObjectURL(state.resultUrl);
    state.resultUrl = URL.createObjectURL(result.blob);

    var origW = state.image.naturalWidth || state.image.width;
    var origH = state.image.naturalHeight || state.image.height;
    var ext = state.format === 'png' ? 'png' : 'jpg';

    el.origPreview.src = state.fileUrl;
    el.compPreview.src = state.resultUrl;
    el.origSize.textContent = formatSize(state.file.size);
    el.compSize.textContent = formatSize(result.blob.size);
    el.origDim.textContent = origW + ' × ' + origH + ' px';
    el.compDim.textContent = result.width + ' × ' + result.height + ' px';

    el.downloadBtn.href = state.resultUrl;
    el.downloadBtn.setAttribute('download', buildFileName(ext));
    el.downloadBtn.textContent = 'Download image (.' + ext + ')';

    el.resultMeta.classList.toggle('is-warn', !!result.oversize);
    el.resultMeta.textContent = describe(result, origW, origH);

    el.results.hidden = false;
  }

  function describe(result, origW, origH) {
    var cmW = ((result.width / DPI) * 2.54).toFixed(2);
    var cmH = ((result.height / DPI) * 2.54).toFixed(2);
    var facts = [result.width + ' × ' + result.height + ' px (' + cmW + ' × ' + cmH + ' cm at 300 DPI)'];

    if (result.quality) facts.push('JPEG quality ' + Math.round(result.quality * 100) + '%');
    facts.push(formatSize(result.blob.size));

    var notes = [];

    if (result.oversize) {
      notes.push(state.format === 'png'
        ? 'PNG cannot be squeezed below ' + state.targetKB + ' KB by quality — switch the format to JPG.'
        : 'Still above ' + state.targetKB + ' KB at the lowest quality — reduce the width and height or raise the KB limit.');
    }
    if (result.width > origW || result.height > origH) {
      notes.push('Upscaled from ' + origW + ' × ' + origH + ' px, so fine detail may look soft.');
    }
    if (Math.abs((result.width / result.height) / (origW / origH) - 1) > 0.03) {
      notes.push('The shape differs from your photo — tick "Maintain aspect ratio" to avoid stretched faces.');
    }

    return facts.join(' · ') + (notes.length ? ' — ' + notes.join(' ') : '');
  }

  function buildFileName(ext) {
    var base = (state.file && state.file.name ? state.file.name : 'photo')
      .replace(/\.[^.]+$/, '')
      .replace(/[^\w-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'photo';
    return 'sarkarihelper-' + base + '-' + state.width + 'x' + state.height + '.' + ext;
  }

  /* ---------- Reset & helpers ---------- */

  function resetTool() {
    state.job++;
    state.file = null;
    state.image = null;
    if (state.fileUrl) URL.revokeObjectURL(state.fileUrl);
    if (state.resultUrl) URL.revokeObjectURL(state.resultUrl);
    state.fileUrl = null;
    state.resultUrl = null;

    el.fileInput.value = '';
    el.results.hidden = true;
    el.origPreview.removeAttribute('src');
    el.compPreview.removeAttribute('src');
    el.downloadBtn.removeAttribute('href');
    hideStatus();
    clearError();
  }

  function showStatus(message) {
    el.statusText.textContent = message;
    el.status.hidden = false;
  }

  function hideStatus() {
    el.status.hidden = true;
  }

  function showError(message) {
    el.errorBox.textContent = message;
    el.errorBox.hidden = false;
  }

  function clearError() {
    el.errorBox.textContent = '';
    el.errorBox.hidden = true;
  }

  function formatSize(bytes) {
    var kb = bytes / 1024;
    if (kb >= 1024) return (kb / 1024).toFixed(2) + ' MB';
    return kb.toFixed(kb < 100 ? 1 : 0) + ' KB';
  }

  function clamp(value, min, max) {
    if (!isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  }

  function toArray(list) {
    return Array.prototype.slice.call(list);
  }
})();
