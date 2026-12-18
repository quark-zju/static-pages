---
title: 舍入误差
weight: 2
published: true
---

硬件浮点数的舍入规则出奇地简单。当且仅当运算结果无法精确表示时，才会发生舍入。默认舍入到最近的可表示数（如果两边一样近，优先选择末位为零的那个）。

看看下面这段代码。

```c++
float x = 0;
for (int i = 0; i < (1 << 25); i++)
    x++;
printf("%f\n", x);
```

从数学上说，结果应该是 $2^{25} = 33554432$，程序输出的却是 $16777216 = 2^{24}$。为什么？

反复给浮点数 $x$ 加一，迟早会到达某个点，此时它已经大到连 $(x + 1)$ 都会被舍入回 $x$。第一个满足条件的数就是 $2^{24}$（指数等于尾数字段的位数加一），因为

$$2^{24} + 1 = 2^{24} \cdot 1.\underbrace{0\ldots0}_{\times 23} 1$$

恰好落在 $2^{24}$ 和下一个可表示数的正中间（即 $(2^{24} + 1)$），按照刚才的平局处理规则，向下舍入为 $2^{24}$。在此之前，每次加一的结果都能精确表示，根本不会发生舍入。

### 舍入误差与运算顺序

即使不同的运算顺序在代数上完全等价，浮点计算的结果也可能随顺序而变。

例如，纯数学意义上的加法和乘法都满足交换律与结合律，舍入误差却未必遵循这些规律。给定三个浮点变量 $x$、$y$ 和 $z$，$(x+y+z)$ 的结果取决于求和顺序。其他浮点运算即使不是全部，也大多存在类似的顺序依赖。

编译器不能产生[违反规范](/hpc/compilation/contracts/)的结果，因此这个讨厌的细节会妨碍一些需要重新排列算术运算的优化。在 GCC 和 Clang 中，可以用 `-ffast-math` 选项放宽这些严格限制。加上该选项重新编译上面的代码，运行速度[快了许多](/hpc/simd/reduction)，还碰巧输出了正确结果 33554432（不过要注意，编译器也可能选择一条精度更差的计算路径）。

### 舍入模式

除了默认模式（又称银行家舍入），还有四种不同的舍入规则可供[设置](https://www.cplusplus.com/reference/cfenv/fesetround/)。

- 舍入到最近值，距离相等时总是向远离零的方向舍入；
- 向上舍入（朝 $+∞$，因此负数结果向零靠近）；
- 向下舍入（朝 $-∞$，因此负数结果远离零）；
- 向零舍入（截断二进制结果）。

例如，运行上面的循环之前先调用 `fesetround(FE_UPWARD)`，输出就会越过 $2^{24}$，甚至越过 $2^{25}$，达到 $67108864 = 2^{26}$。这是因为到达 $2^{24}$ 后，$(x + 1)$ 开始被向上舍入到下一个可表示数 $(x + 2)$，只需一半的时间就能到达 $2^{25}$。此后 $(x + 1)$ 又会向上舍入到 $(x+4)$，增长速度变成原来的四倍。

其他舍入模式的用途之一是诊断数值不稳定性。如果在向正无穷和向负无穷舍入之间切换时，算法结果变化很大，就说明它容易受到舍入误差影响。

这种测试往往比把所有计算换成更低的精度、再看结果变化是否过大更有效。原因在于，采用默认的就近舍入规则时，只要平均的次数足够多，结果往往会趋近正确的“期望值”。大约一半的误差来自向上舍入，另一半来自向下舍入，从统计上看会相互抵消。

### 衡量误差

对于自然对数和平方根这样复杂的计算，指望硬件也能给出这种保证，听起来或许令人意外。这里的关键在于，对规范要求正确舍入的操作，可以保证得到当前格式所能达到的最高精度。正如我们马上就会看到的，这让舍入误差的分析变得格外简单。

衡量计算误差有两种很自然的方式。

* 设计硬件或编写严格符合规范的精确计算软件的工程师关心的是*末位单位*（ulp），即以可表示数的间距为单位，衡量精确实数值和实际计算结果之间的距离。
* 研究数值算法的人关心*相对精度*，也就是近似误差与真值之比的绝对值 $|\frac{v-v'}{v}|$。

无论用哪种度量，分析误差的常用办法都是考虑最坏情况，直接给出误差界。

对单次基本算术运算，在就近舍入时，最坏情况也只是把结果舍入到最近的可表示数，误差不超过 0.5 ulp。为了用类似的办法分析相对误差，可以定义一个称为*机器精度*的数 $\epsilon$，它等于 $1$ 与下一个更大的可表示数之差（即 2 的负若干次幂，次数是尾数字段的位数）。

这意味着，如果一次算术运算得到的结果是 $x$，真值就在下面这个区间里。

$$
[x \cdot (1-\epsilon),\; x \cdot (1 + \epsilon)]
$$

根据浮点计算结果做“是或否”这类离散判断时，尤其要记住误差无处不在。例如，判断相等可以这样写。

```c++
const float eps = std::numeric_limits<float>::epsilon; // ~2^(-23)
bool eq(float a, float b) {
    return abs(a - b) <= eps;
}
```

`eps` 的取值要看具体应用。上面用的是 `float` 的机器精度，只适合至多做过一次浮点运算的情况。

### 区间算术

如果无论误差来自哪里，在计算过程中都不会被大幅放大，就称算法是*数值稳定*的。要让输入中的微小误差对答案也只有微小影响，问题本身还得是*良态*的，也就是说，输入数据变化很小时，解也只发生很小的变化。

分析数值算法时，借用实验物理中的方法往往很有用。我们把未知的实数值换成它们可能落入的区间，用这些区间来计算。

例如，考虑下面这样一串操作，把一个变量接连乘以任意实数。

```cpp
float x = 1;
for (int i = 0; i < n; i++)
    x *= a[i];
```

第一次乘法之后，$x$ 的值与真实乘积之比的上界是 $(1 + \epsilon)$。此后每多做一次乘法，上界就再乘一个 $(1 + \epsilon)$。由归纳法可知，经过 $n$ 次乘法后，这个比值的上界为 $(1 + \epsilon)^n = 1 + n \epsilon + O(\epsilon^2)$，同样也能得到类似的下界。

这意味着相对误差为 $O(n \epsilon)$。通常 $n \ll \frac{1}{\epsilon}$，所以还算可以接受。

再看一个数值*不稳定*的计算例子。考虑函数

$$
f(x, y) = x^2 - y^2
$$

假设 $x > y$，这个函数能返回的最大值约为

$$
x^2 \cdot (1 + \epsilon) - y^2 \cdot (1 - \epsilon)
$$

对应的绝对误差为

$$
x^2 \cdot (1 + \epsilon) - y^2 \cdot (1 - \epsilon) - (x^2 - y^2) = (x^2 + y^2) \cdot \epsilon
$$

因而相对误差为

$$
\frac{x^2 + y^2}{x^2 - y^2} \cdot \epsilon
$$

如果 $x$ 和 $y$ 的大小接近，误差就会达到 $O(\epsilon \cdot |x|)$。

直接计算时，减法会“放大”平方运算的误差。改用下面的公式就能解决这个问题。

$$
f(x, y) = x^2 - y^2 = (x + y) \cdot (x - y)
$$

对于这种写法，很容易证明误差上界为 $\epsilon \cdot |x - y|$。它还更快，因为只需做 2 次加减法和 1 次乘法，与原来相比，多了一次快的加法，少了一次慢的乘法。

### Kahan 求和

从前面的例子可以看出，运算链条长本身未必有问题，麻烦的是把数量级不同的数相加减。处理这类问题的一般思路是尽量让大数和大数一起算，小数和小数一起算。

考虑标准的求和算法。

```c++
float s = 0;
for (int i = 0; i < n; i++)
    s += a[i];
```

这里做的是加法，情况与连乘不同。相对误差的上界不再能简单地写成 $O(\epsilon \cdot n)$，它在很大程度上取决于输入。

一个极端的例子是，第一个数为 $2^{24}$，其余各数都等于 $1$。这时无论 $n$ 多大，求出的和都是 $2^{24}$。运行下面的代码就能验证，它会把 $16777216 = 2^{24}$ 连续打印两遍。

```cpp
const int n = (1<<24);
printf("%d\n", n);

float s = n;
for (int i = 0; i < n; i++)
    s += 1.0;

printf("%f\n", s);
```

原因是 `float` 的尾数字段只有 23 位，因此 $2^{24} + 1$ 是第一个无法精确表示的正整数，按默认规则会向下舍入。每次试图给 $s = 2^{24}$ 加 $1$，都会发生同样的事。这里要区分绝对误差与相对误差，$O(n \cdot \epsilon)$ 这样的估计不能直接用来保证相对精度。在上面的例子中，误差为 $2$，而如果最后一个数恰好是 $-2^{24}$，相对误差甚至可能趋于无穷大。

最容易想到的办法是换成 `double` 之类更宽的类型，但这个办法没法一直推广下去。一个巧妙的解法是用单独的变量存下没能加进去的部分，等加下一个数时再把它补进去。

```c++
float s = 0, c = 0;
for (int i = 0; i < n; i++) {
    float y = a[i] - c; // c is zero on the first iteration
    float t = s + y;    // s may be big and y may be small, losing low-order bits of y
    c = (t - s) - y;    // (t - s) cancels high-order part of y
    s = t;
}
```

这个技巧称为 *Kahan 求和*。它的相对误差界为 $2 \epsilon + O(n \epsilon^2)$。第一项来自最后一次加法，第二项则是因为每一步处理的都是小于机器精度的误差。

当然，还有一个适用范围更广、不限于数组求和的方法，就是换用精度更高的数据类型，例如 `double`，效果也相当于把机器精度平方。此外，这个办法还可以在一定程度上推广，把两个 `double` 变量捆在一起，一个存储数值，另一个存储前者无法表示的误差，合起来表示 $a+b$。这种方法称为双双精度（double-double）算术。同理还可以用四个双精度数构造 quad-double 算术，乃至实现更高精度的运算。

<!--

## Conversion to Decimal

It is unfortunate that humans evolved to have 10 fingers, because owing to this fact we ended up with a very clumsy number system.

Digit is actually also a anatomical term meaning either a finger or a toe

Six fingers on each hand would be more convenient, because it would be straightforward to divide numbers by 2, 3, 4 and 6. This numbering system was used by ancient Babylonians, and it is still the reason why we have 60 seconds in a minute, 24 hours in a day, 12 months and 6 cans of beer in a pack: you can perfectly divide items by low divisors.

Four fingers on each hand (like in The Simpsons) would give us a very convenient octal system where you can divide by powers of 2, although most people would not start appreciating it until invention of computers.

But here we are, and we have a problem of converting binary floating-point numbers to decimal numbers in scientific notation. But what does that even mean, exactly?

Note that some decimal numbers are not representable in finite form in binary. Here is a famous JavaScript joke (that you can reproduce by pressing F12 in your browser):

```
> 0.1
< 0.1
> 0.2
< 0.2
> 0.1+0.2
< 0.30000000000000004
```

Neither of them are exact, so JavaScript prints the shortest number that would be parsed back as the same number (reading numbers is defined similarly: it rounds to the closest representable number). The result of "0.3" and "0.1+0.2" is off by exactly one ULP, so it isn't printed as 0.3.

The way to approach any hard problem is to figure out how to solve some partial cases in then to figure out how to reduce the initial problem. Let's start with processing the sign bit: it's simple, just print "-" in front of a number in case it is 1. Next, we can check for special values.

Then, we can notice that some numbers are easy to print. If we have 23-bit mantissa and our exponent value is exactly 23, then we can reinterpret the mantissa as integer, add it to $2^23$ (the implicit 1) and then print it as we would print an integer. We can also do the same thing for small exponents, except that we would need to multiply that intermediate integer by a small power of two.

But what to do in general case, if the exponent value is either too large or too small? We can reduce the problem to the previous case by multiplying it by $\frac{10^a}{2^b}$ for some integers $a$ and $b$ with precise enough arithmetic so that the exponent is small.

Multiplying or dividing by 10 is the same as incrementing the exponent (the resulting one after the "e" in scientific notation, not the binary). The idea is to find a proper power of 10 so that the resulting number will have . We need to precalculate numbers of the form $\frac{10^a}{2^b}$ (since exponent is limited, there won't be many of them). To get the precalculated number, we need to look at the exponent (or possibly its neighbors).

The tricky part is the "shortest possible." It can be solved by printing digits one by one and trying to parse it back, but this would be too slow.

How many decimal digits do we need to print a `float`?

-->
