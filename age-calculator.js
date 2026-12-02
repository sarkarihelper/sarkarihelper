/* =========================================================
   SarkariHelper — government exam age calculator
   Exact age as on a cut-off date, totals and an age-limit check.
   Plain ES6+, all arithmetic in UTC so daylight saving can never
   shift a birthday by a day. Nothing leaves the browser.
   ========================================================= */

(function () {
  'use strict';

  var DAY_MS = 24 * 60 * 60 * 1000;
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];

  var el = {};

  document.addEventListener('DOMContentLoaded', init);

  /* ---------- Setup ---------- */

  function init() {
    el.dobInput = document.getElementById('dobInput');
    el.asOnInput = document.getElementById('asOnInput');
    if (!el.dobInput || !el.asOnInput) return;

    el.cutoffLive = document.getElementById('cutoffLive');
    el.limitLive = document.getElementById('limitLive');
    el.eligibilityToggle = document.getElementById('eligibilityToggle');
    el.limitFields = document.getElementById('limitFields');
    el.minAgeInput = document.getElementById('minAgeInput');
    el.maxAgeInput = document.getElementById('maxAgeInput');
    el.maxPresets = Array.prototype.slice.call(document.querySelectorAll('#maxPresets .preset'));
    el.datePresets = Array.prototype.slice.call(document.querySelectorAll('.preset[data-date]'));
    el.errorBox = document.getElementById('errorBox');
    el.results = document.getElementById('results');
    el.ageText = document.getElementById('ageText');
    el.ageSubText = document.getElementById('ageSubText');
    el.totalMonths = document.getElementById('totalMonths');
    el.totalWeeks = document.getElementById('totalWeeks');
    el.totalDays = document.getElementById('totalDays');
    el.completedYears = document.getElementById('completedYears');
    el.birthdayText = document.getElementById('birthdayText');
    el.verdict = document.getElementById('verdict');
    el.verdictTitle = document.getElementById('verdictTitle');
    el.verdictDetail = document.getElementById('verdictDetail');

    setDefaultCutoff();

    el.dobInput.addEventListener('input', update);
    el.dobInput.addEventListener('change', update);
    el.asOnInput.addEventListener('input', update);
    el.asOnInput.addEventListener('change', update);
    el.minAgeInput.addEventListener('input', update);
    el.maxAgeInput.addEventListener('input', update);
    el.eligibilityToggle.addEventListener('change', function () {
      el.limitFields.classList.toggle('is-disabled', !el.eligibilityToggle.checked);
      update();
    });

    el.datePresets.forEach(function (button) {
      button.addEventListener('click', function () {
        var value = button.getAttribute('data-date');
        el.asOnInput.value = value === 'today' ? todayValue() : value;
        el.datePresets.forEach(function (item) {
          item.classList.toggle('is-active', item === button);
          item.setAttribute('aria-pressed', item === button ? 'true' : 'false');
        });
        update();
      });
    });

    el.maxPresets.forEach(function (button) {
      button.addEventListener('click', function () {
        el.maxAgeInput.value = button.getAttribute('data-max');
        el.maxPresets.forEach(function (item) {
          item.classList.toggle('is-active', item === button);
          item.setAttribute('aria-pressed', item === button ? 'true' : 'false');
        });
        update();
      });
    });

    update();
  }

  function todayValue() {
    var now = new Date();
    return pad(now.getFullYear()) + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  }

  function setDefaultCutoff() {
    el.asOnInput.value = todayValue();
    el.cutoffLive.textContent = 'Today';
    var todayButton = el.datePresets.filter(function (item) {
      return item.getAttribute('data-date') === 'today';
    })[0];
    if (todayButton) todayButton.classList.add('is-active');
  }

  /* ---------- Date helpers ---------- */

  function pad(value) {
    return value < 10 ? '0' + value : '' + value;
  }

  /* Returns { y, m, d, t } where t is the UTC timestamp of that calendar day. */
  function parseDate(value) {
    if (!value || typeof value !== 'string') return null;
    var parts = value.split('-');
    if (parts.length !== 3) return null;

    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    var d = parseInt(parts[2], 10);
    if (!y || !m || !d) return null;

    var time = Date.UTC(y, m - 1, d);
    var check = new Date(time);
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
      return null;
    }
    return { y: y, m: m, d: d, t: time };
  }

  function formatDate(date) {
    return date.d + ' ' + MONTHS[date.m - 1] + ' ' + date.y;
  }

  function daysInMonth(year, month) {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  /* Completed years, months and days between two calendar dates. */
  function difference(dob, asOn) {
    var years = asOn.y - dob.y;
    var months = asOn.m - dob.m;
    var days = asOn.d - dob.d;

    if (days < 0) {
      months -= 1;
      var previousMonth = asOn.m - 1;
      var previousYear = asOn.y;
      if (previousMonth === 0) {
        previousMonth = 12;
        previousYear -= 1;
      }
      days += daysInMonth(previousYear, previousMonth);
    }

    if (months < 0) {
      years -= 1;
      months += 12;
    }

    return { years: years, months: months, days: days };
  }

  function nextBirthday(dob, asOn) {
    var candidate = birthdayInYear(dob, asOn.y);
    if (candidate.t <= asOn.t) candidate = birthdayInYear(dob, asOn.y + 1);
    return candidate;
  }

  /* 29 February birthdays fall on 28 February in a non-leap year. */
  function birthdayInYear(dob, year) {
    var day = dob.d;
    var month = dob.m;
    if (month === 2 && day === 29 && daysInMonth(year, 2) === 28) day = 28;
    var time = Date.UTC(year, month - 1, day);
    return { y: year, m: month, d: day, t: time };
  }

  /* ---------- Output ---------- */

  function showError(message) {
    el.errorBox.textContent = message;
    el.errorBox.hidden = false;
  }

  function clearError() {
    el.errorBox.textContent = '';
    el.errorBox.hidden = true;
  }

  function plural(value, word) {
    return value + ' ' + word + (value === 1 ? '' : 's');
  }

  function update() {
    clearError();

    var dob = parseDate(el.dobInput.value);
    var asOn = parseDate(el.asOnInput.value);

    el.limitLive.textContent = el.eligibilityToggle.checked
      ? (el.minAgeInput.value || '0') + ' – ' + (el.maxAgeInput.value || '0') + ' years'
      : 'Not checked';

    if (!asOn) {
      el.results.hidden = true;
      return;
    }

    el.cutoffLive.textContent = formatDate(asOn);
    el.dobInput.max = el.asOnInput.value;

    if (!dob) {
      el.results.hidden = true;
      return;
    }

    if (dob.t > asOn.t) {
      el.results.hidden = true;
      showError('The date of birth is after the cut-off date. Check both dates and try again.');
      return;
    }

    var age = difference(dob, asOn);
    var totalDays = Math.round((asOn.t - dob.t) / DAY_MS);
    var totalMonths = age.years * 12 + age.months;
    var totalWeeks = Math.floor(totalDays / 7);

    el.ageText.textContent = plural(age.years, 'Year') + ', ' + plural(age.months, 'Month') +
      ', ' + plural(age.days, 'Day');
    el.ageSubText.textContent = 'on ' + formatDate(asOn) + ' · completed years: ' + age.years;

    el.totalMonths.textContent = totalMonths.toLocaleString('en-IN');
    el.totalWeeks.textContent = totalWeeks.toLocaleString('en-IN');
    el.totalDays.textContent = totalDays.toLocaleString('en-IN');
    el.completedYears.textContent = age.years.toLocaleString('en-IN');

    var birthday = nextBirthday(dob, asOn);
    var untilBirthday = Math.round((birthday.t - asOn.t) / DAY_MS);

    if (untilBirthday === 0) {
      el.birthdayText.textContent = 'Today is your birthday — you turn ' + (age.years + 1) +
        ' and are exactly ' + plural(age.years, 'year') + ' old on the cut-off date.';
    } else {
      el.birthdayText.textContent = 'Next birthday: ' + formatDate(birthday) + ' · ' +
        plural(untilBirthday, 'day') + ' away, when you turn ' + (age.years + 1) + '.';
    }

    updateVerdict(age.years);
    el.results.hidden = false;
  }

  function updateVerdict(completedYears) {
    var minAge = parseInt(el.minAgeInput.value, 10);
    var maxAge = parseInt(el.maxAgeInput.value, 10);

    if (!el.eligibilityToggle.checked || isNaN(minAge) || isNaN(maxAge)) {
      el.verdict.hidden = true;
      el.verdict.classList.remove('is-ok', 'is-bad');
      return;
    }

    el.verdict.hidden = false;
    el.verdict.classList.remove('is-ok', 'is-bad');

    if (minAge > maxAge) {
      el.verdict.classList.add('is-bad');
      el.verdictTitle.textContent = 'Check the two limits';
      el.verdictDetail.textContent = 'The minimum age (' + minAge + ') is higher than the maximum age (' + maxAge + ').';
      return;
    }

    if (completedYears < minAge) {
      var shortBy = minAge - completedYears;
      el.verdict.classList.add('is-bad');
      el.verdictTitle.textContent = 'Not eligible — ' + plural(shortBy, 'year') + ' below the minimum';
      el.verdictDetail.textContent = 'You are ' + plural(completedYears, 'year') +
        ' old on the cut-off date, and this limit starts at ' + minAge + '.';
      return;
    }

    if (completedYears > maxAge) {
      var overBy = completedYears - maxAge;
      el.verdict.classList.add('is-bad');
      el.verdictTitle.textContent = 'Not eligible — ' + plural(overBy, 'year') + ' above the maximum';
      el.verdictDetail.textContent = 'You are ' + plural(completedYears, 'year') +
        ' old on the cut-off date, and this limit ends at ' + maxAge + '. Category relaxation may still cover this.';
      return;
    }

    el.verdict.classList.add('is-ok');
    el.verdictTitle.textContent = 'Eligible — inside the age window';
    el.verdictDetail.textContent = 'You are ' + plural(completedYears, 'year') +
      ' old on the cut-off date, within the ' + minAge + ' – ' + maxAge + ' year limit.';
  }
})();
