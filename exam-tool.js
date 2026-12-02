/* =========================================================
   SarkariHelper — shared exam photo & signature engine
   Plain ES6+ JavaScript. HTML5 Canvas only, zero uploads.

   One script powers the tool on every exam guide page. It reads
   the exam's official numbers from data-* attributes on #examTool:

     data-exam="SSC"                 label used in copy
     data-slug="ssc"                 file name prefix
     data-photo-w / -h / -min / -max / -target
     data-sign-w  / -h / -min / -max / -target
     data-photo-label / data-sign-label  (optional tab names)
     data-strip="dop" | "name"       optional printed strip
     data-strip-label="Date of Photo (DOP)"
   ========================================================= */

(function () {
  'use strict';

  var MAX_FILE_BYTES = 25 * 1024 * 1024;
  var ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  var QUALITY_HIGH = 0.95;
  var QUALITY_LOW = 0.35;
  var SEARCH_STEPS = 7;

  // Signature cleanup tuning (same two-ended tone rule as signature-resize.js).
  var PAPER_CUTOFF = 195;
  var INK_CUTOFF = 130;
  var INK_DARKEN = 0.55;
  var HUE_FACTOR_MAX = 1.6;
  var PADDING_RATIO = 0.04;
  var MAX_WORK_DIM = 1600;
  var TRIM_MARGIN = 10;

  var FONT_STACK = '-apple-system, "Segoe UI", Roboto, Arial, sans-serif';
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  var root = null;
  var el = {};
  var cfg = null;
  var state = {
    mode: 'photo',
    job: 0,
    timer: 0,
    photo: emptySlot(),
    sign: emptySlot()
  };

  function emptySlot() {
    return { file: null, image: null, fileUrl: null, blob: null, resultUrl: null, width: 0, height: 0 };
  }

  document.addEventListener('DOMContentLoaded', init);

  /* ---------- Boot ---------- */

  function init() {
    root = document.getElementById('examTool');
    if (!root || root.getAttribute('data-ready') === 'true') return;

    cfg = readConfig(root);
    buildUI();
    bind();
    switchMode('photo');
    root.setAttribute('data-ready', 'true');
  }

  function readConfig(node) {
    function num(name, fallback) {
      var value = parseInt(node.getAttribute('data-' + name), 10);
      return isFinite(value) && value > 0 ? value : fallback;
    }
    function text(name, fallback) {
      var value = node.getAttribute('data-' + name);
      return value ? value.trim() : fallback;
    }

    var photoMin = num('photo-min', 20);
    var photoMax = num('photo-max', 50);
    var signMin = num('sign-min', 10);
    var signMax = num('sign-max', 20);

    return {
      exam: text('exam', 'Exam'),
      slug: text('slug', 'exam'),
      strip: text('strip', ''),
      stripLabel: text('strip-label', 'Date strip'),
      photo: {
        key: 'photo',
        label: text('photo-label', 'Photo'),
        w: num('photo-w', 100),
        h: num('photo-h', 120),
        min: Math.min(photoMin, photoMax),
        max: Math.max(photoMin, photoMax),
        target: num('photo-target', Math.round((photoMin + photoMax) / 2))
      },
      sign: {
        key: 'sign',
        label: text('sign-label', 'Signature'),
        w: num('sign-w', 140),
        h: num('sign-h', 60),
        min: Math.min(signMin, signMax),
        max: Math.max(signMin, signMax),
        target: num('sign-target', Math.round((signMin + signMax) / 2))
      }
    };
  }

  /* ---------- Markup ---------- */

  function buildUI() {
    var tabs = ''
      + '<div class="et-tabs" role="tablist" aria-label="' + 'Photo or signature resizer' + '">'
      + '<button type="button" class="et-tab is-active" role="tab" id="etTabPhoto" aria-selected="true" aria-controls="etPanel" data-mode="photo">' + 'Photo Resizer' + '</button>'
      + '<button type="button" class="et-tab" role="tab" id="etTabSign" aria-selected="false" aria-controls="etPanel" data-mode="sign">' + 'Signature Resizer' + '</button>'
      + '</div>';

    var strip = '';
    if (cfg.strip === 'dop' || cfg.strip === 'name') {
      strip = ''
        + '<div class="target-block" id="etStripBlock">'
        + '  <div class="target-head">'
        + '    <h3 id="etStripHeading">' + escapeHtml(cfg.stripLabel) + ' strip' + '</h3>'
        + '    <span class="target-live" id="etStripLive">' + 'On' + '</span>'
        + '  </div>'
        + '  <div class="check-row">'
        + '    <input id="etStripOn" type="checkbox" checked>'
        + '    <label for="etStripOn">'
        + '      <b>' + 'Print the strip below the photo' + '</b>'
        + '      <span class="hint">' + 'The strip is drawn inside the ' + cfg.photo.w + ' × ' + cfg.photo.h + ' px image, so the file size stays exactly ' + cfg.photo.w + ' × ' + cfg.photo.h + ' px ' + '.' + '</span>'
        + '    </label>'
        + '  </div>'
        + '  <div class="et-strip-fields" id="etStripFields">'
        + (cfg.strip === 'name'
          ? '    <div class="field"><label for="etName">' + 'Candidate name' + '</label>'
            + '<div class="control"><input id="etName" type="text" maxlength="34" autocomplete="name" placeholder="' + 'Your full name' + '"></div></div>'
          : '')
        + '    <div class="field"><label for="etDate">' + (cfg.strip === 'name' ? 'Date' : 'Date of photo') + '</label>'
        + '<div class="control"><input id="etDate" type="text" inputmode="numeric" maxlength="10" placeholder="DD/MM/YYYY"></div></div>'
        + '  </div>'
        + '</div>';
    }

    root.classList.add('exam-tool');
    root.innerHTML = ''
      + '<div class="card-head">'
      + '  <h2>' + escapeHtml(cfg.exam) + ' photo &amp; signature resizer' + '</h2>'
      + '  <p>' + 'Pick a tab, upload the file, download the exam-ready JPG — nothing is uploaded.' + '</p>'
      + '</div>'
      + tabs
      + '<p class="et-spec" id="etSpec"></p>'
      + '<div id="etPanel" role="tabpanel" aria-labelledby="etTabPhoto">'
      + '  <label class="dropzone" id="etDrop" for="etFile">'
      + '    <input id="etFile" type="file" accept="image/jpeg,image/png,image/webp" hidden>'
      + '    <span class="dz-icon" aria-hidden="true">↑</span>'
      + '    <span class="dz-title" id="etDzTitle">' + 'Drag &amp; drop your photo here' + '</span>'
      + '    <span class="dz-sub" id="etDzSub">' + 'or tap to browse — JPG, PNG or WebP, up to 25 MB' + '</span>'
      + '    <span class="dz-cta" id="etDzCta">' + 'Choose photo' + '</span>'
      + '  </label>'
      + '  <p class="error" id="etError" role="alert" hidden></p>'
      + strip
      + '  <p class="status" id="etStatus" role="status" aria-live="polite" hidden><span class="spinner" aria-hidden="true"></span>  <span id="etStatusText">' + 'Preparing your file…' + '</span></p>'
      + '  <div class="results" id="etResults" hidden>'
      + '    <div class="preview-grid">'
      + '      <figure class="preview">'
      + '        <div class="preview-stage"><img id="etOrig" alt="Original uploaded image"></div>'
      + '        <figcaption><span class="tag">' + 'Original' + '</span><strong id="etOrigSize">—</strong><span class="dim" id="etOrigDim"></span></figcaption>'
      + '      </figure>'
      + '      <figure class="preview preview-comp">'
      + '        <div class="preview-stage"><img id="etFinal" alt="Resized exam-ready image"></div>'
      + '        <figcaption><span class="tag tag-green">' + 'Exam-ready' + '</span><strong id="etFinalSize">—</strong><span class="dim" id="etFinalDim"></span></figcaption>'
      + '      </figure>'
      + '    </div>'
      + '    <p class="result-meta" id="etMeta"></p>'
      + '    <div class="actions">'
      + '      <a class="btn btn-primary" id="etDownload" download>' + 'Download .jpg' + '</a>'
      + '      <button class="btn btn-ghost" id="etReset" type="button">' + 'Choose another file' + '</button>'
      + '    </div>'
      + '    <p class="hint center">' + 'Saved straight to your device — nothing was sent anywhere.' + '</p>'
      + '  </div>'
      + '</div>';

    el.tabs = toArray(root.querySelectorAll('.et-tab'));
    el.spec = document.getElementById('etSpec');
    el.panel = document.getElementById('etPanel');
    el.drop = document.getElementById('etDrop');
    el.file = document.getElementById('etFile');
    el.error = document.getElementById('etError');
    el.title = document.getElementById('etDzTitle');
    el.sub = document.getElementById('etDzSub');
    el.cta = document.getElementById('etDzCta');
    el.status = document.getElementById('etStatus');
    el.statusText = document.getElementById('etStatusText');
    el.results = document.getElementById('etResults');
    el.orig = document.getElementById('etOrig');
    el.final = document.getElementById('etFinal');
    el.origSize = document.getElementById('etOrigSize');
    el.origDim = document.getElementById('etOrigDim');
    el.finalSize = document.getElementById('etFinalSize');
    el.finalDim = document.getElementById('etFinalDim');
    el.meta = document.getElementById('etMeta');
    el.download = document.getElementById('etDownload');
    el.reset = document.getElementById('etReset');

    el.stripBlock = document.getElementById('etStripBlock');
    el.stripOn = document.getElementById('etStripOn');
    el.stripFields = document.getElementById('etStripFields');
    el.stripLive = document.getElementById('etStripLive');
    el.nameInput = document.getElementById('etName');
    el.dateInput = document.getElementById('etDate');

    if (el.dateInput && !el.dateInput.value) el.dateInput.value = todayDDMMYYYY();
  }

  function bind() {
    el.tabs.forEach(function (tab) {
      tab.addEventListener('click', function () { switchMode(tab.getAttribute('data-mode')); });
    });

    el.file.addEventListener('change', function () {
      if (el.file.files && el.file.files[0]) handleFile(el.file.files[0]);
    });

    ['dragenter', 'dragover'].forEach(function (type) {
      el.drop.addEventListener(type, function (event) {
        event.preventDefault();
        el.drop.classList.add('is-drag');
      });
    });

    ['dragleave', 'dragend'].forEach(function (type) {
      el.drop.addEventListener(type, function () { el.drop.classList.remove('is-drag'); });
    });

    el.drop.addEventListener('drop', function (event) {
      event.preventDefault();
      el.drop.classList.remove('is-drag');
      var files = event.dataTransfer && event.dataTransfer.files;
      if (files && files.length) handleFile(files[0]);
    });

    window.addEventListener('dragover', function (event) { event.preventDefault(); });
    window.addEventListener('drop', function (event) { event.preventDefault(); });

    el.reset.addEventListener('click', resetSlot);

    if (el.stripOn) {
      el.stripOn.addEventListener('change', function () {
        el.stripLive.textContent = el.stripOn.checked ? 'On' : 'Off';
        el.stripFields.hidden = !el.stripOn.checked;
        schedule();
      });
      el.stripFields.hidden = false;
    }

    if (el.dateInput) el.dateInput.addEventListener('input', schedule);
    if (el.nameInput) el.nameInput.addEventListener('input', schedule);
  }

  /* ---------- Tabs ---------- */

  function switchMode(mode) {
    if (mode !== 'photo' && mode !== 'sign') return;
    state.mode = mode;

    el.tabs.forEach(function (tab) {
      var active = tab.getAttribute('data-mode') === mode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    el.panel.setAttribute('aria-labelledby', mode === 'photo' ? 'etTabPhoto' : 'etTabSign');

    var spec = cfg[mode];
    var word = mode === 'photo' ? 'photo' : 'signature';

    if (el.stripBlock) el.stripBlock.hidden = mode !== 'photo';

    el.title.textContent = mode === 'photo'
      ? 'Drag & drop your photo here'
      : 'Drag & drop your signature here';
    el.sub.textContent = 'or tap to browse — ' + spec.w + ' × ' + spec.h + ' px, ' + spec.min + '–' + spec.max + ' KB · JPG, PNG ' + 'or WebP';
    el.cta.textContent = 'Choose ' + word;
    el.file.value = '';

    el.spec.innerHTML = ''
      + '<span><b>' + escapeHtml(spec.label) + '</b> · ' + escapeHtml(cfg.exam) + '</span>'
      + '<span class="et-sep" aria-hidden="true">•</span>'
      + '<span><b>' + spec.w + ' × ' + spec.h + ' px</b></span>'
      + '<span class="et-sep" aria-hidden="true">•</span>'
      + '<span><b>' + spec.min + '–' + spec.max + ' KB</b></span>';

    el.orig.alt = 'Original ' + word + ' you uploaded';

    clearError();
    hideStatus();
    paintSlot();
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

    var mode = state.mode;
    var slot = state[mode];
    showStatus('Reading your ' + (mode === 'photo' ? 'photo' : 'signature') + '…');

    var url = URL.createObjectURL(file);
    var image = new Image();

    image.onload = function () {
      if (slot.fileUrl) URL.revokeObjectURL(slot.fileUrl);
      if (slot.resultUrl) URL.revokeObjectURL(slot.resultUrl);
      slot.file = file;
      slot.image = image;
      slot.fileUrl = url;
      slot.blob = null;
      slot.resultUrl = null;
      render();
    };

    image.onerror = function () {
      URL.revokeObjectURL(url);
      hideStatus();
      showError('This file could not be read as an image. Try re-saving it as a JPG and upload again.');
    };

    image.src = url;
  }

  function resetSlot() {
    var slot = state[state.mode];
    state.job++;
    slot.file = null;
    slot.image = null;
    slot.blob = null;
    if (slot.fileUrl) URL.revokeObjectURL(slot.fileUrl);
    if (slot.resultUrl) URL.revokeObjectURL(slot.resultUrl);
    slot.fileUrl = null;
    slot.resultUrl = null;

    el.file.value = '';
    el.results.hidden = true;
    el.orig.removeAttribute('src');
    el.final.removeAttribute('src');
    el.download.removeAttribute('href');
    clearError();
    hideStatus();
  }

  /* ---------- Rendering ---------- */

  function schedule() {
    clearTimeout(state.timer);
    state.timer = setTimeout(render, 260);
  }

  function render() {
    var mode = state.mode;
    var slot = state[mode];
    if (!slot.image) return;

    var spec = cfg[mode];
    var job = ++state.job;
    clearError();
    showStatus('Fitting your ' + (mode === 'photo' ? 'photo' : 'signature') + ' to ' + spec.w + ' × ' + spec.h + ' px' + '…');

    var work = mode === 'photo' ? buildPhoto(slot, spec) : buildSignature(slot, spec);

    work
      .then(function (result) {
        if (job !== state.job) return;
        if (slot.resultUrl) URL.revokeObjectURL(slot.resultUrl);
        slot.blob = result.blob;
        slot.resultUrl = URL.createObjectURL(result.blob);
        slot.width = spec.w;
        slot.height = spec.h;
        paintSlot(result);
        hideStatus();
      })
      .catch(function () {
        if (job !== state.job) return;
        hideStatus();
        showError('Sorry, this file could not be processed in your browser. Try a JPG or PNG photo and upload again.');
      });
  }

  /** Photo: centre-crop to cover the exact pixels, optional printed strip, then fit KB. */
  async function buildPhoto(slot, spec) {
    var width = spec.w;
    var height = spec.h;
    var stripOn = !!(el.stripOn && el.stripOn.checked);

    var canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    var band = 0;
    if (stripOn) {
      band = Math.max(11, Math.round(height * 0.21));
      if (height - band < 20) band = Math.max(0, height - 20);
    }

    drawCover(ctx, slot.image, 0, 0, width, height - band);
    if (band > 0) drawCaptionStrip(ctx, width, height - band, band);

    var result = await fitToRange(canvas, spec);
    result.band = band;
    return result;
  }

  /** Signature: flatten to white, clean the tone, trim to the ink, fit without stretching. */
  async function buildSignature(slot, spec) {
    var flat = flattenToWhite(slot.image);
    cleanSignature(flat);

    var crop = findInkBox(flat);
    var canvas = drawSignature(flat, crop, spec.w, spec.h);

    var result = await fitToRange(canvas, spec);
    result.trimmed = crop.w < flat.width || crop.h < flat.height;
    return result;
  }

  /**
   * Highest JPEG quality whose blob fits capBytes; the lowest-quality blob if
   * even that is too big. Then top the file up to the exam's minimum size with a
   * harmless JPEG comment block, because a 100 × 120 photo rarely reaches 20 KB.
   */
  async function fitToRange(canvas, spec) {
    var minBytes = spec.min * 1024;
    var maxBytes = spec.max * 1024;
    var cap = Math.min(maxBytes, Math.max(minBytes, spec.target * 1024));

    var found = await searchUnder(canvas, cap);
    var blob = found.blob;
    var padded = false;

    if (blob.size < cap) {
      var topped = await padJpeg(blob, cap);
      if (topped.size <= maxBytes) {
        blob = topped;
        padded = true;
      }
    }

    return {
      blob: blob,
      quality: found.quality,
      padded: padded,
      inRange: blob.size >= minBytes && blob.size <= maxBytes
    };
  }

  async function searchUnder(canvas, capBytes) {
    var cache = {};

    async function blobAt(q) {
      var key = q.toFixed(3);
      if (!cache[key]) cache[key] = await encode(canvas, q);
      return cache[key];
    }

    var highBlob = await blobAt(QUALITY_HIGH);
    if (highBlob.size <= capBytes) return { blob: highBlob, quality: QUALITY_HIGH };

    var lowBlob = await blobAt(QUALITY_LOW);
    if (lowBlob.size > capBytes) return { blob: lowBlob, quality: QUALITY_LOW };

    var best = { blob: lowBlob, quality: QUALITY_LOW };
    var low = QUALITY_LOW;
    var high = QUALITY_HIGH;

    for (var i = 0; i < SEARCH_STEPS; i++) {
      var mid = (low + high) / 2;
      var blob = await blobAt(mid);
      if (blob.size <= capBytes) {
        best = { blob: blob, quality: mid };
        low = mid;
      } else {
        high = mid;
      }
    }

    return best;
  }

  /**
   * Adds standard JPEG COM (comment) segments just before the end-of-image
   * marker until the file reaches minBytes. Every decoder ignores them, so the
   * picture is unchanged while the portal's minimum size is met.
   */
  async function padJpeg(blob, minBytes) {
    var buffer = new Uint8Array(await blob.arrayBuffer());
    if (buffer.length >= minBytes) return blob;

    var eoi = buffer.length - 2;
    for (var i = buffer.length - 2; i >= 0; i--) {
      if (buffer[i] === 0xFF && buffer[i + 1] === 0xD9) {
        eoi = i;
        break;
      }
    }

    var need = minBytes - buffer.length;
    var parts = [buffer.subarray(0, eoi)];

    while (need > 0) {
      var payload = Math.min(60000, Math.max(1, need - 4));
      var segment = new Uint8Array(4 + payload);
      segment[0] = 0xFF;
      segment[1] = 0xFE;
      var length = payload + 2;
      segment[2] = (length >> 8) & 0xFF;
      segment[3] = length & 0xFF;
      segment.fill(0x20, 4);
      parts.push(segment);
      need -= 4 + payload;
    }

    parts.push(buffer.subarray(eoi));
    return new Blob(parts, { type: 'image/jpeg' });
  }

  /* ---------- Drawing ---------- */

  /** Centre-crops the picture to cover the box, so faces are never squashed. */
  function drawCover(ctx, image, x, y, w, h) {
    var iw = image.naturalWidth || image.width;
    var ih = image.naturalHeight || image.height;
    if (!iw || !ih || w <= 0 || h <= 0) return;

    var targetRatio = w / h;
    var srcRatio = iw / ih;
    var sw = iw;
    var sh = ih;
    var sx = 0;
    var sy = 0;

    if (srcRatio > targetRatio) {
      sw = Math.round(ih * targetRatio);
      sx = Math.round((iw - sw) / 2);
    } else {
      sh = Math.round(iw / targetRatio);
      sy = Math.round((ih - sh) / 2);
    }

    var work = downscale(image, sx, sy, sw, sh, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(work, 0, 0, work.width, work.height, x, y, w, h);
  }

  /** Halves a large crop step by step so a 4000 px phone photo stays sharp at 100 px. */
  function downscale(source, sx, sy, sw, sh, targetW, targetH) {
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, sw);
    canvas.height = Math.max(1, sh);
    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

    var limit = Math.max(1, Math.max(targetW, targetH)) * 2;
    while (canvas.width > limit && canvas.height > limit && canvas.width > 2 && canvas.height > 2) {
      var stepW = Math.max(1, Math.round(canvas.width / 2));
      var stepH = Math.max(1, Math.round(canvas.height / 2));
      var step = document.createElement('canvas');
      step.width = stepW;
      step.height = stepH;
      var stepCtx = step.getContext('2d');
      stepCtx.imageSmoothingEnabled = true;
      stepCtx.imageSmoothingQuality = 'high';
      stepCtx.drawImage(canvas, 0, 0, stepW, stepH);
      canvas = step;
    }

    return canvas;
  }

  function drawCaptionStrip(ctx, width, bandTop, bandH) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, bandTop, width, bandH);
    ctx.fillStyle = '#c3cddd';
    ctx.fillRect(0, bandTop, width, Math.max(1, Math.round(bandH * 0.045)));

    var name = el.nameInput ? el.nameInput.value.trim() : '';
    var date = el.dateInput ? el.dateInput.value.trim() : '';
    var lines = [];

    if (cfg.strip === 'name') {
      if (name) lines.push(name);
      if (date) lines.push('Date: ' + date);
    } else if (date) {
      lines.push(date);
    }

    if (!lines.length) return;

    var count = lines.length;
    var lineH = bandH / count;
    var pad = Math.max(2, Math.round(width * 0.04));

    for (var i = 0; i < count; i++) {
      var size = Math.max(6, Math.round(lineH * 0.62));
      var cx = width / 2;
      var cy = bandTop + lineH * (i + 0.5);
      drawFittedText(ctx, lines[i], cx, cy, width - pad * 2, size);
    }
  }

  function drawFittedText(ctx, text, cx, cy, maxWidth, startSize) {
    var size = startSize;
    ctx.fillStyle = '#101828';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    while (size > 5) {
      ctx.font = '700 ' + size + 'px ' + FONT_STACK;
      if (ctx.measureText(text).width <= maxWidth) break;
      size--;
    }

    ctx.fillText(text, cx, cy);
  }

  /* ---------- Signature pipeline ---------- */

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

  function cleanSignature(canvas) {
    var ctx = canvas.getContext('2d');
    var frame;

    try {
      frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
    } catch (err) {
      return;
    }

    var data = frame.data;
    var span = PAPER_CUTOFF - INK_CUTOFF;

    for (var i = 0; i < data.length; i += 4) {
      var r = data[i];
      var g = data[i + 1];
      var b = data[i + 2];
      var luminance = 0.299 * r + 0.587 * g + 0.114 * b;

      if (luminance >= PAPER_CUTOFF) {
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
        continue;
      }

      var target;
      if (luminance <= INK_CUTOFF) {
        target = luminance * INK_DARKEN;
      } else {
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
    var cutoff = PAPER_CUTOFF;
    var minInk = Math.max(1, Math.round(Math.max(width, height) * 0.002));
    var rows = new Uint32Array(height);
    var cols = new Uint32Array(width);
    var x;
    var y;

    for (y = 0; y < height; y++) {
      var row = y * width * 4;
      for (x = 0; x < width; x++) {
        var i = row + x * 4;
        if (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2] < cutoff) {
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

    if (top === -1 || left === -1) return full;

    var boxW = right - left + 1;
    var boxH = bottom - top + 1;
    if (boxW < 4 || boxH < 4) return full;
    if (boxW >= width * 0.98 && boxH >= height * 0.98) return full;

    var margin = Math.min(TRIM_MARGIN, Math.round(Math.min(boxW, boxH) * 0.25));

    return {
      x: Math.max(0, left - margin),
      y: Math.max(0, top - margin),
      w: Math.min(width, right + margin + 1) - Math.max(0, left - margin),
      h: Math.min(height, bottom + margin + 1) - Math.max(0, top - margin)
    };
  }

  function drawSignature(source, crop, width, height) {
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
    var pad = Math.max(1, Math.round(Math.min(width, height) * PADDING_RATIO));
    var boxW = Math.max(1, width - pad * 2);
    var boxH = Math.max(1, height - pad * 2);

    var scale = Math.min(boxW / srcW, boxH / srcH);
    var drawW = Math.max(1, Math.round(srcW * scale));
    var drawH = Math.max(1, Math.round(srcH * scale));

    var work = downscale(source, crop.x, crop.y, srcW, srcH, drawW, drawH);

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

  function paintSlot(result) {
    var mode = state.mode;
    var slot = state[mode];
    var spec = cfg[mode];

    if (!slot.image || !slot.blob) {
      el.results.hidden = true;
      return;
    }

    var origW = slot.image.naturalWidth || slot.image.width;
    var origH = slot.image.naturalHeight || slot.image.height;
    var size = slot.blob.size;

    el.orig.src = slot.fileUrl;
    el.final.src = slot.resultUrl;
    el.origSize.textContent = formatSize(slot.file ? slot.file.size : 0);
    el.finalSize.textContent = formatSize(size);
    el.origDim.textContent = origW + ' × ' + origH + ' px';
    el.finalDim.textContent = spec.w + ' × ' + spec.h + ' px';

    el.final.alt = 'Final ' + spec.label.toLowerCase() + ' resized to ' + spec.w + ' × ' + spec.h + ' px';

    el.download.href = slot.resultUrl;
    el.download.setAttribute('download', buildFileName(spec));
    el.download.textContent = 'Download ' + spec.label.toLowerCase() + ' (.jpg)';

    el.meta.classList.toggle('is-warn', !result || !result.inRange);
    el.meta.textContent = result ? describe(result, spec, mode) : '';

    el.results.hidden = false;
  }

  function describe(result, spec, mode) {
    var kb = result.blob.size / 1024;
    var facts = [spec.w + ' × ' + spec.h + ' px', formatSize(result.blob.size)];

    if (result.inRange) {
      facts.push('inside the ' + spec.min + '–' + spec.max + ' KB range');
    }

    var notes = [];

    if (!result.inRange) {
      if (kb > spec.max) {
        notes.push('Still above the ' + spec.max + ' KB limit — crop tighter or use a photo with less background detail.');
      } else {
        notes.push('Below the ' + spec.min + ' KB minimum, which some portals reject — check the notification before uploading.');
      }
    }

    if (mode === 'photo') {
      notes.push('Centre-cropped to the exact exam pixels so the face is not stretched.');
      if (result.band) notes.push('The printed strip sits inside the photo, so the pixel size stays exact.');
    } else {
      notes.push('Background cleaned to white and the signature trimmed to its ink.');
      if (result.trimmed) notes.push('Scaled without stretching.');
    }

    if (result.padded) {
      notes.push('Topped up to the ' + Math.round(result.blob.size / 1024) + ' KB target with a harmless JPEG comment block — the picture is unchanged.');
    }

    if (result.quality) facts.push('quality ' + Math.round(result.quality * 100) + '%');

    return facts.join(' · ') + ' — ' + notes.join(' ');
  }

  function buildFileName(spec) {
    var name = 'sarkarihelper-' + cfg.slug + '-' + (spec === cfg.photo ? 'photo' : 'signature');
    return name + '-' + spec.w + 'x' + spec.h + '.jpg';
  }

  /* ---------- Small helpers ---------- */

  function todayDDMMYYYY() {
    var now = new Date();
    return pad2(now.getDate()) + '/' + pad2(now.getMonth() + 1) + '/' + now.getFullYear();
  }

  function pad2(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function showStatus(message) {
    el.statusText.textContent = message;
    el.status.hidden = false;
  }

  function hideStatus() {
    el.status.hidden = true;
  }

  function showError(message) {
    el.error.textContent = message;
    el.error.hidden = false;
  }

  function clearError() {
    el.error.textContent = '';
    el.error.hidden = true;
  }

  function formatSize(bytes) {
    var kb = bytes / 1024;
    if (kb >= 1024) return (kb / 1024).toFixed(2) + ' MB';
    return kb.toFixed(kb < 100 ? 1 : 0) + ' KB';
  }

  function toArray(list) {
    return Array.prototype.slice.call(list);
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // MONTHS is kept for readable date fallbacks without locale surprises.
  void MONTHS;
})();
