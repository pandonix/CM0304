// P10-SND2: how close the page's compressed sounds are to the original WAVs.
//
//   node tools/match-oracle/sound_fidelity.js [--min DB] [--json]
//
// Reads copy/sound-cache/manifest.json (written by src/build.py sound_data:
// each sound's cached file, codec, the WAV it came from), decodes the cached
// file and the WAV with ffmpeg to 16-bit samples at the WAV's rate and
// channel count, and reports the waveform signal-to-noise ratio
//   10 log10( sum x^2 / sum (x - y)^2 )
// of the decoded file y against the original x, sample by sample from the
// start over the original's length (what ffmpeg's decoder gives: it drops
// the MP3 encoder's lead-in; `lag` is the shift in -2400..2400 samples that
// would do best, a check that no lead-in is left). Exit code 1 when a single
// (not looping) sound is below --min (default build.py's 20 dB) or a loop is
// not exact. Prints names only to the console; nothing is written.
// The test src/test/sound-fidelity.test.js runs check() (skipped when copy/
// or ffmpeg is missing).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '../..');
const CACHE = path.join(ROOT, 'copy', 'sound-cache');
const MANIFEST = path.join(CACHE, 'manifest.json');
const MIN_SNR = 20;

function hasFfmpeg() {
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch (e) { return false; }
}

// a file as ffmpeg decodes it: interleaved 16-bit samples
function pcm16(file, channels, rate) {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 's16le', '-acodec', 'pcm_s16le', '-ac', String(channels), '-ar', String(rate), '-'],
    { maxBuffer: 1 << 28 });
  const n = b.length >> 1, out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = b.readInt16LE(2 * i);
  return out;
}

// got against ref from sample `shift` of got (frames of `channels`)
function snr(ref, got, shift, channels) {
  shift = (shift || 0) * (channels || 1);
  let sig = 0, err = 0;
  for (let i = 0; i < ref.length; i++) {
    const j = i + shift;
    const y = j >= 0 && j < got.length ? got[j] : 0;
    sig += ref[i] * ref[i];
    err += (ref[i] - y) * (ref[i] - y);
  }
  if (!err) return Infinity;
  return sig ? 10 * Math.log10(sig / err) : -Infinity;
}

// the shift of at most `span` frames that does best over the first 8192
// frames (every shift; 0 wins ties)
function bestLag(ref, got, channels, span) {
  const part = ref.subarray(0, Math.min(ref.length, channels * 8192));
  let best = 0, bv = snr(part, got, 0, channels);
  for (let s = -span; s <= span; s++) { const v = snr(part, got, s, channels); if (v > bv) { bv = v; best = s; } }
  return best;
}

function readManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
}

// [{ name, codec, kbps, loop, bytes, snr, lag, exact, ok }]
function check(opts) {
  opts = opts || {};
  const min = opts.min == null ? MIN_SNR : opts.min;
  const man = readManifest();
  const rows = [];
  for (const name of Object.keys(man).sort()) {
    const m = man[name];
    const wav = path.join(ROOT, m.wav), file = path.join(CACHE, m.file);
    const ref = pcm16(wav, m.channels, m.rate), got = pcm16(file, m.channels, m.rate);
    const v = snr(ref, got, 0, m.channels);
    const exact = got.length >= ref.length && v === Infinity;
    const lag = opts.lag === false ? null : bestLag(ref, got, m.channels, 2400);
    const ok = m.loop ? exact && got.length === ref.length : v >= min;
    rows.push({ name, codec: m.codec, kbps: m.kbps, loop: !!m.loop, bytes: fs.statSync(file).size, snr: v, lag, exact, ok,
      frames: ref.length / m.channels, decodedFrames: got.length / m.channels });
  }
  return rows;
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const min = argv.includes('--min') ? Number(argv[argv.indexOf('--min') + 1]) : MIN_SNR;
  if (!fs.existsSync(MANIFEST)) { console.error('no ' + MANIFEST + ' (run python3 -I src/build.py)'); process.exit(2); }
  if (!hasFfmpeg()) { console.error('ffmpeg not found'); process.exit(2); }
  const rows = check({ min });
  if (argv.includes('--json')) console.log(JSON.stringify(rows, null, 1));
  else {
    for (const r of rows) {
      console.log([r.ok ? 'ok  ' : 'LOW ', r.name.padEnd(34), (r.codec + (r.kbps ? ' ' + r.kbps + 'k' : '')).padEnd(9), String(r.bytes).padStart(8),
        (r.snr === Infinity ? 'exact' : r.snr.toFixed(1) + ' dB').padStart(9), 'lag ' + r.lag, r.decodedFrames - r.frames ? 'tail ' + (r.decodedFrames - r.frames) : ''].join('  '));
    }
    const once = rows.filter(r => !r.loop);
    const lo = once.reduce((a, r) => Math.min(a, r.snr), Infinity);
    console.log(`${rows.length} files, ${rows.reduce((a, r) => a + r.bytes, 0)} bytes; single sounds ${once.length}, lowest ${lo.toFixed(2)} dB ` +
      `(min ${min}); ${rows.filter(r => !r.ok).length} below`);
  }
  process.exit(rows.every(r => r.ok) ? 0 : 1);
}

module.exports = { check, snr, pcm16, bestLag, hasFfmpeg, MANIFEST, MIN_SNR };
