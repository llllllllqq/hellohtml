// @ts-check
const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const {
  expectNoHorizontalScroll,
  expectResponsiveViewport,
} = require('./utils');

const PAGE = encodeURI('/文本编辑器/text-editor.html');

async function selection(page) {
  return page.locator('#editor').evaluate((el) => [el.selectionStart, el.selectionEnd]);
}

test.describe('文本编辑器', () => {
  test('初始状态：空白文档、默认编码与换行，移动端不横向溢出', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);

    await expect(page).toHaveTitle('未命名.txt · 文本编辑器');
    await expect(page.locator('.ver')).toHaveText(/^v\d+$/);
    await expect(page.locator('#fileName')).toHaveValue('未命名.txt');
    await expect(page.locator('#editor')).toHaveValue('');
    await expect(page.locator('#fsLabel')).toHaveText('16');
    await expect(page.locator('#bWrap')).toHaveClass(/\bon\b/);
    await expect(page.locator('#findbar')).toHaveClass(/hide/);
    await expect(page.locator('#bUndo')).toBeDisabled();
    await expect(page.locator('#bRedo')).toBeDisabled();
    await expect(page.locator('#placeholder')).toBeVisible();
    await expect(page.locator('#placeholder')).toContainText('本地文本编辑器');
    await expect(page.locator('#filebar .brand')).toHaveCount(0);

    await expect(page.locator('#status')).toContainText('行 1，列 1');
    await expect(page.locator('#status')).toContainText('共 1 行 / 0 字符');
    await expect(page.locator('#status')).toContainText('UTF-8');
    await expect(page.locator('#status')).toContainText('LF');
    await expect(page.locator('#status')).toContainText('✓ 已保存');

    await expectResponsiveViewport(page);
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });

  test('输入、撤销、重做，占位符随内容隐藏', async ({ page }) => {
    await page.goto(PAGE);

    await page.locator('#editor').fill('abc');
    await expect(page.locator('#status')).toContainText('● 已修改');
    await expect(page).toHaveTitle('● 未命名.txt · 文本编辑器');
    await expect(page.locator('#bUndo')).toBeEnabled();
    await expect(page.locator('#placeholder')).toBeHidden();

    await page.locator('#bUndo').click();
    await expect(page.locator('#editor')).toHaveValue('');
    await expect(page.locator('#status')).toContainText('✓ 已保存');
    await expect(page.locator('#bRedo')).toBeEnabled();

    await page.locator('#bRedo').click();
    await expect(page.locator('#editor')).toHaveValue('abc');

    // 清空后标题占位符重新出现
    await page.locator('#editor').fill('');
    await expect(page.locator('#placeholder')).toBeVisible();
  });

  test('编辑区按 Tab 插入制表符，焦点留在编辑区', async ({ page }) => {
    await page.goto(PAGE);

    await page.locator('#editor').click();
    await page.keyboard.type('a');
    await page.keyboard.press('Tab');
    await page.keyboard.type('b');
    await expect(page.locator('#editor')).toHaveValue('a\tb');
    expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe('editor');

    // 有选区时，Tab 用制表符替换选中内容
    await page.locator('#editor').evaluate((el) => el.setSelectionRange(0, 1));
    await page.keyboard.press('Tab');
    await expect(page.locator('#editor')).toHaveValue('\t\tb');
    expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe('editor');
  });

  test('新建：Ctrl+N 触发未保存确认', async ({ page, isMobile }) => {
    test.skip(isMobile, '新建改为刷新页面或 Ctrl+N，只在桌面端测确认框');

    await page.goto(PAGE);
    await page.locator('#editor').fill('abc');

    let dialogMessage = '';
    page.once('dialog', async (dialog) => {
      dialogMessage = dialog.message();
      await dialog.accept();
    });
    await page.keyboard.press('Control+n');
    await expect(page.locator('#editor')).toHaveValue('');
    await expect(page.locator('#fileName')).toHaveValue('未命名.txt');
    await expect(page).toHaveTitle('未命名.txt · 文本编辑器');
    await expect(page.locator('#bUndo')).toBeDisabled();
    expect(dialogMessage).toContain('未保存');
  });

  test('打开 UTF-8 BOM 文件：识别编码、换行并规范化为 LF', async ({ page, isMobile }) => {
    await page.goto(PAGE);

    const buffer = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('第一行\r\n第二行', 'utf8'),
    ]);
    await page.locator('#fileInput').setInputFiles({
      name: 'bom.txt',
      mimeType: 'text/plain',
      buffer,
    });

    await expect(page.locator('#fileName')).toHaveValue('bom.txt');
    await expect(page.locator('#editor')).toHaveValue('第一行\n第二行');
    await expect(page.locator('#status')).toContainText('UTF-8 BOM');
    await expect(page.locator('#status')).toContainText('CRLF');
    await expect(page.locator('#status')).toContainText('✓ 已保存');
    await expect(page.locator('#hint')).toContainText('已打开 bom.txt');
    await expect(page.locator('#hint')).toContainText('含 BOM');
    await expect(page.locator('#encSel option').first()).toHaveText(isMobile ? '自' : '自动识别 · UTF-8 BOM');
    await expect(page.locator('#eolSel option').first()).toHaveText(isMobile ? '自' : '自动识别 · CRLF');
    await expect(page).toHaveTitle('bom.txt · 文本编辑器');
  });

  test('保存为 UTF-8：文件名与内容正确', async ({ page, isMobile }) => {
    test.skip(isMobile, '下载用例只在桌面端跑');

    await page.goto(PAGE);
    await page.locator('#fileName').fill('note.txt');
    await page.locator('#editor').fill('第一行\n第二行');

    const downloadPromise = page.waitForEvent('download');
    await page.locator('#bSave').click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe('note.txt');
    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    const bytes = fs.readFileSync(filePath);
    expect(bytes.equals(Buffer.from('第一行\n第二行', 'utf8'))).toBe(true);

    await expect(page.locator('#status')).toContainText('✓ 已保存');
    await expect(page).toHaveTitle('note.txt · 文本编辑器');
    await expect(page.locator('#hint')).toContainText('已下载：note.txt');
  });

  test('保存为 GBK + CRLF：字节与换行正确', async ({ page, isMobile }) => {
    test.skip(isMobile, '下载用例只在桌面端跑');

    await page.goto(PAGE);
    await page.locator('#fileName').fill('gbk.txt');
    await page.locator('#editor').fill('中文\n中文');
    await page.locator('#encSel').selectOption('gbk');
    await page.locator('#eolSel').selectOption('crlf');

    const downloadPromise = page.waitForEvent('download');
    await page.locator('#bSave').click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe('gbk.txt');
    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    const bytes = fs.readFileSync(filePath);
    // GBK: 中文 = D6 D0 CE C4；CRLF = 0D 0A
    expect([...bytes]).toEqual([
      0xd6, 0xd0, 0xce, 0xc4, 0x0d, 0x0a, 0xd6, 0xd0, 0xce, 0xc4,
    ]);

    await expect(page.locator('#status')).toContainText('GBK');
    await expect(page.locator('#status')).toContainText('CRLF');
    await expect(page.locator('#hint')).toContainText('GBK · CRLF');
  });

  test('查找、上一个/下一个与全部替换', async ({ page }) => {
    await page.goto(PAGE);

    await page.locator('#editor').fill('foo bar foo');
    await page.locator('#bFind').click();
    await expect(page.locator('#findbar')).not.toHaveClass(/hide/);
    await page.locator('#findQ').fill('foo');
    await expect(page.locator('#findInfo')).toHaveText('2 处匹配');

    await page.locator('#bNext').click();
    expect(await selection(page)).toEqual([0, 3]);
    await expect(page.locator('#findInfo')).toHaveText('1 / 2');

    await page.locator('#bNext').click();
    expect(await selection(page)).toEqual([8, 11]);
    await expect(page.locator('#findInfo')).toHaveText('2 / 2');

    await page.locator('#bPrev').click();
    expect(await selection(page)).toEqual([0, 3]);
    await expect(page.locator('#findInfo')).toHaveText('1 / 2');

    await page.locator('#repQ').fill('baz');
    await page.locator('#bReplaceAll').click();
    await expect(page.locator('#editor')).toHaveValue('baz bar baz');
    await expect(page.locator('#findInfo')).toHaveText('0 处匹配');
    await expect(page.locator('#hint')).toContainText('已替换 2 处');

    await page.keyboard.press('Escape');
    await expect(page.locator('#findbar')).toHaveClass(/hide/);
  });

  test('查找支持区分大小写，并提示正则错误', async ({ page }) => {
    await page.goto(PAGE);

    await page.locator('#editor').fill('Foo foo');
    await page.locator('#bFind').click();
    await page.locator('#findQ').fill('foo');
    await expect(page.locator('#findInfo')).toHaveText('2 处匹配');

    await page.locator('#caseChk').check();
    await expect(page.locator('#findInfo')).toHaveText('1 处匹配');

    await page.locator('#caseChk').uncheck();
    await page.locator('#regexChk').check();
    await page.locator('#findQ').fill('[');
    await expect(page.locator('#findInfo')).toHaveText('正则错误');
  });

  test('手机端顶栏用图标和短标签，高度受控', async ({ page, isMobile }) => {
    test.skip(!isMobile, '只在移动端 project 运行');

    await page.goto(PAGE);

    await expect(page.locator('#bar .lbl').first()).toBeHidden();
    await expect(page.locator('#bOpen')).toHaveAttribute('aria-label', '打开文件');
    await expect(page.locator('#bWrap')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#bRedecode')).toContainText('重解');
    await expect(page.locator('#encSel option').first()).toHaveText('自');

    const barHeight = await page.locator('#bar').evaluate((el) => el.getBoundingClientRect().height);
    const fileBarHeight = await page.locator('#filebar').evaluate((el) => el.getBoundingClientRect().height);
    expect(barHeight).toBeLessThan(110);
    expect(fileBarHeight).toBeLessThan(46);

    await expect(page.locator('#placeholder')).toBeVisible();
    await expectNoHorizontalScroll(page);
  });

  test('字号与自动换行偏好会保存', async ({ page }) => {
    await page.goto(PAGE);

    await page.locator('#bFontUp').click();
    await page.locator('#bFontUp').click();
    await page.locator('#bFontDown').click();
    await expect(page.locator('#fsLabel')).toHaveText('17');

    await page.locator('#bWrap').click();
    await expect(page.locator('#bWrap')).not.toHaveClass(/\bon\b/);
    await expect(page.locator('#editor')).toHaveClass(/nowrap/);

    await page.reload();
    await expect(page.locator('#fsLabel')).toHaveText('17');
    await expect(page.locator('#bWrap')).not.toHaveClass(/\bon\b/);
    await expect(page.locator('#editor')).toHaveClass(/nowrap/);
    await expect(page.locator('#status')).toContainText('UTF-8');
  });

  test('快捷键 Ctrl+F 打开查找，Esc 关闭', async ({ page, isMobile }) => {
    test.skip(isMobile, '快捷键只在桌面端跑');

    await page.goto(PAGE);
    await page.locator('#editor').focus();

    await page.keyboard.press('Control+f');
    await expect(page.locator('#findbar')).not.toHaveClass(/hide/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#findbar')).toHaveClass(/hide/);
  });

  test('内置编码自检通过', async ({ page, isMobile }) => {
    test.skip(isMobile, '编码自检只在桌面端跑');
    test.setTimeout(90_000);
    page.setDefaultNavigationTimeout(60_000);

    await page.goto(PAGE + '?selftest');

    await expect(page.locator('#selftest')).toBeVisible({ timeout: 60_000 });
    const result = await page.locator('#selftest').innerText();
    expect(result).not.toContain('FAIL');
    expect(result).toContain('PASS | 往返 gbk');
    expect(result).toContain('PASS | BOM UTF-8');

    // 切换界面语言时，已经显示的自检说明文字也立刻换成英文
    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#selftest')).toContainText('PASS | round-trip gbk');
    await expect(page.locator('#selftest')).toContainText('PASS | BOM UTF-8');
    await expect(page.locator('#selftest')).not.toContainText('FAIL');
  });
});

/** 解析 rgb()/rgba() 字符串并计算 WCAG 对比度，用来确认深色模式文字可读。 */
function contrastRatio(a, b) {
  const luminance = (value) => {
    const channels = value.match(/[\d.]+/g).slice(0, 3).map((part) => {
      const channel = Number(part) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };
  const light = luminance(a);
  const dark = luminance(b);
  return (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05);
}

test.describe('文本编辑器 · 英文界面', () => {
  test.use({ locale: 'en-US' });

  test('浏览器语言为英文时默认显示英文，关键文案与动态提示都是英文', async ({
    page,
    isMobile,
  }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);

    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('untitled.txt · Text Editor');
    await expect(page.locator('#fileName')).toHaveValue('untitled.txt');
    await expect(page.locator('#langBtn')).toHaveText('中文');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', 'Switch to Chinese');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBeNull();

    await expect(page.locator('#bOpen')).toHaveAttribute('aria-label', 'Open file');
    await expect(page.locator('#bOpen')).toHaveAttribute('title', 'Open file (Ctrl+O)');
    if (!isMobile) {
      await expect(page.locator('#bOpen .lbl')).toHaveText('Open');
    }
    await expect(page.locator('#bWrap')).toHaveAttribute('title', 'Word wrap');
    await expect(page.locator('#bRedecode')).toContainText('Re-decode');
    await expect(page.locator('#filebar label')).toHaveText('File name');
    await expect(page.locator('#placeholder')).toContainText('Local Text Editor');
    await expect(page.locator('#editor')).toHaveAttribute('aria-label', 'Text editing area');
    await expect(page.locator('#findQ')).toHaveAttribute('placeholder', 'Find');
    await expect(page.locator('#repQ')).toHaveAttribute(
      'placeholder',
      'Replace with (supports $1, $&)',
    );

    await expect(page.locator('#status')).toContainText('Ln 1, Col 1');
    await expect(page.locator('#status')).toContainText('1 line / 0 chars');
    await expect(page.locator('#status')).toContainText('✓ Saved');
    await expect(page.locator('#encSel option').first()).toHaveText(
      isMobile ? 'Auto' : 'Auto-detect · UTF-8',
    );
    await expect(page.locator('#eolSel option').first()).toHaveText(
      isMobile ? 'Auto' : 'Auto-detect · LF',
    );
    await expect(page.locator('#encSel option[value="gbk"]')).toHaveText(
      isMobile ? 'GBK' : 'GBK / GB2312 (Simplified Chinese)',
    );

    await page.locator('#editor').fill('foo bar foo');
    await expect(page.locator('#status')).toContainText('● Modified');
    await expect(page).toHaveTitle('● untitled.txt · Text Editor');
    await page.locator('#bFind').click();
    await page.locator('#findQ').fill('foo');
    await expect(page.locator('#findInfo')).toHaveText('2 matches');
    await page.locator('#bNext').click();
    await expect(page.locator('#findInfo')).toHaveText('1 / 2');
    await page.locator('#regexChk').check();
    await page.locator('#findQ').fill('[');
    await expect(page.locator('#findInfo')).toHaveText('Invalid regex');

    await expectResponsiveViewport(page);
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });

  test('英文界面：未保存确认、未找到提示与编码确认都是英文', async ({ page, isMobile }) => {
    test.skip(isMobile, '快捷键与原生确认框只在桌面端跑');
    await page.goto(PAGE);
    await page.locator('#editor').fill('abc');

    let newMessage = '';
    page.once('dialog', async (dialog) => {
      newMessage = dialog.message();
      await dialog.accept();
    });
    await page.keyboard.press('Control+n');
    await expect(page.locator('#editor')).toHaveValue('');
    await expect(page.locator('#fileName')).toHaveValue('untitled.txt');
    expect(newMessage).toContain('unsaved changes');
    await expect(page.locator('#hint')).toContainText('New blank document');

    await page.locator('#bFind').click();
    await page.locator('#findQ').fill('zzz');
    await page.locator('#bNext').click();
    await expect(page.locator('#findInfo')).toHaveText('0 matches');
    await expect(page.locator('#hint')).toContainText('No matches found');

    // 目标编码无法表示的字符：确认框文案也应跟随英文
    await page.locator('#editor').fill('中文😀');
    await page.locator('#encSel').selectOption('windows-1252');
    let saveMessage = '';
    page.once('dialog', async (dialog) => {
      saveMessage = dialog.message();
      await dialog.dismiss();
    });
    await page.locator('#bSave').click();
    await expect.poll(() => saveMessage).toContain('cannot be represented');
    expect(saveMessage).toContain('Win-1252');
    expect(saveMessage).toContain('characters');
  });
});

test.describe('文本编辑器 · 语言切换与深色模式', () => {
  test('切换语言：已显示的状态与查找计数立刻更新，刷新后保持并可切回中文', async ({
    page,
  }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('#langBtn')).toHaveText('EN');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', '切换到英文');

    await page.locator('#editor').fill('foo bar foo');
    await page.locator('#bFind').click();
    await page.locator('#findQ').fill('foo');
    await expect(page.locator('#findInfo')).toHaveText('2 处匹配');

    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#langBtn')).toHaveText('中文');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', 'Switch to Chinese');
    await expect(page).toHaveTitle('● untitled.txt · Text Editor');
    await expect(page.locator('#fileName')).toHaveValue('untitled.txt');
    await expect(page.locator('#editor')).toHaveValue('foo bar foo');
    await expect(page.locator('#status')).toContainText('● Modified');
    await expect(page.locator('#status')).toContainText('1 line / 11 chars');
    await expect(page.locator('#findInfo')).toHaveText('2 matches');
    await expect(page.locator('#bOpen')).toHaveAttribute('aria-label', 'Open file');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('en');

    // 切回中文：已经显示的查找计数、状态栏、标题和默认文件名立刻恢复
    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('#findInfo')).toHaveText('2 处匹配');
    await expect(page.locator('#status')).toContainText('● 已修改');
    await expect(page).toHaveTitle('● 未命名.txt · 文本编辑器');
    await expect(page.locator('#fileName')).toHaveValue('未命名.txt');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('zh');

    // 清空正文避免 beforeunload，再切到英文并刷新
    await page.locator('#editor').fill('');
    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('untitled.txt · Text Editor');
    await expect(page.locator('#fileName')).toHaveValue('untitled.txt');
    await expect(page.locator('#langBtn')).toHaveText('中文');
    await expect(page.locator('#status')).toContainText('✓ Saved');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('en');

    // 手动切回中文并刷新，选择同样保持
    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page).toHaveTitle('未命名.txt · 文本编辑器');
    await expect(page.locator('#langBtn')).toHaveText('EN');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('zh');
    expect(errors).toEqual([]);
  });

  test('深色模式：跟随系统配色，背景、编辑区、工具栏与高亮变量切换且对比度足够', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(PAGE);

    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', /dark/);
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(0, 0, 0)');
    await expect(page.locator('#editor')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    const lightVars = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        selBg: style.getPropertyValue('--sel-bg').trim(),
        focus: style.getPropertyValue('--focus').trim(),
        scrollThumb: style.getPropertyValue('--scroll-thumb').trim(),
      };
    });
    expect(lightVars.selBg).not.toBe('');
    expect(lightVars.focus).not.toBe('');
    expect(lightVars.scrollThumb).not.toBe('');

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(13, 17, 23)');
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(230, 237, 243)');
    // 打开查找栏，让查找栏背景也参与可见断言
    await page.locator('#bFind').click();
    await expect(page.locator('#bar')).toHaveCSS('background-color', 'rgb(22, 27, 34)');
    await expect(page.locator('#status')).toHaveCSS('background-color', 'rgb(22, 27, 34)');
    await expect(page.locator('#findbar')).toHaveCSS('background-color', 'rgb(18, 22, 28)');
    await expect(page.locator('#editor')).toHaveCSS('background-color', 'rgb(13, 17, 23)');
    await expect(page.locator('#editor')).toHaveCSS('color', 'rgb(230, 237, 243)');
    await expect(page.locator('#bOpen')).toHaveCSS('background-color', 'rgb(28, 33, 40)');
    await expect(page.locator('#bOpen')).toHaveCSS('color', 'rgb(230, 237, 243)');
    await expect(page.locator('#fileName')).toHaveCSS('background-color', 'rgb(28, 33, 40)');

    const darkVars = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        selBg: style.getPropertyValue('--sel-bg').trim(),
        focus: style.getPropertyValue('--focus').trim(),
        scrollThumb: style.getPropertyValue('--scroll-thumb').trim(),
        bodyBg: getComputedStyle(document.body).backgroundColor,
        bodyFg: getComputedStyle(document.body).color,
        editorBg: getComputedStyle(document.getElementById('editor')).backgroundColor,
        editorFg: getComputedStyle(document.getElementById('editor')).color,
        btnBg: getComputedStyle(document.getElementById('bOpen')).backgroundColor,
        btnFg: getComputedStyle(document.getElementById('bOpen')).color,
        statusBg: getComputedStyle(document.getElementById('status')).backgroundColor,
        statusFg: getComputedStyle(document.getElementById('status')).color,
      };
    });
    // 查找高亮、焦点、滚动条颜色也随主题变化
    expect(darkVars.selBg).not.toBe(lightVars.selBg);
    expect(darkVars.focus).not.toBe(lightVars.focus);
    expect(darkVars.scrollThumb).not.toBe(lightVars.scrollThumb);
    // 深色下文字与背景对比度足够（WCAG AA 正文 4.5:1，这里按 7:1 收紧）
    expect(contrastRatio(darkVars.bodyFg, darkVars.bodyBg)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(darkVars.editorFg, darkVars.editorBg)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(darkVars.btnFg, darkVars.btnBg)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(darkVars.statusFg, darkVars.statusBg)).toBeGreaterThanOrEqual(7);

    await expectNoHorizontalScroll(page);
  });
});
