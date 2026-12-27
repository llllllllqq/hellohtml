// @ts-check
const { test, expect } = require('@playwright/test');
const { expectNoHorizontalScroll, expectResponsiveViewport } = require('./utils');

const HOME = '/index.html';

/** 把 rgb() 转成亮度，用来确认深色模式确实把背景压暗、文字提亮。 */
function luminance(color) {
  const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) throw new Error(`无法解析颜色：${color}`);
  return 0.2126 * Number(match[1]) + 0.7152 * Number(match[2]) + 0.0722 * Number(match[3]);
}

test.describe('项目主页', () => {
  test('初始状态：工具标签、离线资源与移动端布局', async ({ page }) => {
    const errors = [];
    const requests = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => requests.push(request.url()));

    await page.goto(HOME);

    await expect(page).toHaveTitle('hellohtml · 纯前端小工具合集');
    await expect(page.locator('.ver')).toHaveText(/^v\d+$/);
    await expect(page.locator('h1')).toContainText('hellohtml');
    await expect(page.getByRole('tab', { name: '工具' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: '游戏' })).toHaveAttribute('aria-selected', 'false');
    await expect(page.locator('#panel-tools')).toBeVisible();
    await expect(page.locator('#panel-games')).toBeHidden();
    await expect(page.locator('#panel-tools table.projects thead')).toContainText('子项目');
    await expect(page.locator('#panel-tools tbody tr').first()).toBeVisible();
    await expect(
      page.locator('#panel-tools th[scope="row"] a', { hasText: '文本传输器' }),
    ).toBeVisible();
    await expect(
      page.locator('#panel-tools th[scope="row"] a', { hasText: '文本编解码器' }),
    ).toBeVisible();
    await expect(page.locator('.footer a.github')).toHaveAttribute(
      'href',
      'https://github.com/llllllllqq/hellohtml',
    );

    const externalRequests = requests.filter(
      (url) => !url.startsWith('http://127.0.0.1:8080/') && !url.startsWith('data:'),
    );
    expect(externalRequests).toEqual([]);
    await expectResponsiveViewport(page);
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });

  test('工具 / 游戏两个标签能切换并各自列出对应项目', async ({ page }) => {
    await page.goto(HOME);

    const toolNames = await page.locator('#panel-tools th[scope="row"] a').allTextContents();
    const gameNames = await page.locator('#panel-games th[scope="row"] a').allTextContents();
    expect(toolNames.length).toBeGreaterThan(0);
    expect(gameNames.length).toBeGreaterThan(0);
    expect(toolNames.filter((name) => !name.endsWith('器'))).toEqual([]);
    expect(gameNames.filter((name) => !name.endsWith('游戏'))).toEqual([]);

    const toolBox = await page.getByRole('tab', { name: '工具' }).boundingBox();
    const gameBox = await page.getByRole('tab', { name: '游戏' }).boundingBox();
    const tabsBox = await page.locator('#tabs').boundingBox();
    if (!toolBox || !gameBox || !tabsBox) throw new Error('标签不可见');
    expect(Math.abs(toolBox.width - gameBox.width)).toBeLessThan(1);
    const viewport = page.viewportSize();
    if (viewport && viewport.width < 720) {
      expect(tabsBox.width).toBeGreaterThan(viewport.width - 28);
    }

    await page.getByRole('tab', { name: '游戏' }).click();
    await expect(page.getByRole('tab', { name: '游戏' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { name: '工具' })).toHaveAttribute('aria-selected', 'false');
    await expect(page.locator('#panel-tools')).toBeHidden();
    await expect(page.locator('#panel-games')).toBeVisible();
    await expect(
      page.locator('#panel-games th[scope="row"] a', { hasText: '21点游戏' }),
    ).toBeVisible();
    await expectNoHorizontalScroll(page);

    await page.getByRole('tab', { name: '游戏' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('tab', { name: '工具' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#panel-tools')).toBeVisible();
    await expect(page.locator('#panel-games')).toBeHidden();
  });

  test('点击子项目入口进入对应页面', async ({ page }) => {
    await page.goto(HOME);

    await page.locator('#panel-tools th[scope="row"] a', { hasText: '文本传输器' }).click();
    await expect(page).toHaveURL(/qr-transfer\.html$/);
    await expect(page.locator('h1')).toContainText('文本二维码');
  });
});

test.describe('项目主页 · 语言与深色模式', () => {
  test.describe('英文浏览器默认', () => {
    test.use({ locale: 'en-US' });

    test('浏览器语言为英文时默认显示英文，360px 不横向溢出', async ({ page }) => {
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));

      await page.goto(HOME);

      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page).toHaveTitle('hellohtml · Pure Front-end Tools');
      await expect(page.getByRole('tab', { name: 'Tools' })).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('tab', { name: 'Games' })).toBeVisible();
      await expect(page.locator('.lead')).toContainText('A collection of creative HTML tools');
      await expect(page.locator('#tabs')).toHaveAttribute('aria-label', 'Project categories');
      await expect(
        page.locator('#panel-tools th[scope="row"] a', { hasText: 'QR Transfer' }),
      ).toBeVisible();
      await expect(
        page.locator('#panel-tools th[scope="row"] a', { hasText: 'ID Card Stitcher' }),
      ).toBeVisible();
      await expect(
        page.locator('#panel-tools th[scope="row"] a', { hasText: 'Text Codec' }),
      ).toBeVisible();
      await expect(page.locator('#panel-tools .desc').first()).toContainText('Stitch scans');
      await expect(page.locator('#langBtn')).toHaveText('中文');
      await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', 'Switch to Chinese');

      await page.getByRole('tab', { name: 'Games' }).click();
      await expect(
        page.locator('#panel-games th[scope="row"] a', { hasText: 'Blackjack' }),
      ).toBeVisible();
      await expect(page.locator('#panel-games .desc').first()).toContainText('Blackjack card game');
      await expect(page.locator('.footer a.github')).toHaveText('GitHub Repository');

      await page.setViewportSize({ width: 360, height: 740 });
      await expectNoHorizontalScroll(page);
      expect(errors).toEqual([]);
    });
  });

  test('手动切换语言：标题、标签与项目说明立即更新，刷新保持并可切回中文', async ({ page }) => {
    await page.goto(HOME);

    await expect(page).toHaveTitle('hellohtml · 纯前端小工具合集');
    await expect(page.locator('#langBtn')).toHaveText('EN');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', '切换到英文');

    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('hellohtml · Pure Front-end Tools');
    await expect(page.getByRole('tab', { name: 'Tools' })).toHaveAttribute('aria-selected', 'true');
    await expect(
      page.locator('#panel-tools th[scope="row"] a', { hasText: 'HDiff Patch' }),
    ).toBeVisible();
    await expect(
      page.locator('#panel-tools th[scope="row"] a', { hasText: 'Text Codec' }),
    ).toBeVisible();
    await expect(page.locator('#panel-tools .desc').last()).toContainText('HDiffPatch');
    await expect(page.locator('.note')).toContainText('All pages process data locally');
    await expect(page.locator('#langBtn')).toHaveText('中文');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('en');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('tab', { name: 'Games' })).toBeVisible();
    await expect(page.locator('#langBtn')).toHaveText('中文');

    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page).toHaveTitle('hellohtml · 纯前端小工具合集');
    await expect(
      page.locator('#panel-tools th[scope="row"] a', { hasText: '差分补丁器' }),
    ).toBeVisible();
    await expect(
      page.locator('#panel-tools th[scope="row"] a', { hasText: '文本编解码器' }),
    ).toBeVisible();
    await expect(page.locator('#langBtn')).toHaveText('EN');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('zh');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('#langBtn')).toHaveText('EN');
  });

  test('深色模式：跟随系统切换背景、面板与文字配色', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(HOME);
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'light dark');

    const readColors = () =>
      page.evaluate(() => ({
        body: getComputedStyle(document.body).backgroundColor,
        text: getComputedStyle(document.body).color,
        panel: getComputedStyle(document.querySelector('.panel')).backgroundColor,
        head: getComputedStyle(document.querySelector('.projects thead th')).backgroundColor,
        tab: getComputedStyle(document.querySelector('#tab-tools')).backgroundColor,
      }));
    const light = await readColors();

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(async () => (await readColors()).body).not.toBe(light.body);
    const dark = await readColors();

    expect(dark.body).not.toBe(light.body);
    expect(dark.text).not.toBe(light.text);
    expect(dark.panel).not.toBe(light.panel);
    expect(dark.head).not.toBe(light.head);
    expect(dark.tab).not.toBe(light.tab);
    expect(luminance(dark.body)).toBeLessThan(luminance(light.body));
    expect(luminance(dark.text)).toBeGreaterThan(luminance(light.text));
    await expect(page.locator('#panel-tools')).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
});
