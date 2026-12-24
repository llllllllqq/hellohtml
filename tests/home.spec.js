// @ts-check
const { test, expect } = require('@playwright/test');
const { expectNoHorizontalScroll, expectResponsiveViewport } = require('./utils');

const HOME = '/index.html';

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
