/* =========================================================
   SarkariHelper — QR code generator (PNG download)
   qrcode-generator builds the module matrix; this file draws it on
   a canvas at an exact pixel size with a 4-module quiet zone, so the
   PNG stays crisp and scans from paper. Nothing is uploaded.
   ========================================================= */

(function () {
  'use strict';

  var QUIET_MODULES = 4;
  var MAX_LENGTH = 1200;

  var el = {};
  var state = {
    size: 300,
    timer: 0
  };

  document.addEventListener('DOMContentLoaded', init);

  /* ---------- Setup ---------- */

  function init() {
    el.qrText = document.getElementById('qrText');
    if (!el.qrText) return;

    el.sizeButtons = Array.prototype.slice.call(document.querySelectorAll('.segmented [data-size]'));
    el.sizeLive = document.getElementById('sizeLive');
    el.fgColor = document.getElementById('fgColor');
    el.bgColor = document.getElementById('bgColor');
    el.canvas = document.getElementById('qrCanvas');
    el.qrEmpty = document.getElementById('qrEmpty');
    el.qrMeta = document.getElementById('qrMeta');
    el.errorBox = document.getElementById('errorBox');
    el.downloadBtn = document.getElementById('downloadBtn');
    el.clearBtn = document.getElementById('clearBtn');

    el.ctx = el.canvas.getContext('2d');

    el.qrText.addEventListener('input', schedule);
    el.fgColor.addEventListener('input', schedule);
    el.bgColor.addEventListener('input', schedule);

    el.sizeButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        setSize(parseInt(button.getAttribute('data-size'), 10));
      });
    });

    el.clearBtn.addEventListener('click', function () {
      el.qrText.value = '';
      render();
      el.qrText.focus();
    });

    render();
  }

  /* ---------- Helpers ---------- */

  function showError(message) {
    el.errorBox.textContent = message;
    el.errorBox.hidden = false;
  }

  function clearError() {
    el.errorBox.textContent = '';
    el.errorBox.hidden = true;
  }

  function schedule() {
    clearTimeout(state.timer);
    state.timer = setTimeout(render, 140);
  }

  function setSize(size) {
    if (size !== 200 && size !== 300 && size !== 500) return;
    state.size = size;

    el.sizeButtons.forEach(function (button) {
      var active = parseInt(button.getAttribute('data-size'), 10) === size;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    el.sizeLive.textContent = size + ' × ' + size + ' px';
    render();
  }

  function luminance(hex) {
    var value = String(hex || '').replace('#', '');
    if (value.length === 3) {
      value = value.charAt(0) + value.charAt(0) + value.charAt(1) + value.charAt(1) + value.charAt(2) + value.charAt(2);
    }
    var r = parseInt(value.slice(0, 2), 16) / 255;
    var g = parseInt(value.slice(2, 4), 16) / 255;
    var b = parseInt(value.slice(4, 6), 16) / 255;

    function channel(c) {
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }

    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  }

  function contrastRatio(first, second) {
    var a = luminance(first) + 0.05;
    var b = luminance(second) + 0.05;
    return a > b ? a / b : b / a;
  }

  /* ---------- Rendering ---------- */

  function render() {
    clearError();

    var text = el.qrText.value.trim();
    var canvas = el.canvas;

    if (!text) {
      canvas.hidden = true;
      el.qrEmpty.hidden = false;
      el.qrMeta.textContent = '—';
      el.downloadBtn.removeAttribute('href');
      return;
    }

    if (text.length > MAX_LENGTH) {
      showError('That is ' + text.length + ' characters. A QR code holds about ' + MAX_LENGTH + ' — shorten the text.');
      return;
    }

    if (typeof window.qrcode !== 'function') {
      showError('The QR library did not load. Check your internet connection and reload the page.');
      return;
    }

    var matrix;
    try {
      var qr = window.qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      matrix = qr;
    } catch (error) {
      console.error(error);
      showError('This text cannot be encoded. Try shortening it or removing unusual characters.');
      return;
    }

    var modules = matrix.getModuleCount();
    var total = modules + QUIET_MODULES * 2;
    var cell = Math.max(2, Math.floor(state.size / total));
    var drawn = cell * total;
    var offset = Math.floor((state.size - drawn) / 2);

    var foreground = el.fgColor.value || '#000000';
    var background = el.bgColor.value || '#ffffff';

    canvas.width = state.size;
    canvas.height = state.size;
    canvas.hidden = false;
    el.qrEmpty.hidden = true;

    el.ctx.fillStyle = background;
    el.ctx.fillRect(0, 0, state.size, state.size);

    el.ctx.fillStyle = foreground;
    for (var row = 0; row < modules; row++) {
      for (var col = 0; col < modules; col++) {
        if (!matrix.isDark(row, col)) continue;
        el.ctx.fillRect(
          offset + (col + QUIET_MODULES) * cell,
          offset + (row + QUIET_MODULES) * cell,
          cell,
          cell
        );
      }
    }

    var ratio = contrastRatio(foreground, background);
    var meta = state.size + ' × ' + state.size + ' px · ' + modules + ' × ' + modules + ' modules · PNG, no watermark';
    if (ratio < 3) {
      meta += ' · low contrast — most phone scanners will fail, use a darker foreground';
      el.qrMeta.classList.add('is-warn');
    } else {
      el.qrMeta.classList.remove('is-warn');
    }
    el.qrMeta.textContent = meta;

    el.downloadBtn.href = canvas.toDataURL('image/png');
    el.downloadBtn.setAttribute('download', 'sarkarihelper-qr-' + state.size + '.png');
  }
})();
