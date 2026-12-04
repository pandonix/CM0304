// Demo 用球队数据：2003/04 赛季阿森纳 vs 切尔西。
// 能力值为 1–20 的演示数值，不是原版数据；号码按位置编排（1 门将、2 右后卫……替补从 12 号起）。
// 属性：pac 速度 pas 传球 fin 射门 lng 远射 drb 盘带 tck 抢断 hea 头球 dec 决策 pos 站位 sta 体能 gk 门将能力
// pos 字段：球员的自然位置，D 后卫 / M 中场 / A 前锋 / G 门将，用于换阵型和换人时安排位置
(function (root) {
  function p(name, nat, a) {
    return { name, nat, ...a };
  }

  const arsenal = {
    name: '阿森纳',
    short: 'ARS',
    color: '#d6101c',
    gkColor: '#2b2b2b',
    formation: '4-4-2',
    players: [
      p('莱曼', 'G', { pac: 9, pas: 10, fin: 2, lng: 2, drb: 3, tck: 4, hea: 6, dec: 13, pos: 14, sta: 12, gk: 16 }),
      p('劳伦', 'D', { pac: 14, pas: 13, fin: 6, lng: 7, drb: 12, tck: 15, hea: 11, dec: 13, pos: 14, sta: 15, gk: 1 }),
      p('阿什利·科尔', 'D', { pac: 17, pas: 13, fin: 7, lng: 6, drb: 14, tck: 15, hea: 10, dec: 13, pos: 14, sta: 16, gk: 1 }),
      p('科洛·图雷', 'D', { pac: 16, pas: 10, fin: 5, lng: 5, drb: 9, tck: 15, hea: 14, dec: 12, pos: 14, sta: 16, gk: 1 }),
      p('索尔·坎贝尔', 'D', { pac: 14, pas: 11, fin: 6, lng: 5, drb: 8, tck: 18, hea: 17, dec: 15, pos: 17, sta: 14, gk: 1 }),
      p('永贝里', 'M', { pac: 15, pas: 14, fin: 13, lng: 11, drb: 15, tck: 9, hea: 10, dec: 14, pos: 12, sta: 15, gk: 1 }),
      p('维埃拉', 'M', { pac: 14, pas: 16, fin: 11, lng: 12, drb: 15, tck: 18, hea: 15, dec: 16, pos: 16, sta: 17, gk: 1 }),
      p('吉尔伯托', 'M', { pac: 12, pas: 15, fin: 8, lng: 10, drb: 11, tck: 16, hea: 13, dec: 15, pos: 17, sta: 15, gk: 1 }),
      p('皮雷', 'M', { pac: 14, pas: 17, fin: 15, lng: 14, drb: 17, tck: 7, hea: 8, dec: 16, pos: 12, sta: 13, gk: 1 }),
      p('博格坎普', 'A', { pac: 11, pas: 19, fin: 16, lng: 14, drb: 17, tck: 4, hea: 12, dec: 19, pos: 10, sta: 11, gk: 1 }),
      p('亨利', 'A', { pac: 20, pas: 15, fin: 19, lng: 15, drb: 19, tck: 4, hea: 12, dec: 17, pos: 9, sta: 15, gk: 1 }),
    ],
    bench: [
      p('基翁', 'D', { pac: 12, pas: 10, fin: 5, lng: 4, drb: 7, tck: 17, hea: 16, dec: 15, pos: 16, sta: 12, gk: 1 }),
      p('帕洛尔', 'M', { pac: 12, pas: 13, fin: 9, lng: 12, drb: 11, tck: 14, hea: 10, dec: 13, pos: 13, sta: 17, gk: 1 }),
      p('埃杜', 'M', { pac: 12, pas: 15, fin: 11, lng: 15, drb: 12, tck: 13, hea: 11, dec: 14, pos: 14, sta: 14, gk: 1 }),
      p('维尔托德', 'A', { pac: 15, pas: 13, fin: 15, lng: 12, drb: 15, tck: 5, hea: 9, dec: 13, pos: 9, sta: 14, gk: 1 }),
      p('卡努', 'A', { pac: 11, pas: 15, fin: 15, lng: 12, drb: 16, tck: 4, hea: 14, dec: 15, pos: 9, sta: 10, gk: 1 }),
    ],
  };

  const chelsea = {
    name: '切尔西',
    short: 'CHE',
    color: '#1c3fae',
    gkColor: '#e8b400',
    formation: '4-4-2',
    players: [
      p('库迪奇尼', 'G', { pac: 9, pas: 9, fin: 2, lng: 2, drb: 3, tck: 4, hea: 6, dec: 13, pos: 14, sta: 12, gk: 16 }),
      p('约翰逊', 'D', { pac: 15, pas: 12, fin: 6, lng: 6, drb: 12, tck: 13, hea: 11, dec: 11, pos: 12, sta: 15, gk: 1 }),
      p('布里奇', 'D', { pac: 15, pas: 13, fin: 6, lng: 7, drb: 12, tck: 14, hea: 11, dec: 13, pos: 14, sta: 15, gk: 1 }),
      p('加拉斯', 'D', { pac: 15, pas: 12, fin: 5, lng: 5, drb: 10, tck: 16, hea: 15, dec: 14, pos: 16, sta: 15, gk: 1 }),
      p('特里', 'D', { pac: 12, pas: 11, fin: 7, lng: 5, drb: 8, tck: 17, hea: 18, dec: 14, pos: 16, sta: 15, gk: 1 }),
      p('赫雷米', 'M', { pac: 13, pas: 14, fin: 10, lng: 13, drb: 12, tck: 13, hea: 11, dec: 13, pos: 13, sta: 16, gk: 1 }),
      p('马克莱莱', 'M', { pac: 13, pas: 15, fin: 6, lng: 8, drb: 13, tck: 18, hea: 11, dec: 17, pos: 18, sta: 16, gk: 1 }),
      p('兰帕德', 'M', { pac: 13, pas: 16, fin: 15, lng: 17, drb: 13, tck: 13, hea: 12, dec: 15, pos: 14, sta: 19, gk: 1 }),
      p('达夫', 'M', { pac: 17, pas: 14, fin: 13, lng: 11, drb: 18, tck: 6, hea: 8, dec: 14, pos: 12, sta: 14, gk: 1 }),
      p('穆图', 'A', { pac: 15, pas: 14, fin: 15, lng: 13, drb: 16, tck: 5, hea: 10, dec: 13, pos: 10, sta: 13, gk: 1 }),
      p('哈塞尔巴因克', 'A', { pac: 14, pas: 12, fin: 18, lng: 17, drb: 13, tck: 5, hea: 14, dec: 14, pos: 9, sta: 13, gk: 1 }),
    ],
    bench: [
      p('德赛利', 'D', { pac: 11, pas: 12, fin: 5, lng: 5, drb: 8, tck: 17, hea: 16, dec: 16, pos: 17, sta: 12, gk: 1 }),
      p('维隆', 'M', { pac: 11, pas: 18, fin: 12, lng: 16, drb: 14, tck: 10, hea: 9, dec: 15, pos: 12, sta: 12, gk: 1 }),
      p('乔·科尔', 'M', { pac: 14, pas: 14, fin: 12, lng: 12, drb: 17, tck: 7, hea: 8, dec: 12, pos: 11, sta: 14, gk: 1 }),
      p('古德约翰森', 'A', { pac: 13, pas: 15, fin: 15, lng: 13, drb: 14, tck: 6, hea: 14, dec: 15, pos: 10, sta: 14, gk: 1 }),
      p('克雷斯波', 'A', { pac: 14, pas: 13, fin: 17, lng: 13, drb: 14, tck: 4, hea: 15, dec: 14, pos: 9, sta: 12, gk: 1 }),
    ],
  };

  const TEAMS = { arsenal, chelsea };
  if (typeof module !== 'undefined') module.exports = TEAMS;
  else root.CM_TEAMS = TEAMS;
})(this);
