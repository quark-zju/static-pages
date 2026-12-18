---
title: 掩码与混合
weight: 4
---

SIMD 编程的一大挑战是控制流的选择非常有限，因为向量里的每个元素都要执行相同的操作。

这就让平时用一个 `if` 或其他分支就能轻松解决的问题变得棘手得多。用 SIMD 时，必须借助各种[无分支编程](/hpc/pipelining/branchless)技巧来处理这些问题，而这些技巧用起来未必直观。

### 掩码

消除计算中分支的主要方法是*谓词化*，先算出两个分支的结果，再用某种算术技巧或专门的“条件传送”指令进行选择。

```c++
for (int i = 0; i < N; i++)
    a[i] = rand() % 100;

int s = 0;

// branch:
for (int i = 0; i < N; i++)
    if (a[i] < 50)
        s += a[i];

// no branch:
for (int i = 0; i < N; i++)
    s += (a[i] < 50) * a[i];

// also no branch:
for (int i = 0; i < N; i++)
    s += (a[i] < 50 ? a[i] : 0);
```

要把这个循环向量化，需要两条新指令。

- `_mm256_cmpgt_epi32` 逐对比较两个向量中的整数。如果第一个元素大于第二个，对应的掩码就全为一，否则全为零。
- `_mm256_blendv_epi8` 根据给定的掩码混合（组合）两个向量的值。

通过掩码和混合操作，让计算只影响选中的那部分向量元素，就能用类似条件传送的方式实现谓词化。

```c++
const reg c = _mm256_set1_epi32(49);
const reg z = _mm256_setzero_si256();
reg s = _mm256_setzero_si256();

for (int i = 0; i < N; i += 8) {
    reg x = _mm256_load_si256( (reg*) &a[i] );
    reg mask = _mm256_cmpgt_epi32(x, c);
    x = _mm256_blendv_epi8(x, z, mask);
    s = _mm256_add_epi32(s, x);
}
```

（为简洁起见，省略了[水平求和与处理数组尾部剩余元素](../reduction)等细节。）

这是 SIMD 中常见的谓词化方法，但未必最优。这里参与混合的值有一个是零，可以利用这一点，直接与掩码做按位 `and`，省去混合操作。

```c++
const reg c = _mm256_set1_epi32(50);
reg s = _mm256_setzero_si256();

for (int i = 0; i < N; i += 8) {
    reg x = _mm256_load_si256( (reg*) &a[i] );
    reg mask = _mm256_cmpgt_epi32(c, x);
    x = _mm256_and_si256(x, mask);
    s = _mm256_add_epi32(s, x);
}
```

这个循环稍快一些，因为在这款 CPU 上，向量 `and` 比 `blend` 少花一个周期。

还有几条指令也接受掩码作为输入，尤其值得一提的是下面几条。

- `_mm256_blend_epi32` 内建函数是接受 8 位整数掩码的 `blend`，掩码无须用向量表示（所以末尾没有 `v`）。
- `_mm256_maskload_epi32` 和 `_mm256_maskstore_epi32` 内建函数把 SIMD 块的内存加载或存储与掩码 `and` 操作合在一起完成。

使用内建向量类型也能实现谓词化。

```c++
vec *v = (vec*) a;
vec s = {};

for (int i = 0; i < N / 8; i++)
    s += (v[i] < 50 ? v[i] : 0);
```

这些版本的性能都在 13 GFLOPS 左右，因为例子太简单，编译器自己就能把循环向量化。下面来看更复杂、无法自动向量化的例子。

### 查找

下一个例子要在数组中查找指定值，并返回它的位置（也就是 `std::find`）。

```c++
const int N = (1<<12);
int a[N];

int find(int x) {
    for (int i = 0; i < N; i++)
        if (a[i] == x)
            return i;
    return -1;
}
```

为测试 `find` 函数的性能，先用从 $0$ 到 $(N - 1)$ 的数填满数组，再反复随机选一个元素进行查找。

```c++
for (int i = 0; i < N; i++)
    a[i] = i;

for (int t = 0; t < K; t++)
    checksum ^= find(rand() % N);
```

标量版本的性能约为 4 GFLOPS。这个数字把没处理到的元素也算上了，所以请在心里把它除以二（平均只需检查一半元素）。

要做向量化，需要把一整个向量的元素逐个与目标值比较是否相等，得到一个掩码，再想办法检查掩码是否为零。如果非零，所需元素就在这 8 个元素中。

要检查掩码是否为零，可以用 `_mm256_movemask_ps` 内建函数。它从向量的每个 32 位元素中取出最高位，拼成一个 8 位整数掩码。接着就可以判断掩码是否非零，如果非零，还能立即用 `ctz` 指令拿到下标。

```c++
int find(int needle) {
    reg x = _mm256_set1_epi32(needle);

    for (int i = 0; i < N; i += 8) {
        reg y = _mm256_load_si256( (reg*) &a[i] );
        reg m = _mm256_cmpeq_epi32(x, y);
        int mask = _mm256_movemask_ps((__m256) m);
        if (mask != 0)
            return i + __builtin_ctz(mask);
    }

    return -1;
}
```

这个版本约为 20 GFLOPS，速度大约是标量版本的 5 倍。热点循环里只用到 3 条指令。

```nasm
vpcmpeqd  ymm0, ymm1, YMMWORD PTR a[0+rdx*4]
vmovmskps eax, ymm0
test      eax, eax
je        loop
```

检查向量是否为零是个常见操作，SIMD 中有个类似 `test` 的操作可以用。

```c++
int find(int needle) {
    reg x = _mm256_set1_epi32(needle);

    for (int i = 0; i < N; i += 8) {
        reg y = _mm256_load_si256( (reg*) &a[i] );
        reg m = _mm256_cmpeq_epi32(x, y);
        if (!_mm256_testz_si256(m, m)) {
            int mask = _mm256_movemask_ps((__m256) m);
            return i + __builtin_ctz(mask);
        }
    }

    return -1;
}
```

后面仍要用 `movemask` 来做 `ctz`，不过现在热点循环少了一条指令。

```nasm
vpcmpeqd ymm0, ymm1, YMMWORD PTR a[0+rdx*4]
vptest   ymm0, ymm0
je       loop
```

性能并没有提高多少，因为 `vptest` 和 `vmovmskps` 的吞吐量都是 1，循环中的其他操作再怎么调整，瓶颈也都在这里。

为了绕过这个限制，可以每轮处理 16 个元素，分别对两个 256 位 AVX2 寄存器做独立比较，再用按位 `or` 合并结果。

```c++
int find(int needle) {
    reg x = _mm256_set1_epi32(needle);

    for (int i = 0; i < N; i += 16) {
        reg y1 = _mm256_load_si256( (reg*) &a[i] );
        reg y2 = _mm256_load_si256( (reg*) &a[i + 8] );
        reg m1 = _mm256_cmpeq_epi32(x, y1);
        reg m2 = _mm256_cmpeq_epi32(x, y2);
        reg m = _mm256_or_si256(m1, m2);
        if (!_mm256_testz_si256(m, m)) {
            int mask = (_mm256_movemask_ps((__m256) m2) << 8)
                     +  _mm256_movemask_ps((__m256) m1);
            return i + __builtin_ctz(mask);
        }
    }

    return -1;
}
```

排除这个障碍后，性能峰值达到了约 34 GFLOPS。可为什么没到 40？速度不该翻倍吗？

循环中一轮迭代的汇编如下。

```nasm
vpcmpeqd ymm2, ymm1, YMMWORD PTR a[0+rdx*4]
vpcmpeqd ymm3, ymm1, YMMWORD PTR a[32+rdx*4]
vpor     ymm0, ymm3, ymm2
vptest   ymm0, ymm0
je       loop
```

每轮需要执行 5 条指令。虽然相关执行端口的吞吐量都足以让我们平均每周期完成一轮，但这款 CPU（Zen 2）的解码宽度只有 4，因而做不到。性能也就被限制在理想值的 ⅘。

<!--

这款 CPU（Zen 2）只能处理 4 条。下面是 [llvm-mca 报告](/hpc/profiling/mca)中的相关部分。

vpcmpeqd 013
vpcmpeqd 013
vpor 0123
vptest 2

[7]    [8]    [9]    [10]   Instructions:
0.46   0.09    -     0.45   vpcmpeqd	ymm2, ymm1, ymmword ptr [4*rdx + a]
0.40   0.09   0.22   0.29   vpcmpeqd	ymm3, ymm1, ymmword ptr [4*rdx + a+32]
0.34   0.11   0.08   0.47   vpor	ymm0, ymm3, ymm2
 -     1.00   1.00    -     vptest	ymm0, ymm0

-->

为了缓解这个问题，可以再把每轮处理的 SIMD 块数翻一倍。

```c++
unsigned get_mask(reg m) {
    return _mm256_movemask_ps((__m256) m);
}

reg cmp(reg x, int *p) {
    reg y = _mm256_load_si256( (reg*) p );
    return _mm256_cmpeq_epi32(x, y);
}

int find(int needle) {
    reg x = _mm256_set1_epi32(needle);

    for (int i = 0; i < N; i += 32) {
        reg m1 = cmp(x, &a[i]);
        reg m2 = cmp(x, &a[i + 8]);
        reg m3 = cmp(x, &a[i + 16]);
        reg m4 = cmp(x, &a[i + 24]);
        reg m12 = _mm256_or_si256(m1, m2);
        reg m34 = _mm256_or_si256(m3, m4);
        reg m = _mm256_or_si256(m12, m34);
        if (!_mm256_testz_si256(m, m)) {
            unsigned mask = (get_mask(m4) << 24)
                          + (get_mask(m3) << 16)
                          + (get_mask(m2) << 8)
                          +  get_mask(m1);
            return i + __builtin_ctz(mask);
        }
    }

    return -1;
}
```

现在吞吐量达到了 43 GFLOPS，速度约为最初标量实现的 10 倍。

继续扩展到每轮 64 个值就没什么帮助了。对小数组，找到目标后要多做许多次 `movemask`，开销不小。对更大的数组，瓶颈反正也在[内存带宽](/hpc/cpu-cache/bandwidth)。

### 统计出现次数

最后做个练习。这次要统计某个值在数组中出现了多少次，光找出第一次出现的位置还不够。

```c++
int count(int x) {
    int cnt = 0;
    for (int i = 0; i < N; i++)
        cnt += (a[i] == x);
    return cnt;
}
```

要做向量化，只需把比较掩码的每个元素转换成一或零，再求和。

```c++
const reg ones = _mm256_set1_epi32(1);

int count(int needle) {
    reg x = _mm256_set1_epi32(needle);
    reg s = _mm256_setzero_si256();

    for (int i = 0; i < N; i += 8) {
        reg y = _mm256_load_si256( (reg*) &a[i] );
        reg m = _mm256_cmpeq_epi32(x, y);
        m = _mm256_and_si256(m, ones);
        s = _mm256_add_epi32(s, m);
    }

    return hsum(s);
}
```

两种实现都能达到约 15 GFLOPS，编译器自己就能把第一种向量化。

不过，有个技巧编译器想不到。把全一掩码重新解释为整数，得到的就是[负一](/hpc/arithmetic/integer)。所以可以省掉用按位与取最低位的步骤，直接使用掩码本身，最后把结果取负即可。

```c++
int count(int needle) {
    reg x = _mm256_set1_epi32(needle);
    reg s = _mm256_setzero_si256();

    for (int i = 0; i < N; i += 8) {
        reg y = _mm256_load_si256( (reg*) &a[i] );
        reg m = _mm256_cmpeq_epi32(x, y);
        s = _mm256_add_epi32(s, m);
    }

    return -hsum(s);
}
```

在这款架构上，这么做并没有改善性能，因为真正限制吞吐量的是更新 `s` 的操作。它依赖上一轮的结果，所以循环每个 CPU 周期最多推进一轮。把累加器拆成两个，就能利用[指令级并行](../reduction#instruction-level-parallelism)。

```c++
int count(int needle) {
    reg x = _mm256_set1_epi32(needle);
    reg s1 = _mm256_setzero_si256();
    reg s2 = _mm256_setzero_si256();

    for (int i = 0; i < N; i += 16) {
        reg y1 = _mm256_load_si256( (reg*) &a[i] );
        reg y2 = _mm256_load_si256( (reg*) &a[i + 8] );
        reg m1 = _mm256_cmpeq_epi32(x, y1);
        reg m2 = _mm256_cmpeq_epi32(x, y2);
        s1 = _mm256_add_epi32(s1, m1);
        s2 = _mm256_add_epi32(s2, m2);
    }

    s1 = _mm256_add_epi32(s1, s2);

    return -hsum(s1);
}
```

现在性能约为 22 GFLOPS，已经到顶了。

把这段代码改用于更短的数据类型时，别忘了累加器可能溢出。解决办法是再加一个更宽的累加器，定期暂停循环，把局部累加器的值加进去，再清零局部累加器。例如，对 8 位整数，需要再建一层内循环，每次执行 $\lfloor \frac{256-1}{8} \rfloor = 15$ 轮迭代。
 
<!-- TODO: 8-bit example -->
<!-- TODO: ILP first, -1 second -->
