#!/usr/bin/env node
'use strict';

/**
 * 把 HDiffPatch 源码里的 `throw std::runtime_error(...);` 换成 `__builtin_trap();`。
 *
 * 目标 wasm 是裸 wasm32（-nostdlib -fno-exceptions），没有 C++ 异常运行时；
 * 这些 throw 只在 I/O 错误、参数非法等"不该发生"的路径触发，换成 trap 后
 * 一旦触发就立即 trap，而不是编译失败或留下未定义行为。
 *
 * 扫描时跳过行注释、块注释以及字符串/字符字面量，只替换完整的 throw 语句；
 * 保留原文件的换行（上游部分文件是 CRLF）。
 *
 * 用法：node tools/replace-throw.js <dir> [...]
 */

const fs = require('fs');
const path = require('path');

function transform(text) {
  const out = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      let j = text.indexOf('\n', i);
      if (j < 0) j = n;
      out.push(text.slice(i, j));
      i = j;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      let j = text.indexOf('*/', i + 2);
      j = j < 0 ? n : j + 2;
      out.push(text.slice(i, j));
      i = j;
      continue;
    }
    if (c === '"' || c === "'") {
      const q = c;
      let j = i + 1;
      while (j < n) {
        if (text[j] === '\\') { j += 2; continue; }
        if (text[j] === q) { j += 1; break; }
        j += 1;
      }
      out.push(text.slice(i, j));
      i = j;
      continue;
    }
    if (text.startsWith('throw', i) && (i === 0 || !/[A-Za-z0-9_]/.test(text[i - 1]))) {
      let j = i + 5;
      while (j < n && /\s/.test(text[j])) j += 1;
      if (text.startsWith('std::runtime_error', j)) {
        j += 'std::runtime_error'.length;
        while (j < n && /\s/.test(text[j])) j += 1;
        if (text[j] === '(') {
          let depth = 0;
          let k = j;
          while (k < n) {
            const ch = text[k];
            if (ch === '(') depth += 1;
            else if (ch === ')') {
              depth -= 1;
              if (depth === 0) { k += 1; break; }
            } else if (ch === '"' || ch === "'") {
              const q = ch;
              k += 1;
              while (k < n) {
                if (text[k] === '\\') { k += 2; continue; }
                if (text[k] === q) { k += 1; break; }
                k += 1;
              }
              continue;
            }
            k += 1;
          }
          while (k < n && /\s/.test(text[k])) k += 1;
          if (text[k] === ';') {
            out.push('__builtin_trap();');
            i = k + 1;
            continue;
          }
        }
      }
    }
    out.push(c);
    i += 1;
  }
  return out.join('');
}

function walk(p) {
  const st = fs.statSync(p);
  if (st.isDirectory()) {
    for (const name of fs.readdirSync(p)) walk(path.join(p, name));
  } else if (/\.(c|cc|cpp|h|hpp)$/.test(p)) {
    const old = fs.readFileSync(p, 'utf8');
    const neu = transform(old);
    if (neu !== old) fs.writeFileSync(p, neu);
  }
}

const roots = process.argv.slice(2);
if (!roots.length) {
  console.error('用法：node tools/replace-throw.js <dir> [...]');
  process.exit(1);
}
for (const root of roots) walk(root);
