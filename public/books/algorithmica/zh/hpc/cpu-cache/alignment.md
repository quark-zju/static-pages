---
title: 对齐与紧凑布局
weight: 8
---

内存按 64 字节的[缓存行](../cache-lines)划分，这使得处理跨越缓存行边界的数据字颇为麻烦。读取 32 位整数等基本类型时，最好让整个值落在同一条缓存行中。取回两条缓存行需要更多内存带宽，用硬件把两部分结果拼起来也得占用宝贵的晶体管资源。

这一点对算法设计以及编译器如何安排数据结构的内存布局都有很大影响。

### 对齐分配

默认情况下，分配一个基本类型的数组时，各元素的地址都保证是其大小的整数倍，因此每个元素都只占用一条缓存行中的空间。例如，`int` 数组从第一个元素开始，每个元素的地址都是 4 字节（`sizeof int`）的整数倍。

有时需要提高最低对齐要求。例如，许多 [SIMD](/hpc/simd) 应用每次读写 32 字节的数据，让这 32 字节落在同一条缓存行中[对性能至关重要](/hpc/simd/moving)。这种情况下，可以在定义静态数组变量时使用 `alignas` 说明符。

```c++
alignas(32) float a[n];
```

要动态分配满足对齐要求的数组，可以使用 `std::aligned_alloc`。它接受对齐值和以字节为单位的数组大小，像 `new` 运算符一样返回指向所分配内存的指针。

```c++
void *a = std::aligned_alloc(32, 4 * n);
```

对齐值也可以[大于缓存行大小](../paging)。要注意，大小参数必须是对齐值的整数倍。

定义 `struct` 时同样可以使用 `alignas` 说明符。

```c++
struct alignas(64) Data {
    // ...
};
```

这样分配出的每个 `Data` 实例都会从缓存行的起始位置开始。代价是结构体的实际大小要向上取整到 64 字节的整数倍。这样做很有必要，例如分配 `Data` 数组时，必须让第一个元素之后的所有元素也正确对齐。

### 结构体对齐

如果需要一起分配一组类型各异的元素，情况就复杂了，结构体正是如此。像玩俄罗斯方块一样重排 `struct` 成员，试图让各成员分别落在单条缓存行内，并不总能奏效，因为结构体自身未必从缓存行的起始位置开始。大多数 C/C++ 编译器在这里也采用内存对齐机制。

结构体对齐同样能确保各个基本类型成员（`char`、`int`、`float*` 等）的地址是自身大小的整数倍，这样每个成员自然只占用一条缓存行中的空间。具体做法如下。

- 必要时在每个成员之后*填充*若干空字节，满足下一个成员的对齐要求；
- 将结构体自身的对齐要求设为各成员类型对齐要求中的最大值。这样，无论分配这种结构体的数组，还是把它嵌入另一个结构体，都能满足内部所有基本类型的对齐要求。

来看一个简单的例子。

```cpp
struct Data {
    char a;
    short b;
    int c;
    char d;
};
```

如果紧密排列，这个结构体每个实例只需 $1 + 2 + 4 + 1 = 8$ 字节。但即便整个结构体按 4 字节对齐（与最大的成员 `int` 一致），也会出现问题。`a` 的位置没问题，后面几个成员 `b`、`c` 和 `d` 的排列却不能保证整体满足各自的对齐要求，因而可能出现跨缓存行的访问。

为了解决这个问题，编译器会插入一些匿名成员，使后面的每个成员都满足最低对齐要求。

```cpp
struct Data {
    char a;    // 1 byte
    char x[1]; // 1 byte for the following "short" to be aligned on a 2-byte boundary
    short b;   // 2 bytes 
    int c;     // 4 bytes (largest member, setting the alignment of the whole structure)
    char d;    // 1 byte
    char y[3]; // 3 bytes to make total size of the structure 12 bytes (divisible by 4)
};

// sizeof(Data) = 12
// alignof(Data) = alignof(int) = sizeof(int) = 4
```

这样可能会浪费空间，却能节省大量 CPU 周期。多数时候，这笔交换很划算，因此大多数编译器默认启用结构体对齐。

### 优化成员顺序

只有在尚未对齐的成员之前或结构体末尾才会插入填充字节。改变结构体成员的顺序，就能改变所需的填充字节数，进而改变结构体的总大小。

在上面的例子中，可以把成员改按以下顺序排列。

```c++
struct Data {
    int c;
    short b;
    char a;
    char d;
};
```

现在每个成员都自然对齐，无须填充，结构体大小只有 8 字节。结构体的大小乃至性能居然取决于成员的定义顺序，听起来有点荒唐，但二进制兼容性要求如此。

一条经验法则是按数据类型从大到小声明成员。只要不遇到大小并非 2 的幂的特殊类型，比如占 [10 字节](/hpc/arithmetic/ieee-754#float-formats)的 `long double`[^extended]，这种贪心算法就能奏效。

[^extended]: 80 位的 `long double` *至少*占 10 字节，具体格式由编译器决定。例如，为减轻对齐问题，编译器可能将它填充到 12 或 16 字节（64 位 GCC 和 Clang 默认用 16 字节，可通过指定 `-mlong-double-64/80/128` 或 `-m96/128bit-long-double` [选项](https://gcc.gnu.org/onlinedocs/gcc/x86-Options.html)之一来改变这个设置）。

<!--

For example, if members are sorted by descending alignment requirements a minimal amount of padding is required. The minimal amount of padding required is always less than the largest alignment in the structure. Computing the maximum amount of padding required is more complicated, but is always less than the sum of the alignment requirements for all members minus twice the sum of the alignment requirements for the least aligned half of the structure members.


```c++
struct NodeF {
    int* i1;
    bool b1;
    int* i2;
    bool b2;
    int* i3;
    bool b3;
    int* i4;
    bool b4;
    int* i5;
    bool b5;
};
```

12x8 = 80 bytes.

```c++
struct NodeG {
    int* i1;
    int* i2;
    int* i3;
    int* i4;
    int* i5;
    bool b1;
    bool b2;
    bool b3;
    bool b4;
    bool b5;
};
```

-->

### 紧凑排列结构体

如果清楚这样做的后果，可以禁用结构体填充，把数据排得尽可能紧凑。

C 和 C++ 标准目前都没有规定这项功能，需要借助编译器扩展。GCC 和 Clang 使用 `packed` 属性。

```cpp
struct __attribute__ ((packed)) Data {
    long long a;
    bool b;
};
```

这样每个 `Data` 实例只占 9 字节，按对齐要求排列则需要 16 字节。代价是读取其中的成员时可能需要取回两条缓存行。

### 位域

紧凑布局还可以与*位域*配合使用，后者允许显式指定成员占多少位。

```cpp
struct __attribute__ ((packed)) Data {
    char a;     // 1 byte
    int b : 24; // 3 bytes
};
```

这个结构体紧凑排列时占 4 字节，加上填充则占 8 字节。成员的位数可以不是 8 的整数倍，各成员的总位数也一样。在 `Data` 数组中，如果位数凑不成整字节，相邻的元素就会“拼”在一起。还可以指定超出基础类型宽度的位数，多出来的部分起填充作用，不过编译器会发出警告。

<!-- TODO: verify this -->

这个特性用得不多，因为 CPU 不支持 3 字节算术之类的操作，载入数据时得逐字节转换，效率不高。

```cpp
int load(char *p) {
    char x = p[0], y = p[1], z = p[2];
    return (x << 16) + (y << 8) + z;
}
```

如果还涉及不满一个字节的零头，开销就更大了，需要移位并与掩码做按位与。

可以先载入一个 4 字节的 `int`，再用掩码去掉高位，以此优化这个过程。

```cpp
int load(int *p) {
    int x = *p;
    return x & ((1<<24) - 1);
}
```

编译器通常不会这样做，因为严格来说这并不合法。第 4 个字节可能落在一个你无权访问的内存页上，即便你打算立刻丢掉它，操作系统也不会允许你把它载入。
