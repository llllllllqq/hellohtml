#pragma once
#include <stddef.h>
#ifdef __cplusplus
extern "C" {
#endif
typedef struct FILE FILE;
extern FILE* stderr;
int fprintf(FILE* f,const char* fmt,...);
int printf(const char* fmt,...);
int snprintf(char* buf,size_t n,const char* fmt,...);
#ifdef __cplusplus
}
#endif
