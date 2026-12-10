#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
#include <new>

extern "C" unsigned char __heap_base;

static unsigned char* g_heap = 0;

extern "C" unsigned char* hd_heap_base(void) {
    uintptr_t p = (uintptr_t)&__heap_base;
    p = (p + 15u) & ~(uintptr_t)15u;
    return (unsigned char*)p;
}

extern "C" void hd_set_heap(unsigned char* p) {
    g_heap = p;
}

static void ensure_mem(uintptr_t end) {
    uintptr_t cur = (uintptr_t)__builtin_wasm_memory_size(0) * 65536u;
    if (end <= cur) return;
    size_t pages = (size_t)((end - cur + 65535u) / 65536u);
    if (__builtin_wasm_memory_grow(0, pages) == (size_t)-1)
        __builtin_trap();
}

struct Header {
    size_t size;
    size_t pad;
};

extern "C" void* malloc(size_t n) {
    if (g_heap == 0) g_heap = hd_heap_base();
    uintptr_t p = ((uintptr_t)g_heap + 15u) & ~(uintptr_t)15u;
    uintptr_t need = p + sizeof(Header) + n;
    ensure_mem(need);
    g_heap = (unsigned char*)need;
    Header* h = (Header*)p;
    h->size = n;
    return (void*)(h + 1);
}

extern "C" void free(void*) {}

extern "C" void* calloc(size_t n, size_t size) {
    size_t total = n * size;
    void* p = malloc(total);
    if (p) memset(p, 0, total);
    return p;
}

extern "C" void* realloc(void* p, size_t n) {
    if (!p) return malloc(n);
    Header* h = ((Header*)p) - 1;
    size_t old = h->size;
    void* q = malloc(n);
    if (q) memcpy(q, p, old < n ? old : n);
    free(p);
    return q;
}

static void swap_bytes(unsigned char* a, unsigned char* b, size_t n) {
    for (size_t i = 0; i < n; ++i) { unsigned char t = a[i]; a[i] = b[i]; b[i] = t; }
}
static void sift_down(unsigned char* base, size_t root, size_t n, size_t size,
                      int (*cmp)(const void*, const void*)) {
    for (;;) {
        size_t child = root * 2 + 1;
        if (child >= n) break;
        if (child + 1 < n && cmp(base + child * size, base + (child + 1) * size) < 0) ++child;
        if (cmp(base + root * size, base + child * size) >= 0) break;
        swap_bytes(base + root * size, base + child * size, size);
        root = child;
    }
}
extern "C" void qsort(void* base, size_t n, size_t size, int (*cmp)(const void*, const void*)) {
    unsigned char* b = (unsigned char*)base;
    for (size_t start = n / 2; start > 0; --start) sift_down(b, start - 1, n, size, cmp);
    for (size_t end = n; end > 1; --end) {
        swap_bytes(b, b + (end - 1) * size, size);
        sift_down(b, 0, end - 1, size, cmp);
    }
}

extern "C" void abort(void) { __builtin_trap(); }
extern "C" void exit(int) { __builtin_trap(); }

extern "C" void* memcpy(void* dst, const void* src, size_t n) {
    unsigned char* d = (unsigned char*)dst;
    const unsigned char* s = (const unsigned char*)src;
    for (size_t i = 0; i < n; ++i) d[i] = s[i];
    return dst;
}

extern "C" void* memmove(void* dst, const void* src, size_t n) {
    unsigned char* d = (unsigned char*)dst;
    const unsigned char* s = (const unsigned char*)src;
    if (d < s) {
        for (size_t i = 0; i < n; ++i) d[i] = s[i];
    } else if (d > s) {
        for (size_t i = n; i > 0; --i) d[i - 1] = s[i - 1];
    }
    return dst;
}

extern "C" void* memset(void* dst, int c, size_t n) {
    unsigned char* d = (unsigned char*)dst;
    for (size_t i = 0; i < n; ++i) d[i] = (unsigned char)c;
    return dst;
}

extern "C" int memcmp(const void* a, const void* b, size_t n) {
    const unsigned char* x = (const unsigned char*)a;
    const unsigned char* y = (const unsigned char*)b;
    for (size_t i = 0; i < n; ++i) {
        if (x[i] != y[i]) return x[i] < y[i] ? -1 : 1;
    }
    return 0;
}

extern "C" size_t strlen(const char* s) {
    size_t n = 0;
    while (s[n]) ++n;
    return n;
}

extern "C" int strcmp(const char* a, const char* b) {
    while (*a && *a == *b) { ++a; ++b; }
    return (unsigned char)*a - (unsigned char)*b;
}

extern "C" int strncmp(const char* a, const char* b, size_t n) {
    for (size_t i = 0; i < n; ++i) {
        if (a[i] != b[i]) return (unsigned char)a[i] - (unsigned char)b[i];
        if (!a[i]) break;
    }
    return 0;
}

extern "C" char* strcpy(char* dst, const char* src) {
    char* d = dst;
    while ((*d++ = *src++)) {}
    return dst;
}

extern "C" char* strchr(const char* s, int c) {
    char ch = (char)c;
    while (*s) { if (*s == ch) return (char*)s; ++s; }
    return ch == 0 ? (char*)s : 0;
}

extern "C" char* strrchr(const char* s, int c) {
    char ch = (char)c;
    const char* last = 0;
    while (*s) { if (*s == ch) last = s; ++s; }
    if (ch == 0) last = s;
    return (char*)last;
}

extern "C" int fprintf(FILE*, const char*, ...) { return 0; }
extern "C" int printf(const char*, ...) { return 0; }
extern "C" int snprintf(char* buf, size_t n, const char* fmt, ...) {
    if (n) buf[0] = 0;
    return 0;
}
extern "C" FILE* stderr = 0;

void* operator new(size_t n) { return malloc(n); }
void* operator new[](size_t n) { return malloc(n); }
void operator delete(void* p) noexcept { free(p); }
void operator delete[](void* p) noexcept { free(p); }
void operator delete(void* p, size_t) noexcept { free(p); }
void operator delete[](void* p, size_t) noexcept { free(p); }

namespace std { const nothrow_t nothrow = nothrow_t(); }
void* operator new(size_t n, const std::nothrow_t&) noexcept { return malloc(n); }
void* operator new[](size_t n, const std::nothrow_t&) noexcept { return malloc(n); }
void operator delete(void* p, const std::nothrow_t&) noexcept { free(p); }
void operator delete[](void* p, const std::nothrow_t&) noexcept { free(p); }

extern "C" int __cxa_guard_acquire(long long*) { return 1; }
extern "C" void __cxa_guard_release(long long*) {}
extern "C" void __cxa_pure_virtual(void) { __builtin_trap(); }
extern "C" void __stack_chk_fail(void) { __builtin_trap(); }
