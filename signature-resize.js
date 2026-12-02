/* =========================================================
   SarkariHelper — govt exam signature resize & KB compressor
   Plain ES6+ JavaScript. HTML5 Canvas only, zero uploads.
   ========================================================= */

(function () {
  'use strict';

  var MAX_FILE_BYTES = 25 * 1024 * 1024;
  var MIN_DIM = 10;
  var MAX_DIM = 3000;
  var MIN_TARGET_KB = 5;
  var MAX_TARGET_KB = 2000;
  var QUALITY_LOW = 0.05;
  var QUALITY_HIGH = 0.95;
  var SEARCH_STEPS = 7;
  // Most Indian portals reject a signature under 10 KB just like an oversized
  // one, so a small JPEG is padded up to this floor (never above the target).
  var MIN_OUTPUT_KB = 10;
  var ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

  // Auto-clean tuning: a two-ended tone rule instead of a histogram stretch, so
  // anti-aliased stroke edges and light grey shading stay smooth.
  var PAPER_CUTOFF = 195;    // brightness above this becomes pure #ffffff paper
  var INK_CUTOFF = 130;      // brightness below this is real ink and gets darkened
  var INK_DARKEN = 0.55;     // how far real ink is pulled toward black
  var HUE_FACTOR_MAX = 1.6;  // cap on the per-channel scale so colour never blows out
  var PADDING_RATIO = 0.05;  // white margin kept around the signature in the target canvas
  var MAX_WORK_DIM = 1600;   // largest side we flatten and clean at (plenty for 400 × 200 out)
  var TRIM_MARGIN = 10;      // px of paper kept around the detected ink before fitting

  var el = {};
  var state = {
    file: null,
    image: null,
    fileUrl: null,
    resultUrl: null,
    width: 140,
    height: 60,
    targetKB: 20,
    enhance: true,
    presetName: 'SSC signature',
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
    el.widthInput = document.getElementById('widthInput');
    el.heightInput = document.getElementById('heightInput');
    el.targetInput = document.getElementById('targetKB');
    el.enhanceToggle = document.getElementById('enhanceToggle');
    el.cleanLive = document.getElementById('cleanLive');
    el.dimLive = document.getElementById('dimLive');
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

    window.addEventListener('dragover', function (event) { event.preventDefault(); });
    window.addEventListener('drop', function (event) { event.preventDefault(); });

    el.presets.forEach(function (button) {
      button.addEventListener('click', function () { applyPreset(button); });
    });

    el.widthInput.addEventListener('input', function () { onSizeInput('width'); });
    el.heightInput.addEventListener('input', function () { onSizeInput('height'); });

    el.targetInput.addEventListener('input', function () {
      var kb = parseInt(el.targetInput.value, 10);
      if (!isFinite(kb) || kb < MIN_TARGET_KB || kb > MAX_TARGET_KB) return;
      state.targetKB = kb;
      markCustom();
      schedule();
    });

    el.enhanceToggle.addEventListener('change', function () {
      state.enhance = el.enhanceToggle.checked;
      el.cleanLive.textContent = state.enhance ? 'On' : 'Off';
      schedule();
    });

    el.resetBtn.addEventListener('click', resetTool);
  }

  /* ---------- Controls ---------- */

  function onSizeInput(which) {
    var field = which === 'width' ? el.widthInput : el.heightInput;
    var typed = parseInt(field.value, 10);
    if (!isFinite(typed) || typed <= 0) return;

    var px = clamp(typed, MIN_DIM, MAX_DIM);
    if (which === 'width') state.width = px;
    else state.height = px;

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
    state.targetKB = clamp(parseInt(button.getAttribute('data-kb'), 10) || 20, MIN_TARGET_KB, MAX_TARGET_KB);
    state.presetName = button.getAttribute('data-name') || 'Exam preset';

    el.widthInput.value = String(state.width);
    el.heightInput.value = String(state.height);
    el.targetInput.value = String(state.targetKB);
    el.dimLive.textContent = state.width + ' × ' + state.height + ' px';
    el.presetLive.textContent = state.presetName;

    el.presets.forEach(function (node) {
      node.classList.toggle('is-active', node === button);
    });

    schedule();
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

    showStatus('Reading signature…');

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
    showStatus('Preparing ' + state.width + ' × ' + state.height + ' px signature…');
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
        showError('Sorry, this signature could not be processed in your browser. Try a JPG or PNG file.');
      });
  }

  async function buildResult() {
    // 1) Flatten transparency onto white paper, 2) clean the tone, 3) crop to the
    // ink, then 4) fit that crop into the target pixels.
    var flat = flattenToWhite(state.image);
    if (state.enhance) cleanSignature(flat);

    var crop = findInkBox(flat);
    var canvas = drawToCanvas(flat, crop, state.width, state.height);
    var found = await searchQuality(canvas, state.targetKB * 1024);
    var padded = await padToMinimum(found.blob, Math.min(state.targetKB, MIN_OUTPUT_KB) * 1024);

    return {
      blob: padded.blob,
      padded: padded.padded,
      quality: found.quality,
      oversize: found.oversize,
      width: state.width,
      height: state.height,
      trimmed: crop.w < flat.width || crop.h < flat.height
    };
  }

  /**
   * Step 1 — flatten transparency: the picture is painted onto a canvas that is
   * filled with solid #ffffff first, so transparent PNG pixels become clean white
   * paper instead of the black or grey the JPEG encoder would otherwise produce.
   * Large photos are halved step by step to a workable size before anything else.
   */
  function flattenToWhite(image) {
    var workW = Math.max(1, image.naturalWidth || image.width);
    var workH = Math.max(1, image.naturalHeight || image.height);
    var source = image;

    while (Math.max(workW, workH) > MAX_WORK_DIM && workW > 2 && workH > 2) {
      workW = Math.max(1, Math.round(workW / 2));
      workH = Math.max(1, Math.round(workH / 2));

      var step = document.createElement('canvas');
      step.width = workW;
      step.height = workH;

      var stepCtx = step.getContext('2d');
      stepCtx.imageSmoothingEnabled = true;
      stepCtx.imageSmoothingQuality = 'high';
      stepCtx.drawImage(source, 0, 0, workW, workH);

      source = step;
    }

    var canvas = document.createElement('canvas');
    canvas.width = workW;
    canvas.height = workH;

    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, workW, workH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, workW, workH);

    return canvas;
  }

  /**
   * Step 2 — auto-clean. Two-ended tone rule on brightness:
   *   • above 195 the paper snaps to pure #ffffff, so a greyish phone photo
   *     reads like a scanner output;
   *   • below 130 real ink is pulled toward black at full strength;
   *   • everything between is eased with a smoothstep, so anti-aliased stroke
   *     edges and light grey shading stay smooth instead of exploding into
   *     black-and-white speckles.
   * The pen's hue is kept by scaling the RGB channels rather than flattening them.
   */
  function cleanSignature(canvas) {
    var ctx = canvas.getContext('2d');
    var width = canvas.width;
    var height = canvas.height;
    var frame;

    try {
      frame = ctx.getImageData(0, 0, width, height);
    } catch (err) {
      return; // tainted canvas — nothing to clean, encode the plain resize instead
    }

    var data = frame.data;
    var span = PAPER_CUTOFF - INK_CUTOFF;

    for (var i = 0; i < data.length; i += 4) {
      var r = data[i];
      var g = data[i + 1];
      var b = data[i + 2];

      var luminance = 0.299 * r + 0.587 * g + 0.114 * b;

      // Near-white paper: one clean white pixel, no grey cast left behind.
      if (luminance >= PAPER_CUTOFF) {
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
        continue;
      }

      var target;
      if (luminance <= INK_CUTOFF) {
        // Real ink: darken it to a solid stroke.
        target = luminance * INK_DARKEN;
      } else {
        // Mid-tones: ramp smoothly from the darkened ink tone up to paper white.
        var t = (luminance - INK_CUTOFF) / span;
        t = t * t * (3 - 2 * t);
        target = luminance * INK_DARKEN * (1 - t) + 255 * t;
      }

      var factor = target / Math.max(luminance, 1);
      if (factor > HUE_FACTOR_MAX) factor = HUE_FACTOR_MAX;

      data[i] = Math.min(255, r * factor);
      data[i + 1] = Math.min(255, g * factor);
      data[i + 2] = Math.min(255, b * factor);
    }

    ctx.putImageData(frame, 0, 0);
  }

  /**
   * Step 3 — auto-trim: finds the bounding box of the ink and returns a crop with
   * a small margin, so a tall or square phone photo is fitted to the signature
   * itself instead of being shrunk to make room for empty paper.
   * Rows and columns with only a stray speck are ignored.
   */
  function findInkBox(canvas) {
    var width = canvas.width;
    var height = canvas.height;
    var full = { x: 0, y: 0, w: width, h: height };
    var frame;

    try {
      frame = canvas.getContext('2d').getImageData(0, 0, width, height);
    } catch (err) {
      return full;
    }

    var data = frame.data;
    // After cleanup the paper is pure white, so anything below the paper threshold
    // is ink. With cleanup off, only ignore close-to-white paper.
    var cutoff = state.enhance ? PAPER_CUTOFF : 235;
    var minInk = Math.max(1, Math.round(Math.max(width, height) * 0.002));
    var rows = new Uint32Array(height);
    var cols = new Uint32Array(width);
    var x;
    var y;

    for (y = 0; y < height; y++) {
      var row = y * width * 4;
      for (x = 0; x < width; x++) {
        var i = row + x * 4;
        var luminance = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        if (luminance < cutoff) {
          rows[y]++;
          cols[x]++;
        }
      }
    }

    var top = -1;
    var bottom = -1;
    var left = -1;
    var right = -1;

    for (y = 0; y < height; y++) {
      if (rows[y] < minInk) continue;
      if (top === -1) top = y;
      bottom = y;
    }
    for (x = 0; x < width; x++) {
      if (cols[x] < minInk) continue;
      if (left === -1) left = x;
      right = x;
    }

    if (top === -1 || left === -1) return full; // blank sheet — keep the whole frame

    var boxW = right - left + 1;
    var boxH = bottom - top + 1;
    if (boxW < 4 || boxH < 4) return full;

    // The ink already fills the photo: cropping would only re-sample it.
    if (boxW >= width * 0.98 && boxH >= height * 0.98) return full;

    var margin = Math.min(TRIM_MARGIN, Math.round(Math.min(boxW, boxH) * 0.25));
    var x0 = Math.max(0, left - margin);
    var y0 = Math.max(0, top - margin);
    var x1 = Math.min(width - 1, right + margin);
    var y1 = Math.min(height - 1, bottom + margin);

    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  /**
   * Pads a small JPEG up to the portal minimum by inserting one standard COM
   * (comment) segment straight after the SOI marker. The bytes stay a valid
   * JPEG — every decoder, including phone galleries, still opens it — but the
   * file lands inside the 10–20 KB window instead of being rejected as too small.
   */
  async function padToMinimum(blob, minBytes) {
    if (blob.size >= minBytes) return { blob: blob, padded: false };

    var buffer = await blob.arrayBuffer();
    var bytes = new Uint8Array(buffer);
    var payload = minBytes - bytes.length - 4; // FF FE + 2 length bytes + payload
    if (payload <= 0) return { blob: blob, padded: false };

    var segment = new Uint8Array(4 + payload);
    segment[0] = 0xff;
    segment[1] = 0xfe;
    segment[2] = ((payload + 2) >> 8) & 0xff;
    segment[3] = (payload + 2) & 0xff;
    segment.fill(0x20, 4); // spaces keep the comment readable as plain text

    var out = new Uint8Array(bytes.length + segment.length);
    out.set(bytes.subarray(0, 2), 0);
    out.set(segment, 2);
    out.set(bytes.subarray(2), 2 + segment.length);

    return { blob: new Blob([out], { type: 'image/jpeg' }), padded: true };
  }

  async function searchQuality(canvas, targetBytes) {
    var cache = {};

    async function blobAt(q) {
      var key = q.toFixed(3);
      if (!cache[key]) cache[key] = await encode(canvas, q);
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

  /**
   * Step 4 — paints the cropped signature into the exact target pixels without
   * stretching it. The crop is scaled proportionally to fit (contain) and centred
   * on pure white with a small margin, and it is halved step by step first so thin
   * ink strokes are not lost or jagged in a single giant downscale.
   */
  function drawToCanvas(source, crop, width, height) {
    var canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    var srcW = Math.max(1, crop.w);
    var srcH = Math.max(1, crop.h);

    // Work from the cropped signature only, never from the empty paper around it.
    var work = document.createElement('canvas');
    work.width = srcW;
    work.height = srcH;

    var workCtx = work.getContext('2d');
    workCtx.imageSmoothingEnabled = true;
    workCtx.imageSmoothingQuality = 'high';
    workCtx.drawImage(source, crop.x, crop.y, srcW, srcH, 0, 0, srcW, srcH);

    var pad = Math.max(1, Math.round(Math.min(width, height) * PADDING_RATIO));
    var boxW = Math.max(1, width - pad * 2);
    var boxH = Math.max(1, height - pad * 2);

    // "contain": the signature keeps its real shape and is never squashed.
    var scale = Math.min(boxW / srcW, boxH / srcH);
    var drawW = Math.max(1, Math.round(srcW * scale));
    var drawH = Math.max(1, Math.round(srcH * scale));

    // Halve the bitmap until it is within 2× of the final size: big single jumps
    // drop one-pixel strokes, small steps keep them sharp and smooth.
    while (work.width > drawW * 2 && work.height > drawH * 2 && work.width > 2 && work.height > 2) {
      var stepW = Math.max(1, Math.round(work.width / 2));
      var stepH = Math.max(1, Math.round(work.height / 2));

      var step = document.createElement('canvas');
      step.width = stepW;
      step.height = stepH;

      var stepCtx = step.getContext('2d');
      stepCtx.imageSmoothingEnabled = true;
      stepCtx.imageSmoothingQuality = 'high';
      stepCtx.drawImage(work, 0, 0, stepW, stepH);

      work = step;
    }

    ctx.drawImage(
      work,
      Math.round((width - drawW) / 2),
      Math.round((height - drawH) / 2),
      drawW,
      drawH
    );

    return canvas;
  }

  function encode(canvas, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error('Canvas encoding failed'));
      }, 'image/jpeg', quality);
    });
  }

  /* ---------- Result box ---------- */

  function paint(result) {
    if (state.resultUrl) URL.revokeObjectURL(state.resultUrl);
    state.resultUrl = URL.createObjectURL(result.blob);

    var origW = state.image.naturalWidth || state.image.width;
    var origH = state.image.naturalHeight || state.image.height;

    el.origPreview.src = state.fileUrl;
    el.compPreview.src = state.resultUrl;
    el.origSize.textContent = formatSize(state.file.size);
    el.compSize.textContent = formatSize(result.blob.size);
    el.origDim.textContent = origW + ' × ' + origH + ' px';
    el.compDim.textContent = result.width + ' × ' + result.height + ' px';

    el.downloadBtn.href = state.resultUrl;
    el.downloadBtn.setAttribute('download', buildFileName());
    el.downloadBtn.textContent = 'Download signature (.jpg)';

    el.resultMeta.classList.toggle('is-warn', !!result.oversize);
    el.resultMeta.textContent = describe(result, origW, origH);

    el.results.hidden = false;
  }

  function describe(result, origW, origH) {
    var facts = [
      result.width + ' × ' + result.height + ' px',
      formatSize(result.blob.size),
      'JPEG quality ' + Math.round(result.quality * 100) + '%',
      state.enhance ? 'background auto-cleaned' : 'cleanup off'
    ];

    if (result.trimmed) facts.push('trimmed to the signature');
    if (result.padded) facts.push('padded up to ' + MIN_OUTPUT_KB + ' KB so the portal minimum is met');

    var notes = [];

    if (result.oversize) {
      notes.push('Still above ' + state.targetKB + ' KB at the lowest quality — lower the width and height slightly.');
    }
    if (Math.abs((result.width / result.height) / (origW / origH) - 1) > 0.05) {
      notes.push('Fitted with a small white margin so the signature keeps its real shape — nothing was stretched.');
    }

    return facts.join(' · ') + (notes.length ? ' — ' + notes.join(' ') : '');
  }

  function buildFileName() {
    var base = (state.file && state.file.name ? state.file.name : 'signature')
      .replace(/\.[^.]+$/, '')
      .replace(/[^\w-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'signature';
    return 'sarkarihelper-' + base + '-' + state.width + 'x' + state.height + '-' + state.targetKB + 'kb.jpg';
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
