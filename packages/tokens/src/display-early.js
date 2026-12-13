// Run in <head>, before the page draws: the theme and the display kept on the device go on <html> at once, without the
// flash of the standard display (DECISIONS.md, 28/11/2026). A file of its own, as the CSP refuses inline scripts
// (script-src 'self'). Written by applyDisplay (display.ts), which the page calls again with the profile once signed in.
/* global document, localStorage, window */
(function () {
  var root = document.documentElement;
  var theme;
  var display = {};
  var kept;
  try {
    kept = localStorage.getItem('lg-display');
    if (kept) {
      var parsed = JSON.parse(kept);
      theme = parsed.theme;
      display = parsed.display || {};
    } else {
      // The keys of the sign-in pages before the display settings.
      if (localStorage.getItem('lg-login-dark') === 'true') theme = 'dark';
      // The former « Aa » becomes the preset of « Mode malvoyant » (LOW_VISION_PRESET in packages/contracts).
      if (localStorage.getItem('lg-login-a11y') === 'true')
        display = {
          lowVision: true,
          textSize: 150,
          contrast: 'enhanced',
          spacing: 'airy',
          underlineLinks: true,
          strongFocus: true,
          iconLabels: true,
          messages: 'persistent',
        };
    }
  } catch {
    return;
  }
  // Nothing chosen yet: what the device asks for, its dark mode and more contrast (DECISIONS.md, 04/12/2026).
  var device = function (query) {
    return !!(window.matchMedia && window.matchMedia(query).matches);
  };
  var dark = theme === 'dark' || ((theme === 'system' || !theme) && device('(prefers-color-scheme: dark)'));
  if (!kept && !display.contrast && device('(prefers-contrast: more)')) display.contrast = 'enhanced';
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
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
  // 125, 175 and 200 before 13/12/2026: the nearest of 100 to 150 % (textSizeOf in packages/contracts).
  if (typeof display.textSize === 'number') display.textSize = Math.min(150, Math.max(100, Math.round(display.textSize / 10) * 10));
  for (var key in names) {
    var value = display[key];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') root.setAttribute('data-' + names[key], String(value));
  }
})();
