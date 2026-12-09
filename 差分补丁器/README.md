# 差分补丁器 · HDiffPatch Ultralow Patch

纯前端的差分补丁工具：选一个旧文件和新文件，生成只记录差别的补丁；把补丁和旧文件交给别人，就能还原出新文件。全部计算在浏览器里完成，文件不会上传。

页面是单文件 [hdiffpatch-ultralow.html](差分补丁器/hdiffpatch-ultralow.html)（约 92 KB，含内联的 WebAssembly 模块），双击用 `file://` 打开即可使用，零依赖、离线可用、不加载任何 CDN 资源。差分与合并算法内置 [HDiffPatch](https://github.com/sisong/HDiffPatch) 5.1.3，许可证见文末。

## 功能

- **生成补丁**：选旧文件 + 新文件 → 生成补丁，同时算出**新文件的 SHA-1**，补丁和新文件哈希一起给你；补丁下载名自动是「旧文件名 + `.hdiff`」（`game_v1.bin` → `game_v1.bin.hdiff`）
- **两列文件框**：旧文件 / 新文件（应用区是旧文件 / 补丁）并排两列，点一下打开选择框，也可以直接把文件拖进对应的框
- **应用补丁**：选旧文件 + 补丁 → 还原新文件，再算一次 SHA-1
- **自动比对**：生成时得到的 SHA-1 会自动填进应用区的「预期」输入框；还原后直接显示「✓ 与预期 SHA-1 一致」或「✗ 不一致」，不用自己复制粘贴比对
- **极低内存生成**：生成补丁时新旧文件都留在浏览器的 JS 堆里，WebAssembly 只做算法工作区，200 MB 文件的内存峰值约 47 MB
- **还原时带回文件名**：生成时把新文件名写进补丁，应用后下载出来的文件就是原名（中文也可以）；名字会先做安全清洗
- **本工具专用补丁格式**：`HDX2` 外壳 + HDiffPatch 的 `HDIFFSF20` 流式 diff 数据，文件头自带新文件大小和文件名

两个区块各自独立：只生成、只应用都能用；换文件、重复生成都不会互相干扰。

## 用法

1. 双击打开 `hdiffpatch-ultralow.html`
2. 生成：把旧文件和新文件分别**点选或拖入**两个框，点「生成补丁并计算新文件 SHA-1」，完成后出现「下载补丁」链接，补丁名是 `<旧文件名>.hdiff`
3. 应用：在「2. 应用补丁」里选同一份旧文件和补丁，点「合并出新文件并计算 SHA-1」，完成后出现「下载新文件」
4. 把生成时显示的 SHA-1 留在「预期」框里（默认已自动填好），还原结束后看最后一行是一致还是不一致

没有快捷键，也没有设置项；所有状态都在内存里，刷新即清空。

## 补丁格式

```
"HDX2" (4 字节 magic) + 新文件大小 (4 字节小端) + 文件名长度 (2 字节小端) + 文件名 (UTF-8) + HDiffPatch HDIFFSF20 diff 数据
```

- 外壳是自己加的：HDiffPatch 的流式 diff 不记录新文件大小，应用端需要提前知道输出大小才能分配内存；文件名也只能靠这层外壳带过去，否则还原出来只能叫 `newfile.bin`
- 外壳之后是 HDiffPatch 的原始流式 diff 数据，但**整体格式与官方 CLI、bsdiff、zstd `--patch-from` 都不通用**，只能配本工具使用（zstd 低内存版和 HDiffPatch 低内存版用的是各自的 `ZS1!` / `HDP1` 外壳，也互不通）
- **兼容旧格式**：读取时同时认 `HDX1`（v1.14.0 及更早生成的补丁，没有文件名，还原成 `newfile.bin`）。反过来，旧页面打不开 `HDX2` 补丁，会提示「无法识别补丁格式」——这比静默还原出一份错数据要好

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

- 读文件用 `file.arrayBuffer()`，老浏览器回退 `FileReader`
- SHA-1 用浏览器内置 Web Crypto：`crypto.subtle.digest('SHA-1', bytes)`，没有自己实现哈希。`file://` 下 Chrome 把它当作安全上下文，实测可用
- 下载用 `Blob` + `URL.createObjectURL` + `<a download>`，换文件时 `revokeObjectURL` 回收上一个 URL
- 结果区用 `textContent` / `createElement` 拼装，不把用户输入拼进 `innerHTML`

### 核心思路：把 HDiffPatch 的流回调换成 wasm 导入函数

HDiffPatch 的流式接口（`hpatch_TStreamInput` / `hpatch_TStreamOutput`）本质是「一个带读/写函数指针的结构体」。常规做法是把整个旧文件、新文件都放进 wasm 线性内存，再让 C 代码直接读——文件多大，内存就至少多大。

这个版本换了个做法：**把读/写函数指针指向 wasm 的导入函数（imported function）**，由 JS 提供数据。

```c
__attribute__((import_module("env"), import_name("hd_read_old")))
extern hpatch_BOOL js_read_old(hpatch_StreamPos_t pos, unsigned char* dst, hpatch_StreamPos_t len);
```

再把 `js_read_old` 的地址赋给 `hpatch_TStreamInput.read`。这样 wasm 里只留算法工作区（16 MB 起步），旧文件和新文件都还躺在 JS 的 `Uint8Array` 里，需要哪块读哪块。

已验证 clang 能正确生成 wasm import：解析 wasm 的 import section 能看到 6 个导入函数，模块名都是 `env`。

### 六个 JS 回调

| 回调 | 用途 |
| --- | --- |
| `hd_read_new` | 按 `pos/len` 从 JS 的 `newBytes` 读新文件 |
| `hd_read_old` | 按 `pos/len` 从 JS 的 `oldBytes` 读旧文件 |
| `hd_write_diff` | 把补丁块写到 JS 侧的收集数组 |
| `hd_read_diff` | 从已写出的补丁块回读（生成端回退改写头部用） |
| `hd_read_patch` | 从补丁块回读（应用端用） |
| `hd_write_new` | 还原输出（当前版本不启用，见下） |

读回调都要做边界检查：`pos + len > bytes.length` 直接返回 0（失败），不能读越界。

### 关键坑：HDiffPatch 会回退改写补丁头部

HDiffPatch 写补丁时不是一路往后追加，它会**回头改已经写过的位置**。实测 21 MB 文件的写块序列：

```
[0,11] [11,4] [15,4] [19,1] [20,1] [21,2] [23,1] [24,4042] [23,1]
```

最后一块 `[23,1]` 落在 `[24,4042]` 前面。JS 侧的读取缓冲必须**按字节覆盖**（后写覆盖先写），第一次实现用「累加已命中字节数」的朴素逻辑，结果读出 4067 字节而实际请求 4066 字节，解析直接失败。

当前实现是：每次写入记下 `{pos, data}`，回读时先按块填到一个临时数组，同时用另一个「已填充」标记数组记录哪些字节有了；只要有一个字节没被覆盖就返回失败，而不是返回部分数据。

### 混合方案：生成端低内存，应用端仍用内存版

- 生成端：完整走 JS 回调流，内存极低（200 MB 文件峰值 47 MB）
- 应用端：仍然把旧文件、补丁、输出一起放进 wasm，用内存版 `hd_patch_stream`

原因很直接：JS 回调版的 patch 端在调试时 `getSingleCompressedDiffInfo` 一直返回失败（`hd_read_patch` 只被调用一次就退出），当时没有定位到根因。工具的主要诉求是「生成补丁不要吃掉几个 G 内存」，而应用补丁通常发生在接收方、文件更小，所以先用已验证的内存版保证还原正确。

这也是当前最大的已知限制：**应用补丁仍然需要 旧文件 + 补丁 + 新文件 + 32 MB 的内存**。

### wasm 编译

HDiffPatch 是 C++，依赖 `std::vector` 和异常；Chrome 89 没有 wasm 异常处理，所以做了这些特化：

```
--target=wasm32 -nostdlib -O2 -DNDEBUG -fno-builtin -fno-exceptions -fno-rtti
-mno-simd128 -mno-bulk-memory -mno-sign-ext -mno-mutable-globals
-Wl,--initial-memory=16777216     # 16MB 起步
-Wl,--max-memory=2147483648       # 上限 2GB
```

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

生成端（JS 回调版）：

```
[wasm 线性内存] 16MB 起步，只有算法工作区
[JS 堆] 旧文件 + 新文件 + 补丁块
```

应用端（内存版）：

```
[wasm heap_base][旧文件][补丁][新文件输出][32MB 预留]
```

生成补丁的 wasm 内存峰值（MB）：

| 文件大小 | HDiff 原版（全文后缀数组） | HDiff 低内存版（新旧都进 wasm） | 本页（JS 回调） |
| ---: | ---: | ---: | ---: |
| 10 MB | 80 | 80 | 16 |
| 50 MB | 360 | 205 | 16 |
| 100 MB | 716 | 362 | 24 |
| 150 MB | 1072 | 518 | 37 |
| 200 MB | 1429 | 674 | **47** |

生成耗时（200 MB）：HDiff 低内存版 9.1 s，本页 8.7 s；作为对比，同一台机器上 zstd 低内存版只要 0.6 s。

补丁大小（21 MB 结构化文件，改动约 10 KB）：HDiff 两个版本都是 **4.0 KB**（zstd 低内存版 2.7 KB）。

### 验证清单

- 21 MB 端到端：生成 → 下载补丁 → 还原 → SHA-1 一致 → 下载字节相同
- 空旧文件、11 字节小文件往返正常
- 空新文件生成「10 字节外壳 + 文件名 + 0 字节 diff」的补丁，还原得到 0 字节
- 非法补丁有明确错误提示，旧文件大小不匹配时提示「补丁应用失败」，都没有未捕获的 JS 异常
- wasm 里没有 SIMD / bulk-memory / trunc_sat 指令，JS 里没有 Chrome 89 不支持的语法

## 数据与状态

- 文件只在本机内存里处理，**不上传、不写盘、不联网**（页面里没有任何网络请求代码）
- 刷新页面 = 清空一切；不写 `localStorage` / `IndexedDB`，没有「上次选的文件」
- 补丁下载名是「旧文件名 + `.hdiff`」，旧名字为空时回退 `patch.hdiff`；还原出的文件用补丁里保存的新文件名（中文也保留），旧 `HDX1` 补丁或名字清洗后为空时回退 `newfile.bin`
- 换一次文件会 `revokeObjectURL` 回收上一次的下载链接，避免长时间使用漏内存

## 测试

测试文件：[tests/patch-hdiff.spec.js](../tests/patch-hdiff.spec.js)，在桌面 Chrome、Pixel 5（Android Chrome）、iPhone 13（WebKit）三种环境下各跑一遍。

覆盖点：

- 初始状态：标题、版本号、两个按钮可用、下载链接隐藏、预期 SHA-1 为空、viewport 声明、无横向滚动、无未捕获异常
- 200 KB 文件中间改 300 字节：生成补丁（`HDX2` 魔数，下载名 `old.bin.hdiff`）→ 下载补丁 → 还原 → 下载字节与原始新文件完全一致、SHA-1 一致、页面显示「✓ 与预期 SHA-1 一致」
- 两列文件框：旧文件框和新文件框在同一行、宽度一致，初始提示「点击选择，或拖入文件」；拖入文件后框内显示文件名和大小
- 拖入生成：把「版本A.bin」「版本B.bin」分别拖进两个框，生成补丁（下载名 `版本A.bin.hdiff`），再把旧文件和补丁拖进应用区，还原出「版本B.bin」
- 中文文件名往返：生成时写入「季度报告-v2.txt」，还原后浏览器下载名一致，页面上也显示这个名字
- 恶意文件名：`发票:2026?.exe` 这类名字还原成 `发票_2026_.exe`；另有直接调用页面清洗函数的规则用例（剥路径、去控制字符与双向控制符、`CON`、`.hidden`、空白名、超长名截到 180 字节）
- 旧版 `HDX1` 补丁仍能还原，文件名回退 `newfile.bin`
- 空新文件：生成「10 字节外壳 + 文件名 + 0 字节 diff」的补丁，还原出 0 字节，SHA-1 等于空文件的 `da39a3ee…`
- 非法补丁：提示「无法识别补丁格式」，按钮恢复可用，不抛未捕获异常
- 旧文件大小不匹配：提示「补丁应用失败」，不给出下载链接

## 已知限制

- **补丁格式专用**：`HDX2` 只认本工具，官方 `hdiffpatch` 命令行、bsdiff、zstd `--patch-from` 都不能直接用
- **旧页面打不开新补丁**：v1.14.0 及更早的页面只认 `HDX1`，遇到 `HDX2` 会提示「无法识别补丁格式」；请用同版本或更新的页面还原
- **文件名只做字符清洗**：它来自补丁的生产者，清洗只保证名字不会骗过文件管理器，不证明文件内容可信
- **补丁名受旧文件名长度限制**：补丁名沿用旧文件名再做一次清洗，超长时按 180 字节截断
- **Safari 会把文件名里的空格换成下划线**：iOS / macOS 的 WebKit 在下载时自己改名（`报告 v2.txt` → `报告_v2.txt`），页面显示的仍是原名，这不是补丁的问题
- **应用端内存高**：应用补丁仍然把旧文件、补丁、新文件整份放进 wasm，内存约「旧文件 + 补丁 + 新文件 + 32 MB」；200 MB 旧文件需要几百 MB 空闲内存，32 位浏览器可能直接失败
- **不校验旧文件内容**：HDiffPatch 只按大小使用旧文件，同样大小但内容不同的旧文件不会报错，会还原出一份错的数据；靠页面上的 SHA-1 比对才能发现。应用前请确认手里是同一份旧文件
- **生成时页面会卡住**：diff 是同步调用，200 MB 约 8.7 秒，期间页面无响应（没有放到 Worker 里）
- **受浏览器 wasm 内存上限约束**：初始 16 MB、上限 2 GB，超大文件会在 `memory.grow` 处失败并给出「失败」提示
- **拖入主要面向桌面**：手机浏览器（尤其 iOS）从「文件」App 拖到网页的支持参差不齐，手机上优先用点击选择；两种方式都失效时页面不会报错，只是没有选中文件
- **iOS Safari 未测超大文件**：手机内存紧张时系统可能直接杀掉页面；测试只覆盖到 200 KB 级别
- **依赖 WebAssembly 与 Web Crypto**：非常老的浏览器（Chrome < 89 一类）打不开或算不了 SHA-1
- **空文件仍算「有内容」**：空新文件生成「10 字节外壳 + 文件名」的补丁，只有 0 字节 diff，这是预期行为

## 浏览器兼容

| 浏览器 | 最低版本 | 卡在哪 |
| --- | --- | --- |
| Chrome / Edge | 89 | 低于 89 的版本没有本项目用到的 sign-extension 等 wasm 指令，且 `BigInt` 与 wasm 的 i64 互操作要求 85+；89 是设计与实测目标 |
| Firefox | 89 | 按特性支持推算（wasm i64 + Web Crypto），**未实测**；CI 矩阵不含 Firefox |
| Safari（桌面 / iOS） | 15 | 需要 wasm 的 i64 支持与 `crypto.subtle`；CI 用 Playwright WebKit 模拟 iPhone 13 跑通，真机大文件未实测 |

页面只需要 `WebAssembly`、`crypto.subtle.digest`、`Blob` / `URL.createObjectURL`、`FileReader` 回退和 HTML5 拖放（`dragenter` / `dragover` / `drop`）；两列布局用 `flex: 1 1 0` + 子元素 `margin`，没有用 flex `gap`、`aspect-ratio`、`:has()`、`<dialog>` 这些会抬高门槛的特性。拖入时只读 `dataTransfer.files[0]`，不写 `input.files`，避免个别浏览器对 `FileList` 赋值的差异。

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
- 它只回答「上游有没有新版」，不会自动重编译 wasm；重编译需要 C/C++ 工具链和那套手写 STL stub，是人工步骤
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
