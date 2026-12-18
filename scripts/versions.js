#!/usr/bin/env node
'use strict';

/**
 * 页面版本号管理。
 *
 * 规则：
 * - 每页正文有且只有一个 class="ver">vN<，N 是该 HTML 自创建以来被提交修改的次数，
 *   创建这个页面的提交算第 1 次。
 * - 只改某个页面时，只有那个页面的 N 增加；发版标签继续使用 vX.Y.Z，与页面版本无关。
 * - 本次提交本身也会让 N 增加 1，所以提交前运行 sync 写入“提交后的值”，
 *   提交后（以及 CI）运行 check 校验。
 *
 * 用法：
 *   node scripts/versions.js check   # 校验每个页面的 vN 是否等于该文件的提交次数
 *   node scripts/versions.js sync    # 为下一次提交准备页面版本（提交前运行）
 */

const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const PAGE_VERSION_RE = /^\d+$/;
// 页面只可能出现在子项目目录里；这些目录不是子项目，扫的时候直接跳过。
const SKIP_DIRS = new Set([
  '.git',
  '.github',
  'node_modules',
  'tests',
  'scripts',
  'test-results',
  'playwright-report',
  'blob-report',
]);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && entry.name.endsWith('.html')) out.push(path.relative(ROOT, full));
  }
  return out.sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

function readPages() {
  return walk(ROOT).map((rel) => {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    return { rel, html };
  });
}

function markersIn(html) {
  return [...html.matchAll(/class="ver"[^>]*>v([^<]*)</g)];
}

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

function git(args) {
  return execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' });
}

function ensureFullHistory() {
  let shallow;
  try {
    shallow = git(['rev-parse', '--is-shallow-repository']).trim();
  } catch {
    fail('无法读取 Git 历史：请在完整仓库中运行（不要使用下载的 zip 包）。');
  }
  if (shallow === 'true') {
    fail(
      '当前是浅克隆，无法按完整历史计算页面版本。\n' +
        '  本地请执行：git fetch --unshallow\n' +
        '  GitHub Actions 请在 checkout 步骤设置 fetch-depth: 0',
    );
  }
}

let headExistsCache;

function headExists() {
  if (headExistsCache === undefined) {
    headExistsCache =
      spawnSync('git', ['-C', ROOT, 'rev-parse', '--verify', '--quiet', 'HEAD']).status === 0;
  }
  return headExistsCache;
}

function headFiles() {
  if (!headExists()) return new Set();
  return new Set(git(['ls-tree', '-r', '--name-only', '-z', 'HEAD']).split('\0').filter(Boolean));
}

/** 当前 HEAD 历史中真正改过该页面的提交数；新文件/尚未提交的路径为 0。 */
function countCommits(rel) {
  if (!headExists()) return 0;
  return Number(git(['rev-list', '--count', 'HEAD', '--', rel]).trim());
}

/** 工作区（含暂存区）是否相对 HEAD 有改动；未进入 HEAD 的新页面也算。 */
function hasPendingChanges(rel, tracked) {
  if (!tracked.has(rel)) return true;
  const result = spawnSync('git', ['-C', ROOT, 'diff', '--quiet', 'HEAD', '--', rel]);
  if (result.status === 0) return false;
  if (result.status === 1) return true;
  fail(`无法检查 ${rel} 的改动状态：${result.error ? result.error.message : 'git diff 失败'}`);
}

function readSingleMarker(page) {
  const markers = markersIn(page.html);
  if (markers.length !== 1) {
    fail(`${page.rel} 里应该只有 1 个 class="ver">vN< 版本号，实际找到 ${markers.length} 个`);
  }
  return markers[0][1];
}

function replaceMarker(html, next) {
  return html.replace(/class="ver"[^>]*>v([^<]*)</g, (marker) =>
    marker.replace(/>v([^<]*)</, `>v${next}<`),
  );
}

function check() {
  ensureFullHistory();
  const pages = readPages();
  if (pages.length === 0) fail('没有找到任何 .html 页面');

  const tracked = headFiles();
  const problems = [];
  const rows = [];

  for (const page of pages) {
    const current = readSingleMarker(page);
    const commits = countCommits(page.rel);
    rows.push({ rel: page.rel, version: current, commits });

    if (!PAGE_VERSION_RE.test(current)) {
      problems.push(`${page.rel}：版本标记应为 vN（例如 v12），当前是 v${current}`);
      continue;
    }
    if (!tracked.has(page.rel)) {
      problems.push(`${page.rel}：尚未进入当前提交历史（新页面创建提交应标 v1）`);
      continue;
    }
    if (Number(current) !== commits) {
      problems.push(
        `${page.rel}：标记 v${current}，按当前历史应为 v${commits}（从创建起共 ${commits} 次提交）`,
      );
    }
  }

  if (problems.length > 0) {
    fail(
      '页面版本号与该文件的提交次数不一致：\n' +
        `${problems.map((line) => `  ${line}`).join('\n')}\n\n` +
        '提交页面前先运行 npm run version:sync，提交后再运行 npm run version:check。',
    );
  }

  console.log(
    `✓ ${pages.length} 个页面版本号都与各自提交次数一致（从创建提交算 1 次，不要求页面之间相同）：`,
  );
  for (const row of rows) console.log(`  ${row.rel}  v${row.version}`);
}

function sync() {
  ensureFullHistory();
  const pages = readPages();
  if (pages.length === 0) fail('没有找到任何 .html 页面');

  const tracked = headFiles();
  const changed = [];
  const pending = [];

  for (const page of pages) {
    const old = readSingleMarker(page);
    const commits = countCommits(page.rel);
    const target = String(commits + 1);
    const dirty = hasPendingChanges(page.rel, tracked);

    // 已提交且标记正确：保持原样，不需要为了别的页面改动而升级它。
    if (!dirty && old === String(commits)) continue;

    if (old !== target) {
      const html = replaceMarker(page.html, target);
      if (html === page.html) fail(`${page.rel} 的版本号替换失败`);
      fs.writeFileSync(path.join(ROOT, page.rel), html);
      changed.push({ rel: page.rel, old, target });
    }
    pending.push({ rel: page.rel, target, changed: old !== target });
  }

  if (pending.length === 0) {
    console.log('✓ 所有页面版本号都已与当前提交一致，没有需要同步的改动。');
    return;
  }

  console.log(
    changed.length > 0
      ? '✓ 已为下一次提交准备页面版本号：'
      : '✓ 页面版本号已经指向下一次提交后的值：',
  );
  const changedPaths = new Set(changed.map((item) => item.rel));
  for (const item of pending) {
    if (changedPaths.has(item.rel)) {
      const itemChanged = changed.find((entry) => entry.rel === item.rel);
      console.log(`  ${item.rel}  v${itemChanged.old} → v${item.target}`);
    } else {
      console.log(`  ${item.rel}  v${item.target}（已就绪）`);
    }
  }

  console.log('  这些页面有未提交改动；提交后请运行 npm run version:check。');
}

const [command] = process.argv.slice(2);
if (command === 'check') check();
else if (command === 'sync') sync();
else fail('用法：node scripts/versions.js <check|sync>');
