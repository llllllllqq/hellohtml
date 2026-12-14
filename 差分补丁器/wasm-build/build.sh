#!/bin/bash
# 编译单文件页面里内嵌的 HDiffPatch wasm：
#   out/hdiffpatch.wasm          未裁剪（含 target_features 自定义 section）
#   out/hdiffpatch-stripped.wasm 去掉 target_features，页面实际内嵌的是这个
#
# 前置：./prepare-upstream.sh（把 HDiffPatch 源码拷进 src/ 并处理 throw）
# 依赖：clang（带 wasm32 target）+ wasm-ld + node
set -euo pipefail
cd "$(dirname "$0")"

SRC="$PWD/src"
STUBS="$SRC/stubs"
OUT="$PWD/out"
OBJ="$PWD/obj"
mkdir -p "$OUT" "$OBJ"

if [ ! -f "$SRC/libHDiffPatch/HDiff/diff.cpp" ]; then
    echo "缺少 src/libHDiffPatch：先运行 ./prepare-upstream.sh" >&2
    exit 1
fi

CXXFLAGS=(
  --target=wasm32 -std=c++17 -O2 -DNDEBUG
  -nostdlib -nostdinc -isystem "$STUBS"
  -I "$SRC"
  -D_IS_USED_MULTITHREAD=0 -D_HPATCH_IS_USED_MULTITHREAD=0 -D_HPATCH_IS_USED_errno=0
  -fno-exceptions -fno-rtti -fno-builtin -fno-stack-protector
  -mno-simd128 -mno-bulk-memory -mno-sign-ext -mno-mutable-globals
  -mno-multivalue -mno-reference-types
  -ffunction-sections -fdata-sections
  -Wall -Wextra -Wno-unused-parameter -Wno-unused-function
)

CFLAGS=(
  --target=wasm32 -O2 -DNDEBUG
  -nostdlib -nostdinc -isystem "$STUBS"
  -I "$SRC"
  -D_IS_USED_MULTITHREAD=0 -D_HPATCH_IS_USED_MULTITHREAD=0 -D_HPATCH_IS_USED_errno=0
  -fno-builtin -fno-stack-protector
  -mno-simd128 -mno-bulk-memory -mno-sign-ext -mno-mutable-globals
  -mno-multivalue -mno-reference-types
  -ffunction-sections -fdata-sections
  -Wall -Wextra -Wno-unused-parameter
)

SOURCES_CPP=(
  "$SRC/runtime.cpp"
  "$SRC/wrapper.cpp"
  "$SRC/libHDiffPatch/HDiff/diff.cpp"
  "$SRC/libHDiffPatch/HDiff/private_diff/limit_mem_diff/digest_matcher.cpp"
  "$SRC/libHDiffPatch/HDiff/private_diff/limit_mem_diff/stream_serialize.cpp"
  "$SRC/libHDiffPatch/HDiff/private_diff/match_block.cpp"
  "$SRC/libHDiffPatch/HDiff/private_diff/bytes_rle.cpp"
  "$SRC/libHDiffPatch/HDiff/private_diff/compress_detect.cpp"
)
SOURCES_C=(
  "$SRC/libHDiffPatch/HDiff/private_diff/limit_mem_diff/adler_roll.c"
  "$SRC/libHDiffPatch/HPatch/patch.c"
)

OBJS=()
for f in "${SOURCES_CPP[@]}"; do
  o="$OBJ/$(basename "$f").o"
  echo "CXX $f"
  clang++ "${CXXFLAGS[@]}" -c "$f" -o "$o"
  OBJS+=("$o")
done
for f in "${SOURCES_C[@]}"; do
  o="$OBJ/$(basename "$f").o"
  echo "CC  $f"
  clang "${CFLAGS[@]}" -c "$f" -o "$o"
  OBJS+=("$o")
done

echo "LD"
clang++ --target=wasm32 -nostdlib \
  -Wl,--no-entry \
  -Wl,--export-memory \
  -Wl,--export=__heap_base \
  -Wl,--export=hd_heap_base \
  -Wl,--export=hd_set_heap \
  -Wl,--export=hd_diff_jsstream \
  -Wl,--export=hd_patch_stream \
  -Wl,--export=hd_patch_jsstream \
  -Wl,--initial-memory=16777216 \
  -Wl,--max-memory=2147483648 \
  -Wl,-z,stack-size=65536 \
  -Wl,--gc-sections \
  -Wl,--compress-relocations \
  -Wl,--strip-debug \
  -o "$OUT/hdiffpatch.wasm" \
  "${OBJS[@]}"
# 上面两个链接参数是 Chrome 89 兼容所必需的：clang 18 / 23 交给 lld 的重定位目标会写成
# 5 字节的「零」，call_indirect 变成 11 80 80 80 80 00 80 80 80 80 00（规范应为 11 00 00）。
# Chrome 89 的旧 V8 验证器拒绝非规范 ULEB128，会报
#   Compiling function #..:"qsort" failed: expected table index 0, found 0
# --compress-relocations 把立即数压回最短编码；--strip-debug 必须同时给，否则 lld 报
# incompatible with output debug information。tools/check-encoding.js 会回归检查这一点。

node "$PWD/strip.js"
ls -l "$OUT/hdiffpatch-stripped.wasm"
node -e 'const fs=require("fs"),c=require("crypto");const f=process.argv[1];console.log("sha256",c.createHash("sha256").update(fs.readFileSync(f)).digest("hex"),f)' "$OUT/hdiffpatch-stripped.wasm"
