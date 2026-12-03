/* =========================================================
   SarkariHelper — shared header navigation
   Plain ES6+ JavaScript, no dependencies.

   Native <details>/<summary> still opens and closes each menu,
   so clicking the same button twice toggles it shut. This script
   adds the missing rules:
     1. Opening one header dropdown closes the others.
     2. A click anywhere outside the open dropdown closes it.
     3. The Escape key closes it (and returns focus to its button).
     4. Choosing a menu item also closes the menu.
     5. The current page is highlighted in exactly one top-level
        nav item (Home, a tool group, Guides, About or Contact).
   ========================================================= */

(function () {
  'use strict';

  var drops = Array.prototype.slice.call(document.querySelectorAll('.nav-drop'));
  var nav = document.querySelector('.site-nav');

  /* ---------- 5 — current page highlight ---------- */

  /* Cloudflare Pages serves /about.html as /about, and the home page as /,
     so the URL and the nav links are compared without a trailing slash or
     the .html extension. "resize-image.html#tool?x=1" -> "resize-image";
     "/upsc-photo-signature-size/" -> "upsc-photo-signature-size";
     "/" or "/index.html" -> "index". */
  function pageKey(value) {
    var path = String(value || '').split('#')[0].split('?')[0];
    path = path.replace(/\/+$/, '');
    path = path.substring(path.lastIndexOf('/') + 1);
    path = path.replace(/\.html$/i, '');
    return (path || 'index').toLowerCase();
  }

  function markActive() {
    if (!nav) return;

    var currentPage = pageKey(window.location.pathname);

    var items = Array.prototype.slice.call(nav.children).filter(function (node) {
      return node.tagName === 'A' || node.tagName === 'DETAILS';
    });
    if (!items.length) return;

    var activeItem = null;

    /* Real links win first, so the home page highlights "Home" even though
       the Image Tools menu also points at index.html#tool. */
    items.forEach(function (item) {
      if (activeItem || item.tagName !== 'A') return;
      if (pageKey(item.getAttribute('href')) === currentPage) activeItem = item;
    });

    /* Articles are not listed in the header; they belong to "Guides". */
    if (!activeItem && /^blog-/.test(currentPage)) {
      items.forEach(function (item) {
        if (activeItem || item.tagName !== 'A') return;
        if (pageKey(item.getAttribute('href')) === 'blog') activeItem = item;
      });
    }

    /* Otherwise the page belongs to a dropdown that lists it. */
    if (!activeItem) {
      items.forEach(function (item) {
        if (activeItem || item.tagName !== 'DETAILS') return;
        var links = item.querySelectorAll('.nav-menu a');
        for (var i = 0; i < links.length; i += 1) {
          if (pageKey(links[i].getAttribute('href')) === currentPage) {
            activeItem = item;
            return;
          }
        }
      });
    }

    /* Clear any previous state, then set the single winner. */
    items.forEach(function (item) {
      item.classList.remove('is-current', 'is-active');
      if (item.tagName === 'DETAILS') {
        var summary = item.querySelector('summary');
        if (summary) {
          summary.removeAttribute('aria-current');
          summary.classList.remove('is-active');
        }
      } else {
        item.removeAttribute('aria-current');
      }
    });

    if (activeItem) {
      activeItem.classList.add('is-active');
      if (activeItem.tagName === 'A') {
        activeItem.setAttribute('aria-current', 'page');
      } else {
        activeItem.classList.add('is-current');
        var top = activeItem.querySelector('summary');
        if (top) top.setAttribute('aria-current', 'true');
      }
    }

    /* Keep the matching entry inside the open menu in step with the page. */
    nav.querySelectorAll('.nav-menu a').forEach(function (link) {
      link.classList.remove('is-active');
      link.removeAttribute('aria-current');
      if (pageKey(link.getAttribute('href')) === currentPage) {
        link.classList.add('is-active');
        link.setAttribute('aria-current', 'page');
      }
    });
  }

  markActive();
  window.addEventListener('pageshow', markActive); // back/forward cache

  if (!drops.length) return;

  /* Close every dropdown except the one passed in (or all of them). */
  function closeAll(except) {
    drops.forEach(function (drop) {
      if (drop !== except && drop.open) drop.open = false;
    });
  }

  /* 1 — only one dropdown open at a time.
     The other menus are closed synchronously, before <details> applies its own
     toggle, so rapid clicks can never leave two menus open. */
  drops.forEach(function (drop) {
    var summary = drop.querySelector('summary');
    if (!summary) return;
    summary.addEventListener('click', function () {
      if (!drop.open) closeAll(drop); // this click is about to open it
    });
  });

  /* 2 & 4 — outside clicks close everything; menu links close their own menu. */
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || typeof target.closest !== 'function') return;

    if (target.closest('.nav-menu a')) {
      closeAll(null);
      return;
    }
    if (!target.closest('.nav-drop')) closeAll(null);
  });

  /* 3 — Escape closes the open dropdown and restores focus to its button. */
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' && event.key !== 'Esc') return;

    var open = drops.filter(function (drop) { return drop.open; });
    if (!open.length) return;

    closeAll(null);

    var summary = open[open.length - 1].querySelector('summary');
    if (summary) summary.focus();
  });
})();
