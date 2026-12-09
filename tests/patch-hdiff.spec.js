// @ts-check
const crypto = require('node:crypto');
const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const { expectNoHorizontalScroll, expectResponsiveViewport } = require('./utils');

const PAGE = encodeURI('/差分补丁器/hdiffpatch-ultralow.html');

/** 造一段有规律但非全零的字节，便于 diff 命中。 */
function makeBytes(size, seed) {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) bytes[i] = (i * 31 + seed * 7 + (i >> 5)) & 255;
  return bytes;
}

function sha1(buffer) {
  return crypto.createHash('sha1').update(buffer).digest('hex');
}

/** 选中一个文件，测试里直接给内存字节，不落盘。 */
async function pick(page, selector, name, bytes) {
  await page.locator(selector).setInputFiles({
    name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(bytes),
  });
}

/** 生成补丁，返回下载到的补丁字节和浏览器采用的补丁文件名。 */
async function generate(page, oldBytes, newBytes, newName = 'new.bin', oldName = 'old.bin') {
  await pick(page, '#genOld', oldName, oldBytes);
  await pick(page, '#genNew', newName, newBytes);
  await page.locator('#btnGen').click();
  await expect(page.locator('#genOut')).toContainText('补丁生成完成', { timeout: 30_000 });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#genDl').click(),
  ]);
  return { bytes: fs.readFileSync(await download.path()), name: download.suggestedFilename() };
}

/** 模拟把一个文件拖到选择框上：只构造 drop 事件，页面只读 dataTransfer.files[0]。 */
async function dropFile(page, selector, name, bytes) {
  await page.evaluate(
    ({ selector, name, data }) => {
      const file = new File([new Uint8Array(data)], name, { type: 'application/octet-stream' });
      const event = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { files: [file] } });
      document.querySelector(selector).dispatchEvent(event);
    },
    { selector, name, data: Array.from(bytes) },
  );
}

/** 应用补丁，返回下载到的新文件字节和浏览器采用的下载文件名。 */
async function apply(page, oldBytes, patchBytes) {
  await pick(page, '#appOld', 'old.bin', oldBytes);
  await pick(page, '#appPatch', 'patch.hdiff', patchBytes);
  await page.locator('#btnApply').click();
  await expect(page.locator('#appOut')).toContainText('合并完成', { timeout: 30_000 });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#appDl').click(),
  ]);
  return { bytes: fs.readFileSync(await download.path()), name: download.suggestedFilename() };
}

/** 把 HDX2 补丁降级成旧版 HDX1（只有 magic、大小和 diff），用来验证向后兼容。 */
function toHdx1(patch) {
  const nameLen = patch[8] | (patch[9] << 8);
  const diff = patch.subarray(10 + nameLen);
  const out = Buffer.alloc(8 + diff.length);
  out.write('HDX1', 0, 'latin1');
  out.writeUInt32LE(patch.readUInt32LE(4), 4);
  diff.copy(out, 8);
  return out;
}

test.describe('差分补丁器', () => {
  test('初始状态：两个区块就绪，移动端不横向溢出', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);

    await expect(page).toHaveTitle('HDiffPatch 差分补丁 · 极低内存版');
    await expect(page.locator('.ver')).toHaveText(/^v\d+\.\d+\.\d+$/);
    await expect(page.locator('h1')).toContainText('HDiffPatch 差分补丁');
    await expect(page.locator('#genOut')).toHaveText('结果会显示在这里。');
    await expect(page.locator('#appOut')).toHaveText('结果会显示在这里。');
    await expect(page.locator('#btnGen')).toBeEnabled();
    await expect(page.locator('#btnApply')).toBeEnabled();
    await expect(page.locator('#genDl')).toBeHidden();
    await expect(page.locator('#appDl')).toBeHidden();
    await expect(page.locator('#appExpect')).toHaveValue('');

    await expectResponsiveViewport(page);
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });

  test('文件框：两列并排，既能点击选择也能拖入', async ({ page }) => {
    await page.goto(PAGE);

    const oldBox = await page.locator('#genOldBox').boundingBox();
    const newBox = await page.locator('#genNewBox').boundingBox();
    expect(oldBox, '旧文件框应可见').not.toBeNull();
    expect(newBox, '新文件框应可见').not.toBeNull();
    // 同一行、左旧右新、各占一半左右
    expect(Math.abs(oldBox.y - newBox.y)).toBeLessThan(2);
    expect(oldBox.x).toBeLessThan(newBox.x);
    expect(oldBox.width).toBeGreaterThan(80);
    expect(Math.abs(oldBox.width - newBox.width)).toBeLessThan(2);

    await expect(page.locator('#genOldName')).toHaveText('点击选择，或拖入文件');
    await expect(page.locator('#genNewName')).toHaveText('点击选择，或拖入文件');

    await dropFile(page, '#genOldBox', '拖入的旧文件.bin', makeBytes(1024, 51));
    await expect(page.locator('#genOldName')).toContainText('拖入的旧文件.bin');
    await expect(page.locator('#genOldName')).toContainText('1.0 KB');
    await expect(page.locator('#genOldBox')).toHaveClass(/filled/);
  });

  test('拖入文件即可生成补丁，补丁名是旧文件名加 .hdiff', async ({ page }) => {
    await page.goto(PAGE);

    const oldBytes = makeBytes(6000, 61);
    const newBytes = makeBytes(6000, 62);
    await dropFile(page, '#genOldBox', '版本A.bin', oldBytes);
    await dropFile(page, '#genNewBox', '版本B.bin', newBytes);
    await page.locator('#btnGen').click();
    await expect(page.locator('#genOut')).toContainText('补丁生成完成', { timeout: 30_000 });
    await expect(page.locator('#genOut .pname')).toHaveText('补丁文件名: 版本A.bin.hdiff');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#genDl').click(),
    ]);
    expect(download.suggestedFilename()).toBe('版本A.bin.hdiff');
    const patch = fs.readFileSync(await download.path());

    // 应用区同样支持拖入
    await dropFile(page, '#appOldBox', '版本A.bin', oldBytes);
    await dropFile(page, '#appPatchBox', '版本A.bin.hdiff', patch);
    await page.locator('#btnApply').click();
    await expect(page.locator('#appOut')).toContainText('合并完成', { timeout: 30_000 });
    await expect(page.locator('#appOut .fname')).toHaveText('文件名: 版本B.bin');
    await expect(page.locator('#appOut')).toContainText('与预期 SHA-1 一致');
  });

  test('生成补丁再还原：下载字节与 SHA-1 都一致', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);

    const oldBytes = makeBytes(200 * 1024, 3);
    const newBytes = oldBytes.slice();
    for (let i = 100 * 1024; i < 100 * 1024 + 300; i += 1) newBytes[i] ^= 0xff;

    const { bytes: patch, name: patchName } = await generate(page, oldBytes, newBytes);
    // 补丁下载名 = 旧文件名 + .hdiff
    expect(patchName).toBe('old.bin.hdiff');
    expect(patch.length).toBeGreaterThan(10);
    // 外壳魔数 HDX2：magic + 新文件大小 + 文件名长度 + 文件名
    expect(patch.subarray(0, 4).toString('latin1')).toBe('HDX2');

    const digest = sha1(Buffer.from(newBytes));
    await expect(page.locator('#genOut .digest')).toHaveText(`新文件 SHA-1: ${digest}`);
    await expect(page.locator('#appExpect')).toHaveValue(digest);

    const restored = await apply(page, oldBytes, patch);
    expect(restored.bytes.length).toBe(newBytes.length);
    expect(sha1(restored.bytes)).toBe(digest);
    await expect(page.locator('#appOut .digest')).toHaveText(`新文件 SHA-1: ${digest}`);
    await expect(page.locator('#appOut')).toContainText('与预期 SHA-1 一致');
    await expect(page.locator('#appOut')).not.toContainText('不一致');

    expect(errors).toEqual([]);
  });

  test('还原时用补丁里保存的新文件名，中文名也能保留', async ({ page }) => {
    await page.goto(PAGE);

    const oldBytes = makeBytes(8192, 11);
    const newBytes = makeBytes(8192, 12);
    const { bytes: patch } = await generate(page, oldBytes, newBytes, '季度报告-v2.txt');

    await expect(page.locator('#genOut .fname')).toHaveText('文件名（已写入补丁）: 季度报告-v2.txt');

    const restored = await apply(page, oldBytes, patch);
    expect(restored.name).toBe('季度报告-v2.txt');
    await expect(page.locator('#appOut .fname')).toHaveText('文件名: 季度报告-v2.txt');
    expect(sha1(restored.bytes)).toBe(sha1(Buffer.from(newBytes)));
  });

  test('补丁里的恶意文件名会被清洗', async ({ page }) => {
    await page.goto(PAGE);

    const oldBytes = makeBytes(2048, 21);
    const newBytes = makeBytes(2048, 22);
    const { bytes: patch } = await generate(page, oldBytes, newBytes, '发票:2026?.exe');

    const restored = await apply(page, oldBytes, patch);
    // Windows 非法字符换成下划线
    expect(restored.name).toBe('发票_2026_.exe');
    await expect(page.locator('#appOut .fname')).toHaveText('文件名: 发票_2026_.exe');
  });

  test('文件名清洗规则：剥路径、去控制字符、避开保留名、限长', async ({ page }) => {
    await page.goto(PAGE);

    const cleaned = await page.evaluate(() => {
      const long = 'x'.repeat(300) + '.txt';
      return {
        path: safeName('../../evil:name?.exe'),
        backslash: safeName('..\\..\\evil.txt'),
        reserved: safeName('CON'),
        dotfile: safeName('.hidden'),
        control: safeName('a\nb.txt'),
        bidi: safeName('invoice\u202Egnp.exe'),
        blank: safeName('   '),
        empty: safeName(''),
        long: safeName(long),
        longBytes: new TextEncoder().encode(safeName(long)).length,
      };
    });

    expect(cleaned.path).toBe('evil_name_.exe');
    expect(cleaned.backslash).toBe('evil.txt');
    expect(cleaned.reserved).toBe('_CON');
    expect(cleaned.dotfile).toBe('hidden');
    expect(cleaned.control).toBe('ab.txt');
    expect(cleaned.bidi).toBe('invoicegnp.exe');
    expect(cleaned.blank).toBe('');
    expect(cleaned.empty).toBe('');
    expect(cleaned.long).toMatch(/\.txt$/);
    expect(cleaned.longBytes).toBeLessThanOrEqual(180);
  });

  test('旧版 HDX1 补丁仍能还原，文件名回退为 newfile.bin', async ({ page }) => {
    await page.goto(PAGE);

    const oldBytes = makeBytes(4096, 31);
    const newBytes = makeBytes(4096, 32);
    const { bytes: patch } = await generate(page, oldBytes, newBytes, '新名字.bin');

    const restored = await apply(page, oldBytes, toHdx1(patch));
    expect(restored.name).toBe('newfile.bin');
    expect(sha1(restored.bytes)).toBe(sha1(Buffer.from(newBytes)));
    await expect(page.locator('#appOut .fname')).toHaveText('文件名: newfile.bin');
  });

  test('空新文件生成带文件名的短补丁，还原得到空文件', async ({ page }) => {
    await page.goto(PAGE);

    const oldBytes = makeBytes(4096, 5);
    const { bytes: patch } = await generate(page, oldBytes, new Uint8Array(0), 'empty.txt');
    expect(patch.length).toBe(10 + Buffer.byteLength('empty.txt'));
    expect(patch.subarray(0, 4).toString('latin1')).toBe('HDX2');

    await expect(page.locator('#appExpect')).toHaveValue(sha1(Buffer.alloc(0)));

    await pick(page, '#appOld', 'old.bin', oldBytes);
    await pick(page, '#appPatch', 'patch.hdiff', patch);
    await page.locator('#btnApply').click();
    await expect(page.locator('#appOut')).toContainText('合并完成', { timeout: 30_000 });
    await expect(page.locator('#appOut')).toContainText('新文件大小 0 B');
    await expect(page.locator('#appOut')).toContainText('与预期 SHA-1 一致');
    await expect(page.locator('#appOut .fname')).toHaveText('文件名: empty.txt');
  });

  test('不是本工具生成的补丁：给出明确错误且按钮恢复可用', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);

    await pick(page, '#appOld', 'old.bin', makeBytes(1024, 1));
    await pick(page, '#appPatch', 'random.bin', makeBytes(64, 2));
    await page.locator('#btnApply').click();

    await expect(page.locator('#appOut')).toContainText('无法识别补丁格式', { timeout: 30_000 });
    await expect(page.locator('#appOut .err')).toBeVisible();
    await expect(page.locator('#btnApply')).toBeEnabled();
    await expect(page.locator('#btnApply')).toHaveText('合并出新文件并计算 SHA-1');

    expect(errors).toEqual([]);
  });

  test('旧文件大小对不上：提示补丁无法应用', async ({ page }) => {
    await page.goto(PAGE);

    const oldBytes = makeBytes(8192, 6);
    const newBytes = makeBytes(8192, 7);
    const { bytes: patch } = await generate(page, oldBytes, newBytes);

    await pick(page, '#appOld', 'wrong.bin', makeBytes(4096, 8));
    await pick(page, '#appPatch', 'patch.hdiff', patch);
    await page.locator('#btnApply').click();

    await expect(page.locator('#appOut')).toContainText('补丁应用失败', { timeout: 30_000 });
    await expect(page.locator('#appDl')).toBeHidden();
  });
});
