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
   ========================================================= */

(function () {
  'use strict';

  var drops = Array.prototype.slice.call(document.querySelectorAll('.nav-drop'));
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
