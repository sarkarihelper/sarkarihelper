/* =========================================================
   SarkariHelper — passport size photo maker
   Single 35 × 45 mm photo + A4 multi-copy print sheet.
   Plain ES6+ JavaScript. HTML5 Canvas only, zero uploads.
   ========================================================= */

(function () {
  'use strict';

  var MAX_FILE_BYTES = 25 * 1024 * 1024;
  var DPI = 300;

  var SHEET_W = 2480;          // A4 at 300 DPI (210 mm wide)
  var SHEET_H = 3508;          // A4 at 300 DPI (297 mm tall)
  var SHEET_MARGIN = 80;       // ~6.8 mm of clean paper around the grid, so printers don't clip
  var SHEET_GAP = 30;          // ~2.5 mm between copies, room for scissors
  var GUIDE_OFFSET = 6;        // cutting guide sits this far outside each copy

  var SOURCE_MAX = 1600;       // largest side kept from the uploaded photo before cropping
  var QUALITY_LOW = 0.05;
  var QUALITY_HIGH = 0.95;
  var FULL_QUALITY = 0.92;     // used when no KB limit is set
  var SEARCH_STEPS = 7;
  var MIN_TARGET_KB = 5;
  var MAX_TARGET_KB = 2000;
  var BORDER_PX = 2;
  var ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  var FONT_STACK = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';

  var el = {};
  var state = {
    file: null,
    image: null,
    source: null,
    sourceW: 0,
    sourceH: 0,
    fileUrl: null,
    resultUrl: null,
    width: 413,
    height: 531,
    mmName: '35 × 45 mm',
    presetName: 'Indian Passport / SSC / IBPS',
    zoom: 100,
    offsetX: 0,
    offsetY: 0,
    useStrip: false,
    name: '',
    date: '',
    border: false,
    mode: 'single',
    copies: 12,
    useLimit: true,
    targetKB: 50,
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
    el.dimLive = document.getElementById('dimLive');

    el.zoomInput = document.getElementById('zoomInput');
    el.zoomLive = document.getElementById('zoomLive');
    el.offsetXInput = document.getElementById('offsetXInput');
    el.offsetXLive = document.getElementById('offsetXLive');
    el.offsetYInput = document.getElementById('offsetYInput');
    el.offsetYLive = document.getElementById('offsetYLive');

    el.stripToggle = document.getElementById('stripToggle');
    el.stripLive = document.getElementById('stripLive');
    el.stripFields = document.getElementById('stripFields');
    el.nameInput = document.getElementById('nameInput');
    el.dateInput = document.getElementById('dateInput');

    el.borderToggle = document.getElementById('borderToggle');
    el.borderLive = document.getElementById('borderLive');

    el.modeButtons = toArray(document.querySelectorAll('.segmented [data-mode]'));
    el.modeLive = document.getElementById('modeLive');
    el.singleOptions = document.getElementById('singleOptions');
    el.sheetOptions = document.getElementById('sheetOptions');
    el.limitToggle = document.getElementById('limitToggle');
    el.targetKB = document.getElementById('targetKB');
    el.targetControl = document.getElementById('targetControl');
    el.copiesSelect = document.getElementById('copiesSelect');

    el.status = document.getElementById('status');
    el.statusText = document.getElementById('statusText');
    el.results = document.getElementById('results');
    el.stageHint = document.getElementById('stageHint');
    el.canvas = document.getElementById('outputCanvas');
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

    el.zoomInput.addEventListener('input', function () { onCropInput(); });
    el.offsetXInput.addEventListener('input', function () { onCropInput(); });
    el.offsetYInput.addEventListener('input', function () { onCropInput(); });

    el.stripToggle.addEventListener('change', function () {
      state.useStrip = el.stripToggle.checked;
      el.stripLive.textContent = state.useStrip ? 'On' : 'Off';
      el.stripFields.hidden = !state.useStrip;
      schedule();
    });

    el.nameInput.addEventListener('input', function () {
      state.name = el.nameInput.value;
      schedule();
    });

    el.dateInput.addEventListener('input', function () {
      state.date = el.dateInput.value;
      schedule();
    });

    el.borderToggle.addEventListener('change', function () {
      state.border = el.borderToggle.checked;
      el.borderLive.textContent = state.border ? 'On' : 'Off';
      schedule();
    });

    el.modeButtons.forEach(function (button) {
      button.addEventListener('click', function () { setMode(button.getAttribute('data-mode')); });
    });

    el.limitToggle.addEventListener('change', function () {
      state.useLimit = el.limitToggle.checked;
      el.targetKB.disabled = !state.useLimit;
      el.targetControl.classList.toggle('is-disabled', !state.useLimit);
      schedule();
    });

    el.targetKB.addEventListener('input', function () {
      var kb = parseInt(el.targetKB.value, 10);
      if (!isFinite(kb) || kb < MIN_TARGET_KB || kb > MAX_TARGET_KB) return;
      state.targetKB = kb;
      schedule();
    });

    el.copiesSelect.addEventListener('change', function () {
      state.copies = parseInt(el.copiesSelect.value, 10) || 12;
      schedule();
    });

    el.resetBtn.addEventListener('click', resetTool);

    if (!el.dateInput.value) el.dateInput.value = defaultDate();

    updateCropLabels();
    updateModeUi();
  }

  /* ---------- Controls ---------- */

  function applyPreset(button) {
    state.width = clamp(parseInt(button.getAttribute('data-w'), 10) || 413, 40, 3000);
    state.height = clamp(parseInt(button.getAttribute('data-h'), 10) || 531, 40, 3000);
    state.mmName = button.getAttribute('data-mm') || '35 × 45 mm';
    state.presetName = button.getAttribute('data-name') || 'Passport photo';

    el.presets.forEach(function (node) {
      node.classList.toggle('is-active', node === button);
    });

    el.presetLive.textContent = state.mmName;
    el.dimLive.textContent = state.width + ' × ' + state.height + ' px';
    schedule();
  }

  function onCropInput() {
    state.zoom = clamp(parseInt(el.zoomInput.value, 10) || 100, 100, 200);
    state.offsetX = clamp(parseInt(el.offsetXInput.value, 10) || 0, -100, 100);
    state.offsetY = clamp(parseInt(el.offsetYInput.value, 10) || 0, -100, 100);
    updateCropLabels();
    schedule();
  }

  function updateCropLabels() {
    el.zoomLive.textContent = state.zoom + '%';
    el.offsetXLive.textContent = state.offsetX === 0 ? 'Centre' : state.offsetX + '%';
    el.offsetYLive.textContent = state.offsetY === 0 ? 'Centre' : state.offsetY + '%';
  }

  function setMode(mode) {
    state.mode = mode === 'sheet' ? 'sheet' : 'single';

    el.modeButtons.forEach(function (button) {
      var active = button.getAttribute('data-mode') === state.mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    updateModeUi();
    schedule();
  }

  function updateModeUi() {
    var sheet = state.mode === 'sheet';
    el.modeLive.textContent = sheet ? 'A4 print sheet' : 'Single photo';
    el.singleOptions.hidden = sheet;
    el.sheetOptions.hidden = !sheet;
    if (el.stageHint) {
      el.stageHint.textContent = sheet
        ? 'Live preview of the full A4 sheet — print it at 100% size (no scaling).'
        : 'Live preview of the exact file you will download.';
    }
  }

  /* ---------- File handling ---------- */

  function handleFile(file) {
    clearError();

    if (ALLOWED_TYPES.indexOf(file.type) === -1) {
      showError('Please choose a JPG, PNG or WebP photo. Other formats are not supported.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      showError('This photo is larger than 25 MB. Please pick a smaller file.');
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
      state.source = prepareSource(image);
      state.sourceW = state.source.width;
      state.sourceH = state.source.height;

      state.zoom = 100;
      state.offsetX = 0;
      state.offsetY = 0;
      el.zoomInput.value = '100';
      el.offsetXInput.value = '0';
      el.offsetYInput.value = '0';
      updateCropLabels();

      render();
    };

    image.onerror = function () {
      URL.revokeObjectURL(url);
      hideStatus();
      showError('This file could not be read as an image. Try re-saving it as a JPG and upload again.');
    };

    image.src = url;
  }

  /**
   * Halves a large photo down before cropping. A phone photo at 4000 px scaled
   * to 413 px in one jump loses fine detail; a short chain of halvings keeps
   * eyes, hair and print texture crisp.
   */
  function prepareSource(image) {
    var width = image.naturalWidth || image.width;
    var height = image.naturalHeight || image.height;
    var source = image;

    while (Math.max(width, height) > SOURCE_MAX && width > 2 && height > 2) {
      width = Math.max(1, Math.round(width / 2));
      height = Math.max(1, Math.round(height / 2));

      var step = document.createElement('canvas');
      step.width = width;
      step.height = height;

      var stepCtx = step.getContext('2d');
      stepCtx.imageSmoothingEnabled = true;
      stepCtx.imageSmoothingQuality = 'high';
      stepCtx.drawImage(source, 0, 0, width, height);

      source = step;
    }

    return source;
  }

  /* ---------- Rendering ---------- */

  function schedule() {
    clearTimeout(state.timer);
    state.timer = setTimeout(render, state.mode === 'sheet' ? 380 : 160);
  }

  function render() {
    if (!state.source) return;

    var job = ++state.job;
    var built = drawOutput();
    el.results.hidden = false;

    showStatus(state.mode === 'sheet' ? 'Building your A4 sheet…' : 'Preparing your photo…');

    encodeOutput(built)
      .then(function (found) {
        if (job !== state.job) return;
        paintResult(built, found);
        hideStatus();
      })
      .catch(function () {
        if (job !== state.job) return;
        hideStatus();
        showError('Sorry, this photo could not be processed in your browser. Try a JPG or PNG file.');
      });
  }

  function drawOutput() {
    return state.mode === 'sheet' ? drawSheet(el.canvas) : drawPhoto(el.canvas);
  }

  /** The finished passport photo at the preset's exact pixels (strip and border included). */
  function drawPhoto(target) {
    var width = state.width;
    var height = state.height;
    var stripH = state.useStrip ? Math.max(24, Math.round(height * 0.13)) : 0;
    var photoH = Math.max(1, height - stripH);

    target.width = width;
    target.height = height;

    var ctx = target.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    var pixelScale = drawCropped(ctx, 0, 0, width, photoH);
    if (stripH) drawStrip(ctx, 0, photoH, width, stripH);
    if (state.border) drawBorder(ctx, 0, 0, width, height);

    return {
      kind: 'single',
      canvas: target,
      width: width,
      height: height,
      photoH: photoH,
      pixelScale: pixelScale,
      strip: !!stripH,
      border: state.border
    };
  }

  /**
   * Centre-crops the photo into the frame: it is scaled to *cover* the area (so
   * the aspect ratio never changes and faces are never stretched), then zoom and
   * the two position sliders move it inside the spare room.
   * Returns the source-to-output scale so the result line can warn about upscaling.
   */
  function drawCropped(ctx, x, y, width, height) {
    var srcW = state.sourceW;
    var srcH = state.sourceH;
    if (!srcW || !srcH) return 1;

    var cover = Math.max(width / srcW, height / srcH);
    var scale = cover * (state.zoom / 100);
    var drawW = srcW * scale;
    var drawH = srcH * scale;

    var slackX = Math.max(0, drawW - width) / 2;
    var slackY = Math.max(0, drawH - height) / 2;

    var dx = x + (width - drawW) / 2 + (state.offsetX / 100) * slackX;
    var dy = y + (height - drawH) / 2 + (state.offsetY / 100) * slackY;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(state.source, dx, dy, drawW, drawH);
    ctx.restore();

    return scale;
  }

  /** White name/date band printed inside the photo height, not on top of the face. */
  function drawStrip(ctx, x, y, width, height) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, width, height);

    ctx.fillStyle = '#dfe5ef';
    ctx.fillRect(x, y, width, 1);

    var name = (state.name || '').trim();
    var date = (state.date || '').trim();
    if (!name && !date) return;

    var pad = Math.round(width * 0.045);
    var maxWidth = Math.max(10, width - pad * 2);
    var centre = x + width / 2;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#101828';

    if (name && date) {
      var nameSize = fitFont(ctx, name, maxWidth, Math.max(9, Math.round(height * 0.35)), '700');
      ctx.fillText(name, centre, y + height * 0.33, maxWidth);

      fitFont(ctx, date, maxWidth, Math.max(8, Math.round(height * 0.27)), '400');
      ctx.fillText(date, centre, y + height * 0.73, maxWidth);
    } else {
      var only = name || date;
      fitFont(ctx, only, maxWidth, Math.max(9, Math.round(height * 0.33)), name ? '700' : '400');
      ctx.fillText(only, centre, y + height / 2, maxWidth);
    }

    return nameSize;
  }

  /** Shrinks a text style until the line fits, so long names never spill outside the strip. */
  function fitFont(ctx, text, maxWidth, size, weight) {
    var current = Math.max(7, size);

    while (current > 7) {
      ctx.font = weight + ' ' + current + 'px ' + FONT_STACK;
      if (ctx.measureText(text).width <= maxWidth) return current;
      current -= 1;
    }

    ctx.font = weight + ' 7px ' + FONT_STACK;
    return 7;
  }

  function drawBorder(ctx, x, y, width, height) {
    ctx.lineWidth = BORDER_PX;
    ctx.strokeStyle = '#000000';
    ctx.strokeRect(x + BORDER_PX / 2, y + BORDER_PX / 2, width - BORDER_PX, height - BORDER_PX);
  }

  /** A4 sheet: copies laid out in the best-fitting grid with dashed cutting guides. */
  function drawSheet(target) {
    var photo = document.createElement('canvas');
    var single = drawPhoto(photo);

    var layout = layoutSheet(state.copies, photo.width, photo.height);
    var cellW = Math.max(1, Math.round(photo.width * layout.scale));
    var cellH = Math.max(1, Math.round(photo.height * layout.scale));

    var gridW = layout.cols * cellW + (layout.cols - 1) * SHEET_GAP;
    var gridH = layout.rows * cellH + (layout.rows - 1) * SHEET_GAP;
    var startX = Math.round((SHEET_W - gridW) / 2);
    var startY = Math.round((SHEET_H - gridH) / 2);

    target.width = SHEET_W;
    target.height = SHEET_H;

    var ctx = target.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, SHEET_W, SHEET_H);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    for (var i = 0; i < state.copies; i++) {
      var col = i % layout.cols;
      var row = Math.floor(i / layout.cols);
      var x = startX + col * (cellW + SHEET_GAP);
      var y = startY + row * (cellH + SHEET_GAP);

      ctx.drawImage(photo, x, y, cellW, cellH);

      ctx.save();
      ctx.setLineDash([14, 12]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#b8c4d6';
      ctx.strokeRect(
        x - GUIDE_OFFSET + 1,
        y - GUIDE_OFFSET + 1,
        cellW + GUIDE_OFFSET * 2 - 2,
        cellH + GUIDE_OFFSET * 2 - 2
      );
      ctx.restore();
    }

    return {
      kind: 'sheet',
      canvas: target,
      width: SHEET_W,
      height: SHEET_H,
      layout: layout,
      cellW: cellW,
      cellH: cellH,
      strip: single.strip,
      border: single.border
    };
  }

  /**
   * Picks the grid that keeps the copies as large as possible. Photos keep their
   * real 35 × 45 mm size when the grid fits; only when the requested count cannot
   * fit on A4 are they scaled down together.
   */
  function layoutSheet(count, photoW, photoH) {
    var availW = SHEET_W - SHEET_MARGIN * 2;
    var availH = SHEET_H - SHEET_MARGIN * 2;
    var best = null;
    var maxCols = Math.min(count, 10);

    for (var cols = 1; cols <= maxCols; cols++) {
      var rows = Math.ceil(count / cols);
      var scaleW = (availW - (cols - 1) * SHEET_GAP) / (cols * photoW);
      var scaleH = (availH - (rows - 1) * SHEET_GAP) / (rows * photoH);
      var scale = Math.min(scaleW, scaleH, 1);
      if (scale < 0.4) continue;

      var candidate = { cols: cols, rows: rows, scale: scale };
      if (!best || isBetterLayout(candidate, best, count)) best = candidate;
    }

    if (!best) {
      var fallbackCols = Math.min(count, 3);
      best = { cols: fallbackCols, rows: Math.ceil(count / fallbackCols), scale: 0.4 };
    }

    return best;
  }

  function isBetterLayout(candidate, current, count) {
    if (candidate.scale > current.scale + 0.002) return true;
    if (current.scale > candidate.scale + 0.002) return false;

    // Same print size: prefer the grid that is filled exactly, then the wider one.
    var candidateExact = candidate.cols * candidate.rows === count;
    var currentExact = current.cols * current.rows === count;
    if (candidateExact !== currentExact) return candidateExact;

    return candidate.cols > current.cols;
  }

  /* ---------- Encoding ---------- */

  function encodeOutput(built) {
    if (built.kind === 'single' && state.useLimit) {
      return searchQuality(built.canvas, state.targetKB * 1024);
    }

    return encode(built.canvas, FULL_QUALITY).then(function (blob) {
      return { blob: blob, quality: FULL_QUALITY, oversize: false };
    });
  }

  /** Highest JPEG quality that fits targetBytes; the smallest blob if nothing fits. */
  function searchQuality(canvas, targetBytes) {
    var cache = {};

    function blobAt(q) {
      var key = q.toFixed(3);
      if (!cache[key]) cache[key] = encode(canvas, q);
      return cache[key];
    }

    return blobAt(QUALITY_HIGH)
      .then(function (highBlob) {
        if (highBlob.size <= targetBytes) {
          return { blob: highBlob, quality: QUALITY_HIGH, oversize: false };
        }
        return blobAt(QUALITY_LOW).then(function (lowBlob) {
          if (lowBlob.size > targetBytes) {
            return { blob: lowBlob, quality: QUALITY_LOW, oversize: true };
          }

          var best = { blob: lowBlob, quality: QUALITY_LOW, oversize: false };
          var low = QUALITY_LOW;
          var high = QUALITY_HIGH;
          var chain = Promise.resolve(best);

          for (var i = 0; i < SEARCH_STEPS; i++) {
            (function () {
              var mid = (low + high) / 2;
              chain = chain.then(function () {
                return blobAt(mid).then(function (blob) {
                  if (blob.size <= targetBytes) {
                    best = { blob: blob, quality: mid, oversize: false };
                    low = mid;
                  } else {
                    high = mid;
                  }
                });
              });
            })();
          }

          return chain.then(function () { return best; });
        });
      });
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

  function paintResult(built, found) {
    if (state.resultUrl) URL.revokeObjectURL(state.resultUrl);
    state.resultUrl = URL.createObjectURL(found.blob);

    el.downloadBtn.href = state.resultUrl;
    el.downloadBtn.setAttribute('download', buildFileName(built));
    el.downloadBtn.textContent = built.kind === 'sheet' ? 'Download A4 sheet (.jpg)' : 'Download photo (.jpg)';

    el.resultMeta.classList.toggle('is-warn', !!found.oversize);
    el.resultMeta.textContent = describe(built, found);
    el.results.hidden = false;
  }

  function describe(built, found) {
    var facts = [];
    var notes = [];

    if (built.kind === 'sheet') {
      facts.push('A4 sheet · ' + SHEET_W + ' × ' + SHEET_H + ' px (210 × 297 mm at 300 DPI)');
      facts.push(state.copies + ' copies · ' + built.layout.cols + ' × ' + built.layout.rows + ' grid');
      if (built.layout.scale < 0.995) {
        notes.push('Copies are printed at ' + Math.round(built.layout.scale * 100) + '% of ' + state.mmName +
          ' so all ' + state.copies + ' fit on one sheet — pick fewer copies for the exact size.');
      }
    } else {
      facts.push(built.width + ' × ' + built.height + ' px (' + state.mmName + ' at 300 DPI)');
    }

    facts.push(formatSize(found.blob.size));
    if (found.quality) facts.push('JPEG quality ' + Math.round(found.quality * 100) + '%');
    if (built.strip) facts.push('name & date strip');
    if (built.border) facts.push('thin black border');

    if (found.oversize) {
      notes.push('Still above ' + state.targetKB + ' KB at the lowest quality — turn the size limit off or choose the stamp size.');
    }

    if (built.pixelScale && built.pixelScale > 1.02) {
      notes.push('Upscaled about ' + Math.round(built.pixelScale * 100) + '% from your photo, so the print may look slightly soft.');
    }

    return facts.join(' · ') + (notes.length ? ' — ' + notes.join(' ') : '');
  }

  function buildFileName(built) {
    if (built.kind === 'sheet') {
      return 'sarkarihelper-passport-a4-' + state.copies + '-copies.jpg';
    }

    var mm = state.mmName.replace(/×/g, 'x').replace(/\s+/g, '');
    return 'sarkarihelper-passport-' + mm + '-' + state.width + 'x' + state.height + '.jpg';
  }

  /* ---------- Reset & helpers ---------- */

  function resetTool() {
    state.job++;
    state.file = null;
    state.image = null;
    state.source = null;
    state.sourceW = 0;
    state.sourceH = 0;

    if (state.fileUrl) URL.revokeObjectURL(state.fileUrl);
    if (state.resultUrl) URL.revokeObjectURL(state.resultUrl);
    state.fileUrl = null;
    state.resultUrl = null;

    el.fileInput.value = '';
    el.results.hidden = true;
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

  function defaultDate() {
    var now = new Date();
    return pad(now.getDate()) + '-' + pad(now.getMonth() + 1) + '-' + now.getFullYear();
  }

  function pad(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function clamp(value, min, max) {
    if (!isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  }

  function toArray(list) {
    return Array.prototype.slice.call(list);
  }
})();
