#!/usr/bin/env node
/*
 * 映像問題の取り込み（作問ツール author.html が書き出した JSON → videos/ と video-data.js）
 *
 *   node tools/import-video.js <問題.json> <元動画>
 *   node tools/import-video.js <問題の配列.json> --dir <元動画のフォルダ>   （sourceFile の名前で探す）
 *
 * - 前後に 0.3 秒の余白を付けて切り出し、1280px 幅・H.264（crf 24）・faststart・AAC 96k に変換します（HDR は SDR にトーンマップ）。
 * - videos/<id>.mp4 と videos/<id>.jpg（アレの瞬間のポスター）を出力します。
 * - in / out / marks の時刻を切り出し後の時刻に直し、video-data.js（window.VIDEO_DATA = [...]）に追記または更新します。
 * - 同意・必須項目・answer の値を検証し、通らない問題は取り込みません。
 * - videos/ と video-data.js は本体アプリ（index.html の「映像問題」）で公開されます。取り込む前に、映像の利用の了解を確かめてください。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PAD = 0.3;
const OUT_DIR = path.join(ROOT, 'videos');
const DATA_FILE = path.join(ROOT, 'video-data.js');

const WEAPONS = ['foil', 'epee', 'sabre'];
const SIDED = ['atk', 'pr', 'ca', 'rem', 'pal'];
const phrases = w => (w === 'epee' ? ['first-l', 'first-r', 'double', 'none']
  : [...SIDED.flatMap(p => [p + '-l', p + '-r']), 'simul', ...(w === 'foil' ? ['nv'] : [])]);
const lamps = w => (w === 'foil' ? { left: ['red', 'white', null], right: ['green', 'white', null] } : { left: ['red', null], right: ['green', null] });
const points = w => ['left', 'right', 'none', ...(w === 'epee' ? ['both'] : [])];

function die(msg) { console.error('エラー: ' + msg); process.exit(1); }
function usage() {
  console.log('使い方:\n  node tools/import-video.js <問題.json> <元動画>\n  node tools/import-video.js <問題の配列.json> --dir <元動画のフォルダ>');
  process.exit(1);
}
function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  if (r.error) die(`${cmd} を実行できません（${r.error.code}）。ffmpeg をインストールしてください。`);
  if (r.status !== 0) die(`${cmd} が失敗しました:\n${(r.stderr || '').split('\n').slice(-12).join('\n')}`);
  return r.stdout;
}
const probe = file => JSON.parse(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,color_transfer', '-of', 'json', file]));
const r3 = x => Math.round(x * 1000) / 1000;
const isNum = x => typeof x === 'number' && Number.isFinite(x);
const isStr = x => typeof x === 'string';

/* 問題1件の検証。エラーの配列を返す（空なら合格） */
function validate(q) {
  const e = [];
  if (!q || typeof q !== 'object' || Array.isArray(q)) return ['問題がオブジェクトではありません'];
  if (q.version !== 1) e.push('version は 1 にしてください');
  if (!isStr(q.id) || !/^v-\d{8}-\d{6}$/.test(q.id)) e.push('id の形式が違います（v-YYYYMMDD-HHMMSS）');
  if (q.consent !== true) e.push('同意（consent: true）がありません');
  if (!isStr(q.sourceFile) || !q.sourceFile) e.push('sourceFile がありません');
  if (![30, 60].includes(q.fps)) e.push('fps は 30 か 60 にしてください');
  if (!isNum(q.in) || !isNum(q.out) || q.in < 0) e.push('in / out（秒）がありません');
  else if (!(q.in < q.out)) e.push('in（アレ）は out（アルト）より前にしてください');
  if (!WEAPONS.includes(q.weapon)) e.push('weapon は foil / epee / sabre のどれかです');
  else {
    const L = lamps(q.weapon);
    if (!q.lamps || !L.left.includes(q.lamps.left ?? null) || !L.right.includes(q.lamps.right ?? null)) e.push('lamps の値がこの種目では使えません');
    const a = q.answer || {};
    if (!points(q.weapon).includes(a.point)) e.push('answer.point の値が正しくありません');
    if (!phrases(q.weapon).includes(a.phrase)) e.push('answer.phrase の値がこの種目では使えません');
    if (a.card !== null && !(a.card && ['left', 'right'].includes(a.card.to) && ['yellow', 'red', 'black'].includes(a.card.color) && Object.keys(a.card).length === 2)) e.push('answer.card は null か {to, color} です');
  }
  if (!isStr(q.explanation) || !q.explanation.trim()) e.push('解説（explanation）がありません');
  for (const k of ['title', 'rule', 'author']) if (q[k] != null && !isStr(q[k])) e.push(`${k} は文字列にしてください`);
  if (!Array.isArray(q.marks)) e.push('marks は配列にしてください');
  else q.marks.forEach((m, i) => {
    if (!m || !isNum(m.t) || !isStr(m.label) || !m.label.trim()) e.push(`marks[${i}] の形式が違います`);
    else if (isNum(q.in) && isNum(q.out) && (m.t < q.in || m.t > q.out)) e.push(`marks[${i}]（${m.t}秒）が切り出し範囲の外です`);
  });
  return e;
}

function loadData() {
  if (!fs.existsSync(DATA_FILE)) return [];
  const src = fs.readFileSync(DATA_FILE, 'utf8');
  const m = src.match(/window\.VIDEO_DATA\s*=\s*([\s\S]*?);?\s*$/);
  if (!m) die('video-data.js の形式を読めません');
  try { return JSON.parse(m[1]); } catch (err) { die('video-data.js の JSON を読めません: ' + err.message); }
}
function saveData(list) {
  const body = '// 映像問題（tools/import-video.js が生成。手で編集しない）\nwindow.VIDEO_DATA = ' + JSON.stringify(list, null, 2) + ';\n';
  fs.writeFileSync(DATA_FILE, body);
}

function importOne(q, src) {
  const info = probe(src);
  const dur = +info.format.duration;
  if (!info.streams.some(s => s.codec_type === 'video')) throw new Error('元動画に映像がありません');
  if (q.out > dur + 0.05) throw new Error(`out（${q.out}秒）が元動画の長さ（${dur.toFixed(3)}秒）を超えています`);
  const hasAudio = info.streams.some(s => s.codec_type === 'audio');
  /* iPhone の HDR（HLG / PQ）は、そのままだと白っぽく見えるので SDR（BT.709）にトーンマップする */
  const vstream = info.streams.find(s => s.codec_type === 'video');
  const hdr = ['arib-std-b67', 'smpte2084'].includes(vstream.color_transfer);
  const vf = (hdr ? 'zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=2,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,' : '') + 'scale=1280:-2';
  const start = r3(Math.max(0, q.in - PAD)), end = r3(Math.min(dur, q.out + PAD)), len = r3(end - start);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const mp4 = path.join(OUT_DIR, q.id + '.mp4'), jpg = path.join(OUT_DIR, q.id + '.jpg');
  run('ffmpeg', ['-y', '-v', 'error', '-ss', String(start), '-i', src, '-t', String(len),
    '-vf', vf, '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-pix_fmt', 'yuv420p',
    ...(hasAudio ? ['-c:a', 'aac', '-b:a', '96k'] : ['-an']), '-movflags', '+faststart', mp4]);
  run('ffmpeg', ['-y', '-v', 'error', '-ss', String(q.in), '-i', src, '-frames:v', '1', '-vf', vf, '-q:v', '3', jpg]);
  const outDur = +probe(mp4).format.duration;
  const shift = t => r3(t - start);
  const entry = {
    id: q.id, src: `videos/${q.id}.mp4`, poster: `videos/${q.id}.jpg`, weapon: q.weapon, fps: q.fps,
    in: shift(q.in), out: shift(q.out), lamps: { left: q.lamps.left ?? null, right: q.lamps.right ?? null },
    answer: { point: q.answer.point, phrase: q.answer.phrase, card: q.answer.card },
    marks: [...q.marks].sort((a, b) => a.t - b.t).map(m => ({ t: shift(m.t), label: m.label.trim() })),
    title: q.title || '', explanation: q.explanation.trim(), rule: q.rule || '', author: q.author || '',
    source: { file: q.sourceFile, start, end, in: q.in, out: q.out }, createdAt: q.createdAt || null, importedAt: new Date().toISOString()
  };
  return { entry, outDur, len };
}

/* ---- main ---- */
const args = process.argv.slice(2);
if (!args.length || args.includes('-h') || args.includes('--help')) usage();
const di = args.indexOf('--dir');
const dir = di >= 0 ? args[di + 1] : null;
if (di >= 0 && !dir) usage();
const pos = di >= 0 ? args.filter((a, i) => i !== di && i !== di + 1) : args;
const [jsonPath, videoArg] = pos;
if (!jsonPath || !fs.existsSync(jsonPath)) die('問題の JSON ファイルが見つかりません: ' + jsonPath);
let input;
try { input = JSON.parse(fs.readFileSync(jsonPath, 'utf8')); } catch (err) { die('JSON を読めません: ' + err.message); }
const items = Array.isArray(input) ? input : [input];
if (Array.isArray(input) && !dir && !(items.length === 1 && videoArg)) die('配列の JSON には --dir <元動画のフォルダ> を付けてください');
if (!Array.isArray(input) && !videoArg && !dir) die('元動画を指定してください');

const data = loadData();
let okN = 0, ngN = 0;
for (const q of items) {
  const errs = validate(q);
  const label = (q && q.id) || '(id なし)';
  if (errs.length) { ngN++; console.error(`× ${label} を取り込みませんでした:\n  - ${errs.join('\n  - ')}`); continue; }
  const src = videoArg && items.length === 1 ? videoArg : path.join(dir, q.sourceFile);
  if (!fs.existsSync(src)) { ngN++; console.error(`× ${label}: 元動画が見つかりません（${src}）`); continue; }
  try {
    const { entry, outDur, len } = importOne(q, src);
    const i = data.findIndex(x => x.id === entry.id);
    if (i >= 0) data[i] = entry; else data.push(entry);
    okN++;
    console.log(`○ ${entry.id}${i >= 0 ? '（更新）' : ''}: ${entry.src}  長さ ${outDur.toFixed(3)}秒（予定 ${len.toFixed(3)}秒）  切り出し ${entry.source.start}〜${entry.source.end}秒  印 ${entry.marks.map(m => m.t).join(', ') || 'なし'}`);
  } catch (err) { ngN++; console.error(`× ${label}: ${err.message}`); }
}
if (okN) saveData(data);
console.log(`取り込み ${okN}件、拒否 ${ngN}件。video-data.js は ${data.length}件です。`);
process.exit(ngN && !okN ? 1 : 0);
