// P10-SND2: the page's compressed sounds against the original WAVs
// (tools/match-oracle/sound_fidelity.js; the choice is src/build.py
// sound_data's). Every single sound at least 20 dB waveform SNR from the
// first sample (ffmpeg's decoder, which drops the MP3 lead-in), loops exact.
// Skipped without copy/sound-cache/manifest.json (python3 -I src/build.py)
// or ffmpeg. No name or sample of the original's is written here.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const SF = require('../../tools/match-oracle/sound_fidelity.js');

const ready = fs.existsSync(SF.MANIFEST) && SF.hasFfmpeg();
const why = !fs.existsSync(SF.MANIFEST) ? 'no copy/sound-cache/manifest.json (python3 -I src/build.py)' : 'ffmpeg not found';

test('snr: the measure itself', () => {
  const a = Int16Array.from([1000, -1000, 500, 0]);
  assert.strictEqual(SF.snr(a, a, 0, 1), Infinity);
  // error 10% of the signal's amplitude everywhere: 20 dB
  const b = Int16Array.from([1100, -1100, 550, 0]);
  assert.ok(Math.abs(SF.snr(a, b, 0, 1) - 20) < 1e-9);
  // a missing tail counts as silence; a shift is read from `shift` frames on
  assert.ok(Math.abs(SF.snr(a, a.subarray(0, 2), 0, 1) - 10 * Math.log10(2250000 / 250000)) < 1e-9);
  const c = Int16Array.from([7, 7, 1000, -1000, 500, 0]);
  assert.strictEqual(SF.snr(a, c, 2, 1), Infinity);
  assert.strictEqual(SF.bestLag(a, c, 1, 32), 2);
});

test('every cached single sound reaches 20 dB, loops exact, no lead-in left', { skip: !ready && why }, () => {
  const rows = SF.check({});
  assert.ok(rows.length > 50, 'the cache has the page\'s sounds');
  const low = rows.filter(r => !r.ok).map(r => `${r.codec} ${r.kbps}k ${r.snr.toFixed(1)} dB`);
  assert.deepStrictEqual(low, []);
  for (const r of rows) {
    if (r.loop) assert.ok(r.exact && r.codec === 'flac', 'a loop is lossless');
    else assert.ok(r.snr >= SF.MIN_SNR, 'single sound at least ' + SF.MIN_SNR + ' dB');
    // the best shift is 0: the decoder has dropped the encoder's lead-in
    // (the page's `delay` skip is for decoders that keep it)
    assert.strictEqual(r.lag, 0);
  }
});

test('reverse control: a sound re-encoded at the old 40k falls below the bar', { skip: !ready && why }, () => {
  const man = JSON.parse(fs.readFileSync(SF.MANIFEST, 'utf8'));
  const name = Object.keys(man).sort().find(n => !man[n].loop && man[n].channels === 1 && man[n].codec === 'mp3' && man[n].kbps > 40);
  assert.ok(name, 'a mono sound above 40k');
  const m = man[name];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-snd-'));
  try {
    const out = path.join(dir, 'x.mp3');
    const wav = path.join(__dirname, '..', '..', m.wav);
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', wav, '-c:a', 'libmp3lame', '-b:a', '40k', out]);
    const v = SF.snr(SF.pcm16(wav, m.channels, m.rate), SF.pcm16(out, m.channels, m.rate), 0, m.channels);
    assert.ok(v < SF.MIN_SNR, `40k gives ${v.toFixed(1)} dB`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// The build's sound entries (copy/ui-build/match-data.js, the dev page's
// data; the pages carry the same entries inline): each cached file once, the
// MP3 lead-in `delay` only on MP3 files (the page skips it only when the
// browser's decoder keeps it), none on FLAC.
const DEV = path.join(__dirname, '..', '..', 'copy', 'ui-build', 'match-data.js');
test('the build: delay on MP3 entries only, one entry per cached file', { skip: !(ready && fs.existsSync(DEV)) && 'no build output (python3 -I src/build.py)' }, () => {
  const win = {};
  new Function('window', fs.readFileSync(DEV, 'utf8'))(win);
  const files = win.CM_MATCH_DATA.sounds.files;
  const man = JSON.parse(fs.readFileSync(SF.MANIFEST, 'utf8'));
  assert.strictEqual(Object.keys(files).length, Object.keys(man).length);
  for (const [name, f] of Object.entries(files)) {
    const m = man[name];
    assert.ok(m && f.url.endsWith('/' + m.file), 'url of the cached file');
    assert.strictEqual(f.delay, m.codec === 'mp3' ? 1105 : 0);
    assert.strictEqual(f.loop, !!m.loop);
  }
});
