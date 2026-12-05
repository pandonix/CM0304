// Chinese interface text. Keys are the English strings of the original XML
// (titles, button texts, menu items) or our own ids for text the exe builds
// in code. Our own translation; player and club names stay in the original.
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
  };
  function t(key, vars) {
    let s = Object.prototype.hasOwnProperty.call(T, key) ? T[key] : key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
    return s;
  }
  const api = { t, TEXT: T };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMText = api;
})(this);
