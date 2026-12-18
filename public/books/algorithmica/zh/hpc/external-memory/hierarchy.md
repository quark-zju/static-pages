---
title: 存储层次结构
weight: 1
---

现代计算机的存储系统有鲜明的层次结构，由速度和容量各异的多级*缓存*组成。为了缩短延迟，*上层*通常保存*下层*访问最频繁的数据。每往上一层，速度通常就快一个数量级，代价是容量更小、价格更高，或两者兼有。

![](../img/hierarchy.png)

抽象来看，各种存储设备都可以看作容量为 $M$ 的模块，每次以固定的时间读或写一个大小为 $B$ 的块（而非逐字节读写！）。

从这个角度看，每类存储器都有几个重要特征。

- *总容量* $M$；
- *块大小* $B$；
- *延迟*，即取回一个字节需要多长时间；
- *带宽*，可能高于用块大小除以延迟得到的值，这意味着多次 I/O 操作的执行时间可以重叠；
- *摊销成本*，包括芯片价格、能耗、维护费用等。

下表粗略比较了 2021 年市面上常见的硬件。

| 类型 | $M$      | $B$ | 延迟 | 带宽 | 美元/GB/月[^pricing] |
|:-----|:---------|-----|---------|-----------|:------------------|
| L1   | 10K      | 64B | 2ns     | 80G/s     | -                 |
| L2   | 100K     | 64B | 5ns     | 40G/s     | -                 |
| L3   | 1M/core  | 64B | 20ns    | 20G/s     | -                 |
| RAM  | GBs      | 64B | 100ns   | 10G/s     | 1.5               |
| SSD  | TBs      | 4K  | 0.1ms   | 5G/s      | 0.17              |
| HDD  | TBs      | -   | 10ms    | 1G/s      | 0.04              |
| S3   | $\infty$ | -   | 150ms   | $\infty$  | 0.02[^S3]         |

实际上，每种存储器都有许多值得注意的细节。下面逐一介绍。

[^pricing]: 价格数据来自 [Google 云平台](https://cloud.google.com/products/calculator?skip_cache=true)。
[^S3]: 云存储通常分为[多个档次](https://aws.amazon.com/s3/storage-classes/)，访问数据的频率越低，可选的存储方案就越便宜。

### 易失性存储器

从寄存器到 RAM 都属于*易失性存储器*，因为遇到断电等意外情况时，数据就会丢失。这类存储器速度很快，适合在计算机通电期间存放临时数据。

按速度从快到慢排列如下。

- **CPU 寄存器**也可以看作一种存储器。CPU 用这些访问耗时可视为零的存储单元保存所有中间值。寄存器数量有限（例如，通用寄存器可能只有 16 个），有时为了提高性能，得把它们全用上。
- **CPU 缓存**。现代 CPU 有多级缓存，包括 L1、L2，通常还有 L3，少数甚至有 L4。最末一级由各核心共享，容量通常随核心数成比例增长（例如，10 核 CPU 的 L3 缓存应在 10 MB 左右）。
- **随机存取存储器（RAM）**是从上往下第一种容量可大幅扩展的存储器。如今在公有云上就能租到配备半 TB 内存的机器。程序运行时用到的大部分数据通常都放在这里。

CPU 缓存系统中有一个重要概念叫作*缓存行*，它是 CPU 与 RAM 之间传输数据的基本单位。在大多数架构上，缓存行大小为 64 字节，也就是说，整个主存被划分为许多 64 字节的块。每当你请求读写一个字节时，不管用不用得上，同一缓存行里另外 63 个字节也会一并取来。

CPU 根据各缓存行最近一次访问的时间自动管理缓存。访问某个缓存行时，其内容会进入最靠近核心的一级缓存。如果没能及时再次访问，它就会逐渐被逐出，移向编号更大的各级缓存。程序员无法显式控制这一过程，但其工作细节值得深入研究。我们将在[下一章](/hpc/cpu-cache)展开讨论。

<!--

Caching is done not with a separate chip, but is embedded in the CPU itself. There are also multi-socket systems that support installing multiple CPUs in the motherboard. In this case, they have separate caching systems, and more over, each socket often becomes *local* to a certain part of the main memory and thus has increased latency (~100ns) for accessing locations outside of it. Such architectures are called NUMA ("Non-Uniform Memory Access") and used as a way to increase the total amount of RAM. We will not consider them for now, but they will become important in the context of parallel computing.

There are other caches inside CPUs that are used for something other than data. Instructions are fetched from memory roughly the same way that the data is fetched, so it is important not to wait for the instructions to load. For this reason, CPUs also have *instruction cache*, which, as the name suggests, is used for caching instructions that are read from the main memory. Its size and performance are about the same as for the L1 cache, and since it is not large, it makes sense to make binaries small in size so that the CPU does not "starve" from not being to fetch instructions in time.

-->

### 非易失性存储器

CPU 缓存和 RAM 的存储单元只容纳少量电子（电荷会逐渐泄漏，需要定期刷新），而*非易失性存储器*的存储单元会储存数百个电子。这样即便断电，数据也能长期保存，代价是性能和耐用性有所下降，因为电子越多，与硅原子碰撞的机会也越多。

<!-- error correction -->

持久保存数据的方法有很多。从程序员的角度看，主要有以下几类。

- **固态硬盘（SSD）**。延迟较低，约为 0.1 毫秒（$10^5$ 纳秒），但价格较高。每个存储单元的写入次数都有上限，因而硬盘寿命有限，进一步抬高了使用成本。固态硬盘体积小，没有活动部件，移动设备和大多数笔记本电脑都采用它。
- **机械硬盘（HDD）**很特别，里面真的有[旋转的盘片](https://www.youtube.com/watch?v=3owqvmMf6No&feature=emb_title)，还配有读写磁头。要读取某个位置的数据，既要等盘片转到合适的角度，又要把磁头精确地移到目标位置。这带来一种奇特的现象，随机读取一个字节的时间可能足够顺序读完接下来的 1 MB 数据，通常都在毫秒量级。除了散热系统，机械硬盘是计算机中唯一有机械运动部件的设备，因此故障较为常见（数据中心机械硬盘的平均寿命约为 3 年）。
- **网络附加存储**，即把数据存放在联网的其他设备上。主要有两种形式。一种是网络文件系统（NFS），这种协议允许通过网络挂载另一台计算机的文件系统。另一种是通过 API 访问的分布式存储系统，其中最著名的是 [Amazon S3](https://aws.amazon.com/s3/)。这类系统背后是公有云中一批针对存储优化的机器，内部通常采用廉价机械硬盘或[更少见的存储介质](https://aws.amazon.com/storagegateway/vtl/)。同一数据中心内的 NFS 有时甚至比机械硬盘还快，而公有云对象存储的延迟一般为 50～100 毫秒。为提高可用性，这类系统通常将数据分散存放在大量节点上，并保留多个副本。

由于固态硬盘和机械硬盘明显慢于 RAM，通常把这一级及以下的所有存储器统称为*外存*。

与 CPU 缓存不同，外存可以显式控制。这在许多场合都很有用，但大多数程序员只想略去这些细节，把外存当作主存的扩展。操作系统可以借助[虚拟内存](../virtual)实现这一点。
