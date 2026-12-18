---
title: 自动向量化与 SPMD
weight: 10
---

SIMD 并行最常用于*易并行*计算，也就是对数组的所有元素逐个应用某个函数，再把结果写到别处。这种情况下，甚至无须了解 SIMD 的工作原理，编译器完全有能力自行优化这类循环。你只需知道有这么一项优化，而且它通常能把速度提高到原来的 5 到 10 倍。

什么都不做，完全依赖自动向量化，其实是最常见的 SIMD 用法。事实上，考虑到简洁性和可维护性，很多时候甚至建议保留普通的标量代码。

不过，有些循环看起来很容易向量化，编译器却常常因为某些技术细节而没有优化。[和许多其他情况一样](/hpc/compilation/contracts)，程序员对问题的了解可能超出静态分析所能推断的范围，因此编译器可能需要程序员提供额外信息。

### 潜在问题

再看[一开始](../intrinsics/#simd-intrinsics)的“a + b”例子。

```c++
void sum(int *a, int *b, int *c, int n) {
    for (int i = 0; i < n; i++)
        c[i] = a[i] + b[i];
}
```

站在编译器的立场想一想，对这个循环做向量化可能出什么问题。

**数组大小。** 如果事先不知道数组大小，数组可能小到根本不值得向量化。即使足够大，也得额外检查循环末尾有没有剩余元素，好用标量操作处理它们，这就多出一个分支。

要消除这些运行时检查，可以用编译期常量指定数组大小，最好把数组长度向上填充到最接近的 SIMD 块大小的整数倍。

**内存别名。** 即使数组大小没问题，对这个循环做向量化也未必总是正确。例如，数组 `a` 和 `c` 可能重叠，起点只相差一个元素。谁知道呢，也许程序员就是想这样用卷积计算斐波那契数列。这时 SIMD 块中的数据会发生重叠，表现出来的行为也就不同于标量版本了。

如果编译器无法排除数组重叠的可能，就必须生成两套实现，一套向量化，一套“安全”，再插入运行时检查，在两者之间做选择。为了省去检查，可以加上 `__restrict__` 关键字，告诉编译器保证不存在内存别名。

```cpp
void add(int * __restrict__ a, const int * __restrict__ b, int n) {
    for (int i = 0; i < n; i++)
        a[i] += b[i];
}
```

另一种办法是使用 SIMD 专用的“忽略向量依赖”pragma 指令。这是告诉编译器各轮迭代之间没有依赖关系的通用方法。

```c++
#pragma GCC ivdep
for (int i = 0; i < n; i++)
    // ...
```

**对齐。** 编译器也不知道这些数组如何对齐，只能先处理数组开头的若干元素再进入向量化部分，或使用[未对齐的内存访问](../moving)，承受可能的性能损失。

为了帮助编译器排除这种特殊情况，可以对静态数组使用 `alignas` 说明符，并用 `std::assume_aligned` 函数标明指针已对齐。

**检查是否进行了向量化。** 无论哪种情况，都值得检查编译器是否按预期对循环做了向量化。可以[编译成汇编](/hpc/compilation/stages)，查找一组组以“v”开头的指令，也可以加上 `-fopt-info-vec-optimized` 编译选项，让编译器指出在哪里做了自动向量化、使用了多宽的 SIMD。把 `optimized` 换成 `missed` 或 `all`，还可能看到其他地方没能向量化的原因。

还有[许多其他办法](https://software.intel.com/sites/default/files/m/4/8/8/2/a/31848-CompilerAutovectorizationGuide.pdf)可以准确地向编译器表达意图。不过遇到特别复杂的情况，比如循环里有大量分支或函数调用，降低一个抽象层次、手动向量化反而更容易。

### SPMD

在自动向量化和手动使用 SIMD 内建函数之间，有个巧妙的折中方案，称为“单程序多数据”（SPMD）。在这种计算模型中，程序员写的看上去是普通的串行程序，硬件实际却会并行执行。  

编程体验基本相同，计算必须能按数据并行这一根本限制也依然存在。不过，无论使用哪种编译器、目标 CPU 采用哪种架构，SPMD 都能确保进行向量化。它还支持把计算自动分配到多个核心上并行执行，有时甚至能把计算交给其他类型的并行硬件。

一些现代语言（[Julia](https://docs.julialang.org/en/v1/base/base/#Base.SimdLoop.@simd)）、多处理接口（[OpenMP](https://www.openmp.org/spec-html/5.0/openmpsu42.html)）和专用编译器（英特尔的 [ISPC](https://ispc.github.io/)）都支持 SPMD。不过，SPMD 最成功的应用领域还是 GPU 编程，那里无论问题本身还是硬件，都具备大规模并行的条件。

我们会在第二部分更深入地介绍这种计算模型。

<!-- This approach is especially popular with [game developers](https://twitter.com/pbrubaker/status/1537041398037303296) because they need to support many platforms and have reliable performance, and also because it resembles the way graphics programming is done. -->
