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

async function run(oldBytes, newBytes, label) {
  let old = oldBytes, neu = newBytes;
  let writes = [];
  const imports = {
    env: {
      hd_read_new(pos, dst, len) {
        pos = Number(pos); len = Number(len);
        if (pos + len > neu.length) return 0;
        new Uint8Array(memory.buffer, dst, len).set(neu.subarray(pos, pos + len));
        return 1;
      },
      hd_read_old(pos, dst, len) {
        pos = Number(pos); len = Number(len);
        if (pos + len > old.length) return 0;
        new Uint8Array(memory.buffer, dst, len).set(old.subarray(pos, pos + len));
        return 1;
      },
      hd_write_diff(pos, src, len) {
        pos = Number(pos); len = Number(len);
        writes.push({ pos, data: Buffer.from(new Uint8Array(memory.buffer, src, len)) });
        return 1;
      },
      hd_write_new() { return 0; },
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
        new Uint8Array(memory.buffer, dst, len).set(tmp);
        return 1;
      },
    },
  };
  const { instance } = await WebAssembly.instantiate(wasm, imports);
  const e = instance.exports;
  const memory = e.memory;
  e.hd_set_heap(e.hd_heap_base());
  const t0 = Date.now();
  const ok = e.hd_diff_jsstream(BigInt(neu.length), BigInt(old.length), 64);
  if (!ok) throw new Error('diff returned 0');
  let total = 0;
  for (const c of writes) total = Math.max(total, c.pos + c.data.length);
  const diff = Buffer.alloc(total);
  for (const c of writes) c.data.copy(diff, c.pos);
  const t1 = Date.now();

  const H = e.hd_heap_base();
  const align = (x) => (x + 15) & ~15;
  const dp = align(H + old.length);
  const op = align(dp + diff.length);
  const need = op + neu.length + 32 * 1024 * 1024;
  if (need > memory.buffer.byteLength) memory.grow(Math.ceil((need - memory.buffer.byteLength) / 65536));
  const m = new Uint8Array(memory.buffer);
  m.set(old, H); m.set(diff, dp);
  e.hd_set_heap(align(op + neu.length + 1024));
  const got = e.hd_patch_stream(op, neu.length, H, old.length, dp, diff.length);
  const out = Buffer.from(new Uint8Array(memory.buffer, op, neu.length));
  const eq = out.equals(neu);
  console.log(`${label}: old=${old.length} new=${neu.length} diff=${diff.length} patch=${got} equal=${eq} diffMs=${t1 - t0} patchMs=${Date.now() - t1} sha1=${crypto.createHash('sha1').update(diff).digest('hex').slice(0,12)}`);
  if (!eq) {
    for (let i = 0; i < out.length; i++) if (out[i] !== neu[i]) { console.log('first mismatch at', i, out[i], neu[i]); break; }
    process.exit(1);
  }
  return diff;
}

(async () => {
  const a = makeBytes(4096, 1), b = Buffer.from(a);
  for (let i = 100; i < 200; i++) b[i] ^= 0x5a;
  await run(a, b, 'small-edit');
  await run(makeBytes(200000, 2), makeBytes(200000, 3), 'random-200k');
  await run(makeBytes(500000, 4), makeBytes(500000, 5), 'random-500k');
  await run(makeBytes(4096, 6), makeBytes(4096, 6), 'identical');
  const pat = Buffer.alloc(64 * 1024);
  for (let i = 0; i < pat.length; i++) pat[i] = (i * 17 + (i >> 3)) & 255;
  const repOld = Buffer.alloc(1024 * 1024);
  for (let i = 0; i < repOld.length; i += pat.length) pat.copy(repOld, i);
  const repNew = Buffer.concat([repOld.subarray(0, 400000), Buffer.from('INSERTED-TEXT'.repeat(20)), repOld.subarray(400000, 700000), Buffer.from([1,2,3,4,5]), repOld.subarray(700000)]);
  await run(repOld, repNew, 'repeated-pattern');
  await run(makeBytes(5*1024*1024, 9), makeBytes(5*1024*1024, 10), 'random-5m');
  await run(makeBytes(20*1024*1024, 11), makeBytes(20*1024*1024, 12), 'random-20m');
  await run(Buffer.alloc(0), makeBytes(10000, 7), 'empty-old');
  await run(makeBytes(10000, 8), Buffer.alloc(0), 'empty-new');
})();
