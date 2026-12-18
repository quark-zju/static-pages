---
title: 虚拟内存
weight: 2
---

早期操作系统允许每个进程随意读写任何内存区域，包括分配给其他进程的区域。这样做固然简单，却带来几个问题。

- 如果某个进程有缺陷，甚至蓄意破坏，该怎么办？怎样才能既防止它篡改分配给其他进程的内存，又允许进程之间通过内存通信？
- 如何处理内存碎片？假设内存共有 4 MB，进程 A 占了头 1 MB，进程 B 占了接下来的 2 MB。随后 A 退出并释放内存。这时进程 C 申请一块连续的 2 MB 内存，却无法如愿，因为空闲内存分成了两段，每段只有 1 MB。重启 B，或设法暂停 B，把它的所有数据和指针都平移 1 MB，似乎都算不上好办法。
- 怎样访问 RAM 以外的存储器？比如插入 U 盘后，怎样读取其中的某个文件？

对于 GPU 之类的专用计算系统，这些问题没那么突出，因为通常一次只处理一项任务，整个计算过程也尽在掌握。但现代多任务操作系统必须解决这些问题，而它们所用的办法都叫作*虚拟内存*。

### 内存分页

有了虚拟内存，每个进程都觉得自己独占了一段连续的内存。实际上，这段内存可能映射到多个较小的物理存储块上，既可能位于主存（RAM）中，也可能位于外存（机械硬盘或固态硬盘）上。

![](../img/virtual-memory.jpg)

为此，系统把内存地址空间划分成*页*（通常为 4 KB），这是程序向操作系统申请内存的基本单位。存储系统维护着一种特殊的硬件数据结构，称为*页表*，其中记录了虚拟页地址到物理页地址的映射。进程通过虚拟地址访问数据时，存储系统先算出页号（若页大小为 $4096=2^{12}$ 字节，就将地址右移 $12$ 位），再查页表得到对应的物理地址，最后把读写请求转发到数据实际存放的位置。

每次访存都要转换地址，而内存页数可能很大（例如，16 GB 内存按 4 KB 分页，约有 400 万页），因此地址转换本身就是个难题。一种加速办法是为页表配备专用缓存，称为*地址转换后备缓冲器*（TLB）。另一种办法是[增大页大小](/hpc/cpu-cache/paging)，牺牲一些管理粒度来减少总页数。

<!--

When it doesn't hit, you essentially pay double the cost of a memory access. For this reason, some operating systems have support for larger pages (~2MB).

For performance, the data structures are implemented in hardware, embedded in the CPU.
Each overlooking each memory access.
Modern operating systems give every process the impression that it is working with large, contiguous section of memory, called *virtual memory*. Physically, the memory allocated to each process may be dispersed across different areas of physical memory, or may have been moved to another type of storage such as SSD or HDD.

-->

### 映射外存

虚拟内存机制还让程序几乎可以无感地使用各种外存。现代操作系统支持[内存映射](https://en.wikipedia.org/wiki/Mmap)，打开文件后，就能像访问主存一样访问文件内容。

```c++
// open a file containing 1024 random integers for reading and writing
int fd = open("input.bin", O_RDWR);
// map it into memory      size  allow reads and writes  write changes back to the file
int* data = (int*) mmap(0, 4096, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
// sort it like if it was a normal integer array
std::sort(data, data + 1024);
// changes are eventually propagated to the file
```

这里映射的文件只有 4 KB，一页就能装下。打开更大的文件时，系统会按需读取，直到程序访问某一页时才读入该页。写入的内容则先缓冲起来，由操作系统决定何时提交给文件系统（通常在程序退出或系统耗尽 RAM 时）。

*交换文件*的工作原理相同，用途却恰好相反。当实际可用的 RAM 不足时，操作系统可以自动把固态硬盘或机械硬盘的一部分当作主存的扩展。这样一来，内存耗尽时系统虽然会变得极慢，却能避免崩溃。

主存和外存如此紧密地结合在一起，实际上让 RAM 成了外存的“L4 缓存”。从算法设计的角度看，这样理解很方便。
