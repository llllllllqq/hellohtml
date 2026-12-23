#!/usr/bin/env node
'use strict';

/**
 * 发版前校验：各子项目内嵌的第三方代码是否落后于上游最新版本。
 *
 * 背景：第三方依赖是直接拷进 HTML 或编译成 wasm 内联进页面的，npm / Dependabot
 * 都看不见它们。所以发版时必须主动去问上游。
 *
 * 用法：
 *   node scripts/upstream.js check      # release.yml 调用；本地也可手动跑
 *
 * 支持的 upstream.json：
 *   1. 旧格式（差分补丁器）：{ repo, version, acknowledgedVersion }
 *      上游通过 GitHub latest release 查询。
 *   2. 依赖列表（文本传输器）：{ page, dependencies: [...] }
 *      每个依赖按 source 选择 npm latest 或 GitHub latest release。
 *
 * 通过条件（每个依赖三选一）：
 *   1. 上游最新版本 == version            → 正常通过
 *   2. 上游最新版本 == acknowledgedVersion → 打警告后通过（明确记录“已知新版、暂不跟进”）
 *   3. 其余情况（上游更新了，或上游比本地还旧、查不到）→ 退出码 1，发版被拦下
 *
 * 需要联网访问 api.github.com 或 registry.npmjs.org。带 GITHUB_TOKEN 环境变量时，
 * GitHub 请求会用 token，避免 CI 撞上未认证的 60 次/小时限额。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const API = 'https://api.github.com';
const NPM = 'https://registry.npmjs.org';

/** 去掉 tag 前缀 `v` / `js`（例如 qrcode-generator 的 js2.0.4），只留数字版本。 */
function normalize(tag) {
  return String(tag || '').trim().replace(/^(?:v|js)(?=\d)/i, '');
}

function isVersion(value) {
  return /^\d+\.\d+\.\d+$/.test(value);
}

function requireField(condition, message) {
  if (!condition) throw new Error(message);
}

function discoverProjects() {
  return fs
    .readdirSync(ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => ({
      name: entry.name,
      dir: path.join(ROOT, entry.name),
      recordPath: path.join(ROOT, entry.name, 'upstream.json'),
    }))
    .filter((project) => fs.existsSync(project.recordPath))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

function readRecord(project) {
  let record;
  try {
    record = JSON.parse(fs.readFileSync(project.recordPath, 'utf8'));
  } catch (error) {
    throw new Error(`无法读取 ${project.name}/upstream.json：${error.message}`);
  }
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error(`${project.name}/upstream.json 应该是对象`);
  }
  return record;
}

function checkLegacyLocal(project, record) {
  requireField(
    typeof record.repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(record.repo),
    'upstream.json 的 repo 应该是 "owner/name"',
  );
  const local = normalize(record.version);
  requireField(isVersion(local), 'upstream.json 的 version 应该是 x.y.z');

  const pageName = record.page || 'hdiffpatch-ultralow.html';
  const page = fs.readFileSync(path.join(project.dir, pageName), 'utf8');
  const readme = fs.readFileSync(path.join(project.dir, 'README.md'), 'utf8');

  requireField(
    page.includes(`HDiffPatch ${local}`),
    `页面里没有出现 "HDiffPatch ${local}"，upstream.json 和页面实际内嵌的版本对不上`,
  );
  requireField(
    readme.includes(local),
    `子项目 README 里没有出现 ${local}，upstream.json 和文档对不上`,
  );
  return local;
}

function checkDependenciesLocal(project, record) {
  requireField(
    typeof record.page === 'string' && record.page.endsWith('.html'),
    'dependencies 格式的 upstream.json 需要 page 字段',
  );
  requireField(
    Array.isArray(record.dependencies) && record.dependencies.length > 0,
    'upstream.json 的 dependencies 至少需要一项',
  );

  const pagePath = path.join(project.dir, record.page);
  const readmePath = path.join(project.dir, 'README.md');
  const page = fs.readFileSync(pagePath, 'utf8');
  const readme = fs.readFileSync(readmePath, 'utf8');

  for (const dependency of record.dependencies) {
    const name = dependency.name;
    requireField(typeof name === 'string' && name.length > 0, '依赖缺少 name');
    const local = normalize(dependency.version);
    requireField(isVersion(local), `${name} 的 version 应该是 x.y.z`);
    requireField(
      dependency.source === 'npm' || dependency.source === 'github-release',
      `${name} 的 source 应该是 "npm" 或 "github-release"`,
    );
    if (dependency.source === 'npm') {
      requireField(typeof dependency.package === 'string' && dependency.package, `${name} 缺少 npm package`);
    } else {
      requireField(
        typeof dependency.repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(dependency.repo),
        `${name} 缺少 GitHub repo（owner/name）`,
      );
    }
    requireField(
      typeof dependency.license === 'string' && dependency.license,
      `${name} 缺少 license`,
    );
    requireField(
      typeof dependency.licenseFile === 'string' && dependency.licenseFile,
      `${name} 缺少 licenseFile`,
    );
    requireField(/^[a-f0-9]{64}$/.test(String(dependency.sha256 || '')), `${name} 的 sha256 应是 64 位十六进制`);

    const marker = `<!-- vendor:${name} ${local} (${dependency.license}) -->\n<script>\n`;
    const markerIndex = page.indexOf(marker);
    requireField(markerIndex >= 0, `页面里找不到内嵌标记 ${marker.split('\n')[0]}`);
    const bodyStart = markerIndex + marker.length;
    const bodyEnd = page.indexOf('\n</script>', bodyStart);
    requireField(bodyEnd >= 0, `页面里找不到 ${name} 的 script 结束标记`);
    const embedded = page.slice(bodyStart, bodyEnd);
    const digest = crypto.createHash('sha256').update(embedded, 'utf8').digest('hex');
    requireField(
      digest === dependency.sha256,
      `${name} 页面内嵌脚本的 SHA-256 是 ${digest}，与 upstream.json 记录的 ${dependency.sha256} 不一致`,
    );

    requireField(
      readme.includes(name) && readme.includes(local),
      `子项目 README 里没有同时出现 ${name} 和 ${local}，upstream.json 和文档对不上`,
    );
    requireField(
      readme.includes(dependency.licenseFile),
      `子项目 README 里没有提到许可证文件 ${dependency.licenseFile}`,
    );

    const licensePath = path.join(project.dir, dependency.licenseFile);
    requireField(fs.existsSync(licensePath), `缺少许可证文件 ${dependency.licenseFile}`);
    const licenseText = fs.readFileSync(licensePath, 'utf8');
    const expectedLicenseText =
      dependency.license === 'MIT'
        ? 'MIT License'
        : dependency.license === 'Apache-2.0'
          ? 'Apache License'
          : '';
    requireField(
      !expectedLicenseText || licenseText.includes(expectedLicenseText),
      `${dependency.licenseFile} 里不像 ${dependency.license} 的完整许可文本`,
    );
  }
}

async function fetchGithubLatest(repo) {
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

async function fetchNpmLatest(pkg) {
  const headers = {
    Accept: 'application/json',
    'User-Agent': 'hellohtml-upstream-check',
  };
  const res = await fetch(`${NPM}/${encodeURIComponent(pkg)}/latest`, { headers });
  if (res.status === 404) throw new Error(`npm 上没有 ${pkg}`);
  if (!res.ok) throw new Error(`npm registry 返回 ${res.status} ${res.statusText}`);
  const data = await res.json();
  if (!data.version) throw new Error(`${pkg} 的 npm latest 没有 version`);
  return {
    tag: data.version,
    url: `https://www.npmjs.com/package/${pkg}/v/${data.version}`,
    published: data.time ? data.time[data.version] : null,
  };
}

async function checkLegacy(project, record) {
  const local = checkLegacyLocal(project, record);
  const acknowledged = normalize(record.acknowledgedVersion || '');
  let latest;
  try {
    latest = await fetchGithubLatest(record.repo);
  } catch (error) {
    throw new Error(
      `无法确认上游版本：${error.message}\n  ` +
        '若是网络问题，重跑一次；若是上游仓库迁移，先改 upstream.json 的 repo。',
    );
  }

  const upstream = normalize(latest.tag);
  if (upstream === local) {
    console.log(`✓ ${project.name}内嵌 HDiffPatch v${local} = 上游最新 v${upstream}`);
    console.log(`  ${latest.url}（发布 ${String(latest.published).slice(0, 10)}）`);
    return;
  }
  if (acknowledged && upstream === acknowledged) {
    console.warn(`⚠ ${project.name}：上游已发布 v${upstream}，upstream.json 已记录"确认暂不跟进"（仍用 v${local}）`);
    console.warn(`  ${latest.url}`);
    return;
  }

  throw new Error(
    `上游 HDiffPatch 已有新版本 v${upstream}，本仓库内嵌 v${local}\n  ${latest.url}\n` +
      '  升级步骤：\n' +
      '    1. 用新版本源码重新编译 wasm，替换页面里的 WASM_B64\n' +
      '    2. 同步页面文案、子项目 README、LICENSE-hdiffpatch.txt 里的版本/版权行\n' +
      `    3. 把 upstream.json 的 version 改成 ${upstream}\n` +
      '  若确认这次不跟进，把 upstream.json 的 acknowledgedVersion 改成该版本并写清原因，' +
      '让"暂不跟进"成为一次明确的提交，而不是静默跳过。',
  );
}

async function checkDependencies(project, record) {
  checkDependenciesLocal(project, record);
  const problems = [];

  for (const dependency of record.dependencies) {
    const name = dependency.name;
    const local = normalize(dependency.version);
    const acknowledged = normalize(dependency.acknowledgedVersion || '');
    let latest;
    try {
      latest = dependency.source === 'npm'
        ? await fetchNpmLatest(dependency.package)
        : await fetchGithubLatest(dependency.repo);
    } catch (error) {
      problems.push(`${name}：无法确认上游版本：${error.message}`);
      continue;
    }

    const upstream = normalize(latest.tag);
    if (upstream === local) {
      console.log(`✓ ${project.name}内嵌 ${name} v${local} = 上游最新 v${upstream}（${latest.url}）`);
      continue;
    }
    if (acknowledged && upstream === acknowledged) {
      console.warn(`⚠ ${project.name}：${name} 上游已发布 v${upstream}，upstream.json 已记录"确认暂不跟进"（仍用 v${local}）`);
      console.warn(`  ${latest.url}`);
      continue;
    }
    problems.push(
      `${name} 上游已有新版本 v${upstream}，本仓库内嵌 v${local}（${latest.url}）。升级：` +
        `用新 dist 替换页面 vendor 块 → 更新页面/README/许可证文件 → 同步 upstream.json 的 version 与 sha256` +
        `；若确认暂不跟进，把 ${name} 的 acknowledgedVersion 改成 v${upstream} 并写清原因`,
    );
  }

  if (problems.length > 0) throw new Error(problems.join('\n  '));
}

async function check() {
  const projects = discoverProjects();
  if (projects.length === 0) throw new Error('没有找到任何子项目的 upstream.json');

  let failures = 0;
  for (const project of projects) {
    try {
      const record = readRecord(project);
      if (Array.isArray(record.dependencies)) {
        await checkDependencies(project, record);
      } else {
        await checkLegacy(project, record);
      }
    } catch (error) {
      failures++;
      console.error(`✗ ${project.name}：${error.message}`);
    }
  }
  if (failures > 0) process.exit(1);
}

check().catch((error) => {
  console.error(`✗ 上游版本校验出错：${error.message}`);
  process.exit(1);
});
