// Run in <head>, before the page draws: the theme and the display kept on the device go on <html> at once, without the
// flash of the standard display (DECISIONS.md, 28/11/2026). A file of its own, as the CSP refuses inline scripts
// (script-src 'self'). Written by applyDisplay (display.ts), which the page calls again with the profile once signed in.
/* global document, localStorage, window */
(function () {
  var root = document.documentElement;
  var theme;
  var display = {};
  try {
    var kept = localStorage.getItem('lg-display');
    if (kept) {
      var parsed = JSON.parse(kept);
      theme = parsed.theme;
      display = parsed.display || {};
    } else {
      // The keys of the sign-in pages before the display settings.
      if (localStorage.getItem('lg-login-dark') === 'true') theme = 'dark';
      if (localStorage.getItem('lg-login-a11y') === 'true') display = { lowVision: true };
    }
  } catch {
    return;
  }
  var dark = theme === 'dark' || (theme === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
  if (display.lowVision === true) root.setAttribute('data-a11y', 'malvoyant');
  var names = {
    textSize: 'text-size',
    contrast: 'contrast',
    spacing: 'spacing',
    font: 'font',
    underlineLinks: 'underline-links',
    strongFocus: 'strong-focus',
    iconLabels: 'icon-labels',
    messages: 'messages',
    motion: 'motion',
  };
  for (var key in names) {
    var value = display[key];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') root.setAttribute('data-' + names[key], String(value));
  }
})();
