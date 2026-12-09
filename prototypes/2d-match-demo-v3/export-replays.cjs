// Build index.html first. Run with Node, Puppeteer and ffmpeg on PATH.
// Renders the same offline Canvas and exact replay clock used by the interactive player.
const puppeteer = require('puppeteer');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdirSync, renameSync, rmSync} = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const fps = 25;
const reel = [
  {id:'corner', file:'01-corner-header', slowFrom:'run'},
  {id:'rebound', file:'02-cross-rebound', slowFrom:'cross'},
  {id:'distance', file:'03-long-shot', slowFrom:'receive'}
];

function composeFrame({t, slow, progress}) {
  const m = window.__cm.M;
  window.__cm.seek(t);
  const out = window.exportCanvas ||= Object.assign(document.createElement('canvas'), {width:1024, height:680});
  const g = out.getContext('2d');
  const font = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
  const text = (value, x, y, size, color, weight=600, align='left') => {
    g.font = weight + ' ' + size + 'px ' + font;
    g.textAlign = align; g.fillStyle = color; g.fillText(value, x, y);
  };
  const $ = id => document.getElementById(id);
  const current = m.events.filter(e=>e.t<=t).at(-1);
  g.fillStyle = '#101d31'; g.fillRect(0,0,1024,680);
  g.textBaseline = 'middle';
  text('CM 03/04   /   2D 比赛回放',22,18,13,'#a8bbce');
  text(m.title,22,47,26,'#f6f8ff',750);
  text($('hName').textContent,755,35,23,'#fafafa',700,'right');
  g.fillStyle='#09131f'; g.fillRect(769,14,121,44);
  text(current.score.join('  -  '),829,36,27,'#fff',750,'center');
  text($('aName').textContent,904,35,23,'#fafafa',700);
  g.fillStyle='#d6101c'; g.fillRect(765,14,4,44);
  g.fillStyle='#426ce4'; g.fillRect(890,14,4,44);
  g.drawImage($('pitch'),0,70,1024,540);
  g.fillStyle = '#0b1423'; g.fillRect(0,610,1024,70);
  text(slow ? '慢镜头  0.5×' : '实速  1×',22,634,17,'#f4c430',700);
  text(t.toFixed(1) + ' 秒',22,654,13,'#b5c4d6',500);
  g.fillStyle='#334964'; g.fillRect(143,626,1,32);
  text(current.text,165,643,23,current.type==='goal'?'#ffdb65':'#fff',650);
  g.fillStyle = '#526680'; g.fillRect(0,676,1024,4);
  g.fillStyle = '#f4c430'; g.fillRect(0,676,1024*progress,4);
  return out.toDataURL('image/jpeg',0.9).split(',')[1];
}

async function exportClip(page, clip, dest) {
  const timing = await page.evaluate(({id,slowFrom}) => {
    document.querySelector('[data-scene="'+id+'"]').click();
    document.getElementById('play').click();
    const m=window.__cm.M;
    return {duration:m.duration, from:m.events.find(e=>e.type===slowFrom).t,
      to:Math.min(m.duration,m.events.find(e=>e.type==='goal').t+1)};
  },clip);
  const normalFrames=Math.round(timing.duration*fps);
  const slowFrames=Math.ceil((timing.to-timing.from)*fps*2);
  const output=path.join(dest,clip.file+'.mp4'), tmp=path.join(dest,clip.file+'.tmp.mp4');
  const ff = spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),
    '-vcodec','mjpeg','-i','pipe:0','-an','-c:v','libx264','-preset','fast','-crf','18',
    '-pix_fmt','yuv420p','-movflags','+faststart',tmp],{stdio:['pipe','ignore','inherit']});
  const finished = once(ff,'close');
  let pipeError;
  ff.stdin.on('error',e=>{pipeError=e;});
  try {
    for(let i=0; i<normalFrames+slowFrames; i++) {
      const slow=i>=normalFrames, t=slow ? timing.from+(i-normalFrames)/(fps*2) : i/fps;
      const jpeg=await page.evaluate(composeFrame,{t,slow,progress:slow?(t-timing.from)/(timing.to-timing.from):t/timing.duration});
      if(pipeError) throw pipeError;
      if(!ff.stdin.write(Buffer.from(jpeg,'base64'))) await once(ff.stdin,'drain');
    }
    ff.stdin.end();
    const [code]=await finished;
    if(code!==0) throw new Error('ffmpeg failed: '+code);
    renameSync(tmp,output);
    console.log(output);
  } finally {
    if(ff.exitCode===null) ff.kill();
    rmSync(tmp,{force:true});
  }
}
(async () => {
  const dest=path.join(__dirname,'replays'); mkdirSync(dest,{recursive:true});
  const browser=await puppeteer.launch({headless:'shell',pipe:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process','--disable-breakpad']});
  try {
    const page=await browser.newPage();
    await page.setViewport({width:1200,height:800,deviceScaleFactor:1});
    await page.goto(pathToFileURL(path.join(__dirname,'index.html')).href);
    await page.waitForSelector('[data-scene]:enabled');
    await page.addStyleTag({content:'#pitchWrap { position:fixed; inset:0 auto auto 0; width:1024px; height:540px; border:0; border-radius:0; }'});
    for(const clip of reel) await exportClip(page,clip,dest);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e); process.exitCode=1;});
