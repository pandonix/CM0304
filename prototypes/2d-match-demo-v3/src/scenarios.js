// Directed passages of play. Positions and timings are authored in metres and seconds.
// Each kick starts at the last sampled ball position. Flights, foot offsets and the
// goal-mouth test use the same motion module as a regular v3 match.
(function (root) {
  'use strict';
  const motion = typeof module !== 'undefined' && module.exports ? require('./motion') : root.CM_MOTION;
  const hz = 1 / motion.TICK;
  const scenes = {
    corner: {
      title: '角球 · 中卫头球', attack: 0, scorer: 4, duration: 7.2, view:{width:48, top:-4, height:50},
      // Slots 0–10 are Arsenal, 11–21 Chelsea, in starting-lineup order.
      lineup: [[12,34],[65,18],[68,51],[88,24],[85,40],[94,43],[74,39],[87,34],[102.5,1.8],[92,28],[95,37],
               [103,32],[99,42],[101,24],[94,34],[88,39],[84,21],[88,32],[90,43],[78,16],[76,49],[50,36]],
      runs: {
        8:[[1.35,104.2,0.9],[2.5,102,3]], 4:[[1.1,86,40],[2.5,93,37.5],[3.9,98.2,32],[4.5,100,31],[6.6,101,23]],
        3:[[1.5,89,24],[3.7,96,25.5]], 5:[[3.9,97,40]], 7:[[3.6,90,33]], 9:[[3.5,98,27]],
        10:[[3.6,100,39],[5,102,38]], 11:[[1.35,103,32],[3.85,102.3,30.7],[4.15,102.7,31.5],[4.9,104.3,34.9]],
        12:[[4,100,40]],13:[[3.9,101,27]],14:[[3.9,96,30]],15:[[1.6,89,39],[3.9,96.2,34.4]],
        16:[[4,86,23]],17:[[4,91,32]],18:[[4,94,41]]
      },
      ball: [
        {until:1.35, spot:[104.55,0.55,0]},
        {until:3.9, to:[98.2,32,1.95], bend:11, lift:3.7},
        {until:4.55, to:[106.35,36.8,0.65], lift:0.15, shot:true}
      ],
      cues: [[0,'setup',8,'{p}摆好角球，中卫坎贝尔从点球点后方准备前插。'],
             [1.35,'corner',8,'{p}开出角球，弧线绕向小禁区前沿。'],
             [2.5,'run',4,'{p}甩开盯防，斜插到中路。'],
             [3.9,'header',4,'{p}抢到落点，迎球甩头攻向远角！']],
      goalText:'{p}头球破门！'
    },
    rebound: {
      title:'下底传中 · 脱手补射', attack:0, scorer:10, duration:12.8, view:{width:51, top:-2, height:48},
      lineup:[[12,34],[57,12],[52,52],[49,25],[45,40],[70,12],[65,34],[73,37],[78,49],[78,27],[76,40],
              [102.5,34],[82,47],[80,11],[85,30],[86,39],[74,43],[76,28],[69,35],[69,17],[47,23],[52,50]],
      runs:{
        5:[[1.3,77.2,10.7],[2.1,80.5,7.7],[3,86,6],[5.1,97.5,5.4],[6.1,102.1,6.6],[7,103,10],[10,99,16]],
        13:[[1.35,81.5,10],[2.2,81.7,11],[3.1,83.5,10.3],[5.2,92,8.5],[6.7,98,8],[8.8,98,17]],
        9:[[3,83,25],[6.1,92,23],[8.1,97,26],[10,99,26.5]],
        10:[[3,80,39],[5.8,87.5,37.8],[7.7,91.3,35.7],[8.4,93.5,34.6],[9.4,97.15,32.6],[10,99,34],[12.3,102,40]],
        11:[[5.2,102.3,32.7],[6.1,102.2,31.6],[7.3,101.5,30.3],[7.9,100.3,29.7],[8.25,100.3,29.7],[8.95,99.8,29.9],[9.65,99.9,30.4],[10.25,101.2,32.3]],
        1:[[6.2,75,12]],6:[[7.5,75,31]],7:[[9,85,37]],8:[[8,88,45],[10.2,92,44]],
        12:[[8.1,94,42]],14:[[6.2,91,28],[8.1,95,28],[9.8,97.7,29.6]],
        15:[[6.2,91.1,38.5],[8.2,94,38],[9.9,95.9,35.6]],16:[[8,84,40]],17:[[8,86,31]],18:[[8,80,34]],19:[[5,83,15]]
      },
      ball:[
        {until:6.1, carry:5}, {until:7.9, to:[100.45,29.5,1.25], bend:7, lift:2.9},
        {until:8.25, hold:11}, {until:9.4, to:[97.5,32.7,0.18], lift:0.25},
        {until:10.1, to:[106.25,36.4,0.55], lift:0.28, shot:true}
      ],
      cues:[[0,'dribble',5,'{p}在边线附近拿球，布里奇上前封堵。'],
            [2.35,'beat',5,'{p}把球趟向外侧，加速甩开布里奇。'],
            [6.1,'cross',5,'{p}下底传中，球飞向门将身前。'],
            [7.9,'keeperTouch',11,'{p}出击，双手扑到来球！'],
            [8.25,'spill',11,'{p}脱手，球落向小禁区前。'],
            [9.4,'reboundShot',10,'{p}抢在后卫身前，迎着落球补射！']],
      goalText:'{p}补射破门！'
    },
    distance: {
      title:'禁区外 · 远射破门', attack:1, scorer:18, duration:8.2, view:{width:47, top:8, height:40},
      lineup:[[2.5,33],[19,51],[20,18],[17,29],[16,39],[29,51],[25,36],[28,26],[31,17],[48,38],[53,23],
              [91,34],[54,51],[50,15],[59,27],[63,40],[32,53],[38,34],[30,32],[26,14],[18,25],[19,41]],
      runs:{
        19:[[1.45,23.5,16.3],[3.3,21,19],[5.5,18,19]],18:[[1.45,28,32],[2.85,25.7,31.2],[3.55,24.7,32],[4.5,23.9,34],[5.3,22.4,34.3],[7.9,17,42]],
        0:[[2.8,2.5,32.5],[4.5,2.3,33],[4.9,2.1,33.4],[5.75,0.65,35.5]],
        2:[[2.8,20,20],[4.5,18,22]],3:[[3,17.7,30],[4.5,19,31],[5.4,20,31.7]],4:[[4.8,17.5,38]],
        6:[[2.85,25.3,37.5],[4.45,23.3,36.5],[5.1,22.6,35.2]],7:[[2.85,27.7,27.4],[4.5,25.5,30.1]],
        8:[[3,28,18]],17:[[4.5,33,34]],20:[[4.8,14,24]],21:[[5,15,42]],16:[[5,27,49]]
      },
      ball:[
        {until:1.45,carry:19},{until:2.85,to:[25.1,31.8,0.1],lift:0.16},
        {until:4.5,carry:18},{until:5.75,to:[-1.35,36.55,1.65],bend:-4,lift:2.2,shot:true}
      ],
      cues:[[0,'build',19,'{p}在左路拿球，兰帕德向禁区弧顶靠拢。'],
            [1.45,'pass',19,'{p}横传中路。'],[2.85,'receive',18,'{p}接球横带一步，拉开起脚角度。'],
            [4.5,'longShot',18,'{p}在禁区外起脚，球越过封堵直奔远角！']],
      goalText:'{p}远射破门！'
    }
  };

  function position(track, t) {
    for (let i = 1; i < track.length; i++) {
      const [end, x, y] = track[i];
      if (t <= end) {
        const [start, px, py] = track[i - 1], k = (t - start) / (end - start);
        return [px + (x - px) * k, py + (y - py) * k];
      }
    }
    return track[track.length - 1].slice(1);
  }

  function compile(id, scene, teams) {
    if (!scene) throw new Error('未知回放 ' + id);
    const tracks = scene.lineup.map(([x,y], i) => [[0,x,y], ...(scene.runs[i] || [])]);
    const roster = teams.flatMap(team => team.players.slice(0, 11));
    const ids = roster.map((_, slot) => slot < 11 ? slot : slot + 5);
    const player = gid => roster[gid < 16 ? gid : gid - 5];
    const frames = [], owners = [], events = [];
    function event(t, type, actor, text) {
      const team = actor < 11 ? 0 : 1;
      events.push({t, type, actor, team, pid:ids[actor], text:text.replace('{p}', roster[actor].name),
        score:type === 'goal' ? [Number(team === 0), Number(team === 1)] : [0,0]});
    }
    scene.cues.forEach(c => event(...c));

    let phaseIndex = 0, start = 0, path, contact, heading, previous, crossed = false;
    for (let i = 0; i <= Math.round(scene.duration * hz); i++) {
      const t = i / hz, players = tracks.map(track => position(track, t));
      const phase = scene.ball[phaseIndex];
      let ball, owner = -1;
      if (!phase) {
        ball = {...previous, z:Math.max(0, previous.z - 0.12)};
      } else {
        if (phase.spot) {
          const [x,y,z] = phase.spot;
          ball = {x,y,z};
        } else if (phase.carry !== undefined) {
          owner = phase.carry;
          const [x,y] = players[owner], [nx,ny] = position(tracks[owner], t + motion.TICK);
          if (nx !== x || ny !== y) {
            const target = motion.bearing((nx-x)*hz, (ny-y)*hz);
            heading = heading === undefined ? target : motion.turn(heading,target);
          }
          const angle = heading ?? (owner < 11 ? 0 : 180);
          const stride = Math.sin(Math.PI * ((i-start) % 16) / 16);
          const push = 0.65 * stride * Math.min(1, (phase.until-t)*4);
          const foot = {x:x + motion.foot(angle,0) + push*motion.direction(angle,0),
            y:y + motion.foot(angle,1) + push*motion.direction(angle,1), z:0};
          // Cushion the incoming pass through the first two touches.
          const blend = Math.min(1,(i-start)/6);
          ball = contact && blend < 1 ? {x:contact.x+(foot.x-contact.x)*blend, y:contact.y+(foot.y-contact.y)*blend, z:contact.z*(1-blend)} : foot;
        } else if (phase.hold !== undefined) {
          owner = phase.hold;
          const [x,y] = players[owner], [sx,sy] = position(tracks[owner],start/hz);
          ball = {x:contact.x+x-sx, y:contact.y+y-sy, z:contact.z};
        } else {
          if (!path) {
            const [tx,ty,tz] = phase.to;
            path = motion.flight(contact.x,contact.y,tx,ty,phase.until-start/hz,phase.bend || 0,contact.z,tz,phase.lift);
          }
          ball = motion.point(path,i-start);
          if (phase.shot && !crossed) {
            const line = scene.attack === 0 ? 105 : 0, sign = scene.attack === 0 ? 1 : -1;
            if ((ball.x-line)*sign >= 0 && (previous.x-line)*sign < 0) {
              const k = (line-previous.x)/(ball.x-previous.x);
              const y = previous.y+(ball.y-previous.y)*k, z = previous.z+(ball.z-previous.z)*k;
              if (motion.goalLine(y,z,34) === 'goal') {
                event((i-1+k)/hz,'goal',scene.scorer,scene.goalText);
                crossed = true;
              }
            }
          }
        }
        if (i === Math.round(phase.until*hz)) {
          contact = ball; phaseIndex++; start = i; path = undefined; heading = undefined;
          const next = scene.ball[phaseIndex];
          owner = next?.hold ?? next?.carry ?? -1;
        }
      }
      frames.push([ball.x,ball.y,ball.z,...players.flat()]); owners.push(owner); previous = ball;
    }
    if (!crossed) throw new Error('射门未进入球门 ' + id);
    return {id,title:scene.title,attack:scene.attack,view:scene.view,duration:scene.duration,hz,frames,owners,events,
      weather:'sunny',ended:true,ridsAt:()=>ids, nameOf:gid=>player(gid).name, numOf:gid=>player(gid).num || (gid % 16) + 1};
  }
  const api = {create:(id, teams) => compile(id, scenes[id], teams), compile, list:Object.entries(scenes).map(([id,s])=>({id,title:s.title}))};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CM_SCENARIOS = api;
})(globalThis);
