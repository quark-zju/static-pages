---
title: 快速平方根倒数
weight: 4
---

计算单位向量时要用到浮点数的平方根倒数 $\frac{1}{\sqrt x}$。单位向量广泛用于各种仿真场景，例如计算机图形学中模拟光照时，就需要借助它确定入射角和反射角。

$$
\hat{v} = \frac{\vec v}{\sqrt {v_x^2 + v_y^2 + v_z^2}}
$$

直接求平方根倒数，也就是先开平方再用 $1$ 除以所得结果，速度极慢，因为这两种运算即便用硬件实现也很慢。

不过，利用浮点数在内存中的存储方式，可以设计出一个效果好得令人惊讶的近似算法。事实上，它好到已经有了[硬件实现](https://www.felixcloutier.com/x86/rsqrtps)。对软件工程师来说，算法本身已没多少直接用处，但它实在漂亮，又极有教学价值，仍然值得我们从头走一遍。

除了方法本身，它的来历也很有意思。人们往往把这项发明归功于游戏工作室 *id Software*，因为他们在 1999 年的经典游戏《雷神之锤 3 竞技场》中用到了它。不过，这个算法似乎是通过一连串“我跟某人学的，他又是跟另一个人学的”传到那里的。一路追溯下去，源头似乎是 William Kahan（正是参与制定 IEEE 754 标准、提出 Kahan 求和算法的那位）。

2005 年前后，工作室公开了游戏源代码，这个算法便在游戏开发者中流行起来。下面是[相关代码片段](https://github.com/id-Software/Quake-III-Arena/blob/master/code/game/q_math.c#L552)，连同原注释一起保留。

```c++
float Q_rsqrt(float number) {
    long i;
    float x2, y;
    const float threehalfs = 1.5F;

    x2 = number * 0.5F;
    y  = number;
    i  = * ( long * ) &y;                       // evil floating point bit level hacking
    i  = 0x5f3759df - ( i >> 1 );               // what the fuck? 
    y  = * ( float * ) &i;
    y  = y * ( threehalfs - ( x2 * y * y ) );   // 1st iteration
//  y  = y * ( threehalfs - ( x2 * y * y ) );   // 2nd iteration, this can be removed

    return y;
}
```

我们会逐步讲解这段代码做了什么，不过得先绕个小弯。

### 近似计算对数

在计算机（至少是价格亲民的计算器）尚未普及的年代，人们用对数表做乘法和相关运算。先查出 $a$ 和 $b$ 的对数，相加后再求和的反对数。

$$
a \times b = 10^{\log a + \log b} = \log^{-1}(\log a + \log b)
$$

利用下面这个恒等式，计算 $\frac{1}{\sqrt x}$ 时也可以用同一招。

$$
\log \frac{1}{\sqrt x} = - \frac{1}{2} \log x
$$

快速平方根倒数算法正是基于这个恒等式，因此需要极快地算出 $x$ 的对数。事实证明，只要把 32 位 `float` 的位模式重新解释成整数，就能得到一个近似值。

[回忆一下](../float)，浮点数依次存放了符号位（这里处理正数，所以是零）、指数 $e_x$ 和尾数 $m_x$，对应的值为

$$
x = 2^{e_x} \cdot (1 + m_x)
$$

因此它的对数为

$$
\log_2 x = e_x + \log_2 (1 + m_x)
$$

由于 $m_x \in [0, 1)$，右侧的对数项可以近似为

$$
\log_2 (1 + m_x) \approx m_x
$$

这个近似在区间两端都恰好准确，但为了改善平均表现，还需要把它平移一个很小的常数 $\sigma$，于是有

$$
\log_2 x = e_x + \log_2 (1 + m_x) \approx e_x + m_x + \sigma
$$

记住这个近似式，再定义 $L=2^{23}$（由 `float` 的 23 位尾数字段决定）和 $B=127$（指数偏置）。把 $x$ 的位模式重新解释成整数 $I_x$，实际上得到的是

$$
\begin{aligned}
I_x &= L \cdot (e_x + B + m_x)
\\  &= L \cdot (e_x + m_x + \sigma +B-\sigma )
\\  &\approx L \cdot \log_2 (x) + L \cdot (B-\sigma )
\end{aligned}
$$

（将整数乘以 $L=2^{23}$ 相当于把它左移 23 位。）

调整 $\sigma$ 使均方误差最小，就能得到一个精度高得惊人的近似式。

![把浮点数 $x$ 重新解释为整数（蓝色），与经过缩放和平移的对数（灰色）对比](../img/approx.svg)

现在从近似式中解出对数，得到

$$
\log_2 x \approx \frac{I_x}{L} - (B - \sigma)
$$

挺妙的。刚才说到哪儿了？对了，我们想算平方根倒数。

### 近似计算结果

为了用恒等式 $\log_2 y = - \frac{1}{2} \log_2 x$ 计算 $y = \frac{1}{\sqrt x}$，可以代入刚才的近似公式，得到

$$
\frac{I_y}{L} - (B - \sigma)
\approx
- \frac{1}{2} ( \frac{I_x}{L} - (B - \sigma) )
$$

解出 $I_y$，得到

$$
I_y \approx \frac{3}{2} L (B - \sigma) - \frac{1}{2} I_x
$$

原来我们甚至不必真的计算对数。上面的式子就是用一个常数减去将 $x$ 重新解释为整数后所得数值的一半。写成代码就是

```cpp
i = * ( long * ) &y;
i = 0x5f3759df - ( i >> 1 );
```

第一行把 `y` 重新解释为整数，第二行将它代入公式。第一项就是那个魔数 $\frac{3}{2} L (B - \sigma) = \mathtt{0x5F3759DF}$，第二项用二进制移位代替除法来计算。

### 用牛顿法迭代

接下来是手写的两轮牛顿迭代。取 $f(y) = \frac{1}{y^2} - x$，我们手头已经有了一个很好的初始值。更新规则为

$$
f'(y) = - \frac{2}{y^3} \implies y_{i+1} = y_{i} (\frac{3}{2} - \frac{x}{2} y_i^2) = \frac{y_i (3 - x y_i^2)}{2}
$$

写成代码就是

```cpp
x2 = number * 0.5F;
y  = y * ( threehalfs - ( x2 * y * y ) );
```

初始近似值好到只需迭代一次就能满足游戏开发的需求。第一轮迭代后，相对误差就已在 0.2% 以内。继续迭代还能提高精度，硬件中用的也是这个思路。[这条 x86 指令](https://www.intel.com/content/www/us/en/docs/intrinsics-guide/index.html#ig_expand=3037,3009,5135,4870,4870,4872,4875,833,879,874,849,848,6715,4845,6046,3853,288,6570,6527,6527,90,7307,6385,5993&text=rsqrt&techs=AVX,AVX2)经过几轮迭代，可以保证相对误差不超过 $1.5 \times 2^{-12}$。

### 延伸阅读

[维基百科的快速平方根倒数词条](https://en.wikipedia.org/wiki/Fast_inverse_square_root#Floating-point_representation)。
