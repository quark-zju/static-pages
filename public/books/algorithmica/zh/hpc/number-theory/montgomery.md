---
title: 蒙哥马利乘法
weight: 4
published: true
---

不出所料，[模运算](../modular)的大量计算时间往往都花在取模上。它和[通用整数除法](/hpc/arithmetic/division/)一样慢，通常需要 15 到 20 个周期，具体取决于操作数的大小。

解决这个麻烦的最佳办法是尽量避开取模，把它推迟，或者用[谓词执行](/hpc/pipelining/branchless)代替。比如计算模加法时就可以这样做：

```cpp
const int M = 1e9 + 7;

// input: array of n integers in the [0, M) range
// output: sum modulo M
int slow_sum(int *a, int n) {
    int s = 0;
    for (int i = 0; i < n; i++)
        s = (s + a[i]) % M;
    return s;
}

int fast_sum(int *a, int n) {
    int s = 0;
    for (int i = 0; i < n; i++) {
        s += a[i]; // s < 2 * M
        s = (s >= M ? s - M : s); // will be replaced with cmov
    }
    return s;
}

int faster_sum(int *a, int n) {
    long long s = 0; // 64-bit integer to handle overflow
    for (int i = 0; i < n; i++)
        s += a[i]; // will be vectorized
    return s % M;
}
```

不过有时要做的是一连串模乘法，实在很难绕开求余，除非使用那些要求模数固定且需要预计算的[整数除法技巧](../hpc/arithmetic/division/)。

还有一种专为模运算设计的技巧，叫作*蒙哥马利乘法*。

### 蒙哥马利域

蒙哥马利乘法先把各个乘数转换到*蒙哥马利域*中，在那里可以低成本地做模乘法。等到需要实际数值时，再把它们转换回来。与通用整数除法不同，蒙哥马利乘法只做一次模约减并不划算，只有在连续进行多次模运算时才值得用。

这个域由模数 $n$ 和一个与 $n$ 互素的正整数 $r \ge n$ 确定。算法中需要对 $r$ 取模和做除法，所以实际使用时通常把 $r$ 选为 $2^{32}$ 或 $2^{64}$，这样就能用按位与和右移来完成这两项运算。

<!-- Therefore $n$ needs to be an odd number so that every power of $2$ will be coprime to $n$. And if it is not, we can make it odd (?). -->

**定义。** 数 $x$ 在蒙哥马利域中的*代表元* $\bar x$ 定义为

$$
\bar{x} = x \cdot r \bmod n
$$

这个变换需要一次乘法和一次取模，后者恰恰是我们一开始就想消除的昂贵操作。所以我们只在来回转换的开销能得到补偿时才用这个方法，不会把它用于一般的模乘法。

<!-- Note that the transformation is actually such a multiplication that we want to optimize, so it is still an expensive operation. However, we will only need to transform a number into the space once, perform as many operations as we want efficiently in that space and at the end transform the final result back, which should be profitable if we are doing lots of operations modulo $n$. -->

在蒙哥马利域中，加法、减法和相等性判断都照常进行：

$$
x \cdot r + y \cdot r \equiv (x + y) \cdot r \bmod n
$$

但乘法就不同了。用 $*$ 表示蒙哥马利域中的乘法，$\cdot$ 表示普通乘法，我们希望得到的结果是：

$$
\bar{x} * \bar{y} = \overline{x \cdot y} = (x \cdot y) \cdot r \bmod n
$$

然而，在蒙哥马利域中直接做普通乘法会得到：

$$
\bar{x} \cdot \bar{y} = (x \cdot y) \cdot r \cdot r \bmod n
$$

因此，蒙哥马利域中的乘法定义为

$$
\bar{x} * \bar{y} = \bar{x} \cdot \bar{y} \cdot r^{-1} \bmod n
$$

也就是说，把蒙哥马利域中的两个数按普通方式相乘后，需要把结果乘以 $r^{-1}$ 再取模，进行一次*约减*。恰好有一种高效方法可以完成这个特定的操作。

### 蒙哥马利约减

假设 $r=2^{32}$，模数 $n$ 为 32 位，待约减的数 $x$ 为 64 位（两个 32 位数的乘积）。目标是计算 $y = x \cdot r^{-1} \bmod n$。 

由于 $r$ 与 $n$ 互素，我们知道存在两个位于 $[0, n)$ 内的数 $r^{-1}$ 和 $n^\prime$，使得

$$
r \cdot r^{-1} + n \cdot n^\prime = 1
$$

其中 $r^{-1}$ 和 $n^\prime$ 都可以用[扩展欧几里得算法](../euclid-extended)等方法求出。

利用这个恒等式，可以把 $r \cdot r^{-1}$ 表示为 $(1 - n \cdot n^\prime)$，进而将 $x \cdot r^{-1}$ 写成

$$
\begin{aligned}
x \cdot r^{-1} &= x \cdot r \cdot r^{-1} / r
\\             &= x \cdot (1 - n \cdot n^{\prime}) / r
\\             &= (x - x \cdot n \cdot n^{\prime}    ) / r
\\             &\equiv (x - x \cdot n \cdot n^{\prime} + k \cdot r \cdot n) / r &\pmod n &\;\;\text{(for any integer $k$)}
\\             &\equiv (x - (x \cdot n^{\prime} - k \cdot r) \cdot n) / r &\pmod n
\end{aligned}
$$

现在取 $k$ 为 $\lfloor x \cdot n^\prime / r \rfloor$（即乘积 $x \cdot n^\prime$ 的高 64 位），高位就会抵消，$(k \cdot r - x \cdot n^{\prime})$ 就等于 $x \cdot n^{\prime} \bmod r$（即 $x \cdot n^\prime$ 的低 32 位），从而得到：

$$
x \cdot r^{-1} \equiv (x - x \cdot n^{\prime} \bmod r \cdot n) / r
$$

算法本身就是计算这个公式。先用两次乘法算出 $q = x \cdot n^{\prime} \bmod r$ 和 $m = q \cdot n$，再从 $x$ 中减去后者，最后右移，相当于除以 $r$。

剩下唯一要处理的问题是结果可能落在 $[0, n)$ 之外。不过，由于

$$
x < n \cdot n < r \cdot n \implies x / r < n
$$

且

$$
m = q \cdot n < r \cdot n \implies m / r < n
$$

可以保证

$$
-n < (x - m) / r < n
$$

因此，只要检查结果是否为负，若为负就加上 $n$。算法如下：

```c++
typedef __uint32_t u32;
typedef __uint64_t u64;

const u32 n = 1e9 + 7, nr = inverse(n, 1ull << 32);

u32 reduce(u64 x) {
    u32 q = u32(x) * nr;      // q = x * n' mod r
    u64 m = (u64) q * n;      // m = q * n
    u32 y = (x - m) >> 32;    // y = (x - m) / r
    return x < m ? y + n : y; // if y < 0, add n to make it be in the [0, n) range
}
```

最后这次检查的成本相对较低，但仍在关键路径上。若允许结果落在 $[0, 2 \cdot n - 2]$ 内，无须严格限定在 $[0, n)$，就能去掉这次检查，无条件地给结果加上 $n$：

```c++
u32 reduce(u64 x) {
    u32 q = u32(x) * nr;
    u64 m = (u64) q * n;
    u32 y = (x - m) >> 32;
    return y + n
}
```

还可以把 `>> 32` 操作在计算图中提前一步，用 $\lfloor x / r \rfloor - \lfloor m / r \rfloor$ 代替 $(x - m) / r$。这样做是正确的，因为 $x$ 和 $m$ 的低 32 位本来就相同，理由是

$$
m = x \cdot n^\prime \cdot n \equiv x \pmod r
$$

可为什么要主动把一次右移变成两次？好处在于，计算 `((u64) q * n) >> 32` 只需将两个 32 位数相乘，取结果的高 32 位（x86 的 `mul` 指令[本来就会](../hpc/arithmetic/integer/#128-bit-integers)把高位写入单独的寄存器，无须额外开销），而另一次右移 `x >> 32` 又不在关键路径上。

```c++
u32 reduce(u64 x) {
    u32 q = u32(x) * nr;
    u32 m = ((u64) q * n) >> 32;
    return (x >> 32) + n - m;
}
```

与其他模约减方法相比，蒙哥马利乘法的一大优势是无须特别宽的数据类型。它只需要一次 $r \times r$ 的乘法，分别取出结果的低 $r$ 位和高位。多数硬件都[专门支持](https://www.intel.com/content/www/us/en/docs/intrinsics-guide/index.html#ig_expand=7395,7392,7269,4868,7269,7269,1820,1835,6385,5051,4909,4918,5051,7269,6423,7410,150,2138,1829,1944,3009,1029,7077,519,5183,4462,4490,1944,5055,5012,5055&techs=AVX,AVX2&text=mul)这类操作，因此也很容易推广到 [SIMD](../hpc/simd/) 和更宽的数据类型：

```c++
typedef __uint128_t u128;

u64 reduce(u128 x) const {
    u64 q = u64(x) * nr;
    u64 m = ((u128) q * n) >> 64;
    return (x >> 64) + n - m;
}
```

注意，通用的整数除法技巧无法处理 128 位数对 64 位数取模的情况。编译器会[退而求其次](https://godbolt.org/z/fbEE4v4qr)，调用缓慢的[长整数运算库函数](https://github.com/llvm-mirror/compiler-rt/blob/69445f095c22aac2388f939bedebf224a6efcdaf/lib/builtins/udivmodti4.c#L22)来实现。

### 加速求逆和转换

蒙哥马利乘法本身很快，但需要做一些准备工作：

- 求 $n$ 模 $r$ 的逆元，得到 $n^\prime$；
- 把数转换*到*蒙哥马利域中；
- 把数*从*蒙哥马利域转换回来。

刚刚实现的 `reduce` 过程已经能高效完成最后一项操作，前两项还可以略加优化。

**求逆元** $n^\prime = n^{-1} \bmod r$ 时，利用 $r$ 是 2 的幂这一点和下面的恒等式，可以比扩展欧几里得算法更快：

$$
a \cdot x \equiv 1 \bmod 2^k
\implies
a \cdot x \cdot (2 - a \cdot x)
\equiv
1 \bmod 2^{2k}
$$

证明：

$$
\begin{aligned}
a \cdot x \cdot (2 - a \cdot x)
   &= 2 \cdot a \cdot x - (a \cdot x)^2
\\ &= 2 \cdot (1 + m \cdot 2^k) - (1 + m \cdot 2^k)^2
\\ &= 2 + 2 \cdot m \cdot 2^k - 1 - 2 \cdot m \cdot 2^k - m^2 \cdot 2^{2k}
\\ &= 1 - m^2 \cdot 2^{2k}
\\ &\equiv 1 \bmod 2^{2k}.
\end{aligned}
$$

从 $x = 1$ 开始，它是 $a$ 模 $2^1$ 的逆元。应用这个恒等式恰好 $\log_2 r$ 次，每次都让逆元的有效位数翻倍，颇有点像[牛顿法](../hpc/arithmetic/newton/)。

要把一个数**转换**到蒙哥马利域中，可以将其乘以 $r$，再按[常规方法](../hpc/arithmetic/division/)取模，也可以利用下面的关系式：

$$
\bar{x} = x \cdot r \bmod n = x * r^2
$$

把一个数转换到蒙哥马利域，相当于用蒙哥马利乘法将其乘以 $r^2$。因此可以预先算出 $r^2 \bmod n$，然后做一次乘法和一次约减。这样未必更快，因为乘以 $r=2^{k}$ 可以用左移实现，乘以 $r^2 \bmod n$ 却不行。

### 完整实现

把所有操作封装在一个 `constexpr` 结构体中会很方便：

```c++
struct Montgomery {
    u32 n, nr;
    
    constexpr Montgomery(u32 n) : n(n), nr(1) {
        // log(2^32) = 5
        for (int i = 0; i < 5; i++)
            nr *= 2 - n * nr;
    }

    u32 reduce(u64 x) const {
        u32 q = u32(x) * nr;
        u32 m = ((u64) q * n) >> 32;
        return (x >> 32) + n - m;
        // returns a number in the [0, 2 * n - 2] range
        // (add a "x < n ? x : x - n" type of check if you need a proper modulo)
    }

    u32 multiply(u32 x, u32 y) const {
        return reduce((u64) x * y);
    }

    u32 transform(u32 x) const {
        return (u64(x) << 32) % n;
        // can also be implemented as multiply(x, r^2 mod n)
    }
};
```

为了测试性能，可以把蒙哥马利乘法用在[二进制快速幂](../hpc/number-theory/exponentiation/)中：

```c++
constexpr Montgomery space(M);

int inverse(int _a) {
    u64 a = space.transform(_a);
    u64 r = space.transform(1);
    
    #pragma GCC unroll(30)
    for (int l = 0; l < 30; l++) {
        if ( (M - 2) >> l & 1 )
            r = space.multiply(r, a);
        a = space.multiply(a, a);
    }

    return space.reduce(r);
}
```

普通快速幂使用编译器生成的快速取模代码，每次调用 `inverse` 约需 170 纳秒。这里的实现约需 166 纳秒，省去 `transform` 和 `reduce` 后可降到约 158 纳秒（例如，在更大规模的模运算中将 `inverse` 当作子过程，就可以这样做）。提升虽然不大，但在 SIMD 应用中或处理更宽的数据类型时，蒙哥马利乘法的优势会显著得多。

**练习。** 实现高效的*模* [矩阵乘法](/hpc/algorithms/matmul)。
