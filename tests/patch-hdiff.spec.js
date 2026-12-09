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

/** 生成补丁，并把下载到的补丁字节读出来。 */
async function generate(page, oldBytes, newBytes) {
  await pick(page, '#genOld', 'old.bin', oldBytes);
  await pick(page, '#genNew', 'new.bin', newBytes);
  await page.locator('#btnGen').click();
  await expect(page.locator('#genOut')).toContainText('补丁生成完成', { timeout: 30_000 });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#genDl').click(),
  ]);
  return fs.readFileSync(await download.path());
}

/** 应用补丁，返回下载到的新文件字节。 */
async function apply(page, oldBytes, patchBytes) {
  await pick(page, '#appOld', 'old.bin', oldBytes);
  await pick(page, '#appPatch', 'patch.hdiff', patchBytes);
  await page.locator('#btnApply').click();
  await expect(page.locator('#appOut')).toContainText('合并完成', { timeout: 30_000 });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#appDl').click(),
  ]);
  return fs.readFileSync(await download.path());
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

  test('生成补丁再还原：下载字节与 SHA-1 都一致', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);

    const oldBytes = makeBytes(200 * 1024, 3);
    const newBytes = oldBytes.slice();
    for (let i = 100 * 1024; i < 100 * 1024 + 300; i += 1) newBytes[i] ^= 0xff;

    const patch = await generate(page, oldBytes, newBytes);
    expect(patch.length).toBeGreaterThan(8);
    // 8 字节外壳 + diff 数据，魔数是 HDX1
    expect(patch.subarray(0, 4).toString('latin1')).toBe('HDX1');

    const digest = sha1(Buffer.from(newBytes));
    await expect(page.locator('#genOut .digest')).toHaveText(`新文件 SHA-1: ${digest}`);
    await expect(page.locator('#appExpect')).toHaveValue(digest);

    const restored = await apply(page, oldBytes, patch);
    expect(restored.length).toBe(newBytes.length);
    expect(sha1(restored)).toBe(digest);
    await expect(page.locator('#appOut .digest')).toHaveText(`新文件 SHA-1: ${digest}`);
    await expect(page.locator('#appOut')).toContainText('与预期 SHA-1 一致');
    await expect(page.locator('#appOut')).not.toContainText('不一致');

    expect(errors).toEqual([]);
  });

  test('空新文件生成 8 字节补丁，还原得到空文件', async ({ page }) => {
    await page.goto(PAGE);

    const oldBytes = makeBytes(4096, 5);
    const patch = await generate(page, oldBytes, new Uint8Array(0));
    expect(patch.length).toBe(8);

    await expect(page.locator('#appExpect')).toHaveValue(sha1(Buffer.alloc(0)));

    await pick(page, '#appOld', 'old.bin', oldBytes);
    await pick(page, '#appPatch', 'patch.hdiff', patch);
    await page.locator('#btnApply').click();
    await expect(page.locator('#appOut')).toContainText('合并完成', { timeout: 30_000 });
    await expect(page.locator('#appOut')).toContainText('新文件大小 0 B');
    await expect(page.locator('#appOut')).toContainText('与预期 SHA-1 一致');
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
    const patch = await generate(page, oldBytes, newBytes);

    await pick(page, '#appOld', 'wrong.bin', makeBytes(4096, 8));
    await pick(page, '#appPatch', 'patch.hdiff', patch);
    await page.locator('#btnApply').click();

    await expect(page.locator('#appOut')).toContainText('补丁应用失败', { timeout: 30_000 });
    await expect(page.locator('#appDl')).toBeHidden();
  });
});
