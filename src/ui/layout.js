// Layout of the original's XML screens and panels (data/screens, data/panels,
// data/skins/<skin>/panels), parsed into a widget tree and laid out with the
// same attachment rules as cm0304.exe 4.1.0 and 4.1.5 (unchanged; see
// docs/ui-notes.md for the address pairs).
//
// The XML only names widget kinds and attachments; the meaning of each
// attachment comes from the exe (see docs/ui-notes.md for addresses):
//   stks  STICK_TO_SIDES_ATTACHMENT   (layout at 009a8fa0, defaults 009a9220)
//   stko  STICK_TO_OBJECT_ATTACHMENT  (009e6e40, properties 009e6d80)
//   arve  ARRANGE_VERTICAL_ATTACHMENT (009ac730, defaults 009acd70)
//   arhz  ARRANGE_HORIZONTAL_ATTACHMENT (009a7cb0, mirror of arve)
//   cenp  CENTRE_IN_PARENT_ATTACHMENT (009ac460)
//   fitc  FIT_CHILDREN_ATTACHMENT     (009a88e0)
//   offs  OFFSET_PARENT_ATTACHMENT    (009de0f0)
// Rectangles are {x, y, w, h} relative to the parent while laying out; the
// result also carries absolute coordinates in `abs`.
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- XML ---

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function decode(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
      if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return ENTITIES[e] !== undefined ? ENTITIES[e] : m;
    });
  }

  // A small non-validating XML parser: elements, attributes, text, comments.
  // The original files are hand-written and not always well-formed XML
  // (several roots, `<comment>` elements, missing prolog), so this does not
  // insist on a single root: it returns a synthetic document node.
  function parseXml(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const doc = { tag: '#document', attrs: {}, children: [], text: '' };
    const stack = [doc];
    let i = 0;
    const n = text.length;
    while (i < n) {
      const lt = text.indexOf('<', i);
      const top = stack[stack.length - 1];
      if (lt < 0) { top.text += decode(text.slice(i)); break; }
      if (lt > i) top.text += decode(text.slice(i, lt));
      if (text.startsWith('<!--', lt)) {
        const end = text.indexOf('-->', lt + 4);
        if (end < 0) throw new SyntaxError('unterminated comment at ' + lt);
        i = end + 3; continue;
      }
      if (text.startsWith('<?', lt)) { i = text.indexOf('?>', lt) + 2; continue; }
      if (text.startsWith('<![CDATA[', lt)) {
        const end = text.indexOf(']]>', lt);
        top.text += text.slice(lt + 9, end); i = end + 3; continue;
      }
      if (text.startsWith('<!', lt)) { i = text.indexOf('>', lt) + 1; continue; }
      if (text[lt + 1] === '/') {
        const end = text.indexOf('>', lt);
        const name = text.slice(lt + 2, end).trim();
        // Close the nearest open element of that name (tolerates stray tags).
        for (let k = stack.length - 1; k > 0; k--) {
          if (stack[k].tag === name) { stack.length = k; break; }
        }
        i = end + 1; continue;
      }
      // Start tag: scan to the closing '>' outside quotes.
      let j = lt + 1, q = null;
      while (j < n) {
        const c = text[j];
        if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === '>') break;
        j++;
      }
      let body = text.slice(lt + 1, j);
      const selfClose = body.endsWith('/');
      if (selfClose) body = body.slice(0, -1);
      const m = /^([^\s/>]+)/.exec(body);
      if (!m) throw new SyntaxError('bad tag at ' + lt);
      const el = { tag: m[1], attrs: {}, children: [], text: '' };
      const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
      let a;
      const rest = body.slice(m[1].length);
      while ((a = re.exec(rest))) el.attrs[a[1]] = decode(a[3] !== undefined ? a[3] : a[4]);
      top.children.push(el);
      if (!selfClose) stack.push(el);
      i = j + 1;
    }
    return doc;
  }

  // -------------------------------------------------------------- flags ---

  // The layout flag words and their bits, as in the table at 00c39528.
  const FLAG_BITS = {
    all: 0x0f, horizontal: 0x03, vertical: 0x0c, left: 0x01, right: 0x02,
    top: 0x04, bottom: 0x08, middle: 0x10, fill: 0x20, extend: 0x40,
  };
  const L = 1, R = 2, T = 4, B = 8, MID = 0x10, FILL = 0x20, EXT = 0x40;

  function flagBits(words) {
    if (words == null || words === '') return null;
    let bits = 0, known = false;
    for (const w of String(words).split(',')) {
      const k = w.trim().toLowerCase();
      if (k in FLAG_BITS) { bits |= FLAG_BITS[k]; known = true; }
    }
    return known ? bits : null;
  }

  function bool(v) {
    if (v === true || v === false) return v;
    if (v == null) return false;
    const s = String(v).trim().toLowerCase();
    return s === '1' || s === 'true' || s === 'yes';
  }
  function num(v, dflt) {
    if (v == null || v === '') return dflt;
    const x = Number(String(v).trim());
    return Number.isFinite(x) ? x : dflt;
  }

  // ------------------------------------------------------- widget tree ---

  // Named colours used by the XML (`name="white"` etc.). "selection" is the
  // skin's selc colour and is resolved by the caller.
  const NAMED = {
    white: [255, 255, 255], black: [0, 0, 0], red: [255, 0, 0], yellow: [255, 255, 0],
    cyan: [0, 255, 255], green: [0, 255, 0], blue: [0, 0, 255],
    grey: [128, 128, 128],   // name table 009ad8c0 -> 00d45500
  };
  function colourOf(el) {
    const a = el.attrs;
    if (a.name) return a.name === 'selection' ? 'selection' : (NAMED[a.name] || a.name);
    return [num(a.red, 0), num(a.green, 0), num(a.blue, 0)];
  }

  // Property elements: <integer id= value=>, <flags>, <string>, <true>, ...
  function propValue(el) {
    const a = el.attrs;
    switch (el.tag) {
      case 'integer': case 'real': return num(a.value, 0);
      case 'true': return true;
      case 'false': return false;
      case 'flags': return a.value !== undefined ? a.value : el.text.trim();
      case 'string': {
        if (a.value !== undefined) return a.value;
        // <string> with <return/> children: multi-line text.
        return el.text.trim();
      }
      case 'colour': return colourOf(el);
      case 'rectangle': {
        const r = {};
        for (const k of ['left', 'top', 'width', 'height', 'right', 'bottom']) if (a[k] !== undefined) r[k] = num(a[k], 0);
        return r;
      }
      case 'record': case 'event': return recordOf(el);
      case 'list': return el.children.filter(c => c.tag !== 'comment').map(c => recordOf(c));
      default: return undefined;
    }
  }
  function recordOf(el) {
    const r = {};
    for (const k in el.attrs) r[k.trim()] = el.attrs[k];
    for (const c of el.children) {
      if (c.tag === 'comment') continue;
      const id = c.attrs.id !== undefined ? c.attrs.id.trim() : null;
      const v = propValue(c);
      if (v === undefined) continue;
      r[id || c.tag] = v;
    }
    return r;
  }

  const LAYOUT_KEYS = ['algn', 'inse', 'gap', 'offs', 'laye', 'targ', 'gets', 'sets', 'move', 'prio', 'layo'];
  function layoutOf(el) {
    const raw = {};
    for (const k in el.attrs) raw[k.trim()] = el.attrs[k];
    for (const c of el.children) {
      if (c.tag === 'comment' || c.attrs.id === undefined) continue;
      raw[c.attrs.id.trim()] = propValue(c);
      if (c.tag === 'rectangle') raw.rect = propValue(c);
    }
    for (const c of el.children) if (c.tag === 'rectangle') raw.rect = propValue(c);
    const lay = {
      kind: raw.kind,
      algn: flagBits(raw.algn),
      algnRaw: raw.algn == null ? null : String(raw.algn),
      inse: raw.inse == null ? null : num(raw.inse, 0),
      gap: raw.gap == null ? null : num(raw.gap, 0),
      offs: raw.offs == null ? null : num(raw.offs, 0),
      laye: bool(raw.laye),
      prio: num(raw.prio, 0),
    };
    if (raw.targ != null) lay.targ = String(raw.targ).trim();
    if (raw.gets != null) lay.gets = flagBits(raw.gets);
    if (raw.sets != null) lay.sets = flagBits(raw.sets);
    if (raw.move != null) lay.move = bool(raw.move);
    if (raw.layo != null) lay.layo = String(raw.layo).split(',').map(s => num(s, -1));
    if (raw.rect) lay.rect = raw.rect;
    return lay;
  }

  const WIDGET_TAGS = { widget: 1, container: 1, screen: 1 };

  // Turn an element (<screen>, <container> or <widget>) into a widget node.
  function widgetOf(el) {
    const node = {
      kind: el.tag === 'widget' ? (el.attrs.kind || 'gbox') : el.tag,
      id: null, props: {}, colours: {}, layouts: [], children: [],
    };
    for (const k in el.attrs) {
      const key = k.trim();
      if (key === 'kind') continue;
      node.props[key] = el.attrs[k];
    }
    let text = el.text.replace(/\s+/g, ' ').trim();
    for (const c of el.children) {
      if (c.tag === 'comment') continue;
      if (WIDGET_TAGS[c.tag]) { node.children.push(widgetOf(c)); continue; }
      if (c.tag === 'layout') { node.layouts.push(layoutOf(c)); continue; }
      if (c.tag === 'attachment') { node.props.attachments = (node.props.attachments || []).concat([recordOf(c)]); continue; }
      if (c.tag === 'colour') { node.colours[c.attrs.id ? c.attrs.id.trim() : 'colr'] = colourOf(c); continue; }
      const id = c.attrs.id !== undefined ? c.attrs.id.trim() : (c.tag === 'string' ? 'text' : c.tag);
      const v = propValue(c);
      if (v !== undefined) node.props[id] = v;
    }
    if (node.props.text === undefined && text) node.props.text = text;
    // The `id` of a widget may also be given as a <string id="id">.
    if (node.props.id !== undefined) node.id = String(node.props.id).trim();
    return node;
  }

  // Parse one XML file and return its top widget node. A file with several
  // top-level widgets (global panels.xml) gets a synthetic container.
  function parse(text) {
    const doc = parseXml(text);
    const tops = doc.children.filter(c => WIDGET_TAGS[c.tag] || c.tag === 'properties');
    if (tops.length === 1) {
      if (tops[0].tag === 'properties') return { kind: 'properties', props: recordOf(tops[0]), children: [], layouts: [], colours: {} };
      return widgetOf(tops[0]);
    }
    const node = { kind: 'container', id: null, props: {}, colours: {}, layouts: [], children: tops.map(widgetOf) };
    return node;
  }

  // ---------------------------------------------------------- settings ---

  // settings.xml and <skin>.xml are flat <properties> lists; the skin's
  // values override the defaults (the skin file says so in its header).
  function parseSettings(text) {
    const doc = parseXml(text);
    const out = {};
    const walk = el => {
      for (const c of el.children) {
        if (c.tag === 'properties') { walk(c); continue; }
        if (c.attrs.id === undefined) continue;
        const v = propValue(c);
        if (v !== undefined) out[c.attrs.id.trim()] = v;
      }
    };
    walk(doc);
    return out;
  }

  // ------------------------------------------------------------ layout ---

  function isHidden(node) {
    return bool(node.props.hidn) || bool(node.props.hidden);
  }

  function find(node, id) {
    if (!node) return null;
    if (node.id === id) return node;
    for (const c of node.children) { const f = find(c, id); if (f) return f; }
    return null;
  }
  function findAll(node, pred, out) {
    out = out || [];
    if (pred(node)) out.push(node);
    for (const c of node.children) findAll(c, pred, out);
    return out;
  }

  // Initial size of a widget before attachments: explicit width/height
  // (attribute or <integer id="widt"/"heig">), else the caller's intrinsic
  // size for the kind, else the default control size (settings dcwd/dcht).
  function initialSize(node, opts) {
    const p = node.props;
    const intr = opts.intrinsic ? opts.intrinsic(node) : null;
    let w = num(p.width, null);
    if (w == null) w = num(p.widt, null);
    if (w == null && p.rect && p.rect.width != null) w = p.rect.width;
    if (w == null && intr && intr.w != null) w = intr.w;
    if (w == null) w = opts.defaultWidth;
    let h = num(p.height, null);
    if (h == null) h = num(p.heig, null);
    if (h == null && p.rect && p.rect.height != null) h = p.rect.height;
    if (h == null && intr && intr.h != null) h = intr.h;
    if (h == null) h = opts.defaultHeight;
    return { w, h };
  }

  // Attachment order. Attachments without a priority are pushed onto the
  // head of one list and those with prio >= 1 onto another (009a8ed0), and
  // each list is walked from its head, so the XML order is reversed. The
  // priority list is applied after the plain one (assumption, see notes).
  function ordered(layouts) {
    const plain = layouts.filter(l => !(l.prio >= 1)).reverse();
    const pri = layouts.filter(l => l.prio >= 1).reverse();
    return plain.concat(pri);
  }

  // STICK_TO_SIDES: default inset 4, default sides all (009a9220). With one
  // side of an axis the widget is moved against that side, unless `extend`
  // is set, in which case only that edge moves (the widget is resized).
  function stickToSides(r, lay, W, H) {
    const i = lay.inse == null ? 4 : lay.inse;
    const f = lay.algn == null ? 0x0f : lay.algn;
    if ((f & 3) === 3) { r.x = i; r.w = W - 2 * i; }
    else if (f & L) {
      if (f & EXT) { const right = r.x + r.w; r.x = i; r.w = right - i; } else r.x = i;
    } else if (f & R) {
      if (f & EXT) r.w = W - i - r.x; else r.x = W - i - r.w;
    }
    if ((f & 0xc) === 0xc) { r.y = i; r.h = H - 2 * i; }
    else if (f & T) {
      if (f & EXT) { const bottom = r.y + r.h; r.y = i; r.h = bottom - i; } else r.y = i;
    } else if (f & B) {
      if (f & EXT) r.h = H - i - r.y; else r.y = H - i - r.h;
    }
  }

  // STICK_TO_OBJECT: read one side of a sibling (right and bottom are the
  // last pixel, x + w - 1) plus `offs`, then set one side of this widget.
  // Without `move` that side alone changes; with `move` the widget keeps its
  // size and is moved.
  function stickToObject(r, lay, sib) {
    if (!sib || !sib.rect) return;
    const s = sib.rect;
    const g = lay.gets || 0;
    let v;
    if (g & T) v = s.y;
    else if (g & B) v = s.y + s.h - 1;
    else if (g & L) v = s.x;
    else if (g & R) v = s.x + s.w - 1;
    else return;
    v += lay.offs || 0;
    const t = lay.sets || 0;
    if (!lay.move) {
      if (t & T) { const bottom = r.y + r.h; r.y = v; r.h = bottom - v; }
      else if (t & B) r.h = v - r.y + 1;
      else if (t & L) { const right = r.x + r.w; r.x = v; r.w = right - v; }
      else if (t & R) r.w = v - r.x + 1;
    } else {
      if (t & T) r.y = v;
      else if (t & B) r.y = v - r.h + 1;
      else if (t & L) r.x = v;
      else if (t & R) r.x = v - r.w + 1;
    }
  }

  // CENTRE_IN_PARENT: centre on the chosen axes, plus an offset.
  function centreInParent(r, lay, W, H) {
    const f = lay.algn == null ? 0x0f : lay.algn;
    const o = lay.inse || 0;
    if ((f & 3) === 3) r.x = Math.trunc(W / 2) - Math.trunc(r.w / 2) + o;
    if ((f & 0xc) === 0xc) r.y = Math.trunc(H / 2) - Math.trunc(r.h / 2) + o;
  }

  // ARRANGE_VERTICAL / ARRANGE_HORIZONTAL: stack the visible children.
  // Defaults gap 4 and offset 4; `inse` is not read by these attachments
  // (009e6a00 parses only algn, gap, offs). With `extend` one child takes
  // the space left: the last one for top/fill, the first for bottom, the
  // middle one for middle. With `fill` and no extend all children share the
  // space equally. `layo` gives per-child sizes, -1 meaning an equal share.
  function arrange(node, lay, vertical) {
    const kids = node.children.filter(c => !isHidden(c));
    const n = kids.length;
    if (!n) return;
    const pos = vertical ? 'y' : 'x', size = vertical ? 'h' : 'w';
    const total = node.rect[size];
    const gap = lay.gap == null ? 4 : lay.gap;
    const offs = lay.offs == null ? 4 : lay.offs;
    const START = vertical ? T : L, END = vertical ? B : R;
    let f = lay.algn == null ? START : lay.algn;
    const ext = !!(f & EXT);
    f &= ~EXT;
    const space = total - 2 * offs - (n - 1) * gap;
    let start;
    if (lay.layo && lay.layo.length) {
      const sizes = kids.map((k, i) => (i < lay.layo.length ? lay.layo[i] : -1));
      const fixed = sizes.filter(s => s >= 0).reduce((a, b) => a + b, 0);
      const shares = sizes.filter(s => s < 0).length;
      const share = shares ? Math.trunc((space - fixed) / shares) : 0;
      kids.forEach((k, i) => { k.rect[size] = sizes[i] >= 0 ? sizes[i] : share; });
      start = offs;
    } else if ((f & FILL) && !ext) {
      const each = Math.trunc(space / n);
      kids.forEach(k => { k.rect[size] = each; });
      start = offs + Math.trunc((space - each * n) / 2);
    } else {
      let extIdx = -1;
      if (ext) {
        if (f & (START | FILL)) extIdx = n - 1;
        else if (f & END) extIdx = 0;
        else if (f & MID) extIdx = Math.trunc(n / 2);
      }
      let used = (n - 1) * gap;
      kids.forEach((k, i) => { if (i !== extIdx) used += k.rect[size]; });
      if (extIdx >= 0) kids[extIdx].rect[size] = total - 2 * offs - used;
      if (ext || (f & (START | FILL)) || !(f & (END | MID))) start = offs;
      else if (f & END) start = total - used - offs;
      else start = Math.trunc(total / 2) - Math.trunc(used / 2);
    }
    let p = start;
    for (const k of kids) { k.rect[pos] = p; p += k.rect[size] + gap; }
  }

  // FIT_CHILDREN: grow or shrink to the children's extent on the chosen axes.
  function fitChildren(node, lay) {
    const kids = node.children.filter(c => !isHidden(c));
    if (!kids.length) return;
    const f = lay.algn == null ? 0x0f : lay.algn;
    const offs = lay.offs || 0;
    if (f & 0xc) node.rect.h = Math.max(...kids.map(k => k.rect.y + k.rect.h)) + offs;
    if (f & 0x3) node.rect.w = Math.max(...kids.map(k => k.rect.x + k.rect.w)) + offs;
  }

  function applyOne(lay, target, parent, siblings) {
    const W = parent ? parent.rect.w : target.rect.w;
    const H = parent ? parent.rect.h : target.rect.h;
    switch (lay.kind) {
      case 'stks': stickToSides(target.rect, lay, W, H); break;
      case 'stko': stickToObject(target.rect, lay, siblings.find(s => s.id === lay.targ && s !== target)); break;
      case 'cenp': centreInParent(target.rect, lay, W, H); break;
      case 'offs': if (lay.rect) { if (lay.rect.left != null) target.rect.x = lay.rect.left; if (lay.rect.top != null) target.rect.y = lay.rect.top; } break;
      case 'arve': arrange(target, lay, true); break;
      case 'arhz': arrange(target, lay, false); break;
      case 'fitc': fitChildren(target, lay); break;
      case 'asiz': break; // sizes come from initialSize/intrinsic
      default: break;
    }
  }

  // FILL_SPACE: the attachment a screen gets when it is shown (SCREEN vf45
  // 00991d30 adds it with inset 8; constructor 009e78f0, layout 009e7810,
  // per-sibling step 009e75e0). Start from the parent's rectangle; for each
  // visible sibling that overlaps what is left, keep the largest of four
  // candidates: right of it (from its x + w - 2), left of it (up to its
  // x + 1), below it, above it. The horizontal candidates overlap the
  // sibling by 2 px; the vertical ones do not. A candidate wins only with a
  // strictly larger area, tried in that order. The inset is then taken off
  // every side. With the menu bar at x -1 (90 wide) and the info bar at
  // y 734, a 1024 x 768 screen gets x 95, y 8, 921 x 718.
  function fillSpace(parent, siblings, inset) {
    const f = { x: parent.x || 0, y: parent.y || 0, w: parent.w, h: parent.h };
    const overlaps = s => f.x + f.w - 1 >= s.x && s.x + s.w - 1 >= f.x && f.y + f.h - 1 >= s.y && s.y + s.h - 1 >= f.y;
    for (const s of siblings) {
      if (!s || !overlaps(s)) continue;
      const area = r => (r.w < 0 || r.h < 0 ? 0 : r.w * r.h);
      const ax = s.x + s.w - 2;
      let best = { x: ax, y: f.y, w: f.w > ax - f.x ? f.w - (ax - f.x) : 0, h: f.h };
      let a = area(best);
      const cands = [
        { x: f.x, y: f.y, w: s.x - f.x + 2, h: f.h },
        (() => { const by = s.y + s.h; return { x: f.x, y: by, w: f.w, h: f.h > by - f.y ? f.h - (by - f.y) : 0 }; })(),
        { x: f.x, y: f.y, w: f.w, h: s.y - f.y },
      ];
      for (const c of cands) { const k = area(c); if (k > a) { a = k; best = c; } }
      Object.assign(f, best);
    }
    const i = inset || 0;
    return { x: f.x + i, y: f.y + i, w: f.w - 2 * i, h: f.h - 2 * i };
  }

  function sizeTree(node, opts) {
    const s = initialSize(node, opts);
    node.rect = { x: 0, y: 0, w: s.w, h: s.h };
    for (const c of node.children) sizeTree(c, opts);
  }

  // Run one widget's attachments, then lay out its children in order.
  // Children are placed in the widget's client rectangle: opts.clientInset
  // (node) may return { l, t, r, b } to shrink it (a PLAIN_BOX lays out its
  // children inside its box image's borders, 009dacc0 -> 009d3570).
  function layoutNode(node, parent, opts) {
    const siblings = parent ? parent.children : [];
    const ins = opts.clientInset ? opts.clientInset(node) : null;
    node.client = ins ? { x: ins.l, y: ins.t } : null;
    const inner = () => (ins ? { id: node.id, children: node.children,
      rect: { x: 0, y: 0, w: node.rect.w - ins.l - ins.r, h: node.rect.h - ins.t - ins.b } } : node);
    for (const lay of ordered(node.layouts)) {
      if (lay.laye) {
        for (const c of node.children) if (!isHidden(c)) applyOne(lay, c, inner(), node.children);
      } else {
        applyOne(lay, node, parent, siblings);
      }
    }
    if (opts.after) opts.after(node, parent);
    const box = inner();
    for (const c of node.children) layoutNode(c, box, opts);
  }

  function absolute(node, ox, oy) {
    node.abs = { x: ox + node.rect.x, y: oy + node.rect.y, w: node.rect.w, h: node.rect.h };
    const cx = node.abs.x + (node.client ? node.client.x : 0), cy = node.abs.y + (node.client ? node.client.y : 0);
    for (const c of node.children) absolute(c, cx, cy);
  }

  // Lay out a tree inside a frame {x, y, w, h}. The root is first given the
  // frame size, then its own attachments run against a virtual parent of
  // that size (so a root with `stks all` fills the frame).
  function layout(tree, frame, opts) {
    opts = Object.assign({ defaultWidth: 128, defaultHeight: 20 }, opts || {});
    sizeTree(tree, opts);
    const keepSize = opts.rootSize !== 'intrinsic';
    if (keepSize) { tree.rect.w = frame.w; tree.rect.h = frame.h; }
    const virt = { rect: { x: 0, y: 0, w: frame.w, h: frame.h }, children: [tree] };
    // Two passes: a container arranges its children with the sizes they
    // have at that moment, and a child that fits its own children (fitc)
    // only knows its size after its turn. The second pass starts from the
    // sizes of the first, which settles every case in the original files.
    for (let pass = 0; pass < (opts.passes || 2); pass++) layoutNode(tree, virt, opts);
    absolute(tree, frame.x, frame.y);
    return tree;
  }

  // Deep copy of a tree (layout writes rects into the nodes).
  function clone(node) { return JSON.parse(JSON.stringify(node)); }

  // Web scaling (P4-W1, docs/ui-notes.md §10). The screen is laid out
  // at a logical size that is at least 1024 x 768 and equal to it on one
  // axis, then the whole screen is scaled uniformly by `scale` to the
  // window. Both 800 x 600 references of the original (the emulator run and
  // the 4.1.4 magazine shot 07) are the 1024 x 768 layout shrunk by 0.78125,
  // so windows below 1024 x 768 shrink the same way. The logical size is
  // rounded up; the part past the window (under one window pixel) is
  // clipped. `minScale` keeps tiny windows from shrinking without bound.
  const BASE_W = 1024, BASE_H = 768;
  function screenScale(winW, winH, opts) {
    const minScale = opts && opts.minScale != null ? opts.minScale : 0.5;
    if (!(winW > 0) || !(winH > 0)) return { scale: 1, w: BASE_W, h: BASE_H };
    const scale = Math.max(minScale, Math.min(winW / BASE_W, winH / BASE_H));
    const up = (v, min) => Math.max(min, Math.ceil(v / scale - 1e-6));
    return { scale, w: up(winW, BASE_W), h: up(winH, BASE_H) };
  }

  const api = {
    parseXml, parse, parseSettings, layout, clone, find, findAll, isHidden, fillSpace, screenScale, BASE_W, BASE_H,
    flagBits, FLAG_BITS, bool, num,
    _internal: { stickToSides, stickToObject, centreInParent, arrange, fitChildren, ordered },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMLayout = api;
})(this);
