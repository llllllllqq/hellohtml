#!/usr/bin/env node
'use strict';

// 检查页面里的内嵌内容是否和本目录的构建产物/Worker 源一致：
//   1. 页面 WASM_B64 解码后写入 out/embedded.wasm，和 out/hdiffpatch-stripped.wasm 比 sha256
//   2. 页面 WORKER_SRC 解转义后和 worker-src.js 比内容
// wasm 是否字节一致取决于 clang/wasm-ld 版本：不同版本编出的 wasm 大小不同但行为可能等价，
// 所以默认只告警；带 --strict 时字节不一致也返回失败（发版前应使用同一工具链）。
//
// 用法：node tools/check-page-sync.js [--strict] [页面路径]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const args = process.argv.slice(2);
const strict = args.includes('--strict');
const pageArg = args.find((a) => !a.startsWith('--'));
const pagePath = pageArg || path.join(__dirname, '..', '..', 'hdiffpatch-ultralow.html');
const outPath = path.join(__dirname, '..', 'out', 'embedded.wasm');
const builtPath = path.join(__dirname, '..', 'out', 'hdiffpatch-stripped.wasm');
const workerPath = path.join(__dirname, '..', 'worker-src.js');

const html = fs.readFileSync(pagePath, 'utf8');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
let failed = false;

const wasmMatch = html.match(/var WASM_B64='([A-Za-z0-9+/=]+)';/);
if (!wasmMatch) {
  console.error('✗ 页面里找不到 WASM_B64');
  process.exit(1);
}
const embedded = Buffer.from(wasmMatch[1], 'base64');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, embedded);
console.log(`页面内嵌 wasm：${embedded.length} 字节，sha256 ${sha256(embedded)}`);

if (!fs.existsSync(builtPath)) {
  console.error(`✗ 缺少 ${builtPath}，先运行 ./build.sh`);
  failed = true;
} else {
  const built = fs.readFileSync(builtPath);
  console.log(`本地构建 wasm：${built.length} 字节，sha256 ${sha256(built)}`);
  if (!built.equals(embedded)) {
    const msg = '✗ 页面内嵌 wasm 与本地构建不一致（clang/wasm-ld 版本不同，或页面还没重新 embed）';
    if (strict) { console.error(msg); failed = true; } else { console.warn('⚠ ' + msg.slice(2)); }
  } else {
    console.log('✓ 页面内嵌 wasm 与本地构建逐字节一致');
  }
}

const workerMatch = html.match(/var WORKER_SRC = ("(?:[^"\\]|\\.)*");/);
if (!workerMatch) {
  console.error('✗ 页面里找不到 WORKER_SRC');
  failed = true;
} else {
  let pageWorker;
  try {
    pageWorker = JSON.parse(workerMatch[1]);
  } catch (e) {
    console.error('✗ 无法解析页面 WORKER_SRC：' + e.message);
    pageWorker = null;
  }
  if (pageWorker !== null) {
    const diskWorker = fs.readFileSync(workerPath, 'utf8');
    if (pageWorker !== diskWorker) {
      console.error('✗ 页面 WORKER_SRC 与 worker-src.js 不一致（改完 Worker 要重新 node embed.js）');
      failed = true;
    } else {
      console.log('✓ 页面 WORKER_SRC 与 worker-src.js 一致');
    }
  }
}

process.exit(failed ? 1 : 0);
