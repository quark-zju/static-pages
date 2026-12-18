---
title: 位运算
weight: 7
draft: true
---

本文主要参考了 Sean Eron Anderson 的《[位运算技巧](https://graphics.stanford.edu/~seander/bithacks.html)》。我补充了一些方法，也删掉了一些如今已有硬件支持的技巧。其中大多数操作编译器已经能自动优化。

在支持 `cmov` 的架构上，许多技巧已经过时。

这里的内容也可以当作练习。

## 基本操作

`>>`

注意，算术右移时，负数在高位补 `1`，正数补 `0`。（不过，这是否可能由实现定义？）

在 C/C++ 中，对负数做左移或右移时要当心未定义行为。

`<<`

`rol` 指令执行“循环左移”。

`__builtin_popcount` 对应 `popcnt`，返回 x 中值为 1 的位数。

`__builtin_parity` 返回 x 的*奇偶校验值*（即 x 中值为 1 的位数对 2 取模的结果）。

这大概是为了[检错](https://en.wikipedia.org/wiki/Parity_bit)。

`__builtin_clrsb` 返回 x 开头冗余符号位的个数，也就是紧跟在最高位之后、连续与最高位相同的位数。0 和其他值都没有特殊情况。

`__builtin_ffs` 返回 x 中最低有效的 1 所在的位下标加一。若 x 为零，则返回零。

`__builtin_clz` 从最高位开始，返回 x 的前导零个数。若 x 为 0，结果未定义。

`__builtin_ctz` 从最低位开始，返回 x 的末尾零个数。若 x 为 0，结果未定义。

`ctz`, `clz` -> `__lg`

## 常用技巧

### 判断整数的符号

`(x < 0)` 或 `x >> 31`

### 判断两个整数是否同号

`x ^ z < 0`

### 求整数的绝对值

将符号位扩展成掩码，`int mask = x >> 31`。负数的掩码各位都是 `1`，正数则都是 `0`。

将原数与掩码异或，`x ^ mask`（根据符号决定是否逐位取反）。

从第 2 步的结果中减去掩码，`(x ^ mask) - mask`。

也可以用 `(v + mask) ^ mask`，倒过来做也能得到相同的结果。

### 取出最低位的 1

`x & -x`

### 清除整数最低位的 1

`x & (x - 1)`

### 判断是否为 2 的幂

`(x & (x - 1)) == 0`

注意，这个判定也会把 0 当成 2 的幂。

### 反转位序

Clang 提供了 `__builtin_bitreverse{8,16,32,64}`。

```c++
int reverseBits(int x)
{
	unsigned int s = sizeof(x) * 8;
	T mask = ~T(0);
	while ((s >>= 1) > 0)
	{
		mask ^= mask << s;
		x = ((x >> s) & mask) | ((x << s) & ~mask);
	}
	return x;
}
```

### 用异或交换两个数

这一招你大概听说过。

```c++
a ^= b;
b ^= a;
a ^= b;
```

底层实际交换数据时，用的是专门的 xchng 指令。

### 对 2 的幂取模

如果 `m = (1 << k)`，则 `x % m` 等价于 `x & (m - 1)`。

## 掩码

掩码操作。

### 暴力枚举

可以用递归（显然很慢），也可以写成无分支版本。

背包问题有一个复杂度为 $O(2^n)$ 的暴力解法。

```c++
int ans = 0;
for (int mask = 0; mask < (1 << n); mask++) {
    int s = 0;
    for (int i = 0; i < n; i++)
        if (mask >> i & 1)
            s += a[i];
    if (s <= C)
        ans = max(ans, s);
}
```

### 枚举所有子集的子集

```c++
for (int submask = mask; submask != 0; submask = (submask - 1) & mask) {
    // ...
}
```

结果是总共需要 $3^n$ 次。每次迭代中，每一位都有三种可能的状态，不在 $m$ 中、在其中但尚未进入 $s$ 中，同时在 $s$ 和 $m$ 中。一共有 $n$ 位，因此最多有 $3^n$ 种不同组合。
