---
title: 编程语言
aliases:
  - /hpc/analyzing-performance
weight: 2
published: true
---

既然读到了这本书，想必你在学习计算机科学的路上，也曾有那么一刻，第一次开始在意自己写的代码效率如何。

对我来说，那是在高中。我发现做网站、写些*有用的*程序并不能帮我考上大学，于是一头扎进了精彩纷呈的算法竞赛世界。我的编程水平还算不错，尤其按高中生的标准来看，但此前从没认真想过自己写的代码跑起来要花多长时间。突然间，这件事变得要紧了，每道题都有严格的时间限制。我开始数操作次数。一秒钟到底能做多少次操作？

那时我对计算机体系结构了解不多，答不上来。不过我也不需要准确答案，有条经验法则就够了。当时我是这么想的：“2～3 GHz 就是每秒执行二三十亿条指令。写个处理数组元素的简单循环，还得给循环计数器加一、检查结束条件、按下标访问数组什么的，所以每条真正干活的指令，再给它留出三五条指令的余量吧。”最后我估了个 $5 \cdot 10^8$。上面这些说法没有一句是准确的，但数一数算法要做多少次操作，再除以这个数，对我当时的用途来说倒是个好办法。

真正的答案当然复杂得多，很大程度上取决于你说的“操作”是哪一种。[指针追逐](/hpc/cpu-cache/latency)等操作每秒可能只有 $10^7$ 次，而用 [SIMD 加速](/hpc/simd)的线性代数运算每秒可达 $10^{11}$ 次。为了展示这些惊人的差异，我们将比较用不同语言实现的矩阵乘法，深入了解计算机是怎样执行这些程序的。

<!--

Because of this logic, and also because of the [computation model](../) postulated in CS 101, many programmers have a misconception that computers can execute a certain number of "operations" per second, and that using different programming languages has some sort of [multiplier effect](https://benchmarksgame-team.pages.debian.net/benchmarksgame/index.html) on that number:

- "you can execute about $5 \cdot 10^8$ operations per second on this machine,"
- "C is 2 times faster than Java,"
- "Python is 100x slower than C++."

-->

## 语言的分类

<!--

Processors can be thought of as *state machines*. They keep their *state* in several fixed-length *registers*, one of which, the instruction pointer, indicates a memory location of the next instruction to be read and executed. This instruction somehow modifies the registers and moves the instruction pointer to the next instruction to be executed, and so on.

These instructions — called *machine code* — are binary encoded, quirky and very difficult to work with, so no sane person writes them directly nowadays. Instead, we use higher-level programming languages and employ alternative means to feed instructions to the processor.

-->

在最底层，计算机执行的是*机器码*，由控制 CPU 的二进制编码*指令*组成。这些指令因机器而异，有不少古怪的规矩，用起来十分费脑。因此，人们发明计算机后最先做的几件事之一就是创造*编程语言*，把计算机运行中的一些细节抽象掉，简化编程过程。

编程语言本质上只是一个接口。用它写出的程序是一种更友好的高层表示，最终仍要转化成机器码才能在 CPU 上执行。实现这种转换有几种不同的途径。

- 从程序员的角度看，语言分两类。*编译型*语言在执行前预先处理程序，*解释型*语言则在运行时借助另一个称为*解释器*的程序来执行。
- 从计算机的角度看，语言也分两类。*原生*语言直接执行机器码，*托管*语言则依赖某种*运行时系统*来执行。

既然在解释器里运行机器码没什么意义，两种分类合起来就有三类语言。

- 解释型语言，例如 Python、JavaScript 和 Ruby。
- 带运行时系统的编译型语言，例如 Java、C# 和 Erlang（以及运行在它们各自虚拟机上的 Scala、F# 和 Elixir 等语言）。
- 编译成原生代码的语言，例如 C、Go 和 Rust。

执行计算机程序没有唯一“正确”的方式，各种做法各有利弊。解释器和虚拟机带来了灵活性，让语言能提供动态类型、运行时修改代码、自动内存管理等方便的高级功能，但也难免要在性能上做些取舍。接下来就谈谈这些取舍。

### 解释型语言

下面是用纯 Python 直接按定义实现的 $1024 \times 1024$ 矩阵乘法。

```python
import time
import random

n = 1024

a = [[random.random()
      for row in range(n)]
      for col in range(n)]

b = [[random.random()
      for row in range(n)]
      for col in range(n)]

c = [[0
      for row in range(n)]
      for col in range(n)]

start = time.time()

for i in range(n):
    for j in range(n):
        for k in range(n):
            c[i][j] += a[i][k] * b[k][j]

duration = time.time() - start
print(duration)
```

这段代码跑了 630 秒，足足十多分钟！

这个数字意味着什么？运行代码的 CPU 主频为 1.4 GHz，即每秒经历 $1.4 \cdot 10^9$ 个周期。整个计算过程总计用了将近 $10^{15}$ 个周期，最内层循环每次乘法约需 880 个周期。

想想 Python 为了弄明白程序员的意图要做哪些事，这个结果就不奇怪了。

- 解析表达式 `c[i][j] += a[i][k] * b[k][j]`；
- 弄清楚 `a`、`b` 和 `c` 分别是什么，在一张带有类型信息的专用哈希表中查找这些名字；
- 发现 `a` 是个列表，取得它的 `[]` 运算符，取出指向 `a[i]` 的指针，发现它也是个列表，再取一次 `[]` 运算符，得到指向 `a[i][k]` 的指针，最后取出元素本身；
- 查询元素的类型，发现是 `float`，再取出实现 `*` 运算符的方法；
- 对 `b` 和 `c` 做同样的事，最后把结果累加到 `c[i][j]` 上。

诚然，Python 等常用语言的解释器都经过了充分优化，反复执行同一段代码时可以跳过部分步骤。但语言设计本身仍带来了一些无法避免的可观开销。如果去掉这些类型检查和指针追逐，能不能让每次乘法的周期数接近 1，或者说接近原生乘法实际的“成本”呢？

### 托管语言

同样的矩阵乘法，换成 Java 来写。

```java
import java.util.Random;

public class Matmul {
    static int n = 1024;
    static double[][] a = new double[n][n];
    static double[][] b = new double[n][n];
    static double[][] c = new double[n][n];

    public static void main(String[] args) {
        Random rand = new Random();

        for (int i = 0; i < n; i++) {
            for (int j = 0; j < n; j++) {
                a[i][j] = rand.nextDouble();
                b[i][j] = rand.nextDouble();
                c[i][j] = 0;
            }
        }

        long start = System.nanoTime();

        for (int i = 0; i < n; i++)
            for (int j = 0; j < n; j++)
                for (int k = 0; k < n; k++)
                    c[i][j] += a[i][k] * b[k][j];
                
        double diff = (System.nanoTime() - start) * 1e-9;
        System.out.println(diff);
    }
}
```

现在只需 10 秒，每次乘法大约花 13 个 CPU 周期，速度是 Python 的 63 倍。考虑到读取内存中 `b` 的元素时无法顺序访问，这个运行时间大体符合预期。

Java 是*编译型*语言，但通常不直接编译成*原生*代码。程序先编译成*字节码*，再由 Java 虚拟机（JVM）解释执行。为了提高性能，最内层的 `for` 循环等频繁执行的代码会在运行时被编译成机器码，之后执行起来几乎没有额外开销。这项技术称为*即时编译*。

即时编译（JIT）是语言实现提供的功能，语言本身并不规定必须这样做。Python 也有一个支持即时编译的实现，叫作 [PyPy](https://www.pypy.org/)。上面的 Python 代码一行都不用改，交给它执行只需约 12 秒。

### 编译型语言

现在轮到 C 了。

```cpp
#include <stdlib.h>
#include <stdio.h>
#include <time.h>

#define n 1024
double a[n][n], b[n][n], c[n][n];

int main() {
    for (int i = 0; i < n; i++) {
        for (int j = 0; j < n; j++) {
            a[i][j] = (double) rand() / RAND_MAX;
            b[i][j] = (double) rand() / RAND_MAX;
        }
    }

    clock_t start = clock();

    for (int i = 0; i < n; i++)
        for (int j = 0; j < n; j++)
            for (int k = 0; k < n; k++)
                c[i][j] += a[i][k] * b[k][j];

    float seconds = (float) (clock() - start) / CLOCKS_PER_SEC;
    printf("%.4f\n", seconds);
    
    return 0;
}
```

用 `gcc -O3` 编译，运行需要 9 秒。

这个进步看起来不大。比 Java 和 PyPy 快的那 1～3 秒，完全可以用即时编译额外花费的时间来解释。不过，我们还没发挥 C 编译器生态的强大优势。加上 `-march=native` 和 `-ffast-math` 两个选项，耗时一下就降到了 0.6 秒！

这里，我们把运行程序的 CPU 的确切型号[告诉了编译器](/hpc/compilation/flags/)（`-march=native`），又允许它自由调整[浮点计算](/hpc/arithmetic/float)的顺序（`-ffast-math`）。编译器抓住这个机会，利用[向量化](/hpc/simd)实现了上述加速。

不大改源代码，靠调优 PyPy 和 Java 的即时编译器来达到同样的性能，也并非不可能。只不过对于直接编译成原生代码的语言，这件事显然更容易。

### BLAS

最后，来看看经过专家优化的实现能做到什么程度。我们要测试的是一个广泛使用的高性能线性代数库 [OpenBLAS](https://www.openblas.net/)。最简单的使用方法是回到 Python，直接通过 `numpy` 调用它。

```python
import time
import numpy as np

n = 1024

a = np.random.rand(n, n)
b = np.random.rand(n, n)

start = time.time()

c = np.dot(a, b)

duration = time.time() - start
print(duration)
```

现在只需约 0.12 秒，速度约为自动向量化的 C 版本的 5 倍，最初那个 Python 版本的 5250 倍！

如此惊人的提升并不常见。现在要把其中的原理讲清楚，时机还不成熟。OpenBLAS 中的稠密矩阵乘法通常要为*每一种*架构单独编写约 [5000 行手写汇编](https://github.com/xianyi/OpenBLAS/blob/develop/kernel/x86_64/dgemm_kernel_16x2_haswell.S)。在后面的章节中，我们会逐一介绍相关技巧，然后[回到这个例子](/hpc/algorithms/matmul)，用不到 40 行 C 代码，写出我们自己的、性能达到 BLAS 水准的实现。

### 小结

这里最重要的一课是，使用能编译成原生代码的底层语言，未必就能得到高性能，却能让你*掌控*性能。

除了把性能简单地理解成“每秒能做 N 次操作”，许多程序员还有一个误解，以为换一种编程语言就相当于给这个数字乘上某个系数。按这种思路来[比较语言](https://benchmarksgame-team.pages.debian.net/benchmarksgame/index.html)的性能意义不大。编程语言本质上是工具，用对性能的*一部分*控制权换取方便的抽象。无论执行环境如何，能否利用好硬件提供的机会，主要还是取决于程序员。
