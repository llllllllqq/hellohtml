// @ts-check
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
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

  test('每个页面都在正文标注恰好一个 vN 版本号', () => {
    for (const folder of subprojects()) {
      const dir = path.join(ROOT, folder);
      for (const page of fs.readdirSync(dir).filter((name) => name.endsWith('.html'))) {
        const html = fs.readFileSync(path.join(dir, page), 'utf8');

        const markers = html.match(/class="ver"[^>]*>v\d+</g) || [];
        expect(markers, `${folder}/${page} 应该有且只有一个正文版本号`).toHaveLength(1);
      }
    }
  });

  test('每个页面的 <title> 里不带版本号', () => {
    for (const folder of subprojects()) {
      const dir = path.join(ROOT, folder);
      for (const page of fs.readdirSync(dir).filter((name) => name.endsWith('.html'))) {
        const html = fs.readFileSync(path.join(dir, page), 'utf8');

        const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '';
        expect(title, `${folder}/${page} 的 <title> 里不应带版本号`).not.toMatch(/v\d+(?:\.\d+)*/);
      }
    }
  });

  test('软件类页面与根主页具备语言按钮、共享语言 key 和自动深色基础', () => {
    // 软件类（目录名以「器」结尾）和根主页的语言 / 深色是硬性门槛；
    // 这里检查静态标记，具体交互与配色由各自的 Playwright 用例验证。
    const pages = ['index.html'];
    for (const folder of subprojects().filter((name) => name.endsWith('器'))) {
      for (const page of fs.readdirSync(path.join(ROOT, folder)).filter((name) => name.endsWith('.html'))) {
        pages.push(`${folder}/${page}`);
      }
    }

    for (const rel of pages) {
      const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(html, `${rel} 缺少 #langBtn`).toContain('id="langBtn"');
      expect(html, `${rel} 缺少 data-i18n`).toContain('data-i18n');
      expect(html, `${rel} 缺少共用语言 key`).toContain('hellohtml-lang');
      expect(html, `${rel} 缺少 light dark 的 color-scheme meta`).toContain(
        '<meta name="color-scheme" content="light dark">',
      );
      expect(html, `${rel} 缺少深色媒体查询`).toContain('@media (prefers-color-scheme: dark)');
    }
  });

  test('页面版本号与各自提交次数一致（发版时 CI 也用同一个脚本）', () => {
    const output = execFileSync(process.execPath, [path.join(ROOT, 'scripts/versions.js'), 'check'], {
      encoding: 'utf8',
    });
    expect(output).toContain('提交次数一致');
  });

  test('根 README 不逐项列出子项目，入口以根主页为准', () => {
    // 子项目清单只维护在根主页；根 README 只写通用说明，避免新增子项目时重复修改。
    const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');

    expect(readme, '根 README 应说明子项目入口在根主页').toContain('index.html');
    for (const folder of subprojects()) {
      expect(readme, `根 README 不应再维护 ${folder} 的目录链接`).not.toContain(
        `[${folder}](${folder}/)`,
      );
    }
  });

  test('根主页 index.html 列出每个子项目的每个页面', () => {
    const home = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

    for (const folder of subprojects()) {
      const dir = path.join(ROOT, folder);
      for (const page of fs.readdirSync(dir).filter((name) => name.endsWith('.html'))) {
        expect(home, `根主页缺少 ${folder}/${page} 的入口链接`).toContain(
          `href="${folder}/${page}"`,
        );
      }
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

  test('文本传输器的上游依赖记录与页面、README、许可证文件一致', () => {
    // 发版时 release.yml 会跑 scripts/upstream.js，用 npm latest 校验版本；
    // 这里不联网，只保证记录、页面内嵌脚本、README 和许可证文件彼此一致。
    const record = JSON.parse(
      fs.readFileSync(path.join(ROOT, '文本传输器/upstream.json'), 'utf8'),
    );
    expect(record.page).toBe('qr-transfer.html');
    expect(record.dependencies).toHaveLength(3);

    const page = fs.readFileSync(path.join(ROOT, '文本传输器', record.page), 'utf8');
    const readme = fs.readFileSync(path.join(ROOT, '文本传输器/README.md'), 'utf8');
    expect(page).toContain('<details id="third-party-licenses">');

    for (const dependency of record.dependencies) {
      expect(dependency.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(dependency.source).toBe('npm');
      expect(dependency.licenseFile).toMatch(/^LICENSE-.+\.txt$/);

      const marker = `<!-- vendor:${dependency.name} ${dependency.version} (${dependency.license}) -->\n<script>\n`;
      const start = page.indexOf(marker);
      expect(start, `页面里应出现 ${dependency.name} 的内嵌标记`).toBeGreaterThanOrEqual(0);
      const bodyStart = start + marker.length;
      const bodyEnd = page.indexOf('\n</script>', bodyStart);
      expect(bodyEnd).toBeGreaterThan(bodyStart);
      const digest = crypto
        .createHash('sha256')
        .update(page.slice(bodyStart, bodyEnd), 'utf8')
        .digest('hex');
      expect(digest, `${dependency.name} 内嵌脚本的 SHA-256 应与记录一致`).toBe(dependency.sha256);

      expect(readme, `README 应提到 ${dependency.name}`).toContain(dependency.name);
      expect(readme, `README 应提到 ${dependency.version}`).toContain(dependency.version);
      expect(readme, `README 应提到 ${dependency.licenseFile}`).toContain(
        dependency.licenseFile,
      );

      const licensePath = path.join(ROOT, '文本传输器', dependency.licenseFile);
      expect(fs.existsSync(licensePath), `缺少 ${dependency.licenseFile}`).toBe(true);
      const license = fs.readFileSync(licensePath, 'utf8');
      const expected = dependency.license === 'MIT' ? 'MIT License' : 'Apache License';
      expect(license, `${dependency.licenseFile} 应含完整许可文本`).toContain(expected);
    }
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
