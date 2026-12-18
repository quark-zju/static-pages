---
title: 寄存器内重排
weight: 6
---

[掩码](../masking)能让操作只作用于部分向量元素。这是一种非常有效且常用的数据处理技巧，不过很多时候，仅仅和其他向量混合还不够，还需要在向量寄存器内部重新排列各个值，完成更复杂的操作。

问题在于，硬件不可能为每种用途都单独增加一条元素重排指令。不过，可以只加一条接受排列下标的通用重排指令，再通过预先计算好的查找表生成这些下标。

这么说或许太抽象了，直接看例子吧。

### 重排与置位计数

*置位计数*（population count），也称为*汉明重量*，就是一个二进制串中值为 `1` 的位数。

这项运算很常用，因此 x86 有专门的指令来统计一个字中置位的个数。

```c++
const int N = (1<<12);
int a[N];

int popcnt() {
    int res = 0;
    for (int i = 0; i < N; i++)
        res += __builtin_popcount(a[i]);
    return res;
}
```

它还支持 64 位整数，能让总吞吐量翻倍。

```c++
int popcnt_ll() {
    long long *b = (long long*) a;
    int res = 0;
    for (int i = 0; i < N / 2; i++)
        res += __builtin_popcountl(b[i]);
    return res;
}
```

这里只需要两条指令，一条与加载融合的置位计数指令和一条加法指令。两者的吞吐量都很高，所以限制来自这款 CPU 为 4 的解码宽度，代码每周期大约能处理 $8+8=16$ 字节。

这些指令在 2008 年前后随 SSE4 加入 x86 CPU。让我们暂时回到向量化尚未流行的年代，试试用其他方法实现置位计数。

最朴素的做法是逐位扫描二进制串。

```c++
__attribute__ (( optimize("no-tree-vectorize") ))
int popcnt() {
    int res = 0;
    for (int i = 0; i < N; i++)
        for (int l = 0; l < 32; l++)
            res += (a[i] >> l & 1);
    return res;
}
```

不出所料，每周期只能处理约 0.2 字节，比 ⅛ 字节多一点。

可以试试按字节处理。先[预计算](/hpc/compilation/precalc)一张只有 256 项的*查找表*，存放每种字节值的置位数，再逐个遍历数组的原始字节并查表。

```c++
struct Precalc {
    alignas(64) char counts[256];

    constexpr Precalc() : counts{} {
        for (int m = 0; m < 256; m++)
            for (int i = 0; i < 8; i++)
                counts[m] += (m >> i & 1);
    }
};

constexpr Precalc P;

int popcnt() {
    auto b = (unsigned char*) a; // careful: plain "char" is signed
    int res = 0;
    for (int i = 0; i < 4 * N; i++)
        res += P.counts[b[i]];
    return res;
}
```

现在每周期能处理约 2 字节，换用 16 位的字（`unsigned short`）后，能提高到约 2.7 字节。

与 `popcnt` 指令相比，这种方案仍然很慢，不过现在可以向量化了。这里采用另一种办法，省去用[聚集](../moving#non-contiguous-load)指令加速的尝试。把查找表缩小到能装进一个寄存器，再用专门的 [pshufb](https://software.intel.com/sites/landingpage/IntrinsicsGuide/#text=pshuf&techs=AVX,AVX2&expand=6331) 指令并行查表。

最初在 128 位 SSE3 中引入的 `pshufb` 接受两个寄存器。一个存放含 16 个字节值的查找表，另一个存放 16 个 4 位下标（0 到 15），指定每个位置应选取哪个字节。到了 256 位的 AVX2，为了避开 32 字节查找表所需的别扭的 5 位下标，指令改为在两个 128 位通道内分别执行相同的重排操作。

因此，针对这里的需求，创建一张 16 字节的查找表，存放每种半字节（nibble）的置位数，再把表重复放两遍。

```c++
const reg lookup = _mm256_setr_epi8(
    /* 0 */ 0, /* 1 */ 1, /* 2 */ 1, /* 3 */ 2,
    /* 4 */ 1, /* 5 */ 2, /* 6 */ 2, /* 7 */ 3,
    /* 8 */ 1, /* 9 */ 2, /* a */ 2, /* b */ 3,
    /* c */ 2, /* d */ 3, /* e */ 3, /* f */ 4,

    /* 0 */ 0, /* 1 */ 1, /* 2 */ 1, /* 3 */ 2,
    /* 4 */ 1, /* 5 */ 2, /* 6 */ 2, /* 7 */ 3,
    /* 8 */ 1, /* 9 */ 2, /* a */ 2, /* b */ 3,
    /* c */ 2, /* d */ 3, /* e */ 3, /* f */ 4
);
```

现在，要计算一个向量的置位数，只需把每个字节拆成低半字节和高半字节，再用这张表查出各自的置位数。剩下的事就是小心地把它们加起来。

```c++
const reg low_mask = _mm256_set1_epi8(0x0f);

int popcnt() {
    int k = 0;

    reg t = _mm256_setzero_si256();

    for (; k + 15 < N; k += 15) {
        reg s = _mm256_setzero_si256();
        
        for (int i = 0; i < 15; i += 8) {
            reg x = _mm256_load_si256( (reg*) &a[k + i] );
            
            reg l = _mm256_and_si256(x, low_mask);
            reg h = _mm256_and_si256(_mm256_srli_epi16(x, 4), low_mask);

            reg pl = _mm256_shuffle_epi8(lookup, l);
            reg ph = _mm256_shuffle_epi8(lookup, h);

            s = _mm256_add_epi8(s, pl);
            s = _mm256_add_epi8(s, ph);
        }

        t = _mm256_add_epi64(t, _mm256_sad_epu8(s, _mm256_setzero_si256()));
    }

    int res = hsum(t);

    while (k < N)
        res += __builtin_popcount(a[k++]);

    return res;
}
```

这段代码每周期大约处理 30 字节。理论上内循环可以处理 32 字节，但每迭代 15 次就得停下来一次，因为 8 位计数器可能溢出。

`pshufb` 指令在一些 SIMD 算法中如此重要，以至于想出这个算法的 [Wojciech Muła](http://0x80.pl/) 直接拿它做了自己的 [Twitter 用户名](https://twitter.com/pshufb)。置位计数还能算得更快。可以看看他的 [GitHub 仓库](https://github.com/WojciechMula/sse-popcount)，里面有多种向量化的置位计数实现。他[最近的论文](https://arxiv.org/pdf/1611.07612.pdf)详细介绍了最先进的方法。

### 排列与查找表

本章最后一个重要例子是 `filter`（过滤）。这是一项非常重要的数据处理基本操作，输入一个数组，只输出满足给定谓词的元素，并保持它们原有的顺序。

单线程标量版本实现起来非常简单，维护一个计数器，每写入一次就加一。

```c++
int a[N], b[N];

int filter() {
    int k = 0;

    for (int i = 0; i < N; i++)
        if (a[i] < P)
            b[k++] = a[i];

    return k;
}
```

要对它做向量化，我们会用到 `_mm256_permutevar8x32_epi32` 内建函数。它接收一个数据向量，再根据一个下标向量逐个选取其中的值。虽然名字里有 permute，但严格说它做的并非*排列*，只是把值*复制*到一个新向量里，结果允许有重复值。

算法的基本思路如下。

- 对一个向量的数据计算谓词，这里就是通过比较得到掩码。
- 用 `movemask` 指令得到一个 8 位标量掩码。
- 以该掩码为下标查表，得到一种排列，把满足谓词的元素按原有顺序移到向量开头。
- 用 `_mm256_permutevar8x32_epi32` 内建函数重排各个值。
- 把重排后的整个向量写入缓冲区，末尾可能有些无用数据，但前缀是正确的。
- 计算标量掩码的置位数，把缓冲区指针向前移动相应数量的元素。

首先，需要预先计算各种排列。

```c++
struct Precalc {
    alignas(64) int permutation[256][8];

    constexpr Precalc() : permutation{} {
        for (int m = 0; m < 256; m++) {
            int k = 0;
            for (int i = 0; i < 8; i++)
                if (m >> i & 1)
                    permutation[m][k++] = i;
        }
    }
};

constexpr Precalc T;
```

接着就可以实现算法本身。

```c++
const reg p = _mm256_set1_epi32(P);

int filter() {
    int k = 0;

    for (int i = 0; i < N; i += 8) {
        reg x = _mm256_load_si256( (reg*) &a[i] );
        
        reg m = _mm256_cmpgt_epi32(p, x);
        int mask = _mm256_movemask_ps((__m256) m);
        reg permutation = _mm256_load_si256( (reg*) &T.permutation[mask] );
        
        x = _mm256_permutevar8x32_epi32(x, permutation);
        _mm256_storeu_si256((reg*) &b[k], x);
        
        k += __builtin_popcount(mask);
    }

    return k;
}
```

向量化版本实现起来费了点工夫，但速度是标量版本的 6 到 7 倍（`P` 很小或很大时，[分支变得容易预测](/hpc/pipelining/branching)，加速比会略低一些）。

![](../img/filter.svg)

这个循环的性能仍然相对较低，每轮需要 4 个 CPU 周期，因为在这款 CPU（Zen 2）上，`movemask`、`permute` 和 `store` 的吞吐量都很低，而且都得经过同一个执行端口（P2）。在其他大多数 x86 CPU 上，预计速度能再翻一倍左右。

在 AVX-512 上，过滤操作还能快得多。它有一条专门的“[压缩](https://www.intel.com/content/www/us/en/docs/intrinsics-guide/index.html#ig_expand=7395,7392,7269,4868,7269,7269,1820,1835,6385,5051,4909,4918,5051,7269,6423,7410,150,2138,1829,1944,3009,1029,7077,519,5183,4462,4490,1944,1395&text=_mm512_mask_compress_epi32)”指令，接收一个数据向量和一个掩码，把未被屏蔽的元素连续写出。对于快速排序等依赖各种过滤子程序的算法，这能带来巨大的性能提升。

<!--

可以用寄存器，也可以从内存中取值。还有一些指令使用立即数（也必须是编译期常量吗？）

_mm256_permute2x128_si256 — 交换通道
_mm256_slli_si256 srli
_mm256_permute_ps 使用掩码

https://stackoverflow.com/questions/9795529/how-to-find-the-horizontal-maximum-in-a-256-bit-avx-vector Norbert P. 和 Peter Cordes

_MM_SHUFFLE

https://stackoverflow.com/questions/37088449/macro-for-generating-immediates-for-avx-shuffle-intrinsics

-->
