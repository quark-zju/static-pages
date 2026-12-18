---
title: 扩展欧几里得算法
weight: 3
---

根据[费马小定理](../modular/#fermats-theorem)，可以用[快速幂](..exponentiation/)在 $O(\log n)$ 次运算内求出模乘法逆元，不过这只适用于素数模数。它的推广形式是[欧拉定理](https://en.wikipedia.org/wiki/Euler%27s_theorem)，即若 $m$ 和 $a$ 互素，则

$$
a^{\phi(m)} \equiv 1 \pmod m
$$

其中 $\phi(m)$ 是[欧拉函数](https://en.wikipedia.org/wiki/Euler%27s_totient_function)，定义为满足 $x < m$ 且与 $m$ 互素的正整数的个数。特别地，当 $m$ 为素数时，所有 $m - 1$ 个非零剩余类都与模数互素，故 $\phi(m) = m - 1$，于是就得到了费马小定理。

因此，已知 $\phi(m)$ 时，可以用 $a^{\phi(m) - 1}$ 求出 $a$ 的逆元。但计算欧拉函数本身并不快，通常得先对 $m$ 做[因数分解](/hpc/algorithms/factorization/)。修改一下[欧几里得算法](/hpc/algorithms/gcd/)，就能得到一种更通用的方法。

### 算法

*扩展欧几里得算法*在求出 $g = \gcd(a, b)$ 的同时，还能找到整数 $x$ 和 $y$，使得

$$
a \cdot x + b \cdot y = g
$$

把 $b$ 换成 $m$，把 $g$ 换成 $1$，就解决了求模逆元的问题：

$$
a^{-1} \cdot a + k \cdot m = 1
$$

注意，若 $a$ 与 $m$ 不互素，方程就无解，因为 $a$ 和 $m$ 的任意整数线性组合都只能是它们最大公约数的倍数。

这个算法也采用递归。先求出 $\gcd(b, a \bmod b)$ 对应的系数 $x'$ 和 $y'$，再还原出原来两个数对应的解。假设已经得到数对 $(b, a \bmod b)$ 的解 $(x', y')$，即

$$
b \cdot x' + (a \bmod b) \cdot y' = g
$$

要得到原输入的解，可以把 $(a \bmod b)$ 写成 $(a - \lfloor \frac{a}{b} \rfloor \cdot b)$，代入上式：

$$
b \cdot x' + (a - \Big \lfloor \frac{a}{b} \Big \rfloor \cdot b) \cdot y' = g
$$

现在按 $a$ 和 $b$ 合并同类项，得到

$$
a \cdot \underbrace{y'}_x + b \cdot \underbrace{(x' - \Big \lfloor \frac{a}{b} \Big \rfloor \cdot y')}_y = g
$$

与最初的式子比较可知，直接取 $a$ 和 $b$ 的系数，就是原来要求的 $x$ 和 $y$。

### 实现

用递归函数实现这个算法。由于要输出三个整数，我们通过引用传递两个系数：

```c++
int gcd(int a, int b, int &x, int &y) {
    if (a == 0) {
        x = 0;
        y = 1;
        return b;
    }
    int x1, y1;
    int d = gcd(b % a, a, x1, y1);
    x = y1 - (b / a) * x1;
    y = x1;
    return d;
}
```

求逆元时，只需传入 $a$ 和 $m$，返回算法求得的系数 $x$。由于传入的是两个正数，两个系数通常一正一负（哪个为负取决于迭代次数的奇偶性），所以要检查 $x$ 是否为负，若是就加上 $m$，得到正确的余数：

```c++
int inverse(int a) {
    int x, y;
    gcd(a, M, x, y);
    if (x < 0)
        x += M;
    return x;
}
```

耗时约 160 纳秒，比用[快速幂](../exponentiation)求逆元快 10 纳秒。要继续优化，同样可以改写成迭代形式，耗时降到 135 纳秒：

```c++
int inverse(int a) {
    int b = M, x = 1, y = 0;
    while (a != 1) {
        y -= b / a * x;
        b %= a;
        swap(a, b);
        swap(x, y);
    }
    return x < 0 ? x + M : x;
}
```

注意，与快速幂不同，这里的运行时间取决于 $a$ 的值。例如，取这里的 $m$（$10^9 + 7$）时，最坏输入恰好是 564400443，算法需要迭代 37 次，耗时 250 纳秒。

**练习。** 试着把同样的技巧用于[二进制最大公约数算法](/hpc/algorithms/gcd/#binary-gcd)（不过除非你比我更擅长优化，否则速度不会有提升）。
