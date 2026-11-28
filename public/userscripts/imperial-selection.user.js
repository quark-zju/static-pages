// ==UserScript==
// @name         Imperial selection to metric
// @namespace    quark.scratch
// @version      1.0.1
// @description  Show metric lengths beside selected imperial dimensions
// @updateURL    https://s.0x1e31.net/userscripts/imperial-selection.user.js
// @downloadURL  https://s.0x1e31.net/userscripts/imperial-selection.user.js
// @match        https://homedepot.com/*
// @match        https://*.homedepot.com/*
// @match        https://amazon.com/*
// @match        https://*.amazon.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const fractions = { '¼': 1 / 4, '½': 1 / 2, '¾': 3 / 4, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8, '⅓': 1 / 3, '⅔': 2 / 3 };
  const number = '(?:\\d+\\s*[- ]\\s*\\d+\\s*\\/\\s*\\d+|\\d+\\s*[¼½¾⅛⅜⅝⅞⅓⅔]|\\d+\\s*\\/\\s*\\d+|(?:\\d+(?:\\.\\d+)?|\\.\\d+)|[¼½¾⅛⅜⅝⅞⅓⅔])';
  const unit = '(?:inches|inch|in\\.?|feet|foot|ft\\.?|yards|yard|yd\\.?|miles|mile|mi\\.?|["″\'′])';
  const part = new RegExp(`^(${number})\\s*(${unit})(?![a-z])`, 'i');
  const separator = /^\s*(?:[x×]|\bby\b)\s*/i;

  function parseNumber(text) {
    text = text.trim();
    const unicode = text.match(/^(\d+)?\s*([¼½¾⅛⅜⅝⅞⅓⅔])$/);
    if (unicode) return Number(unicode[1] || 0) + fractions[unicode[2]];
    const fraction = text.match(/^(?:(\d+)\s*[- ]\s*)?(\d+)\s*\/\s*(\d+)$/);
    if (fraction) return Number(fraction[3]) ? Number(fraction[1] || 0) + Number(fraction[2]) / Number(fraction[3]) : NaN;
    return Number(text);
  }

  function convert(text) {
    let rest = text.trim();
    const results = [];
    while (rest) {
      const match = rest.match(part);
      if (!match) return null;
      const value = parseNumber(match[1]);
      if (!Number.isFinite(value)) return null;
      const name = match[2].toLowerCase().replace(/\.$/, '');
      const factor = /^(?:in|inch|inches|"|″)$/.test(name) ? 25.4 :
        /^(?:ft|foot|feet|'|′)$/.test(name) ? 304.8 :
        /^(?:yd|yard|yards)$/.test(name) ? 914.4 : 1609344;
      const mm = value * factor;
      const [scaled, label] = mm >= 1000000 ? [mm / 1000000, 'km'] : mm >= 1000 ? [mm / 1000, 'm'] : mm >= 100 ? [mm / 10, 'cm'] : [mm, 'mm'];
      results.push(`${Number(scaled.toPrecision(5))} ${label}`);
      rest = rest.slice(match[0].length).trim();
      if (!rest) break;
      const join = rest.match(separator);
      if (!join) return null;
      rest = rest.slice(join[0].length).trim();
      if (!rest) return null;
    }
    return results.length ? results.join(' × ') : null;
  }

  if (typeof document === 'undefined') {
    if (typeof module !== 'undefined') module.exports = { convert };
    return;
  }

  const bubble = document.createElement('div');
  bubble.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;display:none';
  const shadow = bubble.attachShadow({ mode: 'closed' });
  const label = document.createElement('div');
  label.style.cssText = 'background:#202124;color:white;border-radius:6px;padding:6px 9px;box-shadow:0 2px 8px #0005;font:13px/1.4 system-ui,sans-serif;white-space:nowrap';
  shadow.append(label);
  document.documentElement.append(bubble);

  function update() {
    bubble.style.display = 'none';
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return;
    const result = convert(selection.toString());
    if (!result) return;
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    if (!rect.width && !rect.height) return;
    label.textContent = result;
    bubble.style.display = 'block';
    const width = bubble.offsetWidth, height = bubble.offsetHeight;
    bubble.style.left = `${Math.max(4, Math.min(rect.left, window.innerWidth - width - 4))}px`;
    bubble.style.top = `${Math.max(4, rect.bottom + height + 8 <= window.innerHeight ? rect.bottom + 8 : rect.top - height - 8)}px`;
  }

  let timer;
  document.addEventListener('selectionchange', () => {
    clearTimeout(timer);
    timer = setTimeout(update, 100);
  });
  window.addEventListener('scroll', update, true);
  window.addEventListener('resize', update);
})();
