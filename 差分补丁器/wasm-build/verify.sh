#!/bin/bash
# 一键验证：准备源码 -> 编译 -> 检查页面同步 -> 跑 Node 测试
#
#   ./verify.sh            # wasm 与页面字节不一致只告警（clang 版本可能不同）
#   ./verify.sh --strict   # wasm 必须与页面逐字节一致（发版前用，需同一工具链）
set -euo pipefail
cd "$(dirname "$0")"

STRICT=""
if [ "${1:-}" = "--strict" ]; then STRICT="--strict"; fi

if [ ! -f src/libHDiffPatch/HDiff/diff.cpp ]; then
    ./prepare-upstream.sh
fi

./build.sh

echo
echo "== 编码检查（call_indirect 立即数必须是规范 ULEB128，Chrome 89 依赖）"
node tools/check-encoding.js out/hdiffpatch.wasm
node tools/check-encoding.js out/hdiffpatch-stripped.wasm

echo
node tools/check-page-sync.js $STRICT

echo
echo "== test-diff（生成端：diff 字节与还原结果）"
node tests/test-diff.js

echo
echo "== test-patch-stream（还原端：流式 patch 与内存版逐字节对照）"
node tests/test-patch-stream.js

echo
echo "== test-worker（Worker 源码：matchBlock、读缓存、多块输出、进度、错误分支）"
node tests/test-worker.js

echo
echo "全部通过：wasm 能编译、页面内嵌内容同步、Node 侧行为正确"
