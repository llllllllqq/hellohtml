# 差分补丁器 · HDiffPatch Ultralow Patch

纯前端的差分补丁工具：选一个旧文件和新文件，生成只记录差别的补丁；把补丁和旧文件交给别人，就能还原出新文件。全部计算在浏览器里完成，文件不会上传。

页面是单文件 [hdiffpatch-ultralow.html](hdiffpatch-ultralow.html)（含内联的 WebAssembly 模块和 Worker），双击用 `file://` 打开即可使用，零依赖、离线可用、不加载任何 CDN 资源。差分与合并算法内置 [HDiffPatch](https://github.com/sisong/HDiffPatch) 5.1.3，许可证见文末。界面支持简体中文 / English 两套文案并自动跟随系统深色模式，详见下文「界面语言与深色模式」。

## 功能

- **简体中文 / English 双语界面**：默认按浏览器语言（`navigator.languages[0] || navigator.language`，以 `zh` 开头显示简体中文，其他或取不到显示英文）；页头 `#langBtn` 中文界面显示 `EN`、英文界面显示 `中文`，点击切换并写入 `localStorage` 的 `hellohtml-lang`，刷新后保持；`<html lang>` 与 `document.title` 同步更新
- **自动深色模式**：`<meta name="color-scheme" content="light dark">` + CSS 变量 + `@media (prefers-color-scheme: dark)`，跟随系统自动切换，不提供手动主题开关
- **生成补丁（Worker 流式）**：选旧文件 + 新文件 → 生成补丁；读取和 SHA-1 计算都在 Worker 里按 1 MB 分块完成，主线程不再把整份新文件载进内存；补丁下载名自动是「旧文件名 + `.hdiff`」（`game_v1.bin` → `game_v1.bin.hdiff`）
- **匹配块大小可调**：生成前可选 32 / 64 / 128 / 256 / 512 / 1024 B（默认 64，沿用原行为）。小块匹配更细、补丁通常更小，但更慢、更耗内存；大块更快、更省内存，但补丁可能更大，密集小改动建议 64 或更小。该参数只影响生成，不写入补丁，还原端不使用；页面与 Worker 都会把非法值回退到 64
- **补丁自带校验值**：生成时把新文件 SHA-1（20 字节二进制）写进补丁；还原后自动重算比对，一致显示「✓ 自动校验通过」，不一致明确告警且**不提供下载链接**
- **一键校验**：生成完成后多出「一键校验补丁」按钮，用当前旧文件把刚生成的补丁在 Worker 里完整还原一遍，只算 SHA-1、**不生成文件也不下载**；不用等对方收到补丁，就能先确认「这份补丁 + 这台机器上的旧文件」能还原出生成时的结果
- **两列文件框**：旧文件 / 新文件（应用区是旧文件 / 补丁）并排两列，点一下打开选择框，也可以直接把文件拖进对应的框
- **应用补丁**：选旧文件 + 补丁 → 还原新文件；`HDX3` 自动校验，`HDX1` / `HDX2` 旧补丁仍可还原、可手填「预期 SHA-1」比对
- **还原时带回文件名**：生成时把新文件名写进补丁（中文也可以），还原时清洗后还原成原名
- **生成端极低内存**：wasm 只做算法工作区（16 MB 起步），200 MB 文件的 wasm 峰值约 47 MB，主线程 JS 堆约 3 MB；补丁字节不再走「chunks → raw → 克隆 → wrap」4 份，Worker 预留外壳头、diff 直接写最终 buffer 并 transfer，峰值 2 份（chunks + 最终 buffer），稳定后只剩 1 份 Blob
- **还原端同样流式**：旧文件、补丁通过 wasm 导入回调按需读取，新文件由 `hd_write_new` 顺序交给 Worker，攒成 4 MB 一块的小 Blob 后拼成复合 Blob；wasm 只留 16 MB 工作区（旧文件整份或按 step 缓存），主线程只拿一个 Blob 句柄。200 MB 新文件的还原峰值约「新文件大小 + 16 MB」，不再需要「旧文件 + 补丁 + 新文件 + 32 MB」同时驻留
- **本工具专用补丁格式**：`HDX3` / `HDX2` / `HDX1` 三代，还原端全部兼容
- **生成期间文件框和匹配块锁定**：开始生成后两个文件框暂时不能点选/拖入，匹配块滑杆也不能调整；结果按启动时捕获的文件名和匹配块档位生成，避免生成到一半中途变化
- **超限明确报错**：新文件超过 4 GiB 时直接提示，不生成大小字段被截断的坏补丁（`HDX3` 只存 4 字节新文件大小）
- **Worker 不可用时自动兜底**：回退主线程生成（兼容模式），补丁仍带内嵌校验值

两个区块各自独立：只生成、只应用都能用；换文件、重复生成都不会互相干扰。

## 用法

1. 双击打开 `hdiffpatch-ultralow.html`
2. 生成：把旧文件和新文件分别**点选或拖入**两个框；需要时先调整「匹配块大小 matchBlock」（默认 64 B），再点「生成补丁并计算新文件 SHA-1」，完成后出现「下载补丁」链接，补丁名是 `<旧文件名>.hdiff`
3. 自检（可选）：生成结果下方点「一键校验补丁」，会用同一个旧文件把补丁还原一遍并显示「✓ 一键校验通过 / ✗ 一键校验失败」；这一步只算 SHA-1，不产生新文件，也不占用额外下载
4. 应用：在「2. 应用补丁」里选同一份旧文件和补丁，点「合并出新文件并自动校验 SHA-1」；`HDX3` 补丁会直接显示自动校验结果，通过才出现「下载新文件」
5. 旧版 `HDX1` / `HDX2` 补丁没有内嵌校验值，需要手动把生成时的 SHA-1 粘到「预期」框里再比对

没有快捷键；匹配块大小只影响生成，刷新页面后回到默认 64 B。除界面语言偏好外，文件、补丁、匹配块和结果都在内存里，刷新即清空；语言偏好存在 `localStorage` 的 `hellohtml-lang`。

## 界面语言与深色模式

### 界面语言

- **默认语言**：读取 `navigator.languages[0] || navigator.language`，首项以 `zh` 开头（`zh-CN`、`zh-TW`、`zh-HK` 等）显示简体中文，其他语言或取不到时显示英文；没有记录时不主动写存储
- **切换与记忆**：页头 `#langBtn` 在中文界面显示 `EN`、英文界面显示 `中文`，`aria-label` 随语言变化；点击立即切换并把 `zh` / `en` 写入 `localStorage` 的 `hellohtml-lang`（读写包 `try/catch`），刷新后保持
- **随语言更新的内容**：`<html lang>`（`zh-CN` / `en`）、`document.title`、标题 / 说明 / 区块标题、文件框标签与提示、`aria-label` / `placeholder`、匹配块说明与 `aria-valuetext`、按钮和下载链接、生成 / 还原状态与进度、兼容模式提示、错误消息、一键校验结果、许可证区标题
- **动态文案**：静态节点用 `data-i18n` 键；动态文案（状态、进度、错误、结果）保存在 `genState` / `appState` / `verifyState` 里，切换语言时按当前语言重渲染已显示的内容，不重跑算法、不重新生成补丁
- **Worker 消息**：Worker 只回传错误码（如 `err.applyFailed`、`err.diffFailed`）和原始 `detail`，主线程按当前界面语言渲染；`detail` 只在没有对应错误码时作为兜底显示。主线程与 Worker 的错误协议字段是 `cmd` / `code` / `detail`，改 Worker 时要同步页面内嵌的 `WORKER_SRC`（见 [wasm-build/README.md](wasm-build/README.md)）
- **不翻译的内容**：补丁格式常量（`HDX3` / `HDX2` / `HDX1`）、下载文件名的既有生成规则（旧文件名 + `.hdiff`、补丁内文件名、`newfile.bin` / `patch.hdiff`）、用户输入的文件名、`class="ver"` 版本标记、HDiffPatch / libdivsufsort 的许可证正文（许可证区标题和说明会翻译）、`matchBlock` 参数名与字节单位等格式 / 技术标识
- **存储限制**：`file://` 下部分浏览器会禁用或隔离 `localStorage`，此时语言选择不持久，刷新后回退到浏览器语言；存储读写失败不影响页面其它功能

### 深色模式

- `<meta name="color-scheme" content="light dark">`；所有界面颜色走 CSS 变量，深色覆盖写在 `@media (prefers-color-scheme: dark)`，跟随系统自动切换，不提供手动主题开关
- 覆盖范围：页面背景 / 文字、区块标题分隔线、文件框（默认 / 悬停与聚焦 / 拖入 `over` / 已选 `filled` / 锁定）、提示与说明文字、结果区、按钮与禁用态、进度文字、下载链接、错误 / 成功文案、一键校验结果、许可证折叠区、滚动条和焦点框
- 本页没有 Canvas、二维码或图片预览，不涉及反色；许可证正文随主题切换文字 / 背景色，不做颜色反转
- 不支持 `prefers-color-scheme` 的旧浏览器显示浅色主题；`color-scheme: light dark` 只影响原生控件配色，不支持时页面仍可用

## 补丁格式

本工具专用，共三代，还原端全部兼容：

```
"HDX3" (4B) + newSize (4B 小端) + nameLen (2B 小端) + 文件名 (UTF-8) + 新文件 SHA-1 (20B 二进制) + HDiffPatch HDIFFSF20 diff
"HDX2" (4B) + newSize (4B 小端) + nameLen (2B 小端) + 文件名 (UTF-8) + diff
"HDX1" (4B) + newSize (4B 小端) + diff
```

- 本版生成 `HDX3`，比 `HDX2` 只多 20 字节；内嵌的是**新文件**的 SHA-1，还原端重算后自动比对
- 外壳是自己加的：HDiffPatch 的流式 diff 不记录新文件大小，应用端需要提前知道输出大小才能分配内存；文件名和校验值也只能靠这层外壳带过去
- 外壳之后是 HDiffPatch 的原始流式 diff 数据，**与官方 CLI、bsdiff、zstd `--patch-from` 都不通用**（zstd 低内存版和 HDiffPatch 低内存版用的是各自的 `ZS1!` / `HDP1` 外壳，也互不通）
- 兼容性：`HDX1`（v1.14.0 及更早，无文件名、无校验）和 `HDX2`（v1.15.0 ~ v1.16.0，有文件名、无校验）仍能还原；反过来，旧页面打不开 `HDX3`，会提示「无法识别补丁格式」，还原方需要升级到本版或更新

## SHA-1 校验怎么做的

- 生成端：Worker 里用自实现的增量 SHA-1 边读边算（1 MB 一块），不把整份新文件载入内存；`update` 按整 64 字节块直接处理，只有尾部不足一块时才拷进缓冲，避免逐字节复制；输出与 Web Crypto 完全一致（单测覆盖 0~200 字节全部长度 + 1 MB / 5 MB 随机数据，包括 56 / 120 这类补零边界）
- 还原端：Worker 在 `hd_write_new` 里随输出块增量计算 SHA-1（不再整份载入主线程），与补丁里的 20 字节比对；兼容模式回退主线程时才用 `crypto.subtle.digest`
- 一键校验：点按钮后重新解析补丁头，用同一个旧文件在 Worker 里走一遍 `verifyOnly` 还原；Worker 只回报 SHA-1，不攒输出块、不回传 Blob，所以校验的峰值内存就是 wasm 的 16 MB + 补丁本身。空新文件（补丁声明 0 字节）直接和空文件 SHA-1 比对，不启动 wasm
- 一致 →「✓ 自动校验通过」/「✓ 一键校验通过」；不一致 → 明确告警、**不给出下载链接**，避免把错误结果当成品
- 它只证明「补丁 + 旧文件得到的结果 = 生成者当时看到的结果」，**不证明补丁来源可信**：制作者可以同时改 diff 和哈希。这层校验防的是损坏和旧文件不匹配，不是恶意补丁
- 一键校验也不能替代 SHA-1 自身的正确性测试：它和还原端共用同一份 SHA-1 实现，如果实现本身一致地算错，两边会一起「通过」；56 / 120 字节的边界用例仍要保留

## 文件名清洗

补丁会在人与人之间传递，文件名来自**补丁的生产者**，不能直接当本地文件名用。生成时清洗一次写进补丁，还原时再清洗一次（防篡改）。

规则按顺序执行：

| 步骤 | 规则 | 例子 |
| --- | --- | --- |
| 1 | 只取最后一段，`/` 和 `\` 之前的内容全丢掉 | `../../etc/passwd` → `passwd` |
| 2 | 删除控制字符 `U+0000–U+001F`、`U+007F` | `a\nb.txt` → `ab.txt` |
| 3 | 删除双向排版控制符 `U+202A–U+202E`、`U+2066–U+2069`，防 `invoice (RLO) gnp.exe` 这种视觉伪装 | `invoice\u202Egnp.exe` → `invoicegnp.exe` |
| 4 | Windows 非法字符 `<>:"\|?*` 换成 `_` | `a:b?.txt` → `a_b_.txt` |
| 5 | 去掉开头的点 / 空格、结尾的点和空格，防隐藏文件、防 Windows 静默截断 | `.hidden` → `hidden` |
| 6 | Windows 保留设备名前面加 `_`：`CON`、`PRN`、`AUX`、`NUL`、`COM1–9`、`LPT1–9`（带扩展名也算） | `CON` → `_CON` |
| 7 | 按 UTF-8 字节数限制在 180 字节内，保留扩展名，按字符边界截断，不切坏中文 | 300 个 `x` + `.txt` → 176 个 `x` + `.txt` |
| 8 | 清洗后为空 → 不写名字，还原时回退 `newfile.bin` | `"   "` → 空 |

这些规则只保证「名字安全、不会骗过文件管理器」，**不保证文件内容可信**：名字再干净，内容对不对仍然靠 SHA-1 比对。

## 实现说明

以下是这个版本从零到能用的完整记录，包含关键参数、踩过的坑和实测数据。

### 页面骨架

两个区块共用一套样式和工具函数：

- 读文件用 `file.arrayBuffer()`，老浏览器回退 `FileReader`；Worker 里用 `FileReaderSync` 按块读
- SHA-1 有两条路：Worker 里用自实现的增量 SHA-1（分块读文件，不整份载入），兼容模式回退主线程时用 `crypto.subtle.digest('SHA-1', bytes)`。两条路的输出必须一致，测试里对边界长度与随机数据做过对照；`file://` 下 Chrome 把页面当作安全上下文，Web Crypto 实测可用
- 下载用 `Blob` + `URL.createObjectURL` + `<a download>`，换文件时 `revokeObjectURL` 回收上一个 URL
- 结果区用 `textContent` / `createElement` 拼装，不把用户输入拼进 `innerHTML`
- 文案统一走 `I18N` 词典的 `t()`：静态节点用 `data-i18n` / `data-i18n-html` / `data-i18n-aria` / `data-i18n-placeholder`，动态的状态、进度、错误和结果保存到 `genState` / `appState` / `verifyState`，切换语言时只按当前语言重渲染 DOM，不重跑生成 / 还原算法
- Worker 的错误只回传错误码（`err.badHeadroom` / `err.diffFailed` / `err.invalidFile` / `err.applyFailed` / `err.sizeMismatch` 等，字符串与页面词典 key 一致）和原始 `detail`；主线程按当前语言渲染，`detail` 只用于未识别的异常。改 Worker 报错时要同步 `wasm-build/worker-src.js` 与页面里的 `WORKER_SRC`

### 生成端与还原端：Worker 流式读取

- 生成时把两个 `File` 交给 Worker；SHA-1 用 `FileReaderSync` 按 1 MB 分块读，diff 阶段由 wasm 读回调按需取块，不把整份文件搬进主线程
- 匹配块大小通过 Worker 的 `gen.mb` 传给 `hd_diff_jsstream`（HDiffPatch 的 `kMatchBlockSize`）；页面滑杆用序号映射到六个档位，页面和 Worker 都校验，非法值回退到 64；还原端不读取
- 补丁 diff 仍走 wasm 的 JS 回调流（`hd_read_new` / `hd_read_old` / `hd_write_diff` / `hd_read_diff` 四个导入函数），wasm 工作区 16 MB 起步
- Worker 源内联成字符串、用 Blob URL 创建，页面还是单文件；wasm 的 Base64 只在主脚本存一份，创建 Worker 时用占位符注入，避免约 68 KB 存两遍
- `hd_diff_jsstream` 现在检查返回值：差分失败（读回调失败、内存不足等）立即报错，不再拿半截 `diffWrites` 拼一个“生成完成”的坏补丁
- **补丁字节只保留 2 份**：主线程先算好外壳头长度 `headroom = 10 + 文件名 UTF-8 长度 + 20`，Worker 分配 `headroom + total`，把 `diffWrites` 直接落到 `headroom + pos`，不再先拼 `raw`；收尾 `postMessage(..., [out.buffer])` 把所有权转移给主线程，不产生结构化克隆的第三份；主线程只调用 `fillShell()` 写外壳头，不再 `wrapPatch` 整份复制。峰值是「chunks + 最终 buffer」2 份，转移后主线程是「buffer + Blob」2 份，稳定后只剩 1 份 Blob
- 兼容模式（`makePatch`）同样预留 `headroom`，chunks 直接落到最终 buffer，省掉 `raw` 和 `wrapPatch` 两次复制；空新文件也返回 `headroom` 大小的 buffer，由主线程填外壳头
- 生成开始后锁定两个生成文件框（点击、键盘、拖入都忽略）和匹配块滑杆，`finishGen` 使用点击时捕获的 `oldF` / `newF`，中途换文件不会影响补丁内容和命名
- Worker 不可用（个别浏览器对 `file://` 下的 Blob Worker 有限制）时自动回退主线程生成，补丁仍带内嵌 SHA-1，页面标注「兼容模式」
- 代价：常规路径文件至少读两遍（SHA-1 一遍、diff 一遍）；密集小改动时读缓存会额外读少量 64 KB 块。此前 200 MB 实测约 7.5 s；整份载入方案约 1.5 s

### 核心思路：把 HDiffPatch 的流回调换成 wasm 导入函数

HDiffPatch 的流式接口（`hpatch_TStreamInput` / `hpatch_TStreamOutput`）本质是「一个带读/写函数指针的结构体」。常规做法是把整个旧文件、新文件都放进 wasm 线性内存，再让 C 代码直接读——文件多大，内存就至少多大。

这个版本换了个做法：**把读/写函数指针指向 wasm 的导入函数（imported function）**，由 JS 提供数据。

```c
__attribute__((import_module("env"), import_name("hd_read_old")))
extern hpatch_BOOL js_read_old(hpatch_StreamPos_t pos, unsigned char* dst, hpatch_StreamPos_t len);
```

再把 `js_read_old` 的地址赋给 `hpatch_TStreamInput.read`。这样 wasm 里只留算法工作区（16 MB 起步），旧文件和新文件都还躺在 JS 的 `Uint8Array` 里，需要哪块读哪块。

已验证 clang 能正确生成 wasm import：解析 wasm 的 import section 能看到 5 个导入函数，模块名都是 `env`。

### JS 回调（本 wasm 实际导入 5 个）

| 回调 | 用途 |
| --- | --- |
| `hd_read_new` | 生成端：按 `pos/len` 从 JS 读取新文件；密集小读会走 64 KB 块缓存 |
| `hd_read_old` | 生成端和还原端：按 `pos/len` 读旧文件；生成端小读同样有缓存，还原端随机读先由 HDiffPatch 做整份 / step 缓存 |
| `hd_write_diff` | 生成端：把补丁块写到 JS 侧的收集数组 |
| `hd_read_diff` | 生成端回读（当前 5.1.3 的实测场景未触发，仍保留按字节覆盖实现）；还原端：顺序读补丁文件 |
| `hd_write_new` | 还原端：把新文件按顺序写回 JS，Worker 攒块成 Blob |

读回调都要做边界检查：`pos + len > bytes.length` 直接返回 0（失败），不能读越界。

### 关键坑：HDiffPatch 会回退改写补丁头部

HDiffPatch 写补丁时不是一路往后追加，它会**回头改已经写过的位置**。实测 21 MB 文件的写块序列：

```
[0,11] [11,4] [15,4] [19,1] [20,1] [21,2] [23,1] [24,4042] [23,1]
```

最后一块 `[23,1]` 落在 `[24,4042]` 前面。JS 侧的读取缓冲必须**按字节覆盖**（后写覆盖先写），第一次实现用「累加已命中字节数」的朴素逻辑，结果读出 4067 字节而实际请求 4066 字节，解析直接失败。

当前实现是：每次写入记下 `{pos, data}`，回读时先按块填到一个临时数组，同时用另一个「已填充」标记数组记录哪些字节有了；只要有一个字节没被覆盖就返回失败，而不是返回部分数据。

### 还原端：流式 patch

生成端只用到 diff 流，还原端才是难点：HDiffPatch 的 patch 需要**随机读旧文件**，而且补丁本身也要顺序读。现在新增第 5 个导入 `hd_write_new` 和导出 `hd_patch_jsstream(oldSize, patchSize, newSize, cacheBytes)`，把三端都接成流：

- 旧文件：`hpatch_TStreamInput.read = js_read_old`，按 cover 随机读
- 补丁：`hpatch_TStreamInput.read = js_read_patch`（`hpatch_TStreamInput` 和 `hpatch_TStreamOutput` 的 read 函数指针类型不同，必须单独包一层；之前调试失败就是这里只包了 `TStreamOutput` 版本）
- 新文件：`hpatch_TStreamOutput.write = js_write_new`，顺序写回 JS

**随机读的代价用 HDiffPatch 自带的旧数据缓存抹平**：`patch_onDiffInfo` 现在给 patch 分配 4 MB ~ 12 MB 的缓存（按旧文件大小自适应，旧文件 < 约 11.9 MB 时整份缓存）。小文件一次 `FileReaderSync` 读完整份旧文件；大文件走 `_patch_step_cache_old`，按 256 KB 的 step 缓存该段需要的旧数据，内部读块被限制在 `kMinSkipSpaceLen>>1`（约 128 KB）。20 MB 旧文件只改少量字节时，实测旧文件读取 200 次、单次最大约 131 KB，总读取量仍是一遍旧文件；不会退化成「每个 cover 一次同步读」。

**输出分块**：`hd_write_new` 每次写进 4 MB 的 JS 块，块满就 `new Blob([chunk])` 并丢掉 chunk；全部写完后 `new Blob(parts)` 拼成复合 Blob。Chromium / WebKit 的复合 Blob 只引用各分块的 blob 句柄，不会再把整份新文件复制一遍；Worker 只 postMessage 这个 Blob，主线程拿到的是一个句柄，不需要再分配「新文件大小」的内存。

**SHA-1 在 Worker 里随输出流式计算**：每写一块就 `SHA1.update()`，补丁应用完成时直接拿到摘要，与补丁里内嵌的 20 字节比对；主线程不再需要先拿完整 `Uint8Array` 再走 Web Crypto。

**主线程只读补丁头**：正常路径主线程只读补丁前 256 字节解析外壳，然后把两个 `File` 和头信息交给 Worker；连 wasm 实例都不在主线程创建（以前 `getHd()` 会在主线程留一个 16 MB 起步的常驻实例）。只有 Worker 不可用时才回退到内存版 `hd_patch_stream`（兼容模式）。

### 读回调实测与性能取舍

用真实 wasm + `worker-src.js`、假 `File` / `FileReaderSync` 在 Node 里统计同步读调用次数。以下是经过同行评审建议核对后的实测数据（不是浏览器墙钟时间，Playwright 只验证功能）：

| 场景 | 生成端新文件读次数 | 生成端旧文件读次数 | 还原端补丁读次数 |
| --- | ---: | ---: | ---: |
| 1 MB，改 5000 处 | 4301 → 55 | 539 → 316 | 2 → 1 |
| 5 MB，改 600 处 | 627 → 135 | 36 → 36 | 2 → 1 |
| 20 MB，改 200 处 | 300 → 300 | 126 → 126 | 1 → 1 |
| 5 MB 随机数据，生成 5.24 MB 补丁 | 37 → 37 | 10 → 10 | 123 → 21 |

据此做的取舍：

- 生成端旧/新文件：只缓存 ≤4 KB 的小读；连续出现 32 个相距 ≤64 KB 的小读后才激活，避免大文件上稀疏的几字节读被放大成整块读取。每个文件保留 4 个 64 KB 对齐块（LRU，最多 256 KB）；大读和孤立小读仍直读。
- 还原端补丁：顺序读使用 256 KB 预读缓存；5.24 MB 随机补丁的同步读从 123 次降到 21 次。还原端旧文件不另加 JS 缓存：HDiffPatch 自己在 wasm 里已有 4–12 MB 缓存（20 MB 用例 200 次、每次约 105–130 KB，总字节≈旧文件大小），再叠一层只会放大读取。
- wasm 内存视图在 `memory.buffer` 未变化时复用，`memory.grow()` 后按 buffer 身份自动重建；Worker 与主线程兼容模式都做了。
- **未采纳**：SHA-1 四段循环 + 内联旋转在 Node 24 和 Node 14 上实测反而变慢（5 MB 约 67 ms → 88 ms），保留原实现；`hd_read_diff` 在当前 wasm 的实测场景里 0 次调用，不重写 `readFrom`；单次输出写实测最大 1,042,840 字节，未达到 1 MB 直写阈值，继续用 4 MB 块合并；Worker / wasm 模块复用收益小、复杂度高，未做。
- 缓存固定内存：生成端旧/新文件各最多 256 KB（同时激活最多 512 KB），还原端补丁预读 256 KB。生成和还原各自新建 Worker，因此这两组缓存不会同时存在。

### 匹配块大小（matchBlock）

- 直接传给 HDiffPatch 的 `kMatchBlockSize`，只影响生成端的匹配。上游默认 64，推荐范围 16–16384；本页提供 32 / 64 / 128 / 256 / 512 / 1024 六个常用档位，默认 64。
- 方向：块越大，匹配越快、wasm 内存越省，但补丁可能越大；块越小，匹配越细、补丁通常越小，但更慢、更耗内存。Node 里用真实 wasm + 假 `FileReaderSync` 实测 1 MB、5000 处小改动：32 档约 42 KB、64 档约 52 KB、1024 档约 1.05 MB（补丁已接近整份新文件）；20 MB、200 处稀疏改动时三档补丁都约 2 KB，主要差在耗时。浏览器耗时未做基准，方向以上游说明为准。
- 滑杆的序号映射到六档，`aria-valuetext` 报告实际字节数；页面和 Worker 都校验非法值并回退到 64。补丁格式（HDX1/2/3）不记录该值，还原端不使用它，任意档位生成的补丁都能还原。

### wasm 编译

HDiffPatch 是 C++，依赖 `std::vector` 和异常；Chrome 89 没有 wasm 异常处理，所以做了这些特化：

```
--target=wasm32 -nostdlib -O2 -DNDEBUG -fno-builtin -fno-exceptions -fno-rtti
-mno-simd128 -mno-bulk-memory -mno-sign-ext -mno-mutable-globals
-Wl,--initial-memory=16777216     # 16MB 起步
-Wl,--max-memory=2147483648       # 上限 2GB
-Wl,--compress-relocations -Wl,--strip-debug   # 立即数压成规范 ULEB128（Chrome 89 需要）
```

- **`call_indirect` 立即数必须用最短的 ULEB128**：clang 18 / 23 + lld 会把重定位目标写成 5 字节的零（`11 80 80 80 80 00 80 80 80 80 00`，规范是 `11 00 00`）。Chrome 89 的旧 V8 验证器拒绝这种非规范编码，报 `Compiling function #..:"qsort" failed: expected table index 0, found 0`；新版 V8 容忍，所以桌面测试发现不了。构建时加 `-Wl,--compress-relocations -Wl,--strip-debug`（两个必须同时给，否则 lld 报 `incompatible with output debug information`），`wasm-build/tools/check-encoding.js` 和 `tests/structure.spec.js` 会回归检查
- 源码里所有 `throw std::runtime_error(...)` 批量替换成 `__builtin_trap()`（正常路径不触发）
- `-D_SA_SORTBY_DIVSUFSORT`：绕开依赖 `try/catch` 的 `std::sort` 分支
- `-D_HPATCH_IS_USED_errno=0`：不依赖 stdio；`-D_IS_USED_MULTITHREAD=0`：不依赖 `<atomic>`
- 手写最小 STL：`vector`（含 `insert(pos, first, last)`、`inplace_merge`、`equal_range`）、`algorithm`（**快速排序**；早期用插入排序，10 MB 文件要 400 秒）、`new`（placement new）、`string` / `utility` / `stdexcept` / `assert.h` / `stdio.h` / `memory.h` 等 stub
- `operator new/delete` 不能声明成 `inline`（clang 会警告）
- 手写 `malloc`：bump allocator + `memory.grow`；`memcpy` / `memset` / `memmove` 也要自己提供
- **`realloc` 必须是复制语义**：早期写成「只 malloc 不复制」，diff 输出全是零
- wasm 导出的 i64 在 JS 里是 **BigInt**，所有 `hd_diff_jsstream` 之类带 i64 参数/返回值的调用都要先 `BigInt(...)` / `Number(...)` 再比较
- `memory.grow` 之后旧的 `Uint8Array(memory.buffer)` 视图会 detach，每次 grow 后必须重新取视图

### 内存布局与实测数据

生成端（Worker 流式）：

```
[wasm 线性内存] 16MB 起步，只有算法工作区
[Worker JS] 补丁块（chunks）+ 最终补丁 buffer + 旧/新文件读缓存（各最多 256KB，仅密集小读时）
[主线程 JS] 最终补丁 buffer（transfer 后）+ Blob
```

还原端（Worker 流式）：

```
[wasm 线性内存] 16MB 起步：算法工作区 + 旧文件缓存（≤12MB；小旧文件整份，大文件按 step）
[Worker JS] 4MB 输出块 + 累计 Blob（≈新文件大小）+ 旧文件读取瞬时缓冲（整份缓存时最多约旧文件大小）+ 补丁预读缓存 256KB
[主线程 JS] 补丁头 256 字节 + 一个 Blob 句柄
```

生成补丁的 wasm 内存峰值（MB）：

| 文件大小 | HDiff 原版（全文后缀数组） | HDiff 低内存版（新旧都进 wasm） | 本页（Worker 流式） |
| ---: | ---: | ---: | ---: |
| 10 MB | 80 | 80 | 16 |
| 50 MB | 360 | 205 | 16 |
| 100 MB | 716 | 362 | 24 |
| 150 MB | 1072 | 518 | 37 |
| 200 MB | 1429 | 674 | **47**（wasm）+ 约 3 MB（主线程） |

生成耗时（200 MB）：HDiff 低内存版 9.1 s；本页 Worker 流式（含一遍 SHA-1）约 7.5 s，整份载入方案约 1.5 s——慢是省内存的代价。

补丁大小（21 MB 结构化文件，改动约 10 KB）：HDiff 两个版本都是 **4.0 KB**（zstd 低内存版 2.7 KB）。

还原端的 wasm 内存与旧文件读取次数（Node 里用 `hd_patch_jsstream` 跑出的数据；浏览器里读取走 `FileReaderSync`，次数比单次字节数更重要）：

| 用例 | wasm 内存 | 旧文件读取次数 | 单次最大读 |
| --- | ---: | ---: | ---: |
| 200 KB，改 200 字节 | 16 MB | 1（整份缓存） | 200 KB |
| 20 MB，改 200 处 | 16 MB | 200（step 缓存） | 约 131 KB |
| 12 MB，改 120 处 | 16 MB | 86（step 缓存） | 约 189 KB |
| 5 MB 随机 vs 随机 | 16 MB | 0（无 cover） | 0 |

也就是说：还原时 wasm 内存固定 16 MB，不会再随文件大小线性增长；真正占内存的是输出的那一个 Blob（≈新文件大小）。

### 验证清单

- 21 MB 端到端：生成 → 下载补丁 → 还原 → SHA-1 一致 → 下载字节相同
- 空旧文件、11 字节小文件往返正常
- 空新文件生成「30 字节外壳（含 20 字节 SHA-1）+ 文件名 + 0 字节 diff」的补丁，还原得到 0 字节
- 一键校验：生成后点击通过；空新文件不启动 wasm 也能通过；换掉旧文件后失败并列出可能原因；兼容模式不显示入口；反复点击只有一块结果
- 非法补丁有明确错误提示，旧文件大小不匹配时提示「补丁应用失败」，都没有未捕获的 JS 异常
- Worker 读缓存：1 MB 密集改动（触发旧/新文件小块缓存）与 1 MB 随机数据生成约 1 MB 大补丁（触发补丁预读缓存）在 Node 和浏览器测试中都能逐字节还原；下载字节不变
- matchBlock：Node 覆盖 32 / 64 / 128 / 256 / 512 / 1024 六个档位的生成+还原与非法值回退；浏览器覆盖 32 与 1024 档产生不同大小的补丁、1024 档补丁仍能还原，并覆盖兼容模式下使用非默认档位
- 界面语言：`locale: 'en-US'` 默认英文、`locale: 'zh-CN'` 默认中文；页头切换后 `localStorage` 记住、刷新保持；切换时已显示的生成结果 / 下载链接 / 校验入口立即更新且不重跑算法；Worker 错误码在英文下渲染为英文
- 深色模式：`emulateMedia` 切到 `dark` 后 `body`、文件框、结果区背景与文字颜色变化，`meta[name="color-scheme"]` 含 `light dark`；浅色 / 深色下都没有横向滚动
- wasm 里没有 SIMD / bulk-memory / trunc_sat 指令，`call_indirect` 立即数是规范 ULEB128（Chrome 89 旧 V8 不会拒绝），JS 里没有 Chrome 89 不支持的语法

## 数据与状态

- 文件只在本机内存里处理，**不上传、不写盘、不联网**（页面里没有任何网络请求代码）
- 刷新页面 = 清空文件、补丁、结果和匹配块大小；唯一持久化的是界面语言：`localStorage` 的 `hellohtml-lang`（`zh` / `en`，读写包 `try/catch`）。`file://` 或隐私模式下写不进去时回退到浏览器语言，不影响使用
- 不写 `IndexedDB`，没有「上次选的文件」；匹配块大小也不持久化，重新打开回到默认 64 B
- 补丁下载名是「旧文件名 + `.hdiff`」，旧名字为空时回退 `patch.hdiff`；还原出的文件用补丁里保存的新文件名（中文也保留），旧 `HDX1` 补丁或名字清洗后为空时回退 `newfile.bin`
- 换一次文件会 `revokeObjectURL` 回收上一次的下载链接，避免长时间使用漏内存

## 测试

测试文件：[tests/patch-hdiff.spec.js](../tests/patch-hdiff.spec.js)，在桌面 Chrome、Pixel 5（Android Chrome）、iPhone 13（WebKit）三种环境下各跑一遍。

覆盖点：

- 初始状态：标题、版本号、两个按钮可用、下载链接隐藏、预期 SHA-1 为空、匹配块默认 64 B（滑杆值 1、`aria-valuetext` 为「64 字节」）、viewport 声明、无横向滚动、无未捕获异常
- 匹配块设置：切到 32 / 1024 时标签和 `aria-valuetext` 更新；同一 1 MB 密集改动在 32 档生成约 42 KB 补丁、1024 档生成约 1.05 MB 补丁，字节不同且 1024 档补丁仍能还原并自动校验通过
- 200 KB 文件往返：生成 `HDX3`（下载名 `old.bin.hdiff`），解析补丁头的 magic / 新文件大小 / 文件名 / 内嵌 SHA-1，与本地计算值一致；手动「预期」框不再自动填充；还原后「还原后 SHA-1」「补丁内记录的 SHA-1」两行一致并显示自动校验通过
- SHA-1 边界：**56 / 120 字节**的新文件（`size % 64 = 56`）哈希必须等于标准实现——旧的自实现补零少一块，就是在这类长度上算错
- 篡改内嵌 SHA-1：自动校验失败，页面明确提示「此结果不可信」，且**不出现下载链接**
- 两列文件框：同一行、宽度一致、初始提示「点击选择，或拖入文件」；拖入后显示文件名与大小
- 拖入生成：把「版本A.bin」「版本B.bin」拖进两个框，生成 `版本A.bin.hdiff`，再把旧文件和补丁拖进应用区还原出「版本B.bin」
- 中文文件名往返、恶意文件名清洗、清洗规则（剥路径、控制字符、双向控制符、`CON`、空白名、超长截断）
- 旧版 `HDX2` 补丁：去掉 20 字节后仍能还原，没有自动校验行，手填「预期 SHA-1」仍能比对
- 更早的 `HDX1` 补丁：仍能还原，文件名回退 `newfile.bin`
- 空新文件：生成「30 字节外壳 + 文件名 + 0 字节 diff」的补丁，还原出 0 字节，SHA-1 等于空文件的 `da39a3ee…`，自动校验通过
- 一键校验：生成后出现「一键校验补丁」，点击后显示「✓ 一键校验通过」、还原后 SHA-1 与补丁内记录一致，且**不触发下载**；空新文件直接与 `da39a3ee…` 比对、不启动 wasm；文件名清洗为空（`...`）时按补丁自身头部长度解析，仍能通过；把校验上下文里的旧文件换掉后显示失败并提示可能原因；换旧/新文件或重新生成后入口消失；反复点击只在同一块里更新；兼容模式（`window.Worker` 置空）不显示入口并说明原因
- 新文件超过 4 GiB：页面直接提示「新文件超过 4 GiB」，不启动生成、按钮保持可用、文件框不被锁定（用假 `File.size` 覆盖，不实际造 4 GiB 文件）
- Worker 不可用：页面回退兼容模式（`window.Worker` 置空模拟），并把匹配块切到 1024 后生成，补丁仍是 `HDX3` 且自动校验通过
- 非法补丁：提示「无法识别补丁格式」，按钮恢复可用，不抛未捕获异常
- 5 MB 大文件还原：走 Worker 流式，输出跨过 4 MB 分块边界，wasm 保持 16 MB，下载字节和 SHA-1 一致，页面显示「流式还原」
- 密集改动与大补丁：1 MB 上 5000 处零散改动、1 MB 随机数据生成大补丁，覆盖生成端小块缓存与还原端补丁预读缓存，生成/还原 SHA-1 一致
- 旧文件大小不匹配：提示「补丁应用失败」，不给出下载链接
- 英文默认：`locale: 'en-US'` 时 `<html lang="en">`、英文标题 / 按钮 / 文件框提示 / `aria-label` / `placeholder`、`mbRange` 的 `aria-valuetext` 为 `64 bytes`，移动端不横向溢出
- 英文流程：英文界面下生成补丁、一键校验通过、Worker 返回 `err.applyFailed` 时页面显示英文「Patch application failed」，按钮恢复可用且不出现下载链接
- 语言切换与记忆：中文界面点 `#langBtn` 切到英文并写入 `hellohtml-lang=en`，`<html lang>`、`document.title`、按钮、文件框提示与 `aria-valuetext` 同步变化；`reload` 后仍为英文；再切回中文并 `reload` 后保持中文；切换后已显示的生成结果、下载链接、校验入口说明立即变为英文，补丁下载 `href` 不变（不重新生成）
- 深色模式：`meta[name="color-scheme"]` 含 `light dark`；`page.emulateMedia({ colorScheme: 'light' / 'dark' })` 前后 `body` 背景 / 文字、文件框和结果区背景变化，`matchMedia('(prefers-color-scheme: dark)')` 为真，深色下仍无横向滚动
- Node 回归：`wasm-build/tests/test-worker.js` 对错误分支断言错误码（如 `err.applyFailed`），不再依赖中文文案

## 已知限制

- **补丁格式专用**：`HDX3` 只认本工具，官方 `hdiffpatch` 命令行、bsdiff、zstd `--patch-from` 都不能直接用
- **matchBlock 只影响生成且不写入补丁**：不同档位可能得到不同大小的补丁，但还原结果相同；补丁不记录档位，还原端也不需要它。密集小改动用大块可能得到接近整份新文件的补丁；32 档更慢、更耗内存，低内存设备慎用
- **新文件不能超过 4 GiB**：`HDX3` 的大小字段只有 4 字节，超过会直接报错，不会生成截断的坏补丁；生成期间文件框和匹配块滑杆锁定，要换文件需等本次结束
- **旧页面打不开新补丁**：v1.16.0 及更早的页面只认 `HDX1` / `HDX2`，遇到 `HDX3` 会提示「无法识别补丁格式」；还原方需要用本版或更新的页面
- **SHA-1 只防损坏，不防伪造**：它能发现旧文件不匹配或补丁损坏，但补丁制作者可以同时改 diff 和哈希；不要把它当成来源签名
- **一键校验要再跑一遍还原**：耗时约等于一次「应用补丁」（200 MB 量级几秒），所以做成手动按钮，不在生成后自动跑；它验证的是「内存里的这份补丁 + 当前旧文件」，不是下载到磁盘后的文件，也不证明来源可信
- **兼容模式没有一键校验**：没有 Worker 时生成/还原仍可用（自动回退主线程），但校验按钮不会出现，结果显示「不支持一键校验」；需要时可以用下方「应用补丁」自己走一遍
- **兼容模式会失去内存优势**：Worker 不可用时会回退主线程，生成会整份读新文件，还原会整份读旧文件 + 补丁并走内存版 patch；功能不变，内存不再是「极低」
- **还原仍要留一份输出**：下载需要 Blob，浏览器里这仍是「新文件大小」的一份内存（Chromium 大 Blob 可能落到磁盘），页面无法把输出直接写到磁盘；所以 200 MB 新文件仍建议留出几百 MB 空闲内存
- **旧文件读取有同步开销**：还原在 Worker 里用 `FileReaderSync` 随机读旧文件，大文件按 128 KB 块读（20 MB 约 200 次）。补丁碎片特别多、旧数据局部性差时会读更多次，耗时会上升，但 wasm 内存不变
- **小旧文件会整份缓存**：旧文件小于约 11.9 MB 时，还原会在 wasm 缓存里放一整份旧文件（仍在 16 MB 初始内存内），峰值比「只缓存 step」高一份旧文件大小
- **进度只能显示百分比**：还原在 Worker 里同步跑 patch，主线程只能收到进度消息，无法中途取消；页面不会卡死，但大文件需要等它跑完
- **不校验旧文件内容（旧格式）**：HDiffPatch 只按大小使用旧文件；`HDX3` 能通过内嵌哈希发现「还原结果不对」，但 `HDX1` / `HDX2` 只能靠手填预期值发现
- **受浏览器 wasm 内存上限约束**：初始 16 MB、上限 2 GB，超大文件会在 `memory.grow` 处失败并给出「失败」提示
- **Safari 会把文件名里的空格换成下划线**：iOS / macOS 的 WebKit 在下载时自己改名（`报告 v2.txt` → `报告_v2.txt`），页面显示的仍是原名，这不是补丁的问题
- **文件名只做字符清洗**：补丁名沿用旧文件名再做一次清洗，超长时按 180 字节截断；名字安全不代表内容可信
- **拖入主要面向桌面**：手机浏览器（尤其 iOS）从「文件」App 拖到网页的支持参差不齐，手机上优先用点击选择
- **iOS Safari 未测超大文件**：手机内存紧张时系统可能直接杀掉页面；测试只覆盖到 200 KB 级别
- **依赖 WebAssembly、Web Crypto 与 Worker**：非常老的浏览器打不开或算不了 SHA-1；没有 Worker 时会自动降级为兼容模式
- **语言偏好只存在本机**：`hellohtml-lang` 是 `localStorage` 里的同源共享 key，换浏览器、换设备或清站点数据后不保留；`file://` 下部分浏览器会让 `localStorage` 不持久，此时刷新回退到浏览器语言
- **深色模式只跟随系统**：没有手动深浅色开关；不支持 `prefers-color-scheme` 的旧浏览器固定显示浅色主题
- **未识别的异常不翻译**：Worker 和浏览器抛出的未知异常只能原样显示 `detail`（通常是英文技术信息）；已识别的错误走错误码映射

## 浏览器兼容

| 浏览器 | 最低版本 | 卡在哪 |
| --- | --- | --- |
| Chrome / Edge | 89 | 低于 89 的版本没有本项目用到的 sign-extension 等 wasm 指令，且 `BigInt` 与 wasm 的 i64 互操作要求 85+；89 是设计与实测目标 |
| Firefox | 89 | 按特性支持推算（wasm i64 + Web Crypto），**未实测**；CI 矩阵不含 Firefox |
| Safari（桌面 / iOS） | 15 | 需要 wasm 的 i64 支持与 `crypto.subtle`；CI 用 Playwright WebKit 模拟 iPhone 13 跑通，真机大文件未实测 |

界面语言与深色模式依赖的特性都低于上表门槛（按特性支持推算，未逐项实测）：

| 特性 | Chrome | Firefox | Safari | 缺失时的表现 |
| --- | --- | --- | --- | --- |
| `prefers-color-scheme`（自动深色） | 76 | 67 | 12.1 | 显示浅色主题 |
| CSS 自定义属性（主题色） | 49 | 31 | 9.1 | 低于 89 不在支持范围 |
| `color-scheme: light dark` | 81 | 96 | 13 | 原生控件配色不跟随，页面仍可用 |

语言切换只用到 `navigator.languages` / `localStorage`（读写包 `try/catch`，失败回退浏览器语言）和普通 DOM 操作，没有引入新的高门槛语法；深色模式只增加变量和 `@media (prefers-color-scheme: dark)`。

页面需要 `WebAssembly`、`crypto.subtle.digest`、`Blob` / `URL.createObjectURL`、HTML5 拖放（`dragenter` / `dragover` / `drop`），生成端、还原端和一键校验都需要 Worker + `FileReaderSync`（Worker 不可用时生成/还原自动回退主线程，功能不受影响；一键校验只在 Worker 模式下提供）；两列布局用 `flex: 1 1 0` + 子元素 `margin`，没有用 flex `gap`、`aspect-ratio`、`:has()`、`<dialog>` 这些会抬高门槛的特性。拖入时只读 `dataTransfer.files[0]`，不写 `input.files`，避免个别浏览器对 `FileList` 赋值的差异。

## 从源码重编译 wasm

页面里的 wasm 不是从二进制反推的，源码、编译脚本和 Node 回归测试都在 [wasm-build/](wasm-build/)。重编译默认在 GitHub Actions 上进行（`.github/workflows/wasm.yml`），不需要在本地装 clang：只在 `wasm-build/` 构建输入变化或手动触发时运行，输入没变就复用上一次的编译缓存；构建结果与页面不一致时上传 `wasm-built-page` artifact 并失败，不自动提交。完整步骤与缓存规则见 [wasm-build/README.md](wasm-build/README.md)。本地也有同样的构建和验证脚本：

- `prepare-upstream.sh`：按固定 URL + SHA-256 下载 HDiffPatch 5.1.3 源码，裁出编译需要的四个子目录，并把 `throw std::runtime_error(...)` 换成 `__builtin_trap()`（裸 wasm32 没有 C++ 异常）
- `build.sh`：用 clang / wasm-ld 编译裸 `wasm32`；每个编译参数为什么这样写在 [wasm-build/README.md](wasm-build/README.md)
- `verify.sh`：一键编译 + 检查页面内嵌 Base64 / Worker 源是否与本地构建一致 + 跑三个 Node 回归（生成端 diff 字节、还原端流式 patch 对照、Worker 多块输出/进度/错误分支）
- `embed.js`：把新 wasm 和 `worker-src.js` 写回本页面

当前产物是 51,518 字节的 `hdiffpatch-stripped.wasm`（SHA-256 `5d39527a…`），页面内嵌 Base64 解码后应与它逐字节一致；GitHub Actions 的 `wasm.yml` 已在 `ubuntu-24.04` 上重编核对，与页面逐字节一致。换 clang / wasm-ld 版本后字节会变，此时用 `verify.sh`（不带 `--strict`）验证行为等价，或等云端构建给出 `wasm-built-page` artifact 后替换页面。`wasm-build/` 只是开发目录，不进发布包（release zip 只含 `*.html`）。

## 上游版本与发版校验

页面内嵌的 wasm 对应上游 **HDiffPatch v5.1.3**，版本记录在 [upstream.json](差分补丁器/upstream.json)：

- `version`：页面里实际内嵌的上游版本
- `acknowledgedVersion`：已确认「上游发了新版、但我们这次暂不跟进」的版本，留空表示没有

发版时 `release.yml` 会跑 `node scripts/upstream.js check`：

- 上游最新 release == `version` → 通过
- 上游最新 release == `acknowledgedVersion` → 打警告后通过
- 其余情况（上游更新了，或者查不到上游）→ **发版失败**

本地也可以手动跑：

```bash
node scripts/upstream.js check
```

注意：

- 这是**发版硬校验**，不是定时任务：仓库两个月没有提交，也不会像 GitHub 定时工作流那样被自动停用；代价是平时不会有提醒，只有发版时才会拦
- 它只回答「上游有没有新版」，不会自动重编译 wasm；需要跟随时按 [wasm-build/README.md](wasm-build/README.md) 更新版本号并推 `wasm-build/` 改动，由 GitHub Actions 云端编译（不需要本地装 clang）
- 校验要访问 `api.github.com`；CI 里用 `GITHUB_TOKEN`，本地未认证时每小时 60 次限额，够用

升级到上游新版的步骤：

1. 用新版本源码重新编译 wasm，替换页面里的 `WASM_B64`
2. 同步页面文案、本 README、`LICENSE-hdiffpatch.txt` 里的版本号和版权年份
3. 把 `upstream.json` 的 `version` 改成新版本
4. 本地跑一次 `node scripts/upstream.js check` 确认通过

## 许可证

本页把 **HDiffPatch 5.1.3** 编译成 WebAssembly 内联在 HTML 里，差分与合并算法、以及 HDiffPatch 自带的 libdivsufsort，均按 **MIT License** 分发：

- HDiffPatch：Copyright (c) 2012-2025 housisong
- libdivsufsort：Copyright (c) 2003-2008 Yuta Mori All Rights Reserved.

完整许可文本有两份，内容相同：

1. 页面里的声明：[hdiffpatch-ultralow.html](差分补丁器/hdiffpatch-ultralow.html) 顶部的 HTML 注释 + 页面底部「许可证」一节（可展开查看全文）
2. 仓库里的独立文件：[LICENSE-hdiffpatch.txt](差分补丁器/LICENSE-hdiffpatch.txt)

除上述第三方代码外，本页其余代码随 hellohtml 仓库以 [MIT License](../LICENSE) 分发。
