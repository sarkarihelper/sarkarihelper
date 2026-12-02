/* =========================================================
   SarkariHelper — contact form (100% client-side)
   Validates the fields in the browser and turns the message
   into an email draft for the visitor's own mail app.
   No upload, no server endpoint, no stored data.
   ========================================================= */

(function () {
  'use strict';

  var SUPPORT = 'sarkarihelper.support@gmail.com';
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
  var MIN_MESSAGE = 20;

  var el = {};
  var lastDraft = '';

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    el.form = document.getElementById('contactForm');
    if (!el.form) return;

    el.name = document.getElementById('cName');
    el.email = document.getElementById('cEmail');
    el.topic = document.getElementById('cTopic');
    el.message = document.getElementById('cMessage');
    el.done = document.getElementById('contactDone');
    el.doneText = document.getElementById('contactDoneText');
    el.mailLink = document.getElementById('mailLink');
    el.copyBtn = document.getElementById('copyBtn');
    el.againBtn = document.getElementById('againBtn');

    el.form.addEventListener('submit', onSubmit);
    el.copyBtn.addEventListener('click', copyDraft);
    el.againBtn.addEventListener('click', resetForm);

    [el.name, el.email, el.message].forEach(function (field) {
      field.addEventListener('input', function () {
        setError(field, '');
        setFormError('');
      });
    });

    el.topic.addEventListener('change', function () { setFormError(''); });
  }

  /* ---------- Validation ---------- */

  function validate() {
    var firstBad = null;

    var name = el.name.value.trim();
    if (name.length < 2) {
      setError(el.name, 'Please enter your name (at least 2 characters).');
      firstBad = firstBad || el.name;
    }

    var email = el.email.value.trim();
    if (!email) {
      setError(el.email, 'Please enter your email address so we can reply.');
      firstBad = firstBad || el.email;
    } else if (!EMAIL_RE.test(email)) {
      setError(el.email, 'That email address does not look right. Check for typos.');
      firstBad = firstBad || el.email;
    }

    var message = el.message.value.trim();
    if (message.length < MIN_MESSAGE) {
      setError(el.message, 'Please add a little more detail (at least ' + MIN_MESSAGE + ' characters).');
      firstBad = firstBad || el.message;
    }

    return firstBad;
  }

  function setError(field, text) {
    var box = document.getElementById(field.id + 'Error');
    if (!box) return;
    box.textContent = text;
    box.hidden = !text;
    field.setAttribute('aria-invalid', text ? 'true' : 'false');

    var wrapper = field.closest('.field');
    if (wrapper) wrapper.classList.toggle('is-invalid', !!text);
  }

  function setFormError(text) {
    var box = document.getElementById('cFormError');
    if (!box) return;
    box.textContent = text;
    box.hidden = !text;
  }

  /* ---------- Submit ---------- */

  function onSubmit(event) {
    event.preventDefault();
    setFormError('');

    var firstBad = validate();
    if (firstBad) {
      firstBad.focus();
      return;
    }

    var values = {
      name: el.name.value.trim(),
      email: el.email.value.trim(),
      topic: el.topic.value,
      message: el.message.value.trim()
    };

    lastDraft = buildDraft(values);
    el.mailLink.setAttribute('href', buildMailto(values));

    showDone(values);
  }

  function buildMailto(values) {
    var subject = '[SarkariHelper] ' + values.topic;
    return 'mailto:' + SUPPORT +
      '?subject=' + encodeURIComponent(subject) +
      '&body=' + encodeURIComponent(lastDraft);
  }

  function buildDraft(values) {
    return [
      'Name: ' + values.name,
      'Email: ' + values.email,
      'Topic: ' + values.topic,
      '',
      values.message,
      '',
      '— Sent from the SarkariHelper contact page'
    ].join('\n');
  }

  function showDone(values) {
    el.doneText.textContent = 'Your message is ready and nothing has been sent yet. Open the draft, press Send ' +
      'in your email app, and we will reply to ' + values.email + ' within 24–48 hours on working days.';
    el.done.hidden = false;
    el.done.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.copyBtn.textContent = 'Copy message';
  }

  /* ---------- Copy & reset ---------- */

  function copyDraft() {
    if (!lastDraft) return;

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lastDraft).then(markCopied, fallbackCopy);
    } else {
      fallbackCopy();
    }
  }

  function markCopied() {
    el.copyBtn.textContent = 'Message copied ✓';
  }

  function fallbackCopy() {
    var box = document.createElement('textarea');
    box.value = lastDraft;
    box.setAttribute('readonly', '');
    box.style.position = 'fixed';
    box.style.top = '-1000px';
    document.body.appendChild(box);
    box.select();

    try {
      document.execCommand('copy');
      markCopied();
    } catch (err) {
      setFormError('Copying is blocked in this browser. Please select the text and copy it manually.');
    }

    document.body.removeChild(box);
  }

  function resetForm() {
    el.form.reset();
    lastDraft = '';
    el.mailLink.removeAttribute('href');
    el.done.hidden = true;
    [el.name, el.email, el.message].forEach(function (field) { setError(field, ''); });
    setFormError('');
    el.name.focus();
  }
})();
