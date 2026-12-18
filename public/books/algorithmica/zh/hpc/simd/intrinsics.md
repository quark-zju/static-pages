---
title: 内建函数与向量类型
aliases: [/hpc/simd/x86-simd]
weight: 1
---

使用 SIMD 最底层的办法是直接写汇编向量指令，它们的用法和对应的标量指令没什么不同。不过这里我们会用现代 C/C++ 编译器提供的*内建函数*来调用相应指令。

本节先介绍基本语法，本章余下部分将大量使用这些函数，做些真正有趣的事。

## 准备工作

要使用 x86 内建函数，得先做一点准备。

首先，确定硬件支持哪些扩展。在 Linux 上可以运行 `cat /proc/cpuinfo`，其他平台建议根据 CPU 型号到 [WikiChip](https://en.wikichip.org/wiki/WikiChip) 上查找。两种途径应该都能看到一个 `flags` 栏，列出支持的全部向量扩展的代号。

还有一条专用汇编指令 [CPUID](https://en.wikipedia.org/wiki/CPUID)，可以查询 CPU 的各种信息，包括是否支持某项向量扩展。它主要用于在运行时获取这些信息，免得为每种微架构单独分发一份二进制文件。返回的信息以特性掩码的形式紧密排列，编译器提供了内建方法来解读它。例如，

```c++
#include <iostream>
using namespace std;

int main() {
    cout << __builtin_cpu_supports("sse") << endl;
    cout << __builtin_cpu_supports("sse2") << endl;
    cout << __builtin_cpu_supports("avx") << endl;
    cout << __builtin_cpu_supports("avx2") << endl;
    cout << __builtin_cpu_supports("avx512f") << endl;

    return 0;
}
```

其次，需要包含一个头文件，里面要有我们需要的那部分内建函数。类似于 GCC 的 `<bits/stdc++.h>`，有个 `<x86intrin.h>` 头文件收录了所有这些函数，直接用它就好。

最后，还得[告诉编译器](/hpc/compilation/flags)目标 CPU 确实支持这些扩展。可以[像前面那样](../)写 `#pragma GCC target(...)`，也可以加上编译选项 `-march=...`。如果在同一台机器上编译和运行代码，用 `-march=native` 就能自动检测微架构。

后面的代码示例都默认以这几行开头。

```c++
#pragma GCC target("avx2")
#pragma GCC optimize("O3")

#include <x86intrin.h>
#include <bits/stdc++.h>

using namespace std;
```

本章重点介绍 AVX2 及更早的 SIMD 扩展，应该有 95% 的台式机和服务器支持这些扩展。基本原理同样适用于 AVX512、Arm Neon 和其他 SIMD 架构。

### SIMD 寄存器

各代 SIMD 扩展之间最显著的区别是支持的寄存器越来越宽。

- SSE（1999 年）增加了 16 个 128 位寄存器，名为 `xmm0` 到 `xmm15`。
- AVX（2011 年）增加了 16 个 256 位寄存器，名为 `ymm0` 到 `ymm15`。
- AVX512（2017 年）增加了[^mask] 16 个 512 位寄存器，名为 `zmm0` 到 `zmm15`。

[^mask]: AVX512 还增加了 8 个所谓的*掩码寄存器*，名为 `k0` 到 `k7`，用于对数据进行掩码操作和混合。这里不打算介绍它们，主要使用 AVX2 和更早的标准。

从命名方式，再考虑到 512 位已经占满一整条缓存行，你大概能猜到，x86 的设计者短期内没打算增加更宽的寄存器。

C/C++ 编译器实现了一些专门的*向量类型*，用来表示这些寄存器中存放的数据。

- 128 位的 `__m128`、`__m128d` 和 `__m128i`，分别对应单精度浮点数、双精度浮点数和各种整数数据。
- 256 位的 `__m256`、`__m256d`、`__m256i`。
- 512 位的 `__m512`、`__m512d`、`__m512i`。

寄存器本身可以容纳任何类型的数据，这些类型只用于类型检查。像转换其他类型一样，可以把向量变量转换成另一种向量类型，而且没有任何开销。

### SIMD 内建函数

*内建函数*就是操作这些向量数据类型的 C 风格函数，通常只是调用对应的汇编指令。

例如，下面这个循环用 AVX 内建函数把两个 64 位浮点数数组相加。

```c++
double a[100], b[100], c[100];

// iterate in blocks of 4,
// because that's how many doubles can fit into a 256-bit register
for (int i = 0; i < 100; i += 4) {
    // load two 256-bit segments into registers
    __m256d x = _mm256_loadu_pd(&a[i]);
    __m256d y = _mm256_loadu_pd(&b[i]);

    // add 4+4 64-bit numbers together
    __m256d z = _mm256_add_pd(x, y);

    // write the 256-bit result into memory, starting with c[i]
    _mm256_storeu_pd(&c[i], z);
}
```

使用 SIMD 的主要挑战是把数据整理成大小固定的连续块，方便加载到寄存器。上面的代码在一般情况下可能遇到一个问题，数组长度未必能被块大小整除。常见的解决办法有两种。

1. 允许循环“越过终点”，把最后不完整的一段也当作整块处理。为了避免读写不属于自己的内存区域引发段错误，需要把数组长度向上填充到块大小的整数倍（通常填入零之类的“中性”元素）。
2. 向量循环少做一轮，在末尾加一个小循环，用普通的标量操作处理余下的元素。

人喜欢第一种，因为更简单、代码更少。编译器喜欢第二种，因为它实在没有其他合规的选择。

### 指令参考

多数 SIMD 内建函数遵循类似 `_mm<size>_<action>_<type>` 的命名规则，对应一条名称相近的汇编指令。熟悉汇编命名习惯后，大多能看名知意，不过有些名字看起来真像猫从键盘上走过去踩出来的（谁来解释一下 [punpcklqdq](https://www.intel.com/content/www/us/en/docs/intrinsics-guide/index.html#ig_expand=3037,3009,4870,4870,4872,4875,833,879,874,849,848,6715,4845,6046,3853,288,6570,6527,6527,90,7307,6385,5993,2692,6946,6949,5456,6938,5456,1021,3007,514,518,4875,7253,7183,3892,5135,5260,5259,6385,3915,4027,3873,7401&techs=AVX,AVX2&text=punpcklqdq)？）。

再举几个例子，体会一下规律。

- `_mm_add_epi16`：把两个 128 位向量相加，每个向量由 16 位的*扩展打包整数*组成，说白了就是 `short`。
- `_mm256_acos_pd`：逐个计算 4 个*打包双精度浮点数*的 $\arccos$。
- `_mm256_broadcast_sd`：把内存中某处的一个 `double` 广播（复制）到结果向量的全部 4 个位置。
- `_mm256_ceil_pd`：把 4 个 `double` 分别向上取整。
- `_mm256_cmpeq_epi32`：把两组各 8 个打包的 `int` 逐对比较，返回一个掩码，相等元素对对应的位置全为一。
- `_mm256_blendv_ps`：根据掩码，从两个向量中逐个选取元素。

不难想象，各种组合能产生数量庞大的内建函数。此外，有些指令还带立即数，对应的内建函数要求传入编译期常量参数。例如，浮点比较指令就[有 32 种不同的修饰符](https://stackoverflow.com/questions/16988199/how-to-choose-avx-compare-predicate-variants)。

不知为何，有些操作与寄存器中数据的类型毫无关系，却只接受特定的向量类型（通常是 32 位浮点数）。要使用相应的内建函数，就只好先转过去再转回来。为简化本章示例，我们主要处理 AVX2 的 256 位寄存器里的 32 位整数（`epi32`）。

[英特尔内建函数指南](https://software.intel.com/sites/landingpage/IntrinsicsGuide/)是查阅 x86 SIMD 内建函数的好帮手。它按类别和扩展分组，提供说明、伪代码、对应的汇编指令，以及指令在英特尔各款微架构上的延迟和吞吐量。建议收藏这个页面。

如果知道某条指令存在，只想查它的名称或性能数据，英特尔的指南很方便。如果连有没有这条指令都不确定，这张[速查表](https://db.in.tum.de/~finis/x86%20intrinsics%20cheat%20sheet%20v1.0.pdf)可能更好用。

**指令选择。** 注意，编译器未必选用你指定的那条指令。类似于[前面讨论过的](/hpc/analyzing-performance/assembly)标量运算 `c = a + b`，向量加法也有融合指令。因此，编译器会[改写上面的代码](https://godbolt.org/z/dMz8E5Ye8)，每轮循环只用下面这样的 3 条指令，省去原先 2+1+1=4 条指令中的一条。

```nasm
vmovapd ymm1, YMMWORD PTR a[rax]
vaddpd  ymm0, ymm1, YMMWORD PTR b[rax]
vmovapd YMMWORD PTR c[rax], ymm0
```

极少数情况下，编译器插手反而会弄巧成拙，所以最好养成[检查汇编](/hpc/compilation/stages)的习惯，仔细看看生成的向量指令（通常以“v”开头）。

此外，有些内建函数为了使用方便，一次封装了一小串指令，典型的例子是[广播和提取](../moving#register-aliasing)。

<!--

例如，`extract` 系列内建函数用于从向量中取出单个元素，`_mm256_extract_epi32(x, 0)` 就会返回含 8 个整数的向量中的第一个元素。一般来说，在“普通”寄存器和 SIMD 寄存器之间传送数据相当慢（约 5 个周期）。

-->

### GCC 向量扩展

如果你觉得 C 内建函数的设计糟透了，有同感的人可不少。我花了几百个小时写 SIMD 代码、读英特尔内建函数指南，到现在还是记不住该敲 `_mm256` 还是 `__m256`。

内建函数不仅难用，移植和维护起来也很困难。写高质量软件时，谁也不想为每种 CPU 分别维护一套过程，最好用与架构无关的方式只实现一次。

有一天，GNU 项目的编译器工程师也这么想，于是设计出一种办法，让你能定义自己的向量类型。用起来更像数组，只是重载了某些运算符，让它们对应到相关指令。

在 GCC 中，可以这样定义一个向量，把 8 个整数打包进一个 256 位（32 字节）的寄存器。

```c++
typedef int v8si __attribute__ (( vector_size(32) ));
// type ^   ^ typename          size in bytes ^ 
```

遗憾的是，这不属于 C 或 C++ 标准，所以不同编译器使用的语法各不相同。

这里有条大致的命名惯例，把元素数量和类型写进类型名。例如上面定义的就是“由 8 个有符号整数组成的向量”。当然，喜欢什么名字都行，`vec`、`reg` 之类都可以。唯独别叫 `vector`，否则很容易和 `std::vector` 混淆。

使用这些类型的主要好处是，许多操作都能直接用普通的 C++ 运算符表达，省得去查相应的内建函数。

```c++
v4si a = {1, 2, 3, 5};
v4si b = {8, 13, 21, 34};

v4si c = a + b;

for (int i = 0; i < 4; i++)
    printf("%d\n", c[i]);

c *= 2; // multiply by scalar

for (int i = 0; i < 4; i++)
    printf("%d\n", c[i]);
```

用向量类型可以大幅简化先前用内建函数写的“a + b”循环。

```c++
typedef double v4d __attribute__ (( vector_size(32) ));
v4d a[100/4], b[100/4], c[100/4];

for (int i = 0; i < 100/4; i++)
    c[i] = a[i] + b[i];
```

可以看到，比起噩梦般的内建函数，向量扩展清爽得多。缺点是有些想做的操作根本没法用原生 C++ 结构表达，还是得靠内建函数。好在两者可以混用，因为向量类型与 `_mm` 类型之间能零开销地双向转换。

```c++
v8f x;
int mask = _mm256_movemask_ps((__m256) x)
```

各种语言还有许多第三方库，也能用来编写可移植的 SIMD 代码，往往比内建函数和编译器自带的向量类型都好用。C++ 中知名的例子包括 [Highway](https://github.com/google/highway)、[Expressive Vector Engine](https://github.com/jfalcou/eve)、[Vector Class Library](https://github.com/vectorclass/version2) 和 [xsimd](https://github.com/xtensor-stack/xsimd)。

推荐使用成熟的 SIMD 库，能大幅改善开发体验。不过，本书会尽量贴近硬件，主要直接使用内建函数，偶尔在条件允许时用向量扩展简化代码。
