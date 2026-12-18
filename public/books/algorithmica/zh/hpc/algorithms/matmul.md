---
title: 矩阵乘法
weight: 20
---

<!--
baseline 13.58622 0.5209607970428861
hugepages 16.749895 0.42256312651512146
transposed 12.377302 0.5718441708863531
autovec 3.117215 2.2705806304666187
vectorized 3.075742 2.301196914435606
kernel 2.24264 3.1560517960974566
blocked 0.461477 15.33746643928083
noalloc 0.408031 17.346446716058338
nomove 0.303826 23.295860130469414
blas 0.27489790320396423 25.747333528217077
-->

本案例将设计并实现几种矩阵乘法算法。

我们从朴素的三重 for 循环出发，逐步改进，最终用不到 40 行 C 代码把速度提高到原来的 50 倍，性能足以媲美 BLAS 库。

所有实现均用 GCC 13 编译，在主频为 2 GHz 的 [Zen 2](https://en.wikichip.org/wiki/amd/microarchitectures/zen_2) CPU 上运行。

## 基准实现

将 $l \times n$ 矩阵 $A$ 乘以 $n \times m$ 矩阵 $B$，所得结果定义为满足下式的 $l \times m$ 矩阵 $C$：

$$
C_{ij} = \sum_{k=1}^{n} A_{ik} \cdot B_{kj}
$$

为简单起见，我们只考虑*方阵*，即 $l = m = n$。

直接把定义翻译成代码，就能实现矩阵乘法。为了把指针运算写清楚，这里用一维数组代替二维数组（即矩阵）：

```c++
void matmul(const float *a, const float *b, float *c, int n) {
    for (int i = 0; i < n; i++)
        for (int j = 0; j < n; j++)
            for (int k = 0; k < n; k++)
                c[i * n + j] += a[i * n + k] * b[k * n + j];
}
```

基准测试只选取阶数为 $48$ 的倍数的矩阵，原因稍后就会揭晓。不过这些实现对其他阶数也依然正确。这里专门使用 [32 位浮点数](/hpc/arithmetic/ieee-754)，但所有实现都很容易[推广](#generalizations)到其他数据类型和运算。

用 `g++ -O3 -march=native -ffast-math -funroll-loops` 编译后，朴素算法将两个 $n = 1920 = 48 \times 40$ 阶矩阵相乘要花约 16.7 秒。换算一下，每纳秒约完成 $\frac{1920^3}{16.7 \times 10^9} \approx 0.42$ 次有效运算（GFLOPS），也就是每次乘法大约要 5 个 CPU 周期，成绩还不太理想。

## 转置

一般来说，优化处理大量数据的算法时，应该先优化访存，再优化算术运算，因为前者更可能成为瓶颈。这里的 $1920^2 \times 3 \times 4 \approx 42$ MB 显然算得上大量数据，哪一级 [CPU 缓存](/hpc/cpu-cache)都放不下。

元素 $C_{ij}$ 可以看作矩阵 $A$ 的第 $i$ 行与矩阵 $B$ 的第 $j$ 列的点积。在上面的内层循环中，随着 `k` 递增，矩阵 `a` 是顺序读取的，但沿 `b` 的一列遍历时，每次要跨越 $n$ 个元素，速度[比顺序遍历慢](/hpc/cpu-cache/aos-soa)。

解决这个问题有一种[广为人知](/hpc/external-memory/oblivious/#matrix-multiplication)的优化方法，即按*列优先*顺序存储矩阵 $B$，或者在矩阵相乘前先把它*转置*。这需要额外执行 $O(n^2)$ 次操作，但能保证最内层循环中的读取都是顺序的：

<!--

![](../img/column-major.jpg)

-->

```c++
void matmul(const float *a, const float *_b, float *c, int n) {
    float *b = new float[n * n];

    for (int i = 0; i < n; i++)
        for (int j = 0; j < n; j++)
            b[i * n + j] = _b[j * n + i];
    
    for (int i = 0; i < n; i++)
        for (int j = 0; j < n; j++)
            for (int k = 0; k < n; k++)
                c[i * n + j] += a[i * n + k] * b[j * n + k]; // <- note the indices
}
```

这段代码耗时约 12.4 秒，快了约 30%。

稍后我们将看到，转置还有比顺序读取内存更重要的好处。

## 向量化

现在只需顺序读取 `a` 和 `b` 的元素，将它们相乘，再把结果加到累加器上，整个过程都可以用 [SIMD](/hpc/simd/) 指令加速。用 [GCC 向量类型](/hpc/simd/intrinsics/#gcc-vector-extensions)实现起来很直接。让矩阵各行在[内存中对齐](/hpc/cpu-cache/alignment/)，用零补齐行尾，再像处理其他[归约](/hpc/simd/reduction/)一样计算乘积之和：

```c++
// a vector of 256 / 32 = 8 floats
typedef float vec __attribute__ (( vector_size(32) ));

// a helper function that allocates n vectors and initializes them with zeros
vec* alloc(int n) {
    vec* ptr = (vec*) std::aligned_alloc(32, 32 * n);
    memset(ptr, 0, 32 * n);
    return ptr;
}

void matmul(const float *_a, const float *_b, float *c, int n) {
    int nB = (n + 7) / 8; // number of 8-element vectors in a row (rounded up)

    vec *a = alloc(n * nB);
    vec *b = alloc(n * nB);

    // move both matrices to the aligned region
    for (int i = 0; i < n; i++) {
        for (int j = 0; j < n; j++) {
            a[i * nB + j / 8][j % 8] = _a[i * n + j];
            b[i * nB + j / 8][j % 8] = _b[j * n + i]; // <- b is still transposed
        }
    }

    for (int i = 0; i < n; i++) {
        for (int j = 0; j < n; j++) {
            vec s{}; // initialize the accumulator with zeros

            // vertical summation
            for (int k = 0; k < nB; k++)
                s += a[i * nB + k] * b[j * nB + k];
            
            // horizontal summation
            for (int k = 0; k < 8; k++)
                c[i * n + j] += s[k];
        }
    }

    std::free(a);
    std::free(b);
}
```

当 $n = 1920$ 时，性能已达到约 2.3 GFLOPS，是只做了转置、尚未向量化的版本的约 4 倍。

![](../img/mm-vectorized-barplot.svg)

这项优化看起来既不复杂，也非矩阵乘法所独有。为什么编译器不能自己把内层循环[自动向量化](/hpc/simd/auto-vectorization/)呢？

其实可以。唯一的障碍是 `c` 的内存区域可能与 `a` 或 `b` 重叠。可以给 `c` 加上 `__restrict__` 关键字，向编译器保证它与其他指针之间没有[别名关系](/hpc/compilation/contracts/#memory-aliasing)，排除这种可能：

<!-- (the compiler already knows that reading `a` and `b` is safe in any order because they are marked as `const`): -->

```c++
void matmul(const float *a, const float *_b, float * __restrict__ c, int n) {
    // ...
}
```

手动向量化和自动向量化的实现性能大致相同。

<!--

The performance is bottlenecked by using a single variable. We could use multiple variables similar to other reductions, but we will solve it later anyway.

-->

## 访存效率

有意思的是，实现的效率取决于问题规模。 

起初，随着循环控制与水平归约的开销占比下降，性能（每秒完成的有效运算次数）逐渐提高。到了 $n=256$ 左右，矩阵开始放不进[缓存](/hpc/cpu-cache/)（$2 \times 256^2 \times 4 = 512$ KB 正是 L2 缓存的容量），[内存带宽](/hpc/cpu-cache/bandwidth/)成了瓶颈，性能便开始平缓下降。

![](../img/mm-vectorized-plot.svg)

另一个有趣的现象是，朴素实现多数时候与未经向量化的转置版表现相当，甚至因为省去了转置而稍胜一筹。

你也许会以为，顺序读取能减少读取的缓存行数，因此普遍会带来性能提升。其实，读取 `b` 的第一列的确更费时间，但接下来 15 列与第一列位于相同的缓存行中，所以也都已经缓存好了。除非矩阵大到缓存连 `n * cache_line_size` 字节都放不下，而实际使用的矩阵通常远没有这么大。

只有少数特定阶数会因[缓存相联度](/hpc/cpu-cache/associativity/)的影响而导致性能下降。当 $n$ 是 2 的某个较大幂次的倍数时，读取 `b` 的地址很可能都映射到同一个缓存组，从而降低缓存的有效容量。这就解释了 $n = 1920 = 2^7 \times 3 \times 5$ 时性能为何下跌 30%。在 $1536 = 2^9 \times 3$ 处，下降更加明显，速度约为 $n=1535$ 时的三分之一。

所以，虽然有些出人意料，转置矩阵对缓存其实没什么帮助。况且朴素标量实现的瓶颈本来也不在内存带宽上。不过，向量化实现确实受限于内存带宽，我们来提高它的 I/O 效率。

## 复用寄存器

用类似 Python 的记法来表示子矩阵。要计算元素 $C[x][y]$，需要求 $A[x][:]$ 与 $B[:][y]$ 的点积。即使按列优先顺序存储 $B$，也要读取 $2n$ 个元素。

<!-- Any two cells of A and B are used to update some cell of C. -->

若要计算 $C$ 的一个 $2 \times 2$ 子矩阵 $C[x:x+2][y:y+2]$，只需取 $A$ 的两行和 $B$ 的两列，即 $A[x:x+2][:]$ 和 $B[:][y:y+2]$。这样读取 $4n$ 个元素就能更新*四个*元素，平均到*每个*元素上，I/O 效率提高到原来的 $\frac{2n / 1}{4n / 4} = 2$ 倍。

<!--

To actually avoid reading more data, we need to read these $2+2$ rows and columns in parallel and update all $2 \times 2$ cells at once using all possible combinations of products.

-->

要避免重复读取数据，就得同步遍历这些行和列，计算所有 $2 \times 2$ 种组合的乘积。下面用一段代码验证这个思路：

```c++
void kernel_2x2(int x, int y) {
    int c00 = 0, c01 = 0, c10 = 0, c11 = 0;

    for (int k = 0; k < n; k++) {
        // read rows
        int a0 = a[x][k];
        int a1 = a[x + 1][k];

        // read columns
        int b0 = b[k][y];
        int b1 = b[k][y + 1];

        // update all combinations
        c00 += a0 * b0;
        c01 += a0 * b1;
        c10 += a1 * b0;
        c11 += a1 * b1;
    }

    // write the results to C
    c[x][y]         = c00;
    c[x][y + 1]     = c01;
    c[x + 1][y]     = c10;
    c[x + 1][y + 1] = c11;
}
```

现在可以对 $C$ 的所有 2×2 子矩阵调用这个内核。不过我们就不费心测试了，尽管它在 I/O 方面更高效，依然敌不过之前的 SIMD 实现。我们直接拓展这个思路，开发一个类似的*向量化*内核。

<!-- It also boosts instruction-level parallelism (we don't have to wait between iterations to update the loop state) and saves some cycles from executing the read instructions.

Of course, although better in terms of I/O, this $2 \times 2$ update would not beat our vectorized implementation, so we are not going to try this version in particular and instead will scale the idea right away.

-->

## 设计内核

我们将定义一个函数，利用 $A$ 从 $l$ 到 $r$ 的列和 $B$ 从 $l$ 到 $r$ 的行，*更新* $C$ 的一个 $h \times w$ 子矩阵，而无须每次从头算起。眼下这个接口似乎过于通用，稍后就会派上用场。

<!--

We follow this approach and design a general kernel that updates a $h \times w$ submatrix of C using columns from $l$ to $r$ of $A$ and rows from $l$ to $r$ of $B$ (i.e., not a full computation, but only a partial update — it will be clear why later). 

-->

确定 $h$ 和 $w$ 时，需要考虑几项影响性能的因素：

- 一般来说，计算一个 $h \times w$ 子矩阵需要读取 $2 \cdot n \cdot (h + w)$ 个元素。为提高 I/O 效率，希望比值 $\frac{h \cdot w}{h + w}$ 尽量大，因此子矩阵要大，而且形状要接近正方形。
- 我们希望用上现代 x86 架构普遍支持的 [FMA](https://en.wikipedia.org/wiki/FMA_instruction_set)（融合乘加）指令。顾名思义，它能对 8 元素向量一次完成点积的核心运算 `c += a * b`，省去了分别执行向量乘法和加法的麻烦。 <!-- saxpy: Single-Precision A·X Plus Y -->
- 要充分利用这条指令，就得发挥[指令级并行](/hpc/pipelining/)的作用。在 Zen 2 上，`fma` 指令的延迟为 5 个周期，吞吐量为每周期 2 条，所以至少要有 $5 \times 2 = 10$ 条指令并发执行，才能让相应的执行端口满负荷工作。
- 我们要避免寄存器溢出（在寄存器与内存之间来回搬运多余的数据），但可用作累加器的逻辑向量寄存器只有 $16$ 个，还得扣掉存放临时值的几个。

综合以上考虑，我们选用 $6 \times 16$ 的内核。这样一次处理 $96$ 个元素，用 $6 \times 2 = 12$ 个向量寄存器存放。为了高效更新它们，我们采用以下步骤：

<!--

We [broadcast](/hpc/simd/moving/#broadcast) an element of A, and then use it to update the first row ($8 + 8$ elements). Then we load the one below it, and so on. When we have updated the last row, we move to the next $6$ elements to the right.

The final implementation is simpler than it sounds:

-->

```c++
// update 6x16 submatrix C[x:x+6][y:y+16]
// using A[x:x+6][l:r] and B[l:r][y:y+16]
void kernel(float *a, vec *b, vec *c, int x, int y, int l, int r, int n) {
    vec t[6][2]{}; // will be zero-filled and stored in ymm registers

    for (int k = l; k < r; k++) {
        for (int i = 0; i < 6; i++) {
            // broadcast a[x + i][k] into a register
            vec alpha = vec{} + a[(x + i) * n + k]; // converts to a broadcast
            // multiply b[k][y:y+16] by it and update t[i][0] and t[i][1]
            for (int j = 0; j < 2; j++)
                t[i][j] += alpha * b[(k * n + y) / 8 + j]; // converts to an fma
        }
    }

    // write the results back to C
    for (int i = 0; i < 6; i++)
        for (int j = 0; j < 2; j++)
            c[((x + i) * n + y) / 8 + j] += t[i][j];
}
```

引入 `t` 是为了让编译器把这些元素保存在向量寄存器中。也可以直接更新它们在 `c` 中的最终位置，可惜编译器会反复把它们写回内存，拖慢速度（到处加上 `__restrict__` 关键字也无济于事）。

编译器展开这些循环，并将对 `b` 的加载提到 `i` 循环之外（`b[(k * n + y) / 8 + j]` 与 `i` 无关，加载一次即可在 6 次迭代中复用），生成的代码更接近下面这样：

<!-- /hpc/simd/intrinsics/#simd-intrinsics -->

```c++
for (int k = l; k < r; k++) {
    __m256 b0 = _mm256_load_ps((__m256*) &b[k * n + y];
    __m256 b1 = _mm256_load_ps((__m256*) &b[k * n + y + 8];
    
    __m256 a0 = _mm256_broadcast_ps((__m128*) &a[x * n + k]);
    t00 = _mm256_fmadd_ps(a0, b0, t00);
    t01 = _mm256_fmadd_ps(a0, b1, t01);

    __m256 a1 = _mm256_broadcast_ps((__m128*) &a[(x + 1) * n + k]);
    t10 = _mm256_fmadd_ps(a1, b0, t10);
    t11 = _mm256_fmadd_ps(a1, b1, t11);

    // ...
}
```

我们用了 $12+3=15$ 个向量寄存器和总共 $6 \times 3 + 2 = 20$ 条指令，完成了 $16 \times 6 = 96$ 次更新。假设没有其他瓶颈，应该能达到 `_mm256_fmadd_ps` 的吞吐量上限。

注意，这个内核是针对特定架构设计的。如果没有 `fma` 指令，或者它的吞吐量和延迟不同，抑或 SIMD 宽度为 128 位或 512 位，我们都会采取不同的设计。跨平台的 BLAS 实现自带[许多内核](https://github.com/xianyi/OpenBLAS/tree/develop/kernel)，每个内核都用汇编手写，针对某种架构做了优化。

余下的实现很简单。与之前的向量化实现类似，把矩阵移到内存对齐的数组中，然后用内核调用替换最内层循环：

```c++
void matmul(const float *_a, const float *_b, float *_c, int n) {
    // to simplify the implementation, we pad the height and width
    // so that they are divisible by 6 and 16 respectively
    int nx = (n + 5) / 6 * 6;
    int ny = (n + 15) / 16 * 16;
    
    float *a = alloc(nx * ny);
    float *b = alloc(nx * ny);
    float *c = alloc(nx * ny);

    for (int i = 0; i < n; i++) {
        memcpy(&a[i * ny], &_a[i * n], 4 * n);
        memcpy(&b[i * ny], &_b[i * n], 4 * n); // we don't need to transpose b this time
    }

    for (int x = 0; x < nx; x += 6)
        for (int y = 0; y < ny; y += 16)
            kernel(a, (vec*) b, (vec*) c, x, y, 0, n, ny);

    for (int i = 0; i < n; i++)
        memcpy(&_c[i * n], &c[i * ny], 4 * n);
    
    std::free(a);
    std::free(b);
    std::free(c);
}
```

基准测试的性能有所改善，但只提高了约 40%：

![](../img/mm-kernel-barplot.svg)

较小数组的加速比高得多（2 到 3 倍），说明内存带宽依然是个问题：

![](../img/mm-kernel-plot.svg)

读过[缓存无关算法](/hpc/external-memory/oblivious/)一节的读者应该知道，这类问题有个通用解法。把每个矩阵一分为四，递归执行八次分块矩阵乘法，再小心地把结果组合起来。这个方案实际效果还不错，但[递归有一定开销](/hpc/architecture/functions/)，也不方便精细调优。这里我们换一种更简单的做法。

## 分块

除了用分治技巧，还可以采用一种*缓存感知*的方法，即*缓存分块*。把数据切成能放入缓存的块，逐块处理。若缓存有多级，就可以分层分块。先选一块能放进 L3 缓存的数据，再把它分成能放进 L2 缓存的小块，以此类推。这种方法需要事先知道缓存容量，但通常更容易实现，实际运行起来也更快。

对矩阵做缓存分块比对数组稍复杂些，大致思路如下：

- 从 $B$ 中选出一个能放进 L3 缓存的子矩阵（比如取其中若干列）。
- 从 $A$ 中选出一个能放进 L2 缓存的子矩阵（比如取其中若干行）。
- 从刚选出的 $B$ 的子矩阵中再取若干行，组成能放进 L1 缓存的子矩阵。
- 用内核更新 $C$ 中相应的子矩阵。

Jukka Suomela 做了一个很好的[可视化演示](https://jukkasuomela.fi/cache-blocking-demo/)（其中展示了多种方法，我们关心的是最后一种）。

先从矩阵 $B$ 开始分块是有讲究的。内核运行时，读取 $A$ 的速率远低于读取 $B$ 的速率。每次只读取并广播 $A$ 的一个元素，就要把它与 $B$ 的 $16$ 个元素相乘。因此，应该让 $B$ 留在 L1 缓存中，$A$ 放在 L2 缓存里就够了，顺序不能颠倒。

听起来复杂，实现起来只需在外面再套三层 `for` 循环。这三层循环统称为*宏内核*（负责更新 6×16 子矩阵、经过高度优化的底层函数则称为*微内核*）：

```c++
const int s3 = 64;  // how many columns of B to select
const int s2 = 120; // how many rows of A to select 
const int s1 = 240; // how many rows of B to select

for (int i3 = 0; i3 < ny; i3 += s3)
    // now we are working with b[:][i3:i3+s3]
    for (int i2 = 0; i2 < nx; i2 += s2)
        // now we are working with a[i2:i2+s2][:]
        for (int i1 = 0; i1 < ny; i1 += s1)
            // now we are working with b[i1:i1+s1][i3:i3+s3]
            // and we need to update c[i2:i2+s2][i3:i3+s3] with [l:r] = [i1:i1+s1]
            for (int x = i2; x < std::min(i2 + s2, nx); x += 6)
                for (int y = i3; y < std::min(i3 + s3, ny); y += 16)
                    kernel(a, (vec*) b, (vec*) c, x, y, i1, std::min(i1 + s1, n), ny);
```

缓存分块彻底消除了内存瓶颈：

![](../img/mm-blocked-barplot.svg)

问题规模对性能的影响已经很小了：

![](../img/mm-blocked-plot.svg)

注意，$1536$ 处的低谷依然存在，说明缓存相联度还在影响性能。可以调整步长常数，或者在内存布局中插入空隙来缓解这个问题，这里暂不细究。

## 优化

要进一步逼近性能极限，还需要几项优化：

- 省去内存分配，直接操作传给函数的数组。每次只读 `a` 的一个元素，因此无须对它做任何处理。`c` 很少用到，所以写回时可以用[非对齐](/hpc/simd/moving/#aligned-loads-and-stores)的 `store`。这样就只需考虑如何读取 `b`。
- 去掉 `std::min`，让尺寸参数大多成为常量，编译器就可以把它们嵌入机器码（也能更高效地[展开](/hpc/architecture/loops/)微内核循环，避免运行时检查）。
- 用 12 个向量变量手写微内核（编译器似乎很难让它们一直待在寄存器里，总是先写到一块临时内存中，再写入 $C$）。

这些优化思路直接，实现起来却很繁琐，文中就不列出[代码](https://github.com/sslotin/amh-code/blob/main/matmul/v5-unrolled.cc)了。要高效支持各种“不规整”的矩阵阶数，还需要额外的工作，这也是我们只对阶数为 $48 = \frac{6 \cdot 16}{\gcd(6, 16)}$ 的倍数的矩阵做基准测试的原因。

<!--

Effectively supporting weird sizes requires a bit more work, and this is the reason why we benchmarked at an array sizes that are divisible by $48 = \frac{6 \cdot 16}{\gcd(6, 16)}$. We leave the code out, because the change is large and tedious and involves slightly modifying the benchmarking code itself. It is straightforward, but we only implement the version for this particular size, whithout any safety checks. Cheating on the benchmark.

But avoiding moving anything pays off. 

-->

这些改进单看都很小，叠加起来却让性能又提高了 50%：

![](../img/mm-noalloc.svg)

其实我们离理论性能极限已经不远了。用 SIMD 宽度乘以 `fma` 指令的吞吐量，再乘以时钟频率，即可算出这个极限：

$$
\underbrace{8}_{SIMD} \cdot \underbrace{2}_{thr.} \cdot \underbrace{2 \cdot 10^9}_{cycles/sec} = 32 \; GFLOPS \;\; (3.2 \cdot 10^{10})
$$

与 [OpenBLAS](https://www.openblas.net/) 之类的实用库比较更有代表性。最省事的办法就是直接[通过 NumPy 调用矩阵乘法](/hpc/complexity/languages/#blas)。Python 可能带来少量额外开销，但最终还是达到了理论极限的 80%，这个数字看起来很合理（20% 的开销可以接受，毕竟 CPU 还得兼顾矩阵乘法以外的工作）。

![](../img/mm-blas.svg)

我们的性能达到了 BLAS 的约 93%，相当于理论极限的约 75%。对短短 40 行 C 代码来说，这个成绩相当不错。

有趣的是，所有操作都可以合并成一组深度嵌套的 `for` 循环，性能依然能达到 BLAS 的水平（假设现在是 2050 年，我们用的是 GCC 35，它终于不再把寄存器溢出处理得一团糟了）：

```c++
for (int i3 = 0; i3 < n; i3 += s3)
    for (int i2 = 0; i2 < n; i2 += s2)
        for (int i1 = 0; i1 < n; i1 += s1)
            for (int x = i2; x < i2 + s2; x += 6)
                for (int y = i3; y < i3 + s3; y += 16)
                    for (int k = i1; k < i1 + s1; k++)
                        for (int i = 0; i < 6; i++)
                            for (int j = 0; j < 2; j++)
                                c[x * n / 8 + i * n / 8 + y / 8 + j]
                                += (vec{} + a[x * n + i * n + k])
                                   * b[n / 8 * k + y / 8 + j];
```

还有一种算法需要的算术运算次数在渐近意义上更少，即 [Strassen 算法](/hpc/external-memory/oblivious/#strassen-algorithm)。不过它的常数因子很大，只有在[矩阵非常大](https://arxiv.org/pdf/1605.01078.pdf)（$n > 4000$）时才有效率。到了这个规模，通常本来就得采用多进程处理或某些近似降维方法。

## 推广

FMA 也支持 64 位浮点数，但不支持整数。处理整数时必须分别执行加法和乘法，性能会有所下降。如果能保证所有中间结果都能用 32 位或 64 位浮点数精确表示（[实际中经常如此](/hpc/arithmetic/errors/)），先转成浮点数，算完再转回来，反而可能更快。

这种方法也适用于一些形式相近的计算。比如“最小值加法矩阵乘法”，其定义为：

$$
(A \circ B)_{ij} = \min_{1 \le k \le n} (A_{ik} + B_{kj})
$$

它也叫“距离积”，这个名字来自图论解释。若边权矩阵 $D$ 描述一张带权完全图，那么它与自身的距离积 $(D \circ D)$ 就给出了所有顶点对之间恰好经过两条边的最短路径长度矩阵。

距离积有个很妙的性质。如果一遍遍重复这个过程，计算

$$
D_2 = D \circ D \\
D_4 = D_2 \circ D_2 \\
D_8 = D_4 \circ D_4 \\
\ldots
$$

……那么只需 $O(\log n)$ 步就能求出所有顶点对之间的最短路径：

```c++
for (int l = 0; l < logn; l++)
    for (int i = 0; i < n; i++)
        for (int j = 0; j < n; j++)
            for (int k = 0; k < n; k++)
                d[i][j] = min(d[i][j], d[i][k] + d[k][j]);
```

这需要 $O(n^3 \log n)$ 次操作。如果按特定顺序执行这些经过两条边的松弛操作，一遍就够了。这就是著名的 [Floyd-Warshall 算法](https://en.wikipedia.org/wiki/Floyd%E2%80%93Warshall_algorithm)：

```c++
for (int k = 0; k < n; k++)
    for (int i = 0; i < n; i++)
        for (int j = 0; j < n; j++)
            d[i][j] = min(d[i][j], d[i][k] + d[k][j]);
```

有意思的是，用类似的方法将距离积向量化，再执行 $O(\log n)$ 次（[也许更少](https://arxiv.org/pdf/1904.01210.pdf)），虽然总共要做 $O(n^3 \log n)$ 次操作，却比朴素执行 $O(n^3)$ 次操作的 Floyd-Warshall 算法更快，尽管差距不大。

作为练习，试着加速这组三重 for 循环。它比普通矩阵乘法更棘手，因为迭代之间存在逻辑依赖，必须按特定顺序更新。但依然可以设计出[类似的内核和分块遍历顺序](https://github.com/sslotin/amh-code/blob/main/floyd/blocked.cc)，让整体速度达到原来的 30 到 50 倍。

## 致谢

最终算法最初由 Kazushige Goto 设计，是 GotoBLAS 和 OpenBLAS 的基础。作者本人在《[高性能矩阵乘法剖析](https://www.cs.utexas.edu/~flame/pubs/GotoTOMS_revision.pdf)》一文中做了更详细的介绍。

本文的讲解方式受到 Jukka Suomela 的《[并行计算机编程](http://ppc.cs.aalto.fi/)》课程启发。该课程通过一个[类似的案例](http://ppc.cs.aalto.fi/ch2/)讲解了如何加速距离积。
