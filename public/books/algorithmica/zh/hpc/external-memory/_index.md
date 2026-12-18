---
title: 外存
weight: 8
---

两个数相加要多久？`add` 是最常用的指令之一，执行它只需一个时钟周期。因此，只要数据已经装入寄存器，一个周期就够了。

但在一般情况下（`*c = *a + *b`），我们得先从内存中取出操作数。

```nasm
mov eax, DWORD PTR [rsi]
add eax, DWORD PTR [rdi]
mov DWORD PTR [rdx], eax
```

<!--

When you fetch anything from memory, the request goes through an incredibly complex system of address translation units and caching layers, and if the data wasn't in any of them, the request proceeds off-chip to either temporary (RAM) or persistent (HDD, SSD) memory. This causes the total latency to be influenced by many factors such as and even [which part of the chip it is physically located](https://randomascii.wordpress.com/2022/01/12/5-5-mm-in-1-25-nanoseconds/).

-->

每次从内存取数据，都得等上一段时间。请求会先经过一套复杂的地址转换单元和多级缓存，再到达数据最终的存储位置。这套机制既便于管理内存，又能缩短访问延迟。

因此，唯一正确的答案是“看情况”，主要看操作数存在哪里。

- 如果数据在主存（RAM）中，取出它大约需要 100 纳秒，相当于 200 个周期，写回还要再花 200 个周期。
- 如果最近访问过这些数据，它们很可能已经*缓存在本地*，取起来会快一些。具体有多快取决于上一次访问距今有多久。最慢的一级缓存可能需要约 50 个周期，最快的只需 4～5 个周期。
- 数据也可能存放在硬盘等*外存*上。这时访问一次约需 5 毫秒，足足有 $10^7$ 个周期！

存储性能之所以相差如此悬殊，是因为存储硬件和 CPU 芯片遵循的[硅器件微缩规律](/hpc/complexity/hardware)不同。存储技术仍在通过其他途径进步。50 年前，访存耗时与指令延迟还在同一数量级，如今访存速度已远远落后。

![](img/memory-vs-compute.png)

为了缓解这一瓶颈，现代存储系统越来越多地采用[层次结构](hierarchy)，上层以牺牲部分容量为代价来降低延迟。各层的性能指标可能相差几个数量级，涉及外存时尤其如此。因此，许多访存密集型算法都得优先优化 I/O 操作。

由此诞生了一种新的成本模型，称为*外存模型*。它只把块读写视为基本操作。其他操作只要涉及的数据都在容量有限的本地存储器中，成本就为零。这一模型催生了一个引人入胜的新领域，即本章要探讨的*外存算法*。

<!--

It becomes ever more important to optimize

Modern computers grow ever more powerful, but their memory systems can't quite pick up with the increase in computing power, because they don't follow the same [laws of silicon scaling](/hpc/complexity/hardware) as CPU chips do.

If a CPU core has a frequency of 3 GHz, it roughly means that it is capable of executing up to $3 \cdot 10^9$ operations per second, depending on what constitutes an "operation." This is the baseline: on modern architectures, it can be increased by techniques such as SIMD and instruction-level parallelism up to $10^{11}$ operations per second, if the computation allows it.

But for many algorithms, the CPU is not the bottleneck. Before trying to optimize performance above that baseline, we need to learn not to drop below it, and the number one reason for this is memory.

-->
