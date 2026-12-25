# 差分补丁器 wasm 构建指引

这个目录是 [`hdiffpatch-ultralow.html`](../hdiffpatch-ultralow.html) 里内嵌 WebAssembly 和 Worker 源码的**可复现构建环境**。平时使用页面不需要它；重编译默认交给 GitHub Actions（见下方「在 GitHub Actions 上编译」），本地步骤只在排查构建脚本、升级 HDiffPatch 或离线复现时用。

构建产物**不会进发布包**：release workflow 用 `git archive HEAD -- '*.html'` 打包，只包含 HTML。这里的源码、脚本、测试只存在于仓库和开发机。

## 在 GitHub Actions 上编译（默认，不占本地资源）

`.github/workflows/wasm.yml` 在云端编译并验证页面内嵌的 wasm，通常不需要在本地装 clang：

- **什么时候跑**：push / PR 改动 `差分补丁器/wasm-build/**` 或 workflow 自身，以及手动 `workflow_dispatch`；普通页面改动不会触发它。
- **复用上次结果**：先用 `actions/cache/restore` 按构建输入哈希取出 `out/hdiffpatch.wasm`、`out/hdiffpatch-stripped.wasm`。哈希覆盖 `build.sh`、`prepare-upstream.sh`（含 HDiffPatch 版本、URL 和 SHA-256）、`strip.js`、`tools/replace-throw.js`、`src/**` 以及工具链标记；命中后跳过 apt 安装、上游下载和编译，直接验证这份 wasm。只有缓存未命中才在 `ubuntu-24.04` 上装 `clang` / `lld`（18.x），跑 `prepare-upstream.sh` + `build.sh`，然后把产物保存回缓存。
- **验证**：无论是否命中缓存，都会跑 `tools/check-encoding.js`（未裁剪和裁剪后的 wasm 各一遍）和 `test-diff.js` / `test-patch-stream.js` / `test-worker.js` 三个 Node 回归。
- **页面同步**：在临时副本上运行 `embed.js`，再和已提交的页面对比；不一致时上传 `wasm-built-page` artifact 并让 job 失败，**不会自动提交**。下载替换页面后，运行 `npm run version:sync` 同步页面版本、更新 CHANGELOG 再提交。
- **只改 Worker**：`worker-src.js` 在触发路径内、但不在 wasm 缓存键里，所以会复用 wasm、重新内嵌并比对页面。
- **缓存失效**：GitHub 缓存长时间（默认 7 天）没人访问会被清理，空间不足也会被淘汰；下次运行会在云端重编，仍然不占本地资源。想强制重编，可以改缓存键里的工具链标记或删掉 Actions 缓存。

手动触发与取回产物：

```bash
gh workflow run wasm.yml --repo llllllllqq/hellohtml --ref main
gh run list --repo llllllllqq/hellohtml --workflow wasm.yml --limit 3
gh run watch <run-id> --repo llllllllqq/hellohtml --exit-status --compact
gh run download <run-id> --repo llllllllqq/hellohtml -n wasm-built-page -D /tmp/wasm-page
```

## 当前产物

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `out/hdiffpatch.wasm`（未裁剪） | 51,518 B | `5d39527a4dc1deeb123aeaa15373b86c7c19433030608318b7f20ee110be8bca` |
| `out/hdiffpatch-stripped.wasm`（页面内嵌的就是它） | 51,518 B | `5d39527a4dc1deeb123aeaa15373b86c7c19433030608318b7f20ee110be8bca` |

工具链、命令见下文；**换 clang / wasm-ld 版本后字节会变**，上表只对下列版本成立：

```text
clang 18.1.3（Ubuntu 24.04；GitHub Actions ubuntu-24.04 x86_64 与本地 aarch64 实测逐字节一致）
LLD 18.1.3（wasm-ld）
Node.js 24.22.3（测试需要 Node >= 18；云端用 runner 自带 Node）
Linux（Ubuntu 24.04）
```

> 旧版页面（v1.19.0）里内嵌的 wasm 是 58,143 字节（SHA-256 `f3d4c6a8f596096401a2b4ecd5d5630bbe83fd9b6b32a8f7c8397cc06f90935f`），和这里重编的不是同一份二进制：那一份的 wrapper 是当时按 ABI 反推重建的，也没有 `hd_patch_jsstream` 导出。两版在测试语料上行为等价（见「验证」），但字节不可能一致。**本目录的源码才是当前页面 wasm 的真实来源。**

页面内嵌 wasm 的 ABI（`wasm-objdump -x out/hdiffpatch-stripped.wasm` 可核对）：

```text
imports (module=env)：hd_read_new / hd_read_old / hd_read_diff / hd_write_diff / hd_write_new
  签名都是 (i64, i32, i32) -> i32；i64 在 JS 里是 BigInt，返回 1 成功 / 0 失败。
exports：memory、__heap_base、hd_heap_base、hd_set_heap、
        hd_diff_jsstream、hd_patch_stream、hd_patch_jsstream
memory：initial 256 页（16 MiB），max 32768 页（2 GiB）
__heap_base = 66784，stack = 64 KiB
```

## 目录结构

```text
差分补丁器/wasm-build/
├── README.md               # 本文件
├── prepare-upstream.sh     # 下载并准备 HDiffPatch 5.1.3 源码（生成 src/libHDiffPatch、src/libParallel）
├── build.sh                # 编译 wasm（clang + wasm-ld）
├── strip.js                # 删除 target_features 自定义 section
├── embed.js                # 把 wasm Base64 和 Worker 源写回 ../hdiffpatch-ultralow.html
├── verify.sh               # 准备 + 编译 + 页面同步检查 + 三个 Node 测试
├── tools/
│   ├── replace-throw.js    # 把 throw std::runtime_error(...) 换成 __builtin_trap()
│   ├── check-page-sync.js  # 页面内嵌 wasm / WORKER_SRC 是否和本目录一致
│   └── check-encoding.js   # call_indirect 立即数是否是规范 ULEB128（Chrome 89 兼容）
├── src/
│   ├── runtime.cpp         # 裸 wasm 的 malloc / mem* / str* / qsort / new 等运行时
│   ├── wrapper.cpp         # wasm 导入回调 + HDiffPatch 的 C 导出函数
│   ├── stubs/              # 最小 STL / libc 头文件（-nostdinc 用）
│   ├── libHDiffPatch/      # 由 prepare-upstream.sh 生成，.gitignore 排除
│   └── libParallel/        # 同上
├── worker-src.js           # 页面 Worker 的可读源码（页面里的 WORKER_SRC 由它生成）
├── tests/
│   ├── test-diff.js        # 生成端：diff 字节 + 内存版还原
│   ├── test-patch-stream.js# 还原端：hd_patch_jsstream 与内存版逐字节对照
│   └── test-worker.js      # 用假 File/FileReaderSync/Blob 在 Node 里跑 Worker 源码
├── out/                    # 构建产物，.gitignore 排除
├── obj/                    # 目标文件，.gitignore 排除
└── .upstream/              # 下载的 tarball 和解压目录，.gitignore 排除
```

## 快速开始

需要 `bash`、`curl`、`tar`、`node`（下载校验也用 node），以及带 wasm32 target 的 `clang` / `clang++` 和 `wasm-ld`。这些只在本地排查或离线构建时需要；日常重编译走上面的 GitHub Actions。

> macOS 自带的 Apple clang 不支持 wasm target；可以用 Homebrew 的 LLVM（`brew install llvm`，把 `$(brew --prefix llvm)/bin` 加进 `PATH`），或在 Linux / WSL 里构建。下面记录的版本是 Ubuntu 24.04 / Linux aarch64 上实测的。

```bash
cd 差分补丁器/wasm-build

# 1. 下载 HDiffPatch 5.1.3 源码，裁到编译需要的四个子目录，并把 throw 换成 trap
./prepare-upstream.sh

# 2. 编译
./build.sh
# -> out/hdiffpatch.wasm、out/hdiffpatch-stripped.wasm

# 3. 一键验证（编译 + 页面同步检查 + Node 测试）
./verify.sh
```

`prepare-upstream.sh` 默认从 GitHub 下载：

```text
https://github.com/sisong/HDiffPatch/archive/refs/tags/v5.1.3.tar.gz
sha256 = 435c46447e7a1ace0327b67da2ec50a06e7f02d19960a182b493ff2e3f91c2b0
```

已经有压缩包时可以离线准备：

```bash
UPSTREAM_TARBALL=/path/to/HDiffPatch-5.1.3.tar.gz ./prepare-upstream.sh
```

如果工具链和上表一致，`out/hdiffpatch-stripped.wasm` 的 sha256 应当等于 `5d39527a…8bca`，`./verify.sh --strict` 会逐字节检查页面里的 Base64。

> `prepare-upstream.sh` 会删除并重写 `src/libHDiffPatch`、`src/libParallel`；这两个目录是生成物，不要手改。

## 编译参数为什么是这样

```text
--target=wasm32
    clang 直接产出 wasm，不需要 Emscripten：页面已经自带 JS 胶水，
    wasm 只需要 5 个 env 导入函数。Emscripten 会额外生成 JS 运行时和更多导出，
    对 52 KB 的页面来说得不偿失。

-nostdlib -nostdinc -isystem src/stubs
    没有 wasi-libc，也没有 C++ 标准库；src/stubs/ 提供 vector / algorithm /
    string / utility / stdexcept / new 以及 stddef.h / stdint.h / stdlib.h 等最小声明，
    真实实现在 src/runtime.cpp。

-fno-exceptions -fno-rtti
    Chrome 89 没有 wasm 异常处理；上游 C++ 里的 throw 已在准备阶段换成 __builtin_trap()，
    所以编译时不能生成异常表。RTTI 同样不需要。

-fno-builtin -fno-stack-protector
    -nostdlib 下没有编译器预期的 memcpy / __stack_chk_fail 实现，关掉由 clang 自动生成调用，
    避免链接出 undefined symbol。

-mno-simd128 -mno-bulk-memory -mno-sign-ext -mno-mutable-globals
-mno-multivalue -mno-reference-types
    页面要兼容 Chrome 89 / Safari 15；这些特性不是必需，显式关掉避免旧浏览器拒绝实例化。
    strip.js 再删掉 clang 声明的 target_features 自定义 section。

-D_IS_USED_MULTITHREAD=0 -D_HPATCH_IS_USED_MULTITHREAD=0
    不依赖 pthread / atomic；页面是单线程 wasm，两个文件读都通过导入回调完成。

-D_HPATCH_IS_USED_errno=0
    patch.c 不依赖 errno / stdio。

-Wl,--no-entry --export-memory
    没有 main；memory 要导出给 JS 用。

-Wl,--export=__heap_base -Wl,--export=hd_heap_base -Wl,--export=hd_set_heap
    JS 需要知道堆起点，并在每次调用前重置 bump allocator。

-Wl,--initial-memory=16777216 --max-memory=2147483648
    16 MiB 起步；生成端工作区、还原端 patch 缓存（4～12 MiB）都在这个范围内。
    上限 2 GiB 是 wasm32 地址空间允许的最大值。

-Wl,-z,stack-size=65536
    64 KiB 栈；递归很浅，够用。

-Wl,--gc-sections
    只保留导出函数可达的代码，最终约 52 KB。
```

## 源码改动（相对上游）

`prepare-upstream.sh` 只取上游的四个目录，源码层面只做一件事：

```text
throw std::runtime_error( ... );  ->  __builtin_trap();
```

由 `tools/replace-throw.js` 完成。它是纯文本扫描，跳过注释和字符串，只替换完整的 throw 语句，并保留原文件的 CRLF 换行。上游这些 throw 只在 I/O 错误、参数越界等异常路径触发；wasm 里没有异常，触发时直接 trap。

除此之外：

- `src/runtime.cpp`：裸 wasm 运行时。`malloc` 是 bump allocator + `memory.grow`，`free` 是空操作，靠每次操作前 `hd_set_heap(hd_heap_base())` 重置；`realloc` 必须是**复制语义**（早期写成只 malloc 不复制，diff 输出全是零）；`qsort` 用堆排序实现（上游默认用快排，见「已知差异」）；`memcpy` / `memmove` / `memset` / `memcmp` / `strlen` / `strcmp` / `strchr` / `strrchr` / `strcpy` / `fprintf` / `printf` / `snprintf` 等由这里提供。
- `src/wrapper.cpp`：声明 5 个导入函数，把 `hpatch_TStreamInput` / `hpatch_TStreamOutput` 的读写函数指针接过去，导出 3 个 C 函数（见下）。
- `src/stubs/`：最小头文件。如果换 clang / 改编译选项后报缺头文件，先确认是不是应该补 stub，而不是去装完整 libc。
- `worker-src.js`：页面 Worker 的可读源码；页面里的 `WORKER_SRC` 是 `JSON.stringify` 后的转义字符串，由 `embed.js` 生成，两者必须一致（`check-page-sync.js` 会检查）。
- Worker 的错误协议：失败时 `postMessage({cmd:'error', code, detail})`，`code` 是页面词典里的 `err.*` 键（如 `err.applyFailed`、`err.diffFailed`），由主线程按当前界面语言渲染；`detail` 只在没有匹配错误码时作为兜底。`.catch` 统一走 `postErr()`，不要再往 Worker 里写用户可见的中文文案。

## wrapper 与 ABI

`src/wrapper.cpp` 导出三个函数：

| 导出 | 用途 |
| --- | --- |
| `hd_diff_jsstream(newSize, oldSize, kMatchBlockSize)` | 生成补丁；新文件、旧文件通过 `hd_read_new` / `hd_read_old` 读，diff 通过 `hd_write_diff` 写出，`hd_read_diff` 供 HDiffPatch 回读改写头部 |
| `hd_patch_stream(newPtr, newSize, oldPtr, oldSize, patchPtr, patchSize)` | 旧的**内存版**还原：旧文件、补丁、新文件输出都在 wasm 线性内存里；只作为 Worker 不可用时的兼容回退 |
| `hd_patch_jsstream(oldSize, patchSize, newSize, cacheBytes)` | 流式还原：旧文件随机读、补丁顺序读、新文件通过 `hd_write_new` 顺序写回 JS；`cacheBytes=0` 时按旧文件大小自动选 4～12 MiB 缓存 |

导入函数（模块名都是 `env`，签名 `(i64, i32, i32) -> i32`）：

| 导入 | 含义 |
| --- | --- |
| `hd_read_new` | 从 JS 侧读新文件（生成端） |
| `hd_read_old` | 从 JS 侧读旧文件（生成端随机读；还原端随机读） |
| `hd_write_diff` | 把补丁字节写到 JS 收集数组（生成端） |
| `hd_read_diff` | 从 JS 侧回读补丁字节（生成端改写头部；还原端顺序读补丁文件） |
| `hd_write_new` | 把还原出的新文件字节顺序写回 JS（Worker 里攒成 Blob） |

`hd_diff_jsstream` 的 `kMatchBlockSize` 由页面的 matchBlock 控件传入：合法档位是 32 / 64 / 128 / 256 / 512 / 1024，默认 64。Worker 的 `gen` 消息用 `mb` 字段接收，非法值回退到 64；还原端不使用该参数。

几个容易踩的坑：

- `hpatch_TStreamInput.read` 和 `hpatch_TStreamOutput.read_writed` 的**第一个参数类型不同**（`TStreamInput*` vs `TStreamOutput*`），补丁作为 `TStreamInput` 读时必须单独包一层 `s_read_patch`；之前还原端调试失败就是这里只包了 Output 版本。
- wasm 导出的 i64 在 JS 里是 `BigInt`：调用时要 `BigInt(size)`，比较时不要直接和 Number 用 `===`。
- `hd_write_new` 必须检查 `pos` 是否等于已写字节数、是否越界；HDiffPatch 的 out stream 是顺序写。
- `hd_patch_jsstream` 的缓存不能太小：HDiffPatch 只有在缓存达到阈值时才会启用「整份旧文件缓存」或「按 step 缓存旧数据」，缓存太小会退化成按 cover 的零碎随机读。当前 wrapper 的自动策略是旧文件 < 约 11.9 MB 整份缓存，更大的按 256 KB step 缓存，读块最大约 128 KB。
- 内存版 `hd_patch_stream` 依赖 `patch_onDiffInfo` 自己 malloc 缓存；`free` 是空操作，所以每次调用前都要 `hd_set_heap(hd_heap_base())`。

## 内存布局

```text
[wasm 线性内存]
  低地址：静态数据 / 64 KiB 栈 / __heap_base（66784）
  堆：每次操作前 hd_set_heap(hd_heap_base())
      生成端：HDiffPatch 算法工作区（16 MiB 起步，200 MB 文件峰值约 47 MiB）
      还原端：patch 缓存 4～12 MiB + 算法工作区，始终 16 MiB 初始内存内

[Worker JS]
  生成端：diff chunks + 最终补丁 buffer（页面负责填外壳头）
  还原端：4 MiB 输出块 + 累计 Blob（≈新文件大小）+ 旧文件读取瞬时缓冲

[主线程 JS]
  补丁头 256 字节 + 一个 Blob 句柄
```

## 验证

### 一键

```bash
./verify.sh          # 同一工具链时页面 wasm 逐字节一致；不同工具链只告警
./verify.sh --strict # 发版前用：wasm 必须与页面里的 Base64 逐字节一致
```

`verify.sh` 依次做：

1. `prepare-upstream.sh`（源码不存在时）
2. `build.sh`
3. `tools/check-encoding.js`：检查 wasm 的 `call_indirect` 立即数是否都是规范（最短）ULEB128 —— Chrome 89 的旧 V8 会拒绝 5 字节编码
4. `tools/check-page-sync.js`：页面 `WASM_B64` 解码后与 `out/hdiffpatch-stripped.wasm` 比对；页面 `WORKER_SRC` 与 `worker-src.js` 比对
5. `tests/test-diff.js`
6. `tests/test-patch-stream.js`
7. `tests/test-worker.js`

### test-diff.js

生成端回归：`hd_diff_jsstream` 生成补丁，再用内存版 `hd_patch_stream` 还原，与原始新文件逐字节比较。当前源码在下列语料上的 diff SHA-1 前 12 位（与 v1.19.0 页面内嵌 wasm 完全一致）：

| 用例 | diff SHA-1 前 12 位 |
| --- | --- |
| 4 KB 局部修改 | `8f0aa22309e8` |
| 200 KB 随机 | `cacf145ec67f` |
| 500 KB 随机 | `ce17a86aab05` |
| 1 MB 重复模式 + 插入 | `83373a0230a7` |
| 5 MB 随机 | `76d5ed9703e5` |
| 20 MB 随机 | `de2cd1e84d03` |
| 相同文件 | `c6e50ee437c2` |
| 空旧文件 / 空新文件 | `7ab1ba536dec` / `581276a7feef` |

### test-patch-stream.js

还原端回归：`hd_patch_jsstream` 与内存版 `hd_patch_stream` 输出逐字节对照，并统计旧文件读取次数。当前结果：

| 用例 | wasm 内存 | 旧文件读取次数 | 单次最大读 |
| --- | ---: | ---: | ---: |
| 200 KB 改少量字节 | 16 MB | 1（整份缓存） | 200 KB |
| 12 MB 改 120 处 | 16 MB | 86（step 缓存） | 约 189 KB |
| 20 MB 改 200 处 | 16 MB | 200（step 缓存） | 约 131 KB |
| 5 MB 随机 vs 随机 | 16 MB | 0（无 cover） | 0 |

还会验证旧文件大小不匹配、补丁损坏时返回失败。

### test-worker.js

在 Node 里用假的 `File` / `FileReaderSync` / `Blob` 执行 `worker-src.js`，覆盖：1 MB 密集改动生成（触发旧/新文件 64 KB 小块缓存）→ 1 MB 随机数据生成大补丁（触发 256 KB 补丁预读缓存）→ matchBlock 六个档位的生成/还原与非法值回退 → 流式还原 → 多块输出（测试时把 `OUT_CHUNK` 改小到 64 KiB）→ SHA-1 → 进度消息 → 错误分支（断言 `err.applyFailed` 等错误码）。浏览器里的真实行为由 Playwright CI（桌面 Chrome / Pixel 5 / iPhone 13 WebKit）覆盖。

## 替换页面里的 wasm

正常流程：改 `wasm-build/` → 推 main 或手动触发 `wasm.yml` → 页面过期时下载 `wasm-built-page` artifact 替换 `../hdiffpatch-ultralow.html` → 运行 `npm run version:sync`、更新 CHANGELOG 后提交。只有本地调试时才执行下面的命令。

确认本地构建和测试都通过后：

```bash
node embed.js
```

它会：

1. 把 `out/hdiffpatch-stripped.wasm` 转 Base64，写进页面的 `var WASM_B64='...';`
2. 把 `worker-src.js` 转成 JS 字符串，写进页面的 `var WORKER_SRC = "...";`（保留 `__WASM_B64__` 占位符，运行时注入）

然后按仓库规则走发版流程：

```bash
npm run version:sync
# 更新 CHANGELOG.md、根 README、子项目 README、AGENTS.md 里的版本/体积/数字
git add -A
git commit -m "Patch tool: rebuild wasm; sync page versions"
npm run version:check   # 提交后校验；CI 也会检查
git push origin main
# 等 CI 绿后打 tag、发 Release
```

如果只改构建文档、没有改页面，页面版本不变，也不打标签。

## 升级 HDiffPatch 上游

1. 修改 `prepare-upstream.sh` 里的 `VERSION`、`URL`、`SHA256`（新 tag 的源码包）
2. `./prepare-upstream.sh && ./build.sh && ./verify.sh`
3. 如果 wrapper 用到的上游 API 有变化，按 `src/wrapper.cpp` 的编译错误和 `patch.h` / `diff.h` 调整
4. `node embed.js` 写回页面
5. 同步页面文案、子项目 README、`LICENSE-hdiffpatch.txt` 里的版本/版权年份，把 `upstream.json` 的 `version` 改成新版本
6. 运行 `npm run version:sync`、提交、CI、发版

发版时 `scripts/upstream.js` 会校验 `upstream.json.version` 等于上游最新 release；如果确认暂不跟进新版，填 `acknowledgedVersion` 并说明原因，不要改脚本绕过。

## 已知差异与限制

- **和旧页面内嵌的 wasm 不是同一份二进制**：旧版 wasm 的 wrapper 是按 ABI 反推重建的，本目录源码是后来重写的（新增了 `hd_patch_jsstream` / `hd_write_new`）。生成端 diff 字节在测试语料上与旧版一致，还原端与内存版输出一致，但不保证字节级相同。
- **不同 clang / wasm-ld 版本产出不同**：代码布局、函数顺序、strip 后的体积都会变。功能测试仍应通过；`verify.sh --strict` 只对记录的 `clang 18.1.3` / `LLD 18.1.3` 成立。
- **Chrome 89 要求 `call_indirect` 立即数是规范 ULEB128**：clang 18 / 23 交给 lld 的重定位目标会写成 5 字节的零，`call_indirect` 变成 `11 80 80 80 80 00 80 80 80 80 00`（规范是 `11 00 00`）。Chrome 89 的旧 V8 报 `Compiling function #..:"qsort" failed: expected table index 0, found 0`，新版 V8 容忍所以平时测不出来。`build.sh` 已加 `-Wl,--compress-relocations -Wl,--strip-debug`（必须成对），`tools/check-encoding.js` 与仓库的 `tests/structure.spec.js` 会回归检查；不要手工改页面里的 Base64。
- **`qsort` 用堆排序**：上游默认快排来自 C 标准库；裸 wasm 没有 libc，这里用堆排序代替。排序结果对相同输入是确定的，但「相等元素的相对顺序」和快排不同，极端情况下 cover 排序的 tie 处理可能让补丁字节和官方 CLI 不同。功能不受影响。
- **没有 SIMD / bulk-memory**：为了 Chrome 89 / Safari 15 兼容显式关闭；strip.js 删掉 `target_features` 声明。`wasm-validate` 应通过，反汇编里不应出现 `v128` / `memory.copy` / `memory.fill`。
- **Node 测试不能替代浏览器**：`test-worker.js` 用假 File/Blob 模拟，真实下载、Worker、WebKit 行为以 Playwright CI 为准。
- **本地构建需要网络**（首次下载上游源码）；离线时用 `UPSTREAM_TARBALL=` 指向已有压缩包。GitHub Actions 构建在缓存未命中时会自动下载并校验上游，缓存命中时无需网络下载源码。
- **云端工具链由 `ubuntu-24.04` 的 `clang` / `lld` 包提供**：apt 包升级可能改变 wasm 字节；页面过期时 workflow 会给 `wasm-built-page` artifact，按提示替换并提交即可。不要为了“字节和上次一样”在本地反复重编。
- **本目录不参与发布包**：发布 zip 只有 `*.html`；页面本身仍是单文件、零依赖、离线可用。

## 常见问题

**`fatal error: 'stddef.h' file not found`**
`-nostdinc` 只认 `src/stubs`；确认 `src/stubs/stddef.h` 等文件存在，且 build.sh 里的 `STUBS` 指向 `src/stubs`。

**链接报 `undefined symbol: strchr / qsort / __cxa_...`**
说明 `src/runtime.cpp` 缺对应实现。补一个最小实现即可，注意不要依赖 libc。

**浏览器里 `RuntimeError: memory access out of bounds`**
先检查每次调用前是否 `hd_set_heap(hd_heap_base())`；再确认 JS 回调里的 `pos+len` 没有越界；最后看 `malloc` 的 `ensure_mem` 是否 grow 成功。

**`TypeError: Cannot convert ... to a BigInt`**
wasm i64 参数/返回值要用 `BigInt`；`hd_diff_jsstream`、`hd_patch_jsstream` 的尺寸参数都是 i64。

**`补丁应用失败（旧文件不匹配或补丁损坏）`**
先确认旧文件大小正确，再确认补丁的 diff 起始偏移（外壳长度）计算正确；如果自己改过 wrapper，检查 `s_read_patch` 的签名和缓存大小。

**页面里的 wasm 和本地构建对不上**
先跑 `./verify.sh --strict`；如果是不同机器/不同 clang，字节不一致是预期，功能验证以三个 Node 测试 + CI 为准。也可以看 `wasm.yml` 的运行结果：页面过期时它会上传 `wasm-built-page` artifact，下载替换页面即可，不必在本地重编。

## 许可证

本目录构建的 wasm 来自 **HDiffPatch 5.1.3**（MIT，Copyright (c) 2012-2025 housisong），其中内置的 libdivsufsort 也是 MIT（Copyright (c) 2003-2008 Yuta Mori）。许可全文见 [`../LICENSE-hdiffpatch.txt`](../LICENSE-hdiffpatch.txt)；页面顶部注释和底部「许可证」一节也有声明。

构建脚本、stubs、runtime、wrapper、测试和 Worker 源码随 hellohtml 仓库以 MIT 分发。
