---
title: 内存与 CPU 缓存
weight: 9
---

在[上一章](../external-memory)中，我们从理论角度研究了计算机的存储系统，用[外存模型](../external-memory/model)估算受访存速度制约的算法的性能。

对涉及机械硬盘和网络存储的计算来说，内存中数据的算术运算成本与外部 I/O 相比微不足道，因此外存模型相当准确。但到了靠近 CPU 的几级缓存，这两类操作的成本已在同一量级，外存模型就显得过于粗略了。

要对内存算法做更精细的优化，就得开始考虑 CPU 缓存系统的诸多细节。与其翻阅堆积如山的英特尔文档，在枯燥的规格表中查找理论极限，不如通过实验估算这些参数。我们将运行许多小型基准测试程序，模拟实际代码中常见的访存模式。


<!--

At this level, we can no longer simply ignore either all arithmetic or memory operations. To perform more fine-grained optimization of realistic programs, we need to know the cost of memory accesses on real systems and in real units — in cycles and nanoseconds — along with many other intricacies of the RAM and CPU cache system.

-->

### 实验环境

和之前一样，所有实验都在 Ryzen 7 4700U 上进行。这款 CPU 采用 Zen 2 架构，与缓存相关的主要规格如下。

- 8 个物理核心，不支持超线程，主频为 2 GHz，加速频率为 4.1 GHz（[实验中关闭加速](/hpc/profiling/noise)）；
- 256 KB 的 8 路组相联 L1 数据缓存，每核 32 KB；
- 4 MB 的 8 路组相联 L2 缓存，每核 512 KB；
- 8 MB 的 16 路组相联 L3 缓存，由 8 个核心[共享](sharing)；
- 16 GB（2 × 8 GB）DDR4 内存，频率为 2667 MHz。

你可以在 Linux 上运行 `dmidecode -t cache` 或 `lshw -class memory`，也可以在 Windows 上安装 [CPU-Z](https://en.wikipedia.org/wiki/CPU-Z)，与自己的硬件做个比较。[WikiChip](https://en.wikichip.org/wiki/amd/ryzen_7/4700u) 和 [7-CPU](https://www.7-cpu.com/cpu/Zen2.html) 上还有这款 CPU 的更多资料。这里得出的结论未必都适用于其他 CPU 平台。

<!--

Although the CPU can be clocked at 4.1GHz in boost mode, we will perform most experiments at 2GHz to reduce noise — so keep in mind that in realistic applications the numbers can be multiplied by 2.

-->

由于[防止编译器优化掉未使用的值](/hpc/profiling/noise/)颇费周折，为了便于讲解，文中的代码片段做了少许简化。想亲自复现实验，请参见[代码仓库](https://github.com/sslotin/amh-code/tree/main/cpu-cache)。

### 致谢

本章的灵感来自 Igor Ostrovsky 的《[处理器缓存效应图解](http://igoro.com/archive/gallery-of-processor-cache-effects/)》和 Ulrich Drepper 的《[每个程序员都该了解的内存知识](https://people.freebsd.org/~lstewart/articles/cpumemory.pdf)》，两篇都很适合搭配本章阅读。

<!--

### Recall: CPU Caches

If you jumped to this page straight from Google or just forgot what [we've been doing](../), here is a brief summary of how memory operations work in CPUs:

The last few points may be a bit hand-wavy, but don't worry: they will become clear as we go along with the experiments and demonstrate it all in action.

## Summary and Lessons Learned

Excluding TLB, our experiments suggest the following:

| Type | Size | Latency | Bandwidth |
|:-----|:-----|---------|-----------|
| L1   | 32K  | 2ns     | $\infty$  |
| L2   | 512K | 10ns    | 50G/s     |
| L3   | 4M   | 50ns    | 35G/s     |
| RAM  | GB   | 100ns   | 8G/s      |

There are more thorough [measurements for Zen 2](https://www.7-cpu.com/cpu/Zen2.html).

We can learn valuable lessons from our experiments. There are two types of memory-bound algorithms. Loops or data structures.

**Latency-constrained.** For the purpose of designing algorithms, a more important characteristic is the **bandwidth-latency product** which basically tells how many cache lines you can request while waiting for the first one without queueing up. It is around 5 or more on most systems. CPUs can detect simple patterns such as linear iteration forward or backward.

**Bandwidth-constrained.** We started the previous section with how it is not relevant which algorithm is used to determine cache eviction. In most practical cases, this is really the case.

But in some cases the specifics start to matter. In set-associative cache, there may be a problem when we are only working with data cells that all map to the same cache line. When is this the case? When we are considering memory locations that are all have the same remainder modulo some large power of two.

Unfortunately, this happens quite often, as we programmers love using powers of two for our algorithms and data structures.

Fortunately, this is easy to fix: just don't use powers of two. Not necessarily for the algorithm, but at least for the memory layout.

More fundamental [academic paper](https://www2.eecs.berkeley.edu/Pubs/TechRpts/1993/CSD-93-767.pdf) by Rafael Saavedra and Alan Smith.

-->
