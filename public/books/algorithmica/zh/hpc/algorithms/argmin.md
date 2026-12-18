---
title: 用 SIMD 求最小值的下标
weight: 7
---

求数组的*最小值*与其他归约操作没什么区别，[很容易向量化](/hpc/simd/reduction)。使用 AVX2 时，只需用方便的内建函数 `_mm256_min_epi32` 做内层运算。它能在一个周期内对两个 8 元素向量逐项取最小值，甚至比标量操作还快，后者至少需要一次比较和一次条件移动。

求最小元素的*下标*（*argmin*）要难得多，但依然可以高效地向量化。本节将设计一种算法，求最小值下标的速度几乎和求最小值一样快，约为朴素标量实现的 15 倍。

### 标量基准

做基准测试时，先生成一个由随机 32 位整数组成的数组，再反复查找其中最小元素的下标（若最小值不唯一，取第一个）：

```c++
const int N = (1 << 16);
alignas(32) int a[N];

for (int i = 0; i < N; i++)
    a[i] = rand();
```

为了便于讲解，假设 $N$ 是 2 的幂。所有实验都取 $N=2^{13}$，这样就不用考虑[内存带宽](/hpc/cpu-cache/bandwidth)了。

用标量代码实现 argmin，只需把原来记录的最小值换成它的下标：

```c++
int argmin(int *a, int n) {
    int k = 0;

    for (int i = 0; i < n; i++)
        if (a[i] < a[k])
            k = i;
    
    return k;
}
```

性能约为 1.5 GFLOPS，也就是平均每秒处理 $1.5 \cdot 10^9$ 个值，约合每周期 0.75 个值（CPU 主频为 2 GHz）。

来跟 `std::min_element` 比一比：

```c++
int argmin(int *a, int n) {
    int k = std::min_element(a, a + n) - a;
    return k;
}
```

<!--

https://github.com/llvm-mirror/libcxx/blob/78d6a7767ed57b50122a161b91f59f19c9bd0d19/include/algorithm#L2489

https://github.com/gcc-mirror/gcc/blob/16e2427f50c208dfe07d07f18009969502c25dc8/libstdc%2B%2B-v3/include/bits/stl_algo.h#L5606

```nasm
lea	r8, 24[rdx]	# __first,
mov	r11d, DWORD PTR [rax]
cmp	DWORD PTR 12[rdx], r11d
cmovl	rax, r10	# __result,, __result, __first
```

```nasm
cmp	eax, r12d	# prephitmp_103, _108	
jle	.L36	#,	
mov	eax, r12d	# prephitmp_103, _108	
mov	ecx, ebp	# k, ivtmp.29	
.L36:	
lea	rdx, 4[r8]	# ivtmp.29,	
```

```nasm
cmp	eax, r12d	# prephitmp_103, _108	
jle	.L36	#,	
mov	eax, r12d	# prephitmp_103, _108	
mov	ecx, ebp	# k, ivtmp.29	
.L36:	
lea	rdx, 4[r8]	# ivtmp.29,	
```

-->

GCC 提供的版本只有约 0.28 GFLOPS。看来编译器没能看透这层层抽象。又一次提醒我们，千万别用 STL。

### 下标向量

标量实现难以向量化，是因为相邻迭代之间有依赖关系。优化[数组求和](/hpc/simd/reduction)时也遇到过同样的问题。当时我们把数组分成了 8 组，下标对 8 取模后余数相同的元素归为一组。这里也能用同一招，只是还得兼顾数组下标。

把连续的元素及其下标分别装进向量后，就可以用[谓词执行](/hpc/pipelining/branchless)并行处理：

```c++
typedef __m256i reg;

int argmin(int *a, int n) {
    // indices on the current iteration
    reg cur = _mm256_setr_epi32(0, 1, 2, 3, 4, 5, 6, 7);
    // the current minimum for each slice
    reg min = _mm256_set1_epi32(INT_MAX);
    // its index (argmin) for each slice
    reg idx = _mm256_setzero_si256();

    for (int i = 0; i < n; i += 8) {
        // load a new SIMD block
        reg x = _mm256_load_si256((reg*) &a[i]);
        // find the slices where the minimum is updated
        reg mask = _mm256_cmpgt_epi32(min, x);
        // update the indices
        idx = _mm256_blendv_epi8(idx, cur, mask);
        // update the minimum (can also similarly use a "blend" here, but min is faster)
        min = _mm256_min_epi32(x, min);
        // update the current indices
        const reg eight = _mm256_set1_epi32(8);
        cur = _mm256_add_epi32(cur, eight);       // 
        // can also use a "blend" here, but min is faster
    }

    // find the argmin in the "min" register and return its real index

    int min_arr[8], idx_arr[8];
    
    _mm256_storeu_si256((reg*) min_arr, min);
    _mm256_storeu_si256((reg*) idx_arr, idx);

    int k = 0, m = min_arr[0];

    for (int i = 1; i < 8; i++)
        if (min_arr[i] < m)
            m = min_arr[k = i];

    return idx_arr[k];
}
```

性能约为 8 到 8.5 GFLOPS。迭代之间仍有一定依赖，可以让每轮迭代处理超过 8 个元素，利用[指令级并行](/hpc/simd/reduction#instruction-level-parallelism)进一步优化。

这样会快很多，但仍赶不上单求最小值的速度（约 24 GFLOPS），因为还有另一个瓶颈。每次迭代需要一次融合加载的比较、一次融合加载的取最小值、一次混合和一次加法，处理 8 个元素共需 4 条指令。这款 CPU（Zen 2）的解码宽度只有 4，所以即便设法消除所有其他瓶颈，性能上限也只有 8 × 2 = 16 GFLOPS。

我们换一种做法，减少处理每个元素所需的指令数。

### 分支并不可怕

运行标量版本时，我们多久才更新一次最小值？

直觉告诉我们，若所有值都独立随机抽取，下一个元素比之前所有元素都小的情况应该不多。更准确地说，这件事发生的概率等于已处理元素个数的倒数。因此，条件 `a[i] < a[k]` 成立次数的期望就是调和级数的部分和：

$$
\frac{1}{2} + \frac{1}{3} + \frac{1}{4} + \ldots + \frac{1}{n} = O(\ln(n))
$$

所以，数组有一百个元素时，最小值大约更新 5 次，一千个元素时约 7 次，哪怕有一百万个元素，也只更新约 14 次。相对于检查新最小值的总次数，这个比例实在很小。

编译器大概自己推断不出来，我们就[明确告诉它](/hpc/compilation/situational)：

```c++
int argmin(int *a, int n) {
    int k = 0;

    for (int i = 0; i < n; i++)
        if (a[i] < a[k]) [[unlikely]]
            k = i;
    
    return k;
}
```

编译器据此[优化了机器码布局](/hpc/architecture/layout)，现在 CPU 执行循环时能达到约 2 GFLOPS。比起没有提示时的 1.5 GFLOPS，提升虽小，却也可观。

既然整个计算过程只更新十几次最小值，那就可以省掉向量混合和下标更新，只维护最小值，定期检查它有没有变化。一旦发现变化，用多慢的办法更新最小值下标都行，反正只会调用几次。

用 SIMD 实现时，每轮迭代只需一次向量加载、一次比较和一次全零测试：

```c++
int argmin(int *a, int n) {
    int min = INT_MAX, idx = 0;
    
    reg p = _mm256_set1_epi32(min);

    for (int i = 0; i < n; i += 8) {
        reg y = _mm256_load_si256((reg*) &a[i]); 
        reg mask = _mm256_cmpgt_epi32(p, y);
        if (!_mm256_testz_si256(mask, mask)) { [[unlikely]]
            for (int j = i; j < i + 8; j++)
                if (a[j] < min)
                    min = a[idx = j];
            p = _mm256_set1_epi32(min);
        }
    }
    
    return idx;
}
```

性能已经达到约 8.5 GFLOPS，但循环现在受限于 `testz` 指令，它的吞吐量只有每周期一条。解决办法是加载两个相邻的 SIMD 数据块，逐项取最小值，让一次 `testz` 实际上能处理 16 个元素：

```c++
int argmin(int *a, int n) {
    int min = INT_MAX, idx = 0;
    
    reg p = _mm256_set1_epi32(min);

    for (int i = 0; i < n; i += 16) {
        reg y1 = _mm256_load_si256((reg*) &a[i]);
        reg y2 = _mm256_load_si256((reg*) &a[i + 8]);
        reg y = _mm256_min_epi32(y1, y2);
        reg mask = _mm256_cmpgt_epi32(p, y);
        if (!_mm256_testz_si256(mask, mask)) { [[unlikely]]
            for (int j = i; j < i + 16; j++)
                if (a[j] < min)
                    min = a[idx = j];
            p = _mm256_set1_epi32(min);
        }
    }
    
    return idx;
}
```

这个版本能达到约 10 GFLOPS。要消除其余瓶颈，还可以做两件事：

- 把块大小增至 32 个元素，挖掘更多指令级并行性。
- 优化块内下标的计算。先只记下块号，最后再回来找一次精确位置。这样，每次检测到新最小值时，只需求出最小值并广播到向量中，做法更简单，也快得多。

两项优化都实现后，性能跃升到惊人的约 22 GFLOPS：

```c++
int argmin(int *a, int n) {
    int min = INT_MAX, idx = 0;
    
    reg p = _mm256_set1_epi32(min);

    for (int i = 0; i < n; i += 32) {
        reg y1 = _mm256_load_si256((reg*) &a[i]);
        reg y2 = _mm256_load_si256((reg*) &a[i + 8]);
        reg y3 = _mm256_load_si256((reg*) &a[i + 16]);
        reg y4 = _mm256_load_si256((reg*) &a[i + 24]);
        y1 = _mm256_min_epi32(y1, y2);
        y3 = _mm256_min_epi32(y3, y4);
        y1 = _mm256_min_epi32(y1, y3);
        reg mask = _mm256_cmpgt_epi32(p, y1);
        if (!_mm256_testz_si256(mask, mask)) { [[unlikely]]
            idx = i;
            for (int j = i; j < i + 32; j++)
                min = (a[j] < min ? a[j] : min);
            p = _mm256_set1_epi32(min);
        }
    }

    for (int i = idx; i < idx + 31; i++)
        if (a[i] == min)
            return i;
    
    return idx + 31;
}
```

这已经接近极限了，毕竟单求最小值也就能达到 24 到 25 GFLOPS。

这些大量使用分支的 SIMD 实现只有一个问题，它们都依赖于最小值极少更新这一前提。随机输入满足这个条件，但最坏情况就不同了。如果用递减序列填满数组，最后一种实现的性能会降至约 2.7 GFLOPS，速度几乎只剩十分之一（不过还是比标量代码快，因为每块只需求一次最小值）。

一种补救办法是借鉴快速排序等随机化算法，自己打乱输入，按随机顺序遍历数组。这样可以避免最坏情况下的性能损失，但随机数生成和[访存](/hpc/cpu-cache/prefetching)方面的问题让实现变得棘手。还有个更简单的办法。

### 先找最小值，再找下标

我们知道怎样快速[求数组的最小值](/hpc/simd/reduction)，也知道怎样快速[在数组中查找元素](/hpc/simd/masking#searching)，何不分两步，先求最小值，再查找它呢？

```c++
int argmin(int *a, int n) {
    int needle = min(a, n);
    int idx = find(a, n, needle);
    return idx;
}
```

如果把两个子程序都优化到位（见上面的链接），随机数组能达到约 18 GFLOPS，递减数组约 12 GFLOPS。这很合理，因为两种情况下预计分别要读取数组 1.5 遍和 2 遍。这个结果还算不错，至少避开了最坏情况下近十倍的性能差距。问题在于，数组更大时，即使瓶颈已经从计算转移到了[内存带宽](/hpc/cpu-cache/bandwidth)，这部分性能损失依然存在。

好在我们已经知道怎么解决。把数组分成大小固定为 $B$ 的块，逐块计算最小值，同时维护全局最小值。如果新块的最小值小于全局最小值，就更新全局最小值，并记下它所在的块号。处理完整个数组后，只需回到那个块，扫描其中的 $B$ 个元素，找出最小值的下标。

这样总共只需处理 $(N + B)$ 个元素，也就不必损失一半或三分之一的性能：

```c++
const int B = 256;

// returns the minimum and its first block
pair<int, int> approx_argmin(int *a, int n) {
    int res = INT_MAX, idx = 0;
    for (int i = 0; i < n; i += B) {
        int val = min(a + i, B);
        if (val < res) {
            res = val;
            idx = i;
        }
    }
    return {res, idx};
}

int argmin(int *a, int n) {
    auto [needle, base] = approx_argmin(a, n);
    int idx = find(a + base, B, needle);
    return base + idx;
}
```

最终实现在随机数组和递减数组上的性能分别约为 22 和 19 GFLOPS。

完整实现连同 `min()` 和 `find()` 大约有 100 行。感兴趣的话可以[看看代码](https://github.com/sslotin/amh-code/blob/main/argmin/combined.cc)，不过离生产可用还有很长一段距离。

### 小结

以下是所有实现的测试结果汇总：

```
algorithm    rand   decr   reason for the performance difference
-----------  -----  -----  -------------------------------------------------------------
std          0.28   0.28   
scalar       1.54   1.89   efficient branch prediction
+ hinted     1.95   0.75   wrong hint
index        8.17   8.12
simd         8.51   1.65   scalar-based argmin on each iteration
+ ilp        10.22  1.74   ^ same
+ optimized  22.44  2.70   ^ same, but faster because there are less inter-dependencies
min+find     18.21  12.92  find() has to scan the entire array
+ blocked    22.23  19.29  we still have an optional horizontal minimum every B elements
```

这些结果仅供参考。测量[噪声很大](/hpc/profiling/noise)，而且只测试了两种输入分布、一种数组大小（$N=2^{13}$，刚好占满 L1 缓存）、一种架构（Zen 2）和一个略显过时的编译器版本（GCC 9.3）。基准测试代码稍有改动，编译器的优化结果也可能大变。

还有一些细节可以优化，但提升空间不到 10%，我就没费这个劲。也许哪天我会鼓起勇气，把算法优化到理论极限，处理数组长度不能被块大小整除和内存未对齐等情况，再在多种架构上认真重跑基准测试，把 p 值之类的统计量也算出来。如果有人抢先做完，请[告诉我](http://sereja.me/)。

### 致谢

第一种基于下标的 SIMD 算法由 Wojciech Muła 于 2018 年[最先提出](http://0x80.pl/notesen/2018-10-03-simd-index-of-min.html)。

感谢 Zach Wegner [指出](https://twitter.com/zwegner/status/1491520929138151425)，用内建函数手写 Muła 的算法可以提高性能（我最初用的是 [GCC 向量类型](/hpc/simd/intrinsics/#gcc-vector-extensions)）。

<!--

Thanks to Alexander Monakov for [being meticulous](https://twitter.com/_monoid/status/1491827976438231049) and pushing me to investigate the STL version.

-->

文章发表后，我发现 [Marshall Lochbaum](https://www.aplwiki.com/wiki/Marshall_Lochbaum)，也就是 [BQN](https://mlochbaum.github.io/BQN/) 的作者，在 2019 年参与 Dyalog APL 开发时设计过一种[非常相似的算法](https://forums.dyalog.com/viewtopic.php?f=13&t=1579&sid=e2cbd69817a17a6e7b1f76c677b1f69e#p6239)。大家不妨多关注一下数组编程语言！
