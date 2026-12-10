#!/usr/bin/env node
'use strict';

// 删除 wasm 里的 target_features 自定义 section。
// clang 会声明 bulk-memory-opt / call-indirect-overlong / nontrapping-fptoint 等特性，
// 但实际代码没有用；去掉后旧浏览器不会因为"未知特性"拒绝加载。
// 用法：node strip.js（读 out/hdiffpatch.wasm，写 out/hdiffpatch-stripped.wasm）
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, 'out/hdiffpatch.wasm');
const dst = path.join(__dirname, 'out/hdiffpatch-stripped.wasm');
const b = fs.readFileSync(src);
let p = 8;
const chunks = [b.slice(0, 8)];
function u() {
  let r = 0, s = 0, x;
  do { x = b[p++]; r |= (x & 0x7f) << s; s += 7; } while (x & 0x80);
  return r >>> 0;
}
while (p < b.length) {
  const start = p;
  const id = b[p++];
  const size = u();
  const end = p + size;
  let drop = false;
  if (id === 0) {
    let q = p, n = 0, s2 = 0, x;
    do { x = b[q++]; n |= (x & 0x7f) << s2; s2 += 7; } while (x & 0x80);
    if (b.slice(q, q + n).toString('utf8') === 'target_features') drop = true;
  }
  if (!drop) chunks.push(b.slice(start, end));
  p = end;
}
fs.writeFileSync(dst, Buffer.concat(chunks));
console.log('stripped', b.length, '->', fs.statSync(dst).size);
