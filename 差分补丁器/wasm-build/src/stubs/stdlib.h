#pragma once
#include <stddef.h>
#ifdef __cplusplus
extern "C" {
#endif
void* malloc(size_t n);
void* calloc(size_t n,size_t size);
void* realloc(void* p,size_t n);
void free(void* p);
void abort(void);
void exit(int code);
void qsort(void* base,size_t n,size_t size,int (*cmp)(const void*,const void*));
#ifdef __cplusplus
}
#endif
