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

/** 高熵伪随机字节：与 makeBytes 的结构化数据不同，用于生成接近文件大小的补丁。 */
function makeNoise(size, seed) {
  const bytes = new Uint8Array(size);
  let x = seed >>> 0;
  for (let i = 0; i < size; i += 1) {
    x = (x * 1664525 + 1013904223) >>> 0;
    bytes[i] = x >>> 24;
  }
  return bytes;
}

function sha1(buffer) {
  return crypto.createHash('sha1').update(buffer).digest('hex');
}

/** 解析补丁壳，返回 magic、新文件大小、文件名、内嵌 SHA-1 与 diff 数据。 */
function parsePatch(patch) {
  const magic = patch.subarray(0, 4).toString('latin1');
  const size = patch.readUInt32LE(4);
  const nameLen = patch.readUInt16LE(8);
  const name = patch.subarray(10, 10 + nameLen).toString('utf8');
  let offset = 10 + nameLen;
  const sha1Hex = magic === 'HDX3' ? patch.subarray(offset, offset + 20).toString('hex') : null;
  if (sha1Hex) offset += 20;
  return { magic, size, name, sha1: sha1Hex, diff: patch.subarray(offset) };
}

/** 把 HDX3 降级成 HDX2（去掉 20 字节内嵌 SHA-1）。 */
function toHdx2(patch) {
  const h = parsePatch(patch);
  const name = Buffer.from(h.name, 'utf8');
  const out = Buffer.alloc(10 + name.length + h.diff.length);
  out.write('HDX2', 0, 'latin1');
  out.writeUInt32LE(h.size, 4);
  out.writeUInt16LE(name.length, 8);
  name.copy(out, 10);
  h.diff.copy(out, 10 + name.length);
  return out;
}

/** 再降级成 HDX1（没有文件名、没有校验值）。 */
function toHdx1(patch) {
  const h = parsePatch(patch);
  const out = Buffer.alloc(8 + h.diff.length);
  out.write('HDX1', 0, 'latin1');
  out.writeUInt32LE(h.size, 4);
  h.diff.copy(out, 8);
  return out;
}

/** 选中一个文件，测试里直接给内存字节，不落盘。 */
async function pick(page, selector, name, bytes) {
  await page.locator(selector).setInputFiles({
    name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(bytes),
  });
}

async function setMatchBlockIndex(page, index) {
  await page.locator('#mbRange').evaluate((el, value) => {
    el.value = String(value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, index);
}

/** 生成补丁，返回下载到的补丁字节和浏览器采用的补丁文件名。 */
async function generate(page, oldBytes, newBytes, newName = 'new.bin', oldName = 'old.bin') {
  await pick(page, '#genOld', oldName, oldBytes);
  await pick(page, '#genNew', newName, newBytes);
  await page.locator('#btnGen').click();
  await expect(page.locator('#genOut')).toContainText('补丁生成完成', { timeout: 60_000 });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#genDl').click(),
  ]);
  return { bytes: fs.readFileSync(await download.path()), name: download.suggestedFilename() };
}

/** 应用补丁，返回下载到的新文件字节和浏览器采用的下载文件名。 */
async function apply(page, oldBytes, patchBytes) {
  await pick(page, '#appOld', 'old.bin', oldBytes);
  await pick(page, '#appPatch', 'patch.hdiff', patchBytes);
  await page.locator('#btnApply').click();
  await expect(page.locator('#appOut')).toContainText('合并完成', { timeout: 60_000 });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#appDl').click(),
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

test.describe('差分补丁器', () => {
  test('初始状态：两个区块就绪，移动端不横向溢出', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);

    await expect(page).toHaveTitle('HDiffPatch 差分补丁 · 极低内存版');
    await expect(page.locator('.ver')).toHaveText(/^v\d+$/);
    await expect(page.locator('h1')).toContainText('HDiffPatch 差分补丁');
    await expect(page.locator('#genOut')).toHaveText('结果会显示在这里。');
    await expect(page.locator('#appOut')).toHaveText('结果会显示在这里。');
    await expect(page.locator('#btnGen')).toBeEnabled();
    await expect(page.locator('#btnApply')).toBeEnabled();
    await expect(page.locator('#genDl')).toBeHidden();
    await expect(page.locator('#appDl')).toBeHidden();
    await expect(page.locator('#appExpect')).toHaveValue('');
    await expect(page.locator('#mbVal')).toHaveText('64');
    await expect(page.locator('#mbRange')).toHaveValue('1');
    await expect(page.locator('#mbRange')).toHaveAttribute('aria-valuetext', '64 字节');
    await expect(page.locator('#mbRange')).toBeEnabled();

    await expectResponsiveViewport(page);
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });

  test('匹配块设置：32 与 1024 档生成不同补丁，生成与还原一致', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    const oldBytes = makeBytes(1024 * 1024, 1);
    const newBytes = Buffer.from(oldBytes);
    for (let i = 0; i < 5000; i += 1) newBytes[(i * 977 + 3) % newBytes.length] ^= 0x5a;

    await setMatchBlockIndex(page, 0);
    await expect(page.locator('#mbVal')).toHaveText('32');
    await expect(page.locator('#mbRange')).toHaveAttribute('aria-valuetext', '32 字节');
    const { bytes: smallBlockPatch } = await generate(page, oldBytes, newBytes, 'dense.bin');
    expect(smallBlockPatch.length).toBeLessThan(100 * 1024);

    await setMatchBlockIndex(page, 5);
    await expect(page.locator('#mbVal')).toHaveText('1024');
    await expect(page.locator('#mbRange')).toHaveAttribute('aria-valuetext', '1024 字节');
    const { bytes: largeBlockPatch } = await generate(page, oldBytes, newBytes, 'dense.bin');
    expect(largeBlockPatch.length).toBeGreaterThan(900 * 1024);
    expect(largeBlockPatch.equals(smallBlockPatch)).toBe(false);

    const restored = await apply(page, oldBytes, largeBlockPatch);
    expect(sha1(restored.bytes)).toBe(sha1(Buffer.from(newBytes)));
    await expect(page.locator('#appOut')).toContainText('自动校验通过');
    expect(errors).toEqual([]);
  });

  test('文件框：两列并排，既能点击选择也能拖入', async ({ page }) => {
    await page.goto(PAGE);

    const oldBox = await page.locator('#genOldBox').boundingBox();
    const newBox = await page.locator('#genNewBox').boundingBox();
    expect(oldBox, '旧文件框应可见').not.toBeNull();
    expect(newBox, '新文件框应可见').not.toBeNull();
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
    await expect(page.locator('#genOut')).toContainText('补丁生成完成', { timeout: 60_000 });
    await expect(page.locator('#genOut .pname')).toHaveText('补丁文件名: 版本A.bin.hdiff');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#genDl').click(),
    ]);
    expect(download.suggestedFilename()).toBe('版本A.bin.hdiff');
    const patch = fs.readFileSync(await download.path());
    expect(parsePatch(patch).magic).toBe('HDX3');

    // 应用区同样支持拖入
    await dropFile(page, '#appOldBox', '版本A.bin', oldBytes);
    await dropFile(page, '#appPatchBox', '版本A.bin.hdiff', patch);
    await page.locator('#btnApply').click();
    await expect(page.locator('#appOut')).toContainText('合并完成', { timeout: 60_000 });
    await expect(page.locator('#appOut .fname')).toHaveText('文件名: 版本B.bin');
    await expect(page.locator('#appOut')).toContainText('自动校验通过');
  });

  test('生成补丁再还原：内嵌 SHA-1 自动校验通过，下载字节一致', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);

    const oldBytes = makeBytes(200 * 1024, 3);
    const newBytes = oldBytes.slice();
    for (let i = 100 * 1024; i < 100 * 1024 + 300; i += 1) newBytes[i] ^= 0xff;

    const { bytes: patch, name: patchName } = await generate(page, oldBytes, newBytes);
    expect(patchName).toBe('old.bin.hdiff');
    expect(parsePatch(patch).magic).toBe('HDX3');

    const digest = sha1(Buffer.from(newBytes));
    const parsed = parsePatch(patch);
    expect(parsed.size).toBe(newBytes.length);
    expect(parsed.name).toBe('new.bin');
    expect(parsed.sha1).toBe(digest);
    // 补丁自带校验值后，手动预期框不再自动填充
    await expect(page.locator('#appExpect')).toHaveValue('');

    const restored = await apply(page, oldBytes, patch);
    expect(restored.bytes.length).toBe(newBytes.length);
    expect(sha1(restored.bytes)).toBe(digest);
    await expect(page.locator('#genDigest')).toContainText(digest);
    await expect(page.locator('#restoredDigest')).toHaveText(`还原后 SHA-1: ${digest}`);
    await expect(page.locator('#embeddedDigest')).toHaveText(`补丁内记录的 SHA-1: ${digest}`);
    await expect(page.locator('#appOut')).toContainText('自动校验通过');

    expect(errors).toEqual([]);
  });

  test('大文件还原走 Worker 流式：wasm 保持 16MB，分块输出后 SHA-1 仍一致', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);

    // 5 MB 文件：输出会跨过 Worker 的 4 MB 块，覆盖「分块 Blob + 复合 Blob」路径
    const oldBytes = makeBytes(5 * 1024 * 1024, 101);
    const newBytes = Buffer.from(oldBytes);
    for (let k = 0; k < 600; k += 1) {
      const at = (k * 104729 + 13) % (newBytes.length - 16);
      newBytes[at] ^= 0xff;
      newBytes[at + 7] ^= 0x5a;
    }

    const { bytes: patch } = await generate(page, oldBytes, newBytes, 'big-new.bin');
    const restored = await apply(page, oldBytes, patch);
    const digest = sha1(Buffer.from(newBytes));
    expect(restored.bytes.length).toBe(newBytes.length);
    expect(sha1(restored.bytes)).toBe(digest);

    await expect(page.locator('#appOut')).toContainText('流式还原');
    await expect(page.locator('#appOut')).toContainText('wasm 16 MB');
    await expect(page.locator('#appOut')).toContainText('自动校验通过');
    await expect(page.locator('#restoredDigest')).toHaveText(`还原后 SHA-1: ${digest}`);
    expect(errors).toEqual([]);
  });

  test('密集改动与大补丁：缓存路径下生成、还原仍逐字节一致', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);

    // 1MB 上 5000 处零散改动：生成端新/旧文件的 1~8 字节读会走小块缓存
    const denseOld = makeBytes(1024 * 1024, 121);
    const denseNew = Buffer.from(denseOld);
    for (let i = 0; i < 5000; i += 1) denseNew[(i * 977 + 3) % denseNew.length] ^= 0x5a;

    const { bytes: densePatch } = await generate(page, denseOld, denseNew, 'dense.bin');
    expect(parsePatch(densePatch).sha1).toBe(sha1(Buffer.from(denseNew)));
    const denseRestored = await apply(page, denseOld, densePatch);
    expect(sha1(denseRestored.bytes)).toBe(sha1(Buffer.from(denseNew)));

    // 随机数据生成大补丁：还原端补丁顺序读会走 256KB 预读缓存
    const randomOld = makeNoise(1024 * 1024, 122);
    const randomNew = makeNoise(1024 * 1024, 123);
    const { bytes: bigPatch } = await generate(page, randomOld, randomNew, 'random.bin');
    expect(bigPatch.length).toBeGreaterThan(512 * 1024);
    const randomRestored = await apply(page, randomOld, bigPatch);
    expect(sha1(randomRestored.bytes)).toBe(sha1(Buffer.from(randomNew)));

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

  test('SHA-1 边界长度（56 / 120 字节）与标准实现一致', async ({ page }) => {
    await page.goto(PAGE);

    // 这两个长度在旧的自实现里补零出错（size % 64 = 56），会算出完全不同的值
    for (const size of [56, 120]) {
      const oldBytes = makeBytes(3000, 71);
      const newBytes = makeBytes(size, 72);
      const { bytes: patch } = await generate(page, oldBytes, newBytes, `边${size}.bin`);
      const digest = sha1(Buffer.from(newBytes));
      expect(parsePatch(patch).sha1, `${size} 字节的 SHA-1 应与标准实现一致`).toBe(digest);
      await expect(page.locator('#genDigest')).toContainText(digest);

      const restored = await apply(page, oldBytes, patch);
      expect(sha1(restored.bytes)).toBe(digest);
      await expect(page.locator('#appOut')).toContainText('自动校验通过');
    }
  });

  test('内嵌 SHA-1 被篡改：自动校验失败且不提供下载', async ({ page }) => {
    await page.goto(PAGE);

    const oldBytes = makeBytes(4096, 81);
    const newBytes = makeBytes(4096, 82);
    const { bytes: patch } = await generate(page, oldBytes, newBytes);

    const tampered = Buffer.from(patch);
    const nameLen = tampered.readUInt16LE(8);
    const shaOffset = 10 + nameLen; // HDX3：文件名之后就是 20 字节 SHA-1
    tampered[shaOffset] ^= 0xff;

    await pick(page, '#appOld', 'old.bin', oldBytes);
    await pick(page, '#appPatch', 'tampered.hdiff', tampered);
    await page.locator('#btnApply').click();

    await expect(page.locator('#appOut')).toContainText('自动校验失败', { timeout: 60_000 });
    await expect(page.locator('#appOut')).toContainText('此结果不可信');
    await expect(page.locator('#appDl')).toBeHidden();
  });

  test('旧版 HDX2 补丁仍能还原，手动预期 SHA-1 仍可用', async ({ page }) => {
    await page.goto(PAGE);

    const oldBytes = makeBytes(4096, 31);
    const newBytes = makeBytes(4096, 32);
    const { bytes: patch } = await generate(page, oldBytes, newBytes, '新名字.bin');
    const hdx2 = toHdx2(patch);

    await pick(page, '#appOld', 'old.bin', oldBytes);
    await pick(page, '#appPatch', 'old.hdx2', hdx2);
    await page.locator('#btnApply').click();
    await expect(page.locator('#appOut')).toContainText('合并完成', { timeout: 60_000 });
    // HDX2 没有内嵌校验值，只有手动预期那一行
    await expect(page.locator('#embeddedDigest')).toHaveCount(0);
    await expect(page.locator('#appOut')).not.toContainText('自动校验');
    await expect(page.locator('#appDl')).toBeVisible();

    const digest = sha1(Buffer.from(newBytes));
    await page.locator('#appExpect').fill(digest);
    await page.locator('#btnApply').click();
    await expect(page.locator('#appOut')).toContainText('与手动预期 SHA-1 一致', { timeout: 60_000 });
  });

  test('更早的 HDX1 补丁仍能还原，文件名回退 newfile.bin', async ({ page }) => {
    await page.goto(PAGE);

    const oldBytes = makeBytes(4096, 41);
    const newBytes = makeBytes(4096, 42);
    const { bytes: patch } = await generate(page, oldBytes, newBytes, '随便.bin');

    const restored = await apply(page, oldBytes, toHdx1(patch));
    expect(restored.name).toBe('newfile.bin');
    expect(sha1(restored.bytes)).toBe(sha1(Buffer.from(newBytes)));
    await expect(page.locator('#appOut .fname')).toHaveText('文件名: newfile.bin');
  });

  test('空新文件生成短补丁，还原得到空文件且自动校验通过', async ({ page }) => {
    await page.goto(PAGE);

    const oldBytes = makeBytes(4096, 5);
    const { bytes: patch } = await generate(page, oldBytes, new Uint8Array(0), 'empty.txt');
    const parsed = parsePatch(patch);
    expect(parsed.magic).toBe('HDX3');
    expect(parsed.diff.length).toBe(0);
    expect(patch.length).toBe(10 + Buffer.byteLength('empty.txt') + 20);
    expect(parsed.sha1).toBe(sha1(Buffer.alloc(0)));

    await pick(page, '#appOld', 'old.bin', oldBytes);
    await pick(page, '#appPatch', 'patch.hdiff', patch);
    await page.locator('#btnApply').click();
    await expect(page.locator('#appOut')).toContainText('合并完成', { timeout: 60_000 });
    await expect(page.locator('#appOut')).toContainText('新文件大小 0 B');
    await expect(page.locator('#appOut')).toContainText('自动校验通过');
    await expect(page.locator('#appOut .fname')).toHaveText('文件名: empty.txt');
  });

  test('新文件超过 4 GiB：明确拒绝，不启动生成且按钮保持可用', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);

    // HDX3 的新文件大小只有 4 字节；这里用假 File 覆盖 size，避免真的造 4 GiB 文件
    await page.evaluate(() => {
      window.picked.genOld = { name: 'old.bin', size: 1 };
      window.picked.genNew = { name: 'big.bin', size: 4294967296 };
    });
    await page.locator('#btnGen').click();

    await expect(page.locator('#genOut')).toContainText('新文件超过 4 GiB', { timeout: 5_000 });
    await expect(page.locator('#btnGen')).toBeEnabled();
    await expect(page.locator('#genDl')).toBeHidden();
    await expect(page.locator('#genOldBox')).not.toHaveClass(/locked/);
    expect(errors).toEqual([]);
  });

  test('Worker 不可用时回退兼容模式，补丁仍带内嵌校验', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'Worker', { value: undefined, configurable: true });
    });
    await page.goto(PAGE);
    await setMatchBlockIndex(page, 5);
    await expect(page.locator('#mbVal')).toHaveText('1024');

    const oldBytes = makeBytes(5000, 91);
    const newBytes = makeBytes(5000, 92);
    const { bytes: patch } = await generate(page, oldBytes, newBytes, '兼容.bin');
    await expect(page.locator('#genOut')).toContainText('兼容模式');
    expect(parsePatch(patch).magic).toBe('HDX3');
    expect(parsePatch(patch).sha1).toBe(sha1(Buffer.from(newBytes)));

    const restored = await apply(page, oldBytes, patch);
    expect(sha1(restored.bytes)).toBe(sha1(Buffer.from(newBytes)));
    await expect(page.locator('#appOut')).toContainText('自动校验通过');
  });

  test('不是本工具生成的补丁：给出明确错误且按钮恢复可用', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(PAGE);

    await pick(page, '#appOld', 'old.bin', makeBytes(1024, 1));
    await pick(page, '#appPatch', 'random.bin', makeBytes(64, 2));
    await page.locator('#btnApply').click();

    await expect(page.locator('#appOut')).toContainText('无法识别补丁格式', { timeout: 60_000 });
    await expect(page.locator('#appOut .err')).toBeVisible();
    await expect(page.locator('#btnApply')).toBeEnabled();
    await expect(page.locator('#btnApply')).toHaveText('合并出新文件并自动校验 SHA-1');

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

    await expect(page.locator('#appOut')).toContainText('补丁应用失败', { timeout: 60_000 });
    await expect(page.locator('#appDl')).toBeHidden();
  });

  test('一键校验：生成后可用，还原一遍只比对 SHA-1，不产生下载', async ({ page }) => {
    const errors = [];
    const downloads = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('download', (download) => downloads.push(download));
    await page.goto(PAGE);

    const oldBytes = makeBytes(4096, 61);
    const newBytes = makeBytes(4096, 62);
    await pick(page, '#genOld', 'old.bin', oldBytes);
    await pick(page, '#genNew', 'new.bin', newBytes);
    await page.locator('#btnGen').click();
    await expect(page.locator('#genOut')).toContainText('补丁生成完成', { timeout: 60_000 });

    await expect(page.locator('#genVerifyBox')).toBeVisible();
    await expect(page.locator('#btnVerify')).toBeEnabled();
    await expectNoHorizontalScroll(page);

    await page.locator('#btnVerify').click();
    await expect(page.locator('#verifyOut')).toContainText('一键校验通过', { timeout: 60_000 });
    await expect(page.locator('#verifyOut')).toContainText(sha1(Buffer.from(newBytes)));
    await expect(page.locator('#verifyOut')).toContainText('没有生成文件');
    await expect(page.locator('#verifyNote')).toHaveText('校验通过');
    await expect(page.locator('#btnVerify')).toBeEnabled();
    expect(downloads).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  test('一键校验：空新文件直接通过，不启动 wasm', async ({ page }) => {
    await page.goto(PAGE);

    const oldBytes = makeBytes(4096, 63);
    await pick(page, '#genOld', 'old.bin', oldBytes);
    await pick(page, '#genNew', 'empty.txt', new Uint8Array(0));
    await page.locator('#btnGen').click();
    await expect(page.locator('#genOut')).toContainText('补丁生成完成', { timeout: 60_000 });

    await page.locator('#btnVerify').click();
    await expect(page.locator('#verifyOut')).toContainText('一键校验通过', { timeout: 60_000 });
    await expect(page.locator('#verifyOut')).toContainText('新文件大小 0 B');
    await expect(page.locator('#verifyOut')).toContainText(sha1(Buffer.alloc(0)));
  });

  test('一键校验：文件名清洗为空也能通过（头部偏移按补丁自身解析）', async ({ page }) => {
    await page.goto(PAGE);

    const oldBytes = makeBytes(3072, 64);
    const newBytes = makeBytes(3072, 65);
    await pick(page, '#genOld', 'old.bin', oldBytes);
    await pick(page, '#genNew', '...', newBytes);
    await page.locator('#btnGen').click();
    await expect(page.locator('#genOut')).toContainText('补丁生成完成', { timeout: 60_000 });
    await expect(page.locator('#genOut')).toContainText('newfile.bin');

    await page.locator('#btnVerify').click();
    await expect(page.locator('#verifyOut')).toContainText('一键校验通过', { timeout: 60_000 });
  });

  test('一键校验：旧文件被换掉后校验失败并说明原因', async ({ page }) => {
    await page.goto(PAGE);

    const oldBytes = makeBytes(6144, 66);
    const newBytes = makeBytes(6144, 67);
    await pick(page, '#genOld', 'old.bin', oldBytes);
    await pick(page, '#genNew', 'new.bin', newBytes);
    await page.locator('#btnGen').click();
    await expect(page.locator('#genOut')).toContainText('补丁生成完成', { timeout: 60_000 });

    // 模拟“生成后旧文件被改动”：只换掉校验上下文里的旧文件，补丁仍是原来那份
    await page.evaluate(() => {
      window.genVerifyCtx.old = new File([new Uint8Array(2048)], 'old.bin');
    });
    await page.locator('#btnVerify').click();

    await expect(page.locator('#verifyOut')).toContainText('校验失败', { timeout: 60_000 });
    await expect(page.locator('#verifyNote')).toHaveText('校验失败');
    await expect(page.locator('#btnVerify')).toBeEnabled();
  });

  test('一键校验：换旧文件或新文件后入口消失，不会拿旧补丁继续校验', async ({ page }) => {
    await page.goto(PAGE);

    await pick(page, '#genOld', 'old.bin', makeBytes(2048, 68));
    await pick(page, '#genNew', 'new.bin', makeBytes(2048, 69));
    await page.locator('#btnGen').click();
    await expect(page.locator('#genOut')).toContainText('补丁生成完成', { timeout: 60_000 });
    await expect(page.locator('#genVerifyBox')).toBeVisible();

    await pick(page, '#genNew', 'another.bin', makeBytes(2048, 70));
    await expect(page.locator('#genVerifyBox')).toBeHidden();
    await expect(page.locator('#verifyOut')).toHaveText('');
    expect(await page.evaluate(() => window.genVerifyCtx)).toBeNull();
  });

  test('一键校验：反复点击只在同一块里更新结果', async ({ page }) => {
    await page.goto(PAGE);

    await pick(page, '#genOld', 'old.bin', makeBytes(2048, 71));
    await pick(page, '#genNew', 'new.bin', makeBytes(2048, 72));
    await page.locator('#btnGen').click();
    await expect(page.locator('#genOut')).toContainText('补丁生成完成', { timeout: 60_000 });

    await page.locator('#btnVerify').click();
    await expect(page.locator('#verifyOut')).toContainText('一键校验通过', { timeout: 60_000 });
    await page.locator('#btnVerify').click();
    await expect(page.locator('#verifyOut')).toContainText('一键校验通过', { timeout: 60_000 });

    await expect(page.locator('#genVerifyBox .out')).toHaveCount(1);
  });

  test('一键校验：兼容模式（无 Worker）不显示入口，并说明原因', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'Worker', { value: undefined, configurable: true });
    });
    await page.goto(PAGE);

    const oldBytes = makeBytes(3000, 73);
    await pick(page, '#genOld', 'old.bin', oldBytes);
    await pick(page, '#genNew', 'new.bin', makeBytes(3000, 74));
    await page.locator('#btnGen').click();
    await expect(page.locator('#genOut')).toContainText('不支持一键校验', { timeout: 60_000 });
    await expect(page.locator('#genVerifyBox')).toBeHidden();
  });
});

test.describe('差分补丁器 · 英文界面', () => {
  test.use({ locale: 'en-US' });

  test('默认按浏览器语言显示英文，移动端不横向溢出', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('HDiffPatch Patcher · Ultra-low-memory edition');
    await expect(page.locator('h1')).toContainText('HDiffPatch Patcher');
    await expect(page.locator('.ver')).toHaveText(/^v\d+$/);
    await expect(page.locator('#langBtn')).toHaveText('中文');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', 'Switch to Chinese');
    await expect(page.locator('#genOut')).toHaveText('Results will appear here.');
    await expect(page.locator('#appOut')).toHaveText('Results will appear here.');
    await expect(page.locator('#genOldName')).toHaveText('Click to choose, or drop a file');
    await expect(page.locator('#appPatchName')).toHaveText('Click to choose, or drop a file');
    await expect(page.locator('#genOldBox')).toHaveAttribute('aria-label', 'Old file: click to choose, or drop a file');
    await expect(page.locator('#appExpect')).toHaveAttribute('placeholder', 'Only needed for legacy patches');
    await expect(page.locator('#btnGen')).toHaveText('Create patch and compute new-file SHA-1');
    await expect(page.locator('#btnApply')).toHaveText('Recreate new file and verify SHA-1');
    await expect(page.locator('#btnVerify')).toHaveText('Verify patch');
    await expect(page.locator('#mbRange')).toHaveAttribute('aria-valuetext', '64 bytes');
    await expect(page.locator('h2[data-i18n="licenseHeading"]')).toHaveText('License');
    await expect(page.locator('summary')).toHaveText('Show the full MIT license for HDiffPatch and libdivsufsort');
    await expect(page.locator('#genDl')).toBeHidden();
    await expect(page.locator('#appDl')).toBeHidden();

    await expectResponsiveViewport(page);
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });

  test('英文界面：生成、还原、一键校验与 Worker 错误文案均为英文', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    const oldBytes = makeBytes(4096, 91);
    const newBytes = makeBytes(4096, 92);
    await pick(page, '#genOld', 'old.bin', oldBytes);
    await pick(page, '#genNew', 'new.bin', newBytes);
    await page.locator('#btnGen').click();
    await expect(page.locator('#genOut')).toContainText('Patch generated', { timeout: 60_000 });
    await expect(page.locator('#genOut .pname')).toHaveText('Patch file name: old.bin.hdiff');
    await expect(page.locator('#genDl')).toContainText('Download patch (');
    await expect(page.locator('#genVerifyBox')).toBeVisible();
    await expect(page.locator('#btnVerify')).toHaveText('Verify patch');

    await page.locator('#btnVerify').click();
    await expect(page.locator('#verifyOut')).toContainText('Verification passed', { timeout: 60_000 });
    await expect(page.locator('#verifyOut')).toContainText('no file was created');
    await expect(page.locator('#verifyNote')).toHaveText('Verification passed');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#genDl').click(),
    ]);
    const patch = fs.readFileSync(await download.path());

    // 用错误的旧文件触发 Worker 错误：错误码由主线程按当前语言渲染
    await pick(page, '#appOld', 'wrong.bin', makeBytes(1024, 93));
    await pick(page, '#appPatch', 'patch.hdiff', patch);
    await page.locator('#btnApply').click();
    await expect(page.locator('#appOut')).toContainText('Patch application failed', { timeout: 60_000 });
    await expect(page.locator('#appOut .err')).toBeVisible();
    await expect(page.locator('#btnApply')).toBeEnabled();
    await expect(page.locator('#appDl')).toBeHidden();

    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });
});

test.describe('差分补丁器 · 语言切换与深色模式', () => {
  test('页头按钮切到英文并写入 localStorage，刷新后保持，再切回中文', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('#langBtn')).toHaveText('EN');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', '切换到英文');
    await expect(page.locator('#genOut')).toHaveText('结果会显示在这里。');

    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('HDiffPatch Patcher · Ultra-low-memory edition');
    await expect(page.locator('#langBtn')).toHaveText('中文');
    await expect(page.locator('#langBtn')).toHaveAttribute('aria-label', 'Switch to Chinese');
    await expect(page.locator('#genOut')).toHaveText('Results will appear here.');
    await expect(page.locator('#btnGen')).toHaveText('Create patch and compute new-file SHA-1');
    await expect(page.locator('#mbRange')).toHaveAttribute('aria-valuetext', '64 bytes');
    await expect(page.locator('#genOldName')).toHaveText('Click to choose, or drop a file');
    await expect(page.locator('#appExpect')).toHaveAttribute('placeholder', 'Only needed for legacy patches');
    await expect(page.locator('h2[data-i18n="licenseHeading"]')).toHaveText('License');
    await expect(page.locator('summary')).toHaveText('Show the full MIT license for HDiffPatch and libdivsufsort');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('en');
    await expectNoHorizontalScroll(page);

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#genOut')).toHaveText('Results will appear here.');
    await expect(page.locator('#langBtn')).toHaveText('中文');
    await expect(page.locator('#appExpect')).toHaveAttribute('placeholder', 'Only needed for legacy patches');

    await page.locator('#langBtn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page).toHaveTitle('HDiffPatch 差分补丁 · 极低内存版');
    await expect(page.locator('#langBtn')).toHaveText('EN');
    await expect(page.locator('#genOut')).toHaveText('结果会显示在这里。');
    await expect(page.locator('h2[data-i18n="licenseHeading"]')).toHaveText('许可证');
    expect(await page.evaluate(() => localStorage.getItem('hellohtml-lang'))).toBe('zh');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('#mbRange')).toHaveAttribute('aria-valuetext', '64 字节');
    expect(errors).toEqual([]);
  });

  test('切换语言：已显示的生成结果、下载链接与校验入口立刻更新，不重新生成', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(PAGE);

    const oldBytes = makeBytes(2048, 71);
    const newBytes = makeBytes(2048, 72);
    await pick(page, '#genOld', 'old.bin', oldBytes);
    await pick(page, '#genNew', 'new.bin', newBytes);
    await page.locator('#btnGen').click();
    await expect(page.locator('#genOut')).toContainText('补丁生成完成', { timeout: 60_000 });
    await expect(page.locator('#genVerifyBox')).toBeVisible();
    const hrefBefore = await page.locator('#genDl').getAttribute('href');
    await expect(page.locator('#genDigest')).toContainText('新文件 SHA-1: ');

    await page.locator('#langBtn').click();
    await expect(page.locator('#genOut')).toContainText('Patch generated');
    await expect(page.locator('#genOut .pname')).toHaveText('Patch file name: old.bin.hdiff');
    await expect(page.locator('#genDigest')).toContainText('New-file SHA-1: ');
    await expect(page.locator('#genDl')).toContainText('Download patch (');
    await expect(page.locator('#verifyNote')).toHaveText('Restore once; compare SHA-1 only');
    await expect(page.locator('#verifyOut')).toContainText('Click the button to fully restore this patch');
    await expect(page.locator('#btnVerify')).toHaveText('Verify patch');
    expect(await page.locator('#genDl').getAttribute('href')).toBe(hrefBefore);

    await page.locator('#langBtn').click();
    await expect(page.locator('#genOut')).toContainText('补丁生成完成');
    await expect(page.locator('#verifyNote')).toHaveText('还原一遍，只算 SHA-1');
    await expect(page.locator('#genDl')).toContainText('下载补丁 (');
    expect(errors).toEqual([]);
  });

  test('深色模式：跟随系统 prefers-color-scheme，页面背景与控件颜色随之切换', async ({ page }) => {
    await page.goto(PAGE);

    const meta = await page.locator('meta[name="color-scheme"]').getAttribute('content');
    expect(meta).toContain('light');
    expect(meta).toContain('dark');

    await page.emulateMedia({ colorScheme: 'light' });
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe('rgb(255, 255, 255)');
    const light = await page.evaluate(() => {
      const body = getComputedStyle(document.body);
      return {
        bodyBg: body.backgroundColor,
        bodyColor: body.color,
        pickerBg: getComputedStyle(document.querySelector('.picker')).backgroundColor,
        outBg: getComputedStyle(document.querySelector('.out')).backgroundColor,
      };
    });

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .not.toBe(light.bodyBg);
    const dark = await page.evaluate(() => {
      const body = getComputedStyle(document.body);
      return {
        bodyBg: body.backgroundColor,
        bodyColor: body.color,
        pickerBg: getComputedStyle(document.querySelector('.picker')).backgroundColor,
        outBg: getComputedStyle(document.querySelector('.out')).backgroundColor,
        darkMatches: matchMedia('(prefers-color-scheme: dark)').matches,
      };
    });
    expect(dark.darkMatches).toBe(true);
    expect(dark.bodyColor).not.toBe(light.bodyColor);
    expect(dark.pickerBg).not.toBe(light.pickerBg);
    expect(dark.outBg).not.toBe(light.outBg);
    await expectNoHorizontalScroll(page);
  });
});
