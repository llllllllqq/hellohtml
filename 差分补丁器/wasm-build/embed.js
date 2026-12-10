#!/usr/bin/env node
'use strict';

// 把 out/hdiffpatch-stripped.wasm（Base64）和 worker-src.js 写回单文件页面。
// 默认写 ../hdiffpatch-ultralow.html；也可以传入页面路径。
//
// 用法：node embed.js [页面路径]
//   - 页面里 `var WASM_B64='...'` 会被替换成新 wasm
//   - 页面里 `var WORKER_SRC = "...";` 会被替换成 worker-src.js 的转义字符串，
//     worker 源里保留 __WASM_B64__ 占位符，运行时再注入，避免 68KB Base64 存两份。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const wasmPath = path.join(__dirname, 'out/hdiffpatch-stripped.wasm');
const workerPath = path.join(__dirname, 'worker-src.js');
const htmlPath = process.argv[2] || path.join(__dirname, '..', 'hdiffpatch-ultralow.html');

const b64 = fs.readFileSync(wasmPath).toString('base64');
const worker = fs.readFileSync(workerPath, 'utf8');
if (!worker.includes('__WASM_B64__')) throw new Error('worker-src.js 缺少 __WASM_B64__ 占位符');

let html = fs.readFileSync(htmlPath, 'utf8');
const workerRe = /var WORKER_SRC = "(?:[^"\\]|\\.)*";/;
if (!workerRe.test(html)) throw new Error('页面里找不到 WORKER_SRC');
html = html.replace(workerRe, 'var WORKER_SRC = ' + JSON.stringify(worker) + ';');

const wasmRe = /var WASM_B64='[A-Za-z0-9+/=]+';/;
if (!wasmRe.test(html)) throw new Error('页面里找不到 WASM_B64');
html = html.replace(wasmRe, "var WASM_B64='" + b64 + "';");

fs.writeFileSync(htmlPath, html);
const sha = crypto.createHash('sha256').update(fs.readFileSync(wasmPath)).digest('hex');
console.log(`已写入 ${path.relative(process.cwd(), htmlPath) || htmlPath}`);
console.log(`  wasm ${fs.statSync(wasmPath).size} 字节，sha256 ${sha}`);
console.log(`  base64 ${b64.length} 字符，worker 源 ${worker.length} 字符，页面 ${Buffer.byteLength(html)} 字节`);
