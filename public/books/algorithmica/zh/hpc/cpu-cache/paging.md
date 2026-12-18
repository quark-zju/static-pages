---
title: 内存分页
weight: 12
---

我们[再来看一次](../associativity)按固定步长自增的循环。

```cpp
const int N = (1 << 13);
int a[D * N];

for (int i = 0; i < D * N; i += D)
    a[i] += 1;
```

改变步长 $D$，并按比例扩大数组，保持总迭代次数 $N$ 不变。由于访存总次数也不变，只要 $D \geq 16$，我们就应该恰好取回 $N$ 条缓存行，精确地说是 $64 \cdot N = 2^6 \cdot 2^{13} = 2^{19}$ 字节。无论步长多大，这些数据都恰好能装进 L2 缓存，吞吐量曲线应该是一条水平线。

这回把 $D$ 的取值范围扩大到 1024。从 256 左右开始，曲线显然就不平了。

![](../img/strides.svg)

这个异常现象也源自缓存系统，却与常规的 L1 至 L3 数据缓存无关。问题出在[虚拟内存](/hpc/external-memory/virtual)上，具体来说就是*地址转换后备缓冲器*（TLB）。这是用来查询虚拟内存页对应物理地址的专用缓存。

[我的 CPU](https://en.wikichip.org/wiki/amd/microarchitectures/zen_2) 有两级 TLB。

- L1 TLB 有 64 个表项。若页大小为 4 KB，则无须访问 L2 TLB 就能覆盖 $64 \times 4K = 512K$ 的活跃内存。
- L2 TLB 有 2048 个表项，无须访问页表就能覆盖 $2048 \times 4K = 8M$ 的内存。

当 $D$ 等于 256 时，分配的内存有多大？你猜对了，$8K \times 256 \times 4B = 8M$，恰好达到 L2 TLB 的覆盖上限。再增大 $D$，就有一部分请求需要转去查询主存中的页表。查页表延迟高、吞吐量又很有限，因而成了整个计算的瓶颈。

### 改变页大小

只有 8 MB 内存能免受这种性能损失，限制似乎太严了。硬件特性改不了，但我们*可以*增大页大小，从而缓解 TLB 的容量压力。

现代操作系统既允许全局设置页大小，也允许单独为某次内存分配指定页大小。CPU 只支持几种固定的页大小，例如我的 CPU 可以使用 4 KB 或 2 MB 的页。另一种常见的页大小是 1 GB，通常只有配备数百 GB 内存的服务器硬件才用得上。超过默认大小 4 KB 的页，在 Linux 中称为*巨页*（huge pages），在 Windows 中称为*大页*（large pages）。

Linux 有一个专门控制巨页分配的系统文件。可以用下面的方法让内核在每次分配时都尽量提供巨页。

```bash
$ echo always > /sys/kernel/mm/transparent_hugepage/enabled
```

全局启用巨页未必是好主意。这样会让内存分配粒度变粗，提高进程的最低内存用量，而有些环境中的进程数甚至多于空闲内存的兆字节数。因此，除了 `always` 和 `never`，这个文件还提供了第三种选项。

```bash
$ cat /sys/kernel/mm/transparent_hugepage/enabled
always [madvise] never
```

`madvise` 是一个特殊的系统调用，程序可以借此向内核建议是否使用巨页，从而按需分配巨页。启用后，在 C++ 中可以这样使用。

```c++
#include <sys/mman.h>

void *ptr = std::aligned_alloc(page_size, array_size);
madvise(ptr, array_size, MADV_HUGEPAGE);
```

只有内存区域满足相应的对齐要求，才能申请用巨页分配它。

Windows 也有类似的功能。它的内存 API 把这两个函数的功能合在了一起。

```c++
#include "memoryapi.h"

void *ptr = VirtualAlloc(NULL, array_size,
                         MEM_RESERVE | MEM_COMMIT | MEM_LARGE_PAGES, PAGE_READWRITE);
```

两种情况下，`array_size` 都应是 `page_size` 的整数倍。

### 巨页的影响

无论用哪种方式分配巨页，曲线都会立刻变平。

![](../img/strides-hugepages.svg)

对于装不进 L2 缓存的数组，启用巨页还能将[延迟](../latency)最多降低 10%～15%。

![](../img/permutation-hugepages.svg)

通常，只要涉及稀疏读取，就值得考虑启用巨页。这样往往能略微提升性能，而且[几乎](../aos-soa)没有负面影响。

话虽如此，还是要尽量避免依赖巨页，因为硬件或运行环境的限制可能让它无法使用。让访存位置在空间上更集中还有[许多](../cache-lines)[其他](../prefetching)[好处](../aos-soa)，同时也能顺带解决分页问题。

<!--


virtually located, physically tagged

Actually, TLB misses may stall memory reads for the same reason. The TLB cache is called "lookaside" because the lookup can happen independently from normal data cache lookups. L1 and L2 caches on the other side are private to the core, and so they can store virtual addresses and be queried concurrently with TLB — after fetching a cache line, its tag is used to restore the physical address, which is then checked against the concurrently fetched TLB entry. This trick does not work for shared memory however, because their bandwidth is limited, and dispatching read queries there for no reason is not a good idea in general. So we can observe a similar effect in L3 and RAM reads when the page does not fit L1 TLB and L2 TLB respectively.

For sparse reads, it often makes sense to increase page size, which improves the latency.

Typical size of a page is 4KB, but it can be up to 1G or so for large databases, but enabling it by default is not a good idea as scenarios when we have a VPS with 256M or RAM and more than 256 processes are not uncommon.

Typical page sizes are 4K, 2M and 1G (e.g., allowing for 256K, 128M, 64G memory regions to be stored in a 64-entry L1 TLB respectively).


- There are other types of cache inside CPUs that are used for things other than data. The most important for us are *instruction cache* (I-cache), which is used to speed up the fetching of machine code from memory, and *translation lookaside buffer* (TLB), which is used to store physical locations of virtual memory pages, which is instrumental to the efficiency of virtual memory.

You can fetch this information for your architecture with `cpuid` command.

-->

