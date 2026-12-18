---
title: 现代硬件上的算法
menuTitle: HPC
weight: 5
#authors:
#- Sergey Slotin
#created: "Feb 2021"
#date: 2021-09-16
noToc: true
---
这是 [Sergey Slotin](http://sereja.me/) 正在撰写的一本高性能计算教材，书名叫《现代硬件上的算法》。

这本书写给性能工程师、研究算法实际表现的研究人员，也写给刚上完高阶算法课的计算机专业本科生。如果你想让程序跑得更快，又觉得把复杂度从 $O(n \log n)$ 降到 $O(n \log \log n)$ 还不够实用，这本书就是为你写的。

全书资料都[托管在 GitHub 上](https://github.com/algorithmica-org/algorithmica)，代码另放在[独立仓库](https://github.com/sslotin/scmm-code)。虽然这本书由我独自撰写，但非常欢迎大家参与改进、提出意见。

### 常见问题

**发现错误或错别字怎么办？** 无论在哪一页发现问题，都可以用下面几种方式帮忙，越靠前越好。

- 直接动手修改。点击页面右上角的铅笔图标，就能打开 [Prose](https://prose.io/) 编辑器。习惯用 GitHub 的读者也可以直接在那里改，源码链接同样在右上角。
- 在 GitHub 上[提一个 issue](https://github.com/algorithmica-org/algorithmica/issues)。
- 直接[告诉我](http://sereja.me/)。

也可以在其他网站讨论本书的帖子下留言。[Hacker News](https://news.ycombinator.com/from?site=algorithmica.org)、[Codeforces](https://codeforces.com/profile/sslotin) 和 [Twitter](https://twitter.com/sergey_slotin) 上提到我的讨论，我大多都会看。

**什么时候出版？** 全书分为几部分，我打算依次写完，每写完一部分就好好歇一阵。截至 2022 年 3 月，第一部分《性能工程》已完成约 75%，希望到当年夏天能超过 95%。

对这样一本开源书来说，所谓“出版”，大致就是做完下面这些事。

- 写完所有必不可少的章节，补齐标了 TODO 的内容。
- 基本敲定目录，案例分析除外。
- 最后再从头到尾仔细润色一遍（希望能请到专业编辑，我至今还没弄明白英语里逗号到底该怎么用）。
- 自己绘制插图（现在用的图里有不少是我从别处偷来的）。
- 制作适合打印的 PDF，想好怎么发行最合适。

之后我主要会修正错误，再根据技术变迁和算法进展做些小改动。电子书和纸质书很可能让读者自己定价。无论如何，网页版都会一直免费开放全文。

**能预购或资助这本书吗？** 很遗憾，受国籍和出生地所限，目前还不行。我得先找到一种办法，既符合国际制裁规定，又不会给[这场战争](https://en.wikipedia.org/wiki/2022_Russian_invasion_of_Ukraine)提供资金，还能让我免于因逃税而坐牢。

所以别费心了。想支持这本书的话，帮忙分享一下、改改错别字就足够了。

**有翻译计划吗？** 网站有专门创建和管理译本的功能。已经有热心读者联系我，愿意把书译成意大利语和中文。我自己也会把至少一部分译成我的母语俄语。

不过，书稿还在不断变化，最好等第一部分写完再动手。话虽如此，我非常欢迎大家挑文章翻译，发在自己的博客上。记得把链接发给我，等正式组织翻译时，我们就可以把译文合并进来。

**能把俄文版也“翻译”过来吗？** [俄文站](https://ru.algorithmica.org/cs/)上的文章大多讲计算机科学中的经典算法，很少谈渐近复杂度之外还能怎样提速，也就谈不上深入的性能工程了。这些内容大多已有英文资料，比如风格相近的 [cp-algorithms.com](https://cp-algorithms.com/)。

**大学里该怎么教性能工程？** 我写这本书的一个心愿，是改变大学里计算机科学课的教法。说得再具体些，是想改变算法设计课的教法。容我展开讲讲。

大多数计算机课程都以两本影响深远的教材为基础。两本当然都是杰作，可[一本](https://en.wikipedia.org/wiki/The_Art_of_Computer_Programming)已有五十年历史，[另一本](https://en.wikipedia.org/wiki/Introduction_to_Algorithms)也有三十年了。这期间，[计算机早已大变样](/hpc/complexity/hardware)。如今决定性能的因素远不止渐近复杂度。为实际应用设计算法时，面对两种方案，一种能更充分地利用硬件提供的各种并行能力，另一种在输入规模大到天文数字时理论上能少做几次运算，你往往会选前者。

可大多数大学的计算机课程完全忽略了这种变化。也有些好课在努力弥补这一缺憾，比如麻省理工学院的[软件系统性能工程](https://ocw.mit.edu/courses/electrical-engineering-and-computer-science/6-172-performance-engineering-of-software-systems-fall-2018/)、阿尔托大学的[并行计算机编程](https://ppc.cs.aalto.fi/)，以及校外的课程，如 Denis Bakhvalov 的 [Performance Ninja](https://github.com/dendibakh/perf-ninja)。但大多数计算机专业毕业生对现代硬件的认识还停留在上世纪九十年代。

我真正希望的是，学生学完算法导论，接下来就能学性能工程。为此，很重要的一步就是写出第一本系统讲解这门课的教材。这也是我赶着在夏天写完的原因，好让大学下学年就能用上。可开一门新课还需要安排得当的教学大纲、授课平台、讲义、实验作业……所以写完主体部分后，我还会花一段时间开发性能工程的*教学*材料和工具。也期待和有同样想法的人一起把这件事做成。

### 第一部分　性能工程

这一部分介绍计算机体系结构基础和单线程算法优化。

我们会逐一探讨缓存、SIMD、流水线等 CPU 优化的核心主题，先看简短的 C++ 示例，再深入分析几个大型案例。在这些案例中，我们通常都能让某个 STL 算法或数据结构快上一大截。

暂定目录如下。

```
0. Preface
1. Complexity Models
 1.1. Modern Hardware
 1.2. Programming Languages
 1.3. Models of Computation
 1.4. When to Optimize
2. Computer Architecture
 1.1. Instruction Set Architectures
 1.2. Assembly Language
 1.3. Loops and Conditionals
 1.4. Functions and Recursion
 1.5. Indirect Branching
 1.6. Machine Code Layout
 1.7. System Calls
 1.8. Virtualization
3. Instruction-Level Parallelism
 3.1. Pipeline Hazards
 3.2. The Cost of Branching
 3.3. Branchless Programming
 3.4. Instruction Tables
 3.5. Instruction Scheduling
 3.6. Throughput Computing
 3.7. Theoretical Performance Limits
4. Compilation
 4.1. Stages of Compilation
 4.2. Flags and Targets
 4.3. Situational Optimizations
 4.4. Contract Programming
 4.5. Non-Zero-Cost Abstractions
 4.6. Compile-Time Computation
 4.7. Arithmetic Optimizations
 4.8. What Compilers Can and Can't Do
5. Profiling
 5.1. Instrumentation
 5.2. Statistical Profiling
 5.3. Program Simulation
 5.4. Machine Code Analyzers
 5.5. Benchmarking
 5.6. Getting Accurate Results
6. Arithmetic
 6.1. Floating-Point Numbers
 6.2. Interval Arithmetic
 6.3. Newton's Method
 6.4. Fast Inverse Square Root
 6.5. Integers
 6.6. Integer Division
 6.7. Bit Manipulation
(6.8. Data Compression)
7. Number Theory
 7.1. Modular Inverse
 7.2. Montgomery Multiplication
(7.3. Finite Fields)
(7.4. Error Correction)
 7.5. Cryptography
 7.6. Hashing
 7.7. Random Number Generation
8. External Memory
 8.1. Memory Hierarchy
 8.2. Virtual Memory
 8.3. External Memory Model
 8.4. External Sorting
 8.5. List Ranking
 8.6. Eviction Policies
 8.7. Cache-Oblivious Algorithms
 8.8. Spacial and Temporal Locality
(8.9. B-Trees)
(8.10. Sublinear Algorithms)
(9.13. Memory Management)
9. RAM & CPU Caches
 9.1. Memory Bandwidth
 9.2. Memory Latency
 9.3. Cache Lines
 9.4. Memory Sharing
 9.5. Memory-Level Parallelism
 9.6. Prefetching
 9.7. Alignment and Packing
 9.8. Pointer Alternatives
 9.9. Cache Associativity
 9.10. Memory Paging
 9.11. AoS and SoA
10. SIMD Parallelism
 10.1. Intrinsics and Vector Types
 10.2. Moving Data
 10.3. Reductions
 10.4. Masking and Blending
 10.5. In-Register Shuffles
 10.6. Auto-Vectorization and SPMD
11. Algorithm Case Studies
 11.1. Binary GCD
(11.2. Prime Number Sieves)
 11.3. Integer Factorization
 11.4. Logistic Regression
 11.5. Big Integers & Karatsuba Algorithm
 11.6. Fast Fourier Transform
 11.7. Number-Theoretic Transform
 11.8. Argmin with SIMD
 11.9. Prefix Sum with SIMD
 11.10. Reading Decimal Integers
 11.11. Writing Decimal Integers
(11.12. Reading and Writing Floats)
(11.13. String Searching)
 11.14. Sorting
 11.15. Matrix Multiplication
12. Data Structure Case Studies
 12.1. Binary Search
 12.2. Static B-Trees
(12.3. Search Trees)
 12.4. Segment Trees
(12.5. Tries)
(12.6. Range Minimum Query)
 12.7. Hash Tables
(12.8. Bitmaps)
(12.9. Probabilistic Filters)
```

来看看我们能把哪些有趣的算法提速。下面的倍数都表示优化后的速度是基准实现的多少倍。

- 最大公约数为 `std::gcd` 的 2 倍
- 二分查找为 `std::lower_bound` 的 8～15 倍
- 线段树为树状数组的 5～10 倍
- 哈希表为 `std::unordered_map` 的 5 倍
- 统计置位数为反复调用 `popcnt` 的 2 倍
- 解析一串整数为 `scanf` 的 35 倍
- 排序为 `std::sort` 的多少倍？待定
- 求和为 `std::accumulate` 的 2 倍
- 前缀和为朴素实现的 2～3 倍
- 找最小值下标为朴素实现的 10 倍
- 数组查找为 `std::find` 的 10 倍
- 搜索树为 `std::set` 的 15 倍
- 矩阵乘法为三重循环的 100 倍
- 单个机器字大小的整数的最优因数分解算法（每个 60 位整数约需 0.4 毫秒）
- 最优的 Karatsuba 乘法算法
- 最优的快速傅里叶变换（FFT）

篇幅约 450～600 页  
预计出版时间为 2022 年第三季度

### 第二部分　并行算法

并发、并行模型、上下文切换、绿色线程、并发运行时、缓存一致性、同步原语、OpenMP、归约、扫描、链表排名、图算法、无锁数据结构、异构计算、CUDA、核函数、线程束、线程块、矩阵乘法、排序。

篇幅约 150～200 页  
预计出版时间为 2023～2024 年？

### 第三部分　分布式计算

网络通信、消息传递、Actor 模型、通信受限算法、分布式原语、全归约、MapReduce、流处理、查询规划、存储、分片、压缩、分布式数据库、一致性、可靠性、调度、工作流引擎、云计算。

出版时间未知（写得完的可能性稍大些）

### 第四部分　软件与硬件

LLVM 中间表示、编译器优化与后端、解释器、即时编译、Cython、JAX、Numba、Julia、OpenCL、DPC++、oneAPI、XLA、Verilog 基础、FPGA、ASIC、TPU 和其他 AI 加速器。

出版时间未知（写不完的可能性稍大些）

### 致谢

写这本书时，我大量参考了以下各位的博客、论文、会议演讲和其他作品。

- [Agner Fog](https://agner.org/optimize/)
- [Daniel Lemire](https://lemire.me/en/#publications)
- [Andrei Alexandrescu](https://erdani.com/index.php/about/)
- [Chandler Carruth](https://twitter.com/chandlerc1024)
- [Wojciech Muła](http://0x80.pl/articles/index.html)
- [Malte Skarupke](https://probablydance.com/)
- [Travis Downs](https://travisdowns.github.io/)
- [Brendan Gregg](https://www.brendangregg.com/blog/index.html)
- [Andreas Abel](http://embedded.cs.uni-saarland.de/abel.php)
- [Jakob Kogler](https://cp-algorithms.com/)
- [Igor Ostrovsky](http://igoro.com/)
- [Steven Pigeon](https://hbfs.wordpress.com/)
- [Denis Bakhvalov](https://easyperf.net/notes/)
- [Paul Khuong](https://pvk.ca/)
- [Pat Morin](https://cglab.ca/~morin/)
- [Victor Eijkhout](https://www.tacc.utexas.edu/about/directory/victor-eijkhout)
- [Robert van de Geijn](https://www.cs.utexas.edu/~rvdg/)
- [Edmond Chow](https://www.cc.gatech.edu/~echow/)
- [Peter Cordes](https://stackoverflow.com/users/224132/peter-cordes)
- [Geoff Langdale](https://branchfree.org/)
- [Matt Kulukundis](https://twitter.com/JuvHarlequinKFM)
- [Georg Sauthoff](https://gms.tf/)
- [Danila Kutenin](https://danlark.org/author/kutdanila/)
- [Ivica Bogosavljević](https://johnysswlab.com/author/ibogi/)
- [Matt Pharr](https://pharr.org/matt/)
- [Jan Wassenberg](https://research.google/people/JanWassenberg/)
- [Marshall Lochbaum](https://mlochbaum.github.io/publications.html)
- [Pavel Zemtsov](https://pzemtsov.github.io/)
- [Gustavo Duarte](https://manybutfinite.com/)
- [Nyaan](https://nyaannyaan.github.io/library/)
- [Nayuki](https://www.nayuki.io/category/programming)
- [Konstantin](http://const.me/)
- [InstLatX64](https://twitter.com/InstLatX64)
- [ridiculous_fish](https://ridiculousfish.com/blog/)
- [Z boson](https://stackoverflow.com/users/2542702/z-boson)
- [Creel](https://www.youtube.com/c/WhatsACreel)

### 关于技术选型的几点说明

书里的例子用到了 C++、GCC、x86-64、CUDA 和 Spark，背后的原理也适用于其他技术。

说句心里话，这几样我一个都不满意。选它们只是因为它们眼下用得最广，也最稳定，对读者更有帮助。要按我自己的喜好，我会分别选 C、Rust 或 [Carbon？](https://github.com/carbon-language/carbon-lang)、LLVM、Arm、OpenCL 和 Dask。说不定将来出第二版时，我会换掉其中几样。
