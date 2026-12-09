// CM0304 复刻 —— 2D 比赛引擎 demo（v3）
// 位置级模拟：22 名球员 + 球，每 0.1 秒（比赛时间）推进一步，每步记录一帧用于回放；球路按 0.05 秒取样。
// v2：比赛对象可逐步推进；每 15 秒存一次快照，可回退到任意时刻、改战术/换人后继续模拟。
// 球场坐标：x ∈ [0,105]（米），y ∈ [0,68]。
(function (root) {
  'use strict';
  const motion = typeof module !== 'undefined' && module.exports ? require('./motion.js') : root.CM_MOTION;
  const W = 105, H = 68, DT = 0.1, SNAP_EVERY = 15;
  const GOAL_HALF = 3.66;
  const HALF_LEN = 45 * 60;
  const MAX_SUBS = 3;

  // 阵型：[u 纵深(0=本方球门), v 横向(0=右路), 位置, 标记]
  // 标记：hold 后腰留守；runner 后插禁区；deep 拖后的前锋
  const FORMATIONS = {
    '4-4-2': [[0, 0.5, 'GK'], [0.22, 0.1, 'RB'], [0.22, 0.9, 'LB'], [0.16, 0.37, 'CB'], [0.16, 0.63, 'CB'], [0.5, 0.1, 'RM'], [0.44, 0.38, 'CM', 'hold'], [0.44, 0.62, 'CM', 'runner'], [0.5, 0.9, 'LM'], [0.8, 0.4, 'ST', 'deep'], [0.8, 0.6, 'ST']],
    '4-3-3': [[0, 0.5, 'GK'], [0.22, 0.1, 'RB'], [0.22, 0.9, 'LB'], [0.16, 0.37, 'CB'], [0.16, 0.63, 'CB'], [0.72, 0.13, 'RM'], [0.3, 0.5, 'CM', 'hold'], [0.47, 0.32, 'CM'], [0.47, 0.68, 'CM', 'runner'], [0.72, 0.87, 'LM'], [0.82, 0.5, 'ST']],
    '4-5-1': [[0, 0.5, 'GK'], [0.2, 0.1, 'RB'], [0.2, 0.9, 'LB'], [0.15, 0.37, 'CB'], [0.15, 0.63, 'CB'], [0.5, 0.1, 'RM'], [0.36, 0.5, 'CM', 'hold'], [0.47, 0.32, 'CM'], [0.47, 0.68, 'CM', 'runner'], [0.5, 0.9, 'LM'], [0.8, 0.5, 'ST']],
    '3-5-2': [[0, 0.5, 'GK'], [0.17, 0.24, 'CB'], [0.17, 0.76, 'CB'], [0.14, 0.5, 'CB'], [0.45, 0.06, 'RM'], [0.45, 0.94, 'LM'], [0.37, 0.5, 'CM', 'hold'], [0.47, 0.32, 'CM'], [0.47, 0.68, 'CM', 'runner'], [0.8, 0.4, 'ST', 'deep'], [0.8, 0.6, 'ST']],
    '4-1-3-2': [[0, 0.5, 'GK'], [0.22, 0.1, 'RB'], [0.22, 0.9, 'LB'], [0.16, 0.37, 'CB'], [0.16, 0.63, 'CB'], [0.3, 0.5, 'CM', 'hold'], [0.52, 0.12, 'RM'], [0.55, 0.5, 'CM', 'runner'], [0.52, 0.88, 'LM'], [0.8, 0.4, 'ST', 'deep'], [0.8, 0.6, 'ST']],
  };
  const CLASS = { GK: 'G', CB: 'D', RB: 'D', LB: 'D', RM: 'M', LM: 'M', CM: 'M', ST: 'A' };
  const WEATHER = {
    sunny: { name: '晴朗', pass: 0, loft: 0, roll: 1, touch: 0, speed: 1, catchK: 1, desc: '天气晴朗，场地条件良好。' },
    cloudy: { name: '多云', pass: 0, loft: 0, roll: 1, touch: 0, speed: 1, catchK: 1, desc: '多云，无风。' },
    rain: { name: '小雨', pass: 0.02, loft: 0.02, roll: 0.8, touch: 0.04, speed: 0.99, catchK: 0.8, desc: '下着小雨，草皮湿滑，球速变快。' },
    heavyrain: { name: '大雨', pass: 0.045, loft: 0.04, roll: 1.25, touch: 0.08, speed: 0.96, catchK: 0.65, desc: '大雨倾盆，场地积水，传球和停球都很困难。' },
    snow: { name: '下雪', pass: 0.035, loft: 0.03, roll: 1.45, touch: 0.06, speed: 0.94, catchK: 0.75, desc: '雪花飘落，场地沉重，球员跑动吃力。' },
    wind: { name: '大风', pass: 0.01, loft: 0.06, roll: 1, touch: 0.01, speed: 1, catchK: 0.9, wind: true, desc: '球场刮着大风，高球和远射很难控制。' },
  };
  const DEFAULT_TAC = { formation: '4-4-2', mentality: 0, passing: 'mixed', press: 'normal', through: true, longshots: 'normal' };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const lerp = (a, b, t) => a + (b - a) * t;
  // 能力值压缩：减弱属性差异被逐级放大的效应（属性仍然 1–20，但效果向 10 收拢）
  const squash = (v) => 10 + (v - 10) * 0.27;

  // ---------- 原版属性 → 引擎能力 ----------
  // 球员带 cm（原版 65 项属性，1–20）时，由原版属性合成引擎使用的能力值；
  // 否则沿用演示数据的简化属性（pac pas fin lng drb tck hea dec pos sta gk）。
  // 0304 没有“镇定”属性，射门只看射术与技术。
  const MIX = {
    pac: { pace: 0.65, acceleration: 0.35 },
    pas: { passing: 0.6, technique: 0.2, creativity: 0.2 },
    crs: { crossing: 0.75, technique: 0.25 },
    fin: { finishing: 0.8, technique: 0.2 },
    lng: { longShots: 0.8, technique: 0.2 },
    drb: { dribbling: 0.55, agility: 0.15, balance: 0.1, flair: 0.1, technique: 0.1 },
    tck: { tackling: 0.7, strength: 0.15, bravery: 0.15 },
    mrk: { marking: 1 },
    hea: { heading: 0.5, jumping: 0.35, strength: 0.15 },
    dec: { decisions: 0.6, anticipation: 0.4 },
    pos: { positioning: 0.5, anticipation: 0.3, marking: 0.2 },
    otb: { offTheBall: 1 },
    sta: { stamina: 0.75, naturalFitness: 0.25 },
    ftc: { firstTouch: 0.7, technique: 0.3 },
    gk: { reflexes: 0.35, handling: 0.25, positioning: 0.2, oneOnOnes: 0.2 },
    gka: { aerialAbility: 0.6, commandOfArea: 0.4 },
    one: { oneOnOnes: 0.7, reflexes: 0.3 },
    rush: { rushingOut: 0.5, oneOnOnes: 0.3, anticipation: 0.2 },
    pen: { penalties: 1 },
    fkk: { setPieces: 0.6, longShots: 0.4 },
    crn: { corners: 0.6, crossing: 0.4 },
    str: { strength: 1 },
    wr: { workRate: 0.5, teamwork: 0.5 },
  };
  const LEGACY = { crs: 'pas', mrk: 'tck', otb: 'dec', ftc: 'drb', gka: 'gk', one: 'gk', rush: 'gk', pen: 'fin', fkk: 'lng', crn: 'pas', str: 'hea', wr: 'sta' };
  // 位置适应度影响的能力（站位、判断、盯人、跑位、抢断）
  const POSITIONAL = ['pos', 'dec', 'mrk', 'otb', 'tck'];
  const POSS_VALUE = 0.01;
  // 裁判宽严：原版取自裁判的一项 1–20 个人属性（默认 10）；演示里没有裁判数据，每场在此范围内随机
  const REF_L = [1, 20];
  // 主场优势，按原版结构（cm0304.exe 开球设置 008fcd10 的场地修正）：
  //   主队球员：加成 (40 + 观众项)/40 个原版缓存点，观众项 = (上座人数/1000 + 50) × 上座率 × 主队球迷占比；
  //   客队球员：扣减 max(0, (40 − 10)×3 − 客队球迷% − 大赛心态²/10)/40 个缓存点（10 是原版一个未查明的
  //   球员字段，取中间值）。修正作用于技术与心理类判定，不作用于速度、体能、力量。
  // 原版缓存值的刻度和本引擎不同，VENUE_UNIT 把 1 个缓存点折算成本引擎的属性点，是唯一的校准量。
  const VENUE_UNIT = 0.32;
  const VENUE_KEYS = ['pas', 'crs', 'fin', 'lng', 'drb', 'tck', 'mrk', 'hea', 'dec', 'pos', 'otb', 'ftc',
    'gk', 'gka', 'one', 'rush', 'pen', 'fkk', 'crn', 'wr'];
  const VENUE = { attendance: 38000, fill: 1, homeShare: 0.92 };
  function venueMod(pl, isHome, venue) {
    const v = { ...VENUE, ...(venue || {}) };
    if (isHome) return (40 + (v.attendance / 1000 + 50) * v.fill * v.homeShare) / 40 * VENUE_UNIT;
    const big = (pl.cm && pl.cm.importantMatches) || 10;
    return -Math.max(0, 30 * 3 - (1 - v.homeShare) * 100 - (big * big) / 10) / 40 * VENUE_UNIT;
  }
  // 原版 cm0304.exe 的比赛内有效属性（FUN_008ee0b0）：属性序号 12–36（传中……技术，含门将技术与
  // 预判/决断/站位等）取 (比赛评分 + 2×属性)/10，比赛评分 ≈ 150 + CA/2；身体和隐藏属性直接用原值。
  // 换算成属性单位就是“属性 + CA/4 + 常数”，所以这些属性按 (CA − 150)/4 平移：同样 15 的传球，
  // CA 180 的球员明显强于 CA 130 的球员。
  const CA_ANCHORED = ['crossing', 'dribbling', 'finishing', 'heading', 'longShots', 'marking', 'offTheBall', 'passing',
    'penalties', 'tackling', 'creativity', 'handling', 'aerialAbility', 'commandOfArea', 'communication', 'kicking',
    'throwing', 'anticipation', 'decisions', 'oneOnOnes', 'positioning', 'reflexes', 'throwIns', 'firstTouch', 'technique'];
  const CA_REF = 160;
  // 1 = 完全按原版比例；校准时可调（本引擎的系数与原版不同，过强会放大强弱差距）
  const CA_WEIGHT = 1;
  function baseAttrs(pl) {
    const a = {};
    if (pl.cm) {
      const cm = { ...pl.cm };
      if (pl.ca > 0) for (const k of CA_ANCHORED) cm[k] = clamp((cm[k] || 1) + (pl.ca - CA_REF) / 4 * CA_WEIGHT, 1, 30);
      for (const k in MIX) { let v = 0; for (const f in MIX[k]) v += (cm[f] || 1) * MIX[k][f]; a[k] = v; }
      a.dirt = pl.cm.dirtiness || 8; a.agg = pl.cm.aggression || 10; a.cons = pl.cm.consistency || 12;
      a.foot = (pl.cm.rightFoot || 0) - (pl.cm.leftFoot || 0); // >0 右脚为主
    } else {
      for (const k of ['pac', 'pas', 'fin', 'lng', 'drb', 'tck', 'hea', 'dec', 'pos', 'sta', 'gk']) a[k] = pl[k];
      for (const k in LEGACY) a[k] = pl[LEGACY[k]];
      a.dirt = 8; a.agg = 10; a.cons = 14; a.foot = 0;
    }
    return a;
  }
  // 位置适应度（1–20）：原版位置评分（位置 + 左右中）取较低者
  function suitability(pl, role) {
    const r = pl.posr;
    if (!r) return CLASS[role] === pl.nat ? 20 : 12;
    const side = (k) => r[k] || 1;
    switch (role) {
      case 'GK': return r.goalkeeper || 1;
      case 'RB': return Math.min(Math.max(r.defender, r.wingBack) || 1, side('rightSide'));
      case 'LB': return Math.min(Math.max(r.defender, r.wingBack) || 1, side('leftSide'));
      case 'CB': return Math.min(Math.max(r.defender, r.sweeper) || 1, side('central'));
      case 'RM': return Math.min(Math.max(r.midfielder, r.attackingMidfielder, r.wingBack * 0.85) || 1, side('rightSide'));
      case 'LM': return Math.min(Math.max(r.midfielder, r.attackingMidfielder, r.wingBack * 0.85) || 1, side('leftSide'));
      case 'CM': return Math.min(Math.max(r.midfielder, r.defensiveMidfielder, r.attackingMidfielder) || 1, side('central'));
      case 'ST': return Math.min(r.attacker || 1, Math.max(side('central'), side('rightSide'), side('leftSide')));
    }
    return 10;
  }

  function createMatch(home, away, opts = {}) {
    const teams = [home, away];
    const weatherKey = opts.weather && WEATHER[opts.weather] ? opts.weather : null;

    // ---------- 状态（全部放在可克隆的对象里，便于快照） ----------
    let P, R, ball, S;
    const frames = [], owners = [], clocks = [], events = [], ridLog = [], snaps = [];

    function rnd() {
      let a = (S.rng = (S.rng + 0x6d2b79f5) | 0);
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    const rr = (a, b) => a + (b - a) * rnd();
    const gauss = () => (rnd() + rnd() + rnd() - 1.5) * 1.15;
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

    function init() {
      R = [0, 1].map((t) => {
        const all = teams[t].players.concat(teams[t].bench || []);
        return all.map((pl, k) => {
          const base = baseAttrs(pl);
          const vm = opts.neutral ? 0 : venueMod(pl, t === 0, opts.venue);
          for (const key of VENUE_KEYS) base[key] += vm;
          return {
            gid: t * 16 + k, rid: k, team: t, name: pl.name, nat: pl.nat, raw: pl, base, a: null, form: 0, num: pl.num || k + 1,
            cond: 1, yellow: 0, warned: false, sentOff: false, played: k < 11, subOff: false, onAt: k < 11 ? 0 : -1, offAt: -1,
            st: { sh: 0, sot: 0, g: 0, as: 0, pa: 0, pc: 0, tk: 0, tkw: 0, fo: 0, sv: 0, kp: 0 },
          };
        });
      });
      S = {
        rng: (opts.seed || 1) | 0, t: 0, half: 1, htAt: 0, ftAt: 0, clock0: 0, ended: false,
        score: [0, 0], poss: [0, 0], possTeam: 0, lastTouch: 0, decide: 0,
        restart: null, carry: null, lastPassFrom: -1, lastPassT: -99, possSince: 0,
        lastAttackEv: [-99, -99], lastEvT: -99, gainedAtU: 0.5, restrictShort: false, restrictLong: false,
        subs: [0, 0], ai: [!!(opts.ai && opts.ai[0]), !!(opts.ai && opts.ai[1])], lastAI: [0, 0],
        tac: [0, 1].map((t) => ({ ...DEFAULT_TAC, formation: teams[t].formation || '4-4-2' })),
        weather: weatherKey || 'sunny', step: 0,
        refL: 0, // 裁判宽严：每次判罚取 rand(refL)/4 − 5，越大越宽松
        stats: [0, 1].map(() => ({ sh: 0, sot: 0, cor: 0, fo: 0, yc: 0, rc: 0, pa: 0, pc: 0, off: 0, cr: 0, xg: 0, by: { open: [0, 0], out: [0, 0], head: [0, 0], pen: [0, 0], fk: [0, 0] } })),
      };
      S.refL = Math.round(rr(REF_L[0], REF_L[1]));
      if (!weatherKey) S.weather = pick(['sunny', 'sunny', 'cloudy', 'cloudy', 'rain', 'heavyrain', 'snow', 'wind']);
      // 当场状态：稳定性越低，发挥起伏越大（原始刻度上的整体偏移）
      for (const t of R) for (const r of t) { r.form = gauss() * 2.6 * (20 - r.base.cons) / 20; r.a = attrsFor(r, null); }
      S.htAt = HALF_LEN + Math.round(rr(30, 150));
      P = [];
      for (let t = 0; t < 2; t++) {
        const f = FORMATIONS[S.tac[t].formation];
        for (let k = 0; k < 11; k++) {
          const p = { id: P.length, team: t, slot: k, x: 0, y: 0, vx: 0, vy: 0, off: false, beaten: 0, ru: 0, rv: 0, runUntil: 0, through: false, misUntil: 0 };
          setSlot(p, f[k]);
          attach(p, R[t][k]);
          P.push(p);
        }
      }
      ball = { x: W / 2, y: H / 2, z: 0, vx: 0, vy: 0, state: 'dead', owner: -1, fly: null };
      logRids();
    }
    // 场上能力 = 原始能力 + 当场状态，位置类能力再乘以位置适应度系数，最后压缩
    function attrsFor(r, role) {
      const k = role ? 0.72 + 0.28 * clamp(suitability(r.raw, role), 1, 20) / 20 : 1;
      const a = {};
      for (const key in r.base) {
        let v = r.base[key];
        if (key === 'dirt' || key === 'agg' || key === 'cons' || key === 'foot') { a[key] = v; continue; }
        v = clamp(v + r.form, 1, 30);
        if (POSITIONAL.includes(key)) v *= k;
        a[key] = squash(v);
      }
      return a;
    }
    function refreshA(p) { if (p.r && p.role) p.a = attrsFor(p.r, p.role); }
    function setSlot(p, fs) { p.u0 = fs[0]; p.v0 = fs[1]; p.role = fs[2]; p.flag = fs[3] || ''; refreshA(p); }
    function attach(p, r) { p.r = r; p.a = r.a; p.st = r.st; p.name = r.name; refreshA(p); }
    function logRids() {
      const ids = new Int16Array(22);
      for (let i = 0; i < 22; i++) ids[i] = P[i].off ? -1 : P[i].r.gid;
      ridLog.push({ fi: frames.length, ids });
    }

    // ---------- 坐标工具 ----------
    const W_ = () => WEATHER[S.weather];
    const dirOf = (team) => (S.half === 1 ? (team === 0 ? 1 : -1) : team === 0 ? -1 : 1);
    const tU = (team, x) => (dirOf(team) > 0 ? x / W : 1 - x / W);
    const tV = (team, y) => (dirOf(team) > 0 ? y / H : 1 - y / H);
    const wX = (team, u) => (dirOf(team) > 0 ? u * W : (1 - u) * W);
    const wY = (team, v) => (dirOf(team) > 0 ? v * H : (1 - v) * H);
    const goalX = (team) => (dirOf(team) > 0 ? W : 0);
    const ownGoalX = (team) => (dirOf(team) > 0 ? 0 : W);
    const mates = (p) => P.filter((q) => q.team === p.team && q !== p && !q.off);
    const opps = (team) => P.filter((q) => q.team !== team && !q.off);
    const gkOf = (team) => P.find((q) => q.team === team && q.role === 'GK' && !q.off);
    const clockNow = () => (S.half === 1 ? S.t : HALF_LEN + (S.t - S.clock0));
    const condF = (p) => 0.82 + 0.18 * p.r.cond;
    const vmax = (p) => (6.0 + p.a.pac * 0.12) * condF(p) * W_().speed;
    const ment = (team) => S.tac[team].mentality;

    function ev(type, text, opt = {}) {
      events.push({ t: S.t, clock: clockNow(), type, text, onTarget: opt.onTarget, team: opt.team ?? -1, pid: opt.pid ?? -1, key: !!opt.key, ext: !!opt.ext || !!opt.key, score: S.score.slice() });
      S.lastEvT = S.t;
    }

    // ---------- 价值函数 ----------
    function threatAt(team, x, y) {
      const d = dist(x, y, goalX(team), H / 2);
      return 0.008 + 0.3 * Math.exp(-d / 10.5);
    }
    function lossAt(team, x, y) { return 0.006 + threatAt(1 - team, x, y) * 0.55; }
    function nearestOpp(team, x, y) {
      let best = null, bd = 1e9;
      for (const q of P) {
        if (q.team === team || q.off) continue;
        const d = dist(q.x, q.y, x, y);
        if (d < bd) { bd = d; best = q; }
      }
      return { p: best, d: bd };
    }
    function laneRisk(team, sx, sy, tx, ty) {
      const L = dist(sx, sy, tx, ty) || 1;
      const dx = (tx - sx) / L, dy = (ty - sy) / L;
      let risk = 0, who = null, wpt = null, wr = 0;
      for (const q of P) {
        if (q.team === team || q.off) continue;
        const px = q.x - sx, py = q.y - sy;
        const along = px * dx + py * dy;
        if (along < 1 || along > L + 1) continue;
        const perp = Math.abs(px * dy - py * dx);
        const reach = 1.6 + along * 0.08;
        if (perp < reach + 1.5) {
          const r = ((reach + 1.5 - perp) / (reach + 1.5)) * (0.2 + q.a.pos * 0.024);
          risk += r;
          if (r > wr) { wr = r; who = q; wpt = { x: sx + dx * Math.min(along, L), y: sy + dy * Math.min(along, L) }; }
        }
      }
      return { risk: Math.min(risk, 0.9), who, pt: wpt };
    }
    function xgAt(p, x, y, pressure) {
      const gx = goalX(p.team);
      const d = dist(x, y, gx, H / 2);
      const dx = Math.abs(gx - x) || 0.1;
      const ang = Math.abs(Math.atan2(H / 2 + GOAL_HALF - y, dx) - Math.atan2(H / 2 - GOAL_HALF - y, dx));
      let xg = 1.05 * Math.exp(-d / 7.2) * (0.55 + 0.45 * Math.min(1, ang / 0.6));
      const attr = d > 20 ? p.a.lng : p.a.fin;
      xg *= 0.8 + 0.02 * attr;
      if (pressure < 1.5) xg *= 0.55; else if (pressure < 3) xg *= 0.8;
      if (d > 20) xg *= 1.3;
      if (d > 20 && W_().wind) xg *= 0.75;
      return { xg: Math.min(xg, 0.8), d, ang };
    }

    // ---------- 越位 ----------
    function lineExact(team) {
      // 对方倒数第二名球员的位置（本方视角的纵深）
      const us = opps(team).map((q) => 1 - tU(q.team, q.x)).sort((a, b) => b - a);
      return us.length > 1 ? us[1] : 0.9;
    }
    function offsideLine(team) { return Math.max(lineExact(team), tU(team, ball.x), 0.5); }
    function offsideSet(team) {
      const line = lineExact(team), bu = tU(team, ball.x);
      const set = [];
      for (const q of P) {
        if (q.team !== team || q.off || q.role === 'GK') continue;
        const u = tU(team, q.x);
        if (u > 0.5 && u > bu + 0.004 && u > line + 0.004) set.push(q.id);
      }
      return set;
    }

    // ---------- 控球与传递 ----------
    function giveBall(p) {
      const prevTeam = S.possTeam;
      S.directRestart = false;
      ball.state = 'own'; ball.owner = p.id; ball.fly = null; ball.z = 0; ball.vx = ball.vy = 0;
      S.lastTouch = p.team;
      if (prevTeam !== p.team) { S.possSince = S.t; S.gainedAtU = tU(p.team, p.x); }
      S.possTeam = p.team;
      S.decide = S.t + rr(0.4, 1.0) * (1.3 - p.a.dec * 0.025);
      S.carry = null;
      p.through = false; ball.hop = null; atFoot(p);
    }
    function atFoot(p) {
      ball.x = clamp(p.x + motion.foot(p.heading, 0), 0.02, W - 0.02);
      ball.y = clamp(p.y + motion.foot(p.heading, 1), 0.02, H - 0.02);
      ball.z = 0;
    }
    function startFly(kind, from, tx, ty, opt = {}) {
      const sx = ball.x, sy = ball.y, length = dist(sx, sy, tx, ty);
      const lofted = !!opt.lofted;
      const speed = kind === 'shot' ? (opt.header ? 16 : 25) : lofted ? 18 : 15 + length * 0.12;
      // Launch speed, spin and lift are adapter inputs. The trajectory consuming them
      // uses the retail control points, integer heights and fixed-point increments.
      const bend = opt.bend ?? (lofted ? (sy < H / 2 ? 1 : -1) * dirOf(from.team) * rr(4, 10) : 0);
      const lift = opt.lift ?? (lofted ? Math.min(7, 1 + length * 0.12) : 0);
      const path = motion.flight(sx, sy, tx, ty, Math.max(0.2, length / speed), bend,
        opt.header ? 1.65 : ball.z, opt.endZ || 0, lift);
      const end = motion.point(path, path.ticks);
      ball.state = 'fly'; ball.owner = -1; ball.hop = null;
      ball.fly = { ...opt, path, index: 0, kind, from: from.id, sx, sy, tx: end.x, ty: end.y, t0: S.t,
        off: kind === 'shot' || kind === 'clear' || opt.offsideExempt || S.directRestart ? [] : offsideSet(from.team) };
      if (kind === 'shot') {
        const gx = goalX(from.team);
        for (let i = 1; i <= path.ticks; i++) {
          const a = motion.point(path, i - 1), b = motion.point(path, i);
          if (a.x === b.x) continue;
          const t = (gx - a.x) / (b.x - a.x);
          if (t >= 0 && t <= 1) {
            ball.fly.onTarget = motion.goalLine(lerp(a.y, b.y, t), lerp(a.z, b.z, t), H / 2) === 'goal';
            break;
          }
        }
      }
      S.directRestart = false; S.lastTouch = from.team; S.possTeam = from.team; S.carry = null;
    }
    function rebound(f) {
      const previous = motion.point(f.path, f.path.ticks - 1);
      const vx = (ball.x - previous.x) / motion.TICK, vy = (ball.y - previous.y) / motion.TICK;
      // 0094e980 / 0094c840: default next travel distance and lift increment are 300/1000.
      const length = Math.hypot(f.tx - f.sx, f.ty - f.sy), speed = Math.hypot(vx, vy);
      looseBall(ball.x, ball.y, vx * 0.4, vy * 0.4, S.lastTouch);
      if (length < 4 || speed < 1) return;
      const distance = length * 0.30;
      const duration = Math.max(0.15, distance / (speed * 0.4));
      const lastRise = Math.max(0, previous.z - ball.z);
      ball.hop = { start: S.t, path: motion.flight(ball.x, ball.y, ball.x + vx / speed * distance,
        ball.y + vy / speed * distance, duration, 0, 0, 0, lastRise * 0.3 * duration / (2 * motion.TICK)) };
    }
    function looseBall(x, y, vx, vy, team) {
      ball.state = 'loose'; ball.owner = -1; ball.fly = null;
      ball.x = x; ball.y = y; ball.vx = vx; ball.vy = vy; ball.z = 0; ball.hop = null;
      if (team !== undefined) S.lastTouch = team;
    }
    function callOffside(q) {
      ev('offside', pick([`${q.name}越位了，助理裁判举旗。`, `边裁举旗，${q.name}越位在先。`]), { team: q.team, ext: true });
      S.stats[q.team].off++;
      const fr = P.filter((o) => o.team !== q.team && !o.off).sort((a, b) => dist(a.x, a.y, q.x, q.y) - dist(b.x, b.y, q.x, q.y))[0];
      setRestart('freekick', 1 - q.team, clamp(q.x, 2, W - 2), clamp(q.y, 2, H - 2), { wait: 2.2, taker: fr.id });
    }

    // ---------- 死球与定位球 ----------
    function setRestart(kind, team, x, y, extra = {}) {
      ball.state = 'dead'; ball.owner = -1; ball.fly = null; ball.z = 0; ball.vx = ball.vy = 0;
      ball.x = x; ball.y = y;
      S.directRestart = false;
      S.restart = { kind, team, x, y, until: S.t + (extra.wait ?? 3), ...extra };
      S.possTeam = team;
      S.carry = null;
      for (const p of P) p.through = false;
    }
    function kickoffSetup(team) {
      for (const p of P) {
        if (p.off) continue;
        const u = p.role === 'GK' ? 0.02 : Math.min(p.team === team ? 0.47 : 0.4, p.u0 * 0.55 + 0.04);
        p.x = wX(p.team, u); p.y = wY(p.team, p.v0); p.vx = p.vy = 0;
        p.heading = dirOf(p.team) > 0 ? 0 : 180;
      }
      const st = P.filter((p) => p.team === team && p.role === 'ST' && !p.off);
      const cand = st.length ? st : P.filter((p) => p.team === team && p.role === 'CM' && !p.off);
      if (cand[0]) { cand[0].x = W / 2 - dirOf(team) * 0.6; cand[0].y = H / 2; }
      if (cand[1]) { cand[1].x = W / 2 - dirOf(team) * 1; cand[1].y = H / 2 + 4; }
      setRestart('kickoff', team, W / 2, H / 2, { wait: 2.5, taker: cand[0] ? cand[0].id : -1 });
    }
    function restartTarget(p) {
      const r = S.restart;
      if (!r) return null;
      if (r.taker === p.id) return { x: r.x, y: r.y };
      if (r.kind === 'kickoff') return null;
      if (r.kind === 'corner' || r.kind === 'penalty' || (r.kind === 'freekick' && r.cross)) {
        const att = p.team === r.team;
        const gx = r.kind === 'corner' ? (r.x < W / 2 ? 0 : W) : goalX(r.team);
        const s = gx === 0 ? 1 : -1;
        if (p.role === 'GK') return att ? null : { x: gx + s * 0.5, y: H / 2 };
        if (r.kind === 'penalty') return { x: gx + s * rr(18, 22), y: clamp(p.y, H / 2 - 18, H / 2 + 18) };
        const inBox = att ? ['CB', 'ST', 'CM'].includes(p.role) && p.flag !== 'hold' : true;
        if (!inBox) return null;
        if (p._cpFor !== r.until) {
          p._cpFor = r.until;
          p._cp = { x: gx + s * rr(att ? 5 : 3, att ? 13 : 11), y: H / 2 + rr(-9, 9) };
        }
        return p._cp;
      }
      return null;
    }
    function doRestart() {
      const r = S.restart;
      S.restart = null;
      const taker = r.taker >= 0 ? P[r.taker] : null;
      if (!taker || taker.off) { looseBall(r.x, r.y, 0, 0, r.team); return; }
      taker.x = r.x; taker.y = r.y; ball.x = r.x; ball.y = r.y;
      if (r.kind === 'corner') {
        const gx = r.x < W / 2 ? 0 : W;
        const s = gx === 0 ? 1 : -1;
        const tx = gx + s * rr(4, 13), ty = H / 2 + rr(-8, 8);
        startFly('cross', taker, tx, ty, { lofted: true, corner: true, offsideExempt: true });
        taker.st.pa++;
        return;
      }
      if (r.kind === 'penalty') { shoot(taker, { penalty: true }); return; }
      if (r.kind === 'freekick' && r.direct) { shoot(taker, { freekick: true }); return; }
      if (r.kind === 'freekick' && r.cross) {
        const gx = goalX(r.team), s = gx === 0 ? 1 : -1;
        startFly('cross', taker, gx + s * rr(5, 13), H / 2 + rr(-8, 8), { lofted: true, corner: true });
        taker.st.pa++; S.stats[r.team].pa++;
        return;
      }
      giveBall(taker);
      S.directRestart = r.kind === 'throw' || r.kind === 'goalkick';
      S.decide = S.t;
      S.restrictShort = r.kind === 'throw' || r.kind === 'kickoff';
      S.restrictLong = r.kind === 'goalkick';
    }

    // ---------- 射门 ----------
    function shoot(p, opt = {}) {
      const gx = goalX(p.team);
      const nd = nearestOpp(p.team, p.x, p.y).d;
      const { xg, d } = xgAt(p, p.x, p.y, nd);
      const outBox = Math.abs(p.x - gx) > 16.5 || Math.abs(p.y - H / 2) > 20.16;
      const kind = opt.penalty ? 'pen' : opt.freekick ? 'fk' : opt.header ? 'head' : outBox ? 'out' : 'open';
      p.st.sh++; S.stats[p.team].sh++;
      S.stats[p.team].by[kind][0]++;
      S.stats[p.team].xg += opt.xg ?? xg; // descriptive only
      if (S.lastPassFrom >= 0 && S.t - S.lastPassT < 6 && P[S.lastPassFrom].team === p.team && S.lastPassFrom !== p.id) P[S.lastPassFrom].st.kp++;
      const skill = opt.penalty ? p.a.pen : opt.header ? p.a.hea : outBox ? p.a.lng : p.a.fin;
      const raw = p.r.raw;
      const rating = 150 + (raw.ca || 150) / 2;
      const penalties = Math.max(1, Math.trunc((rating + 2 * (raw.cm?.penalties || skill)) / 10) * 2);
      // 009234a0: penalty branch uses 6480 / (20 * cached penalties) and a [-20,20) draw.
      // Mapping that angular error to metres and the open-play dispersion are demo calibrations.
      const error = opt.penalty ? (Math.trunc(6480 / (20 * penalties)) + Math.floor(rr(-20, 20))) / 9
        : gauss() * (1.15 + d * 0.22 + Math.max(0, d - 13) * 0.35 + (nd < 2 ? 1.5 : 0)) * 11 / Math.max(5, skill);
      const side = rnd() < 0.5 ? -1 : 1;
      const targetY = H / 2 + side * (rr(0.45, 3.8) + error);
      const endZ = Math.max(0, rr(-0.4, opt.header ? 1.9 : 2.8) + Math.abs(error) * 0.21);
      // Aim past the line so the segment-plane test sees even a quantised final sample.
      const tx = gx + dirOf(p.team) * 1.5;
      const angle = motion.bearing(tx - ball.x, targetY - ball.y);
      const along = motion.direction(angle, 0);
      const ty = Math.abs(along) > 0.05 ? ball.y + (tx - ball.x) * motion.direction(angle, 1) / along : targetY;
      const nm = p.name;
      if (opt.penalty) ev('pen', `${nm}主罚点球……`, { team: p.team, key: true });
      else if (opt.freekick) ev('shot', `${nm}直接任意球攻门！`, { team: p.team, key: true });
      else if (opt.header) ev('shot', pick([`${nm}高高跃起头球攻门！`, `${nm}头球摆渡射门！`]), { team: p.team, key: true });
      else if (d > 22) ev('shot', pick([`${nm}在${Math.round(d)}米外起脚远射！`, `${nm}大力远射！`]), { team: p.team, key: true });
      else ev('shot', pick([`${nm}起脚射门！`, `${nm}抓住机会打门！`, `${nm}拔脚怒射！`]), { team: p.team, key: true });

      const keeper = gkOf(1 - p.team);
      const reflex = keeper ? Math.max(1, Math.trunc(keeper.r.raw.cm?.reflexes || keeper.a.gk)) : 1;
      startFly('shot', p, tx, ty, { shooter: p.id, header: !!opt.header, skind: kind,
        bend: opt.freekick ? side * 9 : 0, lift: opt.header ? 0.15 : rr(0, 1.2), endZ,
        reach: 0.55 + Math.floor(rnd() * (reflex + 2)) * 0.075 });
    }

    // Evaluate contacts on each sample segment, including the fractional instant
    // at which it crosses the goal line. The result is unknown when the ball leaves the foot.
    function shotContact(f, a, b) {
      const p = P[f.shooter], gx = goalX(p.team);
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const goalAt = dx * dirOf(p.team) > 0 ? (gx - a.x) / dx : Infinity;
      const crossed = goalAt >= 0 && goalAt <= 1;
      let first = crossed ? goalAt : 1.001, hit = null;
      const travel2 = dx * dx + dy * dy;
      for (const q of P) {
        if (q.off || q.team === p.team || !travel2) continue;
        const t = clamp(((q.x - a.x) * dx + (q.y - a.y) * dy) / travel2, 0, 1);
        if (t >= first) continue;
        const keeper = q.role === 'GK', reach = keeper ? f.reach : 0.52;
        if (a.z + t * dz > (keeper ? 2.05 + reach * 0.28 : 1.55)) continue;
        if (dist(a.x + t * dx, a.y + t * dy, q.x, q.y) <= reach) { first = t; hit = q; }
      }
      if (!hit && !crossed) return false;
      ball.x = a.x + first * dx; ball.y = a.y + first * dy; ball.z = Math.max(0, a.z + first * dz);
      let outcome;
      if (hit) outcome = hit.role !== 'GK' ? 'block' : rnd() < clamp(0.42 * W_().catchK + hit.a.gk * 0.018, 0.15, 0.85) ? 'catch' : 'parry';
      else outcome = motion.goalLine(ball.y, ball.z, H / 2);
      if (outcome === 'post' || outcome === 'bar') {
        const z = ball.z, vx = -dx / motion.TICK * 0.5, vy = dy / motion.TICK * 0.5;
        ev(outcome, outcome === 'post' ? '球打在立柱上，弹回场内！' : '击中横梁！球弹了回来。', { team: p.team, key: true });
        looseBall(ball.x, ball.y, vx, vy, p.team);
        // The reflection uses the incoming sample. Contact angle and descent time are approximations.
        if (z > 0.2) {
          const seconds = Math.sqrt(2 * z / 9.81);
          ball.z = z;
          ball.hop = { start: S.t, path: motion.flight(ball.x, ball.y, ball.x + vx * seconds,
            ball.y + vy * seconds, seconds, 0, z, 0, 0) };
        }
        return true;
      }
      resolveShot(f, outcome, hit);
      return true;
    }
    function resolveShot(f, outcome, hit) {
      const p = P[f.shooter], def = 1 - p.team;
      const onTarget = outcome === 'goal' || ((outcome === 'catch' || outcome === 'parry') && f.onTarget);
      if (onTarget) { p.st.sot++; S.stats[p.team].sot++; }
      if (outcome === 'goal') {
        S.score[p.team]++; p.st.g++; S.stats[p.team].by[f.skind][1]++;
        let assist = '';
        if (S.lastPassFrom >= 0 && S.t - S.lastPassT < 8 && P[S.lastPassFrom].team === p.team && S.lastPassFrom !== p.id) {
          P[S.lastPassFrom].st.as++; assist = '，' + P[S.lastPassFrom].name + '助攻';
        }
        ev('goal', '球进了！' + p.name + '破门' + assist + '！', { team: p.team, key: true, pid: p.r.gid });
        ball.state = 'dead'; ball.fly = null;
        S.restart = { kind: 'celebrate', team: def, x: W / 2, y: H / 2, until: S.t + 5, taker: -1 };
      } else if (outcome === 'miss') {
        ev('miss', ball.z >= 2.44 ? '皮球越过了横梁。' : '射门偏出了立柱。', { team: p.team, key: true });
        goalKick(def);
      } else if (outcome === 'catch') {
        if (onTarget) hit.st.sv++;
        ev('save', hit.name + '迎球将球抱住。', { team: def, ext: true, onTarget });
        giveBall(hit); S.decide = S.t + rr(1.5, 3);
      } else {
        if (outcome === 'parry') {
          if (onTarget) hit.st.sv++;
        ev('save', hit.name + '伸手把球扑开！', { team: def, key: true, onTarget });
        } else ev('block', hit.name + '挡住了射门。', { team: def, ext: true });
        looseBall(ball.x, ball.y, -dirOf(p.team) * rr(2, 7), rr(-8, 8), def);
      }
    }
    function passTouch(f, b) {
      if (f.kind !== 'pass' || b.z > 1.25 || dist(f.sx, f.sy, b.x, b.y) < 1.3) return false;
      let receiver = null, best = 0.95;
      for (const q of P) {
        if (q.off || q.beaten > S.t || q.id === f.from) continue;
        if (q.team === P[f.from].team && q.id !== f.to) continue;
        const d = dist(q.x, q.y, b.x, b.y);
        if (d < best) { best = d; receiver = q; }
      }
      if (!receiver) return false;
      Object.assign(ball, b);
      if (receiver.team === P[f.from].team) {
        if (f.off.includes(receiver.id)) { callOffside(receiver); return true; }
        if (rnd() < W_().touch + 0.012) { looseBall(b.x, b.y, (b.x - f.sx) * 0.17, (b.y - f.sy) * 0.17, receiver.team); return true; }
        P[f.from].st.pc++; S.stats[receiver.team].pc++;
      } else if (rnd() < 0.25) ev('intercept', receiver.name + '抢在接应球员前断球。', { team: receiver.team });
      giveBall(receiver); return true;
    }
    // Search the actual flight samples for the first point the receiver can reach.
    // Target selection and the player's reaction allowance are still demo decisions.
    function interceptPoint(p, f) {
      for (let i = f.index + 1; i < f.path.ticks; i += 2) {
        const time = (i - f.index) * motion.TICK, b = motion.point(f.path, i);
        if (b.z < (f.kind === 'cross' ? 2.1 : 1.2) && dist(p.x, p.y, b.x, b.y) <= 0.65 + vmax(p) * time) return b;
      }
      return { x: f.tx, y: f.ty };
    }
    function advanceFlight() {
      const f = ball.fly, path = f.path;
      const end = Math.min(path.ticks, Math.round((S.t - f.t0) / motion.TICK));
      while (f.index < end) {
        const a = motion.point(path, f.index), b = motion.point(path, ++f.index);
        if (f.kind === 'shot' && shotContact(f, a, b)) return;
        Object.assign(ball, b);
        if (f.kind !== 'shot' && (b.y < 0 || b.y > H)) { throwIn(1 - S.lastTouch, b.x, b.y); return; }
        if (f.kind !== 'shot' && (b.x < 0 || b.x > W)) {
          const defending = goalX(0) === (b.x < 0 ? 0 : W) ? 1 : 0;
          if (S.lastTouch !== defending) goalKick(defending);
          else { S.stats[1 - defending].cor++; ev('corner', '皮球出底线，角球。', { team: 1 - defending, ext: true }); cornerFor(1 - defending, b.y < H / 2 ? 0 : H); }
          return;
        }
        if (passTouch(f, b)) return;
        if (f.kind === 'cross' && b.z < a.z && b.z <= 1.9 && P.some(q => !q.off && q.role !== 'GK' && dist(q.x, q.y, b.x, b.y) < 1.45)) {
          resolveCross({ ...f, tx: b.x, ty: b.y }); return;
        }
      }
      if (f.index === path.ticks) {
        if (f.kind === 'shot') resolveShot(f, 'miss', null);
        else resolveFly();
      }
    }
    function cornerFor(team, side) {
      const gx = goalX(team);
      const cx = gx === 0 ? 0.5 : W - 0.5, cy = side === 0 ? 0.5 : H - 0.5;
      const cand = P.filter((q) => q.team === team && !q.off && q.role !== 'GK');
      const taker = cand.sort((a, b) => b.a.crn - a.a.crn)[0];
      setRestart('corner', team, cx, cy, { wait: 4, taker: taker.id });
    }
    function goalKick(team) {
      const gk = gkOf(team);
      const gx = ownGoalX(team);
      const s = gx === 0 ? 1 : -1;
      const taker = gk || P.filter((q) => q.team === team && !q.off)[0];
      setRestart('goalkick', team, gx + s * 5.5, H / 2 + (rnd() < 0.5 ? -8 : 8), { wait: 3.5, taker: taker.id });
    }
    function throwIn(team, x, y) {
      const cand = P.filter((q) => q.team === team && !q.off && q.role !== 'GK');
      cand.sort((a, b) => dist(a.x, a.y, x, y) - dist(b.x, b.y, x, y));
      setRestart('throw', team, clamp(x, 2, W - 2), y < H / 2 ? 0 : H, { wait: 2.2, taker: cand[0].id });
    }

    // ---------- 犯规与抢断 ----------
    function sendOff(p) {
      p.r.sentOff = true; p.r.offAt = clockNow();
      p.off = true; p.x = -10; p.y = -10;
      S.stats[p.team].rc++;
      logRids();
    }
    // ---------- 犯规判定，按原版流程移植（见 exe-re findings“Fouls and cards”） ----------
    // 1. 是否鲁莽出脚：原版只在防守者没通过一次决断检定时（rand(决断+5) = 0）才考虑犯规，
    //    再比 rand(40) < 犯规力度；对方形成单刀时门槛更高（rand(40 + rand(决断+5)×10)）。
    //    犯规力度 = rand(肮脏度)，离本方球门远时再加 rand(5)；已吃黄牌的球员多数时候收着踢。
    //    FOUL_GATE 把原版逐帧检定的次数折算到本引擎的对抗次数。
    // 2. 犯规类型：看防守者相对进攻者的方向（迎面 / 身后 / 侧面）、严重程度和力量。
    // 3. 裁判按类型查表：可能漏判，或给口头警告、黄牌、直红；单刀被放倒多半直红。
    //    口头警告过的球员再被警告就是黄牌（原版整场不清除警告）。
    const FOUL_GATE = 0.34, IN_BOX_CARE = 0.17, SEVERE_SCALE = 0.6;
    // 原版 rand(n)（RANDOM::get）：n>0 时 0..n-1；n=0 时恒为 0；n<0 时落在 n..-1，永远不等于 0
    const ri = (n) => (n > 0 ? Math.floor(rnd() * n) : n === 0 ? 0 : n + Math.floor(rnd() * -n));
    // 原版缓存的决断值：有效属性 (比赛评分 + 2×决断)/10 再 ×3/2，比赛评分 ≈ 150 + CA/2
    const decOrig = (r) => (r.raw.cm && r.raw.ca ? Math.round(((150 + r.raw.ca / 2 + 2 * (r.raw.cm.decisions || 10)) / 10) * 1.5) : 36);
    function severity(d) {
      const far = dist(d.x, d.y, ownGoalX(d.team), H / 2) > 40;
      // 已吃黄牌：多数时候（没通过 1/(决断+5) 的冲动检定时除外）整个力度降到很低
      if (d.r.yellow && ri(decOrig(d.r) + 5)) return ri(Math.ceil(d.a.dirt / 8));
      return ri(d.a.dirt) + (far ? ri(5) : 0);
    }
    function isDogso(d, c) {
      // 被犯规者是否正在形成单刀（原版看被犯规者的单刀状态）：持球直面球门，身前除门将外已无防守者
      const gx = goalX(c.team), dG = dist(c.x, c.y, gx, H / 2);
      if (dG > 20 || Math.abs(c.y - H / 2) > 10 || ball.owner !== c.id) return false;
      return !P.some((q) => q.team === d.team && !q.off && q !== d && q.role !== 'GK' && dist(q.x, q.y, gx, H / 2) < dG);
    }
    function foulType(d, c) {
      const gx = goalX(c.team);
      // 原版：rand((黄牌数+1)×1000) < 力度。原版力度函数的返回值反编译时丢失，SEVERE_SCALE 补它的刻度
      const severe = ri((d.r.yellow + 1) * 1000) < severity(d) * SEVERE_SCALE;
      // 进攻者朝球门方向与“进攻者→防守者”方向的夹角：防守者在身前即迎面，在身后即背后
      const ax = gx - c.x, ay = H / 2 - c.y, bx = d.x - c.x, by = d.y - c.y;
      const cos = (ax * bx + ay * by) / ((Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1);
      if (severe && cos > 0.5) return 0x1f7;           // 迎面的危险动作
      if (cos < -0.5) return ri(2) ? 0x1f5 : 0x1f8;     // 从身后
      const str = Math.round((d.r.raw.cm ? d.r.raw.cm.strength || 10 : 12) / 2 + 10);
      return ri(20) < ri(str + 2) ? 0x1f9 : 0x1f8;      // 侧面：身体对抗或普通犯规
    }
    // 返回 { called, card }：card 0 无、1 口头警告、2 黄牌、3 直红、4 破坏得分机会的红牌
    function refJudge(type, b, yel, dogso) {
      switch (type) {
        case 0x1f5:
          if (ri(3 - Math.trunc(b / 2)) === 0) return { called: false, card: 0 };
          if (dogso) return { called: true, card: ri(10 - b) ? 4 : ri((10 - b) * 10) ? 2 : ri(100) ? 1 : 0 };
          return { called: true, card: ri((b + 10) * 1000) === 0 ? 3 : ri((yel + b) * 2 + 2) === 0 ? 2 : ri(10) ? 1 : 0 };
        case 0x1f7:
          if (ri((10 - b) * 20) === 0) return { called: false, card: 0 };
          return { called: true, card: ri(b + 2) ? 3 : ri(b * 3 + 30) ? 2 : ri(50) ? 1 : 0 };
        case 0x1f8:
          if (ri((10 - b) * 2) === 0) return { called: false, card: 0 };
          if (dogso) return { called: true, card: ri(10 - b) ? 4 : ri((10 - b) * 10) ? 2 : ri(10000) ? 1 : 0 };
          return { called: true, card: ri(b * 900 + 5000) === 0 ? 3 : ri(b + 10 + yel * 20) === 0 ? 2 : ri(yel * 5 + 2) ? 1 : 0 };
        case 0x1f9:
          if (ri(7 - Math.trunc(b / 2)) === 0) return { called: false, card: 0 };
          return { called: true, card: ri(b * 1500 + 10000) === 0 ? 3 : ri((b + yel + 1) * 50) === 0 ? 2 : ri((2 - yel) * 5) ? 0 : 1 };
      }
      return { called: true, card: 0 };
    }
    // 一次对抗是否被判犯规；被判则处理牌和定位球并返回 true
    function challengeFoul(d, c) {
      const gx = goalX(c.team);
      const inBox = Math.abs(c.x - gx) < 16.5 && Math.abs(c.y - H / 2) < 20.16;
      const dec = decOrig(d.r);
      // 决断检定：原版的 1/(决断+5)，以决断 35 为基准折算成相对倍数
      if (rnd() >= FOUL_GATE * (inBox ? IN_BOX_CARE : 1) * 40 / (dec + 5)) return false;
      const dogso = isDogso(d, c);
      if (ri(40 + (dogso ? ri(dec + 5) * 10 : 0)) >= severity(d)) return false;
      const b = Math.trunc(ri(S.refL) / 4) - 5;
      const call = refJudge(foulType(d, c), b, d.r.yellow, dogso);
      if (!call.called) return false;
      foul(d, c, call.card);
      return true;
    }
    function giveCard(def, card) {
      if (card === 1 && !def.r.warned) {
        def.r.warned = true;
        ev('warn', `裁判把${def.name}叫过去口头警告。`, { team: def.team, pid: def.r.gid });
        return;
      }
      if (card === 1 || card === 2) {
        def.r.yellow++;
        if (def.r.yellow >= 2) {
          ev('red', `${def.name}吃到第二张黄牌，被罚下场！`, { team: def.team, key: true, pid: def.r.gid });
          sendOff(def);
        } else { ev('yellow', `裁判向${def.name}出示黄牌。`, { team: def.team, pid: def.r.gid }); S.stats[def.team].yc++; }
      } else if (card >= 3) {
        ev('red', card === 4 ? `${def.name}破坏了明显的进球机会，直接红牌！` : `${def.name}动作危险，裁判直接出示红牌！`, { team: def.team, key: true, pid: def.r.gid });
        sendOff(def);
      }
    }
    function foul(def, att, card = 0) {
      def.st.fo++; S.stats[def.team].fo++;
      const gx = goalX(att.team);
      const inBox = Math.abs(att.x - gx) < 16.5 && Math.abs(att.y - H / 2) < 20.16;
      ev('foul', pick([`${def.name}对${att.name}犯规。`, `${def.name}放倒了${att.name}，裁判鸣哨。`]), { team: def.team, ext: inBox });
      if (card) giveCard(def, card);
      // 原版：禁区内的犯规一律判点球
      if (inBox) {
        ev('pen', '点球！裁判果断指向点球点！', { team: att.team, key: true });
        const s = gx === 0 ? 1 : -1;
        const cand = P.filter((q) => q.team === att.team && !q.off && q.role !== 'GK').sort((a, b) => b.a.pen - a.a.pen);
        setRestart('penalty', att.team, gx + s * 11, H / 2, { wait: 5, taker: cand[0].id });
        return;
      }
      // 危险区域的任意球：正面由定位球最好的球员决定直接打门还是传中；侧面一般传中找头球
      const dG = dist(att.x, att.y, gx, H / 2);
      const central = Math.abs(att.y - H / 2) < 14;
      const setPiece = dG < (central ? 32 : 38) && Math.abs(att.x - gx) > 5;
      let taker = att, direct = false, cross = false;
      if (setPiece) {
        taker = P.filter((q) => q.team === att.team && !q.off && q.role !== 'GK').sort((a, b) => b.a.fkk - a.a.fkk)[0];
        if (central && dG < 30 && rnd() < clamp(0.2 + (taker.a.fkk - 10) * 0.04, 0.1, 0.45)) direct = true;
        else if (rnd() < 0.7) cross = true;
        if (direct || cross) ev('fk', `${teams[att.team].name}在危险区域获得任意球。`, { team: att.team, ext: true });
      }
      setRestart('freekick', att.team, clamp(att.x, 1, W - 1), clamp(att.y, 1, H - 1), { wait: direct || cross ? 4 : 2, taker: taker.id, direct, cross });
    }
    function tackle(d, c) {
      d.st.tk++;
      if (challengeFoul(d, c)) return;
      const pWin = clamp(0.42 + (d.a.tck - c.a.drb) * 0.024 + (d.a.str - c.a.str) * 0.008 + (d.r.cond - c.r.cond) * 0.15, 0.15, 0.75);
      if (rnd() < pWin) {
        d.st.tkw++;
        if (rnd() < 0.55) giveBall(d); else looseBall(c.x, c.y, rr(-5, 5), rr(-5, 5), d.team);
        c.beaten = S.t + 0.8;
      } else {
        d.beaten = S.t + 1.6;
        S.decide = Math.min(S.decide, S.t + 0.2);
      }
    }

    // ---------- 持球决策 ----------
    function decide(c) {
      const team = c.team, tac = S.tac[team], m = tac.mentality;
      const gx = goalX(team);
      const s = gx === W ? 1 : -1;
      const nd = nearestOpp(team, c.x, c.y).d;
      const u = tU(team, c.x), v = tV(team, c.y);
      const opts = [];
      const short = S.restrictShort, longOnly = S.restrictLong;
      S.restrictShort = S.restrictLong = false;
      const isGK = c.role === 'GK';
      // 内锋：惯用脚与所在边路相反（右路左脚、左路右脚），持球后内切而不是下底传中
      const inverted = (q) => (q.role === 'RM' && q.a.foot < -3) || (q.role === 'LM' && q.a.foot > 3);
      const wx = W_();
      const offs = offsideSet(team);
      // 控球本身的价值：保住球权的选项（传球成功、带球、持球）都加上它，
      // 否则本方半场的传球几乎没有价值，后卫一受压就大脚解围，球权来回易手、强弱队控球率没有差别
      // 只在组织阶段（本方半场到中场）起作用，进入前场后以制造机会为主
      const B = POSS_VALUE * (tac.passing === 'short' ? 1.25 : tac.passing === 'long' ? 0.75 : 1) * clamp((0.72 - u) / 0.3, 0, 1);
      const lineExactCache = [lineExact(0), lineExact(1)];

      // 射门
      const dG = dist(c.x, c.y, gx, H / 2);
      if (!short && !longOnly && !isGK && dG < 34) {
        const { xg } = xgAt(c, c.x, c.y, nd);
        // 好球员少打低质量射门：门槛随“决策”提高
        const minXg = 0.135 - 0.006 * m + (c.a.dec - 12) * 0.002;
        if (dG > 20) {
          // 远射：不用硬门槛（远射 xG 集中在很窄的区间，硬门槛会让远射数量大起大落），
          // 而是随 xG 平滑提高起脚意愿；远射能力越好越愿意尝试
          const lo = 0.03 - 0.004 * m - (tac.longshots === 'more' ? 0.008 : 0);
          let will = clamp((xg - lo) / 0.03, 0, 1) * clamp(0.62 + (c.a.lng - 10) * 0.07, 0.25, 1);
          if (tac.longshots === 'more') will *= 1.6;
          if (tac.longshots === 'less') will = 0;
          const k = 1.1 + (c.a.lng - 12) * 0.06; // 远射还会带来角球和补射机会
          if (rnd() < will) opts.push({ type: 'shot', val: xg * k });
        } else if (xg >= minXg || dG < 7) opts.push({ type: 'shot', val: xg * 0.85 });
      }
      // 传球与直塞
      const maxL = tac.passing === 'short' ? 38 : isGK ? 60 : 50;
      for (const t of mates(c)) {
        if (t.role === 'GK' && u > 0.3) continue;
        if (offs.includes(t.id) && rnd() < Math.min(0.97, 0.64 + c.a.dec * 0.024)) continue; // 传球者看到了越位
        const tx = t.x + t.vx * 0.5, ty = t.y + t.vy * 0.5;
        const L = dist(c.x, c.y, tx, ty);
        if (L < 4 || L > maxL) continue;
        if (short && L > 22) continue;
        if (longOnly && L < 25) continue;
        const lofted = L > 30 || isGK;
        const lr = laneRisk(team, c.x, c.y, tx, ty);
        const risk = lofted ? lr.risk * 0.45 + 0.1 + wx.loft : lr.risk;
        // 传球成功率：传球能力差异要能体现在控球上（强队控球更多）；被贴身时技术好的球员受影响小
        const pS = clamp(0.975 - 0.005 * L - risk - (12 - c.a.pas) * 0.016 - (nd < 2 ? 0.06 + (12 - c.a.ftc) * 0.006 : 0) - wx.pass, 0.05, 0.97);
        const no = nearestOpp(team, tx, ty).d;
        const crowd = opps(team).filter((q) => dist(q.x, q.y, tx, ty) < 7).length;
        let V = (threatAt(team, tx, ty) * (no < 2.5 ? 0.7 : no < 5 ? 0.88 : 1)) / (1 + 0.22 * crowd);
        if (L > 28) V *= tac.passing === 'long' ? 1.18 : tac.passing === 'short' ? 0.8 : 1;
        opts.push({ type: 'pass', to: t, tx, ty, p: pS, lr, lofted, val: pS * (V + B) - (1 - pS) * lossAt(team, c.x, c.y) });

        const ut = tU(team, t.x);
        // 直塞需要对方防线身后有足够空间（低位防守时几乎没有）
        const behind = Math.abs(gx - wX(team, lineExactCache[team])) - 5;
        if (tac.through && behind > 7 && !short && !isGK && ['ST', 'RM', 'LM', 'CM'].includes(t.role) && ut > u + 0.05 && ut > 0.55) {
          const ax = clamp(t.x + s * Math.min(rr(6, 11), behind - 1), 8, W - 8), ay = clamp(t.y + (H / 2 - t.y) * 0.25, 6, H - 6);
          const L2 = dist(c.x, c.y, ax, ay);
          if (L2 < 42) {
            const lr2 = laneRisk(team, c.x, c.y, ax, ay);
            const space = nearestOpp(team, ax, ay).d;
            const pace = (t.a.pac - nearestOpp(team, t.x, t.y).p.a.pac) * 0.008;
            const p2 = clamp(0.8 - 0.006 * L2 - lr2.risk * 1.1 - (12 - c.a.pas) * 0.016 + Math.min(space, 8) * 0.025 + pace - 0.17 - wx.pass, 0.04, 0.8);
            const V2 = threatAt(team, ax, ay) * 1.1 * (tac.passing === 'short' ? 0.92 : 1);
            opts.push({ type: 'through', to: t, tx: ax, ty: ay, p: p2, lr: lr2, val: p2 * (V2 + B) - (1 - p2) * lossAt(team, c.x, c.y) });
          }
        }
      }
      // 传中
      if (!short && !isGK && Math.abs(v - 0.5) > 0.18 && u > 0.55) {
        const box = P.filter((q) => q.team === team && !q.off && q !== c && Math.abs(q.x - gx) < 24 && Math.abs(q.y - H / 2) < 16);
        if (box.length) {
          const tg = pick(box);
          // 传向抢点队员身前的空当：近点、点球点附近
          const tgt = { x: gx - s * clamp(Math.abs(tg.x - gx) - rr(4, 9), 5, 13), y: lerp(tg.y, H / 2, 0.3) };
          const pW = 0.22 + Math.min(box.length, 3) * 0.1 + (c.a.crs - 10) * 0.01 - wx.loft;
          const early = u < 0.72 ? 0.8 : 1;
          opts.push({ type: 'cross', to: tg, val: pW * 0.3 * early * (inverted(c) ? 0.7 : 1) * (tac.passing === 'long' ? 1.12 : 1) * (u > 0.8 ? 1.2 : 1), tx: clamp(tgt.x + rr(-2, 2), 2, W - 2), ty: clamp(tgt.y + rr(-2.5, 2.5), H / 2 - 12, H / 2 + 12) });
        }
      }
      // 带球推进 / 过人
      if (!isGK && !longOnly) {
        const wide = ['RM', 'LM', 'RB', 'LB'].includes(c.role) && Math.abs(v - 0.5) > 0.25 && !(inverted(c) && u > 0.6);
        const ahx = clamp(c.x + s * 7, 2, W - 2);
        const ahy = clamp(c.y + (H / 2 - c.y) * (wide ? 0.02 : inverted(c) && u > 0.6 ? 0.3 : u > 0.7 ? 0.35 : 0.08), 3, H - 3);
        let front = null, fd = 1e9;
        for (const q of opps(team)) {
          const dx = (q.x - c.x) * s, dd = dist(q.x, q.y, c.x, c.y);
          if (dx > -0.5 && dd < 6 && Math.abs(q.y - c.y) < dd * 0.9 + 0.5 && dd < fd) { fd = dd; front = q; }
        }
        // 离球门 22 米内继续带球的收益要打折：防守球员和门将都在收缩，带不到那么近
        const mk = (1 + 0.06 * m + (wide && u > 0.55 ? 0.08 : 0)) * (dG < 22 && !wide ? 0.72 : 1);
        if (!front) opts.push({ type: 'carry', tx: ahx, ty: ahy, val: (threatAt(team, ahx, ahy) * 0.97 + 0.002) * mk + B });
        else if (!short) {
          const pT = clamp(0.36 + (c.a.drb - front.a.tck) * 0.024 + (c.a.pac - front.a.pac) * 0.01 + (c.r.cond - front.r.cond) * 0.15, 0.15, 0.65);
          opts.push({ type: 'carry', tx: ahx, ty: ahy, front, pT, val: (pT * threatAt(team, ahx, ahy) - (1 - pT) * lossAt(team, c.x, c.y)) * mk + pT * B });
        }
      }
      // 解围：压力越大越想大脚解围；判断好的球员更愿意组织出球（4.1.4：好球员少传碰运气的长传）
      if (!isGK && u < 0.3 && nd < 3.5) opts.push({ type: 'clear', val: B * 0.3 + (0.002 + (3.5 - nd) * 0.0028) * clamp(1.5 - c.a.dec * 0.04, 0.8, 1.3) * (1.35 - u) * (tac.passing === 'long' ? 1.3 : 1) });
      if (!isGK && !short && !longOnly) opts.push({ type: 'hold', val: (threatAt(team, c.x, c.y) + B) * (nd < 2.5 ? 0.6 : 0.88) });

      const noise = 0.0045 * (1.7 - c.a.dec / 20) * (1 + (1 - c.r.cond) * 1.5);
      let best = null, bv = -1e9;
      for (const o of opts) { const v2 = o.val + gauss() * noise; if (v2 > bv) { bv = v2; best = o; } }
      execute(c, best || { type: 'clear' });
    }

    function execute(c, o) {
      const team = c.team;
      const gx = goalX(team);
      const s = gx === W ? 1 : -1;
      switch (o.type) {
        case 'shot': shoot(c); break;
        case 'pass':
        case 'through': {
          c.st.pa++; S.stats[team].pa++;
          S.lastPassFrom = c.id; S.lastPassT = S.t;
          if (o.type === 'through') {
            o.to.through = true;
            if (tU(team, o.tx) > 0.72) ev('through', c.name + '送出一脚直塞！', { team, ext: true });
          }
          const err = rnd() < o.p ? 0 : rr(1.5, 7);
          startFly('pass', c, clamp(o.tx + err * gauss(), -3, W + 3), clamp(o.ty + err * gauss(), -3, H + 3),
            { to: o.to.id, lofted: o.lofted });
          break;
        }
        case 'cross': {
          c.st.pa++; S.stats[team].pa++; S.stats[team].cr++;
          S.lastPassFrom = c.id; S.lastPassT = S.t;
          ev('cross', pick([`${c.name}从边路传中。`, `${c.name}起球传向禁区！`, `${c.name}送出一脚弧线球。`]), { team, ext: true });
          const dev = W_().wind ? 4 : 1.5 + (14 - c.a.crs) * 0.25;
          startFly('cross', c, o.tx + rr(-dev, dev), o.ty + rr(-dev, dev), { lofted: true, aim: o.to ? o.to.id : -1 });
          break;
        }
        case 'carry':
          if (o.front && dist(o.front.x, o.front.y, c.x, c.y) < 4) {
            const d = o.front;
            d.st.tk++;
            if (rnd() < o.pT) {
              d.beaten = S.t + 1.8;
              if (tU(team, c.x) > 0.6 && rnd() < 0.35) ev('dribble', pick([`${c.name}晃过了${d.name}！`, `${c.name}一个变向摆脱${d.name}。`]), { team, ext: true });
            } else {
              d.st.tkw++;
              if (challengeFoul(d, c)) break;
              if (rnd() < 0.5) giveBall(d); else looseBall(c.x, c.y, rr(-4, 4), rr(-4, 4), d.team);
              c.beaten = S.t + 0.8;
              break;
            }
          }
          S.directRestart = false;
          S.carry = { tx: o.tx, ty: o.ty };
          S.decide = S.t + rr(0.5, 0.9);
          break;
        case 'clear': {
          // 解围尽量找最靠前的队友
          const fw = mates(c).filter((q) => q.role !== 'GK').sort((a, b) => tU(team, b.x) - tU(team, a.x))[0];
          let tx = clamp(c.x + s * rr(30, 45), 5, W - 5), ty = clamp(c.y + rr(-20, 20), 4, H - 4);
          if (fw && rnd() < 0.6 && Math.abs(fw.x - c.x) < 55) { tx = clamp(fw.x + rr(-6, 6), 3, W - 3); ty = clamp(fw.y + rr(-7, 7), 3, H - 3); }
          startFly('clear', c, tx, ty, { lofted: true });
          break;
        }
        default:
          S.carry = null;
          S.decide = S.t + rr(0.35, 0.7);
      }
    }

    function resolveFly() {
      const f = ball.fly;
      if (f.kind === 'cross') { resolveCross(f); return; }
      const dx = f.tx - f.sx, dy = f.ty - f.sy, L = Math.hypot(dx, dy) || 1;
      const rk = 1 / W_().roll;
      if (f.kind === 'clear') { rebound(f); return; }
      const r = f.to >= 0 ? P[f.to] : null;
      // 门将出击扑掉身后球
      const gkD = gkOf(1 - P[f.from].team);
      if (r && r.through && gkD && dist(gkD.x, gkD.y, f.tx, f.ty) < 1.7 && rnd() < 0.35 + gkD.a.rush * 0.01) {
        ev('claim', `${gkD.name}果断出击，抢在${r.name}之前把球没收。`, { team: gkD.team, ext: true });
        r.through = false; giveBall(gkD); S.decide = S.t + rr(1.2, 2);
        return;
      }
      if (r && !r.off && dist(r.x, r.y, f.tx, f.ty) < 3.2) {
        if (r.team === P[f.from].team) {
          if (f.off.includes(r.id)) { callOffside(r); return; }
          // 停球失误（雨雪天更明显）
          if (rnd() < clamp(0.02 + (12 - r.a.ftc) * 0.004, 0.005, 0.05) + W_().touch * (1.3 - r.a.ftc * 0.03)) {
            looseBall(f.tx, f.ty, (dx / L) * 3 * rk, (dy / L) * 3 * rk, r.team);
            if (W_().touch > 0.03 && rnd() < 0.3) ev('touch', `${r.name}停球失误，湿滑的场地让球溜走了。`, { team: r.team });
            return;
          }
          P[f.from].st.pc++; S.stats[r.team].pc++;
        }
        giveBall(r);
      } else {
        if (f.lofted) rebound(f); else looseBall(f.tx, f.ty, (dx / L) * 3.5 * rk, (dy / L) * 3.5 * rk, S.lastTouch);
      }
    }

    function resolveCross(f) {
      const team = P[f.from].team;
      const gk = gkOf(1 - team);
      if (gk && dist(gk.x, gk.y, f.tx, f.ty) < 1.9 && rnd() < (0.1 + gk.a.gka * 0.008) * W_().catchK) {
        ev('claim', `${gk.name}出击将球没收。`, { team: 1 - team, ext: true });
        giveBall(gk); S.decide = S.t + rr(1.5, 2.5);
        return;
      }
      const near = P.filter((q) => !q.off && q.role !== 'GK' && dist(q.x, q.y, f.tx, f.ty) < 2.3);
      if (!near.length) {
        if (f.tx < 0 || f.tx > W || f.ty < 0 || f.ty > H) { goalKick(1 - team); return; }
        rebound(f); return;
      }
      let tot = 0;
      const w = near.map((q) => { const x = (Math.pow(q.a.hea / 10, 2) * (q.team === team ? 1.05 : 1.05)) / (0.5 + dist(q.x, q.y, f.tx, f.ty)); tot += x; return x; });
      let r = rnd() * tot, win = near[0];
      for (let i = 0; i < near.length; i++) { r -= w[i]; if (r <= 0) { win = near[i]; break; } }
      if (win.team === team) {
        if (f.off.includes(win.id)) { callOffside(win); return; }
        P[f.from].st.pc++; S.stats[team].pc++;
        ball.x = f.tx; ball.y = f.ty;
        const d = dist(f.tx, f.ty, goalX(team), H / 2);
        const xg = clamp(0.27 * Math.exp(-(d - 6) / 6) * (0.65 + win.a.hea * 0.03), 0.02, 0.4);
        // 争到头球也不一定能直接攻门：位置越远、头球越差，越可能只是摆渡/回做
        if (d < 17 && rnd() < clamp(0.62 + (win.a.hea - 10) * 0.04 - (d - 8) * 0.02, 0.3, 0.9)) shoot(win, { header: true, xg });
        else { looseBall(f.tx, f.ty, rr(-3, 3), rr(-3, 3), team); }
      } else {
        const s = goalX(team) === W ? -1 : 1;
        if (rnd() < 0.18) {
          ev('clear', `${win.name}把球顶出了底线。`, { team: win.team });
          S.stats[team].cor++; ev('corner', `${teams[team].name}获得角球。`, { team, ext: true });
          cornerFor(team, f.ty < H / 2 ? 0 : H);
          return;
        }
        if (f.corner || rnd() < 0.5) ev('clear', `${win.name}头球解围。`, { team: win.team });
        looseBall(f.tx, f.ty, s * rr(8, 14), rr(-6, 6), win.team);
      }
    }

    // ---------- 跑位 ----------
    function targetsAndMove() {
      // 两阶段更新：先按同一时刻的位置算出所有人的目标，再统一移动。
      // 逐个移动会让后处理的一方（客队）看到对手本帧的新位置，等于反应零延迟，镜像对局中客队明显占优。
      const moves = [];
      const mv = (p, tx, ty, k) => { moves.push(p, tx, ty, k); };
      const carrier = ball.state === 'own' ? P[ball.owner] : null;
      const bx = ball.state === 'fly' ? ball.fly.tx : ball.x;
      const by = ball.state === 'fly' ? ball.fly.ty : ball.y;
      const offL = [offsideLine(0), offsideLine(1)];
      const chase = [null, null], cover = [null, null];
      for (let t = 0; t < 2; t++) {
        if (S.restart) break;
        const defending = S.possTeam !== t || ball.state === 'loose';
        if (!defending) continue;
        const bu = tU(t, bx);
        const press = S.tac[t].press;
        const cand = P.filter((q) => q.team === t && !q.off && q.role !== 'GK' && q.beaten < S.t);
        cand.sort((a, b) => dist(a.x, a.y, bx, by) - dist(b.x, b.y, bx, by));
        const limit = press === 'high' ? 1.1 : press === 'low' ? 0.6 : S.tac[t].mentality < 0 ? 0.72 : 1.1; // 在本方多深的区域内上抢（本方视角纵深）
        const own = 1 - bu; // 球离本方球门的“纵深”（本方视角下球的位置）
        const near = cand[0] && dist(cand[0].x, cand[0].y, bx, by) < 7;
        if (ball.state === 'loose' || 1 - own < limit || near) chase[t] = cand[0] || null;
        if (press !== 'low' || 1 - own < 0.45) cover[t] = cand[1] || null;
      }
      if (ball.state === 'loose') {
        for (let t = 0; t < 2; t++) {
          const cand = P.filter((q) => q.team === t && !q.off && q.role !== 'GK');
          cand.sort((a, b) => dist(a.x, a.y, ball.x, ball.y) - dist(b.x, b.y, ball.x, ball.y));
          chase[t] = cand[0];
        }
      }
      for (const p of P) {
        if (p.off) continue;
        let tx, ty, urgent = false;
        const team = p.team, m = ment(team);
        const poss = S.possTeam === team && ball.state !== 'loose';
        const bu = tU(team, ball.x), bv = tV(team, ball.y);
        if (p === carrier) {
          if (S.carry) { tx = S.carry.tx; ty = S.carry.ty; urgent = true; }
          else { tx = p.x + (goalX(team) - p.x) * 0.02; ty = p.y; }
          mv(p, clamp(tx, 1, W - 1), clamp(ty, 1, H - 1), urgent ? 0.82 : 0.3);
          continue;
        }
        const rt = S.restart ? restartTarget(p) : null;
        if (rt) { mv(p, rt.x, rt.y, 0.9); continue; }
        if (S.restart && S.restart.kind === 'kickoff') { mv(p, p.x, p.y, 0.2); continue; }
        if (p.role === 'GK') {
          const u = poss ? 0.05 + 0.08 * bu : 0.012 + 0.04 * bu;
          tx = wX(team, u); ty = wY(team, 0.5 + (bv - 0.5) * 0.22);
          if (ball.state === 'loose' && dist(ball.x, ball.y, ownGoalX(team), H / 2) < 15) { tx = ball.x; ty = ball.y; urgent = true; }
          // 对方带球逼近：门将出击封角度，出击意识越好站得越靠前
          if (carrier && carrier.team !== team) {
            const gx = ownGoalX(team), dc = dist(carrier.x, carrier.y, gx, H / 2);
            if (dc < 20) {
              const out = clamp(2 + p.a.rush * 0.25, 2.5, 6.5), k = Math.min(out / dc, 0.92);
              tx = gx + (carrier.x - gx) * k; ty = H / 2 + (carrier.y - H / 2) * k; urgent = dc < 12;
            }
          }
          if (ball.state === 'fly' && ball.fly.kind === 'shot' && P[ball.fly.from].team !== team) {
            // Meet the shot on the keeper's current depth line. The ball may pass him before he gets there.
            const f = ball.fly, k = clamp((p.x - f.sx) / (f.tx - f.sx || 1), 0, 1);
            const aim = motion.point(f.path, Math.round(k * f.path.ticks));
            tx = p.x; ty = S.t - f.t0 < 0.24 ? p.y : clamp(aim.y, H / 2 - GOAL_HALF - 1, H / 2 + GOAL_HALF + 1);
            urgent = true;
          }
          if (ball.state === 'fly' && ball.fly.kind === 'pass' && ball.fly.to >= 0 && P[ball.fly.to].through && P[ball.fly.to].team !== team && dist(ball.fly.tx, ball.fly.ty, ownGoalX(team), H / 2) < 22) { tx = ball.fly.tx; ty = ball.fly.ty; urgent = true; }
          mv(p, tx, ty, urgent ? 1 : 0.55);
          continue;
        }
        let u, v;
        if (poss) {
          const isD = ['CB', 'RB', 'LB'].includes(p.role);
          // 进攻心态：除前锋外整体前压；防守心态：只让后卫留在后面，不影响中前场的组织
          u = 0.1 + p.u0 * 0.62 + 0.32 * (bu - 0.4) + (m > 0 ? (p.role === 'ST' ? 0 : 0.025) : m < 0 ? (isD ? -0.035 : 0) : 0);
          v = 0.5 + (p.v0 - 0.5) * 0.95 + 0.18 * (bv - 0.5);
          if (S.t > p.runUntil) {
            p.runUntil = S.t + rr(2.5, 6);
            const fwd = p.role === 'ST' ? 0.06 : ['RM', 'LM'].includes(p.role) ? 0.05 : p.role === 'CM' ? 0.04 : 0.02;
            p.ru = rr(-0.03, fwd); p.rv = rr(-0.07, 0.07);
            // 跑位时机失误：偶尔冲过对方防线
            if (['ST', 'RM', 'LM'].includes(p.role) && bu > 0.45 && rnd() < 0.11 + (20 - p.a.otb) * 0.012) p.misUntil = S.t + rr(1.5, 3);
          }
          u += p.ru; v += p.rv;
          if (bu > 0.55 && ['RM', 'LM'].includes(p.role)) u += 0.13;
          // 球在中路前场：无球跑动好的边前卫斜插肋部
          if (bu > 0.62 && Math.abs(bv - 0.5) < 0.2 && ['RM', 'LM'].includes(p.role) && p.a.otb > 12) { u += 0.012 * (p.a.otb - 12); v = lerp(v, 0.5, 0.3); }
          if (bu > 0.6 && ['RB', 'LB'].includes(p.role)) u += 0.05 + 0.03 * m;
          if (p.flag === 'hold') u -= 0.06;
          const wideBall = Math.abs(bv - 0.5) > 0.24 && bu > 0.6;
          if (p.role === 'ST' && bu > 0.5) u = Math.max(u, offL[team] - 0.03 - (p.flag === 'deep' ? 0.04 : 0));
          if (p.flag === 'runner' && bu > 0.65) u += 0.12 + 0.03 * m;
          if (wideBall) {
            // 边路有球：前锋和后插中场冲进禁区抢点（近点 / 远点 / 点球点）
            const near = bv < 0.5 ? 0.42 : 0.58, far = bv < 0.5 ? 0.6 : 0.4;
            if (p.role === 'ST') { u = Math.max(u, 0.9); v = p.flag === 'deep' ? far : near; }
            else if (p.flag === 'runner') { u = Math.max(u, 0.86); v = 0.5; }
            else if ((p.role === 'RM' && bv > 0.6) || (p.role === 'LM' && bv < 0.4)) { u = Math.max(u, 0.86); v = bv < 0.5 ? 0.68 : 0.32; }
          }
          // 跑位时机失误：这段时间里球员真的越过了对方防线（而不只是放宽上限）
          if (p.misUntil > S.t && !p.through) u = Math.max(u, offL[team] + 0.02);
          else if (!p.through) u = Math.min(u, offL[team] - 0.008);
        } else {
          const k = clamp((bu - 0.12) / 0.7, 0, 1);
          const shift = 0.03 * (m > 0 ? 1 : 0) + (S.tac[team].press === 'high' ? 0.04 : 0);
          u = lerp(0.085 + p.u0 * 0.3, 0.3 + p.u0 * 0.48, k) + shift * (['CB', 'RB', 'LB'].includes(p.role) ? 0.5 : 1);
          // 防线下限：除非球已进入禁区，后卫不退到 11 米以内
          if (['CB', 'RB', 'LB'].includes(p.role) && bu > 0.13) u = Math.max(u, 0.105);
          if (p.role === 'ST') u = Math.max(u, 0.4 - (p.flag === 'deep' ? 0.04 : 0)); // 前锋留在前面做反击支点
          v = 0.5 + (p.v0 - 0.5) * (m < 0 ? 0.52 : 0.62) + 0.24 * (bv - 0.5);
          // 防守心态：中前场回收，与后防线保持紧凑
          if (m < 0 && !['CB', 'RB', 'LB'].includes(p.role)) u = Math.min(u, lerp(0.085 + p.u0 * 0.3, 0.3 + p.u0 * 0.48, k) - (p.role === 'ST' ? 0 : 0.02));
          // 球在本方危险区域的边路：后防线退到禁区内，护住中路
          if (bu < 0.33 && Math.abs(bv - 0.5) > 0.24 && ['CB', 'RB', 'LB'].includes(p.role)) {
            u = Math.min(u, 0.07 + p.u0 * 0.3);
            if (p.role === 'CB') v = lerp(v, 0.5 + (p.v0 - 0.5) * 0.4, 0.6);
          }
        }
        u = clamp(u, 0.03, 0.96); v = clamp(v, 0.03, 0.97);
        tx = wX(team, u); ty = wY(team, v);
        if (!poss && ['CB', 'RB', 'LB'].includes(p.role) && tU(team, ball.x) < 0.6) {
          let mk = null, md = 11;
          for (const q of opps(team)) { const d = dist(q.x, q.y, tx, ty); if (d < md && q.role !== 'GK') { md = d; mk = q; } }
          // 盯人越好贴得越紧
          const tight = 0.35 + p.a.mrk * 0.02;
          if (mk) { const gx = ownGoalX(team); tx = lerp(tx, mk.x + (gx - mk.x) * 0.06, tight); ty = lerp(ty, mk.y, tight); }
        }
        if (ball.state === 'fly' && ball.fly.to === p.id) { const aim = interceptPoint(p, ball.fly); tx = aim.x; ty = aim.y; urgent = true; }
        else if (ball.state === 'fly' && ball.fly.kind === 'cross' && p.role !== 'GK' && (ball.fly.aim === p.id || dist(p.x, p.y, ball.fly.tx, ball.fly.ty) < 11)) { const aim = interceptPoint(p, ball.fly); tx = aim.x; ty = aim.y; urgent = true; }
        else if (p.through && poss) { tx = clamp(p.x + (goalX(team) - p.x) * 0.3, 1, W - 1); urgent = true; }
        if (chase[team] === p) {
          if (carrier) { const gx = ownGoalX(team); tx = carrier.x + (gx - carrier.x) * 0.03; ty = carrier.y; }
          else { tx = bx; ty = by; }
          urgent = true;
        } else if (cover[team] === p && carrier) {
          const gx = ownGoalX(team), L = dist(carrier.x, carrier.y, gx, H / 2) || 1;
          const k2 = tU(team, carrier.x) < 0.5 ? 3 : S.tac[team].press === 'high' ? 4.5 : 6;
          tx = carrier.x + ((gx - carrier.x) / L) * k2; ty = carrier.y + ((H / 2 - carrier.y) / L) * k2;
        }
        mv(p, tx, ty, urgent ? 1 : 0.62);
      }
      for (let i = 0; i < moves.length; i += 4) move(moves[i], moves[i + 1], moves[i + 2], moves[i + 3]);
    }
    function move(p, tx, ty, intensity) {
      const vm = vmax(p) * (p.beaten > S.t ? 0.6 : 1);
      const dx = tx - p.x, dy = ty - p.y;
      const d = Math.hypot(dx, dy);
      const sp = Math.min(vm * intensity, d * 1.4);
      if (d > 0.12) p.heading = motion.turn(p.heading, motion.bearing(dx, dy));
      const accel = Math.min(1, 3.2 * DT);
      const speed = Math.hypot(p.vx, p.vy);
      const nextSpeed = speed + (sp - speed) * accel;
      p.vx = nextSpeed * motion.speedComponent(p.heading, 0);
      p.vy = nextSpeed * motion.speedComponent(p.heading, 1);
      p.x = clamp(p.x + p.vx * DT, -2, W + 2); p.y = clamp(p.y + p.vy * DT, -2, H + 2);
      // 体能消耗：跑得越快越累，体能属性越好越耐跑
      const spd = Math.hypot(p.vx, p.vy) / 8;
      p.r.cond = Math.max(0.3, p.r.cond - DT * (0.000028 + spd * spd * 0.00009) * (1.3 - 0.03 * p.a.sta) * (2 - W_().speed));
    }

    // ---------- 换人与战术 ----------
    function applyFormation(team, name) {
      const f = FORMATIONS[name];
      if (!f) return false;
      S.tac[team].formation = name;
      const slots = P.filter((p) => p.team === team);
      const gk = slots[0];
      setSlot(gk, f[0]);
      // 按自然位置分配：先同类，再相邻类；同类内按左右顺序配对
      const players = slots.slice(1).map(p => ({ p, nat: p.r.nat, v: p.v0 }));
      const targets = f.slice(1).map((fs, i) => ({ fs, i, cls: CLASS[fs[2]] }));
      const assign = new Array(10).fill(null);
      const used = new Set();
      const order = [['D', ['D']], ['A', ['A']], ['M', ['M']], ['D', ['M', 'A']], ['A', ['M', 'D']], ['M', ['D', 'A']]];
      for (const [cls, from] of order) {
        const ts = targets.filter((t) => t.cls === cls && !assign[t.i]).sort((a, b) => a.fs[1] - b.fs[1]);
        for (const fc of from) {
          const ps = players.filter((x) => !used.has(x) && x.nat === fc).sort((a, b) => a.v - b.v);
          while (ts.length && ps.length) {
            const t = ts.shift(); const pl = ps.shift();
            assign[t.i] = pl; used.add(pl);
          }
        }
      }
      for (let i = 0; i < 10; i++) if (!assign[i]) { const pl = players.find((x) => !used.has(x)); assign[i] = pl; used.add(pl); }
      // Keep identity, velocity, and any in-flight pass attached to the same player.
      for (let i = 0; i < assign.length; i++) setSlot(assign[i].p, f[i + 1]);
      return true;
    }

    function substitute(team, outGid, inGid) {
      if (S.ended || S.subs[team] >= MAX_SUBS) return 'no-subs';
      const slot = P.find((p) => p.team === team && !p.off && p.r.gid === outGid);
      const rin = R[team].find((r) => r.gid === inGid);
      if (!slot || !rin || rin.played) return 'invalid';
      const rout = slot.r;
      rout.subOff = true; rout.offAt = clockNow();
      rin.played = true; rin.onAt = clockNow(); rin.cond = 1;
      attach(slot, rin);
      S.subs[team]++;
      ev('sub', `${teams[team].name}换人：${rin.name}替换${rout.name}。`, { team, ext: true });
      logRids();
      if (!aiCall) snapshot(); // 改动后立即存快照，之后回退不会丢掉这次改动
      return 'ok';
    }

    const MENT_NAME = { '-1': '防守', 0: '均衡', 1: '进攻' };
    const PASS_NAME = { short: '短传渗透', mixed: '长短结合', long: '长传冲吊' };
    const PRESS_NAME = { low: '收缩防守', normal: '正常逼抢', high: '高位逼抢' };
    function setTactics(team, change) {
      const tac = S.tac[team];
      const msgs = [];
      if (change.formation && change.formation !== tac.formation) { applyFormation(team, change.formation); msgs.push(`阵型改为 ${change.formation}`); }
      if (change.mentality !== undefined && change.mentality !== tac.mentality) { tac.mentality = change.mentality; msgs.push(`心态改为${MENT_NAME[change.mentality]}`); }
      if (change.passing && change.passing !== tac.passing) { tac.passing = change.passing; msgs.push(`传球改为${PASS_NAME[change.passing]}`); }
      if (change.press && change.press !== tac.press) { tac.press = change.press; msgs.push(PRESS_NAME[change.press]); }
      if (change.through !== undefined && change.through !== tac.through) { tac.through = change.through; msgs.push(change.through ? '多打直塞' : '减少直塞'); }
      if (change.longshots && change.longshots !== tac.longshots) { tac.longshots = change.longshots; msgs.push({ more: '多尝试远射', less: '减少远射', normal: '远射正常' }[change.longshots]); }
      if (msgs.length) ev('tactic', `${teams[team].name}战术调整：${msgs.join('，')}。`, { team, ext: true });
      if (msgs.length && !aiCall) snapshot();
    }

    // 电脑托管：换人和心态调整
    let aiCall = false;
    function aiManage(team) {
      aiCall = true;
      try { aiManageInner(team); } finally { aiCall = false; }
    }
    function aiManageInner(team) {
      const c = clockNow() / 60;
      const diff = S.score[team] - S.score[1 - team];
      const tac = S.tac[team];
      if (c > 70 && diff < 0 && tac.mentality < 1) setTactics(team, { mentality: 1 });
      if (c > 76 && diff <= -2 && tac.formation !== '4-3-3') setTactics(team, { formation: '4-3-3' });
      if (c > 80 && diff === 1 && tac.mentality > -1) setTactics(team, { mentality: -1 });
      if (c > 55 && S.subs[team] < MAX_SUBS && S.restart && S.restart.kind !== 'penalty') {
        const on = P.filter((p) => p.team === team && !p.off && p.role !== 'GK');
        on.sort((a, b) => a.r.cond - b.r.cond);
        const tired = on[0];
        const threshold = c > 75 ? 0.86 : 0.8;
        if (tired && (tired.r.cond < threshold || (c > 70 && diff < 0 && tired.r.nat !== 'A' && S.subs[team] < 2))) {
          const bench = R[team].filter((r) => !r.played && r.nat !== 'G');
          const wantAtt = diff < 0 && c > 65;
          const same = bench.find((r) => r.nat === (wantAtt ? 'A' : tired.r.nat)) || bench.find((r) => r.nat === tired.r.nat) || bench[0];
          if (same) substitute(team, tired.r.gid, same.gid);
        }
      }
    }

    // ---------- 主循环（单步） ----------
    function snapshot() {
      snaps.push({ t: S.t, state: structuredClone({ P, R, ball, S }), fl: frames.length, el: events.length, rl: ridLog.length });
    }
    function step() {
      if (S.ended) return;
      if (S.step % Math.round(SNAP_EVERY / DT) === 0 && (!snaps.length || snaps[snaps.length - 1].t < S.t - 1e-9)) snapshot();
      S.step++; S.t = S.step * DT;

      if (S.half === 1 && S.t >= S.htAt && ball.state !== 'fly') {
        ev('ht', `半场结束，${teams[0].name} ${S.score[0]}-${S.score[1]} ${teams[1].name}。`, { ext: true });
        S.half = 2; S.clock0 = S.t;
        S.ftAt = S.t + HALF_LEN + Math.round(rr(60, 240));
        for (const t of R) for (const r of t) if (!r.subOff && !r.sentOff) r.cond = Math.min(1, r.cond + 0.06);
        kickoffSetup(1);
        ev('kickoff', '下半场比赛开始。', { team: 1, ext: true });
      }
      if (S.half === 2 && S.t >= S.ftAt && ball.state !== 'fly') {
        ev('ft', `全场比赛结束！${teams[0].name} ${S.score[0]}-${S.score[1]} ${teams[1].name}`, { key: true });
        S.ended = true;
        return;
      }
      for (let t = 0; t < 2; t++) if (S.ai[t] && S.t - S.lastAI[t] > 20) { S.lastAI[t] = S.t; aiManage(t); }

      if (ball.state === 'dead' && S.restart && S.t >= S.restart.until) {
        if (S.restart.kind === 'celebrate') kickoffSetup(S.restart.team); else doRestart();
      }

      if (ball.state === 'fly') {
        advanceFlight();
      } else if (ball.state === 'loose') {
        if (ball.hop) {
          const path = ball.hop.path;
          const index = Math.min(path.ticks, Math.round((S.t - ball.hop.start) / motion.TICK));
          Object.assign(ball, motion.point(path, index));
          if (index === path.ticks) { ball.hop = null; ball.z = 0; }
        } else {
          ball.x += ball.vx * DT; ball.y += ball.vy * DT;
          const friction = Math.max(0, 1 - 1.1 * W_().roll * DT);
          ball.vx *= friction; ball.vy *= friction;
        }
        if (ball.y < 0 || ball.y > H) throwIn(1 - S.lastTouch, ball.x, ball.y < 0 ? 0 : H);
        else if (ball.x < 0 || ball.x > W) {
          const defTeam = ball.x < 0 ? (dirOf(0) > 0 ? 0 : 1) : dirOf(0) > 0 ? 1 : 0;
          if (S.lastTouch === defTeam) { S.stats[1 - defTeam].cor++; ev('corner', `${teams[1 - defTeam].name}获得角球。`, { team: 1 - defTeam, ext: true }); cornerFor(1 - defTeam, ball.y < H / 2 ? 0 : H); }
          else goalKick(defTeam);
        } else {
          let best = null, bd = 1.1;
          for (const p of P) { if (p.off) continue; const d = dist(p.x, p.y, ball.x, ball.y); if (d < bd) { bd = d; best = p; } }
          if (best && ball.z < 1.2) giveBall(best);
        }
      }

      if (ball.state !== 'dead') S.poss[S.possTeam] += DT;
      targetsAndMove();
      if (ball.state === 'own') atFoot(P[ball.owner]);

      if (ball.state === 'own') {
        const c = P[ball.owner];
        // 越靠近本方球门，防守球员上抢越坚决
        const tkRate = 0.45 + (tU(c.team, c.x) > 0.66 ? 0.5 : 0);
        for (const q of P) {
          if (q.off || q.team === c.team || q.beaten > S.t || q.role === 'GK') continue;
          if (dist(q.x, q.y, c.x, c.y) < 1.8 && rnd() < tkRate * DT) { tackle(q, c); break; }
        }
        const gkD = ball.state === 'own' ? gkOf(1 - c.team) : null;
        if (gkD && ball.owner === c.id && dist(gkD.x, gkD.y, c.x, c.y) < 1.8 && rnd() < (0.2 + gkD.a.rush * 0.03) * DT * 3) {
          ev('claim', pick([`${gkD.name}果断出击，扑在${c.name}脚下把球没收！`, `${gkD.name}勇敢出击，封住了${c.name}的去路。`]), { team: gkD.team, ext: true });
          giveBall(gkD); S.decide = S.t + rr(1.2, 2);
        }
        if (ball.state === 'own' && ball.owner === c.id) {
          const u = tU(c.team, c.x);
          if (u > 0.68 && S.t - S.lastAttackEv[c.team] > 25 && S.t - S.lastEvT > 6) {
            S.lastAttackEv[c.team] = S.t;
            const counter = S.gainedAtU < 0.45 && S.t - S.possSince < 9;
            ev('attack', counter ? pick([`${teams[c.team].name}发动快速反击！`, `${c.name}带球长驱直入，反击机会！`]) : pick([`${c.name}带球杀入前场。`, `${c.name}在禁区前沿寻找机会。`, `${teams[c.team].name}在对方半场组织进攻。`]), { team: c.team, ext: true });
          }
          if (S.carry && S.t < S.decide) {
            const s2 = goalX(c.team) === W ? 1 : -1;
            for (const q of P) {
              if (q.off || q.team === c.team || q.beaten > S.t) continue;
              if ((q.x - c.x) * s2 > 0 && dist(q.x, q.y, c.x, c.y) < 3) { S.decide = S.t; break; }
            }
          }
          if (S.t >= S.decide) decide(c);
        }
      }

      recordFrame();
    }
    function recordFrame() {
      const fr = new Float32Array(3 + 44);
      fr[0] = ball.x; fr[1] = ball.y; fr[2] = ball.z;
      for (const p of P) { fr[3 + p.id * 2] = p.off ? NaN : p.x; fr[4 + p.id * 2] = p.off ? NaN : p.y; }
      frames.push(fr); owners.push(ball.state === 'own' ? ball.owner : -1); clocks.push(clockNow());
    }

    function runUntil(t) { while (!S.ended && S.t < t) step(); }
    function rewindTo(t) {
      let i = snaps.length - 1;
      while (i > 0 && snaps[i].t > t) i--;
      const sn = snaps[i];
      ({ P, R, ball, S } = structuredClone(sn.state));
      frames.length = sn.fl; owners.length = sn.fl; clocks.length = sn.fl;
      events.length = sn.el; ridLog.length = sn.rl;
      snaps.length = i + 1;
      while (S.t < t - 1e-6 && !S.ended) step();
    }

    // ---------- 查询 ----------
    function ratingOf(r) {
      const s = r.st;
      const acc = s.pa ? s.pc / s.pa : 0.75;
      let v = 6.4 + s.g * 0.8 + s.as * 0.5 + s.kp * 0.08 + s.sot * 0.08 + s.tkw * 0.03 + (acc - 0.75) * 2 - s.fo * 0.05 - r.yellow * 0.2;
      const gk = r.nat === 'G';
      if (gk) v = 6.5 + s.sv * 0.25 - S.score[1 - r.team] * 0.3;
      if (r.nat === 'D') v -= S.score[1 - r.team] * 0.15;
      v += (S.score[r.team] - S.score[1 - r.team]) * 0.12;
      v += (((r.gid * 2654435761) >>> 0) % 50) / 100 - 0.25; // 稳定的小扰动
      if (r.sentOff) v -= 1;
      const mins = ((r.offAt >= 0 ? r.offAt : clockNow()) - Math.max(0, r.onAt)) / 60;
      if (mins < 20) v = 6 + (v - 6) * 0.5;
      return clamp(Math.round(v * 10) / 10, 3, 10);
    }
    function teamInfo(team) {
      const slotOf = new Map(P.filter((p) => p.team === team && !p.off).map((p) => [p.r.gid, p]));
      return {
        tactics: { ...S.tac[team] }, subsLeft: MAX_SUBS - S.subs[team], ai: S.ai[team],
        roster: R[team].map((r) => ({
          gid: r.gid, name: r.name, num: r.num, nat: r.nat, cond: r.cond, yellow: r.yellow, sentOff: r.sentOff,
          played: r.played, subOff: r.subOff, onPitch: slotOf.has(r.gid), role: slotOf.has(r.gid) ? slotOf.get(r.gid).role : null,
          slot: slotOf.has(r.gid) ? slotOf.get(r.gid).id : -1, goals: r.st.g, rating: r.played ? ratingOf(r) : null,
        })),
      };
    }
    function ridsAt(fi) {
      let lo = 0, hi = ridLog.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ridLog[mid].fi <= fi) lo = mid; else hi = mid - 1; }
      return ridLog[lo].ids;
    }
    const nameOf = (gid) => (gid >= 0 ? R[gid >> 4][gid & 15].name : '');
    const numOf = (gid) => (gid >= 0 ? R[gid >> 4][gid & 15].num : 0);

    init();
    kickoffSetup(0);
    recordFrame();
    ev('kickoff', `${teams[0].name}开球，比赛开始！`, { team: 0, ext: true });
    ev('weather', `天气：${WEATHER[S.weather].desc}`, { ext: false });

    return {
      W, H, hz: 1 / DT, frames, owners, clocks, events,
      get t() { return S.t; }, get ended() { return S.ended; }, get weather() { return S.weather; },
      get weatherName() { return WEATHER[S.weather].name; },
      get score() { return S.score.slice(); }, get stats() { return S.stats; }, get subsUsed() { return S.subs.slice(); },
      setAI(team, on) { S.ai[team] = !!on; snapshot(); },
      runUntil, rewindTo, substitute, setTactics, teamInfo, ridsAt, nameOf, numOf,
      poss() { const tot = S.poss[0] + S.poss[1] || 1; return [S.poss[0] / tot, S.poss[1] / tot]; },
    };
  }

  // 兼容旧接口：一次性模拟整场
  function simulateMatch(home, away, seed, opts = {}) {
    const m = createMatch(home, away, { seed, ai: [true, true], ...opts });
    m.runUntil(1e9);
    return m;
  }

  const api = { createMatch, simulateMatch, retailMotion: motion.retail, FORMATIONS: Object.keys(FORMATIONS), WEATHER: Object.fromEntries(Object.entries(WEATHER).map(([k, v]) => [k, v.name])) };
  if (typeof module !== 'undefined') module.exports = api;
  else root.CM_ENGINE = api;
})(this);
