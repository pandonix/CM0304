const {test} = require('node:test');
const assert = require('node:assert/strict');
const motion = require('../src/motion');
const scenes = require('../src/scenarios');
const {arsenal, chelsea} = require('../src/teams');
const teams = [arsenal, chelsea];
const cue = (m,type) => m.events.find(e=>e.type===type);
const frame = (m,t) => m.frames[Math.round(t*m.hz)];
const playerXY = (f,slot) => f.slice(3+2*slot,5+2*slot);
const contactDistance = (m,e) => {
  const f=frame(m,e.t), [x,y]=playerXY(f,e.actor);
  return Math.hypot(x-f[0],y-f[1]);
};

for (const {id} of scenes.list) test(id+' has one goal at the interpolated crossing and repeatable tracks',()=>{
  const m=scenes.create(id,teams), g=cue(m,'goal');
  assert.equal(m.frames.length,m.duration*m.hz+1);
  assert.equal(m.events.filter(e=>e.type==='goal').length,1);
  assert.equal(m.events.at(-1),g);
  assert.equal(g.actor < 11 ? 0 : 1,m.attack);
  assert.deepEqual(g.score,m.attack===0?[1,0]:[0,1]);
  assert.ok(m.events.slice(0,-1).every(e=>e.t<g.t && e.score.join()==='0,0'));
  const n=Math.ceil(g.t*m.hz), a=m.frames[n-1], b=m.frames[n];
  const sign=m.attack===0?1:-1, line=m.attack===0?105:0, k=(line-a[0])/(b[0]-a[0]);
  assert.ok((a[0]-line)*sign<0 && (b[0]-line)*sign>=0);
  assert.ok(Math.abs((n-1+k)/m.hz-g.t)<1e-8);
  assert.equal(motion.goalLine(a[1]+(b[1]-a[1])*k,a[2]+(b[2]-a[2])*k,34),'goal');
  for (let i=1;i<m.frames.length;i++) {
    const f=m.frames[i], prev=m.frames[i-1];
    assert.equal(f.length,47); assert.ok(f.every(Number.isFinite));
    assert.ok(Math.hypot(f[0]-prev[0],f[1]-prev[1])<1.6,'continuous ball track');
  }
  assert.deepEqual(scenes.create(id,teams).frames,m.frames);
});

test('corner arrives at head height as a central defender attacks the box',()=>{
  const m=scenes.create('corner',teams), kick=cue(m,'corner'), header=cue(m,'header'), f=frame(m,kick.t);
  assert.ok(105-f[0]<1 && f[1]<1 && f[2]===0);
  assert.equal(header.actor,4); assert.equal(arsenal.players[header.actor].nat,'D');
  assert.equal(cue(m,'goal').pid,header.pid);
  const ball=frame(m,header.t); assert.ok(ball[2]>1.6 && ball[2]<2.3);
  assert.ok(contactDistance(m,kick)<0.6 && contactDistance(m,header)<0.9);
  assert.ok(playerXY(ball,header.actor)[0]-playerXY(f,header.actor)[0]>8);
});

test('winger passes his marker and crosses from the byline, keeper spills to a different player',()=>{
  const m=scenes.create('rebound',teams);
  assert.deepEqual(m.events.map(e=>e.type),['dribble','beat','cross','keeperTouch','spill','reboundShot','goal']);
  const beat=cue(m,'beat'), start=m.frames[0], past=frame(m,beat.t);
  assert.ok(playerXY(start,beat.actor)[0]<playerXY(start,13)[0] && playerXY(past,beat.actor)[0]>playerXY(past,13)[0]);
  const cross=frame(m,cue(m,'cross').t); assert.ok(cross[0]>101 && cross[1]<9);
  const touch=cue(m,'keeperTouch'), spill=cue(m,'spill'), shot=cue(m,'reboundShot');
  assert.equal(touch.actor,11); assert.equal(chelsea.players[touch.actor-11].nat,'G');
  assert.ok(contactDistance(m,touch)<0.6 && frame(m,touch.t)[2]>1);
  assert.ok(m.owners.slice(Math.round(touch.t*m.hz),Math.round(spill.t*m.hz)).every(slot=>slot===11));
  assert.ok(m.owners.slice(Math.round(spill.t*m.hz),Math.round(shot.t*m.hz)).every(slot=>slot===-1));
  assert.equal(arsenal.players[shot.actor].nat,'A');
  assert.ok(contactDistance(m,shot)<0.7 && frame(m,shot.t)[2]<0.5);
  assert.equal(shot.actor,cue(m,'goal').actor);
});

test('long shot originates outside the penalty area and scores at the opposite end',()=>{
  const m=scenes.create('distance',teams), e=cue(m,'longShot'), a=frame(m,e.t);
  assert.ok(a[0]>16.5 && Math.hypot(a[0],a[1]-34)>22);
  assert.equal(e.actor,cue(m,'receive').actor); assert.equal(e.actor,cue(m,'goal').actor);
  assert.equal(chelsea.players[e.actor-11].nat,'M'); assert.ok(contactDistance(m,e)<1.5);
  assert.ok(m.frames.at(-1)[0]<0);
});

test('all three flights grow and shrink before the next contact or goal', () => {
  for (const [id, start, finish, expectedDiameter] of [
    ['corner', 'corner', 'header', 9],
    ['rebound', 'cross', 'keeperTouch', 7],
    ['distance', 'longShot', 'goal', 7],
  ]) {
    const m = scenes.create(id, teams);
    const flight = m.frames.slice(Math.round(cue(m,start).t*m.hz), Math.ceil(cue(m,finish).t*m.hz)+1);
    const diameters = flight.map(f => 2*motion.ballSprite(f[2],5,1).radius);
    assert.equal(diameters[0],5);
    assert.equal(Math.max(...diameters),expectedDiameter);
    assert.equal(diameters.at(-1),5);
  }
});
