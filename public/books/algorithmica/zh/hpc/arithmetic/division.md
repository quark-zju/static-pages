---
title: 整数除法
weight: 6
---

在 x86 乃至一般计算机上，与其他算术运算相比，除法的性能很差。无论浮点除法还是整数除法，用硬件实现都出了名地难。除法电路在 ALU 中占用很大空间，计算又分为许多阶段，因此 `div` 及同类指令通常需要 10～20 个周期才能完成。数据类型较小时，延迟会略低一些。

### x86 上的除法与取模

谁都不想为了单独做一次取模，就把这套复杂的电路再复制一遍，所以 `div` 指令身兼两职。执行 32 位整数除法时，被除数的低位*必须*放在 `eax` 寄存器里，然后以除数作为唯一的显式操作数调用 `div`。执行完毕后，商存放在 `eax` 中，余数存放在 `edx` 中。

唯一需要留意的是，被除数实际上要放在 `eax` 和 `edx` *两个*寄存器里。这套机制支持 64 位除以 32 位，甚至 128 位除以 64 位，与 [128 位乘法](../integer)的做法类似。执行普通的 32 位有符号数相除时，需要把 `eax` 符号扩展到 64 位，并将高半部分存入 `edx`。

```nasm
div(int, int):
    mov  eax, edi
    cdq
    idiv esi
    ret
```

无符号除法就简单了，把 `edx` 清零，避免它干扰结果即可。

```nasm
div(unsigned, unsigned):
    mov  eax, edi
    xor  edx, edx
    div  esi
    ret
```

两种情况下，除了从 `eax` 中取得商，还能从 `edx` 中取得余数。

```nasm
mod(unsigned, unsigned):
    mov  eax, edi
    xor  edx, edx 
    div  esi
    mov  eax, edx
    ret
```

也可以把一个 128 位整数（存放在 `rdx:rax` 中）除以一个 64 位整数。

```nasm
div(u128, u64):
    ; a = rdi + rsi, b = rdx
    mov  rcx, rdx
    mov  rax, rdi
    mov  rdx, rsi
    div  edx 
    ret
```

被除数的高半部分必须小于除数，否则就会溢出。正因为有这个约束，想让编译器自己生成这样的代码[颇有难度](https://danlark.org/2020/06/14/128-bit-division/)。把一个 [128 位整数](../integer)除以一个 64 位整数时，编译器会给这段代码套上额外的保护性检查，尽管实际可能根本用不着。

### 除以常数

即便完全由硬件实现，整数除法还是慢得让人难受。不过，除数为常数时，有些情况下可以避开除法。一个众所周知的例子是除以 2 的幂，这时可以用一个周期就能完成的二进制移位来代替除法。[二进制最大公约数算法](/hpc/algorithms/gcd)就漂亮地展示了这种技巧。

在一般情况下，也有几种巧妙的办法，只需做少量预计算就能用乘法代替除法。它们都基于同一个思路。假设要把一个浮点数 $x$ 除以另一个浮点数 $y$，其中 $y$ 的值预先已知。可以先算出一个常数

$$
d \approx y^{-1}
$$

然后在运行时计算

$$
x / y = x \cdot y^{-1} \approx x \cdot d
$$

计算 $\frac{1}{y}$ 的相对误差至多为 $\epsilon$，乘法 $x \cdot d$ 最多再引入 $\epsilon$ 的相对误差，所以总相对误差不超过 $2 \epsilon + \epsilon^2 = O(\epsilon)$。对于浮点运算来说，这可以接受。

<!--
For example, `double` has 53 mantissa bits and therefore a machine epsilon of $\frac{1}{53}$, , if we also make sure it is rounded the right way.
-->

### Barrett 约简

怎样把这个技巧推广到整数呢？直接计算 `int d = 1 / y` 似乎行不通，因为结果只会是零。我们能做的是把它写成

$$
d = \frac{m}{2^s}
$$

再找一个“魔数” $m$ 和一个移位量 $s$，使得对范围内的所有 `x`，都有 `x / y == (x * m) >> s`。

$$
  \lfloor x / y \rfloor
= \lfloor x \cdot y^{-1} \rfloor
= \lfloor x \cdot d \rfloor
= \lfloor x \cdot \frac{m}{2^s} \rfloor
$$

可以证明，这样的一对数总是存在，编译器实际上也会自行做类似的优化。遇到除以常数的运算时，编译器会把它换成乘法和二进制移位。下面是将一个 `unsigned long long` 除以 $(10^9 + 7)$ 时生成的汇编代码。

```nasm
;  input (rdi): x
; output (rax): x mod (m=1e9+7)
mov    rax, rdi
movabs rdx, -8543223828751151131  ; load magic constant into a register
mul    rdx                        ; perform multiplication
mov    rax, rdx
shr    rax, 29                    ; binary shift of the result
```

这项技术称为 *Barrett 约简*。之所以叫“约简”，是因为它主要用于取模。由下面的公式可知，一次除法、一次乘法和一次减法就能完成取模。

$$
r = x - \lfloor x / y \rfloor \cdot y
$$

这种方法需要做一些预计算，其中包括一次真正的除法。因此，只有需要多次除以同一个常数时，这样做才划算。

### 为什么可行

为什么这样的 $m$ 和 $s$ 一定存在，乍看并不清楚，更别说如何找到它们了。不过给定 $s$ 后，直觉告诉我们，为了让 $2^s$ 抵消，$m$ 应该尽量接近 $2^s/y$。自然有两个候选值，$\lfloor 2^s/y \rfloor$ 和 $\lceil 2^s/y \rceil$。第一种不行，因为代入

$$
\Bigl \lfloor \frac{x \cdot \lfloor 2^s/y \rfloor}{2^s} \Bigr \rfloor
$$

后，只要 $\frac{x}{y}$ 恰好是正整数且 $y$ 是大于 1 的奇数，结果就会严格小于真值。于是只剩下另一个选择，即 $m = \lceil 2^s/y \rceil$。现在来推导计算结果的上下界。

$$
  \lfloor x / y \rfloor
= \Bigl \lfloor \frac{x \cdot m}{2^s} \Bigr \rfloor
= \Bigl \lfloor \frac{x \cdot \lceil  2^s /y \rceil}{2^s} \Bigr \rfloor
$$

先求 $m$ 的界。

$$
2^s / y
\le
\lceil 2^s / y \rceil
<
2^s / y + 1
$$

再求整个表达式的界。

$$
x / y - 1
<
\Bigl \lfloor \frac{x \cdot \lceil  2^s /y \rceil}{2^s} \Bigr \rfloor
<
x / y + x / 2^s
$$

可以看到，结果落在一个长度为 $(1 + \frac{x}{2^s})$ 的区间里。如果对所有可能的 $x / y$，这个区间都恰好只含一个整数，算法就一定能给出正确答案。事实证明，只要把 $s$ 设得足够大，总能做到这一点。

最坏情况是什么？怎样选取 $x$ 和 $y$，才能让区间 $(x/y - 1, x/y + x / 2^s)$ 包含两个整数？整数比值显然不行，因为区间不含左端点，假设 $x/2^s < 1$，区间里就只有 $x/y$ 本身。真正的最坏情况出现在 $x/y$ 从下方尽可能逼近 $1$ 时。对于 $n$ 位整数，这就是用第二大的整数除以最大的整数。

$$
\begin{aligned}
    x = 2^n - 2
\\  y = 2^n - 1
\end{aligned}
$$

此时，下界为 $(\frac{2^n-2}{2^n-1} - 1)$，上界为 $(\frac{2^n-2}{2^n-1} + \frac{2^n-2}{2^s})$。左端点已经尽可能接近整数，而整个区间的长度也是所有可能值中第二大的。原文在这里给出的关键结论是，若 $s \ge n$，区间中唯一的整数就是 $1$，算法也就总会返回它。

### Lemire 约简

Barrett 约简稍显复杂，而且由于是间接求余，生成的指令序列也比较长。[2019 年](https://arxiv.org/pdf/1902.01961.pdf)出现了一种更简单的新方法，在某些情况下求余还更快。它暂时没有约定俗成的名字，这里就称它为 [Lemire](https://lemire.me/blog/) 约简。

核心思路如下。考虑把两个整数的比值写成浮点数。

$$
\frac{179}{6} = 11101.1101010101\ldots = 29\tfrac{5}{6} \approx 29.83
$$

怎样把它“拆开”，取出所需的部分呢？

- 要得到整数部分（29），只需向下取整，或者在小数点处截断。
- 要得到小数部分（⅚），只需取小数点之后的部分。
- 要得到余数（5），可以把小数部分乘以除数。

现在考虑 32 位整数，令 $s = 64$，再来看看先乘后移位的方案究竟做了什么。

$$
  \lfloor x / y \rfloor
= \Bigl \lfloor \frac{x \cdot m}{2^s} \Bigr \rfloor
= \Bigl \lfloor \frac{x \cdot \lceil  2^s /y \rceil}{2^s} \Bigr \rfloor
$$

实际上，这相当于把 $x$ 乘以一个浮点常数（$x \cdot m$），然后截断结果 $(\lfloor \frac{\cdot}{2^s} \rfloor)$。

如果改取低位会怎样？这对应的正是小数部分。把它乘回 $y$ 再截断，结果恰好就是余数。

$$
r = \Bigl \lfloor \frac{ (x \cdot \lceil  2^s /y \rceil \bmod 2^s) \cdot y }{2^s} \Bigr \rfloor
$$

这种方法之所以能精确求余，是因为整个过程可以看作连续做三次浮点乘法，总相对误差为 $O(\epsilon)$。由于 $\epsilon = O(\frac{1}{2^s})$ 且 $s = 2n$，误差始终小于一，因此能得到精确结果。

```c++
uint32_t y;

uint64_t m = uint64_t(-1) / y + 1; // ceil(2^64 / y)

uint32_t mod(uint32_t x) {
    uint64_t lowbits = m * x;
    return ((__uint128_t) lowbits * y) >> 64; 
}

uint32_t div(uint32_t x) {
    return ((__uint128_t) m * x) >> 64;
}
```

还可以只用一次乘法判断 $x$ 是否能被 $y$ 整除。依据是，除法余数为零，当且仅当小数部分（$m \cdot x$ 的低 64 位）不超过 $m$，否则乘回 $y$ 再右移 64 位后就会得到非零值。

```c++
bool is_divisible(uint32_t x) {
    return m * x < m;
}
```

这种方法唯一的缺点是做乘法时需要用到位宽为原来四倍的整数类型，其他约简方法只需两倍位宽。

通过仔细处理各个中间结果的高低两半，还可以实现两个 64 位数的取模。具体实现留给读者练习。

### 延伸阅读

想了解更通用的整数除法优化实现，可以看看 [libdivide](https://github.com/ridiculousfish/libdivide) 和 [GMP](https://gmplib.org/)。

《[Hacker's Delight](https://www.amazon.com/Hackers-Delight-2nd-Henry-Warren/dp/0321842685)》也值得一读，其中有整整一章专门讨论整数除法。
