// Converts the demo WebM to H.264 MP4 using Chromium's own MediaRecorder (no ffmpeg needed). Runs in real time.
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright';
const [input, output] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const srv = http.createServer((req, res) => {
  if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<body style="margin:0;background:#000"><video src="/v.webm" muted playsinline style="width:1440px;height:900px"></video></body>'); return; }
  const st = fs.statSync(input); res.writeHead(200, { 'content-type': 'video/webm', 'content-length': st.size }); fs.createReadStream(input).pipe(res);
}).listen(0);
await new Promise((r) => srv.once('listening', r));
await p.goto(`http://127.0.0.1:${srv.address().port}/`);
await p.waitForFunction(() => document.querySelector('video')?.readyState >= 2);
const n = await p.evaluate(async () => {
  const v = document.querySelector('video');
  v.muted = true; v.currentTime = 0;
  const stream = v.captureStream();
  const rec = new MediaRecorder(stream, { mimeType: 'video/mp4;codecs=avc1', videoBitsPerSecond: 8_000_000 });
  const parts = [];
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const done = new Promise((r) => { rec.onstop = r; });
  rec.start(1000);
  await v.play();
  await new Promise((r) => { v.onended = r; });
  rec.stop(); await done;
  const buf = new Uint8Array(await new Blob(parts, { type: 'video/mp4' }).arrayBuffer());
  window.__mp4 = buf;
  return buf.length;
});
const out = fs.openSync(output, 'w');
const CH = 4 * 1024 * 1024;
for (let i = 0; i < n; i += CH) {
  const b64 = await p.evaluate(([i, CH]) => { const s = window.__mp4.subarray(i, i + CH); let bin = ''; for (let k = 0; k < s.length; k += 0x8000) bin += String.fromCharCode.apply(null, s.subarray(k, k + 0x8000)); return btoa(bin); }, [i, CH]);
  fs.writeSync(out, Buffer.from(b64, 'base64'));
}
fs.closeSync(out); await b.close(); srv.close();
console.log('wrote', output, (n / 1e6).toFixed(1), 'MB');
