---
title: 归约
weight: 3
---

*归约*（函数式编程中也叫*折叠*）是指对任意一组元素反复应用某个满足结合律和交换律的运算（即 $(a \circ b) \circ c = a \circ (b \circ c)$ 和 $a \circ b = b \circ a$），求出最终结果。

归约最简单的例子是数组求和。

```c++
int sum(int *a, int n) {
    int s = 0;
    for (int i = 0; i < n; i++)
        s += a[i];
    return s;
}
```

朴素写法不太容易向量化，因为循环状态（当前前缀的和 $s$）依赖上一轮迭代。解决办法是把一个标量累加器 $s$ 拆成 8 个，让 $s_i$ 存放从偏移量 $i$ 开始、下标每次增加 8 所取元素的和。

$$
s_i = \sum_{j=0}^{n / 8} a_{8 \cdot j + i }
$$

把这 8 个累加器存在一个 256 位向量里，每次加上数组中连续的 8 个元素，就能同时更新全部累加器。用[向量扩展](../x86-simd)实现起来很直接。

```c++
int sum_simd(v8si *a, int n) {
    //       ^ you can just cast a pointer normally, like with any other pointer type
    v8si s = {0};

    for (int i = 0; i < n / 8; i++)
        s += a[i];
    
    int res = 0;
    
    // sum 8 accumulators into one
    for (int i = 0; i < 8; i++)
        res += s[i];

    // add the remainder of a
    for (int i = n / 8 * 8; i < n; i++)
        res += a[i];
        
    return res;
}
```

这种方法也适用于其他归约运算，例如求数组的最小值或异或和。

### 指令级并行

我们的实现与编译器自动生成的代码一致，但实际上还不够好。只用一个累加器时，两轮迭代之间[必须等待](/hpc/pipelining/throughput)一个周期，让向量加法完成，而这款微架构上相应指令的[吞吐量](/hpc/pipelining/tables/)为 2。

如果再次把数组分成 $B \geq 2$ 份，每份各用一个*独立*的累加器，就能用满向量加法的吞吐量，使性能翻倍。

```c++
const int B = 2; // how many vector accumulators to use

int sum_simd(v8si *a, int n) {
    v8si b[B] = {0};

    for (int i = 0; i + (B - 1) < n / 8; i += B)
        for (int j = 0; j < B; j++)
            b[j] += a[i + j];

    // sum all vector accumulators into one
    for (int i = 1; i < B; i++)
        b[0] += b[i];
    
    int s = 0;

    // sum 8 scalar accumulators into one
    for (int i = 0; i < 8; i++)
        s += b[0][i];

     // add the remainder of a
    for (int i = n / (8 * B) * (8 * B); i < n; i++)
        s += a[i];

    return s;
}
```

如果能执行这项运算的端口超过 2 个，可以相应增大常量 `B`，但 $n$ 倍的性能提升只适用于能装进 L1 缓存的数组。数组再大些，[内存带宽](/hpc/cpu-cache/bandwidth)就会成为瓶颈。

### 水平求和

把向量寄存器中存放的 8 个累加器相加，得到一个表示总和的标量，这一步叫作“水平求和”。

虽然逐个取出标量并相加只需要常数个周期，但用一条将寄存器中相邻元素两两相加的[专用指令](https://software.intel.com/sites/landingpage/IntrinsicsGuide/#techs=AVX,AVX2&text=_mm256_hadd_epi32&expand=2941)还能稍快一点。

![SSE 与 AVX 的水平求和。留意输出的存放顺序，归约运算常用这种 a、b、a、b 交错排列的方式](../img/hsum.png)

这项操作非常特殊，只能用 SIMD 内建函数直接实现，不过即便写成标量代码，编译器大概也会生成类似的指令序列。

```c++
int hsum(__m256i x) {
    __m128i l = _mm256_extracti128_si256(x, 0);
    __m128i h = _mm256_extracti128_si256(x, 1);
    l = _mm_add_epi32(l, h);
    l = _mm_hadd_epi32(l, l);
    return _mm_extract_epi32(l, 0) + _mm_extract_epi32(l, 1);
}
```

还有[其他类似的指令](https://www.intel.com/content/www/us/en/docs/intrinsics-guide/index.html#techs=AVX,AVX2&ig_expand=3037,3009,5135,4870,4870,4872,4875,833,879,874,849,848,6715,4845&text=horizontal)，例如用于整数乘法或计算相邻元素之差的绝对值（图像处理中会用到）。

还有一条特别的指令 `_mm_minpos_epu16`，能水平求出 8 个 16 位整数中的最小值及其下标。这是唯一可以一步完成的水平归约，其他水平归约都得分多步计算。
