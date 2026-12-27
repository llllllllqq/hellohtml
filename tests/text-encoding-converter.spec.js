// @ts-check
const crypto = require('node:crypto');
const { test, expect } = require('@playwright/test');
const { expectNoHorizontalScroll, expectResponsiveViewport } = require('./utils');

const PAGE = encodeURI('/文本编解码器/text-encoding-converter.html');

/** 所有可逆编码的固定向量：编码输出必须与独立计算一致，解码必须回到原文。 */
const REVERSIBLE = [
  { type: 'base32', input: 'Hello, 世界 😀', output: 'JBSWY3DPFQQOJOEW46KYYIHQT6MIA===' },
  { type: 'base64', input: 'ÿÿÿ~~~', output: 'w7/Dv8O/fn5+' },
  { type: 'base64url', input: 'ÿÿÿ~~~', output: 'w7_Dv8O_fn5-' },
  { type: 'base58', input: 'Hello, 世界 😀', output: '41AM49hztR6PLfsCdwPLiqEhm' },
  { type: 'morse', input: 'SOS 你好 😀', output: '... --- ... / U+4F60 U+597D / U+1F600' },
  { type: 'url', input: 'a b?中', output: 'a%20b%3F%E4%B8%AD' },
  { type: 'formurl', input: 'a b+中', output: 'a+b%2B%E4%B8%AD' },
  { type: 'html', input: 'a < b & "c" \'d\'', output: 'a &lt; b &amp; &quot;c&quot; &#39;d&#39;' },
  { type: 'ascii', input: 'A 中', output: '65 32 228 184 173' },
  { type: 'binary', input: 'A 中', output: '0100000100100000111001001011100010101101' },
  { type: 'octal', input: 'A 中', output: '101040344270255' },
  { type: 'hex', input: 'A 中', output: '4120e4b8ad' },
  { type: 'unicode', input: 'A 中', output: 'U+0041 U+0020 U+4E2D' },
  { type: 'escape', input: 'A 中', output: '\\u0041\\u0020\\u4e2d' },
  { type: 'utf16le', input: 'A 中', output: '410020002d4e' },
  { type: 'utf16be', input: 'A 中', output: '004100204e2d' },
];

const HASH_LABELS = {
  md5: 'MD5（单向）',
  sha1: 'SHA-1（单向）',
  sha256: 'SHA-256（单向）',
  sha512: 'SHA-512（单向）',
};

function luminance(color) {
  const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) throw new Error(`无法解析颜色：${color}`);
  return 0.2126 * Number(match[1]) + 0.7152 * Number(match[2]) + 0.0722 * Number(match[3]);
}

test.describe('文本编解码器', () => {
  test('初始状态：默认 Base64、中文界面、离线加载，移动端不横向溢出', async ({ page }) => {
    const errors = [];
    const requests = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => requests.push(request.url()));

    await page.goto(PAGE);

    await expect(page).toHaveTitle('文本编解码器');
    await expect(page.locator('h1')).toContainText('文本编解码器');
    await expect(page.locator('.ver')).toHaveText(/^v\d+$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('#langBtn')).toHaveText('EN');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', '切换到英文');
    await expect(page.locator('#encoding')).toHaveValue('base64');
    await expect(page.locator('#formatHint')).toContainText('UTF-8 字节按标准 Base64 编码');
    await expect(page.locator('#inputText')).toHaveAttribute('placeholder', '输入纯文本');
    await expect(page.locator('#status')).toHaveText('');
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'light dark');
    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
      'content',
      /default-src 'none'/,
    );
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBeNull();

    const externalRequests = requests.filter(
      (url) => !url.startsWith('http://127.0.0.1:8080/') && !url.startsWith('data:'),
    );
    expect(externalRequests).toEqual([]);
    await expectResponsiveViewport(page);
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });

  test('16 种可逆编码：固定向量编码并解码还原', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    for (const item of REVERSIBLE) {
      await page.locator('#encoding').selectOption(item.type);
      await page.locator('#inputText').fill(item.input);
      await page.locator('#outputText').fill('');
      await page.locator('#encodeBtn').click();

      await expect(page.locator('#outputText'), `${item.type} 的编码结果`).toHaveValue(item.output);
      await expect(page.locator('#status')).toContainText('编码完成');

      await page.locator('#decodeBtn').click();
      await expect(page.locator('#inputText'), `${item.type} 解码后应还原原文`).toHaveValue(item.input);
      await expect(page.locator('#status')).toContainText('解码完成');
    }

    expect(errors).toEqual([]);
  });

  test('换行、Tab 与空格在 16 种可逆编码中保持原样', async ({ page }) => {
    await page.goto(PAGE);
    const text = '第一行\n第二行\t结束 空格';

    for (const item of REVERSIBLE) {
      await page.locator('#encoding').selectOption(item.type);
      await page.locator('#inputText').fill(text);
      await page.locator('#outputText').fill('');
      await page.locator('#encodeBtn').click();
      await page.locator('#decodeBtn').click();
      await expect(page.locator('#inputText'), `${item.type} 应保留换行、Tab 与空格`).toHaveValue(text);
    }
  });

  test('哈希摘要：与 Node crypto 一致，单向不可解码且不覆盖原文', async ({ page }) => {
    await page.goto(PAGE);

    for (const type of ['md5', 'sha1', 'sha256', 'sha512']) {
      const digest = crypto.createHash(type).update('abc', 'utf8').digest('hex');
      await page.locator('#encoding').selectOption(type);
      await page.locator('#inputText').fill('abc');
      await page.locator('#outputText').fill('');
      await page.locator('#encodeBtn').click();

      await expect(page.locator('#outputText'), `${type} 摘要`).toHaveValue(digest);
      await expect(page.locator('#status')).toContainText('编码完成');
      await expect(page.locator('#status')).toContainText(HASH_LABELS[type]);

      await page.locator('#decodeBtn').click();
      await expect(page.locator('#status')).toContainText('是单向哈希，无法解码还原原文');
      await expect(page.locator('#inputText')).toHaveValue('abc');
      await expect(page.locator('#outputText')).toHaveValue(digest);
    }
  });

  test('解码容错：无填充、命名实体、首尾空白与 URL 加号语义', async ({ page }) => {
    await page.goto(PAGE);

    async function decode(type, encoded, expected) {
      await page.locator('#encoding').selectOption(type);
      await page.locator('#outputText').fill(encoded);
      await page.locator('#decodeBtn').click();
      await expect(page.locator('#inputText'), `${type} 的解码结果`).toHaveValue(expected);
    }

    await decode('base64', 'SGVsbG8', 'Hello');
    await decode('base64url', 'SGVsbG8=', 'Hello');
    await decode('base32', 'MZXW6', 'foo');
    await decode(
      'html',
      '&lt;b&gt; &amp; &copy; &#x1F600; &unknown;',
      '<b> & © 😀 &unknown;',
    );
    await decode('binary', ' 011001100110111101101111 \n', 'foo');
    await decode('octal', ' 146157157 ', 'foo');
    await decode('url', 'a+b', 'a+b');
    await decode('formurl', 'a+b', 'a b');
  });

  test('无效输入给出具体错误，并保留输入框与输出框内容', async ({ page }) => {
    await page.goto(PAGE);

    const cases = [
      { type: 'base64', encoded: '!!!!', message: 'Base64 包含无效字符或填充' },
      { type: 'hex', encoded: 'f', message: '十六进制长度必须为偶数' },
      { type: 'url', encoded: '%E4%B8', message: 'URL 编码中的 %XX 或 UTF-8 序列无效' },
      { type: 'html', encoded: '&#x110000;', message: 'HTML 数字实体超出 Unicode 范围：&#x110000;' },
    ];

    for (const item of cases) {
      await page.locator('#encoding').selectOption(item.type);
      await page.locator('#inputText').fill('输入保留');
      await page.locator('#outputText').fill(item.encoded);
      await page.locator('#decodeBtn').click();

      await expect(page.locator('#status')).toContainText(`解码失败：${item.message}`);
      await expect(page.locator('#status')).toHaveClass(/\berror\b/);
      await expect(page.locator('#inputText')).toHaveValue('输入保留');
      await expect(page.locator('#outputText')).toHaveValue(item.encoded);
    }
  });
});

test.describe('文本编解码器 · 英文界面', () => {
  test.use({ locale: 'en-US' });

  test('英文浏览器默认：页面与编码说明为英文，360px 不横向溢出', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(PAGE);

    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('Text Codec');
    await expect(page.locator('h1')).toContainText('Text Codec');
    await expect(page.locator('#langBtn')).toHaveText('中文');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', 'Switch to Chinese');
    await expect(page.locator('#encodingLabel')).toHaveText('Encoding');
    await expect(page.locator('#inputLabel')).toHaveText('Input');
    await expect(page.locator('#outputLabel')).toHaveText('Output');
    await expect(page.locator('#encodeBtn')).toHaveText('Encode');
    await expect(page.locator('#decodeBtn')).toHaveText('Decode');
    await expect(page.locator('#encoding option[value="base64url"]')).toHaveText('Base64URL (URL-safe)');
    await expect(page.locator('#encoding optgroup').first()).toHaveAttribute('label', 'Common encodings');
    await expect(page.locator('#formatHint')).toContainText('Standard Base64 of UTF-8 bytes');
    await expect(page.locator('#inputText')).toHaveAttribute('placeholder', 'Enter plain text');
    await expect(page.locator('#outputText')).toHaveAttribute(
      'placeholder',
      'Plain-text output; you can also paste encoded text here and click Decode',
    );
    await expect(page.locator('#status')).toHaveText('');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBeNull();

    await page.locator('#inputText').fill('Hello');
    await page.locator('#encodeBtn').click();
    await expect(page.locator('#outputText')).toHaveValue('SGVsbG8=');
    await expect(page.locator('#status')).toHaveText('Encoded with · Base64');

    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });
});

test.describe('文本编解码器 · 中英切换与深色模式', () => {
  test('手动切换语言：文案、提示、成功 / 错误 / 单向哈希状态立即重绘，刷新保持并可切回', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('#langBtn')).toHaveText('EN');
    await expect(page.locator('#formatHint')).toContainText('UTF-8 字节按标准 Base64 编码');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBeNull();

    // 先产生一条成功的编码结果，切换语言时已显示的状态要立刻更新
    await page.locator('#inputText').fill('Hello');
    await page.locator('#encodeBtn').click();
    await expect(page.locator('#outputText')).toHaveValue('SGVsbG8=');
    await expect(page.locator('#status')).toHaveText('编码完成 · Base64');

    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('Text Codec');
    await expect(page.locator('h1')).toContainText('Text Codec');
    await expect(page.locator('#langBtn')).toHaveText('中文');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', 'Switch to Chinese');
    await expect(page.locator('#inputLabel')).toHaveText('Input');
    await expect(page.locator('#outputLabel')).toHaveText('Output');
    await expect(page.locator('#inputText')).toHaveAttribute('placeholder', 'Enter plain text');
    await expect(page.locator('#encoding option[value="base64url"]')).toHaveText('Base64URL (URL-safe)');
    await expect(page.locator('#encoding optgroup').first()).toHaveAttribute('label', 'Common encodings');
    await expect(page.locator('#formatHint')).toContainText('Standard Base64 of UTF-8 bytes');
    await expect(page.locator('#status')).toHaveText('Encoded with · Base64');
    await expect(page.locator('#outputText')).toHaveValue('SGVsbG8=');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('en');

    // 刷新后保持英文
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('Text Codec');
    await expect(page.locator('#langBtn')).toHaveText('中文');
    await expect(page.locator('#encoding option[value="base64url"]')).toHaveText('Base64URL (URL-safe)');

    // 英文下出现解码错误；切回中文时错误文案与标题立即更新，输入输出保持不变
    await page.locator('#encoding').selectOption('base64');
    await page.locator('#inputText').fill('输入保留');
    await page.locator('#outputText').fill('!!!!');
    await page.locator('#decodeBtn').click();
    await expect(page.locator('#status')).toHaveText('Decode failed: Invalid Base64 characters or padding');
    await expect(page.locator('#status')).toHaveClass(/\berror\b/);

    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page).toHaveTitle('文本编解码器');
    await expect(page.locator('#langBtn')).toHaveText('EN');
    await expect(page.locator('#status')).toHaveText('解码失败：Base64 包含无效字符或填充');
    await expect(page.locator('#status')).toHaveClass(/\berror\b/);
    await expect(page.locator('#inputText')).toHaveValue('输入保留');
    await expect(page.locator('#outputText')).toHaveValue('!!!!');
    await expect(page.locator('#formatHint')).toContainText('UTF-8 字节按标准 Base64 编码');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('zh');

    // 单向哈希提示也要随语言切换
    await page.locator('#encoding').selectOption('sha256');
    await page.locator('#inputText').fill('abc');
    await page.locator('#encodeBtn').click();
    await page.locator('#decodeBtn').click();
    await expect(page.locator('#status')).toContainText('SHA-256 是单向哈希，无法解码还原原文');
    await page.locator('#langBtn').click();
    await expect(page.locator('#status')).toContainText('SHA-256 is a one-way hash and cannot be decoded');
    await page.locator('#langBtn').click();
    await expect(page.locator('#status')).toContainText('SHA-256 是单向哈希，无法解码还原原文');

    // 刷新后保持切回的中文
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page).toHaveTitle('文本编解码器');
    await expect(page.locator('#langBtn')).toHaveText('EN');
    expect(errors).toEqual([]);
  });

  test('深色模式：跟随系统切换页面、输入、按钮与提示区配色', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(PAGE);
    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'light dark');

    const readColors = () =>
      page.evaluate(() => {
        const color = (selector, property) =>
          getComputedStyle(document.querySelector(selector))[property];
        return {
          bodyBg: color('body', 'backgroundColor'),
          bodyColor: color('body', 'color'),
          inputBg: color('#inputText', 'backgroundColor'),
          inputColor: color('#inputText', 'color'),
          selectBg: color('#encoding', 'backgroundColor'),
          buttonBg: color('#encodeBtn', 'backgroundColor'),
          buttonColor: color('#encodeBtn', 'color'),
          hintBg: color('#formatHint', 'backgroundColor'),
          hintColor: color('#formatHint', 'color'),
          border: color('#encoding', 'borderTopColor'),
        };
      });

    const light = await readColors();
    expect(light.bodyBg).toBe('rgb(255, 255, 255)');
    expect(light.bodyColor).toBe('rgb(34, 34, 34)');
    expect(light.inputBg).toBe('rgb(255, 255, 255)');

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(async () => (await readColors()).bodyBg).toBe('rgb(30, 30, 30)');
    const dark = await readColors();

    expect(dark.bodyBg).not.toBe(light.bodyBg);
    expect(dark.bodyColor).not.toBe(light.bodyColor);
    expect(dark.inputBg).not.toBe(light.inputBg);
    expect(dark.inputColor).not.toBe(light.inputColor);
    expect(dark.selectBg).not.toBe(light.selectBg);
    expect(dark.buttonBg).not.toBe(light.buttonBg);
    expect(dark.buttonColor).not.toBe(light.buttonColor);
    expect(dark.hintBg).not.toBe(light.hintBg);
    expect(dark.hintColor).not.toBe(light.hintColor);
    expect(dark.border).not.toBe(light.border);
    expect(dark.bodyColor).toBe('rgb(232, 232, 232)');
    expect(dark.inputBg).toBe('rgb(37, 37, 37)');
    expect(dark.hintBg).toBe('rgb(39, 39, 39)');
    expect(luminance(dark.bodyBg)).toBeLessThan(luminance(light.bodyBg));
    expect(luminance(dark.bodyColor)).toBeGreaterThan(luminance(light.bodyColor));
    await expectNoHorizontalScroll(page);
  });
});
