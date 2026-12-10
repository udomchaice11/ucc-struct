// Numeric left-looking LDLᵀ factorization. The upper-triangular input and
// lower-triangular factor use CSC without permutations in this kernel.
// Scratch storage is zero-filled by the caller. The return value is a
// nonpositive pivot index, or n when factorization succeeds.
int factor(int n, const int *ap, const int *ai, const double *ax, const int *parent,
           const int *lp, int *li, double *lx, double *diagonal, int *flag,
           int *count, int *path, int *pattern, double *work) {
    for (int k = 0; k < n; k++) flag[k] = -1;

    for (int k = 0; k < n; k++) {
        int top = n;
        flag[k] = k;
        for (int p = ap[k]; p < ap[k + 1]; p++) {
            const int i = ai[p];
            const double a = ax[p];
            if (a == 0.0) continue;
            work[i] += a;
            int length = 0;
            for (int j = i; flag[j] != k; j = parent[j]) {
                path[length++] = j;
                flag[j] = k;
            }
            while (length) pattern[--top] = path[--length];
        }

        double pivot = work[k];
        double scale = __builtin_fabs(pivot);
        if (scale < 1e-30) scale = 1e-30;
        work[k] = 0.0;
        for (; top < n; top++) {
            const int j = pattern[top];
            const double y = work[j];
            work[j] = 0.0;
            const int end = lp[j] + count[j];
            for (int p = lp[j]; p < end; p++) work[li[p]] -= lx[p] * y;
            const double l = y / diagonal[j];
            pivot -= y * l;
            li[end] = k;
            lx[end] = l;
            count[j]++;
        }
        if (!(pivot > scale * 1e-11) || !__builtin_isfinite(pivot)) return k;
        diagonal[k] = pivot;
    }
    return n;
}

void solve(int n, const int *lp, const int *li, const double *lx, const double *diag, double *rhs) {
    for (int j = 0; j < n; j++) {
        const double x = rhs[j];
        for (int p = lp[j]; p < lp[j + 1]; p++) rhs[li[p]] -= lx[p] * x;
    }
    for (int j = 0; j < n; j++) rhs[j] /= diag[j];
    for (int j = n - 1; j >= 0; j--) {
        for (int p = lp[j]; p < lp[j + 1]; p++) rhs[j] -= lx[p] * rhs[li[p]];
    }
}
