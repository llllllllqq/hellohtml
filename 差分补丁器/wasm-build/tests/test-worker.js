// 在 Node 里用假 File/FileReaderSync/Blob 跑 Worker 源码（../worker-src.js），
// 覆盖：生成补丁 -> 流式还原 -> 分块 Blob -> SHA-1 -> 进度 -> 错误分支（错误码）。
// 不依赖浏览器，跑得快，用来在推 CI 前先验证 Worker 侧逻辑。
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const wasmB64 = fs.readFileSync(path.join(__dirname, '..', 'out/hdiffpatch-stripped.wasm')).toString('base64');
let src = fs.readFileSync(path.join(__dirname, '..', 'worker-src.js'), 'utf8');
if (!src.includes('__WASM_B64__')) throw new Error('worker source missing placeholder');
src = src.replace('__WASM_B64__', wasmB64);
const OUT_CHUNK = 64 * 1024; // 缩小输出块，强制大文件走多块路径
src = src.replace(/var OUT_CHUNK=\d+<<20;/, `var OUT_CHUNK=${OUT_CHUNK};`);

class FakeFile {
  constructor(bytes, name) { this._data = Buffer.from(bytes); this.name = name || 'f.bin'; }
  get size() { return this._data.length; }
  slice(start, end) {
    const e = end === undefined ? this._data.length : end;
    return new FakeFile(this._data.subarray(start, e));
  }
}
class FakeFileReaderSync {
  readAsArrayBuffer(file) {
    if (!(file instanceof FakeFile)) throw new Error('readAsArrayBuffer expects FakeFile');
    return new Uint8Array(file._data).buffer;
  }
}

const sandbox = {
  atob: (s) => Buffer.from(s, 'base64').toString('binary'),
  Uint8Array, Int32Array, Math, Number, String, Error, Promise, BigInt, Date,
  WebAssembly, Blob,
  File: FakeFile, FileReaderSync: FakeFileReaderSync,
  console,
  postMessage: null,
};
vm.createContext(sandbox);
const messages = [];
const waiters = [];
sandbox.postMessage = (msg) => {
  messages.push(msg);
  for (const w of waiters.splice(0)) w();
};
vm.runInContext(src, sandbox, { filename: 'worker-src.js' });
if (typeof sandbox.onmessage !== 'function') throw new Error('worker did not define onmessage');

function nextMessage(filter) {
  return new Promise((resolve, reject) => {
    const check = () => {
      for (let i = 0; i < messages.length; i++) {
        const m = messages[i];
        if (filter(m)) { messages.splice(i, 1); resolve(m); return true; }
      }
      return false;
    };
    if (check()) return;
    waiters.push(() => {
      if (check()) return;
      // 有些消息不匹配，继续等
      waiters.push(arguments.callee ? () => {} : () => {});
    });
  });
}
function waitFor(pred, label, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout waiting for ' + label)), timeoutMs);
    const tick = () => {
      for (let i = 0; i < messages.length; i++) {
        const m = messages[i];
        if (pred(m)) { messages.splice(i, 1); clearTimeout(t); resolve(m); return; }
      }
      waiters.push(tick);
    };
    tick();
  });
}
function post(data) { messages.length = 0; sandbox.onmessage({ data }); }

function makeBytes(n, seed) {
  const b = Buffer.alloc(n); let x = seed >>> 0;
  for (let i = 0; i < n; i++) { x = (x * 1664525 + 1013904223) >>> 0; b[i] = x >>> 24; }
  return b;
}
const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');

async function gen(oldB, newB, newName, mb) {
  const headroom = 10 + Buffer.byteLength(newName || 'f.bin') + 20;
  const msg = { cmd: 'gen', old: new FakeFile(oldB), new: new FakeFile(newB, newName), headroom };
  if (mb !== undefined) msg.mb = mb;
  post(msg);
  const d = await waitFor((m) => m.cmd === 'done' || m.cmd === 'error', 'gen');
  if (d.cmd === 'error') throw new Error('gen error: ' + (d.code || d.detail || d.msg));
  const buf = Buffer.from(d.patch);
  // 主线程负责填补丁壳头：Worker 只把 diff 写到 headroom 之后
  const nameBytes = Buffer.from(newName || 'f.bin', 'utf8');
  buf.write('HDX3', 0, 'latin1');
  buf.writeUInt32LE(newB.length, 4);
  buf.writeUInt16LE(nameBytes.length, 8);
  nameBytes.copy(buf, 10);
  Buffer.from(d.digest, 'hex').copy(buf, 10 + nameBytes.length);
  return { patch: buf, digest: d.digest, mem: d.mem };
}

async function apply(oldB, patch, head) {
  post({ cmd: 'apply', old: new FakeFile(oldB), patch: new FakeFile(patch), off: head.off, size: head.size });
  const d = await waitFor((m) => m.cmd === 'done' || m.cmd === 'error', 'apply');
  if (d.cmd === 'error') return { error: d.code || d.detail || d.msg };
  const bytes = Buffer.from(await d.blob.arrayBuffer());
  return { bytes, digest: d.digest, mem: d.mem, wrote: d.wrote };
}

function parseHead(patch) {
  const magic = patch.subarray(0, 4).toString('latin1');
  const size = patch.readUInt32LE(4);
  const nameLen = patch.readUInt16LE(8);
  let off = 10 + nameLen + (magic === 'HDX3' ? 20 : 0);
  return { size, off };
}

(async () => {
  // 1MB 修改：生成 + 流式还原（OUT_CHUNK=64KB -> 16 块）
  const oldB = makeBytes(1024 * 1024, 1);
  const newB = Buffer.from(oldB);
  for (let i = 0; i < 5000; i++) newB[(i * 977) % newB.length] ^= 0x5a;
  const g = await gen(oldB, newB, 'big.bin');
  if (g.digest !== sha1(newB)) throw new Error('gen digest mismatch');
  const head = parseHead(g.patch);
  if (head.size !== newB.length) throw new Error('head size mismatch');
  const a = await apply(oldB, g.patch, head);
  if (a.error) throw new Error('apply error: ' + a.error);
  if (!a.bytes.equals(newB)) throw new Error('restored bytes mismatch');
  if (a.digest !== sha1(newB)) throw new Error('restored digest mismatch');
  if (a.mem !== 16) throw new Error('wasm memory should stay 16MB, got ' + a.mem);
  console.log(`worker 1MB: ok bytes=${a.bytes.length} chunks=${Math.ceil(a.bytes.length / OUT_CHUNK)} mem=${a.mem}MB digest=${a.digest.slice(0, 12)}`);

  // 1MB 随机数据：补丁接近 1MB，覆盖补丁顺序读缓存的多个 256KB 窗口
  const randOld = makeBytes(1024 * 1024, 31);
  const randNew = makeBytes(1024 * 1024, 32);
  const gRand = await gen(randOld, randNew, 'random.bin');
  if (gRand.patch.length < 512 * 1024) throw new Error('random patch unexpectedly small: ' + gRand.patch.length);
  const aRand = await apply(randOld, gRand.patch, parseHead(gRand.patch));
  if (aRand.error) throw new Error('random apply error: ' + aRand.error);
  if (!aRand.bytes.equals(randNew)) throw new Error('random restored bytes mismatch');
  if (aRand.digest !== sha1(randNew)) throw new Error('random restored digest mismatch');
  console.log(`worker 1MB random: ok patch=${gRand.patch.length}B bytes=${aRand.bytes.length} mem=${aRand.mem}MB digest=${aRand.digest.slice(0, 12)}`);

  // matchBlock 档位：六个合法值都能生成并还原，非法值回退到默认 64
  const mbOld = makeBytes(256 * 1024, 41);
  const mbNew = Buffer.from(mbOld);
  for (let i = 0; i < 1000; i++) mbNew[(i * 977 + 3) % mbNew.length] ^= 0x5a;
  const mbPatches = {};
  for (const mb of [32, 64, 128, 256, 512, 1024]) {
    const gMb = await gen(mbOld, mbNew, 'mb.bin', mb);
    const aMb = await apply(mbOld, gMb.patch, parseHead(gMb.patch));
    if (aMb.error) throw new Error(`matchBlock ${mb} apply error: ${aMb.error}`);
    if (!aMb.bytes.equals(mbNew)) throw new Error(`matchBlock ${mb} restored bytes mismatch`);
    if (aMb.digest !== sha1(mbNew)) throw new Error(`matchBlock ${mb} restored digest mismatch`);
    mbPatches[mb] = gMb.patch;
    console.log(`worker matchBlock ${String(mb).padEnd(4)}: ok patch=${gMb.patch.length}B`);
  }
  const gBadMb = await gen(mbOld, mbNew, 'mb.bin', 999);
  if (!gBadMb.patch.equals(mbPatches[64])) throw new Error('invalid matchBlock did not fall back to 64');
  console.log('worker matchBlock invalid 999: fell back to 64');

  // 错误分支：旧文件大小不对
  const bad = await apply(makeBytes(4096, 9), g.patch, head);
  if (bad.error !== 'err.applyFailed') throw new Error('bad old size not rejected: ' + JSON.stringify(bad));
  console.log('worker bad-old: ' + bad.error);

  // 错误分支：补丁被截断（读不到完整 diff）
  const bad2 = await apply(oldB, g.patch.subarray(0, g.patch.length - 16), head);
  if (!bad2.error) throw new Error('truncated patch not rejected');
  console.log('worker truncated-patch: ' + bad2.error);

  // 进度消息：大文件时应至少收到一次 progress
  const bigOld = makeBytes(8 * 1024 * 1024, 21);
  const bigNew = Buffer.from(bigOld);
  for (let i = 0; i < 3000; i++) bigNew[(i * 65537) % bigNew.length] ^= 0xff;
  const g2 = await gen(bigOld, bigNew, 'big2.bin');
  messages.length = 0;
  post({ cmd: 'apply', old: new FakeFile(bigOld), patch: new FakeFile(g2.patch), off: parseHead(g2.patch).off, size: bigNew.length });
  let progress = 0;
  const done = await waitFor((m) => m.cmd === 'done' || m.cmd === 'error', 'apply2', 60000);
  for (const m of messages) if (m.cmd === 'progress') progress++;
  if (done.cmd === 'error') throw new Error('apply2 error: ' + (done.code || done.detail || done.msg));
  const bytes2 = Buffer.from(await done.blob.arrayBuffer());
  if (!bytes2.equals(bigNew)) throw new Error('8MB restored bytes mismatch');
  if (progress < 1) throw new Error('expected progress messages, got ' + progress);
  console.log(`worker 8MB: ok mem=${done.mem}MB progress=${progress} digest=${done.digest.slice(0, 12)}`);

  // 一键校验：只回报 SHA-1，不产生输出 Blob（也不该有 blob 字段）
  messages.length = 0;
  post({ cmd: 'apply', old: new FakeFile(bigOld), patch: new FakeFile(g2.patch), off: parseHead(g2.patch).off, size: bigNew.length, verifyOnly: true });
  const v = await waitFor((m) => m.cmd === 'done' || m.cmd === 'error', 'verify', 60000);
  if (v.cmd === 'error') throw new Error('verify error: ' + (v.code || v.detail || v.msg));
  if (!v.verifyOnly) throw new Error('verify result missing verifyOnly flag');
  if (v.blob) throw new Error('verify mode must not return a blob');
  if (v.digest !== sha1(bigNew)) throw new Error('verify digest mismatch');
  if (v.wrote !== bigNew.length) throw new Error('verify wrote mismatch: ' + v.wrote);
  if (v.mem !== 16) throw new Error('verify wasm memory should stay 16MB, got ' + v.mem);
  console.log(`worker verify 8MB: ok wrote=${v.wrote} mem=${v.mem}MB digest=${v.digest.slice(0, 12)}`);
  console.log('WORKER TESTS PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
