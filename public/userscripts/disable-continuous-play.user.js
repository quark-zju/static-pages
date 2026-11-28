// ==UserScript==
// @name         Disable continuous play
// @namespace    http://tampermonkey.net/
// @version      2026-11-28
// @description  Disable autoplay of the next video on Bilibili and YouTube
// @author       You
// @updateURL    https://s.0x1e31.net/userscripts/disable-continuous-play.user.js
// @downloadURL  https://s.0x1e31.net/userscripts/disable-continuous-play.user.js
// @match        https://www.bilibili.com/video/*
// @match        https://www.youtube.com/watch*
// @grant        none
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';

  function disableContinuousPlay() {
    const selector = location.hostname === 'www.bilibili.com'
      ? '.continuous-btn .switch-btn.on'
      : '.ytp-autonav-toggle-button[aria-checked="true"]';
    document.querySelector(selector)?.click();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', disableContinuousPlay, { once: true });
  } else {
    disableContinuousPlay();
  }
})();
