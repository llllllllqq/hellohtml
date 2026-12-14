#!/usr/bin/env node
'use strict';

// 检查 wasm 代码段里 call_indirect 的立即数是否使用规范（最短）ULEB128 编码。
//
// 背景：clang 18 / 23 + lld 在重定位目标上会生成 5 字节的「零」：
//   call_indirect: 11 80 80 80 80 00 80 80 80 80 00   （typeidx=0、tableidx=0 都被拉长）
// 规范应为 11 00 00。Chrome 89 的旧 V8 验证器不接受这种非规范编码，会报
//   Compiling function #..:"qsort" failed: expected table index 0, found 0
// 新版 V8 容忍，所以平时测试发现不了。构建时加
//   -Wl,--compress-relocations -Wl,--strip-debug
// 可让 lld 把重定位立即数压回最短编码（两个参数必须同时给）。
//
// 用法：node tools/check-encoding.js <wasm 文件>
// 也可作为模块：const { checkEncoding } = require('./tools/check-encoding.js')

const fs = require('fs');

function readU32(buf, st, what) {
  const start = st.pos;
  let value = 0;
  let shift = 0;
  for (let i = 0; i < 5; i += 1) {
    if (st.pos >= buf.length) throw new Error(what + ': ULEB128 越过文件末尾');
    const b = buf[st.pos++];
    value += (b & 0x7f) * 2 ** shift;
    if ((b & 0x80) === 0) {
      return { value, len: st.pos - start };
    }
    shift += 7;
  }
  throw new Error(what + ': ULEB128 超过 5 字节');
}

function skipSleb(buf, st, what) {
  for (let i = 0; i < 10; i += 1) {
    if (st.pos >= buf.length) throw new Error(what + ': SLEB128 越过文件末尾');
    const b = buf[st.pos++];
    if ((b & 0x80) === 0) return;
  }
  throw new Error(what + ': SLEB128 超过 10 字节');
}

function ulebLen(v) {
  let n = 1;
  while (v >= 128) {
    v = Math.floor(v / 128);
    n += 1;
  }
  return n;
}

function skipBlockType(buf, st, what) {
  // 0x40（空）和 0x7f/0x7e/0x7d/0x7c 都是合法单字节 SLEB；带类型索引时也是 SLEB。
  skipSleb(buf, st, what);
}

/**
 * 解析 wasm 代码段，返回所有 call_indirect 站点。
 * @param {Buffer} buf
 * @returns {{sites: number, bad: Array<{func:number, typeidx:number, tableidx:number, typeBytes:number, tableBytes:number}>}}
 */
function checkEncoding(buf) {
  if (buf.length < 8 || buf.readUInt32LE(0) !== 0x6d736100) {
    throw new Error('不是 wasm 文件（magic 不对）');
  }
  const st = { pos: 8 };
  let sites = 0;
  let funcIndex = -1;
  const bad = [];
  const codeSection = 10;

  while (st.pos < buf.length) {
    const id = buf[st.pos++];
    const size = readU32(buf, st, 'section size');
    const end = st.pos + size.value;
    if (end > buf.length) throw new Error('section 长度越过文件末尾');
    if (id !== codeSection) {
      st.pos = end;
      continue;
    }
    const count = readU32(buf, st, 'code count');
    for (let f = 0; f < count.value; f += 1) {
      funcIndex += 1;
      const bodySize = readU32(buf, st, 'function body size');
      const bodyEnd = st.pos + bodySize.value;
      if (bodyEnd > end) throw new Error('function body 越过 code section');
      const localGroups = readU32(buf, st, 'local group count');
      for (let g = 0; g < localGroups.value; g += 1) {
        readU32(buf, st, 'local count');
        st.pos += 1; // valtype
      }
      while (st.pos < bodyEnd) {
        const op = buf[st.pos++];
        switch (op) {
          case 0x00: case 0x01: case 0x05: case 0x0b: case 0x0f:
          case 0x1a: case 0x1b:
            break;
          case 0x02: case 0x03: case 0x04:
            skipBlockType(buf, st, 'blocktype');
            break;
          case 0x0c: case 0x0d:
            readU32(buf, st, 'labelidx');
            break;
          case 0x0e: {
            const n = readU32(buf, st, 'br_table count').value;
            for (let i = 0; i < n; i += 1) readU32(buf, st, 'br_table label');
            readU32(buf, st, 'br_table default');
            break;
          }
          case 0x10:
            readU32(buf, st, 'funcidx');
            break;
          case 0x11: {
            const typeIdx = readU32(buf, st, 'call_indirect typeidx');
            const tableIdx = readU32(buf, st, 'call_indirect tableidx');
            sites += 1;
            if (typeIdx.len !== ulebLen(typeIdx.value) || tableIdx.len !== ulebLen(tableIdx.value)) {
              bad.push({
                func: funcIndex,
                typeidx: typeIdx.value,
                tableidx: tableIdx.value,
                typeBytes: typeIdx.len,
                tableBytes: tableIdx.len,
              });
            }
            break;
          }
          case 0x1c: {
            const n = readU32(buf, st, 'select type count').value;
            st.pos += n; // valtype 每项 1 字节
            break;
          }
          case 0x20: case 0x21: case 0x22: case 0x23: case 0x24:
          case 0x25: case 0x26:
            readU32(buf, st, 'idx');
            break;
          case 0x28: case 0x29: case 0x2a: case 0x2b: case 0x2c: case 0x2d:
          case 0x2e: case 0x2f: case 0x30: case 0x31: case 0x32: case 0x33:
          case 0x34: case 0x35: case 0x36: case 0x37: case 0x38: case 0x39:
          case 0x3a: case 0x3b: case 0x3c: case 0x3d: case 0x3e:
            readU32(buf, st, 'memarg align');
            readU32(buf, st, 'memarg offset');
            break;
          case 0x3f: case 0x40:
            st.pos += 1; // 保留字节 0x00
            break;
          case 0x41: case 0x42:
            skipSleb(buf, st, 'const');
            break;
          case 0x43:
            st.pos += 4;
            break;
          case 0x44:
            st.pos += 8;
            break;
          default:
            if (op >= 0x45 && op <= 0xc4) break; // 数值运算，无立即数
            throw new Error(`未支持的指令 0x${op.toString(16)}（函数 #${funcIndex}，偏移 ${st.pos - 1}）`);
        }
      }
      if (st.pos !== bodyEnd) throw new Error('function body 解析后位置不对');
    }
    if (st.pos !== end) throw new Error('code section 解析后位置不对');
    break;
  }
  if (funcIndex < 0) throw new Error('没有 code section');
  return { sites, bad };
}

module.exports = { checkEncoding };

if (require.main === module) {
  const file = process.argv[2];
  if (!file) {
    console.error('用法：node tools/check-encoding.js <wasm 文件>');
    process.exit(2);
  }
  const buf = fs.readFileSync(file);
  const { sites, bad } = checkEncoding(buf);
  console.log(`${file}: call_indirect ${sites} 处，非规范编码 ${bad.length} 处`);
  if (bad.length) {
    for (const b of bad.slice(0, 10)) {
      console.error(`  ✗ 函数 #${b.func}: typeidx=${b.typeidx}（${b.typeBytes} 字节），tableidx=${b.tableidx}（${b.tableBytes} 字节）`);
    }
    if (bad.length > 10) console.error(`  … 另有 ${bad.length - 10} 处`);
    console.error('Chrome 89 的 V8 会拒绝这种非规范 ULEB128；构建时请加 -Wl,--compress-relocations -Wl,--strip-debug');
    process.exit(1);
  }
  console.log('✓ call_indirect 立即数都是规范（最短）编码');
}
