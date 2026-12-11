// Scripts carried inside a standalone page (P6-H1, src/build_pages.py).
//
// A page of src/ (index.html, play.html) loads some of its data at run time
// with <script src> by a relative path: the match index and the world it
// plays, from copy/engine-worlds/. A standalone page cannot fetch them (it is
// opened from file://, or alone), so build_pages.py stores each such script
// in the page as text, in a tag
//   <script type="text/x-cm-inline" data-src="../copy/engine-worlds/new-1.js">
// which the browser does not run. The page's script loader asks this module
// first: CMInline.run(src) runs the stored text as a script (an inline script
// element runs at once when appended) and returns true; it returns false for
// a path the page does not carry, which is then fetched as usual. Only the
// scripts asked for are parsed: a world is decoded when it is played.
//
// The page's hook (one line in its loader):
//   if (window.CMInline && CMInline.run(src)) { next(); return; }
(function (root) {
  'use strict';
  const SEL = 'script[type="text/x-cm-inline"]';
  function stored(src) {
    if (typeof document === 'undefined') return null;
    for (const s of document.querySelectorAll(SEL)) if (s.dataset.src === src) return s;
    return null;
  }
  function has(src) { return !!stored(src); }
  function run(src) {
    const s = stored(src);
    if (!s) return false;
    const el = document.createElement('script');
    el.textContent = s.textContent + '\n//# sourceURL=' + src.replace(/^(\.\.\/)+/, '');
    document.head.appendChild(el);
    return true;
  }
  function list() { return typeof document === 'undefined' ? [] : [...document.querySelectorAll(SEL)].map(s => s.dataset.src); }
  const api = { has, run, list };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CMInline = api;
})(this);
