/* =========================================================
   SarkariHelper — client-side image compression
   Plain ES6+ JavaScript. HTML5 Canvas only, zero uploads.
   ========================================================= */

(function () {
  'use strict';

  var MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB input limit
  var MIN_TARGET_KB = 5;
  var MAX_TARGET_KB = 2000;
  var BASE_MAX_DIM = 3000;   // cap very large photos before encoding (keeps it fast)
  var MIN_SCALE_DIM = 120;   // never shrink the long side below this
  var QUALITY_LOW = 0.05;
  var QUALITY_HIGH = 0.95;
  var SEARCH_STEPS = 7;      // binary search iterations on JPEG quality
  var ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

  var el = {};
  var state = {
    file: null,
    image: null,
    fileUrl: null,
    resultUrl: null,
    targetKB: 50,
    job: 0,
    debounceId: 0
  };

  document.addEventListener('DOMContentLoaded', init);

  /* ---------- Setup ---------- */

  function init() {
    if (!document.getElementById('fileInput')) return; // tool lives on index only

    el.dropzone = document.getElementById('dropzone');
    el.fileInput = document.getElementById('fileInput');
    el.errorBox = document.getElementById('errorBox');
    el.presets = Array.prototype.slice.call(document.querySelectorAll('.preset'));
    el.customInput = document.getElementById('customKB');
    el.targetLive = document.getElementById('targetLive');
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

    // Stop the browser from opening a dropped file if it lands outside the dropzone.
    window.addEventListener('dragover', function (event) { event.preventDefault(); });
    window.addEventListener('drop', function (event) { event.preventDefault(); });

    el.presets.forEach(function (button) {
      button.addEventListener('click', function () {
        setTarget(parseInt(button.getAttribute('data-kb'), 10));
      });
    });

    el.customInput.addEventListener('input', function () {
      var kb = parseInt(el.customInput.value, 10);
      if (!isFinite(kb) || kb < MIN_TARGET_KB || kb > MAX_TARGET_KB) return;
      setTarget(kb, { keepInput: true });
      clearTimeout(state.debounceId);
      state.debounceId = setTimeout(function () {
        if (state.image) runCompression();
      }, 450);
    });

    el.customInput.addEventListener('blur', function () {
      var kb = parseInt(el.customInput.value, 10);
      if (!isFinite(kb)) {
        setTarget(state.targetKB);
        return;
      }
      setTarget(kb);
    });

    el.customInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        el.customInput.blur();
      }
    });

    el.resetBtn.addEventListener('click', resetTool);

    setTarget(50);
  }

  /* ---------- Target size controls ---------- */

  function setTarget(kb, options) {
    options = options || {};
    kb = clamp(Math.round(kb), MIN_TARGET_KB, MAX_TARGET_KB);
    var changed = kb !== state.targetKB;
    state.targetKB = kb;

    el.targetLive.textContent = kb + ' KB';
    if (!options.keepInput) el.customInput.value = String(kb);

    el.presets.forEach(function (button) {
      var active = parseInt(button.getAttribute('data-kb'), 10) === kb;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    if (changed && state.image) runCompression();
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

    showStatus('Reading image…');

    var url = URL.createObjectURL(file);
    var image = new Image();

    image.onload = function () {
      if (state.fileUrl) URL.revokeObjectURL(state.fileUrl);
      state.file = file;
      state.image = image;
      state.fileUrl = url;
      runCompression();
    };

    image.onerror = function () {
      URL.revokeObjectURL(url);
      hideStatus();
      showError('This file could not be read as an image. Try re-saving it as a JPG and upload again.');
    };

    image.src = url;
  }

  /* ---------- Compression pipeline ---------- */

  function runCompression() {
    if (!state.image) return;

    var job = ++state.job;
    var targetBytes = state.targetKB * 1024;
    showStatus('Compressing to under ' + state.targetKB + ' KB…');

    compressImage(state.image, targetBytes)
      .then(function (result) {
        if (job !== state.job) return; // a newer run replaced this one
        renderResult(result);
        hideStatus();
      })
      .catch(function () {
        if (job !== state.job) return;
        hideStatus();
        showError('Sorry, this image could not be compressed in your browser. Try a smaller JPG file.');
      });
  }

  /**
   * Returns the highest-quality JPEG under targetBytes, downscaling the image
   * step by step when even the lowest quality is still too large.
   */
  async function compressImage(image, targetBytes) {
    var naturalW = image.naturalWidth || image.width;
    var naturalH = image.naturalHeight || image.height;
    var longSide = Math.max(naturalW, naturalH);
    var scale = Math.min(1, BASE_MAX_DIM / longSide);
    var smallest = null;

    for (var attempt = 0; attempt < 14; attempt++) {
      var width = Math.max(1, Math.round(naturalW * scale));
      var height = Math.max(1, Math.round(naturalH * scale));
      var canvas = drawToCanvas(image, width, height);
      var found = await searchQuality(canvas, targetBytes);

      var candidate = {
        blob: found.blob,
        quality: found.quality,
        width: width,
        height: height,
        downscaled: attempt > 0
      };

      if (!smallest || candidate.blob.size < smallest.blob.size) smallest = candidate;
      if (candidate.blob.size <= targetBytes) return candidate;

      scale *= 0.85;
      if (Math.max(naturalW * scale, naturalH * scale) < MIN_SCALE_DIM) break;
    }

    smallest.oversize = true;
    return smallest;
  }

  /**
   * Binary search on JPEG quality. Returns the best blob that fits the target,
   * or the smallest possible blob if nothing fits.
   */
  async function searchQuality(canvas, targetBytes) {
    var cache = {};

    async function blobAt(quality) {
      var key = quality.toFixed(3);
      if (!cache[key]) cache[key] = await canvasToBlob(canvas, quality);
      return cache[key];
    }

    var highBlob = await blobAt(QUALITY_HIGH);
    if (highBlob.size <= targetBytes) {
      return { blob: highBlob, quality: QUALITY_HIGH };
    }

    var lowBlob = await blobAt(QUALITY_LOW);
    if (lowBlob.size > targetBytes) {
      return { blob: lowBlob, quality: QUALITY_LOW };
    }

    var best = { blob: lowBlob, quality: QUALITY_LOW };
    var low = QUALITY_LOW;
    var high = QUALITY_HIGH;

    for (var i = 0; i < SEARCH_STEPS; i++) {
      var mid = (low + high) / 2;
      var blob = await blobAt(mid);
      if (blob.size <= targetBytes) {
        best = { blob: blob, quality: mid };
        low = mid;
      } else {
        high = mid;
      }
    }

    return best;
  }

  /** White-filled canvas so transparent PNG/WebP areas become white in the JPG. */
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

  function canvasToBlob(canvas, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error('Canvas encoding failed'));
      }, 'image/jpeg', quality);
    });
  }

  /* ---------- Result rendering ---------- */

  function renderResult(result) {
    if (state.resultUrl) URL.revokeObjectURL(state.resultUrl);
    state.resultUrl = URL.createObjectURL(result.blob);

    var originalW = state.image.naturalWidth || state.image.width;
    var originalH = state.image.naturalHeight || state.image.height;

    el.origPreview.src = state.fileUrl;
    el.compPreview.src = state.resultUrl;
    el.origSize.textContent = formatSize(state.file.size);
    el.compSize.textContent = formatSize(result.blob.size);
    el.origDim.textContent = originalW + ' × ' + originalH + ' px';
    el.compDim.textContent = result.width + ' × ' + result.height + ' px';

    var savedPct = state.file.size > result.blob.size
      ? Math.round((1 - result.blob.size / state.file.size) * 100)
      : 0;

    var meta = 'Target ' + state.targetKB + ' KB · JPEG quality ' + Math.round(result.quality * 100) + '% · ' + savedPct + '% smaller than the original';

    el.resultMeta.classList.toggle('is-warn', !!result.oversize);
    el.resultMeta.textContent = result.oversize
      ? 'This image is still ' + formatSize(result.blob.size) + ' at the lowest quality and reduced size. Try a tighter crop or a smaller source photo.'
      : meta;

    el.downloadBtn.href = state.resultUrl;
    el.downloadBtn.setAttribute('download', buildFileName());

    el.results.hidden = false;
  }

  function buildFileName() {
    var base = (state.file && state.file.name ? state.file.name : 'image')
      .replace(/\.[^.]+$/, '')
      .replace(/[^\w-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'image';
    return 'sarkarihelper-' + base + '-' + state.targetKB + 'kb.jpg';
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
})();
