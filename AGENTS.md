# AGENTS.md · hellohtml 工作手册

本文件写给在本仓库工作的 AI 代理（也适用于人类贡献者），只记录跨项目的约定、流程和容易踩的坑；功能、用法、实现细节和限制写在根 [README.md](README.md) 与各子项目 README 里，这里不重复。

项目包含若干子项目和 HTML 页面，具体数量以仓库实际内容为准；页面各自使用 `vN`（见 §6）。文档不写死发布版本、子项目 / 页面数量或测试统计，避免每次发版都要同步修改。

动手前建议按顺序读：

1. 根 [README.md](README.md)：项目定位、测试与发布索引
2. 目标子项目的 `README.md`：功能边界、数据行为和已知限制
3. 本文件：约定、流程、常见坑
4. 改测试前，先看 [tests/structure.spec.js](tests/structure.spec.js) 和 [tests/utils.js](tests/utils.js)

本文件里的 `X.Y.Z` / `vX.Y.Z` 是发布版本占位，`vN` 是页面版本占位；执行时替换成目标值。发布版本、子项目 / 页面数量、测试统计等易变数字不写死（或写成占位符），避免每次发版反复改文档。

## 1. 不可协商的约定

1. **单文件、零依赖、离线可用**：每个页面就是一个 `.html`，CSS / JS / 图标全部内联，双击 `file://` 能打开，不依赖构建、npm 包、CDN、后端或网络。
2. **不擅自删功能、改需求**：用户要“低视觉门槛”就只降视觉门槛；要“加检测”就不要顺手改提醒规则。拿不准先问。
3. **游戏子项目默认不动**：`21点游戏`、`击鼓传花游戏`、`文字颜色游戏`、`生日老虎机游戏` 本身就是卖视觉效果，除用户明确要求或明确的功能性 bug 外，不重排样式、不改玩法；改到页面时只按规则更新该页版本号。
4. **工具类项目优先兼容性**：`身份证拼接器`、`音视频剪切器`、`音频发生器`、`提醒器` 在不牺牲功能的前提下尽量少用抬高浏览器门槛的 CSS：能用 margin 就不依赖 flex `gap`，能用 `padding-top` 比例盒就不依赖 `aspect-ratio`。
5. **发布版本与页面版本分离**：发布标签继续用 `vX.Y.Z`；每个页面正文的版本是 `vN`，等于该 HTML 自创建以来的提交次数，只在该页有新提交时增加。发布时不再把所有页面升到同一版本。
6. **验证优先交给云端 CI**：默认不在本地装浏览器跑全量 Playwright；本地最多单跑一个 spec 定位问题，结论以 GitHub Actions 为准。
7. **文档如实写限制**：做不到的事、会晚几十秒的事、哪些浏览器不支持，写进 README 的“已知限制”，不要用模糊说法糊过去。
8. **交付说人话**：对用户用中文汇报，先给结果、链接和测试数字，再补充实现细节。
9. **第三方代码必须声明许可证**：页面里嵌入了外部项目编译出的 WebAssembly 或源码片段时，HTML 里（顶部注释 + 页面底部可展开的许可全文）和子项目目录里（`LICENSE-<项目>.txt`，有多个依赖时每个依赖一份）都要声明原项目版权行与许可全文，并在子项目 README 里单列说明。上游版本要记录并在发版时校验：当前 `差分补丁器` 内嵌 HDiffPatch（GitHub latest release），`文本传输器` 内嵌 qrcode-generator / jsQR / fflate（npm latest）；记录见各自 `upstream.json`，由 `scripts/upstream.js` 统一校验，新项目接入时沿用同一检查。
10. **软件类子项目必须具备多语言、自动深色模式和 Chrome 89 兼容**：子项目目录名以「器」结尾的属于软件类（如 `差分补丁器`、`提醒器`、`文本传输器`、`文本编解码器`），必须提供简体中文 / 英文两套界面（中文浏览器默认简体中文，其他语言默认英文）、跟随系统的自动深色模式，并至少兼容 Chrome 89；名称以「游戏」结尾的属于游戏类（如 `21点游戏`、`生日老虎机游戏`），不受这三条限制，按第 3 条保持原样。详细门槛见 §1.2，新增或修改软件类页面时按 §10 自检。

这些取舍是刻意的：单文件 + 离线方便分发；发布标签保证同一个发布批次、页面版本各自反映该文件提交次数；云端 CI 不依赖本机浏览器，但每轮要等几分钟；发布包只含 HTML，所以 `21点游戏/bg.jpg` 不在包里。游戏卖观感、工具卖“在哪都能打开”，两类不要互相套用。

### 1.1 多机维护

本地 `main` 可能落后于远端。**动手前先拉取比较，禁止在旧基线上改完直接合并 / 发版**：

```bash
git fetch origin
git rev-list --left-right --count main...origin/main   # 左：本地领先；右：远端领先
```

- 输出 `0  3`：本地落后 3 个提交，先 `git pull --ff-only origin main` 再动手
- 输出 `0  0`：和远端一致，可以开始
- 推之前再 `git fetch origin`；发现分叉先沟通，不要强推

### 1.2 软件类子项目的能力门槛

类别只看子项目目录名：以「器」结尾的是软件类（`差分补丁器`、`提醒器`、`文本传输器`、`文本对比器`、`文本编辑器`、`文本编解码器`、`身份证拼接器`、`音视频剪切器`、`音频发生器`），以「游戏」结尾的是游戏类（`21点游戏`、`击鼓传花游戏`、`文字颜色游戏`、`生日老虎机游戏`）。**每个软件类页面（包括未来新增的）都必须同时满足下面三项，缺一项视为未完成**；游戏类不受限制。

**多语言（简体中文 / 英文）**

- 两套完整界面文案：默认读取 `navigator.languages[0] || navigator.language`，首项以 `zh` 开头（`zh-CN`、`zh-TW`、`zh-HK` 等）显示简体中文，其他语言或取不到时显示英文；`<html lang>` 同步为 `zh-CN` / `en`，`document.title` 跟随切换。
- 页面标题区提供可点击的 `<button id="langBtn" type="button">`：中文界面显示 `EN`，英文界面显示 `中文`，`aria-label` 随语言变化。点击后立即切换并把选择写入 `localStorage` 的 `hellohtml-lang`（值为 `zh` / `en`，读写包 `try/catch`），刷新后保持；没有记录时按浏览器语言，不强制写存储。该 key 在所有软件页面共用，同源下语言选择保持一致。
- 静态文案用 `data-i18n` 键 + 词典，动态文案（状态、错误、确认框、toast、文件框提示、Worker 返回的消息等）统一走翻译函数；切换语言时**已经显示的内容要立刻更新**，不能等下一次操作。英文按真实英文撰写，不写拼音；英文变长后 360px 宽仍不得横向滚动。
- 不翻译：协议 / 数据格式常量、存储 key、内部标识、用户输入内容、编码名（`UTF-8` 等）、容器 / 编解码格式名（`MP4`、`WAV` 等）、第三方库源码和许可证正文（许可区标题可以翻译）、`class="ver"` 标记。下载文件名的既有生成规则保持兼容；确需本地化时同步更新测试和 README。

**自动深色模式**

- `<meta name="color-scheme" content="light dark">`，CSS 用变量 + `@media (prefers-color-scheme: dark)` 覆盖全部界面颜色；跟随系统自动切换，不提供手动主题开关（不需要“深浅色”按钮）。卡片、输入、按钮、弹层、toast、滚动条、焦点、提示 / 警告 / 错误、选中态都要可读；参考 `文本传输器/qr-transfer.html` 与根主页 `index.html` 的变量 + dark 覆盖写法。
- JS / Canvas 写死的颜色要读取 CSS 变量，或在 `matchMedia('(prefers-color-scheme: dark)')` 变化时重绘；二维码 / 条码画布必须保持白底黑码可扫描，用户上传的图片和证件预览不得反色。不得为了深色模式引入外部资源、构建步骤或新依赖。

**至少兼容 Chrome 89**

- 语言切换和深色模式本身不得使用高门槛写法：不用 `:has()`、`<dialog>`、CSS nesting、高于 §5.4 门槛的布局特性；`accent-color`、`:focus-visible` 只能作为视觉增强。布局和主功能在缺少这些特性时仍要可用。
- 既有页面原本承诺的更低门槛（如 `提醒器` / `身份证拼接器` 的 Chrome 89）不能被这次改造破坏。

**测试与文档**

- 每个软件页面 spec 至少新增：`test.use({ locale: 'en-US' })` 的英文默认为例（断言 `<html lang="en">` 与关键英文文案）、`#langBtn` 切换 + reload 保持 + 切回中文、`page.emulateMedia({ colorScheme: 'dark' })` 前后背景色变化且 `meta[name="color-scheme"]` 含 `dark`。原有中文基线用例（全局 `locale: 'zh-CN'`）必须继续通过。
- 子项目 README 增加“界面语言与深色模式”说明（默认规则、切换按钮、`hellohtml-lang`、切换后哪些内容更新、不翻译的内容、深色模式行为 / 不反色的部分、`file://` 下 localStorage 可能不持久等限制），测试章节列出新增用例，浏览器兼容表补 `prefers-color-scheme`（Chrome 76 / Firefox 67 / Safari 12.1，按特性推算）。根 README 的测试覆盖也要提到语言 / 深色覆盖。

> 游戏类子项目（名称以「游戏」结尾）不做这些要求，也不要为了“统一”去改它们的语言、深色模式或动效。

> 根主页 `index.html` 虽然不属于任何子项目，也按同一套约定支持中英双语（`#langBtn`、`hellohtml-lang`、`<html lang>` 与标题 / 描述同步）和自动深色模式；修改主页时要同样补语言与深色测试，`tests/home.spec.js` 已覆盖。

## 2. 常用命令

| 目的 | 命令 |
| --- | --- |
| 按 Git 历史校验每个页面的 `vN` | `npm run version:check`（需要完整历史，提交后运行） |
| 提交前同步页面版本号 | `npm run version:sync`（写入本次提交后的值，之后必须提交） |
| 动手前确认本地是否落后远端 | `git fetch origin && git rev-list --left-right --count main...origin/main` |
| 看最近的 CI / Release 运行 | `gh run list --repo llllllllqq/hellohtml --limit 5` |
| 看某次运行的结果 | `gh run view <run-id> --repo llllllllqq/hellohtml` |
| 只看失败日志 | `gh run view <run-id> --repo llllllllqq/hellohtml --log-failed` |
| 等某次运行结束 | `gh run watch <run-id> --repo llllllllqq/hellohtml --exit-status`（一次长等待，见 §2.1） |
| 看某个 Release 的附件 | `gh release view vX.Y.Z --repo llllllllqq/hellohtml --json assets` |
| 校验各子项目内嵌的第三方依赖是否落后上游 | `node scripts/upstream.js check`（发版时 CI 自动跑） |
| 本地单跑一个 spec（仅当已装好浏览器） | `npx playwright test tests/xxx.spec.js --project=desktop-chromium` |
| 云端编译差分补丁器 wasm | 改 `差分补丁器/wasm-build/**` 后推 main，或 `gh workflow run wasm.yml --repo llllllllqq/hellohtml --ref main`（输入没变时复用缓存） |
| 取回云端构建的页面（页面过期时） | `gh run download <run-id> --repo llllllllqq/hellohtml -n wasm-built-page -D /tmp/wasm-page`，替换 `差分补丁器/hdiffpatch-ultralow.html` 后运行 `npm run version:sync` 并提交 |
| 本地重编差分补丁器 wasm（一般不用） | `cd 差分补丁器/wasm-build && ./verify.sh`（说明见该目录 `README.md`） |

日常验证放在云端；本机没装浏览器时，不要为了“验证一下”去 `npm ci` + `npx playwright install` 跑全量，直接推分支让 CI 跑，成本更低也更接近最终环境。wasm 编译也一样：默认交给 `wasm.yml`，不要在本地装 clang 重编，只有排查构建脚本时才需要本地 `verify.sh`。

### 2.1 等 CI 与取证：一次完成

云端的 Playwright 一次大约 4 分钟。**等它跑完只等一次、看结果只取一次**，不要按分钟反复轮询，也不要把整份日志搬进上下文。

- 一次长等待：推送或打标签后先拿 run id，再等一次就完。放后台时用一次 `job_output(job_id, wait=true, timeout_ms=600000)`，不要另写循环；一次结束后再取证据。
- `gh run watch` 偶发 `unexpected EOF` 时，改成一次足够长的 `sleep` 后单次 `gh run view <run-id> --json status,conclusion`；仍然拿不到才低频重试（间隔 ≥ 60 秒），并在汇报里说明。较老的 `gh` 不支持 `--compact`，不要依赖它；有些环境需要在命令前加 `XDG_CACHE_HOME=/tmp/ghcache`。
- **到终态后一条命令取齐证据**，不要拆成好几次调用：

  ```bash
  echo '== run';      gh run view <run-id> --repo llllllllqq/hellohtml --json status,conclusion,jobs \
                        --jq '{status,conclusion,jobs:[.jobs[]|{name,conclusion}]}'
  echo '== counts';   gh run view <run-id> --repo llllllllqq/hellohtml | grep -E '[0-9]+ (passed|skipped|failed)'
  echo '== release';  gh release view vX.Y.Z --repo llllllllqq/hellohtml --json assets,tagName \
                        --jq '{tag:.tagName,assets:[.assets[]|{name,size}]}'
  echo '== latest';   gh api repos/llllllllqq/hellohtml/releases/latest --jq .tag_name
  ```

  这里要取齐的“证据”包括：状态与结论、各 job 的结论、测试统计（passed / skipped / failed）、Release 附件与最新 tag、HTML 数量（`git ls-files '*.html' | wc -l`）和页面版本校验（`npm run version:check`），能并到同一条命令的就并进去。
- **失败时只读失败附近**：先 `gh run view <run-id> --repo llllllllqq/hellohtml --log-failed`，再用 `grep -n -C 5` 或 `tail -n 100` 截到报错用例和失败断言那几行；需要单个 job 的尾部就 `gh run view --job <job-id> --log | tail -n 120`。只有片段不够判断时才下载 `playwright-report` artifact 看 trace / screenshot。**不要把 `gh run view --log` 的整份输出贴进上下文。**

### 2.2 少调用、少重复上下文

这部分直接影响 AI 代理的 token 消耗，但省 token 不等于省验证。

- 能并行的独立读取、编辑和检查放在同一轮发出；多个文件编辑优先一个 `apply_patch`，互不依赖的 shell 检查合成一条命令。
- 长文档先 `grep` 定位再按需 `read` 区段；读过后不重复读，编辑前仍须先读真实文件。不要把整份日志或大文件整块贴进上下文。
- `AGENTS.md` 等自动加载的说明文件改一次就会整份重注入；修改集中到最后一次性完成。不要并行跑会互相覆盖的格式化 / 生成命令，改完看 `git diff` 确认没有无关文件。
- 临时文件放工作区，用完删掉，不要留在仓库里。
- 同一任务能一次推送 / 一次 CI 验证的就不要拆成多次；每次等待和返回都是一次新的模型调用。该跑的验证仍要跑。

## 3. 目录结构

```text
.
├── AGENTS.md                 # 本文件
├── README.md                 # 项目总览、版本规则、测试与发布说明
├── CHANGELOG.md              # 每次发版的更新记录（按版本倒序）
├── index.html                # GitHub Pages 主页：工具 / 游戏两个标签的子项目索引
├── .nojekyll                 # GitHub Pages 关闭 Jekyll，按原样提供文件
├── package.json              # 只有 Playwright 与版本脚本，没有运行时依赖
├── playwright.config.js      # 3 个 project：桌面 Chrome / Pixel 5 / iPhone 13
├── scripts/
│   └── versions.js           # 按 Git 历史管理各页面的 class="ver" vN 版本号
├── tests/
│   ├── structure.spec.js     # 仓库结构自检（README、版本号、根 README / 主页表格）
│   ├── home.spec.js          # 根主页的加载、布局与入口跳转
│   ├── utils.js              # 横向溢出、viewport 断言
│   ├── server.js             # 测试用静态文件服务器
│   ├── fixtures/             # 剪切器的媒体夹具（已提交，CI 不需要 ffmpeg）
│   ├── utils/                # 容器解析、剪切辅助
│   └── <subproject>.spec.js  # 每个子项目一个测试文件
├── .github/workflows/
│   ├── ci.yml                # push main / PR / release published / 手动
│   ├── test.yml              # 可复用的 Playwright 测试
│   ├── wasm.yml              # 差分补丁器 wasm 云端编译（按输入哈希缓存）
│   └── release.yml           # 推 v* 标签后校验版本、打 HTML 包、发 Release
└── <子项目>/
    ├── <page>.html           # 单文件成品
    └── README.md             # 每个子项目必须有
```

子项目目录用中文名，页面文件用语义清晰的英文 kebab-case（例如 `音频发生器/tone-generator.html`）。一个子项目可以有多个页面（`21点游戏`、`音视频剪切器`），但一个页面必须自带全部代码。

## 4. 新增一个子项目的标准流程

1. 建中文子项目目录，放入英文 kebab-case 的单文件 HTML；从外部文件改造时先通读，保留功能，删掉统计、追踪、外部请求。除 `提醒器/config.txt`、`21点游戏/bg.jpg` 这两个可选文件外，页面不依赖同目录其他文件。
2. 套 §5 的页面规范：`lang`、`charset`、viewport、`color-scheme`，页面可见标题里恰好一个版本标记，`<title>` 不带版本号。
   - 软件类（名称以「器」结尾）：同时按 §1.2 补齐中英双语、自动深色模式和 Chrome 89 兼容，写进页面、README 和测试；游戏类不要求。
3. 写子项目 README（§8.1）和 `tests/<subproject>.spec.js`（§7）；用到第三方代码时按 §1 第 9 条处理。
4. 更新根 README（§8.2）和根主页 `index.html` 的工具 / 游戏标签（列出新页面链接）；文档里不写死当前发布版本、子项目 / 页面数量或测试统计。
5. 补 CHANGELOG、运行 `npm run version:sync`、验证后提交发版（§6、§9）。

## 5. 单文件页面规范

### 5.1 基本骨架

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>功能名 · 一句话定位</title>
<style>/* 全部内联 */</style>
</head>
<body>
  <h1>功能名 <span class="ver">vN</span></h1>
  <!-- 页面内容 -->
<script>/* 全部内联 */</script>
</body>
</html>
```

- `color-scheme` 要和页面底色一致：白底写 `light`，深色底写 `dark`；软件类页面写 `light dark` 并按 §1.2 实现自动深色模式。不写会让输入框、滚动条、表单控件在部分浏览器里反色。
- 工具类页面不要加 `user-scalable=no`；游戏为了拖动 / 双击体验可以加。
- 新页面尽量保持一个 `h1`，正文用 `h2/h3`；现有页面（例如提醒器的 `.hd-title` 容器）不强制回改。

### 5.2 版本标记

- 每页**有且只有一个** `class="ver"` 的元素，内容是 `vN`（例如 `v12`，不带括号），N 是该 HTML 自创建以来的提交次数。
- 位置在页面可见的标题区域（`h1` 里或页面标题容器里），不要只写在注释或 `<title>` 里。
- 不要用 `id="ver"`、`data-version` 等其它写法，`scripts/versions.js` 只认 `class="ver">vN<`。版本号由脚本根据 Git 历史写入，不要手改成别的数字。
- 测试里断言版本号用正则 `/^v\d+$/`，**不要写死当前版本号**，否则页面每次提交都会误报。

### 5.3 离线与 `file://`

- 不引用 CDN、外部字体、外部图标库、外部音频 / 视频；图标用内联 SVG 或字符。
- 不在运行时 `fetch` / `XMLHttpRequest` 本地文件；`file://` 下会被 CORS 拦住。需要读文件就用 `<input type="file">` + `FileReader`。
- 不使用 Service Worker；本项目没有后台进程，页面关掉就结束。
- 系统通知只在 http(s) 下可用，`file://` 下要降级为页内弹层 / 标题闪烁，并在 README 写明。
- 页面里的链接、下载文件名、导出内容都用相对路径或 Blob，不依赖服务器。

### 5.4 浏览器兼容

先确定页面要支持到哪一档，再决定能不能用某个特性。常用门槛：

| 特性 | Chrome | Firefox | Safari |
| --- | --- | --- | --- |
| `async/await` | 55 | 52 | 10.1 |
| `clamp()` | 79 | 75 | 13.1 |
| flex `gap` | 84 | 63 | 14.1 |
| `:focus-visible` | 86 | 85 | 15.4 |
| `aspect-ratio` | 88 | 89 | 15 |
| `accent-color` | 93 | 92 | 15.4 |

- **布局和主功能**不能依赖高门槛特性；能换就换（flex `gap` → 子元素 margin；`aspect-ratio` → `padding-top` 比例盒）。
- `:focus-visible`、`accent-color`、动画细节这类**纯视觉增强**可以用，但要接受旧浏览器只是“不够好看”，不能因此不可用。
- 确实用了抬高门槛的特性时，在子项目 README 的“浏览器兼容”表里写清最低版本和“卡在哪”。
- Firefox 不在 CI 矩阵里，兼容表要注明“按特性支持推算”，不要写成已实测。

### 5.5 布局与移动端

- 目标宽度按 360–390px 检查；所有页面都必须通过 `expectNoHorizontalScroll`。
- 容器加 `box-sizing: border-box`；flex 子项加 `min-width: 0`，防止长单词 / 长数字把布局撑破。
- 长文件名、长提醒内容、大数字要能换行或截断，不能撑出屏幕。
- 固定像素宽度只用在确实不会溢出的小控件上；大块区域用 `max-width` + 百分比。
- Canvas 要按 `devicePixelRatio` 设置像素尺寸，避免模糊；同时处理容器缩放。
- iOS Safari 的 `100vh`、安全区、日期输入样式和桌面不同；用 `viewport-fit=cover` 时记得留 padding。

### 5.6 交互与可访问性

- 新增 / 改动的输入要有可见的 `<label>` 或 `aria-label`；按钮优先用 `<button>`，不要新造可点击的 `div`。
- 键盘可达：Tab 能走到主要控件；`Esc` 关闭弹层；输入框聚焦时不要让全局快捷键抢按键。
- 焦点样式不要直接 `outline: none` 而不给替代；至少保留 `:focus` 或 `:focus-visible` 的可见反馈。
- 危险操作（删除、覆盖导入）要二次确认；优先用页内弹层。现有页面（提醒器）用的是原生 `confirm`，测试要处理 dialog，不要为了统一去改它的交互。
- 加载 / 处理中要禁用按钮并给状态文字，避免重复提交。
- 错误提示要具体（哪个文件、什么原因），不要只写“失败”。

### 5.7 声音、媒体与清理

- `AudioContext` 必须在用户手势后创建或 `resume()`（它可能以 `suspended` 状态启动）；不要页面一打开就自动出声；兼容 `window.AudioContext || window.webkitAudioContext`。
- iOS Safari 对自动播放更严格，测试里要模拟“先点一下状态条 / 播放按钮”的路径。
- 页面卸载（`pagehide`）时停止振荡器、断开节点、关闭音频上下文；页面只是隐藏时不要误停正在播放的声音，除非产品明确要求。
- 后台标签页定时器会被限速到约 1 分钟，不要承诺“后台也能准点”。
- Blob URL 用完 `revokeObjectURL`，否则长时间使用会漏内存。
- 大文件处理尽量分片 / 流式，不要把整个文件复制多份；下载用 `Blob` + `<a download>`。

### 5.8 数据与安全

- 只在功能确实需要时持久化；能内存里解决的（比如音频发生器的频率）刷新即恢复默认，并在 README 写明。
- 持久化 key 要带项目前缀，避免和同源其它页面冲突；读写包 `try/catch`，配额满或隐私模式要能降级。
- 用户输入渲染到页面前先转义，优先 `textContent`，不要拼 `innerHTML`。
- 不发送任何用户数据；不引入第三方统计。
- 导入备份 / 配置时校验结构，损坏文件要给明确提示，不能整页崩掉。

## 6. 版本号规则（最容易出错）

- **发布版本与页面版本分开**：发布版本继续用 `vX.Y.Z`（Git 标签、Release 标题和附件名）；页面版本写作 `vN`，两者不需要相等，也不要求各页面彼此相同。
- **AI 决定发布版本号（X.Y.Z）的约定**（不是硬性 CI 校验项，不要为它增加检测或限制）：
  - X：只能由用户明确命令修改，AI 不得擅自修改。
  - Y：HTML 子项目有增减时修改，或用户要求时修改。
  - Z：日常修复、完善子项目时使用。
- 页面版本的唯一事实来源是每个 HTML 的 `class="ver">vN<`，不是 `package.json` 的 `version`（占位，不参与发版）。
- **N 的定义**：该文件（按当前路径）自创建提交以来被提交修改的次数，创建提交算第 1 次。只改某页时只让该页的 N 加 1；没改的页面保持原值。页面改名或移动后按新路径重新计数。
- **本次提交本身也会计数**：页面改动要在同一次提交里写入 N+1，用脚本准备，不要手写：

```bash
npm run version:sync   # 提交前：给有改动或标记过期的页面写入下一提交值
git add -A && git commit ...
npm run version:check  # 提交后：按 HEAD 历史逐页核对
```

  `version:sync` 不会提交；写入的值只有在本次提交完成后才与历史一致。若改用 amend/squash 或改写已推送历史（rebase/强推），计数会变，需重新 sync 并提交；CI 会先拦下。
- **只改文档、没动页面**时：页面版本全部不动，也不打标签（沿用现有惯例）。
- 根目录的 `index.html`（GitHub Pages 主页）同样作为页面参与版本计数，修改它时也要按上述流程更新 `vN`。
- 计数依赖完整 Git 历史：本地浅克隆先 `git fetch --unshallow`；CI checkout 必须 `fetch-depth: 0`（仓库的 workflow 已设置）。PR 合并引用/Squash merge 的最终次数以最终提交和 `main`/Release 的检查为准。
- 旧的 `npm run version:set` 已移除，不要再按“全部页面统一升版”操作。测试断言不要写死版本号。发版流程见 §9。

## 7. 测试范式

### 7.1 组织方式

- 每个子项目一个 spec：`tests/<subproject>.spec.js`；一个子项目有多个页面时，在同一个 spec 里用 `test.describe` 分组（参考 `21-dian.spec.js`）。
- 用例描述用中文，写“用户看到什么 / 做什么”，不要写“调用 xxx 函数”。
- 页面路径统一 `const PAGE = encodeURI('/子项目/页面.html')`，中文目录必须 `encodeURI`。
- 公共断言放 [tests/utils.js](tests/utils.js)：`expectResponsiveViewport`、`expectNoHorizontalScroll`。
- 仓库级约束放 [tests/structure.spec.js](tests/structure.spec.js)，新增子项目后它应该自动覆盖到。

### 7.2 首个用例

每个 spec 的第一个用例至少覆盖初始状态、移动端布局和没有未捕获异常（下面只示意核心部分）：

```js
const { test, expect } = require('@playwright/test');
const { expectNoHorizontalScroll, expectResponsiveViewport } = require('./utils');
const PAGE = encodeURI('/子项目/页面.html');

test('初始状态：默认值正确，移动端不横向溢出', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(PAGE);
  await expect(page.locator('.ver')).toHaveText(/^v\d+$/);
  await expectResponsiveViewport(page);
  await expectNoHorizontalScroll(page);
  expect(errors).toEqual([]);
});
```

### 7.3 让测试可复现

- 涉及定时器 / 日期：用 `page.clock.install()` / `pauseAt()` / `runFor()`，不要真的 `waitForTimeout(5000)`。
- `page.clock.setSystemTime()` 只改系统时间，**不会触发定时器**；要让定时器跑，必须再 `runFor()`。
- 假时钟要在 `page.goto()` 之前安装；假时钟会影响 `requestAnimationFrame` / 动画，canvas 类断言用 `expect.poll`，不要假设一帧就画好。
- 涉及随机：用 `page.addInitScript` 固定 `Math.random` 的种子（参考 `21-dian.spec.js` 的 `freezeRandom`）。
- 动画 / 音频重建确实需要等一点的，用 `expect.poll` 或短 `waitForTimeout`，并注释原因；不要用长睡眠掩盖竞态。

### 7.4 常见测试技巧

- **range 输入**：`fill()` 对 `input[type=range]` 不生效，用 `evaluate` 改 `value` 再派发 `input` 事件。
- **Web Audio**：桌面端用 `addInitScript` 包一层 `AudioContext.prototype.createOscillator` / `createBufferSource` 计数，验证“播放真的创建了音源、停止后复位”；移动端跳过这类引擎测试。
- **上传**：优先用 `setInputFiles({ name, mimeType, buffer })` 造小文件；需要真实容器时用 `tests/fixtures/` 里已提交的夹具。
- **下载**：先 `const dl = page.waitForEvent('download')`，再点按钮，最后 `await dl` 并读文件内容 / 文件名。
- **确认框**：页面用 `window.confirm` 时，先注册 `page.on('dialog', (d) => d.accept())` 再点击，否则测试会挂起。
- **多标签页**：用 `context.newPage()` 开第二个页面；两个页面的假时钟要各自推进，不能让一个页面无限等待另一个。
- **移动端 / 桌面端分流**：桌面能力用 `test.skip(isMobile, '只在桌面端跑')`；只测移动端用 `test.skip(!isMobile, '仅在移动端 project 运行')`。
- **WebKit 点击**：对点击位置更挑剔；按钮别用伪元素盖住，必要时点可见的父元素或先滚动到视口。
- **IndexedDB**：写入是异步的；断言“刷新后还在”之前要等 UI 状态，不要立刻 reload。
- **语言与深色**：全局 `locale: 'zh-CN'` 是中文基线；测英文默认用 `test.describe` 内 `test.use({ locale: 'en-US' })`，测深色用 `page.emulateMedia({ colorScheme: 'dark' })` 前后比较 `getComputedStyle(document.body).backgroundColor`（页面要有显式背景色）；手动切换记得点 `#langBtn` 后 `page.reload()` 验证 `localStorage` 保持。用法见 §1.2。

### 7.5 运行与判读

- CI 固定跑三个 project：`desktop-chromium`、`mobile-chrome`、`mobile-safari`；移动端会跳过桌面专属用例，所以有大量 skipped 是正常的。测试统计（passed / skipped / failed）以本次 CI 输出为准，不在文档里写死。
- 失败时先看 `gh run view <id> --log-failed`，只截失败附近的片段（`grep -C` / `tail -n`），不要整份日志；需要细节再下载 `playwright-report` artifact，看 trace / screenshot。等 CI 与取证据按 §2.1 做，不要轮询。
- 不要为了让测试变绿而放宽断言、加无理由的 `waitForTimeout` 或把真实 bug 标成 skip；如果只是环境差异，写清楚原因。
- 修 bug 时先加一条能复现的回归用例，再修；用例名写清症状（例如“另一个标签页接管后，原页面不再响铃”）。

## 8. README 范式

### 8.1 子项目 README

每个子项目必须有 `README.md`，一级标题，且提到本目录的页面文件名，否则结构测试会失败。工具类推荐章节：

```text
# 名称 · English Name
一句话定位 + 页面文件 + “零依赖/离线”声明（不写页面体积、哈希这类易变数字）
## 功能
## 用法（含快捷键）
## 数据与状态（存哪、是否上传、刷新后怎样）
## 测试
## 已知限制（如实说明）
## 浏览器兼容（表格：浏览器 / 最低版本 / 卡在哪）
```

游戏类可以用 `玩法`、`实现细节`、`测试`、`已知限制`、`浏览器兼容`，不必硬套工具类章节。

写作要求：

- 数字要具体：频率范围、功能上限（例如可处理的文件大小上限）、支持格式、超时时间，不要写“很快”“较大”。
- 测试章节要指向 `tests/xxx.spec.js`，并列出覆盖点。
- “已知限制”写真实会发生的降级：后台限速、必须点一次、`file://` 没有通知、iOS 差异等。
- “浏览器兼容”写“最低版本 + 卡在哪”，不要只写“建议使用最新版”。
- 不要承诺做不到的事；不确定就写“未实测”。

### 8.2 根 README

根 README 是索引，改动时同步：

- “项目结构”表格加一行 `[子项目](子项目/)`（新增子项目时）
- “测试覆盖”列表加上新子项目；不要更新子项目 / 页面数量——文档不写死数量
- 发布版本示例统一用 `vX.Y.Z` 占位，不按当前发布版本改写；页面版本使用 `vN` 占位，不需要逐页维护具体数字
- 如果新增了目录或测试文件，补对应说明
- 根主页 `index.html` 的工具 / 游戏标签同步新增或修改的页面入口（`xx器` 归工具、以「游戏」结尾归游戏；结构测试会检查每个子项目页面都有链接）
- 每次发版同步 `CHANGELOG.md` 顶部的版本记录

## 9. CI/CD 与发版

### 9.1 流水线怎么跑

- `ci.yml`：push 到 `main`、PR、Release published、手动触发都会调用 `test.yml`。只改 `AGENTS.md`、`CHANGELOG.md`、`LICENSE` 的推送 / PR 不触发 CI（`paths-ignore`），因为没有任何测试读这三个文件；`README.md` 故意不忽略，`tests/structure.spec.js` 会校验它。纯这类改动不需要浏览器测试，核对链接和文档即可；需要验证时去 Actions 手动「Run workflow」。只含这些路径的 PR 若启用了分支保护，必填检查会一直等（本仓库主要直推 main）。
- `test.yml`：checkout 使用 `fetch-depth: 0`（页面版本要数完整历史），先运行 `npm run version:check`，再在固定 `mcr.microsoft.com/playwright:v1.64.1-noble` 容器里 `npm ci` 后跑 `npx playwright test`，上传报告 artifact。
- `wasm.yml`：只在 `差分补丁器/wasm-build/**` 或自身变化、以及手动触发时运行；按构建输入哈希缓存复用 wasm（命中则跳过安装 clang、下载上游和编译），未命中才在 `ubuntu-24.04` 用 clang/lld 18 编译并跑编码检查与三个 Node 回归。构建结果与页面不一致时上传 `wasm-built-page` artifact 并失败，**不自动提交**；本地只需要下载页面产物和 git 操作，不要手改页面里的 Base64。缓存键故意不含 `worker-src.js`：只改 Worker 时会复用 wasm 再重新内嵌比对页面；要强制重编就改缓存键里的工具链标记或删掉 Actions 缓存。
- `release.yml`：推 `v*` 标签后，先跑测试，再校验标签为 `vX.Y.Z` 并运行 `npm run version:check` 逐页核对 `vN`，然后用 `git archive HEAD -- '*.html'` 打 zip，最后 `gh release create`（已存在则只更新附件）。

### 9.2 一次完整发版

```bash
# 1. 改代码 + 测试 + README
# 2. 页面有改动时，提交前同步页面版本（写的是提交后的值）
npm run version:sync

# 3. 在 CHANGELOG.md 顶部补本次版本记录
#    格式：## [x.y.z] - YYYY-MM-DD，写新增/变更/修复/测试

# 4. 提交并推 main
git status --short
git add -A
git commit -m "Add <功能>; bump to vX.Y.Z"
git push origin main

# 5. 本地复核 + 等 main 的 CI 绿（见 §2.1 的一次长等待），再打标签
npm run version:check
git tag vX.Y.Z
git push origin vX.Y.Z
```

- 从 v1.6.0 起，**每次发版都必须更新 CHANGELOG.md**：在顶部新增 `## [x.y.z] - YYYY-MM-DD`，列出新增、变更、修复和测试结果；只改代码不改日志视为未完成。
- 提交信息用英文祈使句，带子项目 / 动作；发版时在末尾写 `bump to vX.Y.Z`。例如：
  - `Add audio tone generator subproject; sync page versions`
  - `Reminder: detect browser suspend/freeze and catch up on wake; bump to vX.Y.Z`
  - `Fix duplicate ringing when another tab takes over the reminder ownership`
- 标签一旦推送就不要移动 / 强推；发现版本或内容错了，先停下来问用户，不要静默改标签。
- `release.yml` 在打包前会跑 `node scripts/upstream.js check`：每个 `upstream.json` 记录的依赖版本必须等于上游最新版本（GitHub latest release 或 npm latest），否则发版失败。上游确实发了新版且这次不跟时，先把版本填进对应依赖的 `acknowledgedVersion`（老格式仍写在顶层；这是一次明确提交，不是跳过）；不要为了发版去改脚本或删步骤。
- Release 的 zip 只包含 `*.html`（含根目录 `index.html` 主页），**不含 README、测试、`bg.jpg`**；`release.yml` 会显式检查根主页在包里，`21点游戏` 的自定义背景不在包里是已知行为，README 里已说明。
- 新文件必须先 `git add`；`git archive` 只打包已跟踪文件。
- 发版时不更新文档里的易变数字（发布版本 / 子项目 / 页面数量 / 测试统计都用占位符或不写）；页面版本不要求统一，不要新增逐页版本同步表；`AGENTS.md` 的修改尽量集中到这一次完成。

### 9.3 Release notes

`release.yml` 的 `--generate-notes` 只是兜底；实际发布时写中文说明，结构参考：

```markdown
## 新增 / 变更
- 一句话说清用户能得到什么

## 测试
CI：X passed / Y skipped，三种环境全绿。

## 版本
发布版本 vX.Y.Z；页面版本按各自提交次数显示为 vN，不随发布统一升级。

## 附件
`hellohtml-vX.Y.Z-html.zip`：N 个 HTML 页面，保留子目录结构。
```

Release 已创建时用：

```bash
gh release edit vX.Y.Z --repo llllllllqq/hellohtml --notes-file notes.md
```

### 9.4 发布后验收

至少确认这四件事：

1. `gh release view vX.Y.Z --json assets`：附件名、大小正确，只有一个 zip。
2. zip 内 HTML 数量等于 `git ls-files '*.html' | wc -l`，且包含根主页 `index.html`（release workflow 已校验，但人工再看一眼）。
3. `npm run version:check` 本地通过（CI 已跑过，用于核对）。
4. 确认它是最新 Release（`gh api repos/llllllllqq/hellohtml/releases/latest --jq .tag_name`），说明文字没有残留旧版本号。

## 10. 完成定义（Definition of Done）

一次页面改动至少满足：

- [ ] 页面双击 `file://` 能打开，控制台无未捕获异常
- [ ] 移动端 360–390px 无横向滚动，主要按钮可点
- [ ] 恰好一个 `class="ver">vN<`，`<title>` 不含版本号
- [ ] 新功能 / 修复有对应用例，旧用例没有被无理由放宽
- [ ] 子项目 README 更新（功能、限制、兼容、测试）
- [ ] 根 README 的结构表 / 测试覆盖描述同步；根主页 `index.html` 列出受影响页面（文档里不新增写死的发布版本、数量或测试统计）
- [ ] CHANGELOG.md 顶部已记录本次版本（新增 / 变更 / 修复 / 测试）
- [ ] 提交前运行 `npm run version:sync`，提交后 `npm run version:check` 通过；只有受影响页面的 `vN` 增加，其余页面不变
- [ ] 推 main 后 CI 全绿（0 failed）
- [ ] 需要发版时：标签为 `vX.Y.Z`（与页面版本独立），Release 附件是 HTML-only zip，notes 为中文且发布版本正确
- [ ] 对用户的汇报是中文，包含改动摘要、测试数字、Release / CI 链接
- [ ] 软件类页面（名称以「器」结尾）与根主页 `index.html`：中英双语文案完整（含动态文案与 Worker 消息），默认语言按浏览器、`#langBtn` 可切换并记忆在 `hellohtml-lang`，`<html lang>` 与 `<title>` 跟随切换
- [ ] 软件类页面与根主页：`meta[name="color-scheme"]` 含 `light dark`，`@media (prefers-color-scheme: dark)` 下全部界面可读，Canvas / 二维码 / 图片预览处理正确，二维码保持白底黑码
- [ ] 软件类页面与根主页：没有用高于 Chrome 89 门槛的写法；新增英文默认 / 语言切换保持 / 深色模式测试，子项目 README 写明语言、深色、限制和兼容表（§1.2）；游戏页面未被改动

## 11. 汇报模板

```markdown
已完成，发布版本 vX.Y.Z。

## 改了什么
- ...

## 验证
- CI：X passed / Y skipped / 0 failed（链接）
- 版本：受影响的 N 个页面各自更新为 vN（与该页提交次数一致），发布标签 vX.Y.Z 独立

## 发布
- Release（链接）
- 附件：hellohtml-vX.Y.Z-html.zip，N 个 HTML

## 说明
- 已知限制 / 未覆盖项（没有就省略）
```
