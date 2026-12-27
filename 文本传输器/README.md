# 文本传输器 · 离线文本二维码传输

把一段文本或一个二进制文件 gzip 压缩后拆成多张标准 QR 二维码，在另一台设备上扫码或导入图片 / ZIP / Office 文件还原原文或原文件。页面文件是 [qr-transfer.html](qr-transfer.html)。

页面单文件运行，CSS、JS 和内嵌库全部在 HTML 里，双击 `file://` 即可打开，不依赖构建、npm、CDN、后端或网络。应用代码随 hellohtml 仓库以 MIT 许可证分发；内嵌 qrcode-generator 2.0.4（MIT）、jsQR 1.4.0（Apache-2.0）、fflate 0.8.4（MIT），许可和更新校验见下文。

## 功能

- **发送模式**：“文本”和“二进制文件”二选一，切换模式会清空当前模式的输入内容；二进制文件先加文件名封装再参与压缩，上限 8 MB（含封装）
- **生成**：文本 UTF-8 编码或二进制文件封装后 gzip（level 9）压缩，按“每张最大字节”分片，每片加 20 字节文件头后生成 QR 二维码；整个批次使用同一个二维码版本
- **预览**：全屏遮罩中按可用空间尽量放大二维码；点击二维码或二维码下方的黑色区域循环切到下一张，点击二维码上方的黑色区域或按 `Esc` 退出，`→` / 空格 / 回车也能循环切换
- **下载**：打包成 `qr-codes-<张数>.zip`，内含 `part-001.png` 等 PNG，ZIP 使用 STORE（PNG 本身已压缩）
- **还原**：多选图片、选择 ZIP / DOCX / XLSX / PPTX，或打开摄像头扫描；支持 PNG / JPEG / WebP / GIF / BMP / AVIF，图片顺序无关，可以分批补扫。还原出二进制文件时自动下载，并保留“重新下载文件”按钮
- **镜像与摄像头**：每张图/每帧尝试原图、水平镜像、垂直镜像、双向镜像四种方向；摄像头约 150 ms 一帧，优先使用后置摄像头，多摄像头时可切换。每次点“打开摄像头”会先清空上一次还原状态再开始扫描；“已识别 x / y 张”进度卡片显示在取景框上方
- **校验与保护**：20 字节文件头严格校验，每张分片带 CRC32；gzip 尾部校验原始长度，解压流限制在声明长度内，最后校验 CRC32 和长度
- **界面语言**：简体中文 / 英文两套界面，默认按浏览器语言（首项以 `zh` 开头显示中文，其他或取不到显示英文）；页头 `#langBtn` 可手动切换并记住选择，`<html lang>` 与 `document.title` 跟随切换
- **深色模式**：跟随系统 `prefers-color-scheme` 自动切换明暗配色；二维码 canvas、预览和导出的 PNG 始终保持白底黑码
- **不联网**：运行时不发起网络请求，不引入统计、追踪或外部资源

## 界面语言与深色模式

- **默认语言**：读取 `navigator.languages[0] || navigator.language`，首项以 `zh` 开头（如 `zh-CN`、`zh-TW`、`zh-HK`）显示简体中文，其他语言或取不到时显示英文；`<html lang>` 同步为 `zh-CN` / `en`，`document.title` 跟随。
- **手动切换**：页头按钮 `#langBtn` 在中文界面显示 `EN`、英文界面显示 `中文`，`aria-label` 随语言变化；点击后立即切换并把选择写入 `localStorage` 的 `hellohtml-lang`（值为 `zh` / `en`，读写都包 `try/catch`），刷新后保持。没有记录时按浏览器语言显示，不写入存储。该 key 与同仓库其他软件页面共用；同源另一个页面修改后，已打开的页面会通过 `storage` 事件同步界面语言，且不会回写存储。
- **立即更新**：切换语言时，静态文案、`placeholder`、`aria-label`、`title`、估算 / 摘要、错误与状态、进度、toast、摄像头提示与设备列表、预览计数和按钮文字都会立刻按新语言重绘；已经显示的生成摘要与还原状态不需要重新操作。英文文案在 360px 宽度下不横向溢出。
- **不翻译**：二维码载荷协议常量、`hellohtml-lang` 等存储 key、内部标识、用户输入内容、`UTF-8` 等编码名、下载文件名（`qr-codes-<张数>.zip`、`part-001.png`、还原出的原文件名与空名回退 `restored.bin`）和第三方库源码 / 许可证正文；许可证区的标题、说明和展开按钮会翻译。
- **深色模式**：`<meta name="color-scheme" content="light dark">`，CSS 变量 + `@media (prefers-color-scheme: dark)` 自动跟随系统，不提供手动主题开关；卡片、输入、按钮、页签、toast、焦点轮廓、选中态、滚动条和许可证区都会换色。
- **二维码不反色**：二维码 canvas、预览画布和导出的 PNG 始终是纯白底 + 纯黑模块，深色模式下不反色，保证可扫描。

## 用法

### 生成

1. 选择“文本”或“二进制文件”模式；切换模式会清空当前模式的输入内容
2. 文本模式在“要传输的文本”中粘贴或输入纯文本。粘贴时只取 `text/plain`；只有 HTML 时用 `DOMParser` 取 `body.textContent` 并去掉 `script` / `style` / `noscript`；只有图片时提示“仅支持粘贴纯文本”。二进制文件模式点“选择二进制文件”，文件名会随封装一起传输
3. 设置“每张最大字节”（默认 800，不含 20 字节文件头）和纠错率（L / M / Q / H，默认 M）
4. 点“生成二维码”，等待摘要出现；点“预览”逐张查看，或点“下载 ZIP”保存 PNG
5. 生成后修改文本 / 文件、容量或纠错率时，旧的结果卡片立即失效，需要重新生成

### 还原

- **图片 / ZIP / Office**：点到“还原”页签，点“选择图片 / ZIP / DOCX”，多选二维码图片或选择 ZIP / DOCX / XLSX / PPTX；Office 文件只处理 `_rels` 关系中 `Type` 为 image 的图片。未齐套时保留已识别分片，可先扫一部分再补扫
- **摄像头**：点“打开摄像头”会先自动清空上一次的识别状态（等同于“清空重来”）；首次取流成功后，如果发现多个视频输入设备会显示“摄像头”下拉框；扫描进度显示在取景框上方，全部齐套后自动停止并释放轨道
- 文本还原结果可在文本框中继续编辑；点“一键复制”优先用 `navigator.clipboard.writeText`，失败回退 `document.execCommand('copy')`。二进制还原结果隐藏文本框和“一键复制”，显示文件名、字节数和“重新下载文件”
- 点“清空重来”清空本次识别状态，并重置二进制还原视图
- 摄像头不可用（权限被拒、协议限制、没有设备）时会给出具体提示，不影响图片 / ZIP 导入

## 数据与状态

- 所有文本、二维码分片、图片和 ZIP 都只在当前页面的内存中处理，不上传、不落盘、不发送到任何服务器
- 生成的是 PNG 和 ZIP；还原出的二进制文件用 Blob 触发下载，文件名来自封装。页面只持久化界面语言（`localStorage` 的 `hellohtml-lang`，值 `zh` / `en`）；其余生成参数、识别中的分片和还原结果都不保存，刷新后恢复默认
- `file://` 或隐私模式下 `localStorage` 可能不可用或刷新后不保留：此时手动选择的语言只对当前页面生效，重新打开会回到浏览器语言
- `pagehide` 时停止摄像头并释放视频轨道
- ZIP 下载用 Blob URL，下载触发后 1 秒释放

## 二维码载荷格式

二维码使用 QR **Byte 模式**，内容 = 20 字节文件头 + 本张分片数据。文件头为小端序：

| 偏移 | 长度 | 字段 | 说明 |
|---:|---:|---|---|
| 0 | 2 | magic | `0x51 0x54`，ASCII `QT` |
| 2 | 1 | version | 数据格式版本，当前恒为 `1` |
| 3 | 1 | flags | 预留，当前恒为 `0` |
| 4 | 4 | sessionId | 同批相同的随机 uint32，用于区分批次 |
| 8 | 1 | total | 总张数，1–99 |
| 9 | 1 | index | 本张序号，0 起 |
| 10 | 2 | payloadLen | 本张分片长度（uint16 LE） |
| 12 | 4 | payloadCRC32 | 本张分片数据的 CRC32（uint32 LE，仅覆盖分片） |
| 16 | 4 | textLen | 原始内容字节数（uint32 LE；文本为 UTF-8 字节数，二进制文件为封装后的字节数） |

解析规则：magic 不匹配视为“非本工具二维码”（`foreign`）；magic 匹配但版本 / 张数 / 序号 / `payloadLen` / `textLen` 越界、总长度不等于 `20 + payloadLen`、或 CRC32 不匹配视为“校验失败”（`bad`）。整段 gzip 尾部另带 CRC32 与原始长度，解压时再校验一次。

### 二进制文件封装

二进制文件在 gzip 之前先包一层小端序封装；还原端解压后先尝试按此格式解析，解析失败才当作文本处理：

| 偏移 | 长度 | 字段 | 说明 |
|---:|---:|---|---|
| 0 | 4 | magic | `0x89 0x51 0x42 0x01`（字节序列 `\x89QB\x01`） |
| 4 | 2 | nameLen | 文件名 UTF-8 字节数（uint16 LE），1–255 |
| 6 | nameLen | name | 文件名：去掉路径与控制字符（`\x00`–`\x1f`）后的最后一段 |
| 6 + nameLen | 4 | binLen | 文件原始字节数（uint32 LE） |
| 10 + nameLen | binLen | data | 原始文件字节 |

解析规则：magic 匹配、`nameLen` 在 1–255、且总长度等于 `10 + nameLen + binLen` 时按二进制文件还原；文件名超过 255 字节时按 UTF-8 边界截断，空名回退为 `restored.bin`。普通文本若恰好以这几个字节开头且满足封装长度，会被误判为二进制文件；这是不加额外内容类型标记的取舍。

### 标准字节模式容量表（版本 1–40，单位：字节）

该表为 QR Byte 模式可容纳的总字节数（含 20 字节文件头），已用 qrcode-generator 对每个版本分别验证“容量正好可编码、容量 +1 抛 `code length overflow`”：

```text
版本   L    M    Q    H      版本   L    M    Q    H
1     17   14   11    7      21    929  711  509  403
2     32   26   20   14      22   1003  779  565  439
3     53   42   32   24      23   1091  857  611  461
4     78   62   46   34      24   1171  911  661  511
5    106   84   60   44      25   1273  997  715  535
6    134  106   74   58      26   1367 1059  751  593
7    154  122   86   64      27   1465 1125  805  625
8    192  152  108   84      28   1528 1190  868  658
9    230  180  130   98      29   1628 1264  908  698
10   271  213  151  119      30   1732 1370  982  742
11   321  251  177  137      31   1840 1452 1030  790
12   367  287  203  155      32   1952 1538 1112  842
13   425  331  241  177      33   2068 1628 1168  898
14   458  362  258  194      34   2188 1722 1228  958
15   520  412  292  220      35   2303 1809 1283  983
16   586  450  322  250      36   2431 1911 1351 1051
17   644  504  364  280      37   2563 1989 1423 1093
18   718  560  394  310      38   2699 2099 1499 1139
19   792  624  442  338      39   2809 2213 1579 1219
20   858  666  482  382      40   2953 2331 1663 1273
```

因此单张分片上限（`cap`）为：L 2933 / M 2311 / Q 1643 / H 1253。界面中的“每张最大字节”只指分片数据，20 字节文件头另算；估算行会写“每张 X B + 20 B 文件头”。

版本选择：先算 gzip 后的字节数 `gzLen`，`total = max(1, ceil(gzLen / cap))`；单张用实际压缩长度，多张用上限，`eff = min(cap, max(1, gzLen))`，在 `CAP[v][ecc] >= eff + 20` 中选最小版本，整批统一使用。`total > 99` 或 `cap` 超过当前纠错率的 V40 上限会直接报错。

## 实现细节

- **二维码渲染**：静区固定为 4 模块。导出 PNG 时 `cell = max(3, floor(1024 / (n + 8)))`，画布边长 `cell * (n + 8)`，白色底、黑色模块；相邻黑模块水平合并绘制。预览按 `devicePixelRatio` 向上取整，CSS 尺寸占满可用区域
- **输出与还原**：点“下载 ZIP”时逐张渲染 PNG，再用 `fflate.zipSync(..., { level: 0 })` 打包；文件名固定 3 位（`part-001.png` … `part-099.png`）
- **gzip / ZIP**：生成用 `fflate.gzipSync(u8, { level: 9, mtime: 0 })`；还原先检查 gzip 尾部 ISIZE，再用流式 `fflate.Gunzip` 限长解压并校验 CRC32。ZIP 读取会规范化 `\` 路径，忽略目录、`__MACOSX` 和隐藏条目，只识别图片扩展名
- **Office 文件**：DOCX / XLSX / PPTX 按 ZIP 容器读取，只保留 `_rels` 关系文件和 `word|xl|ppt/media/` 下的图片；解析关系标签中 `Type` 以 `/image` 结尾的 `Target`（兼容 `../` 相对路径），只把被引用的图片送进识别流程
- **输入上限**：文本 UTF-8 最多 8 MB；二进制文件加封装后最多 8 MB；ZIP / Office 压缩数据最多 200 MB；单张图片（含 Office `.rels`）解压后最多 32 MB；整包已接受图片与 `.rels` 解压总量最多 128 MB；单批最多 99 张
- **图片识别**：先按最长边不超过 1600 px 的尺寸尝试四种方向，使用 `jsQR(..., { inversionAttempts: 'dontInvert' })`；全部失败时再按 1400 / 2000 / 1200 px 重采样重试（仅原方向），用于缓解密集 V40 码的采样抖动
- **摄像头**：请求 1280×720 理想分辨率，帧缩到最长边不超过 1280 px 后复用同一套识别流程，约每 150 ms 一帧；识别成功后记录方向，下一帧优先尝试该方向
- **批次与去重**：按 `sessionId` 分组、按 `index` 去重；同序号内容不同时保留先到的一份并计数提示；多个批次时自动选择已识别分片最多的一批
- **并发与取消**：还原使用 `pendingFiles` 队列和 `runId` 取消令牌；还原中再次选文件不会丢失，点“清空重来”会停止旧任务
- **粘贴**：只取纯文本；只有 HTML 时解析 `body.textContent`；剪贴板里只有图片时给提示

## 上游依赖与更新检测

页面内嵌的三个库均从 npm 包的 dist 文件**原样内嵌，未改源码**：

| 依赖 | 版本 | 使用的文件 | 仓库 | 许可证 | 文件 SHA-256 |
|---|---|---|---|---|---|
| qrcode-generator | 2.0.4 | `dist/qrcode.js` | https://github.com/kazuhikoarase/qrcode-generator | MIT | `79ec86f82856005b1c887905cfccfcfbec3821ca61c7fd5a952faa5f778f791c` |
| jsQR | 1.4.0 | `dist/jsQR.js`（UMD） | https://github.com/cozmo/jsQR | Apache-2.0 | `bc40c8a15196236b2314db0856f72ca0b49980cd5413b8c852a7349f5fee0859` |
| fflate | 0.8.4 | `umd/index.js`（UMD） | https://github.com/101arrowz/fflate | MIT | `f1207c7b7730d0138d47f46498c8fcfbf55dcfd0a9c76aeafa3c9c1d8b0abc60` |

集成到本仓库时，按当前 npm 最新版本把开发笔记中的 qrcode-generator 1.4.4 升级到 2.0.4、fflate 0.8.2 升级到 0.8.4；jsQR 仍是最新的 1.4.0。页面只使用应用层的 `isDark` / `addData` / `gzipSync` / `Gunzip` / `zipSync` / `unzipSync` 等公开 API，不依赖被修复的 `makeImage` 行列顺序；升级后用 Node 对压缩、解压、ZIP 过滤和二维码版本容量做了冒烟检查。

版本记录在 [upstream.json](upstream.json)，发版时 CI 会运行 `node scripts/upstream.js check`：

- [upstream.json](upstream.json) 记录每个依赖的 `version`、`acknowledgedVersion`、npm 包名、仓库、许可证文件及页面内嵌脚本的 SHA-256
- 脚本用 npm registry 的 `latest` dist-tag 查询上游；上游最新版本必须等于记录的 `version`
- 若上游确实发了新版而这次暂不跟进，把版本填进对应依赖的 `acknowledgedVersion` 并写清原因；这是显式提交，不是静默跳过
- 加这一项检查的同一脚本也继续检查差分补丁器内嵌的 HDiffPatch（GitHub latest release）；找不到最新版本、版本落后或记录与页面 / README / 许可证文件脱节都会让发版失败
- 脚本还会从页面内嵌的 `<!-- vendor:... -->` 块重新计算 SHA-256，防止“记录”和页面实物脱节

升级依赖的步骤：

1. 取得新版本 npm 包的 dist 文件，替换页面中对应 `<!-- vendor:... -->` 标记下的 `<script>` 内容
2. 同步页面底部“许可证”区的版本与许可全文、对应的 `LICENSE-*.txt`、本 README 和 [upstream.json](upstream.json) 的 `version` / `sha256`
3. 在本地运行 `node scripts/upstream.js check`，并运行相关测试
4. 提交后由 CI 再验证；发版时 release workflow 会再次卡版本

## 测试

测试文件：[tests/qr-transfer.spec.js](../tests/qr-transfer.spec.js)，在桌面 Chrome、Pixel 5（Android Chrome）、iPhone 13（WebKit）三种环境下各跑一遍。当前自动化覆盖：

- 初始状态：标题、唯一 `vN` 版本号、默认容量 800 / 纠错 M、输入标签、许可区默认折叠、展开后包含三个依赖的完整版本、无外部请求、viewport 声明、移动端无横向溢出、无未捕获异常
- 生成与还原：用固定文本生成 2 张二维码（容量 100）；预览从 1 / 2 切到 2 / 2 并 `Esc` 退出；下载 `qr-codes-2.zip`；在页面内用 fflate 解包确认 `part-001.png` / `part-002.png`；把 ZIP 上传还原，输出与包含中文、emoji、HTML 样文本、制表符和尾空格的原文完全一致
- 预览翻页：2 张时在 2 / 2 继续点击二维码回到 1 / 2（循环不退出）；点击二维码下方的黑色区域进入下一张；只有点击二维码上方的黑色区域才退出
- 二进制文件：选择二进制文件生成、下载 ZIP、还原后自动下载同名同字节文件，再点“重新下载文件”再次下载；还原视图隐藏文本框与“一键复制”
- Office 还原：用最小 DOCX 验证只识别 image 关系引用的二维码图片（包内未引用的一张被忽略），补齐后还原原文
- 模式切换：文本 / 二进制切换会清空当前输入并隐藏旧结果，二进制模式未选文件时提示“请先选择一个二进制文件”
- 图片导入：只导入第一张时显示“已识别 1 / 2 张”和“还缺第 2 张”；重复导入计数；补第二张后还原成功
- 报错与失效：空文本、M 纠错下容量 2312（提示最多 2311）、容量 0、合法生成后修改文本使结果卡片消失
- 摄像头：拒绝 / 缺少摄像头时给出明确提示且图片 / ZIP 入口仍可用；“已识别 x / y 张”卡片位于取景框上方；再次点击“打开摄像头”会先清空上一次还原结果和输出
- 语言切换：默认中文（`html lang="zh-CN"`、中文标题、`#langBtn` 显示 `EN`）；点按钮后 `html lang="en"`、英文标题、标签 / 按钮 / 估算 / 已生成摘要立即变英文并写入 `localStorage`；`reload` 后保持英文；切回中文并再次刷新保持中文
- 英文默认：用 `test.use({ locale: 'en-US' })` 打开页面，断言 `html lang="en"`、英文标题与关键文案、英文估算，360×740 视口下无横向溢出
- 深色模式：`emulateMedia({ colorScheme: 'dark' })` 前后 body 背景 / 文字、页签、输入框、主按钮背景色发生变化，`meta[name="color-scheme"]` 同时含 `light` 与 `dark`；预览 canvas 保持白底黑码且像素只有纯白与纯黑

开发笔记里还记录过真实摄像头假视频、四个镜像方向、99 张上限、V40、限制解压炸弹和 ZIP 超限条目等验证；这些属于手工验收或页面内部边界，当前 CI 不再使用 FFmpeg 和 Python 生成夹具。真实摄像头、镜像拍照、Chrome 89 实机和 Firefox 仍需人工抽查。

## 已知限制

- **Chrome 89 未实机**：页面按 ES2020 语法和 API 范围静态审查，未在真实 32 位 Chrome 89 上跑过；日常测试使用现代 Chromium / WebKit
- **密集二维码 + 低分辨率截图**：V40 有 177×177 模块，320–390 px 宽的预览截图在 DPR 1 / 2 下每模块只有约 1.6–3.2 设备像素，可能识别失败；直接导入工具生成的 PNG（约 925 px）或更高分辨率拍摄更可靠，建议单张容量控制在 800 字节左右
- **只识别深色码**：为了速度和稳定性统一使用 jsQR 的 `dontInvert`，不识别白码黑底的反色二维码
- **二进制自动下载可能被拦截**：还原完成后的自动下载依赖浏览器对 Blob 下载的处理；若被移动浏览器或隐私模式拦截，点“重新下载文件”重试
- **Office 只取被引用的位图**：DOCX / XLSX / PPTX 只处理 image 关系指向的图片；EMF / WMF 等矢量图和其他媒体不参与还原；加密的 Office 文档不是 ZIP 结构，导入时会提示 ZIP 解析失败
- **失败大图耗时**：完全没有二维码的复杂大图会尝试四个方向和重采样，1600×1200 纯噪声图在现代 Chromium 上约 7.5 秒；正常二维码通常很快命中
- **摄像头环境**：`file://` 下是否允许 `getUserMedia` 取决于浏览器；失败时提示改用图片 / ZIP。多摄像头在首次授权后可通过下拉框切换；iOS / 部分 WebKit 环境的行为可能不同
- **jsQR 的 `onlyInvert` 缺陷**：上游 1.4.0 在 `onlyInvert` 下会访问 `undefined`，页面不使用该选项；这是运行时规避，未修改上游源码
- **无加密**：二维码内容只是 gzip 二进制载荷，任何扫码工具都能取到字节；不提供保密性，也不做隐写
- **普通扫码工具显示乱码**：二进制载荷 + 自定义文件头，需用本工具还原
- **硬上限**：文本或二进制文件（含封装）8 MB；单批 99 张；ZIP / Office 压缩数据 200 MB、单条解压后图片或 `.rels` 32 MB、整包已接受图片与 `.rels` 解压总量 128 MB；gzip 解压另受文件头 `textLen` 的硬限制
- **帧循环在后台标签页会被限速**；`pagehide` 会停止摄像头
- **语言选择在 `file://` / 隐私模式可能不持久**：`localStorage` 不可用或刷新后不保留时，手动切换只对当前页面生效，重新打开按浏览器语言显示；页面只提供简体中文和英文两种界面
- **深浅色只跟随系统**：页面没有手动主题开关；`prefers-color-scheme` 需要 Chrome 76 / Firefox 67 / Safari 12.1，更老的浏览器按浅色显示（按特性支持推算，未实测）

## 浏览器兼容

| 浏览器 | 最低版本 | 卡在哪 |
| --- | --- | --- |
| Chrome / Edge | 89 | 页面按 Chrome 89 的语法 / API 范围设计；布局使用 flex `gap`（Chrome 84+）；真实 Chrome 89 未实机，CI 用现代 Chromium |
| Firefox | 89 | 按所用 API 与 CSS 特性支持推算，**未实测**；CI 矩阵不含 Firefox |
| Safari / iOS Safari | 15 | 页面使用 flex `gap`、CSS 变量、`getUserMedia`、`Blob.arrayBuffer`、`canvas.toBlob` 等；CI 用现代 WebKit 跑核心流程，真机摄像头和大图未实测 |

需要 `TextEncoder` / `TextDecoder`、`Blob`、`URL.createObjectURL`、Canvas 2D、`FileReader`、`File.arrayBuffer`、`crypto.getRandomValues` 和 `navigator.mediaDevices.getUserMedia`（摄像头入口需要）。不使用 ES module、`fetch`、Service Worker、CDN 或外部字体；`file://` 下不依赖跨域资源。不支持 IE。

语言与深色模式额外要求：`prefers-color-scheme`（Chrome 76 / Firefox 67 / Safari 12.1）、`color-scheme`（Chrome 81 / Firefox 96 / Safari 13）；`::file-selector-button`（Chrome 89 / Firefox 82 / Safari 14.1）用于让文件选择按钮跟随主题；`:focus-visible`（Chrome 86 / Firefox 85 / Safari 15.4）只是焦点轮廓的视觉增强，不支持时仍保留 `:focus` 边框变化。以上版本按特性支持推算，Firefox 未实测。

## 许可证

- 页面顶部注释列出内嵌库与版本
- 页面底部“许可证”区可展开查看应用代码、qrcode-generator、jsQR、fflate 的完整许可文本；二维码应用代码按 MIT 分发，版权行是 `Copyright (c) 2026 llllllllqq`
- 子项目目录里同时提供独立完整文本：
  - [LICENSE-qrcode-generator.txt](LICENSE-qrcode-generator.txt)（qrcode-generator 2.0.4，MIT，Copyright (c) 2009 Kazuhiko Arase）
  - [LICENSE-jsqr.txt](LICENSE-jsqr.txt)（jsQR 1.4.0，Apache-2.0；上游 dist 没有版权横幅，文件头和 README 记录了贡献者）
  - [LICENSE-fflate.txt](LICENSE-fflate.txt)（fflate 0.8.4，MIT，Copyright (c) 2026 Arjun Barrett）
- qrcode-generator 文件头提示 “QR Code” 是 DENSO WAVE INCORPORATED 的注册商标；本项目与 DENSO WAVE 无关，也未获得其背书
- qrcode-generator 2.0.4 的 `makeImage` 行列互换修复、fflate 0.8.4 的 ZIP / gzip 修复都属于上游维护；页面没有修改上游源码，后续如果升级或修改，按上面的步骤同步版本、哈希与许可
