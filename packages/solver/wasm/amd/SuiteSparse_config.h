#ifndef UCC_AMD_CONFIG_H
#define UCC_AMD_CONFIG_H
/* Standalone ABI used by the vendored 32-bit AMD 3.3.3 sources. */
#include <stdint.h>
#include <limits.h>
#include <math.h>
#include <stdlib.h>
#include <stddef.h>
#include <stdbool.h>

#define SUITESPARSE_VER_CODE(major, minor) ((major) * 1000 + (minor))
#define SUITESPARSE__VERCODE(major, minor, patch) ((major) * 1000000 + (minor) * 1000 + (patch))
#define SUITESPARSE__VERSION SUITESPARSE__VERCODE(7, 10, 1)
#define SUITESPARSE_PRINTF(args) ((void)0)

static inline void *SuiteSparse_malloc(size_t count, size_t size) {
    if (size != 0 && count > SIZE_MAX / size) return NULL;
    return malloc(count * size);
}

static inline void *SuiteSparse_free(void *p) {
    free(p);
    return NULL;
}
#endif
