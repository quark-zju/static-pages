---
title: 模运算
weight: 1
---

<!--

TODO: use it in binary exponentiation.

In this section, we are going to discuss some preliminaries before discussing more advanced topics.

we use the 1st of January, 1970 as the start of the "Unix era," and all time computations are usually done relative to that timestamp.

And the beautiful thing about it is that remainders are small and cyclic. Think the hour clock: after 12 there comes 1 again, so the number is always small.

![](../img/clock.gif)

-->

计算机通常用自 1970 年 1 月 1 日（即 Unix 纪元的起点）起经过的秒数来存储时间，凡是涉及时间的计算都用这样的时间戳。

人类同样以过去的某个时刻为基准记录时间，这个时刻通常有政治或宗教意义。例如，写到这里时，距离公元 1 年已经过去约 63882260594 秒。按照 [6 世纪东罗马修士所能做出的最佳推算](https://en.wikipedia.org/wiki/Anno_Domini)，那是耶稣基督诞生的日子。

但与计算机不同，我们并非总需要*全部*信息。有时只要知道现在是下午两点，该去吃饭了；有时只要知道今天是星期四，所以赛百味的每日特价三明治是意大利经典 BMT。我们用时间戳的*余数*来提取需要的信息，毕竟处理一两位数比处理十一位数容易得多。

**问题。** 今天是星期四。整整一年后是星期几？

从星期一开始，给一周的每一天依次编号，从 $0$ 到 $6$，那么星期四的编号就是 $3$。要知道一年后是星期几，给这个编号加上 $365$，再对 $7$ 取模即可。恰好 $365 \bmod 7 = 1$，所以一年后是星期五，除非这一年多了个闰日，那就会是星期六。

### 剩余类

**定义。** 若 $m$ 整除两个整数 $a$ 和 $b$ 的差，就称二者模 $m$ *同余*：

$$
m \mid (a - b) \; \Longleftrightarrow \; a \equiv b \pmod m
$$

例如，一年中的第 42 天和第 161 天是同一个星期几，因为 $(161 - 42) = 119 = 17 \times 7$。

模 $m$ 同余是一种等价关系，它把所有整数划分为若干等价类，称为*剩余类*。模 $m$ 的每个剩余类都可以用其中任意一个元素来代表，不过通常取该类中最小的非负整数（对于类中的任意非负整数 $x$，它都等于余数 $x \bmod m$）。

<!--

Equivalently, the *remainders* of their division by $m$ should be equal:

a \bmod m = b \bmod m

Here are a few example of how this can be useful.

-->

*模运算*研究的就是这些剩余类组成的集合，它们是数论的基础。

**问题。** 现在假设每“周”有 $m$ 天，每年有 $a$ 天（没有闰年）。从今天起，过整整一年、两年、三年，以此类推，这些日子会落在一周中多少个不同的日子上？

为简单起见，假设今天是星期一，初始编号 $d_0$ 为零。每过一年，编号变为

$$
d_{k + 1} = (d_k + a) \bmod m
$$

经过 $k$ 年后，编号为

$$
d_k = k \cdot a \bmod m
$$

由于每周只有 $m$ 天，迟早会再次回到星期一，编号序列也就开始循环。不同编号的个数等于循环长度，所以我们要求满足下式的最小正整数 $k$：

$$
k \cdot a \equiv 0 \pmod m
$$

首先，若 $a \equiv 0$，就永远都是星期一。下面考虑不那么简单的情形，即 $a \not \equiv 0$：

- 一周有七天时，$m = 7$ 是素数。不存在小于 $m$ 的正整数 $k$ 使得 $k \cdot a$ 能被 $m$ 整除，因为根据素数的定义，$m$ 不可能拆成这样的乘积。所以，只要 $m$ 为素数，就会轮遍一周的全部 $m$ 天。
- 若 $m$ 不是素数，但 $a$ 与它*互素*（即 $a$ 与 $m$ 没有大于 1 的公约数），答案仍为 $m$。道理相同，$a$ 的因子无法让乘积的余数更早归零。
- 如果 $a$ 和 $m$ 有公因子，得到的余数也一定能被这些公因子整除。比如一周有 $m = 10$ 天，一年有 $a = 42$ 天或其他偶数天，就会轮遍所有偶数编号；若年天数是 $5$ 的倍数，就只会在 $0$ 与 $5$ 之间来回切换。其他情况下则会遍历全部 $10$ 个余数。

因此，一般情况下答案是 $\frac{m}{\gcd(a, m)}$，其中 $\gcd(a, m)$ 是 $a$ 与 $m$ 的[最大公约数](/hpc/algorithms/gcd/)。

### 费马小定理

现在把反复加上 $a$ 改成反复乘以它，看看写出的序列会怎样：

$$
d_n = a^n \bmod m
$$

同样，由于剩余类只有有限个，序列一定会出现循环。循环有多长呢？当 $m$ 是素数时，循环会覆盖全部 $(m - 1)$ 个非零剩余类。

**定理。** 对任意整数 $a$ 和素数 $p$，有：

$$
a^p \equiv a \pmod p
$$

**证明。** 令 $P(x_1, x_2, \ldots, x_n) = \frac{k}{\prod (x_i!)}$ 为*多项式系数*，即展开 $(a_1 + a_2 + \ldots + a_n)^k$ 后，项 $a_1^{x_1} a_2^{x_2} \ldots a_n^{x_n}$ 出现的次数。于是：

$$
\begin{aligned}
a^p &= (\underbrace{1+1+\ldots+1+1}_\text{$a$ times})^p &
\\\ &= \sum_{x_1+x_2+\ldots+x_a = p} P(x_1, x_2, \ldots, x_a) & \text{(by definition)}
\\\ &= \sum_{x_1+x_2+\ldots+x_a = p} \frac{p!}{x_1! x_2! \ldots x_a!} & \text{(which terms will not be divisible by $p$?)}
\\\ &\equiv P(p, 0, \ldots, 0) + \ldots + P(0, 0, \ldots, p) & \text{(everything else will be canceled)}
\\\ &= a
\end{aligned}
$$

注意，这个结论只对素数 $p$ 有保证。利用这一点，判断一个数是否为素数可以比分解它更快。随机选一个数 $a$，计算 $a^{p} \bmod p$，再检查结果是否等于 $a$。

这称为*费马素性测试*。它是一种概率测试，只能回答“不是”或“可能是”。即使 $p$ 为合数，$a^p$ 也可能碰巧与 $a$ 同余。此时需要换一个随机的 $a$ 重复测试，直到误判概率降到可以接受的水平。

素性测试常用于生成大素数（供密码学使用）。前 $n$ 个正整数中大约有 $\frac{n}{\ln n}$ 个素数（这里不予证明），而且分布大致均匀。只需在指定范围内随机选一个数，做素性测试，如此反复直到找到素数，平均需要尝试 $O(\ln n)$ 次。

费马测试特别怕遇到[卡迈克尔数](https://en.wikipedia.org/wiki/Carmichael_number)。这类合数 $n$ 对所有与之互素的 $a$ 都满足 $a^{n-1} \equiv 1 \pmod n$。不过它们[很少见](https://oeis.org/A002997)，随机碰上的概率很低。

### 模除法

在剩余类上实现大多数“普通”算术运算都很直接。只需当心整数溢出，并记得取模：

```c++
c = (a + b) % m;
c = (a - b + m) % m;
c = a * b % m;
```

但除法有点麻烦，不能直接把两个余数相除。例如，$\frac{8}{2} = 4$，可是

$$
\frac{8 \bmod 5}{2 \bmod 5} = \frac{3}{2} \neq 4
$$

要做模除法，需要找到一个起到倒数 $\frac{1}{a} = a^{-1}$ 作用的元素，再乘以它。这个元素称为*模乘法逆元*。当模数 $p$ 为素数时，可以借助费马小定理找到它。把该定理中的同余式两边都连续两次除以 $a$，得到：

$$
a^p \equiv a \implies a^{p-1} \equiv 1 \implies a^{p-2} \equiv a^{-1}
$$

因此，在乘法中，$a^{p-2}$ 起到了 $a^{-1}$ 的作用，这正是我们对 $a$ 的模逆元的要求。
