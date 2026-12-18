---
title: 用 SIMD 计算前缀和
weight: 8
---

*前缀和*又称*累积和*、*包含式扫描*，简称*扫描*。它是由数列 $a_i$ 按照下列规则生成的数列 $b_i$：

$$
\begin{aligned}
b_0 &= a_0
\\ b_1 &= a_0 + a_1
\\ b_2 &= a_0 + a_1 + a_2
\\ &\ldots
\end{aligned}
$$

换句话说，输出序列的第 $k$ 项等于输入序列前 $k$ 项之和。

前缀和是许多算法的重要基础操作，尤其是在并行算法中，计算速度几乎与处理器数量成正比。要在单个 CPU 核心上用 SIMD 并行加速就难多了。不过我们还是来试一试，最终会得到一个速度约为标量基准实现 2.5 倍的算法。

### 基准实现

我们可以直接调用 STL 的 `std::partial_sum` 作为基准，但为了讲清楚原理，这里还是手写一遍。创建一个整数数组，然后依次把前一个元素加到当前元素上：

```c++
void prefix(int *a, int n) {
    for (int i = 1; i < n; i++)
        a[i] += a[i - 1];
}
```

看起来每次迭代都要读两次、加一次、写一次。当然，编译器会用寄存器作为累加器，省掉多余的读取：

```nasm
loop:
    add     edx, DWORD PTR [rax]
    mov     DWORD PTR [rax-4], edx
    add     rax, 4
    cmp     rax, rcx
    jne     loop
```

[展开](/hpc/architecture/loops)循环后，实际上只剩下两条指令，一条将读取和加法融合在一起，另一条写回结果。理论上可以达到 2 GFLOPS（借助[超标量处理](/hpc/pipelining)，每个 CPU 周期处理一个元素）。但由于存储系统要在读写之间不断[切换](/hpc/cpu-cache/bandwidth#directional-access)，实际性能在 1.2 到 1.6 GFLOPS 之间，具体取决于数组大小。

### 向量化

并行计算前缀和的一种办法是把数组切成小块，分别计算各块的*局部*前缀和，然后再遍历一遍，给每块的所有结果都加上该块之前的元素总和。

![](../img/prefix-outline.png)

这样，无论是计算局部前缀和，还是之后的累加，各块都能并行处理，所以通常有多少个处理器就分成多少块。但这里只能用一个 CPU 核心，而且 SIMD [非顺序访存](/hpc/simd/moving#non-contiguous-load)的效果很差。因此我们把块大小固定为一个 SIMD 通道的宽度，在寄存器内计算前缀和。

计算局部前缀和时，我们采用另一种并行算法。通常它的效率不高（总工作量为 $O(n \log n)$，超过线性复杂度），但当数据已经在 SIMD 寄存器里时，效果就相当不错。思路是迭代 $\log n$ 次，第 $k$ 次迭代时，对所有符合条件的 $i$，将 $a_{i - 2^k}$ 加到 $a_i$ 上：

```c++
for (int l = 0; l < logn; l++)
    // (atomically and in parallel):
    for (int i = (1 << l); i < n; i++)
        a[i] += a[i - (1 << l)];
```

用归纳法即可证明算法的正确性。假设第 $k$ 次迭代开始时，每个元素 $a_i$ 等于原数组区间 $(i - 2^k, i]$ 的和，那么加上 $a_{i - 2^k}$ 后，它就等于区间 $(i - 2^{k+1}, i]$ 的和。经过 $O(\log n)$ 次迭代，数组就变成了自身的前缀和。

用 SIMD 实现时，可以通过[置换](/hpc/simd/shuffling)把第 $i$ 个元素与第 $(i-2^k)$ 个元素对齐，但这样太慢。我们用 `sll`（通道内左移）指令，它恰好能完成这项操作，还会把空出来的位置补零：

```c++
typedef __m128i v4i;

v4i prefix(v4i x) {
    // x = 1, 2, 3, 4
    x = _mm_add_epi32(x, _mm_slli_si128(x, 4));
    // x = 1, 2, 3, 4
    //   + 0, 1, 2, 3
    //   = 1, 3, 5, 7
    x = _mm_add_epi32(x, _mm_slli_si128(x, 8));
    // x = 1, 3, 5, 7
    //   + 0, 0, 1, 3
    //   = 1, 3, 6, 10
    return x;
}
```

可惜，这条指令的 256 位版本只能在两个 128 位通道内分别按字节移位。AVX 指令经常如此：

```c++
typedef __m256i v8i;

v8i prefix(v8i x) {
    // x = 1, 2, 3, 4, 5, 6, 7, 8
    x = _mm256_add_epi32(x, _mm256_slli_si256(x, 4));
    x = _mm256_add_epi32(x, _mm256_slli_si256(x, 8));
    x = _mm256_add_epi32(x, _mm256_slli_si256(x, 16)); // <- this does nothing
    // x = 1, 3, 6, 10, 5, 11, 18, 26
    return x;
}
```

用它计算每组 4 个元素的前缀和仍然能快一倍，不过累加时得切换到 128 位的 SSE。先写个辅助函数，完整计算局部前缀和：

```c++
void prefix(int *p) {
    v8i x = _mm256_load_si256((v8i*) p);
    x = _mm256_add_epi32(x, _mm256_slli_si256(x, 4));
    x = _mm256_add_epi32(x, _mm256_slli_si256(x, 8));
    _mm256_store_si256((v8i*) p, x);
}
```

接着为累加阶段再写个辅助函数。它同样接收指向 4 元素块的指针，还接收一个由前面各块的累积和填满的 4 元素向量。函数要把这个向量加到当前块上，同时更新向量，以便传给下一块（为此要在相加前广播当前块的最后一个元素）：

<!--

Not managing to come up with a more characteristic name, we are going to call it `accumulate`:

-->

```c++
v4i accumulate(int *p, v4i s) {
    v4i d = (v4i) _mm_broadcast_ss((float*) &p[3]);
    v4i x = _mm_load_si128((v4i*) p);
    x = _mm_add_epi32(s, x);
    _mm_store_si128((v4i*) p, x);
    return _mm_add_epi32(s, d);
}
```

有了 `prefix` 和 `accumulate`，只要把两者组合起来，就得到了遍历两次的算法：

```c++
void prefix(int *a, int n) {
    for (int i = 0; i < n; i += 8)
        prefix(&a[i]);
    
    v4i s = _mm_setzero_si128();
    
    for (int i = 4; i < n; i += 4)
        s = accumulate(&a[i], s);
}
```

算法速度已经略高于标量实现的两倍。但数组大到 L3 缓存放不下时，速度就会下降。整个数组要读两遍，所以吞吐量约为[内存双向带宽](/hpc/cpu-cache/bandwidth)的一半。

![](../img/prefix-simd.svg)

还有一组有趣的数据。单独运行 `prefix` 阶段时，性能约为 8.1 GFLOPS。`accumulate` 稍慢，约为 5.8 GFLOPS。简单验算一下，整体性能应该是 $\frac{1}{ \frac{1}{5.8} + \frac{1}{8.1} } \approx 3.4$。

### 分块

可见，大数组的瓶颈在于内存带宽。把数组分成能装进缓存的小块，逐块处理，就能避免从内存重新读取整个数组。只需把前面各块的总和传给下一块，所以可以设计一个接口类似于 `accumulate` 的 `local_prefix` 函数：

```c++
const int B = 4096; // <- ideally should be slightly less or equal to the L1 cache

v4i local_prefix(int *a, v4i s) {
    for (int i = 0; i < B; i += 8)
        prefix(&a[i]);
    
    for (int i = 0; i < B; i += 4)
        s = accumulate(&a[i], s);

    return s;
}

void prefix(int *a, int n) {
    v4i s = _mm_setzero_si128();
    for (int i = 0; i < n; i += B)
        s = local_prefix(a + i, s);
}
```

（这里需要保证 $N$ 是 $B$ 的整数倍，暂且忽略这类实现细节。）

分块后性能明显提高，即使数组能放进缓存也有改善：

![](../img/prefix-blocked.svg)

对于存放在内存中的大数组，分块后的速度只有原来的约 1.5 倍，达不到 2 倍。原因是第二次遍历缓存中的块时，内存控制器一直闲着，没有去读取下一块。[硬件预取器](/hpc/cpu-cache/prefetching)还没聪明到能识别这种访问模式。

### 连续加载

有几种办法可以提高带宽利用率。最直接的是用[软件预取](/hpc/cpu-cache/prefetching)，处理当前块时就显式请求下一块的数据。

最好在 `accumulate` 阶段加入预取，因为它比 `prefix` 慢，占用的内存带宽也更少：

```c++
v4i accumulate(int *p, v4i s) {
    __builtin_prefetch(p + B); // <-- prefetch the next block
    // ...
    return s;
}
```

数组能放进缓存时性能略有下降，但对内存中的大数组，性能更接近 2 GFLOPS 了：

![](../img/prefix-prefetch.svg)

另一种做法是把两个阶段*交错执行*。我们可以让两个阶段同时推进，让 `accumulate` 始终落后固定的迭代次数，这样就无需按大块轮流执行两个阶段了。这个思路类似于 [CPU 流水线](/hpc/pipelining)：

```c++
const int B = 64;
//        ^ small sizes cause pipeline stalls
//          large sizes cause cache system inefficiencies

void prefix(int *a, int n) {
    v4i s = _mm_setzero_si128();

    for (int i = 0; i < B; i += 8)
        prefix(&a[i]);

    for (int i = B; i < n; i += 8) {
        prefix(&a[i]);
        s = accumulate(&a[i - B], s);
        s = accumulate(&a[i - B + 4], s);
    }

    for (int i = n - B; i < n; i += 4)
        s = accumulate(&a[i], s);
}
```

这样还有其他好处。循环匀速推进，减轻了存储系统的压力。调度器也能同时看到两个子程序的指令，更高效地将它们分配给执行端口，有点像用代码实现了超线程。

因此，即使是小数组，性能也有提升：

![](../img/prefix-interleaved.svg)

最后，[内存读取端口](/hpc/pipelining/tables/)和[解码宽度](/hpc/architecture/layout/#cpu-front-end)似乎都没有成为瓶颈，于是可以顺手加上预取，几乎没有额外开销，性能还能进一步提高：

![](../img/prefix-interleaved-prefetch.svg)

最终，小数组的加速比约为 $\frac{4.2}{1.5} \approx 2.8$，大数组则为 $\frac{2.1}{1.2} \approx 1.75$。 

对精度更低的数据，相对于标量代码的加速比可能更高，因为无论操作数多大，标量代码基本上每周期只能迭代一次。不过，与[其他一些基于 SIMD 的算法](../argmin)相比，这个成绩还是有点平淡。主要原因是 AVX 没有能对整个寄存器按字节移位的指令，否则 `accumulate` 阶段还能快一倍。至于专用的前缀和指令，就更不用说了。

### 其他相关工作

可以看看[哥伦比亚大学的这篇论文](http://www.adms-conf.org/2020-camera-ready/ADMS20_05.pdf)，重点讨论多核环境和 AVX-512（它[勉强算是](https://www.intel.com/content/www/us/en/docs/intrinsics-guide/index.html#ig_expand=3037,4870,6715,4845,3853,90,7307,5993,2692,6946,6949,5456,6938,5456,1021,3007,514,518,7253,7183,3892,5135,5260,3915,4027,3873,7401,4376,4229,151,2324,2310,2324,591,4075,6130,4875,6385,5259,6385,6250,1395,7253,6452,7492,4669,4669,7253,1039,1029,4669,4707,7253,7242,848,879,848,7251,4275,879,874,849,833,6046,7250,4870,4872,4875,849,849,5144,4875,4787,4787,4787,3016,3018,5227,7359,7335,7392,4787,5259,5230,5230,5223,6438,488,483,6165,6570,6554,289,6792,6554,5230,6385,5260,5259,289,288,3037,3009,590,604,633,5230,5259,6554,6554,5259,6547,6554,3841,5214,5229,5260,5259,7335,5259,519,1029,515,3009,3009,3013,3011,515,6527,652,6527,6554,288&text=_mm512_alignr_epi32&techs=AVX_512)支持对整个 512 位寄存器快速按字节移位）。[Stack Overflow 上的这个问题](https://stackoverflow.com/questions/10587598/simd-prefix-sum-on-intel-cpu)则有更广泛的讨论。

文中大部分内容都已有前人研究。据我所知，我的贡献是交错执行这项技巧，性能提升了约 20%。应该还有改进的余地，不过空间可能不大。

早在 20 世纪 90 年代，[向量处理器](https://en.wikipedia.org/wiki/Vector_processor)还很流行的时候，卡内基梅隆大学的 [Guy Blelloch](https://www.cs.cmu.edu/~blelloch/) 教授就[倡议](https://www.cs.cmu.edu/~blelloch/papers/sc90.pdf)为前缀和配备专用硬件。前缀和对并行应用至关重要，而硬件的并行度也越来越高。或许将来 CPU 厂商会重拾这个想法，让计算前缀和变得更容易些。


<!--

There are ways to do it with permutations, but it would kill the performance of the prefix stage.

-->
