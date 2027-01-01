// @ts-check
const { test, expect } = require('@playwright/test');
const {
  expectNoHorizontalScroll,
  expectResponsiveViewport,
} = require('./utils');

const PAGE = encodeURI('/音频发生器/tone-generator.html');

/** 直接改 range 的 value 并派发 input（fill 对 range 不适用）。 */
async function setRange(page, selector, value) {
  await page.locator(selector).evaluate((el, v) => {
    el.value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

/** 给 Web Audio 音源构造函数计数，确认播放 / 钢琴真的创建了音频节点。 */
async function countAudioSources(page) {
  await page.addInitScript(() => {
    window.__osc = 0;
    window.__buf = 0;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const wrap = (name, key) => {
      const original = AC.prototype[name];
      if (typeof original !== 'function') return;
      AC.prototype[name] = function () {
        window[key] += 1;
        return original.apply(this, arguments);
      };
    };
    wrap('createOscillator', '__osc');
    wrap('createBufferSource', '__buf');
  });
}

test.describe('音频发生器', () => {
  test('初始状态：440 Hz 正弦波，移动端不横向溢出', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);

    await expect(page).toHaveTitle('音频信号发生器 · 离线双声道测试工具');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('.ver')).toHaveText(/^v\d+$/);

    await expect(page.locator('#freqBig')).toHaveText('440.00');
    await expect(page.locator('#freqInput')).toHaveValue('440');
    await expect(page.locator('#freqSlider')).toHaveValue('609');
    await expect(page.locator('#freqMeta')).toContainText('A4');
    await expect(page.locator('#freqMeta')).toContainText('2.27 ms');

    await expect(page.locator('#valL')).toHaveText('30');
    await expect(page.locator('#valR')).toHaveText('30');
    await expect(page.locator('#dbL')).toHaveText('-10.5 dB');
    await expect(page.locator('#dbR')).toHaveText('-10.5 dB');

    await expect(page.locator('.wave')).toHaveCount(13);
    await expect(page.locator('.wave.active')).toHaveCount(1);
    await expect(page.locator('.wave.active .cn')).toHaveText('正弦波');
    await expect(page.locator('#waveHint')).toContainText('当前：正弦波');

    await expect(page.locator('#playBtn')).toContainText('开始播放');
    await expect(page.locator('#statusText')).toHaveText('就绪 · 未输出');
    await expect(page.locator('#dot')).not.toHaveClass(/\bon\b/);
    await expect(page.locator('#devInfo')).toContainText('等待音频引擎启动');
    await expect(page.locator('#advisory')).toContainText('建议先把左右声道音量调低');

    await expect(page.locator('#scope')).toBeVisible();
    await expect.poll(() => page.locator('#scope').evaluate((canvas) => canvas.width)).toBeGreaterThan(0);

    await expect(page.locator('#pianoCard')).toBeVisible();
    await expect(page.locator('#pianoCard h2')).toContainText('模拟 MIDI 钢琴');
    await expect(page.locator('.pk-white')).toHaveCount(8);
    await expect(page.locator('.pk-black')).toHaveCount(5);
    await expect(page.locator('#octaveSelect')).toHaveValue('4');
    await expect(page.locator('#pianoRange')).toContainText('C4 ~ C5');
    await expect(page.locator('#pianoNow')).toHaveText('按下琴键或数字键 1–8 弹奏');
    await expect(page.locator('#playBtn')).toBeEnabled();
    const pianoAboveTransport = await page.evaluate(() => {
      const piano = document.getElementById('pianoCard');
      const transport = document.getElementById('transportCard');
      return !!(piano && transport &&
        (piano.compareDocumentPosition(transport) & Node.DOCUMENT_POSITION_FOLLOWING));
    });
    expect(pianoAboveTransport, '输出控制应位于钢琴下方').toBe(true);

    await expectResponsiveViewport(page);
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });

  test('频率输入、滑杆、预设与减半翻倍', async ({ page }) => {
    await page.goto(PAGE);

    await page.locator('#freqInput').fill('1000');
    await expect(page.locator('#freqBig')).toHaveText('1,000.00');
    await expect(page.locator('#freqMeta')).toContainText('1.00 kHz');

    await page.locator('#btnHalf').click();
    await expect(page.locator('#freqBig')).toHaveText('500.00');
    await page.locator('#btnDouble').click();
    await expect(page.locator('#freqBig')).toHaveText('1,000.00');

    await page.locator('#presets .chip', { hasText: '440 Hz' }).click();
    await expect(page.locator('#freqBig')).toHaveText('440.00');

    await setRange(page, '#freqSlider', 1000);
    await expect(page.locator('#freqBig')).toHaveText('22,000.00');
    await expect(page.locator('#freqMeta')).toContainText('22.00 kHz');
    await expect(page.locator('#advisory')).toContainText('超过 20 kHz');

    await setRange(page, '#freqSlider', 0);
    await expect(page.locator('#freqBig')).toHaveText('1.00');
    await expect(page.locator('#advisory')).toContainText('次低频');
  });

  test('切换波形与噪声提示', async ({ page }) => {
    await page.goto(PAGE);

    await page.locator('.wave[data-wave="square"]').click();
    await expect(page.locator('.wave[data-wave="square"]')).toHaveClass(/active/);
    await expect(page.locator('#waveHint')).toContainText('方波');
    await expect(page.locator('#waveHint')).toContainText('SQUARE');
    await expect(page.locator('.wave.active')).toHaveCount(1);

    await page.locator('.wave[data-wave="white"]').click();
    await expect(page.locator('#waveHint')).toContainText('白噪声');
    await expect(page.locator('#advisory')).toContainText('噪声信号');
    await expect(page.locator('#advisory')).toContainText('全带宽');

    await page.locator('.wave[data-wave="sine"]').click();
    await expect(page.locator('#waveHint')).toContainText('正弦波');
  });

  test('声道：仅左、仅右、双声道、静音、联动与平衡', async ({ page }) => {
    await page.goto(PAGE);

    await page.locator('#onlyL').click();
    await expect(page.locator('#valL')).toHaveText('30');
    await expect(page.locator('#valR')).toHaveText('0');
    await expect(page.locator('#dbR')).toHaveText('-∞ dB');
    await expect(page.locator('#balText')).toHaveText('偏左 100%');

    await page.locator('#onlyR').click();
    await expect(page.locator('#valL')).toHaveText('0');
    await expect(page.locator('#valR')).toHaveText('30');
    await expect(page.locator('#dbL')).toHaveText('-∞ dB');
    await expect(page.locator('#balText')).toHaveText('偏右 100%');

    await page.locator('#both').click();
    await expect(page.locator('#valL')).toHaveText('30');
    await expect(page.locator('#valR')).toHaveText('30');
    await expect(page.locator('#balText')).toHaveText('居中');

    await page.locator('#mute').click();
    await expect(page.locator('#mute')).toHaveText('取消静音');
    await expect(page.locator('#balText')).toHaveText('无输出');
    await page.locator('#mute').click();
    await expect(page.locator('#mute')).toHaveText('静音');
    await expect(page.locator('#balText')).toHaveText('居中');

    await page.locator('#link').check();
    await setRange(page, '#volL', 80);
    await expect(page.locator('#valL')).toHaveText('80');
    await expect(page.locator('#valR')).toHaveText('80');

    await page.locator('#link').uncheck();
    await setRange(page, '#volL', 20);
    await expect(page.locator('#valL')).toHaveText('20');
    await expect(page.locator('#valR')).toHaveText('80');
  });

  test('播放、切换波形与停止（桌面端音频引擎）', async ({ page, isMobile }) => {
    test.skip(isMobile, '只在桌面端跑');

    // 给 AudioContext 打桩，统计真正创建的音源，确认播放链路走通
    await countAudioSources(page);

    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);
    await page.locator('#playBtn').click();

    await expect(page.locator('#playBtn')).toHaveClass(/playing/);
    await expect(page.locator('#playBtn')).toContainText('停止播放');
    await expect(page.locator('#statusText')).toHaveText('运行中 · 持续输出');
    await expect(page.locator('#dot')).toHaveClass(/\bon\b/);
    await expect(page.locator('#devInfo')).toContainText('采样率');
    await expect.poll(() => page.evaluate(() => window.__osc)).toBeGreaterThan(0);

    const oscBefore = await page.evaluate(() => window.__osc);
    await page.locator('#freqInput').fill('880');
    await expect(page.locator('#freqBig')).toHaveText('880.00');
    await page.waitForTimeout(50);
    expect(await page.evaluate(() => window.__osc)).toBe(oscBefore);

    await page.locator('.wave[data-wave="square"]').click();
    await page.waitForTimeout(120);
    expect(await page.evaluate(() => window.__osc)).toBeGreaterThan(oscBefore);

    await page.locator('.wave[data-wave="white"]').click();
    await page.waitForTimeout(120);
    expect(await page.evaluate(() => window.__buf)).toBeGreaterThan(0);

    await page.locator('#playBtn').click();
    await expect(page.locator('#playBtn')).toContainText('开始播放');
    await expect(page.locator('#statusText')).toHaveText('就绪 · 未输出');
    await expect(page.locator('#dot')).not.toHaveClass(/\bon\b/);

    expect(errors).toEqual([]);
  });

  test('快捷键：方向键调频，空格播放/停止', async ({ page, isMobile }) => {
    test.skip(isMobile, '只在桌面端跑');
    await page.goto(PAGE);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());

    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#freqBig')).toHaveText('880.00');
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#freqBig')).toHaveText('440.00');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('#freqBig')).toHaveText('448.80');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#freqBig')).toHaveText('440.00');

    // 输入框聚焦时空格不能触发播放
    await page.locator('#freqInput').focus();
    await page.keyboard.press('Space');
    await expect(page.locator('#playBtn')).not.toHaveClass(/playing/);

    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('Space');
    await expect(page.locator('#playBtn')).toHaveClass(/playing/);
    await page.keyboard.press('Space');
    await expect(page.locator('#playBtn')).not.toHaveClass(/playing/);
  });

  test('钢琴：八度切换、键盘翻页保护与输入控件焦点互不干扰', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    await expect(page.locator('.pk-white').first()).toHaveAttribute('aria-label', 'C4');
    await expect(page.locator('.pk-black').first()).toHaveAttribute('aria-label', 'C♯4');

    await page.locator('#octaveSelect').selectOption('5');
    await expect(page.locator('#octaveSelect')).toHaveValue('5');
    await expect(page.locator('#pianoRange')).toContainText('C5 ~ C6');
    await expect(page.locator('.pk-white').first()).toHaveAttribute('aria-label', 'C5');
    await expect(page.locator('.pk-black').first()).toHaveAttribute('aria-label', 'C♯5');

    // 焦点不在输入控件时，PageUp / PageDown 切换钢琴八度
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('PageDown');
    await expect(page.locator('#octaveSelect')).toHaveValue('4');
    await page.keyboard.press('PageUp');
    await expect(page.locator('#octaveSelect')).toHaveValue('5');

    // 输入框内的按键不应被钢琴快捷键抢走，也不会触发琴音
    await page.locator('#freqInput').focus();
    await page.keyboard.press('PageDown');
    await expect(page.locator('#octaveSelect')).toHaveValue('5');
    await page.keyboard.press('Digit1');
    await expect(page.locator('#pianoNow')).toHaveText('按下琴键或数字键 1–8 弹奏');
    await expect(page.locator('#playBtn')).toBeEnabled();

    expect(errors).toEqual([]);
  });

  test('钢琴：鼠标按住发声、停止持续输出并锁定播放按钮', async ({ page, isMobile }) => {
    test.skip(isMobile, '只在桌面端跑');
    await countAudioSources(page);

    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    await page.locator('#playBtn').click();
    await expect(page.locator('#playBtn')).toHaveClass(/playing/);
    const oscAfterPlay = await page.evaluate(() => window.__osc);
    expect(oscAfterPlay).toBeGreaterThan(0);

    const key = page.locator('.pk-white').first();
    await key.hover();
    await page.mouse.down();

    await expect(key).toHaveClass(/\bon\b/);
    await expect(page.locator('#pianoDot')).toHaveClass(/\bon\b/);
    await expect(page.locator('#pianoNow')).toContainText('C4');
    await expect(page.locator('#playBtn')).toBeDisabled();
    await expect(page.locator('#playBtn')).not.toHaveClass(/playing/);
    await expect(page.locator('#statusText')).toHaveText('钢琴发声 · 持续输出已暂停');
    await expect(page.locator('#dot')).toHaveClass(/\bon\b/);
    await expect(page.locator('#advisory')).toContainText('正在弹奏钢琴');
    await expect(page.locator('#playBtn')).toHaveAttribute(
      'title',
      '按住琴键期间无法启动持续输出，松开全部琴键后可恢复',
    );
    await expect.poll(() => page.evaluate(() => window.__osc)).toBeGreaterThan(oscAfterPlay);

    await page.mouse.up();
    await expect(key).not.toHaveClass(/\bon\b/);
    await expect(page.locator('#pianoDot')).not.toHaveClass(/\bon\b/);
    await expect(page.locator('#pianoNow')).toHaveText('按下琴键或数字键 1–8 弹奏');
    await expect(page.locator('#playBtn')).toBeEnabled();
    await expect(page.locator('#statusText')).toHaveText('就绪 · 未输出');
    await expect(page.locator('#advisory')).toContainText('建议先把左右声道音量调低');

    expect(errors).toEqual([]);
  });

  test('钢琴：数字键与 Shift 弹奏，松键恢复并同步语言', async ({ page, isMobile }) => {
    test.skip(isMobile, '只在桌面端跑');

    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());

    await page.keyboard.down('Digit1');
    await expect(page.locator('.pk-white').first()).toHaveClass(/\bon\b/);
    await expect(page.locator('#pianoNow')).toContainText('C4');
    await expect(page.locator('#playBtn')).toBeDisabled();
    await page.keyboard.up('Digit1');
    await expect(page.locator('#pianoNow')).toHaveText('按下琴键或数字键 1–8 弹奏');
    await expect(page.locator('#playBtn')).toBeEnabled();

    await page.keyboard.down('Shift');
    await page.keyboard.down('Digit1');
    await expect(page.locator('.pk-black').first()).toHaveClass(/\bon\b/);
    await expect(page.locator('#pianoNow')).toContainText('C♯4');
    await expect(page.locator('#pianoNow')).toContainText('277.18 Hz');

    // 按住琴键时切换语言，状态栏、警告和播放按钮 title 立即变英文
    await page.evaluate(() => document.getElementById('langBtn').click());
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#statusText')).toHaveText('Piano · continuous output paused');
    await expect(page.locator('#advisory')).toContainText('Playing piano:');
    await expect(page.locator('#playBtn')).toHaveAttribute(
      'title',
      'Continuous output is locked while piano keys are held; release all keys to resume',
    );

    await page.keyboard.up('Digit1');
    await page.keyboard.up('Shift');
    await expect(page.locator('#statusText')).toHaveText('Ready · no output');
    await expect(page.locator('#pianoNow')).toHaveText('Press keys or number keys 1–8 to play');
    await expect(page.locator('#playBtn')).toBeEnabled();

    expect(errors).toEqual([]);
  });

  test('移动端：输出控制在最底部，弹琴提示换行不移动钢琴', async ({ page, isMobile }) => {
    test.skip(!isMobile, '仅在移动端 project 运行');

    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    const layout = await page.evaluate(() => {
      const piano = document.getElementById('pianoCard');
      const transport = document.getElementById('transportCard');
      const pianoTop = () => piano.getBoundingClientRect().top + window.scrollY;
      const transportTop = transport.getBoundingClientRect().top + window.scrollY;
      const before = pianoTop();
      document.getElementById('statusText').textContent = '钢琴发声 · 持续输出已暂停';
      document.getElementById('advisory').textContent =
        '正在弹奏钢琴：琴音使用当前波形（选中噪声时改用三角波）和左右声道音量；按住琴键期间不能启动持续输出，松开全部琴键后恢复。';
      return {
        transportTop,
        before,
        after: pianoTop(),
        advisoryHeight: document.getElementById('advisory').getBoundingClientRect().height,
      };
    });

    expect(layout.transportTop, '输出控制应位于钢琴下方').toBeGreaterThan(layout.before);
    expect(layout.advisoryHeight, '长提示应换行显示').toBeGreaterThan(30);
    expect(Math.abs(layout.after - layout.before), '提示换行不应移动钢琴').toBeLessThan(1);

    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });

  test('手动切换语言：立即更新已显示文案、刷新保持并可切回', async ({ page }) => {
    await page.goto(PAGE);

    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('#langBtn')).toHaveText('EN');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBeNull();

    // 先切到白噪声，再切换语言：已显示的波形提示与噪声说明应立刻变英文
    await page.locator('.wave[data-wave="white"]').click();
    await expect(page.locator('#advisory')).toContainText('噪声信号');
    await expect(page.locator('#waveHint')).toContainText('白噪声');

    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('Tone Generator · Offline Stereo Test Tool');
    await expect(page.locator('#langBtn')).toHaveText('中文');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', 'Switch to Chinese');
    await expect(page.locator('h1')).toContainText('Tone Generator');
    await expect(page.locator('#waveHint')).toHaveText('Current: White noise / WHITE');
    await expect(page.locator('#advisory')).toContainText('Currently a noise signal');
    await expect(page.locator('#statusText')).toHaveText('Ready · no output');
    await expect(page.locator('#mute')).toHaveText('Mute');
    await expect(page.locator('#btnHalf')).toContainText('Halve');
    await expect(page.locator('#freqMeta')).toContainText('period');
    await expect(page.locator('#pianoCard h2')).toContainText('MIDI PIANO');
    await expect(page.locator('#pianoNow')).toHaveText('Press keys or number keys 1–8 to play');
    await expect(page.locator('#octaveSelect')).toHaveAttribute('aria-label', 'Select octave x');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('en');

    // 高频警告在切换语言时立即更新
    await page.locator('.wave[data-wave="sine"]').click();
    await page.locator('#freqInput').fill('21000');
    await expect(page.locator('#advisory')).toContainText('above 20 kHz');
    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('#advisory')).toContainText('超过 20 kHz');
    await expect(page.locator('#waveHint')).toContainText('当前：正弦波');
    await expect(page.locator('#pianoNow')).toHaveText('按下琴键或数字键 1–8 弹奏');
    await expect(page.locator('#langBtn')).toHaveText('EN');

    // 切回英文后刷新，手动选择保持
    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#playBtn')).toContainText('Play');
    await expect(page.locator('#advisory')).toContainText('Lower the left and right channel volumes first');
    await expect(page.locator('#langBtn')).toHaveText('中文');

    // 切回中文后刷新，同样保持
    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('#playBtn')).toContainText('开始播放');
    await expect(page.locator('#statusText')).toHaveText('就绪 · 未输出');
    await expect(page.locator('#langBtn')).toHaveText('EN');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('zh');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('#playBtn')).toContainText('开始播放');
    await expect(page.locator('#langBtn')).toHaveText('EN');
  });

  test('深色模式：跟随系统配色切换页面与示波器画布颜色', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(PAGE);

    await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'light dark');
    await expect(page.locator('#scope')).toBeVisible();

    const readColors = () => page.evaluate(() => {
      const body = getComputedStyle(document.body);
      const card = getComputedStyle(document.querySelector('.card'));
      const scope = getComputedStyle(document.getElementById('scope'));
      const pianoKey = getComputedStyle(document.querySelector('.pk-white'));
      const pianoNow = getComputedStyle(document.getElementById('pianoNow'));
      return {
        bodyBg: body.backgroundColor,
        bodyColor: body.color,
        cardBg: card.backgroundColor,
        scopeBg: scope.backgroundColor,
        pianoKeyBg: pianoKey.backgroundColor,
        pianoNowColor: pianoNow.color,
      };
    });
    const cornerPixel = () => page.evaluate(() => {
      const c = document.getElementById('scope');
      if (!c.width || !c.height) return '';
      const g = c.getContext('2d');
      const d = g.getImageData(2, 2, 1, 1).data;
      return [d[0], d[1], d[2]].join(',');
    });

    const light = await readColors();
    await expect.poll(cornerPixel).toBe('255,255,255');

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(async () => (await readColors()).bodyBg).not.toBe(light.bodyBg);
    const dark = await readColors();
    expect(dark.bodyBg).not.toBe(light.bodyBg);
    expect(dark.bodyColor).not.toBe(light.bodyColor);
    expect(dark.cardBg).not.toBe(light.cardBg);
    expect(dark.scopeBg).not.toBe(light.scopeBg);
    expect(dark.pianoKeyBg).not.toBe(light.pianoKeyBg);
    expect(dark.pianoNowColor).not.toBe(light.pianoNowColor);
    // 画布颜色取自 CSS 变量，深色模式下应重绘为深色底
    await expect.poll(cornerPixel).not.toBe('255,255,255');

    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(async () => (await readColors()).bodyBg).toBe(light.bodyBg);
    await expect.poll(cornerPixel).toBe('255,255,255');

    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });
});

test.describe('英文界面（浏览器语言 en-US）', () => {
  test.use({ locale: 'en-US' });

  test('浏览器语言为英文时默认显示英文，360px 不横向溢出', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('Tone Generator · Offline Stereo Test Tool');
    await expect(page.locator('h1')).toContainText('Tone Generator');
    await expect(page.locator('.sub')).toContainText('Pure offline single file');
    await expect(page.locator('#langBtn')).toHaveText('中文');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', 'Switch to Chinese');
    await expect(page.locator('#freqInput')).toHaveAttribute('aria-label', 'Exact frequency input');
    await expect(page.locator('#freqSlider')).toHaveAttribute('aria-label', 'Frequency logarithmic slider');
    await expect(page.locator('#volL')).toHaveAttribute('aria-label', 'Left channel volume');
    await expect(page.locator('#scope')).toHaveAttribute('aria-label', 'Real-time waveform oscilloscope');
    await expect(page.locator('#btnHalf')).toContainText('Halve');
    await expect(page.locator('#btnDouble')).toContainText('Double');
    await expect(page.locator('#btnHalf')).toHaveAttribute('title', 'Halve frequency (key ←)');
    await expect(page.locator('#freqMeta')).toContainText('period 2.27 ms');
    await expect(page.locator('.wave.active .cn')).toHaveText('Sine');
    await expect(page.locator('#waveHint')).toHaveText('Current: Sine / SINE');
    await expect(page.locator('#playBtn')).toContainText('Play');
    await expect(page.locator('#statusText')).toHaveText('Ready · no output');
    await expect(page.locator('#devInfo')).toContainText('Waiting for audio engine');
    await expect(page.locator('#advisory')).toContainText('Lower the left and right channel volumes first (default 30)');
    await expect(page.locator('#mute')).toHaveText('Mute');
    await expect(page.locator('#balText')).toHaveText('Centered');

    // 新增的钢琴区、八度选择与琴键无障碍标签也走英文
    await expect(page.locator('#pianoCard h2')).toContainText('MIDI PIANO');
    await expect(page.locator('#pianoCard .hint')).toContainText('Follows L/R levels');
    await expect(page.locator('#pianoNow')).toHaveText('Press keys or number keys 1–8 to play');
    await expect(page.locator('#octaveSelect')).toHaveAttribute('aria-label', 'Select octave x');
    await expect(page.locator('#pianoBoard')).toHaveAttribute('aria-label', 'Virtual piano keyboard');
    await expect(page.locator('#pianoRange')).toContainText('C4 ~ C5');

    // 波形切换后的提示与噪声说明
    await page.locator('.wave[data-wave="square"]').click();
    await expect(page.locator('#waveHint')).toHaveText('Current: Square / SQUARE');
    await page.locator('.wave[data-wave="white"]').click();
    await expect(page.locator('#waveHint')).toHaveText('Current: White noise / WHITE');
    await expect(page.locator('#advisory')).toContainText('Currently a noise signal');
    await expect(page.locator('#advisory')).toContainText('full bandwidth');

    // 高频与次低频警告
    await page.locator('.wave[data-wave="sine"]').click();
    await page.locator('#freqInput').fill('21000');
    await expect(page.locator('#freqBig')).toHaveText('21,000.00');
    await expect(page.locator('#advisory')).toContainText('above 20 kHz');
    await page.locator('#freqInput').fill('10');
    await expect(page.locator('#advisory')).toContainText('infrasonic');

    // 360px 宽下英文文案不撑破布局
    await page.setViewportSize({ width: 360, height: 800 });
    await expectResponsiveViewport(page);
    await expectNoHorizontalScroll(page);
    await expect(page.locator('#langBtn')).toBeVisible();
    expect(errors).toEqual([]);
  });
});
