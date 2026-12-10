#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <stdlib.h>
#include "libHDiffPatch/HPatch/patch.h"
#include "libHDiffPatch/HDiff/diff.h"

extern "C" {
__attribute__((import_module("env"), import_name("hd_read_new")))
unsigned int js_read_new(unsigned long long pos, unsigned char* dst, unsigned int len);
__attribute__((import_module("env"), import_name("hd_read_old")))
unsigned int js_read_old(unsigned long long pos, unsigned char* dst, unsigned int len);
__attribute__((import_module("env"), import_name("hd_read_diff")))
unsigned int js_read_diff(unsigned long long pos, unsigned char* dst, unsigned int len);
__attribute__((import_module("env"), import_name("hd_write_diff")))
unsigned int js_write_diff(unsigned long long pos, const unsigned char* src, unsigned int len);
/* 流式还原时把新文件字节直接交给 JS：wasm 里不保留整份输出 */
__attribute__((import_module("env"), import_name("hd_write_new")))
unsigned int js_write_new(unsigned long long pos, const unsigned char* src, unsigned int len);
}

static hpatch_BOOL s_read_new(const hpatch_TStreamInput*, hpatch_StreamPos_t pos,
                              unsigned char* out, unsigned char* out_end) {
    return (hpatch_BOOL)js_read_new(pos, out, (unsigned int)(out_end - out));
}
static hpatch_BOOL s_read_old(const hpatch_TStreamInput*, hpatch_StreamPos_t pos,
                              unsigned char* out, unsigned char* out_end) {
    return (hpatch_BOOL)js_read_old(pos, out, (unsigned int)(out_end - out));
}
static hpatch_BOOL s_read_diff(const hpatch_TStreamOutput*, hpatch_StreamPos_t pos,
                               unsigned char* out, unsigned char* out_end) {
    return (hpatch_BOOL)js_read_diff(pos, out, (unsigned int)(out_end - out));
}
/* 流式还原里补丁是 hpatch_TStreamInput，read 的函数指针类型不同，单独包一层 */
static hpatch_BOOL s_read_patch(const hpatch_TStreamInput*, hpatch_StreamPos_t pos,
                                unsigned char* out, unsigned char* out_end) {
    return (hpatch_BOOL)js_read_diff(pos, out, (unsigned int)(out_end - out));
}
static hpatch_BOOL s_write_diff(const hpatch_TStreamOutput*, hpatch_StreamPos_t pos,
                                const unsigned char* data, const unsigned char* data_end) {
    return (hpatch_BOOL)js_write_diff(pos, data, (unsigned int)(data_end - data));
}
static hpatch_BOOL s_write_new(const hpatch_TStreamOutput*, hpatch_StreamPos_t pos,
                               const unsigned char* data, const unsigned char* data_end) {
    return (hpatch_BOOL)js_write_new(pos, data, (unsigned int)(data_end - data));
}

extern "C" unsigned int hd_diff_jsstream(unsigned long long newSize,
                                         unsigned long long oldSize,
                                         unsigned int kMatchBlockSize) {
    hpatch_TStreamInput newStream = {0, (hpatch_StreamPos_t)newSize, s_read_new, 0};
    hpatch_TStreamInput oldStream = {0, (hpatch_StreamPos_t)oldSize, s_read_old, 0};
    hpatch_TStreamOutput diffStream = {0, ~(hpatch_StreamPos_t)0, s_read_diff, s_write_diff};
    create_single_compressed_diff_stream(&newStream, &oldStream, &diffStream,
                                         0, kDefaultPatchStepMemSize,
                                         (size_t)kMatchBlockSize, 0);
    return 1;
}

struct PatchListener {
    sspatch_listener_t base;
    unsigned char* cache;
};

static hpatch_BOOL patch_onDiffInfo(sspatch_listener_t* listener,
                                    const hpatch_singleCompressedDiffInfo* info,
                                    hpatch_TDecompress** out_decompress,
                                    unsigned char** out_cache,
                                    unsigned char** out_cache_end) {
    PatchListener* self = (PatchListener*)listener->import;
    *out_decompress = 0;
    size_t mem = (size_t)info->stepMemSize + (size_t)hpatch_kStreamCacheSize * 8 + 4096;
    unsigned char* p = (unsigned char*)malloc(mem);
    if (!p) return hpatch_FALSE;
    self->cache = p;
    *out_cache = p;
    *out_cache_end = p + mem;
    return hpatch_TRUE;
}

static void patch_onFinish(sspatch_listener_t* listener, unsigned char*, unsigned char*) {
    PatchListener* self = (PatchListener*)listener->import;
    if (self->cache) {
        free(self->cache);
        self->cache = 0;
    }
}

extern "C" unsigned int hd_patch_stream(unsigned int newPtr, unsigned int newSize,
                                        unsigned int oldPtr, unsigned int oldSize,
                                        unsigned int patchPtr, unsigned int patchSize) {
    unsigned char* newData = (unsigned char*)(uintptr_t)newPtr;
    const unsigned char* oldData = (const unsigned char*)(uintptr_t)oldPtr;
    const unsigned char* patchData = (const unsigned char*)(uintptr_t)patchPtr;

    hpatch_TStreamOutput newStream;
    hpatch_TStreamInput oldStream;
    hpatch_TStreamInput patchStream;
    mem_as_hStreamOutput(&newStream, newData, newData + newSize);
    mem_as_hStreamInput(&oldStream, oldData, oldData + oldSize);
    mem_as_hStreamInput(&patchStream, patchData, patchData + patchSize);

    PatchListener listener;
    listener.base.import = &listener;
    listener.base.onDiffInfo = patch_onDiffInfo;
    listener.base.onPatchFinish = patch_onFinish;
    listener.cache = 0;

    hpatch_BOOL ok = patch_single_stream(&listener.base, &newStream, &oldStream,
                                         &patchStream, 0, 0, 1);
    if (!ok) {
        if (listener.cache) free(listener.cache);
        return 0;
    }
    return newSize;
}

/* ===== 流式还原：旧文件、补丁、新文件都通过 JS 回调进出，wasm 只保留工作缓存 =====
   旧文件随机读取：HDiffPatch 会按 cover 批量读；给小文件整份缓存、给大文件按 step
   缓存一段旧数据，把随机读变成最多 128KB 的块读，FileReaderSync 才不至于按 cover 抖动。
   输出顺序写：攒到 4MB 左右交给 JS 追加成 Blob，wasm 内不保留整份新文件。 */
struct PatchStreamListener {
    sspatch_listener_t base;
    unsigned char* cache;
    unsigned int requested;  // >0 时由 JS 指定缓存字节数（测试用）
};

static const size_t kPatchCacheMin = 4u * 1024 * 1024;
static const size_t kPatchCacheMax = 12u * 1024 * 1024;

static hpatch_BOOL patch_stream_onDiffInfo(sspatch_listener_t* listener,
                                           const hpatch_singleCompressedDiffInfo* info,
                                           hpatch_TDecompress** out_decompress,
                                           unsigned char** out_cache,
                                           unsigned char** out_cache_end) {
    PatchStreamListener* self = (PatchStreamListener*)listener->import;
    *out_decompress = 0;
    size_t mem;
    if (self->requested) {
        mem = (size_t)self->requested;
    } else {
        /* 小旧文件（< ~11.9MB）整份缓存，一次读够；大文件让 HDiffPatch 按 step 缓存 */
        hpatch_StreamPos_t want = info->oldDataSize + 128 * 1024;
        mem = (want >= (hpatch_StreamPos_t)kPatchCacheMax) ? kPatchCacheMax : (size_t)want;
        if (mem < kPatchCacheMin) mem = kPatchCacheMin;
    }
    size_t need = (size_t)info->stepMemSize + 1024 * 1024;
    if (mem < need) mem = need;
    mem = (mem + 15) & ~(size_t)15;
    unsigned char* p = (unsigned char*)malloc(mem);
    if (!p) return hpatch_FALSE;
    self->cache = p;
    *out_cache = p;
    *out_cache_end = p + mem;
    return hpatch_TRUE;
}

static void patch_stream_onFinish(sspatch_listener_t* listener, unsigned char*, unsigned char*) {
    PatchStreamListener* self = (PatchStreamListener*)listener->import;
    if (self->cache) {
        free(self->cache);
        self->cache = 0;
    }
}

/* 返回 1 成功、0 失败；新文件字节数和 SHA-1 由 JS 侧自己累计 */
extern "C" unsigned int hd_patch_jsstream(unsigned long long oldSize,
                                          unsigned long long patchSize,
                                          unsigned long long newSize,
                                          unsigned int cacheBytes) {
    hpatch_TStreamOutput newStream;
    hpatch_TStreamInput oldStream;
    hpatch_TStreamInput patchStream;
    newStream.streamImport = 0;
    newStream.streamSize = (hpatch_StreamPos_t)newSize;
    newStream.read_writed = 0;
    newStream.write = s_write_new;
    oldStream.streamImport = 0;
    oldStream.streamSize = (hpatch_StreamPos_t)oldSize;
    oldStream.read = s_read_old;
    oldStream._private_reserved = 0;
    patchStream.streamImport = 0;
    patchStream.streamSize = (hpatch_StreamPos_t)patchSize;
    patchStream.read = s_read_patch;
    patchStream._private_reserved = 0;

    PatchStreamListener listener;
    listener.base.import = &listener;
    listener.base.onDiffInfo = patch_stream_onDiffInfo;
    listener.base.onPatchFinish = patch_stream_onFinish;
    listener.cache = 0;
    listener.requested = cacheBytes;

    hpatch_BOOL ok = patch_single_stream(&listener.base, &newStream, &oldStream,
                                         &patchStream, 0, 0, 1);
    if (!ok) {
        if (listener.cache) free(listener.cache);
        return 0;
    }
    return 1;
}
