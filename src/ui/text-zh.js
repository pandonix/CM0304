// Chinese interface text.
//
// First choice is the original's own translation: the 4.1.5 Chinese edition
// ships `data/languages/Chinese (Simplified).ltf` (UTF-16LE, "KEY: <English
// string the exe passes to its translate call 00977690>" then "STR-n:
// <Chinese>"). build.py (gen-data.js) extracts the keys listed in ORIGINAL_KEYS
// below and the XML texts, and the screen installs them with setOriginal().
// Keys keep the exe's "<COMMENT ...>" suffixes, which are not shown.
//
// Our own translation (T) is only the fallback for keys the .ltf lacks or
// leaves empty, and for our own ids; player and club names stay original.
(function (root) {
  'use strict';
  const T = {
    // match.xml panel titles
    'Overview': '概况', 'Match Stats': '比赛统计', 'Action Zones': '活动区域', '2D Pitch': '2D 球场',
    'Report': '战报', 'Home Stats': '主队统计', 'Player Ratings': '球员评分', 'Latest Scores': '最新比分',
    'League Table': '积分榜', 'Away Stats': '客队统计', 'Debug': '调试', 'Last 5 Mins': '最近 5 分钟',
    // match controls.xml
    'start': '开始', 'Home Tactics': '主队战术', 'Away Tactics': '客队战术', 'Incidents': '事件',
    'Speed': '速度', 'Fast': '快', 'Normal': '正常', 'Slow': '慢',
    'Highlights': '观看方式', 'Full Match': '全场', 'Extended': '扩展精彩', 'Key': '关键时刻', 'Only Commentary': '仅文字解说',
    // cm4 menu bar.xml
    'Manager': '经理', 'Change Player': '更换玩家', 'Competitions': '赛事', 'Nations & Clubs': '国家与俱乐部',
    'Screen History': '浏览记录', 'Game Options': '游戏选项', 'go to previous screen': '上一页', 'go to next screen': '下一页',
    'continue game': '继续游戏',
    // built by the exe
    'pause': '暂停', 'resume': '继续', 'options': '选项', 'tactics_of': '{team}战术', 'stats_of': '{team}统计',
    'first_half': '上半场', 'second_half': '下半场', 'half_time': '中场休息', 'full_time': '全场结束',
    'extra_time': '加时赛', 'penalties': '点球大战', 'not_started': '未开始',
    // panels
    'shots': '射门', 'on_target': '射正', 'corners': '角球', 'fouls': '犯规', 'offsides': '越位',
    'yellow': '黄牌', 'red': '红牌', 'possession': '控球率', 'free_kicks': '任意球', 'throw_ins': '界外球',
    'goals': '进球', 'own_goal': '乌龙球', 'penalty': '点球', 'missed_penalty': '罚失点球', 'injury': '伤病',
    'substitution': '换人', 'man_of_match': '全场最佳', 'incident': '事件',
    'pos': '位置', 'player': '球员', 'rating': '评分', 'no': '号', 'team': '球队', 'played': '赛', 'won': '胜',
    'drawn': '平', 'lost': '负', 'gf': '进', 'ga': '失', 'gd': '净', 'pts': '分',
    'left': '左路', 'centre': '中路', 'right': '右路', 'att_third': '进攻三区', 'mid_third': '中场', 'def_third': '防守三区',
    'report_locked': '比赛结束后可查看战报',
    'pitch_waiting': '2D 球场：等待渲染层（src/render）',
    'sub_title': '{team}：换人', 'sub_off': '换下', 'sub_on': '换上', 'confirm': '确定', 'cancel': '取消',
    'sub_done': '已提交换人', 'not_available': '比赛中不可用',
    'commentary_placeholder': '（占位解说：未找到原版 events.cfg）',
    'Previous': '上一个', 'End Highlight': '结束集锦', 'Replay': '重放', 'Real Time': '实时',
    'replay_of': '重放：{when}',
    // match picker (picker.js, P3-UI2)
    'pick_title': '选择比赛', 'pick_count': 'JS 引擎实时比赛 · 共 {n} 场样本比赛', 'pick_box': '样本比赛',
    'pick_save': '存档', 'pick_date': '日期', 'pick_home': '主队', 'pick_score': '比分', 'pick_away': '客队',
    'pick_half': '半场', 'pick_check': '核对', 'pick_equal': '一致', 'pick_differs': '不一致', 'pick_archive': '编号',
    'pick_check_hint': '逐帧与原版一致；赛后 MATCH_STATS 对照：{target}', 'pick_play': '开始比赛',
    'pick_empty': '没有比赛：请先运行 node tools/match-oracle/js_worlds.js', 'versus': '对', 'back_to_pick': '返回比赛列表',
    'pick_unknown': '（未具名球队）',
    // keys the original .ltf lacks (league table header)
    '<< Previous': '<< 上一个', 'Drawn': '平', 'For': '进球', 'Against': '失球', 'Pld': '赛', 'Very Slow': '很慢', 'Very Fast': '很快',
  };

  // Our ids -> the English string the exe translates for the same text.
  const ALIAS = {
    pause: 'Pause', resume: 'Play', options: 'Options', tactics_of: '<%team#1-short> Tactics',
    stats_of: '<%team#1-short> Stats', first_half: 'First Half', second_half: 'Second Half',
    half_time: 'Half Time', extra_time: 'Extra Time', not_started: 'Kick Off',
    shots: 'Shots', on_target: 'On Target', corners: 'Corners', fouls: 'Fouls', offsides: 'Offsides',
    yellow: 'Yellow Cards', red: 'Red Cards', possession: 'Possession', free_kicks: 'Free Kicks',
    throw_ins: 'Throw-Ins', goals: 'Goals', injury: 'Injury', substitution: 'Substitution', team: 'Team',
  };

  // English keys the screen and panels look up in the original .ltf. Names
  // with <COMMENT ...> are exactly as the exe passes them (strings next to
  // the panel builders, addresses in the hand-back notes).
  const ORIGINAL_KEYS = [
    'Overview', 'Match Stats', 'Action Zones', '2D Pitch', 'Report', 'Home Stats', 'Player Ratings',
    'Latest Scores', 'League Table', 'Away Stats', 'Debug', 'Last 5 Mins', 'start', 'Home Tactics',
    'Away Tactics', 'Incidents', 'Speed', 'Fast', 'Normal', 'Slow', 'Highlights', 'Full Match', 'Extended',
    'Key', 'Only Commentary', 'Manager', 'Change Player', 'Competitions', 'Nations & Clubs', 'Screen History',
    'Game Options', 'go to previous screen', 'go to next screen', 'continue game',
    'Pause', 'Play', 'Options', '<%team#1-short> Tactics', '<%team#1-short> Stats', 'First Half',
    'Second Half', 'Half Time', 'Full Time', 'Extra Time', 'Kick Off', 'Possession', 'Team', 'Goals',
    'Injury', 'Substitution',
    // MATCH_STATS_PANEL rows (005b2190)
    'Shots', 'On Target', 'Off Target', 'Corners', 'Free Kicks', 'Throw-Ins', 'Fouls', 'Offsides',
    'Passes Completed', 'Crosses Completed', 'Tackles Won', 'Headers Won', 'Yellow Cards', 'Red Cards',
    // MATCH_TEAM_STATS_PANEL header (005b3630) and stat abbreviations / hints (008c1d00, 008c1ef0)
    'No.', 'Squad Number', 'C.<COMMENT - cards>', 'Cards', 'Name', 'Inf.', 'Info',
    'Pas', 'Cmp', 'Key<COMMENT - key passes>', 'Tck', 'Won<COMMENT - tackles won>', 'Key<COMMENT - key tackles>',
    'Hea', 'Won<COMMENT - headers won>', 'Key<COMMENT - key headers>', 'Ast', 'Sho<COMMENT - shots>',
    'Sot<COMMENT - shots on target>', 'Int<COMMENT - interceptions>', 'Run', 'Off<COMMENT - offsides>', 'Fou',
    'Fld', 'Con<COMMENT - condition>', 'Rat<COMMENT - rating>', 'Gls',
    'Pass Attempts', 'Key Passes', 'Tackles Attempted', 'Key Tackles', 'Headers Attempted', 'Key Headers',
    'Assists', 'Shots Attempted', 'Shots On Goal', 'Interceptions Made', 'Runs Past Opponent', 'Offside',
    'Fouls Made', 'Fouls Against', 'Condition', 'Rating',
    '<%person#1> (c)<COMMENT - marker to show captain of team>',
    // match time box periods (008d2390, P4-W4)
    'ET Kick Off', 'ET Half Time', 'ET First Half', 'ET Second Half', 'Penalties', 'Abandoned',
    'Full Time<COMMENT - end of match>',
    // the half-time score line with extra time and penalties (005a4ff0, P4-W4;
    // the .ltf keys drop the exe's leading space)
    'HT <%number#1>-<%number#2>', '/ FT <%number#1>-<%number#2> ET <%number#3>-<%number#4>',
    'Pens <%number#1>-<%number#2>', 'Penalty Shoot-out',
    // BOTH_MATCH_INCIDENTS_PANELS (005a2d00, 005a4ff0, 005a4710)
    'Match Incidents', 'Fixture', 'Competition', 'Date', 'Referee', 'Venue', 'Weather', 'Attendance',
    'Unknown Stadium', 'Unknown<COMMENT referee>', 'Score at half time: <%number#1>-<%number#2>',
    'pen <%number#1>', '<%string#1 player name> injured',
    // fixture box values (005a4ff0): long date (00976400), weather (006ded50), venue
    '<%string#1 day of month> <%number#1-nth day of month> <%string#2 month> <%number#2 year>',
    'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
    'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
    'November', 'December', 'Breezy', 'Gusty', 'Strong Wind', 'Gale', 'Dry', 'Wet', 'Drizzle', 'Shower',
    'Downpour', 'Sleet', 'Hail', 'Light Snow', 'Heavy Snow', '\u00b0C', '<%stadium#1>, <%city#1>',
    '<%string#1 player name> own goal',
    '<%string#1 player name> missed penalty', '<%string#1 player name> sent off',
    '<%string#1 player name> scored', '<%string#1 player name> missed',
    // highlights bar (MATCH_HIGHLIGHTS_PANEL) and viewing
    'Replay', 'Previous', '< Previous', 'Next >', 'Real Time', 'End Highlight', 'Stop Highlights',
    'Exit Highlight', 'Exit Highlights', 'Exit Replay', 'Very Slow', 'Slow', 'Fast', 'Very Fast', 'Highlights',
    // other panels: report (005a9b40), action zones (005916b0), latest scores, league table
    'Match Report', 'Waiting for match report...', 'There is no match report available.', '<%number#1> min',
    '<%string#1 - Match period, e.g.First Half> Action Zones', 'Overall', '<%comp#1-short> Latest',
    'Pos', 'Played', 'Won', 'Drawn', 'Lost', 'For', 'Against', 'Points', 'Goal Difference',
    // LEAGUE_STAGE_PANEL (006f6770) headings and hints (007e1250)
    'Pos<(league position)>', 'League Position', 'Inf<(league info)>', '<%number#1-nth>',
    'Pld<(games played)>', 'Won<(games won)>', 'Drn<games drawn>', 'Lst<(games lost)>', 'For<(goals for)>',
    'Ag<(goals against)>', 'G.D.<(goals difference)>', 'Pts<(points)>', 'Games Played', 'Games Won',
    'Games Drawn', 'Games Lost', 'Goals For', 'Goals Against',
    // pitch icon letters (009f84d0, 009f8570)
    'R<COMMENT - referee pitch icon>', 'A<COMMENT - assistant referee pitch icon>', 'P<COMMENT - physio pitch icon>',
  ];

  // P4-W6: the Options menu (0059ef80), the report's View Highlights popup
  // (005a95d0) and the highlights bar speeds (005a1e70)
  ORIGINAL_KEYS.push('Replays<COMMENT - match screen replays menu>', 'No', 'Yes', 'Medium', 'Save', 'View Highlights',
    'Goals', 'Key', 'Extended', 'Very Slow', 'Very Fast', 'Real Time', 'Exit Replay', 'Exit Highlights', 'Exit Highlight');

  let ORIG = {};
  function setOriginal(map) { ORIG = map || {}; }
  const strip = s => String(s).replace(/<COMMENT[^>]*>/g, '');
  function lookup(key) {
    const k = Object.prototype.hasOwnProperty.call(ALIAS, key) ? ALIAS[key] : key;
    if (ORIG[k]) return ORIG[k];
    if (Object.prototype.hasOwnProperty.call(T, key)) return T[key];
    return strip(k);
  }
  // Fills {name} (our templates) and the original's <%team#1-short> style
  // fields with vars.team, <%number#n> with vars.n<n>, <%string#1...> with vars.s1.
  function t(key, vars) {
    let s = lookup(key);
    if (vars) {
      s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
      s = s.replace(/<%team#1[^>]*>/g, vars.team != null ? vars.team : '');
      s = s.replace(/<%person#1[^>]*>/g, vars.person != null ? vars.person : '');
      s = s.replace(/<%number#(\d)[^>]*>/g, (m, n) => (vars['n' + n] != null ? vars['n' + n] : m));
      s = s.replace(/<%string#(\d)[^>]*>/g, (m, n) => (vars['s' + n] != null ? vars['s' + n] : ''));
      s = s.replace(/<%stadium#1[^>]*>/g, vars.stadium != null ? vars.stadium : '');
      s = s.replace(/<%city#1[^>]*>/g, vars.city != null ? vars.city : '');
    }
    return strip(s);
  }
  const fromOriginal = key => !!ORIG[Object.prototype.hasOwnProperty.call(ALIAS, key) ? ALIAS[key] : key];

  // Parses the .ltf text: returns { key: chinese } for the wanted keys.
  function parseLtf(text, wanted) {
    const want = wanted ? new Set(wanted) : null;
    const out = {};
    let key = null;
    for (const raw of text.split(/\r?\n/)) {
      if (raw.startsWith('KEY: ')) { key = raw.slice(5); continue; }
      const m = /^STR-\d+: ?(.*)$/.exec(raw);
      if (m && key != null) {
        if ((!want || want.has(key)) && m[1] !== '') out[key] = m[1];
        key = null;
      }
    }
    return out;
  }

  const api = { t, TEXT: T, ALIAS, ORIGINAL_KEYS, setOriginal, parseLtf, fromOriginal };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMText = api;
})(this);
