---
title: 程序模拟
weight: 3
---

最后一种性能分析方法（准确地说是一类方法）借助专用工具*模拟*程序，分析按理会发生什么，从而无须实际运行程序来收集数据。

<!--

按模拟的计算环节划分，这类性能分析器又有许多子类。本节重点介绍*机器码分析器*。

最后一种方法（准确地说是一类方法）通过专用工具*模拟*程序，分析按理会发生什么，无须实际运行程序收集数据。这些工具大致分两类。

-->

根据模拟的计算环节，这类性能分析器又分许多子类。本文将重点关注[缓存](/hpc/cpu-cache)和[分支预测](/hpc/pipelining/branching)，使用的工具是 [Cachegrind](https://valgrind.org/docs/manual/cg-manual.html)。它是 [Valgrind](https://valgrind.org/) 中负责性能分析的组件，后者是检测内存泄漏和调试各类内存问题的老牌工具。

### 用 Cachegrind 分析性能

Cachegrind 的基本工作方式是检查二进制文件，找出“感兴趣”的指令，即读写内存、条件跳转和间接跳转指令，再用一段代码替换它们，通过软件数据结构模拟相应的硬件操作。因此它无须访问源码，可以直接处理编译好的程序。对任意程序都可以这样运行。

```bash
valgrind --tool=cachegrind --branch-sim=yes ./run
#       also simulate branch prediction ^   ^ any command, not necessarily one process
```

它会给涉及的全部二进制文件插桩，运行后输出一份类似 [perf stat](../events) 的摘要。

```
I   refs:      483,664,426
I1  misses:          1,858
LLi misses:          1,788
I1  miss rate:        0.00%
LLi miss rate:        0.00%

D   refs:      115,204,359  (88,016,970 rd   + 27,187,389 wr)
D1  misses:      9,722,664  ( 9,656,463 rd   +     66,201 wr)
LLd misses:         72,587  (     8,496 rd   +     64,091 wr)
D1  miss rate:         8.4% (      11.0%     +        0.2%  )
LLd miss rate:         0.1% (       0.0%     +        0.2%  )

LL refs:         9,724,522  ( 9,658,321 rd   +     66,201 wr)
LL misses:          74,375  (    10,284 rd   +     64,091 wr)
LL miss rate:          0.0% (       0.0%     +        0.2%  )

Branches:       90,575,071  (88,569,738 cond +  2,005,333 ind)
Mispredicts:    19,922,564  (19,921,919 cond +        645 ind)
Mispred rate:         22.0% (      22.5%     +        0.0%   )
```

我们给 Cachegrind 的示例代码和[上一节](../events)完全相同。先创建一个包含一百万个随机整数的数组，排序后在上面执行一百万次二分查找。Cachegrind 给出的数字与 perf 大体相同。区别在于[推测执行](/hpc/pipelining)让 perf 测得的内存读取次数和分支次数略微偏高。这些操作确实在硬件上发生过，所以硬件计数器会递增，但结果被丢弃，不影响实际性能，模拟时也就忽略了。

Cachegrind 只模拟一级缓存（数据缓存 `D1` 和指令缓存 `I1`）和末级缓存（统一缓存 `LL`），参数从系统中推断。不过这不会限制你，也可以通过命令行指定参数，例如用 `--LL=<size>,<associativity>,<line size>` 模拟 L2 缓存。

到目前为止，它好像只是拖慢了程序，并没有提供任何 `perf stat` 给不出的信息。要了解摘要之外的细节，可以查看它默认在当前目录下生成的性能分析文件 `cachegrind.out.<pid>`。文件本身可读，不过通常用 `cg_annotate` 命令查看。

```bash
cg_annotate cachegrind.out.4159404 --show=Dr,D1mr,DLmr,Bc,Bcm
#                                    ^ we are only interested in data reads and branches
```

最先显示的是运行时用到的参数，包括缓存系统的特征。

```
I1 cache:         32768 B, 64 B, 8-way associative
D1 cache:         32768 B, 64 B, 8-way associative
LL cache:         8388608 B, 64 B, direct-mapped
```

它没完全弄对 L3 缓存的情况。实际上 L3 并不统一（总共 8M，但单个核心只能看到 4M），而且是 16 路组相联的。暂且忽略这些差异。

接下来，它像 `perf report` 一样按函数输出摘要。

```
Dr         D1mr      DLmr Bc         Bcm         file:function
--------------------------------------------------------------------------------
19,951,476 8,985,458    3 41,902,938 11,005,530  ???:query()
24,832,125   585,982   65 24,712,356  7,689,480  ???:void std::__introsort_loop<...>
16,000,000        60    3  9,935,484    129,044  ???:random_r
18,000,000         2    1  6,000,000          1  ???:random
 4,690,248    61,999   17  5,690,241  1,081,230  ???:setup()
 2,000,000         0    0          0          0  ???:rand
```

可以看出，排序阶段有大量分支预测失败，二分查找阶段则同时出现大量 L1 缓存未命中和分支预测失败。用 perf 时我们没能得到这些信息，它只给出了整个程序的总数。

Cachegrind 另一个很棒的功能是逐行注释源码。为此，需要在编译时加入调试信息（`-g`），然后明确告诉 `cg_annotate` 要注释哪些源文件，或者直接传入 `--auto=yes`，让它注释所有能找到的源码（包括标准库源码）。

从源码到分析的完整流程如下。

```bash
g++ -O3 -g sort-and-search.cc -o run
valgrind --tool=cachegrind --branch-sim=yes --cachegrind-out-file=cachegrind.out ./run
cg_annotate cachegrind.out --auto=yes --show=Dr,D1mr,DLmr,Bc,Bcm
```

考虑到 glibc 的实现读起来有些费劲，为了便于讲解，这里把 `lower_bound` 换成自己写的二分查找。加上注释后的结果如下。

```c++
Dr         D1mr      DLmr Bc         Bcm       
         .         .    .          .         .  int binary_search(int x) {
         0         0    0          0         0      int l = 0, r = n - 1;
         0         0    0 20,951,468 1,031,609      while (l < r) {
         0         0    0          0         0          int m = (l + r) / 2;
19,951,468 8,991,917   63 19,951,468 9,973,904          if (a[m] >= x)
         .         .    .          .         .              r = m;
         .         .    .          .         .          else
         0         0    0          0         0              l = m + 1;
         .         .    .          .         .      }
         .         .    .          .         .      return l;
         .         .    .          .         .  }
```

遗憾的是，Cachegrind 只跟踪内存访问和分支。如果瓶颈另有原因，就需要借助[其他模拟工具](../mca)。
