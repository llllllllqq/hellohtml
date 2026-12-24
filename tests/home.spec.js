// @ts-check
const { test, expect } = require('@playwright/test');
const { expectNoHorizontalScroll, expectResponsiveViewport } = require('./utils');

const HOME = '/index.html';

test.describe('项目主页', () => {
  test('初始状态：子项目表格、离线资源与移动端布局', async ({ page }) => {
    const errors = [];
    const requests = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => requests.push(request.url()));

    await page.goto(HOME);

    await expect(page).toHaveTitle('hellohtml · 纯前端小工具合集');
    await expect(page.locator('.ver')).toHaveText(/^v\d+$/);
    await expect(page.locator('h1')).toContainText('hellohtml');
    await expect(page.locator('table.projects thead')).toContainText('子项目');
    await expect(page.locator('table.projects tbody tr').first()).toBeVisible();
    await expect(
      page.locator('th[scope="row"] a', { hasText: '文本传输器' }),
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

  test('点击子项目入口进入对应页面', async ({ page }) => {
    await page.goto(HOME);

    await page.locator('th[scope="row"] a', { hasText: '文本传输器' }).click();
    await expect(page).toHaveURL(/qr-transfer\.html$/);
    await expect(page.locator('h1')).toContainText('文本二维码');
  });
});
