#!/bin/bash
# 下载并准备 HDiffPatch 5.1.3 源码：只保留编译 wasm 需要的四个子目录，
# 再把 throw std::runtime_error(...) 换成 __builtin_trap()（裸 wasm32 没有 C++ 异常）。
#
# 用法：./prepare-upstream.sh
# 可选：UPSTREAM_TARBALL=/path/to/HDiffPatch-5.1.3.tar.gz ./prepare-upstream.sh
set -euo pipefail
cd "$(dirname "$0")"

VERSION="5.1.3"
URL="https://github.com/sisong/HDiffPatch/archive/refs/tags/v${VERSION}.tar.gz"
SHA256="435c46447e7a1ace0327b67da2ec50a06e7f02d19960a182b493ff2e3f91c2b0"

TARBALL="${UPSTREAM_TARBALL:-$PWD/.upstream/HDiffPatch-${VERSION}.tar.gz}"

if [ ! -f "$TARBALL" ]; then
    mkdir -p "$(dirname "$TARBALL")"
    echo "下载 $URL"
    curl -fL --retry 3 -o "$TARBALL.part" "$URL"
    mv "$TARBALL.part" "$TARBALL"
fi

node -e '
const fs=require("fs"), crypto=require("crypto");
const file=process.argv[1], want=process.argv[2];
const got=crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
if(got!==want){ console.error("SHA-256 不匹配：\n  文件 "+file+"\n  实际 "+got+"\n  期望 "+want); process.exit(1); }
' "$TARBALL" "$SHA256"

EXTRACT="$PWD/.upstream/extract"
rm -rf "$EXTRACT"
mkdir -p "$EXTRACT"
tar -xzf "$TARBALL" -C "$EXTRACT"
UPSTREAM="$EXTRACT/HDiffPatch-${VERSION}"
if [ ! -d "$UPSTREAM/libHDiffPatch" ]; then
    echo "压缩包结构不符合预期：找不到 $UPSTREAM/libHDiffPatch" >&2
    exit 1
fi

rm -rf src/libHDiffPatch src/libParallel
for sub in libHDiffPatch/HDiff libHDiffPatch/HPatch libHDiffPatch/HPatchLite libParallel; do
    mkdir -p "src/$(dirname "$sub")"
    cp -R "$UPSTREAM/$sub" "src/$sub"
done

node tools/replace-throw.js src/libHDiffPatch src/libParallel

echo "已准备 HDiffPatch ${VERSION} 到 src/（throw 已换成 __builtin_trap）"
