#!/usr/bin/env node
'use strict';

/**
 * 发版前校验：`差分补丁器` 页面内嵌的 HDiffPatch 版本必须等于上游最新 release。
 *
 * 背景：HDiffPatch 不是 npm 依赖，wasm 是手工编译后 Base64 内联进 HTML 的，
 * Dependabot / 依赖图都看不见它。所以只能由发版流程主动去问上游。
 *
 * 用法：
 *   node scripts/upstream.js check      # CI 在 release.yml 里调用；本地可手动跑
 *
 * 通过条件（三选一）：
 *   1. 上游最新版本 == upstream.json 的 version            → 正常通过
 *   2. 上游最新版本 == upstream.json 的 acknowledgedVersion → 打警告后通过（明确记录"已知新版、暂不跟进"）
 *   3. 其余情况（上游更新了，或上游比本地还旧、查不到）     → 退出码 1，发版被拦下
 *
 * 需要联网访问 api.github.com。带 GITHUB_TOKEN 环境变量时用 token，
 * 避免 CI 撞上未认证的 60 次/小时限额。
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const PROJECT = path.join(ROOT, '差分补丁器');
const RECORD_PATH = path.join(PROJECT, 'upstream.json');
const PAGE_PATH = path.join(PROJECT, 'hdiffpatch-ultralow.html');
const README_PATH = path.join(PROJECT, 'README.md');

const API = 'https://api.github.com';

/** 去掉 tag 前缀 `v`，只留数字版本，好比较。 */
function normalize(tag) {
  return String(tag || '').trim().replace(/^v/i, '');
}

function readRecord() {
  const record = JSON.parse(fs.readFileSync(RECORD_PATH, 'utf8'));
  if (!record.repo || !/^[\w.-]+\/[\w.-]+$/.test(record.repo)) {
    throw new Error('upstream.json 的 repo 应该是 "owner/name"');
  }
  if (!/^\d+\.\d+\.\d+$/.test(normalize(record.version))) {
    throw new Error('upstream.json 的 version 应该是 x.y.z');
  }
  return record;
}

/** 页面和 README 里写的版本必须和 upstream.json 一致，否则"记录"和"实物"已经脱节。 */
function checkLocalConsistency(record) {
  const version = normalize(record.version);
  const page = fs.readFileSync(PAGE_PATH, 'utf8');
  const readme = fs.readFileSync(README_PATH, 'utf8');

  if (!page.includes(`HDiffPatch ${version}`)) {
    throw new Error(`页面里没有出现 "HDiffPatch ${version}"，upstream.json 和页面实际内嵌的版本对不上`);
  }
  if (!readme.includes(version)) {
    throw new Error(`子项目 README 里没有出现 ${version}，upstream.json 和文档对不上`);
  }
}

async function fetchLatest(repo) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'hellohtml-upstream-check',
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

  const res = await fetch(`${API}/repos/${repo}/releases/latest`, { headers });
  if (res.status === 404) throw new Error(`${repo} 没有 latest release，或仓库不存在`);
  if (!res.ok) throw new Error(`GitHub API 返回 ${res.status} ${res.statusText}`);
  const data = await res.json();
  if (!data.tag_name) throw new Error(`${repo} 的 latest release 没有 tag_name`);
  return { tag: data.tag_name, url: data.html_url, published: data.published_at };
}

async function check() {
  const record = readRecord();
  checkLocalConsistency(record);

  const local = normalize(record.version);
  const acknowledged = normalize(record.acknowledgedVersion || '');
  let latest;
  try {
    latest = await fetchLatest(record.repo);
  } catch (error) {
    // 发布是硬校验：查不到上游就停下，不要带着"可能落后"的状态发版。
    console.error(`✗ 无法确认上游版本：${error.message}`);
    console.error('  发版被拦下。若是网络问题，重跑一次；若是上游仓库迁移，先改 upstream.json 的 repo。');
    process.exit(1);
  }

  const upstream = normalize(latest.tag);

  if (upstream === local) {
    console.log(`✓ 差分补丁器内嵌 HDiffPatch v${local} = 上游最新 v${upstream}`);
    console.log(`  ${latest.url}（发布 ${String(latest.published).slice(0, 10)}）`);
    return;
  }

  if (acknowledged && upstream === acknowledged) {
    console.log(`⚠ 上游已发布 v${upstream}，upstream.json 已记录"确认暂不跟进"（仍用 v${local}）`);
    console.log(`  ${latest.url}`);
    return;
  }

  console.error(`✗ 上游 HDiffPatch 已有新版本 v${upstream}，本仓库内嵌 v${local}`);
  console.error(`  ${latest.url}`);
  console.error('  发版被拦下。升级步骤：');
  console.error('    1. 用新版本源码重新编译 wasm，替换页面里的 WASM_B64');
  console.error('    2. 同步页面文案、子项目 README、LICENSE-hdiffpatch.txt 里的版本/版权行');
  console.error(`    3. 把 upstream.json 的 version 改成 ${upstream}`);
  console.error('  若确认这次不跟进，把 upstream.json 的 acknowledgedVersion 改成该版本并写清原因，');
  console.error('  让"暂不跟进"成为一次明确的提交，而不是静默跳过。');
  process.exit(1);
}

check().catch((error) => {
  console.error(`✗ 上游版本校验出错：${error.message}`);
  process.exit(1);
});
