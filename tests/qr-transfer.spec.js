// @ts-check
const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const { expectNoHorizontalScroll, expectResponsiveViewport } = require('./utils');

const PAGE = encodeURI('/文本传输器/qr-transfer.html');

const SAMPLE = '测试文本 0123456789\n第二行 emoji 😀🚀 与中文标点。\n<b>按纯文本处理</b>\t尾空格   ';

/** 在页面上下文用内嵌 fflate 解包本次生成的 STORE ZIP，返回每个 PNG 的字节。 */
async function unzipGeneratedPngs(page, zipBuffer) {
  const entries = await page.evaluate((base64) => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const files = fflate.unzipSync(bytes);
    return Object.keys(files)
      .sort()
      .map((name) => {
        const data = files[name];
        let text = '';
        for (let i = 0; i < data.length; i += 0x8000) {
          text += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
        }
        return { name, base64: btoa(text) };
      });
  }, zipBuffer.toString('base64'));
  return entries.map((entry) => ({
    name: entry.name,
    mimeType: 'image/png',
    buffer: Buffer.from(entry.base64, 'base64'),
  }));
}

/** 生成两批二维码并返回 ZIP 字节，断言生成摘要和预览切换都正常。 */
async function generateZip(page) {
  const text = `${SAMPLE}\n${SAMPLE}`;
  await page.locator('#textInput').fill(text);
  await page.locator('#capInput').fill('100');
  await page.locator('#eccInput').selectOption('M');
  await page.locator('#btnGenerate').click();
  await expect(page.locator('#genResult')).toBeVisible();
  await expect(page.locator('#genSummaryMain')).toContainText('已生成 2 张二维码');
  await expect(page.locator('#genSummarySub')).toContainText('每张数据上限 100 字节');

  await page.locator('#btnPreview').click();
  await expect(page.locator('#preview')).toBeVisible();
  await expect(page.locator('#previewCounter')).toContainText('1 / 2');
  await page.locator('#previewCanvas').click();
  await expect(page.locator('#previewCounter')).toContainText('2 / 2');
  await page.keyboard.press('Escape');
  await expect(page.locator('#preview')).toBeHidden();

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnZip').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('qr-codes-2.zip');
  const zipBuffer = fs.readFileSync(await download.path());
  const pngs = await unzipGeneratedPngs(page, zipBuffer);
  expect(pngs.map((item) => item.name)).toEqual(['part-001.png', 'part-002.png']);
  return { text, zipBuffer, pngs };
}

/** 用页面内的 fflate 拼一个最小 DOCX，并只给 refs 列出的 PNG 建立 image 关系。 */
async function makeDocx(page, pngs, refs) {
  const base64 = await page.evaluate(({ items, refNames }) => {
    const files = {
      '[Content_Types].xml': fflate.strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>',
      ),
      'word/document.xml': fflate.strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body></w:body></w:document>',
      ),
    };
    let rels =
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
    items.forEach((item, index) => {
      const binary = atob(item.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      files[`word/media/${item.name}`] = bytes;
      if (refNames.includes(item.name)) {
        rels +=
          `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"` +
          ` Target="media/${item.name}"/>`;
      }
    });
    rels += '</Relationships>';
    files['word/_rels/document.xml.rels'] = fflate.strToU8(rels);
    const zipped = fflate.zipSync(files, { level: 0 });
    let text = '';
    for (let i = 0; i < zipped.length; i += 0x8000) {
      text += String.fromCharCode.apply(null, zipped.subarray(i, i + 0x8000));
    }
    return btoa(text);
  }, { items: pngs.map((item) => ({ name: item.name, base64: item.buffer.toString('base64') })), refNames: refs });
  return {
    name: 'transfer.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(base64, 'base64'),
  };
}

test.describe('文本传输器', () => {
  test('初始状态：默认生成参数、离线资源、许可区和移动端布局', async ({ page }) => {
    const errors = [];
    const requests = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => requests.push(request.url()));

    await page.goto(PAGE);

    await expect(page).toHaveTitle('文本二维码 · 离线传输');
    await expect(page.locator('.ver')).toHaveText(/^v\d+$/);
    await expect(page.locator('h1')).toContainText('文本二维码');
    await expect(page.locator('#tabGen')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#textInput')).toHaveValue('');
    await expect(page.locator('#capInput')).toHaveValue('800');
    await expect(page.locator('#eccInput')).toHaveValue('M');
    await expect(page.locator('#genEstimate')).toContainText('每张 800');
    await expect(page.locator('#genResult')).toBeHidden();
    await expect(page.locator('#genError')).toBeHidden();
    await expect(page.locator('#btnGenerate')).toBeEnabled();
    await expect(page.locator('label[for="textInput"]')).toContainText('要传输的文本');
    await expect(page.locator('label[for="capInput"]')).toContainText('每张最大字节');

    // 许可区默认折叠，展开后有完整的上游许可文本。
    await expect(page.locator('section.licenses')).toBeVisible();
    expect(await page.locator('#third-party-licenses').evaluate((el) => el.open)).toBe(false);
    await page.locator('#third-party-licenses summary').click();
    await expect(page.locator('#third-party-licenses pre')).toContainText('qrcode-generator 2.0.4');
    await expect(page.locator('#third-party-licenses pre')).toContainText('jsQR 1.4.0');
    await expect(page.locator('#third-party-licenses pre')).toContainText('fflate 0.8.4');

    // 页面自身不依赖 CDN、外部字体、外部脚本或统计请求。
    const externalRequests = requests.filter(
      (url) => !url.startsWith('http://127.0.0.1:8080/') && !url.startsWith('data:'),
    );
    expect(externalRequests).toEqual([]);
    await expectResponsiveViewport(page);
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });

  test('生成两张二维码：预览切换、下载 ZIP、上传 ZIP 还原原文', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    const { text, zipBuffer } = await generateZip(page);
    expect(text).toContain('😀🚀');

    await page.locator('#tabRestore').click();
    await expect(page.locator('#viewRestore')).toBeVisible();
    await page.locator('#fileInput').setInputFiles({
      name: 'qr-codes-2.zip',
      mimeType: 'application/zip',
      buffer: zipBuffer,
    });

    await expect(page.locator('#outputWrap')).toBeVisible();
    await expect(page.locator('#textOutput')).toHaveValue(text);
    await expect(page.locator('#restoreMain')).toContainText('还原成功 · 共 2 张');
    await expect(page.locator('#restoreStatus')).not.toHaveClass(/error/);
    expect(errors).toEqual([]);
  });

  test('导入图片：缺张提示、重复计数、补张后还原', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    const { zipBuffer, pngs, text } = await generateZip(page);
    expect(zipBuffer.length).toBeGreaterThan(0);

    await page.locator('#tabRestore').click();
    await page.locator('#fileInput').setInputFiles(pngs[0]);
    await expect(page.locator('#restoreMain')).toContainText('已识别 1 / 2 张');
    await expect(page.locator('#restoreSub')).toContainText('还缺第 2 张');
    await expect(page.locator('#outputWrap')).toBeHidden();
    await expect(page.locator('#btnPick')).toBeEnabled();

    // 同一张重复导入只计数，不改变已有分片。
    await page.locator('#fileInput').setInputFiles(pngs[0]);
    await expect(page.locator('#restoreExtra')).toContainText('重复 1 张');
    await expect(page.locator('#restoreMain')).toContainText('已识别 1 / 2 张');

    await page.locator('#fileInput').setInputFiles(pngs[1]);
    await expect(page.locator('#outputWrap')).toBeVisible();
    await expect(page.locator('#textOutput')).toHaveValue(text);
    await expect(page.locator('#restoreMain')).toContainText('还原成功 · 共 2 张');
    expect(errors).toEqual([]);
  });

  test('报错边界与生成结果失效：空文本、超限容量、修改输入', async ({ page }) => {
    await page.goto(PAGE);

    await page.locator('#btnGenerate').click();
    await expect(page.locator('#genError')).toBeVisible();
    await expect(page.locator('#genError')).toContainText('请先输入要传输的文本');

    await page.locator('#textInput').fill('abc');
    await page.locator('#capInput').fill('2312');
    await page.locator('#btnGenerate').click();
    await expect(page.locator('#genError')).toContainText('每张最多 2311');

    await page.locator('#capInput').fill('0');
    await page.locator('#btnGenerate').click();
    await expect(page.locator('#genError')).toContainText('每张最大字节需为正整数');

    await page.locator('#capInput').fill('100');
    await page.locator('#btnGenerate').click();
    await expect(page.locator('#genResult')).toBeVisible();
    await expect(page.locator('#genError')).toBeHidden();

    // 生成后修改文本，旧结果卡片立即失效。
    await page.locator('#textInput').fill('新文本');
    await expect(page.locator('#genResult')).toBeHidden();
  });

  test('摄像头不可用：给出明确提示并保留图片导入入口', async ({ page }) => {
    await page.addInitScript(() => {
      try {
        Object.defineProperty(Navigator.prototype, 'mediaDevices', {
          get: () => undefined,
          configurable: true,
        });
      } catch (error) {
        // 个别浏览器不能改原型；退而把实例上的 getUserMedia 去掉，页面同样进入不可用分支。
        try {
          if (navigator.mediaDevices) {
            Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
              value: undefined,
              configurable: true,
            });
          }
        } catch (ignored) {
          // 测试仍会读取页面提示，失败时能看到实际文案。
        }
      }
    });
    await page.goto(PAGE);
    await page.locator('#tabRestore').click();

    await page.locator('#btnCamera').click();
    await expect(page.locator('#cameraNote')).toBeVisible();
    await expect(page.locator('#cameraNote')).toContainText('当前环境无法调用摄像头');
    await expect(page.locator('#btnCamera')).toBeEnabled();
    await expect(page.locator('#btnPick')).toBeEnabled();
  });

  test('二进制文件：按文件生成、还原后自动下载并可重新下载', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    const bytes = Buffer.alloc(260);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = (i * 73 + (i % 7) * 19) & 0xff;

    await page.locator('input[name="sendMode"][value="binary"]').check();
    await expect(page.locator('#textWrap')).toBeHidden();
    await expect(page.locator('#binWrap')).toBeVisible();
    await page.locator('#capInput').fill('100');
    await page.locator('#binFileInput').setInputFiles({
      name: 'data-sample.bin',
      mimeType: 'application/octet-stream',
      buffer: bytes,
    });
    await expect(page.locator('#binInfo')).toContainText('data-sample.bin');

    await page.locator('#btnGenerate').click();
    await expect(page.locator('#genResult')).toBeVisible();
    await expect(page.locator('#genSummaryMain')).toContainText('二进制文件');
    await expect(page.locator('#genSummarySub')).toContainText('data-sample.bin');
    await expect(page.locator('#btnGenerate')).toBeEnabled();
    await expect(page.locator('input[name="sendMode"][value="binary"]')).toBeEnabled();

    const zipPromise = page.waitForEvent('download');
    await page.locator('#btnZip').click();
    const zip = await zipPromise;
    expect(zip.suggestedFilename()).toMatch(/^qr-codes-\d+\.zip$/);
    const zipBuffer = fs.readFileSync(await zip.path());

    await page.locator('#tabRestore').click();
    const restoreDownload = page.waitForEvent('download');
    await page.locator('#fileInput').setInputFiles({
      name: 'qr-codes.zip',
      mimeType: 'application/zip',
      buffer: zipBuffer,
    });
    const autoDownload = await restoreDownload;
    expect(autoDownload.suggestedFilename()).toBe('data-sample.bin');
    expect(fs.readFileSync(await autoDownload.path())).toEqual(bytes);

    await expect(page.locator('#binaryOutputWrap')).toBeVisible();
    await expect(page.locator('#textOutputWrap')).toBeHidden();
    await expect(page.locator('#btnCopy')).toBeHidden();
    await expect(page.locator('#binResultName')).toContainText('已还原二进制文件：data-sample.bin');
    await expect(page.locator('#restoreMain')).toContainText('还原成功 · 二进制文件');

    const reDownload = page.waitForEvent('download');
    await page.locator('#btnBinDownload').click();
    const again = await reDownload;
    expect(again.suggestedFilename()).toBe('data-sample.bin');
    expect(fs.readFileSync(await again.path())).toEqual(bytes);
    expect(errors).toEqual([]);
  });

  test('Office 文件还原：只取 image 关系引用的二维码图片', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    const { pngs, text } = await generateZip(page);
    await page.locator('#tabRestore').click();

    // 第二张二维码在包内但没有被 image 关系引用，应被忽略。
    await page.locator('#fileInput').setInputFiles(
      await makeDocx(page, pngs, ['part-001.png']),
    );
    await expect(page.locator('#restoreMain')).toContainText('已识别 1 / 2 张');
    await expect(page.locator('#restoreSub')).toContainText('还缺第 2 张');
    await expect(page.locator('#outputWrap')).toBeHidden();

    await page.locator('#fileInput').setInputFiles(
      await makeDocx(page, pngs, ['part-001.png', 'part-002.png']),
    );
    await expect(page.locator('#outputWrap')).toBeVisible();
    await expect(page.locator('#textOutput')).toHaveValue(text);
    await expect(page.locator('#restoreMain')).toContainText('还原成功 · 共 2 张');
    expect(errors).toEqual([]);
  });

  test('模式切换：切换时清空当前内容，空文件给出提示', async ({ page }) => {
    await page.goto(PAGE);

    await page.locator('#textInput').fill('未发送的文本');
    await page.locator('#btnGenerate').click();
    await expect(page.locator('#genResult')).toBeVisible();

    await page.locator('input[name="sendMode"][value="binary"]').check();
    await expect(page.locator('#textWrap')).toBeHidden();
    await expect(page.locator('#genResult')).toBeHidden();
    await page.locator('#btnGenerate').click();
    await expect(page.locator('#genError')).toContainText('请先选择一个二进制文件');

    await page.locator('input[name="sendMode"][value="text"]').check();
    await expect(page.locator('#textWrap')).toBeVisible();
    await expect(page.locator('#textInput')).toHaveValue('');
  });
});
