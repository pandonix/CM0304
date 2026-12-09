// Open the actual match page and capture its full UI at deterministic presentation times.
const puppeteer = require('puppeteer');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { list } = require('./tactical-scenes');

const fps = 25;
const outputDir = path.join(__dirname, 'replays');
const combined = '00-classic-tactics.mp4';

async function record(browser, clip, dir) {
  const page = await browser.newPage();
  try {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error));
    await page.setViewport({ width: 1280, height: 960, deviceScaleFactor: 1 });
    // Advance the demo's ordinary playback loop once for each encoded frame.
    // Browser painting and PNG/skin decoding still run on the compositor clock.
    await page.evaluateOnNewDocument(() => {
      let now = 1000,
        callbacks = [];
      window.requestAnimationFrame = (fn) => callbacks.push(fn);
      window.advanceCaptureClock = (ms) => {
        now += ms;
        const next = callbacks;
        callbacks = [];
        next.forEach((fn) => fn(now));
      };
    });
    const url = pathToFileURL(path.join(__dirname, 'index.html'));
    url.hash = clip.id;
    await page.goto(url.href, { waitUntil: 'load' });
    const timing = await page.evaluate(async (id) => {
      await CM_PITCH.ready;
      await document.fonts.ready;
      const m = CM_TACTICS.create(id, [CM_TEAMS.arsenal, CM_TEAMS.chelsea]);
      const goal = m.events.find((e) => e.type === 'goal');
      if (document.getElementById('sceneCaption').hidden || !goal) throw Error('战术未载入');
      advanceCaptureClock(0);
      return { duration: m.duration, slowFrom: m.slowFrom, slowTo: Math.min(m.duration, goal.t + 1.55) };
    }, clip.id);
    const session = await page.createCDPSession();
    const fullFrames = Math.round(timing.duration * fps);
    const slowFrames = Math.ceil((timing.slowTo - timing.slowFrom) * 2 * fps);
    async function* frames() {
      for (let i = 0; i < fullFrames + slowFrames; i++) {
        if (i === fullFrames) {
          await page.evaluate(() => document.getElementById('slowTactic').click());
        } else if (i > 0) {
          await page.evaluate((ms) => advanceCaptureClock(ms), 1000 / fps);
        }
        if (errors.length) throw errors[0];
        const { data } = await session.send('Page.captureScreenshot', {
          format: 'jpeg',
          quality: 91,
          fromSurface: true,
          optimizeForSpeed: true
        });
        yield Buffer.from(data, 'base64');
      }
    }
    const ff = spawn(
      'ffmpeg',
      [
        '-loglevel',
        'error',
        '-nostdin',
        '-y',
        '-f',
        'image2pipe',
        '-framerate',
        String(fps),
        '-c:v',
        'mjpeg',
        '-i',
        'pipe:0',
        '-an',
        '-c:v',
        'libx264',
        '-preset',
        'fast',
        '-crf',
        '18',
        '-pix_fmt',
        'yuv420p',
        '-metadata',
        'title=' + clip.title,
        '-movflags',
        '+faststart',
        path.join(dir, clip.file)
      ],
      { stdio: ['pipe', 'ignore', 'inherit'] }
    );
    try {
      const finished = once(ff, 'close').then(([code]) => {
        if (code !== 0) throw Error('ffmpeg exit ' + code);
      });
      await Promise.all([finished, pipeline(Readable.from(frames()), ff.stdin)]);
    } finally {
      if (ff.exitCode === null) ff.kill();
    }
    const actual = await page.evaluate(() => ({
      score: [
        document.getElementById('homeGoals').textContent,
        document.getElementById('awayGoals').textContent
      ],
      caption: document.getElementById('sceneCaption').textContent
    }));
    if (!actual.score.includes('1') || !actual.caption.includes('0.5×'))
      throw Error('录制未完成慢镜进球 ' + clip.id);
    console.log(clip.title, fullFrames + ' + ' + slowFrames + ' frames', actual.score.join('–'));
    return fullFrames + slowFrames;
  } finally {
    await page.close();
  }
}

(async () => {
  mkdirSync(outputDir, { recursive: true });
  const staging = mkdtempSync(path.join(outputDir, '.capture-'));
  const clips = list.map((s, i) => ({ ...s, file: String(i + 1).padStart(2, '0') + '-' + s.id + '.mp4' }));
  try {
    const browser = await puppeteer.launch({
      headless: 'shell',
      pipe: true,
      args: ['--disable-dev-shm-usage', '--disable-gpu']
    });
    let total = 0,
      chapters = ';FFMETADATA1\ntitle=CM 03/04 经典战术比赛瞬间\n';
    try {
      for (const clip of clips) {
        const frames = await record(browser, clip, staging);
        chapters +=
          '[CHAPTER]\nTIMEBASE=1/' +
          fps +
          '\nSTART=' +
          total +
          '\nEND=' +
          (total + frames) +
          '\ntitle=' +
          clip.title +
          '\n';
        total += frames;
      }
    } finally {
      await browser.close();
    }
    writeFileSync(path.join(staging, 'chapters.txt'), chapters);
    writeFileSync(path.join(staging, 'concat.txt'), clips.map((c) => "file '" + c.file + "'").join('\n'));
    execFileSync(
      'ffmpeg',
      [
        '-loglevel',
        'error',
        '-nostdin',
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        'concat.txt',
        '-f',
        'ffmetadata',
        '-i',
        'chapters.txt',
        '-map',
        '0:v:0',
        '-map_metadata',
        '1',
        '-map_chapters',
        '1',
        '-c:v',
        'copy',
        '-movflags',
        '+faststart',
        combined
      ],
      { cwd: staging }
    );
    for (const file of [...clips.map((c) => c.file), combined])
      renameSync(path.join(staging, file), path.join(outputDir, file));
    console.log(combined, total / fps + ' s');
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
