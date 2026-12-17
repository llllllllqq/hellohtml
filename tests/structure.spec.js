// @ts-check
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');

const ROOT = path.resolve(__dirname, '..');

/** 非子项目目录：`.gitignore` 里列出的构建/报告目录，外加仓库自己的 .github、tests 与 scripts。 */
const IGNORED = new Set(['.github', 'tests', 'scripts']);
for (const line of fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/)) {
  const name = line.trim().replace(/\/$/, '');
  if (name && !name.startsWith('#')) IGNORED.add(name);
}

/** 仓库里每个子项目文件夹：根目录下一层、不以点开头、排除 .github / tests。 */
function subprojects() {
  return fs
    .readdirSync(ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => !name.startsWith('.') && !IGNORED.has(name));
}

test.describe('仓库结构自检', () => {
  test('每个子项目都有 README，且里面提到了该目录下的页面文件', () => {
    const folders = subprojects();
    expect(folders.length, '根目录下应至少有 7 个子项目').toBeGreaterThanOrEqual(7);

    for (const folder of folders) {
      const dir = path.join(ROOT, folder);
      const readmePath = path.join(dir, 'README.md');
      expect(fs.existsSync(readmePath), `${folder} 缺少 README.md`).toBe(true);

      const readme = fs.readFileSync(readmePath, 'utf8');
      expect(readme.length, `${folder}/README.md 内容太短`).toBeGreaterThan(200);
      // 每个 README 都应该以标题开头
      expect(readme.trimStart().startsWith('# '), `${folder}/README.md 应以一级标题开头`).toBe(true);

      const pages = fs.readdirSync(dir).filter((name) => name.endsWith('.html'));
      expect(pages.length, `${folder} 里应该至少有一个 .html 页面`).toBeGreaterThan(0);
      for (const page of pages) {
        expect(readme, `${folder}/README.md 没有提到 ${page}`).toContain(page);
      }
    }
  });

  test('每个页面都在正文标注版本号，且 <title> 里不带版本号', () => {
    for (const folder of subprojects()) {
      const dir = path.join(ROOT, folder);
      for (const page of fs.readdirSync(dir).filter((name) => name.endsWith('.html'))) {
        const html = fs.readFileSync(path.join(dir, page), 'utf8');

        const markers = html.match(/class="ver"[^>]*>v\d+\.\d+\.\d+</g) || [];
        expect(markers, `${folder}/${page} 应该有且只有一个正文版本号`).toHaveLength(1);

        const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '';
        expect(title, `${folder}/${page} 的 <title> 里不应带版本号`).not.toMatch(/v\d+\.\d+\.\d+/);
      }
    }
  });

  test('全部页面共用同一个版本号，即使某个子项目这次没改代码', () => {
    const versions = [];
    for (const folder of subprojects()) {
      const dir = path.join(ROOT, folder);
      for (const page of fs.readdirSync(dir).filter((name) => name.endsWith('.html'))) {
        const html = fs.readFileSync(path.join(dir, page), 'utf8');
        const marker = html.match(/class="ver"[^>]*>v(\d+\.\d+\.\d+)</);
        expect(marker, `${folder}/${page} 缺少版本号`).not.toBeNull();
        versions.push({ page: `${folder}/${page}`, version: marker[1] });
      }
    }

    const distinct = [...new Set(versions.map((item) => item.version))];
    const detail = versions.map((item) => `${item.page}=v${item.version}`).join(', ');
    expect(distinct, `各页面版本号必须完全一致：${detail}`).toHaveLength(1);
  });

  test('版本号检查脚本能通过（发版时 CI 也用同一个脚本）', () => {
    const output = execFileSync(process.execPath, [path.join(ROOT, 'scripts/versions.js'), 'check'], {
      encoding: 'utf8',
    });
    expect(output).toContain('版本号统一为');
  });

  test('根 README 的结构表列出了每个子项目', () => {
    const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');

    for (const folder of subprojects()) {
      expect(readme, `根 README 的结构表缺少 ${folder}`).toContain(`[${folder}](${folder}/)`);
    }
  });

  test('差分补丁器的上游版本记录与页面、README 一致', () => {
    // 发版时 release.yml 会拿这份记录去和上游最新 release 比（scripts/upstream.js），
    // 这里保证"记录"和"页面实际内嵌的版本"没有脱节；不联网。
    const record = JSON.parse(
      fs.readFileSync(path.join(ROOT, '差分补丁器/upstream.json'), 'utf8'),
    );
    expect(record.repo).toBe('sisong/HDiffPatch');
    expect(record.version).toMatch(/^\d+\.\d+\.\d+$/);

    const page = fs.readFileSync(
      path.join(ROOT, '差分补丁器/hdiffpatch-ultralow.html'),
      'utf8',
    );
    expect(page, '页面里应出现 "HDiffPatch <版本>"').toContain(`HDiffPatch ${record.version}`);

    const readme = fs.readFileSync(path.join(ROOT, '差分补丁器/README.md'), 'utf8');
    expect(readme, '子项目 README 应提到内嵌的上游版本').toContain(record.version);
  });

  test('差分补丁器内嵌 wasm 的 call_indirect 立即数是规范 ULEB128（Chrome 89 兼容）', () => {
    // clang 18 / 23 交给 lld 的重定位目标会写成 5 字节的「零」，Chrome 89 的旧 V8 验证器
    // 会拒绝编译（Compiling function #..:"qsort" failed: expected table index 0, found 0）。
    // 构建时加 -Wl,--compress-relocations -Wl,--strip-debug 可修复；这里是发版前的门禁。
    const { checkEncoding } = require('../差分补丁器/wasm-build/tools/check-encoding.js');
    const page = fs.readFileSync(
      path.join(ROOT, '差分补丁器/hdiffpatch-ultralow.html'),
      'utf8',
    );
    const match = page.match(/var WASM_B64='([A-Za-z0-9+/=]+)';/);
    expect(match, '页面里应能找到 WASM_B64').toBeTruthy();
    const { sites, bad } = checkEncoding(Buffer.from(match[1], 'base64'));
    expect(sites, '应能找到 call_indirect 指令').toBeGreaterThan(0);
    expect(
      bad,
      '存在非规范 ULEB128（Chrome 89 会编译失败）：请用 build.sh 重新编译，不要手工改页面',
    ).toEqual([]);
  });

  test('差分补丁器的 wasm 在 Actions 云端编译并按输入哈希复用结果', () => {
    // wasm 默认在云端编译：只在 wasm-build 输入变化 / 手动触发时跑，输入没变就复用缓存；
    // 页面过期时只上传 artifact 并失败，不自动提交（发版仍走人工流程和 CI）。
    const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/wasm.yml'), 'utf8');
    expect(workflow).toContain('差分补丁器/wasm-build/**');
    expect(workflow).toContain('workflow_dispatch');
    expect(workflow).toContain('actions/cache/restore@');
    expect(workflow).toContain('actions/cache/save@');
    expect(workflow).toContain("hashFiles('差分补丁器/wasm-build/build.sh'");
    expect(workflow).toContain("steps.cache.outputs.cache-hit != 'true'");
    expect(workflow).toContain('check-encoding.js');
    expect(workflow).toContain('tests/test-worker.js');
    expect(workflow).toContain('wasm-built-page');
    expect(workflow).toContain('actions/upload-artifact@');
    expect(workflow).not.toMatch(/\bgit\s+push\b/);
  });
});
