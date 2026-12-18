---
title: 二进制最大公约数算法
weight: 1
aliases: [/hpc/analyzing-performance/gcd]
---

本节将推导一种 `gcd` 的变体，速度约为 C++ 标准库实现的两倍。

## 欧几里得算法

欧几里得算法用于求两个整数 $a$ 和 $b$ 的*最大公约数*（GCD），即能同时整除 $a$ 和 $b$ 的最大整数 $g$：

$$
\gcd(a, b) = \max_{g: \; g|a \, \land \, g | b} g
$$

你大概已经在计算机科学教材中见过这个算法，这里简单回顾一下。假设 $a > b$，算法的依据是下面的公式：

$$
\gcd(a, b) = \begin{cases}
    a, & b = 0
\\ \gcd(b, a \bmod b), & b > 0
\end{cases}
$$

因为 $g = \gcd(a, b)$ 同时整除 $a$ 和 $b$，所以它也整除 $(a \bmod b = a - k \cdot b)$。而 $b$ 的任何更大的约数 $d$ 都做不到这一点。由 $d > g$ 可知，$d$ 不可能整除 $a$，自然也无法整除 $(a - k \cdot b)$。

这个公式本身就给出了算法。只要递归地套用公式即可，每一步都会让其中一个参数严格减小，最终必然达到 $b = 0$ 的情形。

教材大概还提到，欧几里得算法最坏的输入（即所需步骤最多的输入）是相邻的两个斐波那契数。由于斐波那契数呈指数增长，算法最坏情况下的运行时间是对数级的。若把*平均*运行时间定义为对一对均匀分布的整数执行算法所需的期望步数，那么它也是对数级的。[维基百科词条](https://en.wikipedia.org/wiki/Euclidean_algorithm)还给出了更精确的渐近估计 $0.84 \cdot \ln n$，只是推导有些晦涩。

![在对应黄金比的位置可以看到亮蓝色的线条](../img/euclid.svg)

欧几里得算法有许多写法。最简单的就是把定义直接翻译成代码：

```c++
int gcd(int a, int b) {
    if (b == 0)
        return a;
    else
        return gcd(b, a % b);
}
```

也可以写得更紧凑些：

```c++
int gcd(int a, int b) {
    return (b ? gcd(b, a % b) : a);
}
```

还可以改成循环，更接近硬件的实际执行方式。不过速度不会更快，因为编译器很容易优化尾递归。

```c++
int gcd(int a, int b) {
    while (b > 0) {
        a %= b;
        std::swap(a, b);
    }
    return a;
}
```

甚至可以把循环体压成下面这行让人摸不着头脑的代码。从 C++17 起，它还能顺利编译，连未定义行为的警告都不会触发：

```c++
int gcd(int a, int b) {
    while (b) b ^= a ^= b ^= a %= b;
    return a;
}
```

这些写法以及 C++17 引入的 `std::gcd` 几乎等价，[编译](https://godbolt.org/z/r8z5KcGqK)出来的汇编循环在功能上都与下面这段相同：

```nasm
; a = eax, b = edx
loop:
    ; modulo in assembly:
    mov  r8d, edx
    cdq
    idiv r8d
    mov  eax, r8d
    ; (a and b are already swapped now)
    ; continue until b is zero:
    test edx, edx
    jne  loop
```

用 [perf](/hpc/profiling/events) 分析一下，会发现约 90% 的时间都花在了 `idiv` 这一行。这并不奇怪，通用[整数除法](/hpc/arithmetic/division)在包括 x86 在内的各种计算机上都出了名地慢。

不过，有一种除法硬件做起来很快，那就是除以 2 的幂。

## 二进制最大公约数算法

*二进制最大公约数算法*与欧几里得算法大约诞生于同一时代，不过地点在文明世界的另一端，也就是古代中国。1967 年，Josef Stein 重新发现了这一算法，用于没有除法指令或除法指令极慢的计算机。当年的 CPU 执行一次罕见或复杂的操作，花上几百甚至几千个周期都不稀奇。

与欧几里得算法类似，它也基于几条简单的观察：

1. $\gcd(0, b) = b$，对称地有 $\gcd(a, 0) = a$；
2. $\gcd(2a, 2b) = 2 \cdot \gcd(a, b)$；
3. 若 $b$ 为奇数，则 $\gcd(2a, b) = \gcd(a, b)$；对称地，若 $a$ 为奇数，则 $\gcd(a, b) = \gcd(a, 2b)$；
4. 若 $a$ 和 $b$ 均为奇数，则 $\gcd(a, b) = \gcd(|a − b|, \min(a, b))$。

同样，反复应用这些恒等式就得到了算法。

运行时间依然是对数级的，而且这次更容易证明。除了最后一种情况，每次递推至少有一个参数会除以 2。即使在最后一种情况下，新的第一个参数是两个奇数之差的绝对值，必然为偶数，所以下一次迭代就会除以 2。

这个算法尤其吸引我们的地方在于，它只用到二进制移位、比较和减法，这些操作通常都只需一个周期。

### 实现

教材里很少见到这个算法，原因是再也没法用简单的一行代码写出它了：

```c++
int gcd(int a, int b) {
    // base cases (1)
    if (a == 0) return b;
    if (b == 0) return a;
    if (a == b) return a;

    if (a % 2 == 0) {
        if (b % 2 == 0) // a is even, b is even (2)
            return 2 * gcd(a / 2, b / 2);
        else            // a is even, b is odd (3)
            return gcd(a / 2, b);
    } else {
        if (b % 2 == 0) // a is odd, b is even (3)
            return gcd(a, b / 2);
        else            // a is odd, b is odd (4)
            return gcd(std::abs(a - b), std::min(a, b));
    }
}
```

跑一下看看……结果糟透了。速度和 `std::gcd` 确实差了两倍，可惜快的是对方。主要原因是要用大量分支来区分各种情况。我们来动手优化。

首先，每次需要除以 2 时，直接除掉所有的因子 2。借助现代 CPU 的“统计末尾零位数”指令 `__builtin_ctz`，可以高效地做到这一点。原算法每个需要除以 2 的地方，都改为调用这个函数，它会告诉我们正好需要右移多少位。假设处理的是随机大整数，迭代次数预计能减少近一半，因为 $1 + \frac{1}{2} + \frac{1}{4} + \frac{1}{8} + \ldots \to 2$。

其次，现在只有在最开始时才可能满足条件 2，因为其他递推都会让至少一个数保持为奇数。所以只需在开始时处理一次这种情况，主循环里就不用管了。

第三，应用条件 4 的恒等式后，$a$ 一定是偶数，$b$ 一定是奇数，所以下一次迭代必然满足条件 3。于是可以立即把 $a$ 中的因子 2 全部除掉，这样下一轮又会满足条件 4。如此一来，循环中只会遇到条件 4，或者因条件 1 而结束，无须再用分支区分各种情况。

把这些想法结合起来，就有了下面的实现：

```c++
int gcd(int a, int b) {
    if (a == 0) return b;
    if (b == 0) return a;

    int az = __builtin_ctz(a);
    int bz = __builtin_ctz(b);
    int shift = std::min(az, bz);
    a >>= az, b >>= bz;
    
    while (a != 0) {
        int diff = a - b;
        b = std::min(a, b);
        a = std::abs(diff);
        a >>= __builtin_ctz(a);
    }
    
    return b << shift;
}
```

它耗时 116 纳秒，`std::gcd` 则要 198 纳秒。已经快了将近一倍，能不能再把耗时降到 100 纳秒以内呢？

为此得再仔细看看[汇编代码](https://godbolt.org/z/nKKMe48cW)，尤其是这一段：

```nasm
; a = edx, b = eax
loop:
    mov   ecx, edx
    sub   ecx, eax       ; diff = a - b
    cmp   eax, edx
    cmovg eax, edx       ; b = min(a, b)
    mov   edx, ecx
    neg   edx
    cmovs edx, ecx       ; a = max(diff, -diff) = abs(diff)
    tzcnt ecx, edx       ; az = __builtin_ctz(a)
    sarx  edx, edx, ecx  ; a >>= az
    test  edx, edx       ; a != 0?
    jne   loop
```

画出这个循环的依赖图：

<!--
\node [draw, circle] (diff)  at (3, 10) {diff};
\node [draw, circle] (min)   at (1.5, 8.9) {min};
\node [draw, circle] (abs)   at (3, 8.9) {abs};
\node [draw, circle] (ctz)   at (3, 7.8) {ctz};
\node [draw, circle] (shift) at (3, 6.6) {shift};
\node [draw, circle] (test)  at (3, 5.3) {test};

\path [->] (diff) edge (abs);
\path [->] (abs) edge (ctz);
\path [->] (ctz) edge (shift);
\path [->, dashed] (min) edge [bend left] (diff);
\path [->, dotted] (shift) edge (test);
\path [->, dashed] (shift) edge [bend right=75] (diff);
\path [->, dashed] (shift) edge [bend left=25] (min);
-->

![](../img/gcd-dependency1.png)

现代处理器可以并行执行许多条指令，因此计算的实际成本大致等于关键路径上各条指令的延迟之和。这里就是 `diff`、`abs`、`ctz` 和 `shift` 的延迟之和。

其实只用 `diff = a - b` 就能计算 `ctz`，借此可以缩短延迟。因为能被 $2^k$ 整除的[负数](../hpc/arithmetic/integer/#signed-integers)，其二进制表示的末尾同样有 $k$ 个零。这样就无须先等 `max(diff, -diff)` 算完，依赖图中的关键路径也就缩短了：

<!--
\node [draw, circle] (diff)  at (3, 10) {diff};
\node [draw, circle] (min)   at (1.5, 8.9) {min};
\node [draw, circle] (abs)   at (4.5, 8.9) {abs};
\node [draw, circle] (ctz)   at (3, 8.9) {ctz};
\node [draw, circle] (shift) at (3, 7.8) {shift};
\node [draw, circle] (test)  at (5.6, 9.4) {test};

\path [->] (diff) edge (abs);
\path [->] (diff) edge (ctz);
\path [->] (ctz) edge (shift);
\path [->, dashed] (min) edge [bend left] (diff);
\path [->, dotted] (diff) edge (test);
\path [->, dashed] (shift) edge [bend left=25] (min);
\path [->, dashed] (abs) edge [bend left=25] (diff);
-->

![](../img/gcd-dependency2.png)

了解了最终代码的执行方式，再看它应该就不那么费解了：

```c++
int gcd(int a, int b) {
    if (a == 0) return b;
    if (b == 0) return a;

    int az = __builtin_ctz(a);
    int bz = __builtin_ctz(b);
    int shift = std::min(az, bz);
    b >>= bz;
    
    while (a != 0) {
        a >>= az;
        int diff = b - a;
        az = __builtin_ctz(diff);
        b = std::min(a, b);
        a = std::abs(diff);
    }
    
    return b << shift;
}
```

现在耗时 91 纳秒，已经足够好了，就到这里吧。

如果有人想试试手写汇编，或者用查表省去最后几次迭代，再挤出几纳秒，请[告诉我](http://sereja.me/)。

### 致谢

主要优化思路来自 Daniel Lemire 和 Ralph Corderoy，两人在 2013 年圣诞假期[闲来无事](https://lemire.me/blog/2013/12/26/fastest-way-to-compute-the-greatest-common-divisor/)，便研究起了这个问题。
