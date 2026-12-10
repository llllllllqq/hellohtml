// 流式还原（hd_patch_jsstream）的 Node 验证：
//  - 旧文件 / 补丁通过 import 回调动进出 wasm，新文件通过 hd_write_new 直接交给 JS
//  - 与内存版 hd_patch_stream 比对字节、与原始新文件比对 SHA-1
//  - 统计旧文件读取次数、单次最大读取、输出块数，以及 wasm 内存是否保持 16MB
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const wasm = fs.readFileSync(process.env.WASM || path.join(__dirname, '..', 'out/hdiffpatch-stripped.wasm'));

function makeBytes(n, seed) {
  const b = Buffer.alloc(n);
  let x = seed >>> 0;
  for (let i = 0; i < n; i++) {
    x = (x * 1664525 + 1013904223) >>> 0;
    b[i] = x >>> 24;
  }
  return b;
}
const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');

// 用与页面生成端相同的方式（jsstream）生成补丁
async function makeDiff(oldBuf, newBuf) {
  const writes = [];
  const state = { memory: null };
  const imports = {
    env: {
      hd_read_new(pos, dst, len) {
        pos = Number(pos); len = Number(len);
        if (pos + len > newBuf.length) return 0;
        new Uint8Array(state.memory.buffer, dst, len).set(newBuf.subarray(pos, pos + len));
        return 1;
      },
      hd_read_old(pos, dst, len) {
        pos = Number(pos); len = Number(len);
        if (pos + len > oldBuf.length) return 0;
        new Uint8Array(state.memory.buffer, dst, len).set(oldBuf.subarray(pos, pos + len));
        return 1;
      },
      hd_write_diff(pos, src, len) {
        pos = Number(pos); len = Number(len);
        writes.push({ pos, data: Buffer.from(new Uint8Array(state.memory.buffer, src, len)) });
        return 1;
      },
      hd_read_diff(pos, dst, len) {
        pos = Number(pos); len = Number(len);
        const tmp = Buffer.alloc(len), filled = new Uint8Array(len);
        for (const c of writes) {
          if (c.pos + c.data.length <= pos) continue;
          if (c.pos >= pos + len) break;
          const s = Math.max(0, pos - c.pos), e = Math.min(c.data.length, pos + len - c.pos);
          for (let i = s; i < e; i++) { tmp[i - s] = c.data[i]; filled[i - s] = 1; }
        }
        for (let i = 0; i < len; i++) if (!filled[i]) return 0;
        new Uint8Array(state.memory.buffer, dst, len).set(tmp);
        return 1;
      },
      hd_write_new() { return 0; },
    },
  };
  const { instance } = await WebAssembly.instantiate(wasm, imports);
  const e = instance.exports;
  state.memory = e.memory;
  e.hd_set_heap(e.hd_heap_base());
  if (!e.hd_diff_jsstream(BigInt(newBuf.length), BigInt(oldBuf.length), 64)) throw new Error('diff failed');
  let total = 0;
  for (const c of writes) total = Math.max(total, c.pos + c.data.length);
  const diff = Buffer.alloc(total);
  for (const c of writes) c.data.copy(diff, c.pos);
  return diff;
}

// 内存版还原（当前线上逻辑），用于逐字节对照
async function patchMemory(oldBuf, diff, newSize) {
  const imports = { env: {} };
  for (const name of ['hd_read_new', 'hd_read_old', 'hd_read_diff', 'hd_write_diff', 'hd_write_new']) {
    imports.env[name] = () => 0;
  }
  const { instance } = await WebAssembly.instantiate(wasm, imports);
  const e = instance.exports;
  const align = (x) => (x + 15) & ~15;
  const H = e.hd_heap_base(), dp = align(H + oldBuf.length), op = align(dp + diff.length);
  const need = op + newSize + 32 * 1024 * 1024;
  if (need > e.memory.buffer.byteLength) e.memory.grow(Math.ceil((need - e.memory.buffer.byteLength) / 65536));
  const m = new Uint8Array(e.memory.buffer);
  m.set(oldBuf, H); m.set(diff, dp);
  e.hd_set_heap(align(op + newSize + 1024));
  if (!e.hd_patch_stream(op, newSize, H, oldBuf.length, dp, diff.length)) throw new Error('memory patch failed');
  return Buffer.from(new Uint8Array(e.memory.buffer, op, newSize));
}

const OUT_CHUNK = 4 * 1024 * 1024;

// 流式还原：统计回调行为，输出攒成 4MB 块（与页面 Worker 的写法一致）
async function patchStream(oldBuf, diff, newSize, cacheBytes, label) {
  let oldReads = 0, oldReadBytes = 0, maxOldRead = 0, patchReads = 0, patchReadBytes = 0;
  let wrote = 0, outWrites = 0, chunkCount = 0;
  let outBuf = new Uint8Array(OUT_CHUNK), outLen = 0;
  const parts = [];
  const state = { memory: null };
  function flush() {
    if (!outLen) return;
    parts.push(Buffer.from(outBuf.subarray(0, outLen)));
    outLen = 0;
    chunkCount++;
  }
  const fail = (msg) => { throw new Error(msg); };
  const imports = {
    env: {
      hd_read_new() { return 0; },
      hd_read_old(pos, dst, len) {
        pos = Number(pos); len = Number(len);
        if (pos + len > oldBuf.length) return 0;
        oldReads++; oldReadBytes += len; if (len > maxOldRead) maxOldRead = len;
        new Uint8Array(state.memory.buffer, dst, len).set(oldBuf.subarray(pos, pos + len));
        return 1;
      },
      hd_read_diff(pos, dst, len) {
        pos = Number(pos); len = Number(len);
        if (pos + len > diff.length) return 0;
        patchReads++; patchReadBytes += len;
        new Uint8Array(state.memory.buffer, dst, len).set(diff.subarray(pos, pos + len));
        return 1;
      },
      hd_write_diff() { return 0; },
      hd_write_new(pos, src, len) {
        pos = Number(pos); len = Number(len);
        if (pos !== wrote) return 0;
        if (wrote + len > newSize) return 0;
        outWrites++;
        const view = new Uint8Array(state.memory.buffer, src, len);
        let off = 0;
        while (off < len) {
          const n = Math.min(len - off, OUT_CHUNK - outLen);
          outBuf.set(view.subarray(off, off + n), outLen);
          outLen += n; off += n;
          if (outLen === OUT_CHUNK) flush();
        }
        wrote += len;
        return 1;
      },
    },
  };
  const { instance } = await WebAssembly.instantiate(wasm, imports);
  const e = instance.exports;
  state.memory = e.memory;
  e.hd_set_heap(e.hd_heap_base());
  const t0 = process.hrtime.bigint();
  const ok = e.hd_patch_jsstream(BigInt(oldBuf.length), BigInt(diff.length), BigInt(newSize), cacheBytes);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  flush();
  const pages = e.memory.buffer.byteLength / 65536;
  const out = Buffer.concat(parts);
  const eq = ok === 1 && wrote === newSize && out.length === newSize;
  return { ok: !!ok, eq, out, wrote, pages, ms, oldReads, oldReadBytes, maxOldRead, patchReads, patchReadBytes, outWrites, chunkCount };
}

async function main() {
  const cases = [];
  // 小文件：整份旧文件缓存，应只需 1 次旧读取
  {
    const a = makeBytes(200000, 2), b = Buffer.from(a);
    for (let i = 50000; i < 50200; i++) b[i] ^= 0x5a;
    cases.push({ label: 'small-edit-200k', old: a, neu: b });
  }
  // 大文件：step 缓存，旧读取应变成少量大块
  cases.push({ label: 'random-5m', old: makeBytes(5 * 1024 * 1024, 4), neu: makeBytes(5 * 1024 * 1024, 5) });
  cases.push({ label: 'random-20m', old: makeBytes(20 * 1024 * 1024, 11), neu: makeBytes(20 * 1024 * 1024, 12) });
  // 插入/重复模式：patch 很小，但要按 cover 读旧文件
  {
    const pat = Buffer.alloc(64 * 1024);
    for (let i = 0; i < pat.length; i++) pat[i] = (i * 17 + (i >> 3)) & 255;
    const old = Buffer.alloc(4 * 1024 * 1024);
    for (let i = 0; i < old.length; i += pat.length) pat.copy(old, i);
    const neu = Buffer.concat([
      old.subarray(0, 1000000),
      Buffer.from('INSERTED-TEXT'.repeat(200)),
      old.subarray(1000000, 3000000),
      Buffer.from([1, 2, 3, 4, 5]),
      old.subarray(3000000),
    ]);
    cases.push({ label: 'repeated-4m', old, neu });
  }
  // 大文件只改少量字节：cover 覆盖大部分旧文件，验证 step 缓存把随机读变成块读
  {
    const old = makeBytes(20 * 1024 * 1024, 41);
    const neu = Buffer.from(old);
    for (let k = 0; k < 200; k++) {
      const at = (k * 104729 + 17) % (neu.length - 8);
      neu[at] ^= 0xff; neu[at + 3] ^= 0x5a;
    }
    cases.push({ label: 'similar-20m', old, neu });
  }
  {
    const old = makeBytes(12 * 1024 * 1024, 51);
    const neu = Buffer.from(old);
    for (let k = 0; k < 120; k++) {
      const at = (k * 65537 + 11) % (neu.length - 8);
      neu[at] ^= 0xff;
    }
    cases.push({ label: 'similar-12m', old, neu });
  }
  // 空旧文件
  cases.push({ label: 'empty-old', old: Buffer.alloc(0), neu: makeBytes(10000, 7) });

  for (const c of cases) {
    const diff = await makeDiff(c.old, c.neu);
    const mem = await patchMemory(c.old, diff, c.neu.length);
    if (!mem.equals(c.neu)) throw new Error(`${c.label}: memory patch mismatch`);
    const r = await patchStream(c.old, diff, c.neu.length, 0, c.label);
    const shaOk = sha1(r.out) === sha1(c.neu);
    console.log(
      `${c.label}: old=${c.old.length} new=${c.neu.length} diff=${diff.length} ok=${r.ok} equal=${r.out.equals(c.neu)} sha1ok=${shaOk}` +
      ` pages=${r.pages} (${(r.pages * 64 / 1024).toFixed(0)}MB) ms=${r.ms.toFixed(1)}` +
      ` oldReads=${r.oldReads} maxOldRead=${r.maxOldRead} patchReads=${r.patchReads}` +
      ` outWrites=${r.outWrites} chunks=${r.chunkCount}`
    );
    if (!r.ok || !r.out.equals(c.neu) || !shaOk) {
      for (let i = 0; i < r.out.length; i++) if (r.out[i] !== c.neu[i]) { console.log('first mismatch', i); break; }
      process.exit(1);
    }
  }

  // 缓存大小对流式读取次数的影响（20MB，大文件只改少量字节）
  {
    const old = makeBytes(20 * 1024 * 1024, 21), neu = Buffer.from(old);
    for (let k = 0; k < 200; k++) { const at = (k * 104729 + 3) % (neu.length - 8); neu[at] ^= 0xff; }
    const diff = await makeDiff(old, neu);
    for (const cache of [0, 4 * 1024 * 1024, 8 * 1024 * 1024, 12 * 1024 * 1024]) {
      const r = await patchStream(old, diff, neu.length, cache, 'cache-test');
      console.log(`cache=${cache ? cache / 1024 / 1024 + 'MB' : 'auto'} pages=${r.pages} ms=${r.ms.toFixed(1)}` +
        ` oldReads=${r.oldReads} maxOldRead=${r.maxOldRead} oldBytes=${r.oldReadBytes} equal=${r.out.equals(neu)}`);
      if (!r.out.equals(neu)) process.exit(1);
    }
  }

  // 旧文件大小不匹配 / 补丁损坏应当失败
  {
    const old = makeBytes(8192, 31), neu = makeBytes(8192, 32);
    const diff = await makeDiff(old, neu);
    const bad = await patchStream(makeBytes(4096, 33), diff, neu.length, 0, 'bad-old');
    if (bad.ok) { console.log('bad-old: expected failure but ok'); process.exit(1); }
    const broken = Buffer.from(diff); broken[0] ^= 0xff;
    const bad2 = await patchStream(old, broken, neu.length, 0, 'bad-diff');
    if (bad2.ok) { console.log('bad-diff: expected failure but ok'); process.exit(1); }
    console.log('bad-old/bad-diff: correctly rejected');
  }
  console.log('ALL STREAM TESTS PASSED');
}

main().catch((e) => { console.error(e); process.exit(1); });
