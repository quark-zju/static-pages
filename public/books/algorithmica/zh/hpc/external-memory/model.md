---
title: 外存模型
weight: 3
---

要分析受访存速度制约的算法的性能，我们需要一种成本模型。它既要充分体现块 I/O 操作的高昂代价，又要足够简明，便于实际使用。

### 缓存感知模型

在[标准 RAM 模型](/hpc/complexity)中，我们忽略了各种基本操作的耗时差异。尤其值得注意的是，这个模型把对不同存储器的操作视为等价。实际从 RAM 读取一次约需 50 纳秒，从机械硬盘读取一次约需 5 毫秒，后者约为前者的 $10^5$ 倍。

本着类似的思路，*外存模型*干脆忽略所有 I/O 以外的操作。具体来说，我们只考察缓存层次结构中的一级，对硬件和问题作如下假设。

- 数据集大小为 $N$，全部存放在*外存*中。每个单位时间可以读或写一个包含 $B$ 个元素的块（读取整块与仅读取一个元素耗时相同）。
- *内存*可容纳 $M$ 个元素，即最多能存放 $\left \lfloor \frac{M}{B} \right \rfloor$ 个块。
- 我们只关心 I/O 操作。读写之间的所有计算都不计成本。
- 另外，假设 $N \gg M \gg B$。

在这个模型中，我们用宏观上的 *I/O 操作次数*（文中记作 *IOPS*）衡量算法性能，即执行期间从外存读入或向外存写出的块数之和。

我们主要讨论用 RAM 作内存、用固态硬盘或机械硬盘作外存的情况，但接下来介绍的分析方法适用于缓存层次结构中的任何一级。在这种配置下，块大小 $B$ 取 1 MB 左右比较合理，内存容量 $M$ 通常为几 GB，数据量 $N$ 可达几 TB。

### 扫描数组

<!-- The external memory model can be used very efficiently without sacrificing simplicity. -->

举个简单的例子。逐个遍历数组元素求和时，底层每次会装入一块数据，包含 $O(B)$ 个元素。从外存模型的角度看，我们是在逐块处理数据。

$$
\underbrace{a_1, a_2, a_3,} _ {B_1}
\underbrace{a_4, a_5, a_6,} _ {B_2}
\ldots
\underbrace{a_{n-3}, a_{n-2}, a_{n-1}} _ {B_{m-1}}
$$

因此，在外存模型中，求和与其他线性扫描数组的操作具有如下复杂度。

$$
SCAN(N) \stackrel{\text{def}}{=} O\left(\left \lceil \frac{N}{B} \right \rceil \right) \; \text{IOPS}
$$

也可以像下面这样显式实现外存数组扫描。

```c++
FILE *input = fopen("input.bin", "rb");

const int M = 1024;
int buffer[M], sum = 0;

// while the file is not fully processed
while (true) {
    // read up to M of 4-byte elements from the input stream
    int n = fread(buffer, 4, M, input);
    //  ^ the number of elements that were actually read

    // if we can't read any more elements, finish
    if (n == 0)
        break;
    
    // sum elements in-memory
    for (int i = 0; i < n; i++)
        sum += buffer[i];
}

fclose(input);
printf("%d\n", sum);
```

注意，大多数情况下操作系统会自动完成这类缓冲。哪怕只是把普通文件重定向到标准输入，操作系统也会缓冲输入流，默认每次读取约 4 KB 的数据。
