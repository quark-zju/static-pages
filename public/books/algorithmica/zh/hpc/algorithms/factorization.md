---
title: 整数因数分解
weight: 3
published: true
---

把整数分解为素数的乘积是计算[数论](/hpc/number-theory/)的核心问题。至少从公元前 3 世纪起，人们就开始[研究](https://www.cs.purdue.edu/homes/ssw/chapter3.pdf)这个问题，至今已发展出[许多方法](https://en.wikipedia.org/wiki/Category:Integer_factorization_algorithms)，各自适用于不同的输入。

本案例专门讨论*一个机器字能容纳*的整数，即 $10^9$ 和 $10^{18}$ 量级的整数。与本书其他章节不同，这次你或许能学到一种渐近复杂度更优的算法。我们从几种基本方法出发，逐步推导出时间复杂度为 $O(\sqrt[4]{n})$ 的 *Pollard ρ 算法*，再把它优化到只需 0.3 至 0.4 毫秒就能分解一个 60 位半素数，速度约为此前最快实现的 3 倍。

<!--
Integer factorization is interesting because of the RSA problem.
Unlike other case studies of this book, in this one you will actually learn an asymptotically better algorithm that you've never known before — Pollard's rho algorithm — which we optimize so that it is almost 4 times faster than the existing implementation, to the best of my knowledge.
-->

### 基准测试

对每种方法，我们都实现一个 `find_factor` 函数。它接收正整数 $n$，返回任意一个非平凡约数（若为素数则返回 `1`）：

```c++
// I don't feel like typing "unsigned long long" each time
typedef __uint16_t u16;
typedef __uint32_t u32;
typedef __uint64_t u64;
typedef __uint128_t u128;

u64 find_factor(u64 n);
```

要得到完整的分解，可以对 $n$ 调用这个函数，除去找到的因子，再继续寻找，直到找不到新因子：

```c++
vector<u64> factorize(u64 n) {
    vector<u64> factorization;
    do {
        u64 d = find_factor(n);
        factorization.push_back(d);
        n /= d;
    } while (d != 1);
    return factorization;
}
```

每除去一个因子，问题规模都会显著缩小，因此完整分解与单次调用 `find_factor` 的最坏时间复杂度相同。 

许多因数分解算法的运行时间取决于较小的素因子，本节介绍的算法也不例外。因此，为了构造最坏情况的输入，我们使用*半素数*，取两个数量级相同的素数 $p \le q$ 的乘积。生成 $k$ 位半素数时，我们将两个随机的 $\lfloor k / 2 \rfloor$ 位素数相乘。

有些算法本身具有随机性，因此我们允许出现少量（低于 1%）漏判，即 $n$ 明明是合数，`find_factor` 却返回了 `1`。实际上，即使把漏判率降到接近零，性能损失也不会很大。

### 试除法

<!--

Trial division was first described by Fibonacci in 1202. Although it was probably known to animals. Perhaps some animals can factor? The scientific priority probably belongs to dinosaurs or ancient fish trying to divvy stuff up.

0.056024

-->

最基本的办法是逐个尝试小于 $n$ 的整数，看它们能否整除它：

```c++
u64 find_factor(u64 n) {
    for (u64 d = 2; d < n; d++)
        if (n % d == 0)
            return d;
    return 1;
}
```

注意，如果 $d < \sqrt n$ 能整除 $n$，那么 $\frac{n}{d} > \sqrt n$ 也能整除它，无须另行检查。这样就可以提前结束试除，只检查不超过 $\sqrt n$ 的候选约数：

```c++
u64 find_factor(u64 n) {
    for (u64 d = 2; d * d <= n; d++)
        if (n % d == 0)
            return d;
    return 1;
}
```

在基准测试中，$n$ 是半素数，我们总能找到较小的约数，因此 $O(n)$ 和 $O(\sqrt n)$ 两种实现的表现相同。每秒大约能分解 2000 个 30 位整数，分解一个 60 位整数却要整整 20 秒。

### 查表

如今，在 Linux 终端或 Google 搜索框中输入 `factor 57` 这样的命令，就能得到任意整数的分解结果。但在计算机发明之前，更实用的办法是查*因数分解表*，这种专门的书收录了前 $N$ 个正整数的分解结果。

我们也可以沿用这个思路，在[编译时](/hpc/compilation/precalc/)生成查找表。为节省空间，每个数只存最小约数即可。由于最小非平凡约数不超过 $\sqrt n$，每个 16 位整数只需一个字节：

```c++
template <int N = (1<<16)>
struct Precalc {
    unsigned char divisor[N];

    constexpr Precalc() : divisor{} {
        for (int i = 0; i < N; i++)
            divisor[i] = 1;
        for (int i = 2; i * i < N; i++)
            if (divisor[i] == 1)
                for (int k = i * i; k < N; k += i)
                    divisor[k] = i;
    }
};

constexpr Precalc P{};

u64 find_factor(u64 n) {
    return P.divisor[n];
}
```

用这种办法每秒可以处理 300 万个 16 位整数，不过数值变大时，速度很可能[下降](../hpc/cpu-cache/bandwidth/)。计算并存储前 $2^{16}$ 个数的约数只需几毫秒和 64 KB 内存，但这种方法很难推广到更大的输入。

### 轮式分解

为了节省纸张，计算机出现之前的因数分解表通常会略去能被 $2$ 或 $5$ 整除的数，使表的篇幅缩减为原来的 ½ × ⅘ = 0.4。在十进制下，只看末位就能判断一个数能否被 $2$ 或 $5$ 整除。把 $n$ 中所有的因子 $2$ 或 $5$ 除去，最后就会得到表中的某一项。

试除法也可以用类似的技巧。先判断能否被 $2$ 整除，之后只考虑奇数约数：

```c++
u64 find_factor(u64 n) {
    if (n % 2 == 0)
        return 2;
    for (u64 d = 3; d * d <= n; d += 2)
        if (n % d == 0)
            return d;
    return 1;
}
```

除法次数减少了 50%，算法速度也就翻了一倍。

这种方法还可以推广。若一个数不能被 $3$ 整除，就可以跳过所有 $3$ 的倍数，其他约数也一样。问题是，随着要排除的素数越来越多，剩下的数排列得越来越不规则，想要只遍历这些数就不那么容易了，除非只排除少量素数。

比如，考虑 $2$、$3$ 和 $5$ 时，前 $90$ 个数中只需检查：

```center
(1,) 7, 11, 13, 17, 19, 23, 29,
31, 37, 41, 43, 47, 49, 53, 59,
61, 67, 71, 73, 77, 79, 83, 89…
```

可以看出，序列每隔 $30$ 个数就重复一次。这并不奇怪，因为只要知道一个数模 $2 \times 3 \times 5 = 30$ 的余数，就能判断它能否被 $2$、$3$ 或 $5$ 整除。于是每 $30$ 个数只需检查有特定余数的 $8$ 个，性能也随之按比例提高：

```c++
u64 find_factor(u64 n) {
    for (u64 d : {2, 3, 5})
        if (n % d == 0)
            return d;
    u64 offsets[] = {0, 4, 6, 10, 12, 16, 22, 24};
    for (u64 d = 7; d * d <= n; d += 30) {
        for (u64 offset : offsets) {
            u64 x = d + offset;
            if (n % x == 0)
                return x;
        }
    }
    return 1;
}
```

不出所料，速度是朴素试除法的 $\frac{30}{8} = 3.75$ 倍，每秒约能处理 7600 个 30 位整数。考虑更多素数还能提高性能，但收益会递减。每增加一个素数 $p$，迭代次数减少 $\frac{1}{p}$，而步长表的大小却会增至原来的 $p$ 倍，内存需求也随之成倍增长。

### 预先计算素数

在轮式分解中不断增加素数个数，最终就会排除所有合数，只试除素数。这时只需一个素数数组，连偏移量数组都省了：

```c++
const int N = (1 << 16);

struct Precalc {
    u16 primes[6542]; // # of primes under N=2^16

    constexpr Precalc() : primes{} {
        bool marked[N] = {};
        int n_primes = 0;

        for (int i = 2; i < N; i++) {
            if (!marked[i]) {
                primes[n_primes++] = i;
                for (int j = 2 * i; j < N; j += i)
                    marked[j] = true;
            }
        }
    }
};

constexpr Precalc P{};

u64 find_factor(u64 n) {
    for (u16 p : P.primes)
        if (n % p == 0)
            return p;
    return 1;
}
```

这样每秒能处理近 2 万个 30 位整数，但对于更大的 64 位整数，只有当它们含有较小的因子（$< 2^{16}$）时才奏效。

注意，这实际上改善了渐近复杂度。前 $n$ 个数中有 $O(\frac{n}{\ln n})$ 个素数，所以该算法只需执行 $O(\frac{\sqrt n}{\ln \sqrt n})$ 次操作，而轮式分解排除的候选约数比例虽大，却只是常数。若推广到 64 位整数，预先算出小于 $2^{32}$ 的所有素数（存储它们需要几百兆字节内存），相对加速比还会增至原来的 $\frac{\ln \sqrt{n^2}}{\ln \sqrt n} = 2 \cdot \frac{1/2}{1/2} \cdot \frac{\ln n}{\ln n} = 2$ 倍。

包括这一版在内，所有试除法的瓶颈都是整数除法的速度。如果事先知道除数，又允许增加一些预计算，就能[优化](/hpc/arithmetic/division/)整数除法。这里很适合采用 [Lemire 整除性判定法](/hpc/arithmetic/division/#lemire-reduction)：

```c++
// ...precomputation is the same as before,
// but we store the reciprocal instead of the prime number itself
u64 magic[6542];
// for each prime i:
magic[n_primes++] = u64(-1) / i + 1;

u64 find_factor(u64 n) {
    for (u64 m : P.magic)
        if (m * n < m)
            return u64(-1) / m + 1;
    return 1;
}
```

算法速度由此提高到原来的约 18 倍，每秒可以分解**约 35 万个** 30 位整数。在这个数值范围内，这是我们手头最高效的算法。用 [SIMD](/hpc/simd) 并行执行整除性检查或许还能更快，不过这里先告一段落，换一种渐近复杂度更优的思路。

### Pollard ρ 算法

<!--

Consider this weird code snippet:

```c++
u64 find_factor(u64 n) {
    while (true) {
        if (u64 g = gcd(randint(2, n - 1), n); g != 1)
            return g;
    }
}
```

It also searches for a factor, but it does so by repeatedly trying to compute the [GCD](../gcd) of $n$ and its random remainder, which would yield a valid divisor of $n$ if this remainder is not coprime with it. Surprisingly, this algorithm is not *that* terrible: it needs expected $O(\sqrt n)$ iterations in the worst case (times $\log n$ from GCD) because on each trial, it can hit not only $p$ or $q = \frac{n}{p}$, but also $\frac{n}{p} + \frac{n}{q} = O(\sqrt n)$ of their multiples.

By itself, this algorithm is just an esoteric way of computing factorization, but can be made useful. If, instead of random numbers, we apply this $\gcd$ trick to a particular number sequence, we get a $O(n^\frac{1}{4})$ approach known as Pollard's rho algorithm.

Apart from this trick, Pollard's rho algorithm relies on a consequence from the Birthday paradox: we need to add $O(\sqrt{n})$ random numbers from $1$ to $n$ to a set until we get a collision. 

-->

Pollard ρ 是一种时间复杂度为 $O(\sqrt[4]{n})$ 的随机化整数因数分解算法，利用了[生日悖论](https://en.wikipedia.org/wiki/Birthday_problem)：

> 在 $1$ 到 $n$ 之间只需随机抽取 $d = \Theta(\sqrt{n})$ 个数，就很可能出现重复。

直观地说，抽出的 $d$ 个元素中，每个元素与其他某个元素碰撞的概率约为 $\frac{d}{n}$，因此碰撞次数的期望量级为 $\frac{d^2}{n}$。如果 $d$ 的增长比 $\sqrt n$ 慢，那么当 $n \to \infty$ 时，这个比值趋于零；如果增长得更快，比值就趋于无穷大。

考虑一个函数 $f(x)$，它把余数 $x \in [0, n)$ 映射到模 $n$ 的另一个余数，从数论的角度看，这种映射显得颇为随机。具体来说，我们用 $f(x) = x^2 + 1 \bmod n$，它的随机性已经足够满足这里的需求。

现在构造一张图，以每个数 $x$ 为顶点，从它引出一条指向 $f(x)$ 的边。这样的图称为*函数图*。在函数图中，从任意元素出发不断沿边前进，走出的“轨迹”最终都会进入一个环（因为顶点有限，迟早要走到一个已经访问过的顶点）。

![元素的轨迹形似希腊字母 ρ（rho），算法因此得名](../img/rho.jpg)

考虑某个特定元素 $x_0$ 的轨迹：

$$
x_0, \; f(x_0), \; f(f(x_0)), \; \ldots
$$

令 $p$ 为 $n$ 的最小素因子。将上述序列的每一项对这个素数取模，得到一个新序列。

**引理。** 取模后的序列在出现循环之前的期望长度为 $O(\sqrt[4]{n})$。

**证明。** 由于 $p$ 是最小非平凡约数，$p \leq \sqrt n$。每沿一条新边前进，就相当于生成了一个介于 $0$ 和 $p$ 之间的随机数（这里把 $f$ 看作一个确定性的伪随机函数）。根据生日悖论，只需生成 $O(\sqrt p) = O(\sqrt[4]{n})$ 个数，就会出现碰撞，从而进入循环。

由于不知道 $p$，模 $p$ 的序列只能存在于想象中。但只要能在其中找到一个环，也就是找到 $i$ 和 $j$ 满足

$$
f^i(x_0) \equiv f^j(x_0) \pmod p
$$

就可以用以下公式求出 $p$ 本身：

$$
p = \gcd(|f^i(x_0) - f^j(x_0)|, n)
$$

算法结合上述最大公约数技巧与 Floyd 的“[龟兔赛跑](https://en.wikipedia.org/wiki/Cycle_detection#Floyd's_tortoise_and_hare)”算法来寻找环和 $p$。维护两个指针 $i$ 和 $j = 2i$，并检查是否有 

$$
\gcd(|f^i(x_0) - f^j(x_0)|, n) \neq 1
$$

这相当于比较 $f^i(x_0)$ 和 $f^j(x_0)$ 模 $p$ 的余数是否相等。由于 $j$（兔子）的速度是 $i$（乌龟）的两倍，两者之差每轮增加 $1$，最终将等于环长或其整数倍，此时 $i$ 和 $j$ 指向同一个元素。正如半页之前证明的那样，只需 $O(\sqrt[4]{n})$ 次迭代就能找到环：

```c++
u64 f(u64 x, u64 mod) {
    return ((u128) x * x + 1) % mod;
}

u64 diff(u64 a, u64 b) {
    // a and b are unsigned and so is their difference, so we can't just call abs(a - b)
    return a > b ? a - b : b - a;
}

const u64 SEED = 42;

u64 find_factor(u64 n) {
    u64 x = SEED, y = SEED, g = 1;
    while (g == 1) {
        x = f(f(x, n), n); // advance x twice
        y = f(y, n);       // advance y once
        g = gcd(diff(x, y));
    }
    return g;
}
```

它每秒只能处理约 2.5 万个 30 位整数，速度只有用快速整除技巧逐个检查素数的约十五分之一。但对于 60 位整数，它远远胜过所有 $\tilde{O}(\sqrt n)$ 算法，每秒大约能分解 90 个。

### Pollard-Brent 算法 

Floyd 判圈算法有个问题，指针移动了太多次。至少一半的顶点会被慢指针额外访问一次。

一种解决办法是记下快指针访问过的值 $x_i$，每迭代两次，就用 $x_i$ 与 $x_{\lfloor i / 2 \rfloor}$ 的差求一次最大公约数。换个思路还可以省掉额外内存。让乌龟平时停在原地，只有当迭代次数达到 2 的幂时，才把它移到快指针所在的位置。这样既能省去额外的迭代，又能在每轮用同样的最大公约数技巧比较 $x_i$ 与 $x_{2^{\lfloor \log_2 i \rfloor}}$：

```c++
u64 find_factor(u64 n) {
    u64 x = SEED;
    
    for (int l = 256; l < (1 << 20); l *= 2) {
        u64 y = x;
        for (int i = 0; i < l; i++) {
            x = f(x, n);
            if (u64 g = gcd(diff(x, y), n); g != 1)
                return g;
        }
    }

    return 1;
}
```

注意，我们还限制了迭代次数，这样一来，即使 $n$ 是素数，算法也能在合理的时间内结束并返回 `1`。

实际上，性能*并没有*提高，耗时反而*增加*到了原来的约 1.5 倍，可能是因为 $x$ 长时间没有更新。大部分时间都花在求最大公约数上，移动指针只占很小一部分。也正因如此，算法目前的时间复杂度其实是 $O(\sqrt[4]{n} \log n)$。

除了[优化最大公约数算法本身](../gcd)，还可以减少调用次数。如果 $a$ 和 $b$ 至少有一个含因子 $p$，那么 $a \cdot b \bmod n$ 也含这个因子。因此，可以把 $\gcd(a, n)$ 和 $\gcd(b, n)$ 两次计算合并为一次 $\gcd(a \cdot b \bmod n, n)$。这样，每 $M = O(\log n)$ 次最大公约数计算就可以合为一组，从渐近复杂度中消去 $\log n$ 这一因子：

```c++
const int M = 1024;

u64 find_factor(u64 n) {
    u64 x = SEED;
    
    for (int l = M; l < (1 << 20); l *= 2) {
        u64 y = x, p = 1;
        for (int i = 0; i < l; i += M) {
            for (int j = 0; j < M; j++) {
                y = f(y, n);
                p = (u128) p * diff(x, y) % n;
            }
            if (u64 g = gcd(p, n); g != 1)
                return g;
        }
    }

    return 1;
}
```

现在每秒能分解 425 个数，瓶颈变成了取模速度。

### 优化取模

最后一步是应用[蒙哥马利乘法](/hpc/number-theory/montgomery/)。由于模数固定，所有运算，包括移动指针、乘法，甚至求最大公约数，都能在约减成本很低的蒙哥马利域中完成：

```c++
struct Montgomery {
    u64 n, nr;
    
    Montgomery(u64 n) : n(n) {
        nr = 1;
        for (int i = 0; i < 6; i++)
            nr *= 2 - n * nr;
    }

    u64 reduce(u128 x) const {
        u64 q = u64(x) * nr;
        u64 m = ((u128) q * n) >> 64;
        return (x >> 64) + n - m;
    }

    u64 multiply(u64 x, u64 y) {
        return reduce((u128) x * y);
    }
};

u64 f(u64 x, u64 a, Montgomery m) {
    return m.multiply(x, x) + a;
}

const int M = 1024;

u64 find_factor(u64 n, u64 x0 = 2, u64 a = 1) {
    Montgomery m(n);
    u64 x = SEED;
    
    for (int l = M; l < (1 << 20); l *= 2) {
        u64 y = x, p = 1;
        for (int i = 0; i < l; i += M) {
            for (int j = 0; j < M; j++) {
                x = f(x, m);
                p = m.multiply(p, diff(x, y));
            }
            if (u64 g = gcd(p, n); g != 1)
                return g;
        }
    }

    return 1;
}
```

这个实现每秒可以处理约 3000 个 60 位整数，速度约为 [PARI](https://pari.math.u-bordeaux.fr/)、[SageMath 的 `factor`](https://doc.sagemath.org/html/en/reference/structure/sage/structure/factorization.html) 或 `cat semiprimes.txt | time factor` 实测结果的 3 倍。

### 进一步改进

**优化。** 我们的 Pollard 算法实现还有很大的优化空间：

- 利用图的随机性，或许能找到更好的判圈算法。比如，前几次迭代就进入环的概率很小（闭环时，回到已走路径上的哪个顶点是随机的，所以环长和进入环之前走过的路径长度在期望上应当相同）。因此可以先让指针走一段路，再开始用最大公约数技巧做检测。
- 当前的瓶颈是移动指针（蒙哥马利乘法的延迟远高于其吞吐量的倒数）。等待这一步完成时，可以用之前的值做多次检测。
- 如果用不同的种子并行运行 $p$ 个相互独立的算法实例，任一实例找到答案就停止，速度将是原来的 $\sqrt p$ 倍（推理类似于生日悖论，不妨自己证明）。这甚至用不着多个核心。还有大量[指令级并行性](/hpc/pipelining/)可以挖掘，能在同一线程上同时执行两三次相同的操作，也可以用 [SIMD](/hpc/simd) 指令并行执行 4 次或 8 次乘法。

即使速度再翻到现在的 3 倍、吞吐量达到每秒约 1 万个，我也不会惊讶。如果你[实现](https://github.com/sslotin/amh-code/tree/main/factor)了其中一些想法，请[告诉我](http://sereja.me/)。

<!-- Another observation: the length of the "tail" and the cycle is equal in expectation, since when we loop around, we choose any vertex of the path we walked independently. How to optimize for the *average* case is unclear. -->

**错误。** 实用的实现还需要处理可能出现的错误。目前的实现在 60 位整数上的错误率为 0.7%，数值越小，错误率越高。错误主要来自三方面：

- 根本没找到环（算法本身有随机性，无法保证一定能找到）。此时需要做素性测试，必要时重新开始。
- 变量 `p` 变为零（因为 $p$ 和 $q$ 都可能进入乘积）。输入越小或常数 `M` 越大，这种情况就越容易发生。此时可以重新开始，更好的办法是回退最后 $M$ 次迭代，逐一检测。
- 蒙哥马利乘法发生溢出。目前的实现对溢出处理得比较宽松。如果 $n$ 较大，就得多加几处类似 `x > mod ? x - mod : x` 的语句来处理溢出。

**更大的整数。** 如果先用之前实现的算法排除小整数和含有小素因子的整数，这些问题就没那么重要了。一般来说，最佳方法取决于数的大小：

- 小于 $2^{16}$ 时，查表；
- 小于 $2^{32}$ 时，使用预先算好的素数表和快速整除性检查；
- 大致小于 $2^{64}$ 时，使用结合蒙哥马利乘法的 Pollard ρ 算法；
- 小于 $10^{50}$ 时，改用 [Lenstra 椭圆曲线分解法](https://en.wikipedia.org/wiki/Lenstra_elliptic-curve_factorization)；
- 小于 $10^{100}$ 时，改用[二次筛法](https://en.wikipedia.org/wiki/Quadratic_sieve)；
- 大于 $10^{100}$ 时，改用[通用数域筛法](https://en.wikipedia.org/wiki/General_number_field_sieve)。

<!-- Requiring about 100KB of memory. 6542 * 8 -->

最后三种方法与我们前面讨论的做法截然不同，需要高深得多的数论知识，值得另写一篇文章来讲，甚至可以开一整门大学课程。
