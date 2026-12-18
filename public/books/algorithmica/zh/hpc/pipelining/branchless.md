---
title: 无分支编程
weight: 3
published: true
---

[上一节](../branching)已经看到，CPU 难以准确预测的分支代价很高，因为一旦预测失败，为了重新取指，流水线可能要停顿很久。这一节讨论怎样从一开始就消除分支。

### 谓词化

继续前面的案例。创建一个随机数数组，求其中所有小于 50 的元素之和。

```c++
for (int i = 0; i < N; i++)
    a[i] = rand() % 100;

volatile int s;

for (int i = 0; i < N; i++)
    if (a[i] < 50)
        s += a[i];
```

目标是消除 `if` 语句产生的分支。可以试试下面的写法。

```c++
for (int i = 0; i < N; i++)
    s += (a[i] < 50) * a[i];
```

现在循环处理每个元素约需 7 个周期，原先约需 14 个周期。而且，把 `50` 换成其他阈值，性能也保持不变，说明性能已经与分支概率无关。

可等等……这里不应该还有个分支吗？`(a[i] < 50)` 翻译成汇编是什么样的？

汇编中没有布尔类型，也没有根据比较结果直接给出一或零的指令，不过可以间接算出来，写成 `(a[i] - 50) >> 31`。这个技巧利用了[整数的二进制表示](/hpc/arithmetic/integer)。具体来说，如果表达式 `a[i] - 50` 为负（意味着 `a[i] < 50`），结果的最高位就是一，可以右移把它提取出来。

```nasm
mov  ebx, eax   ; t = x
sub  ebx, 50    ; t -= 50
sar  ebx, 31    ; t >>= 31
imul  eax, ebx   ; x *= t
```

另一种更复杂的实现是把符号位转换为掩码，再用按位 `and` 代替乘法，即 `((a[i] - 50) >> 31 - 1) & a[i]`。由于 `imul` 比其他指令耗时，需要 3 个周期，这样可以让整段运算快一个周期。

```nasm
mov  ebx, eax   ; t = x
sub  ebx, 50    ; t -= 50
sar  ebx, 31    ; t >>= 31
; imul  eax, ebx ; x *= t
sub  ebx, 1     ; t -= 1 (causing underflow if t = 0)
and  eax, ebx   ; x &= t
```

注意，从编译器的角度看，严格说这项优化并不正确。对可表示的最小 50 个整数，即 $[-2^{31}, - 2^{31} + 49]$ 范围内的整数，下溢会让结果出错。我们知道所有数都在 0 到 100 之间，不会出这种问题，编译器可不知道。

不过编译器实际上另有选择。它没有用这个算术技巧，而是用了专门的 `cmov`（条件传送）指令，根据条件赋值（和跳转一样，用标志寄存器计算并检查条件）。

```nasm
mov     ebx, 0      ; cmov doesn't support immediate values, so we need a zero register
cmp     eax, 50
cmovge  eax, ebx    ; eax = (eax >= 50 ? eax : ebx=0)
```

因此，上面的代码实际上更接近下面这种使用三元运算符的写法。

```c++
for (int i = 0; i < N; i++)
    s += (a[i] < 50 ? a[i] : 0);
```

两种写法经编译器优化后都会生成以下汇编。

```nasm
    mov     eax, 0
    mov     ecx, -4000000
loop:
    mov     esi, dword ptr [rdx + a + 4000000]  ; load a[i]
    cmp     esi, 50
    cmovge  esi, eax                            ; esi = (esi >= 50 ? esi : eax=0)
    add     dword ptr [rsp + 12], esi           ; s += esi
    add     rdx, 4
    jnz     loop                                ; "iterate while rdx is not zero"
```

这种通用技巧称为*谓词化*，大致等价于下面这个代数技巧。

$$
x = c \cdot a + (1 - c) \cdot b
$$

这样就能消除分支，代价是*两边*都得求值，还得执行 `cmov` 本身。由于“>=”这边的求值没有开销，性能恰好等同于有分支版本中[条件总是成立的情况](../branching/#branch-prediction)。

### 什么时候值得用谓词化

谓词化消除了[控制冒险](../hazards)，却引入了数据冒险。流水线仍会停顿，但代价更小，只需等待 `cmov` 的结果，无须在预测失败时清空整条流水线。

不过，很多时候保留原来的分支代码反而更高效。当*两边都算*比*只算一边*多出的开销超过分支预测可能失败的代价时，就是如此。

在我们的例子中，分支预测准确率超过约 75% 时，有分支的代码就会胜出。

![](../img/branchy-vs-branchless.svg)

编译器常用 75% 这个经验阈值来判断要不要使用 `cmov`。遗憾的是，编译时通常不知道这个概率，因此需要用以下某种方式提供信息。

- 使用[性能分析引导的优化](/hpc/compilation/situational/#profile-guided-optimization)，让编译器自行决定是否使用谓词化。
- 用[概率属性](../branching#hinting-likeliness-of-branches)和[编译器专用内建函数](/hpc/compilation/situational)提示分支概率，例如 GCC 的 `__builtin_expect_with_probability` 和 Clang 的 `__builtin_unpredictable`。
- 用三元运算符或各种算术技巧改写有分支的代码。这就像程序员和编译器之间的一种默契，程序员既然这样写，多半是希望消除分支。

“正统”做法是使用分支提示，可惜编译器对它的支持还不够。等到编译器后端决定用 `cmov` 是否更划算时，[提示似乎已经丢失了](https://bugs.llvm.org/show_bug.cgi?id=40027)。这方面已经有了[一些进展](https://discourse.llvm.org/t/rfc-cmov-vs-branch-optimization/6040)，但目前还没有好办法强制编译器生成无分支代码，有时最靠谱的办法就是自己写一小段汇编。

<!--

因为这高度依赖具体架构。

在没有分支概率提示的情况下

虽然任何使用三元运算符的程序都有等价的 `if` 语句写法

这些代码看起来等价。我猜编译器不知道 `s + a[i]` 不会导致整数溢出。

（编译器无法做这个优化，因为严格来说它[无权这么做](/hpc/compilation/contracts)。即使 `y - x` 合法，`x - y` 仍可能上溢或下溢，导致未定义行为。虽然这样做完全正确，但我猜编译器就是不敢执行。）

这样的无分支计算技巧在各种并行算法中尤其重要。

`cmov` 版本不受分支概率影响。决定它能否胜出的分界点是 75%，这通常也是编译器采用的经验阈值。

这项优化合乎规范，不过我猜应用程序员和编译器工程师之间已经形成一种默契，写三元运算符大概就是在暗示这个分支很可能难以预测。

这类通用技巧称为*无分支*（*branch-free*）编程。谓词化是主要手段，但还有更复杂的办法。

-->

<!--

再看几个例子，就当练习。

```c++
int max(int a, int b) {
    return (a > b) * a + (a <= b) * b;
}
```

```c++
int max(int a, int b) {
    return (a > b ? a : b);
}
```


```c++
int abs(int a, int b) {
    return max(diff, -diff);
}
```

```c++
int abs(int a, int b) {
    int diff = a - b;
    return (diff < 0 ? -diff : diff);
}
```

```c++
int abs(int a) {
    return (a > 0 ? a : -a);
}
```

```c++
int abs(int a) {
    int mask = a >> 31;
    a ^= mask;
    a -= mask;
    return a;
}
```

-->

### 更大的例子

**字符串。** 把事情大幅简化一下，一个 `std::string` 由两部分组成，一个指针指向堆上某处以空字符结尾的 `char` 数组（也叫“C 字符串”），另一个整数记录字符串长度。

空字符串很常见，也是字符串的默认值。通常的处理办法是把指针设为 `nullptr`，把长度设为 `0`，然后在每个涉及字符串的过程开头检查指针是否为空或长度是否为零。

不过这需要一个额外的分支，代价不小（除非绝大多数字符串都为空或都非空）。要去掉检查和相应的分支，可以分配一个“空 C 字符串”，也就是在某处放一个零字节，再把所有空字符串都指向那里。这样一来，凡是涉及空字符串的操作都得读一次这个毫无用处的零字节，但仍比分支预测失败便宜得多。

**二分查找。** 标准二分查找[可以写成无分支形式](/hpc/data-structures/binary-search)，在放得进缓存的小数组上，速度约为有分支的 `std::lower_bound` 的 4 倍。

```c++
int lower_bound(int x) {
    int *base = t, len = n;
    while (len > 1) {
        int half = len / 2;
        base += (base[half - 1] < x) * half; // will be replaced with a "cmov"
        len -= half;
    }
    return *base;
}
```

除了更复杂，它还有个小缺点，可能需要更多次比较（固定为 $\lceil \log_2 n \rceil$ 次，原先可能是 $\lfloor \log_2 n \rfloor$ 次或 $\lceil \log_2 n \rceil$ 次），而且无法推测执行之后的内存读取（这相当于预取，所以数组非常大时它反而会输）。

一般来说，要让数据结构的操作不含分支，可以显式或隐式地对数据结构做*填充*，使操作的迭代次数固定。更复杂的例子见[这篇文章](/hpc/data-structures/binary-search)。

<!--

无分支实现唯一的缺点是可能需要更多次内存读取。

通常有两种办法做到这一点。

一般来说，可以通过“填充”让数据结构的大小或高度固定。

原则上没有什么实质性的原因妨碍编译器自行完成这件事，但遗憾的是，目前的情况就是如此。

-->

**数据并行编程。** 无分支编程对 [SIMD](/hpc/simd) 应用非常重要，因为 SIMD 本身就没有分支。

在数组求和的例子中，去掉累加器的 `volatile` 类型限定符，就能让编译器对循环做[向量化](/hpc/simd/auto-vectorization)。

```c++
/* volatile */ int s = 0;

for (int i = 0; i < N; i++)
    if (a[i] < 50)
        s += a[i];
```

现在每个元素约需 0.3 个周期，主要[受内存限制](/hpc/cpu-cache/bandwidth)。

对没有分支、迭代间也没有依赖的循环，编译器通常都能做向量化。稍稍偏离这些条件的某些情形也可以，例如[归约](/hpc/simd/reduction)，或只有一条不带 else 的 if 语句的简单循环。更复杂的代码向量化起来就很困难了，可能需要[掩码](/hpc/simd/masking)、[寄存器内重排](/hpc/simd/shuffling)等多种技术。

<!--

**二进制快速幂。** 不过，当它是常量时

如果可以小批量迭代，[自动向量化](/hpc/simd/autovectorization)能让速度提高到 13 倍。

-->
