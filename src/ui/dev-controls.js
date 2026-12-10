// Development controls for the match screen (P3-UI3), shown only with
// ?dev=1. The original match screen has no time slider: its controls are
// Play/Pause in the menu bar and Speed and Highlights in the Options menu
// (match controls.xml); the plan allows development controls behind a flag.
// This strip lies over the info bar's news ticker (a place the match does
// not use) and holds a time slider: dragging shows the time, letting go
// seeks there, earlier or later (engine-driver.js seek).
(function (root) {
  'use strict';

  const pad = v => String(v).padStart(2, '0');
  const mmss = s => pad(Math.floor(s / 60)) + ':' + pad(Math.floor(s % 60));

  function create(host, driver, opts) {
    opts = opts || {};
    const doc = root.document;
    const box = doc.createElement('div');
    box.className = 'cm-dev';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', '开发：比赛时间');
    const tag = doc.createElement('span');
    tag.className = 'cm-dev-tag';
    tag.textContent = 'DEV';
    const range = doc.createElement('input');
    range.type = 'range';
    range.min = '0';
    range.step = '60';
    range.setAttribute('aria-label', '比赛时间（秒）');
    const label = doc.createElement('output');
    label.className = 'cm-dev-time';
    box.append(tag, range, label);
    (opts.parent || doc.body).appendChild(box);

    // the slider's end: full time once the match has ended, else 120 minutes
    const CLOCK_PER_MINUTE = 320;
    function maxSeconds() {
      const F = driver.recording && driver.recording.frames;
      if (driver.engine && driver.engine.ended && F && F.length) return Math.ceil(F[F.length - 1][1] * 60 / CLOCK_PER_MINUTE);
      return 120 * 60;
    }
    let dragging = false, busy = null;
    function place() {
      const t = host.querySelector('.w-tick');
      const r = t ? t.getBoundingClientRect() : null;
      if (!r || !r.width) { box.style.cssText = 'left:8px;bottom:8px;width:420px;height:24px'; return; }
      box.style.left = r.left + 'px'; box.style.top = r.top + 'px';
      box.style.width = r.width + 'px'; box.style.height = r.height + 'px';
    }
    function show() {
      range.max = String(maxSeconds());
      if (!dragging && !busy) range.value = String(Math.floor(driver.state.time));
      label.textContent = mmss(dragging ? Number(range.value) : driver.state.time) + (busy ? ' …' : '');
    }
    range.addEventListener('input', () => { dragging = true; show(); });
    range.addEventListener('change', () => {
      dragging = false;
      const s = Number(range.value);
      const p = driver.seek(s);
      busy = p && typeof p.then === 'function' ? p : null;
      show();
      if (busy) busy.then(() => { busy = null; show(); }, () => { busy = null; show(); });
    });
    // the slider takes the arrow keys while focused; keep the screen's
    // own shortcuts (space, +/-, digits) from acting on them twice
    range.addEventListener('keydown', ev => ev.stopPropagation());
    driver.on('tick', show);
    driver.on('state', show);
    place();
    show();
    const onResize = () => setTimeout(place, 150);
    root.addEventListener('resize', onResize);
    return {
      el: box, range, show,
      destroy() { root.removeEventListener('resize', onResize); box.remove(); },
    };
  }

  root.CMDevControls = { create, mmss };
})(this);
