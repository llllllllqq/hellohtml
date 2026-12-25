// @ts-check
const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const {
  expectNoHorizontalScroll,
  expectResponsiveViewport,
} = require('./utils');

const PAGE = encodeURI('/身份证拼接器/idcard.html');

// 1x1 的 PNG，足够用来走通上传 / 裁剪 / 拼版 / 下载全流程
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function uploadBoth(page) {
  await page.locator('#input-front').setInputFiles({
    name: 'front.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await page.locator('#input-back').setInputFiles({
    name: 'back.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await expect(page.locator('#btn-jpg')).toBeEnabled();
  await expect(page.locator('#btn-pdf')).toBeEnabled();
}

/** 读取元素的计算背景色 */
async function backgroundOf(page, selector) {
  return page.evaluate(
    (sel) => getComputedStyle(document.querySelector(sel)).backgroundColor,
    selector,
  );
}

/** 把 rgb() 转成亮度，用来确认深色模式确实把背景压暗了 */
function luminance(color) {
  const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) throw new Error(`无法解析颜色：${color}`);
  return 0.2126 * Number(match[1]) + 0.7152 * Number(match[2]) + 0.0722 * Number(match[3]);
}

test.describe('身份证扫描拼接工具', () => {
  test('初始状态与移动端布局', async ({ page, isMobile }) => {
    await page.goto(PAGE);

    await expect(page).toHaveTitle('身份证扫描拼接工具 (离线版)');
    await expect(page.locator('#btn-jpg')).toBeDisabled();
    await expect(page.locator('#btn-pdf')).toBeDisabled();
    await expect(page.locator('#status-msg')).toHaveText('');

    await expectResponsiveViewport(page);
    await expectNoHorizontalScroll(page);

    const columns = await page.evaluate(
      () => getComputedStyle(document.querySelector('.upload-grid')).gridTemplateColumns,
    );
    // 窄屏单列，宽屏双列
    expect(columns.trim().split(/\s+/)).toHaveLength(isMobile ? 1 : 2);
  });

  test('上传正反面后预览出现，下载按钮才可用', async ({ page }) => {
    await page.goto(PAGE);

    await page.locator('#input-front').setInputFiles({
      name: 'front.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    await expect(page.locator('#name-front')).toHaveText('front.png');
    await expect(page.locator('#card-front')).toHaveClass(/has-file/);
    await expect(page.locator('#preview-front')).toBeVisible();
    await expect(page.locator('#btn-jpg')).toBeDisabled();

    await page.locator('#input-back').setInputFiles({
      name: 'back.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    await expect(page.locator('#name-back')).toHaveText('back.png');
    await expect(page.locator('#card-back')).toHaveClass(/has-file/);
    await expect(page.locator('#preview-back')).toBeVisible();
    await expect(page.locator('#btn-jpg')).toBeEnabled();
    await expect(page.locator('#btn-pdf')).toBeEnabled();
  });

  test('下载 JPG：文件名正确且文件非空', async ({ page }) => {
    await page.goto(PAGE);
    await uploadBoth(page);

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#btn-jpg').click(),
    ]);

    expect(await download.failure()).toBeNull();
    expect(download.suggestedFilename()).toMatch(/\.jpg$/);
    const filePath = await download.path();
    expect(fs.statSync(filePath).size).toBeGreaterThan(1_000);
    await expect(page.locator('#status-msg')).toContainText('JPG');
  });

  test('下载 PDF：文件以 %PDF- 开头', async ({ page }) => {
    await page.goto(PAGE);
    await uploadBoth(page);

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#btn-pdf').click(),
    ]);

    expect(await download.failure()).toBeNull();
    expect(download.suggestedFilename()).toMatch(/\.pdf$/);
    const filePath = await download.path();
    const buffer = fs.readFileSync(filePath);
    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-');
    expect(buffer.length).toBeGreaterThan(1_000);
    await expect(page.locator('#status-msg')).toContainText('PDF');
  });

  test('上传非图片文件时给出失败提示', async ({ page }) => {
    await page.goto(PAGE);

    await page.locator('#input-front').setInputFiles({
      name: 'bad.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not an image'),
    });
    await page.locator('#input-back').setInputFiles({
      name: 'back.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    await expect(page.locator('#btn-jpg')).toBeEnabled();

    await page.locator('#btn-jpg').click();

    await expect(page.locator('#status-msg')).toContainText('处理失败');
    await expect(page.locator('#btn-jpg')).toBeEnabled();
  });

  test('手动切换语言后刷新保持，并可切回中文', async ({ page }) => {
    await page.goto(PAGE);
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('#langBtn')).toHaveText('EN');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', '切换到英文');

    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('ID Card Scan Stitching Tool (Offline)');
    await expect(page.locator('#langBtn')).toHaveText('中文');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', 'Switch to Chinese');
    await expect(page.locator('.upload-text').first()).toHaveText('Upload ID card front');
    await expect(page.locator('#name-front')).toHaveText('Click to choose or drag an image');
    await expect(page.locator('#btn-jpg .btn-text')).toHaveText('Download JPG');
    await expect(page.locator('.tip[data-lang-block="en"]')).toBeVisible();
    await expect(page.locator('.tip[data-lang-block="zh"]')).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('en');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#langBtn')).toHaveText('中文');
    await expect(page.locator('#btn-jpg .btn-text')).toHaveText('Download JPG');
    await expect(page.locator('.upload-text').first()).toHaveText('Upload ID card front');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('en');

    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page).toHaveTitle('身份证扫描拼接工具 (离线版)');
    await expect(page.locator('#langBtn')).toHaveText('EN');
    await expect(page.locator('.upload-text').first()).toHaveText('上传身份证正面');
    await expect(page.locator('.tip[data-lang-block="zh"]')).toBeVisible();
    await expect(page.locator('.tip[data-lang-block="en"]')).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('zh');
  });

  test('切换语言时已显示的错误状态立即更新', async ({ page }) => {
    await page.goto(PAGE);

    await page.locator('#input-front').setInputFiles({
      name: 'bad.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not an image'),
    });
    await page.locator('#input-back').setInputFiles({
      name: 'back.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    await expect(page.locator('#btn-jpg')).toBeEnabled();
    await page.locator('#btn-jpg').click();
    await expect(page.locator('#status-msg')).toContainText('处理失败');
    await expect(page.locator('#status-msg')).toContainText('图片加载失败');

    await page.locator('#langBtn').click();
    await expect(page.locator('#status-msg')).toContainText('Processing failed');
    await expect(page.locator('#status-msg')).toContainText('Could not load the image');
    // 用户选的文件名保持原样，不随界面语言翻译
    await expect(page.locator('#name-front')).toHaveText('bad.txt');
    await expect(page.locator('#name-back')).toHaveText('back.png');

    await page.locator('#langBtn').click();
    await expect(page.locator('#status-msg')).toContainText('处理失败');
    await expect(page.locator('#status-msg')).toContainText('图片加载失败');
  });

  test('深色模式下背景变深，预览图片不反色', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(PAGE);
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'light dark');

    const lightBody = await backgroundOf(page, 'body');
    const lightCard = await backgroundOf(page, '.container');
    const lightUpload = await backgroundOf(page, '.upload-card');
    const lightTip = await backgroundOf(page, '.tip:not([hidden])');

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(async () => (await backgroundOf(page, 'body')) === lightBody).toBe(false);

    const darkBody = await backgroundOf(page, 'body');
    const darkCard = await backgroundOf(page, '.container');

    expect(luminance(darkBody)).toBeLessThan(luminance(lightBody));
    expect(luminance(darkCard)).toBeLessThan(luminance(lightCard));
    // .upload-card / .tip 带颜色过渡，等过渡结束后再比亮度
    await expect
      .poll(async () => luminance(await backgroundOf(page, '.upload-card')))
      .toBeLessThan(luminance(lightUpload));
    await expect
      .poll(async () => luminance(await backgroundOf(page, '.tip:not([hidden])')))
      .toBeLessThan(luminance(lightTip));

    // 身份证预览只是原图，不套滤镜 / 反色
    await uploadBoth(page);
    await expect(page.locator('#preview-front')).toBeVisible();
    await expect(page.locator('#preview-front')).toHaveCSS('filter', 'none');
    await expect(page.locator('#preview-back')).toHaveCSS('filter', 'none');
  });
});

test.describe('英文界面', () => {
  test.use({ locale: 'en-US' });

  test('浏览器语言为英文时默认显示英文界面，360px 不横向溢出', async ({ page }) => {
    await page.goto(PAGE);

    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('ID Card Scan Stitching Tool (Offline)');
    await expect(page.locator('[data-i18n="heading"]')).toHaveText('ID Card Scan Stitching Tool');
    await expect(page.locator('.upload-text').first()).toHaveText('Upload ID card front');
    await expect(page.locator('.upload-text').nth(1)).toHaveText('Upload ID card back');
    await expect(page.locator('#name-front')).toHaveText('Click to choose or drag an image');
    await expect(page.locator('#btn-jpg .btn-text')).toHaveText('Download JPG');
    await expect(page.locator('#btn-pdf .btn-text')).toHaveText('Download PDF');
    await expect(page.locator('#langBtn')).toHaveText('中文');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', 'Switch to Chinese');
    await expect(page.locator('#input-front')).toHaveAttribute('aria-label', 'Upload ID card front');
    await expect(page.locator('#preview-front')).toHaveAttribute('alt', 'ID card front preview');
    await expect(page.locator('.tip[data-lang-block="en"]')).toBeVisible();
    await expect(page.locator('.tip[data-lang-block="zh"]')).toBeHidden();
    await expect(page.locator('.tip[data-lang-block="en"]')).toContainText('Printing tip:');
    await expect(page.locator('#btn-jpg')).toBeDisabled();
    await expect(page.locator('#status-msg')).toHaveText('');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBeNull();

    await expectResponsiveViewport(page);
    await expectNoHorizontalScroll(page);

    await page.setViewportSize({ width: 360, height: 740 });
    await expect(page.locator('#langBtn')).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
});
