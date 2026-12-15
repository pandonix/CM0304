// Texts of the player's single-match page (stream P6-T1).
//
// KEYS: the English strings the exe passes to its translate call on the
// tactics screen and its dialogs; play-gen.js takes their Chinese from the
// 4.1.5 .ltf at build time (with every text of tactics.xml and the
// instruction panels). OWN: our own ids for the parts the original does not
// have in this form (the club pool screen), in our own words; also the
// fallback when a key is missing from the .ltf.
(function (root) {
  'use strict';
  const KEYS = [
    'Tactics', '<%team#1-short> Tactics', 'Back To Match', 'Confirm', 'Undo Last', 'Cancel', 'Team Selection',
    'Return to match?', 'You have made tactical changes.', 'Do you want to keep these changes and return to the match?',
    'Cancel Changes?', 'Do you want to discard all your changes?', 'Modified', 'Waiting', 'Yes', 'No',
    '<%team#1-short> Team Instructions', '<%team#1-short> Set Piece Instructions', 'Team Instructions',
    'Mixed', 'Normal', 'Stand Off', 'Kick Off', 'Go To Match', 'Home', 'Away', 'Search:', 'Club', 'Clubs', 'Squad',
    'Match Setup', 'Processing', 'Waiting...', 'Opposition', 'Player', 'Goalkeeper', 'Select',
    'Ask Assistant To Pick', 'Default Team Selection',
    // P6-LOOK: the captain tag (005c4e30) and the message boxes' button (panels/dialog.xml)
    'Capt<COMMENT short for captain>', 'OK', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
    // P6-FLOW: the box shown while a confirmed change goes in (005bd760);
    // both .ltf lines have no string number, so they go by their key
    'Processing...\\n\\nPlease wait',
  ];
  // P6-S: the substitution boxes of the tactics screen (008f33e0, 005bdc60),
  // by their string number in the 4.1.5 Chinese .ltf (play-gen.js copies
  // the text as '#<n>'); the OWN entry of the same id is the fallback
  const LTF_IDS = { sub_title: 9758, sub_no_more: 9759, sub_outfield: 16567, no_keeper_title: 11773, no_keeper: 15900,
    injured_title: 11775, injured: 15789,
    // P6-FLOW: the "Return to match?" box body (0095c470): one, two, three
    // substitutions, more (with the count as a word, 00977b20 -> .ltf),
    // no captain, a new captain, tactics, set piece takers
    ret_sub1: 9332, ret_sub2: 9752, ret_sub3: 9753, ret_subs_n: 9331, ret_capt_none: 9335, ret_capt: 9336,
    ret_tactics: 11764, ret_set_pieces: 9337,
    num_4: 5884, num_5: 5885, num_6: 5886, num_7: 5887, num_8: 5888, num_9: 5889, num_10: 5890, num_11: 5891,
    // P6-PROF: the hover box of a name in the Player Ratings panel and the
    // tactics list ("Select to view <%person#1-full>{s} profile")
    prof_hint: 14857 };
  const OWN = {
    play_title: '单场比赛', play_sub: '选择两支球队，选定你执教的一方，然后安排阵容和战术',
    pool_box: '球队', pool_count: '{n} 支球队 · {m} 场开球档案', pool_save: '存档', pool_fixture: '对阵',
    pool_temp: '临时球队池：每个开球档案的两队固定配对（等待 P6-N1 的球队池）',
    pick_home: '主队', pick_away: '客队', you_manage: '你执教', start_match: '下一步：阵容与战术',
    choose_home: '先选主队', choose_away: '再选客队', no_pair: '这两队没有现成的开球档案（需要 P6-N1）',
    loading_match: '正在准备比赛…', load_failed: '比赛数据载入失败',
    sub_pending: '换人已提交，等待引擎执行（P6-O1）', engine_pending: '引擎尚未接入此类指令（等待 P6-O1）；改动只保留在界面上',
    mark_red: '已罚下', mark_injured: '受伤', mark_knock: '轻伤', mark_yellow: '黄牌', mark_two_yellows: '两黄变红', mark_sub_on: '换上', mark_sub_off: '换下',
    sub_title: '换人', sub_no_more: '换人名额已用完', sub_outfield: '场上球员不能再换了；只能换上守门员', no_keeper_title: '缺少门将',
    no_keeper: '场上没有门将', injured_title: '有球员受伤', injured: '受伤球员还在场上', OK: '确定', no_subs_left: '换人名额已用完', mock_mode: '模拟驱动（界面测试）',
    pool_count_new: '{n} 支球队 · {m} 种可踢的对阵（新比赛：从两队各自的开球档案组合，浏览器里生成）',
    prematch_applied: '赛前战术已写入比赛（球队指令）', prematch_rebuild: '按赛前战术重新生成开球…',
    prematch_lineup_pending: '赛前更换首发、位置暂不能进入比赛（原版在建队时按阵容重算球队强度，尚未解码完）；改动只保留在界面上',
    // P6-FLOW: not on the ticker any more (the original's ticker keeps the
    // fixture); kept for the page's own log (api.notes, console)
    change_applied: '改动已在停球时进入比赛', change_waiting: '等待下一次停球…',
    // P6-FLOW fallbacks of the box texts above (our own words)
    ret_sub1: '<%person#1> 换下 <%person#2>。', ret_sub2: '<%person#1> 换下 <%person#2>，<%person#3> 换下 <%person#4>。',
    ret_sub3: '<%person#1> 换下 <%person#2>，<%person#3> 换下 <%person#4>，<%person#5> 换下 <%person#6>。',
    ret_subs_n: '本次共换人 <%number#1-text> 次。', ret_capt_none: '未指定队长，由 <%person#1> 担任。', ret_capt: '队长改为 <%person#1>。',
    ret_tactics: '战术有改动。', ret_set_pieces: '定位球主罚人有改动。',
    num_4: '4', num_5: '5', num_6: '6', num_7: '7', num_8: '8', num_9: '9', num_10: '10', num_11: '11',
    positions_pending: '位置与个人指令的改动尚未接入引擎；改动只保留在界面上',
    // P6-PROF: our own words (the original has no such line)
    prof_hint: '查看 <%person#1> 的资料', prof_no_data: '比赛数据里没有这一项',
    formation: '阵型', versus: '对', not_available: '暂不可用', pool_date: '最近一场', drag_hint: '拖动号码按钮可交换位置或换人', go_to_match: '进入比赛',
  };
  const TX = () => (root.CMText || (typeof require === 'function' ? require('./text-zh.js') : null));
  let ORIG = {};
  function install(lang) { ORIG = lang || {}; }
  const strip = s => String(s).replace(/<COMMENT[^>]*>/g, '').replace(/\[COMMENT[^\]]*\]/g, '');
  // An original key (the .ltf's Chinese, or the English with the field
  // markers filled), or one of our own ids.
  function t(key, vars) {
    const id = LTF_IDS[key] != null ? '#' + LTF_IDS[key] : null;
    let s = id && ORIG[id] != null ? ORIG[id] : ORIG[key] != null ? ORIG[key] : OWN[key] != null ? OWN[key] : key;
    if (vars) {
      s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
      s = s.replace(/<%team#1[^>]*>/g, vars.team != null ? vars.team : '');
      // P6-FLOW: persons 1..6 of a sentence (0095c470); a field the
      // original leaves unset stays empty
      if (vars.persons) s = s.replace(/<%person#(\d)[^>]*>/g, (m, n) => (vars.persons[n - 1] != null ? vars.persons[n - 1] : ''));
      s = s.replace(/<%person#1[^>]*>/g, vars.person != null ? vars.person : '');
      s = s.replace(/\{s\}/g, '');                // P6-PROF: the English possessive marker
      s = s.replace(/<%number#(\d)[^>]*>/g, (m, n) => (vars['n' + n] != null ? vars['n' + n] : m));
    }
    return strip(s).trim();
  }
  const has = key => ORIG[key] != null;
  const api = { KEYS, OWN, LTF_IDS, install, t, has, TX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPlayText = api;
})(this);
