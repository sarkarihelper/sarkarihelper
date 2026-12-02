/* =========================================================
   SarkariHelper — Merge PDFs
   pdf-lib copies the pages of every selected PDF into one new
   document. Nothing is rasterised and nothing is uploaded.
   ========================================================= */

(function () {
  'use strict';

  const MAX_FILES = 12;
  const MAX_PAGES = 120;
  const MAX_BYTES = 80 * 1024 * 1024;

  const el = {
    dropzone: document.getElementById('dropzone'),
    fileInput: document.getElementById('fileInput'),
    errorBox: document.getElementById('errorBox'),
    fileList: document.getElementById('fileList'),
    emptyNote: document.getElementById('emptyNote'),
    mergeLive: document.getElementById('mergeLive'),
    mergeBtn: document.getElementById('mergeBtn'),
    status: document.getElementById('status'),
    statusText: document.getElementById('statusText'),
    results: document.getElementById('results'),
    resultMeta: document.getElementById('resultMeta'),
    downloadBtn: document.getElementById('downloadBtn'),
    resetBtn: document.getElementById('resetBtn')
  };

  const state = {
    items: [],
    url: null,
    busy: false
  };

  /* ---------------- helpers ---------------- */

  function formatBytes(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function newId() {
    return Math.random().toString(36).slice(2, 10);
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

  function totalPages() {
    return state.items.reduce(function (sum, item) { return sum + item.pageCount; }, 0);
  }

  /* ---------------- list ---------------- */

  function renderList() {
    el.fileList.textContent = '';
    const total = state.items.length;

    state.items.forEach(function (item, index) {
      const li = document.createElement('li');
      li.className = 'file-item';
      li.dataset.id = item.id;

      const badge = document.createElement('span');
      badge.className = 'pdf-badge';
      badge.setAttribute('aria-hidden', 'true');
      badge.textContent = 'PDF';

      const info = document.createElement('div');
      info.className = 'file-info';
      const name = document.createElement('b');
      name.className = 'file-name';
      name.textContent = item.name;
      const meta = document.createElement('span');
      meta.className = 'file-meta';
      meta.textContent = item.pageCount + (item.pageCount === 1 ? ' page' : ' pages') + ' · ' + formatBytes(item.size);
      info.append(name, meta);

      const actions = document.createElement('div');
      actions.className = 'file-actions';

      const up = document.createElement('button');
      up.type = 'button';
      up.className = 'icon-btn';
      up.dataset.act = 'up';
      up.textContent = '↑';
      up.setAttribute('aria-label', 'Move ' + item.name + ' up');
      up.disabled = index === 0;

      const down = document.createElement('button');
      down.type = 'button';
      down.className = 'icon-btn';
      down.dataset.act = 'down';
      down.textContent = '↓';
      down.setAttribute('aria-label', 'Move ' + item.name + ' down');
      down.disabled = index === total - 1;

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'icon-btn is-danger';
      remove.dataset.act = 'remove';
      remove.textContent = '✕';
      remove.setAttribute('aria-label', 'Remove ' + item.name);

      actions.append(up, down, remove);
      li.append(badge, info, actions);
      el.fileList.append(li);
    });

    const pages = totalPages();
    el.emptyNote.hidden = total > 0;
    el.mergeLive.textContent = total === 0
      ? '0 files'
      : total + (total === 1 ? ' file' : ' files') + ' · ' + pages + (pages === 1 ? ' page' : ' pages');
    el.mergeBtn.disabled = total < 1 || state.busy;
  }

  async function addFiles(fileListObj) {
    const incoming = Array.from(fileListObj || []);
    if (!incoming.length) return;
    clearError();

    if (!window.PDFLib || !window.PDFLib.PDFDocument) {
      showError('The PDF library did not load. Check your internet connection and reload the page.');
      return;
    }

    const problems = [];
    let added = 0;

    for (const file of incoming) {
      if (state.items.length >= MAX_FILES) {
        problems.push('You can merge up to ' + MAX_FILES + ' PDFs at a time.');
        break;
      }

      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      if (!isPdf) {
        problems.push('“' + file.name + '” is not a PDF.');
        continue;
      }
      if (file.size > MAX_BYTES) {
        problems.push('“' + file.name + '” is larger than 80 MB.');
        continue;
      }
      if (state.items.some(function (item) { return item.name === file.name && item.size === file.size; })) {
        problems.push('“' + file.name + '” is already in the list.');
        continue;
      }

      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const doc = await window.PDFLib.PDFDocument.load(bytes);
        const pageCount = doc.getPageCount();

        if (!pageCount) {
          problems.push('“' + file.name + '” has no pages.');
          continue;
        }
        if (totalPages() + pageCount > MAX_PAGES) {
          problems.push('The merged PDF is limited to ' + MAX_PAGES + ' pages.');
          continue;
        }

        state.items.push({
          id: newId(),
          name: file.name,
          size: file.size,
          pageCount: pageCount,
          bytes: bytes
        });
        added += 1;
      } catch (error) {
        console.error(error);
        problems.push('“' + file.name + '” is password protected or damaged, so it cannot be merged.');
      }
    }

    if (problems.length) showError(problems.slice(0, 2).join(' '));
    if (added) clearMerge();
    renderList();
  }

  /* ---------------- output ---------------- */

  function clearMerge() {
    if (state.url) {
      URL.revokeObjectURL(state.url);
      state.url = null;
    }
    el.results.hidden = true;
    el.resultMeta.textContent = '';
    el.resultMeta.classList.remove('is-warn');
    el.downloadBtn.removeAttribute('href');
  }

  function setBusy(busy) {
    state.busy = busy;
    el.mergeBtn.disabled = busy || state.items.length === 0;
    el.mergeBtn.textContent = busy ? 'Merging…' : 'Merge PDFs';
  }

  async function merge() {
    if (state.busy || !state.items.length) return;
    clearError();

    if (!window.PDFLib || !window.PDFLib.PDFDocument) {
      showError('The PDF library did not load. Check your internet connection and reload the page.');
      return;
    }

    clearMerge();
    setBusy(true);

    try {
      const out = await window.PDFLib.PDFDocument.create();
      out.setTitle('SarkariHelper merged document');
      out.setCreator('SarkariHelper — merged in the browser');
      out.setProducer('pdf-lib');

      for (let index = 0; index < state.items.length; index++) {
        const item = state.items[index];
        setStatus('Adding ' + item.name + ' (' + (index + 1) + ' of ' + state.items.length + ')…');

        const source = await window.PDFLib.PDFDocument.load(item.bytes);
        const copied = await out.copyPages(source, source.getPageIndices());
        copied.forEach(function (page) { out.addPage(page); });
      }

      setStatus('Building the merged PDF…');
      const bytes = await out.save();
      const blob = new Blob([bytes], { type: 'application/pdf' });

      state.url = URL.createObjectURL(blob);
      el.downloadBtn.href = state.url;
      el.downloadBtn.download = 'sarkarihelper-merged.pdf';

      const pages = totalPages();
      let message = state.items.length + (state.items.length === 1 ? ' file' : ' files') +
        ' · ' + pages + (pages === 1 ? ' page' : ' pages') +
        ' · ' + formatBytes(blob.size);

      const heavy = blob.size > 5 * 1024 * 1024;
      if (heavy) {
        message += ' · Many portals cap uploads at 2–5 MB — compress each PDF first, then merge again.';
      }
      el.resultMeta.textContent = message;
      el.resultMeta.classList.toggle('is-warn', heavy);
      el.results.hidden = false;

      setStatus('Done — your merged PDF is ready.');
      setTimeout(hideStatus, 2600);
    } catch (error) {
      console.error(error);
      hideStatus();
      showError('The PDFs could not be merged. Remove a file that may be damaged and try again.');
    } finally {
      setBusy(false);
    }
  }

  /* ---------------- events ---------------- */

  el.fileInput.addEventListener('change', function () {
    addFiles(el.fileInput.files);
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
    if (event.dataTransfer && event.dataTransfer.files) {
      addFiles(event.dataTransfer.files);
    }
  });

  el.fileList.addEventListener('click', function (event) {
    const button = event.target.closest('button[data-act]');
    if (!button) return;

    const row = button.closest('li[data-id]');
    if (!row) return;
    const index = state.items.findIndex(function (item) { return item.id === row.dataset.id; });
    if (index < 0) return;

    const act = button.dataset.act;

    if (act === 'remove') {
      state.items.splice(index, 1);
    } else if (act === 'up' && index > 0) {
      const previous = state.items[index - 1];
      state.items[index - 1] = state.items[index];
      state.items[index] = previous;
    } else if (act === 'down' && index < state.items.length - 1) {
      const next = state.items[index + 1];
      state.items[index + 1] = state.items[index];
      state.items[index] = next;
    } else {
      return;
    }

    clearMerge();
    renderList();
  });

  el.mergeBtn.addEventListener('click', merge);

  el.resetBtn.addEventListener('click', function () {
    state.items = [];
    clearMerge();
    clearError();
    hideStatus();
    renderList();
    el.fileInput.focus();
  });

  renderList();
})();
