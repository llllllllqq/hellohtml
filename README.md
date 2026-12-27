# hellohtml

[![CI](https://github.com/llllllllqq/hellohtml/actions/workflows/ci.yml/badge.svg)](https://github.com/llllllllqq/hellohtml/actions/workflows/ci.yml)

一个聚合各类创意 HTML 文件的项目。

在线访问：[hellohtml 主页](https://llllllllqq.github.io/hellohtml/)（GitHub Pages）。主页用「工具」「游戏」两个标签列出全部页面入口；也可以直接双击本地 HTML 文件离线使用。

这里的每个子项目都是独立、纯前端实现的页面，直接双击打开或用浏览器打开即可运行，无需构建、安装依赖或启动后端服务。适合随手把玩、分享，或者当作单文件 Web 小工具使用。

## 📁 项目结构

- **根主页 `index.html`**：所有子项目的入口索引，按「工具」「游戏」两个标签分类；新增、删除或改名子项目时只维护这里
- **子项目目录**：每个子项目一个目录，内含单文件页面与 `README.md`；功能、限制、兼容性与测试覆盖写在各自 README
- **`tests/`、`scripts/`、`.github/workflows/`**：Playwright 测试、页面版本与上游依赖脚本、CI / 发布 / 内嵌 wasm 构建流程

根 README 不维护子项目清单，也不逐项罗列各子项目的测试覆盖，避免新增或调整子项目时重复修改多处文档。

参与开发（或让 AI 代理改这个仓库）前，先读 [AGENTS.md](AGENTS.md)：页面规范、测试范式、版本与发版流程，以及踩过的坑都在那里。

每次发版的改动记录写在 [CHANGELOG.md](CHANGELOG.md)。

## 🚀 使用

1. 进入对应的文件夹，双击其中的 `.html` 文件，或把它拖进浏览器
2. 所有页面均为纯前端实现，数据在本地处理，通常无需联网
3. 建议使用较新版本的 Chrome / Edge / Firefox / Safari
4. Release 里的 zip 包含根目录的 `index.html` 和所有子项目页面；解压后可以直接双击 `index.html` 浏览，也可以在解压目录里运行 `python3 -m http.server 8000` 等静态服务器再访问

### 界面语言与深色模式

- **软件类子项目**（目录名以「器」结尾）的页面支持简体中文 / 英文两套界面：首次打开按浏览器语言自动选择，首项以 `zh` 开头（简体 / 繁体中文）显示简体中文，其他语言显示英文；页头 `EN` / `中文` 按钮可手动切换，选择记在浏览器本地（`hellohtml-lang`），刷新后保持，同源软件页面共用。
- 软件类页面跟随系统的 `prefers-color-scheme` 自动切换浅色 / 深色，不提供页内主题开关；二维码画布与用户上传的图片 / 证件预览保持原色。
- 根主页 `index.html` 同样支持中英双语与自动深色模式：页头 `EN` / `中文` 按钮、`hellohtml-lang` 记忆与软件页面共用，标签、表头、子项目名称与说明、提示和页脚都会随语言切换并跟随系统深浅色。
- 游戏类子项目（目录名以「游戏」结尾）不在此列，保持中文界面和原有视觉效果。
- 限制：`file://` 或隐私模式下 `localStorage` 可能不持久，此时语言按浏览器语言判断；原生日期 / 时间控件跟随浏览器 / 系统语言；Firefox / Safari 的深色效果按特性推算，未在 CI 中实测。

## ✅ 测试与发布（CI/CD）

项目使用 [Playwright](https://playwright.dev/) 在 GitHub Actions 云端验证页面逻辑，不需要在本地安装浏览器。

**CI**：推送 `main`、Pull Request、手动触发，以及手动发布 Release 时，都会在云端跑一遍测试。

**WASM 构建**：内嵌 wasm 的页面由 GitHub Actions 编译（`.github/workflows/wasm.yml`）：只在对应 `wasm-build/` 构建输入变化或手动触发时运行；输入没变就复用上一次的编译缓存，不安装工具链、不重新编译。构建结果与页面内嵌内容不一致时，workflow 会失败并上传更新后的页面 artifact，不自动提交。

**CD（发版）**：推送 `v*` 标签后自动执行：

1. 在云端运行 Playwright 测试（不通过就停在这里，不会发版）
2. 校验标签是 `vX.Y.Z` 格式，并逐页校验页面版本号等于该 HTML 的提交次数（见下），不符直接失败
3. 校验各子项目内嵌的第三方依赖是否落后于上游最新版本（见各自的 `upstream.json`），落后直接失败
4. 只把全部 `.html` 成品（包含根目录 `index.html` 主页）打成 `hellohtml-<tag>-html.zip`（保留子目录结构，不含测试、README、页面可选资源等）
5. 创建 GitHub Release，附上自动生成的 release notes 和这个 zip

```bash
git tag vX.Y.Z
git push origin vX.Y.Z
```

### 版本号规则

发布版本和页面版本是两套编号：

- **发布版本**：仍用 `vX.Y.Z`，用于 Git 标签、Release 标题和附件名；页面版本不需要等于发布版本。
- **页面版本**：写作 `vN`（例如 `v12`，**不带括号**）。N 是该 HTML 文件（按当前路径）自创建以来被提交修改的次数，创建提交算第 1 次；只改某个页面时只有该页的 N 增加，没改的页面保持不变。页面改名或移动后，新的路径重新从创建提交计数。
- 页面版本的唯一事实来源是该 HTML 里的 `class="ver"` 标记；`package.json` 的 `version` 仍是占位，不参与发版。不同页面的版本号可以不同，也不需要跟随每次发布统一升级。

| 本次改动 | 页面上的版本 | 发布标签 |
| --- | --- | --- |
| 只修了某个页面 | 只有该页随这次提交增加；其余页面不变 | 发版时仍用 `vX.Y.Z` |
| 只改文档、没动页面 | 全部不变 | 不因此发版 |

提交页面前让脚本写入版本。**这次提交本身也会让次数加 1**，所以脚本写的是提交后的值；提交后再校验：

```bash
npm run version:sync   # 提交前：给有改动或标记过期的页面写入下一提交的版本
git add -A && git commit ...
npm run version:check  # 提交后/CI：逐页核对版本号与提交次数
```

页面版本依赖完整的 Git 提交历史，CI 的 checkout 已设置 `fetch-depth: 0`；浅克隆或 GitHub 下载的 zip 包无法校验。改写已经推送的历史（squash、rebase、强推）会改变提交次数，需要重新 `version:sync` 并提交。CI 和 Release 都用 `scripts/versions.js` 逐页校验，任何一页格式不是 `vN`、或标记与历史次数不符，都会失败。下载包 `hellohtml-<tag>-html.zip` 解压后包含根目录的 `index.html` 和各个子文件夹下的页面，双击 `index.html` 即可离线浏览，也可以在该目录起本地静态服务器；页面依赖的可选资源（如背景图）不在包里，需要时请自行按原路径提供。

### 测试覆盖

- 每个子项目都有对应的 Playwright spec，具体覆盖点写在该 spec 与子项目 README；每个页面都在桌面 Chrome、Pixel 5（Android Chrome）、iPhone 13（iOS Safari）三种环境下运行，移动端额外检查 viewport 声明与横向滚动
- 软件类页面覆盖英文默认、`#langBtn` 切换 + 刷新保持 + 切回中文，以及 `prefers-color-scheme: dark` 自动深色；根主页同样覆盖英文默认、语言切换保持与深色模式，另有工具 / 游戏标签切换、入口跳转与无外部请求用例
- 仓库结构自检检查每个子项目 README、每个页面恰好一个 `vN` 版本号、根主页包含全部页面入口、软件类页面与根主页的语言 / 深色基础标记，以及内嵌 wasm 的构建约束；`scripts/versions.js` 会按完整 Git 历史核对页面版本
- 页面内嵌第三方代码的许可证声明与上游版本校验由对应子项目维护，记录在各自的 `upstream.json`、`LICENSE-*.txt` 与 README 中
- 运行记录、Playwright 报告和发布记录见 [Actions](https://github.com/llllllllqq/hellohtml/actions) 与 [Releases](https://github.com/llllllllqq/hellohtml/releases)

需要在本地运行时：

```bash
npm ci
npx playwright install chromium webkit
npm test
```

## 📄 许可证

本项目基于 [MIT License](LICENSE) 开源，欢迎自由使用、修改和分发。

页面内嵌的第三方代码及其许可证、上游版本记录见对应子项目的 README；页面底部也可展开查看完整许可文本。
