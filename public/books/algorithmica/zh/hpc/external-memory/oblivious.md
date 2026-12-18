---
title: 缓存无关算法
weight: 7
---

在[外存模型](../model)中，高效算法可以分成两类。

- *缓存感知算法*在 $B$ 和 $M$ *已知*时能高效运行。
- *缓存无关算法*对*任意* $B$ 和 $M$ 都能高效运行。

例如，[外部归并排序](../sorting)属于缓存感知算法。要为 $k$ 路归并排序选择合适的 $k$，必须知道系统的存储特性，具体来说就是可用内存与块大小之比，因此它做不到缓存无关。

缓存无关算法的妙处在于，无需针对某一级缓存专门调优，就能自动在存储层次结构的各级上同时达到最优。本文将介绍这类算法在矩阵计算中的几个应用。

## 矩阵转置

假设有一个 $N \times N$ 的方阵 $A$，要对它做转置。直接照定义写出的朴素算法如下。

```cpp
for (int i = 0; i < n; i++)
    for (int j = 0; j < i; j++)
        swap(a[j * N + i], a[i * N + j]);
```

为了更清楚地展示访存操作，这里只用了一个指向存储区域起始位置的指针，省去了二维数组。

这段代码的写入顺序不连续，因此 I/O 复杂度为 $O(N^2)$。即使把内外层循环对调，也只是换了另一边的写入变得不连续，结果依旧。

### 算法

*缓存无关*算法利用了下面这个分块矩阵恒等式。

$$
\begin{pmatrix}
A & B \\
C & D
\end{pmatrix}^T=
\begin{pmatrix}
A^T & C^T \\
B^T & D^T
\end{pmatrix}
$$

有了它，就可以用分治法递归求解。

1. 把输入矩阵分成 4 个较小的矩阵。
2. 递归地转置每个子矩阵。
3. 交换右上角和左下角的两个结果矩阵，完成合并。

在矩阵上实现分治比在数组上稍复杂一些，但基本思路相同。为了避免显式复制子矩阵，可以通过“视图”直接访问它们。当数据能装进 L1 缓存时，就切换到朴素算法（若事先不知道缓存容量，可以选 $32 \times 32$ 这样的小规模作为阈值）。当 $n$ 为奇数时，矩阵无法等分成 4 块，还要小心处理边界。

```cpp
void transpose(int *a, int n, int N) {
    if (n <= 32) {
        for (int i = 0; i < n; i++)
            for (int j = 0; j < i; j++)
                swap(a[i * N + j], a[j * N + i]);
    } else {
        int k = n / 2;

        transpose(a, k, N);
        transpose(a + k, k, N);
        transpose(a + k * N, k, N);
        transpose(a + k * N + k, k, N);
        
        for (int i = 0; i < k; i++)
            for (int j = 0; j < k; j++)
                swap(a[i * N + (j + k)], a[(i + k) * N + j]);
        
        if (n & 1)
            for (int i = 0; i < n - 1; i++)
                swap(a[i * N + n - 1], a[(n - 1) * N + i]);
    }
}
```

这个算法的 I/O 复杂度为 $O(\frac{N^2}{B})$，因为每次合并只需访问约一半的内存块，每经过一个阶段，问题规模都会缩小。

如何把这段代码推广到一般的非方阵，就留给读者练习。

## 矩阵乘法

下面考虑稍微复杂一点的矩阵乘法。

$$
C_{ij} = \sum_k A_{ik} B_{kj}
$$

朴素算法就是把定义直接翻译成代码。

```cpp
// don't forget to initialize c[][] with zeroes
for (int i = 0; i < n; i++)
    for (int j = 0; j < n; j++)
        for (int k = 0; k < n; k++)
            c[i * n + j] += a[i * n + k] * b[k * n + j];
```

每次标量乘法都需要单独读一个块，总计要访问 $O(N^3)$ 个块。

一个广为人知的优化是先转置 $B$。

```cpp
for (int i = 0; i < n; i++)
    for (int j = 0; j < i; j++)
        swap(b[j][i], b[i][j])
// ^ or use our faster transpose from before

for (int i = 0; i < n; i++)
    for (int j = 0; j < n; j++)
        for (int k = 0; k < n; k++)
            c[i * n + j] += a[i * n + k] * b[j * n + k]; // <- note the indices
```

无论转置用的是朴素算法还是前面设计的缓存无关算法，转置其中一个矩阵后，乘法过程中的访存就全是顺序的了，总 I/O 复杂度为 $O(N^3/B + N^2)$。

看起来似乎已经到头了，其实还有改进空间。

### 算法

缓存无关的矩阵乘法与转置用的技巧基本相同。我们要不断切分数据，直到它能装进最靠近核心的缓存（即 $N^2 \leq M$）。对于矩阵乘法，这就相当于套用下面的公式。

$$
\begin{pmatrix}
A_{11} & A_{12} \\
A_{21} & A_{22} \\
\end{pmatrix} \begin{pmatrix}
B_{11} & B_{12} \\
B_{21} & B_{22} \\
\end{pmatrix} = \begin{pmatrix}
A_{11} B_{11} + A_{12} B_{21} & A_{11} B_{12} + A_{12} B_{22}\\
A_{21} B_{11} + A_{22} B_{21} & A_{21} B_{12} + A_{22} B_{22}\\
\end{pmatrix}
$$

实现起来稍微麻烦一些，因为现在一共要递归做 8 次矩阵乘法。

```cpp
void matmul(const float *a, const float *b, float *c, int n, int N) {
    if (n <= 32) {
        for (int i = 0; i < n; i++)
            for (int j = 0; j < n; j++)
                for (int k = 0; k < n; k++)
                    c[i * N + j] += a[i * N + k] * b[k * N + j];
    } else {
        int k = n / 2;

        // c11 = a11 b11 + a12 b21
        matmul(a,     b,         c, k, N);
        matmul(a + k, b + k * N, c, k, N);
        
        // c12 = a11 b12 + a12 b22
        matmul(a,     b + k,         c + k, k, N);
        matmul(a + k, b + k * N + k, c + k, k, N);
        
        // c21 = a21 b11 + a22 b21
        matmul(a + k * N,     b,         c + k * N, k, N);
        matmul(a + k * N + k, b + k * N, c + k * N, k, N);
        
        // c22 = a21 b12 + a22 b22
        mul(a + k * N,     b + k,         c + k * N + k, k, N);
        mul(a + k * N + k, b + k * N + k, c + k * N + k, k, N);

        if (n & 1) {
            for (int i = 0; i < n; i++)
                for (int j = 0; j < n; j++)
                    for (int k = (i < n - 1 && j < n - 1) ? n - 1 : 0; k < n; k++)
                        c[i * N + j] += a[i * N + k] * b[k * N + j];
        }
    }
}
```

由于实际性能还受许多其他因素影响，这里就不对这份实现做基准测试了，只在外存模型下分析其理论性能。

### 分析

算法的算术复杂度保持不变，因为递推式

$$
T(N) = 8 \cdot T(N/2) + \Theta(N^2)
$$

的解为 $T(N) = \Theta(N^3)$。

看起来我们只是“分”了，还没见到“治”的成效。再来看看 I/O 复杂度。

$$
T(N) = \begin{cases}
O(\frac{N^2}{B}) & N \leq \sqrt M & \text{(we only need to read it)} \\
8 \cdot T(N/2) + O(\frac{N^2}{B}) & \text{otherwise}
\end{cases}
$$

这个递推式的主要开销来自 $O((\frac{N}{\sqrt M})^3)$ 个递归基本情形，因此总复杂度为

$$
T(N) = O\left(\frac{(\sqrt{M})^2}{B} \cdot \left(\frac{N}{\sqrt M}\right)^3\right) = O\left(\frac{N^3}{B\sqrt{M}}\right)
$$

这比 $O(\frac{N^3}{B})$ 好得多。

### Strassen 算法

借鉴与 Karatsuba 算法类似的思路，可以把矩阵乘法分解为 7 次规模为 $\frac{n}{2}$ 的矩阵乘法。由主定理可知，这种分治算法的时间复杂度为 $O(n^{\log_2 7}) \approx O(n^{2.81})$，在外存模型下也有类似的渐近表现。

这种方法叫作 Strassen 算法。它同样把每个矩阵分成 4 块。

$$
\begin{pmatrix}
C_{11} & C_{12} \\
C_{21} & C_{22} \\
\end{pmatrix}
=\begin{pmatrix}
A_{11} & A_{12} \\
A_{21} & A_{22} \\
\end{pmatrix}
\begin{pmatrix}
B_{11} & B_{12} \\
B_{21} & B_{22} \\
\end{pmatrix}
$$

接下来，它先算出若干个 $\frac{N}{2} \times \frac{N}{2}$ 矩阵的中间乘积，再把它们组合成矩阵 $C$。

$$
\begin{aligned}
   M_1 &= (A_{11} + A_{22})(B_{11} + B_{22})   & C_{11} &= M_1 + M_4 - M_5 + M_7
\\ M_2 &= (A_{21} + A_{22}) B_{11}             & C_{12} &= M_3 + M_5
\\ M_3 &= A_{11} (B_{21} - B_{22})             & C_{21} &= M_2 + M_4
\\ M_4 &= A_{22} (B_{21} - B_{11})             & C_{22} &= M_1 - M_2 + M_3 + M_6
\\ M_5 &= (A_{11} + A_{12}) B_{22}
\\ M_6 &= (A_{21} - A_{11}) (B_{11} + B_{12})
\\ M_7 &= (A_{12} - A_{22}) (B_{21} + B_{22})
\end{aligned}
$$

有兴趣的话，简单代入一下就能验证这些公式。

据我所知，主流的高性能线性代数库都没有采用 Strassen 算法，不过已有[一些原型实现](https://arxiv.org/pdf/1605.01078.pdf)能在矩阵阶数超过约 2000 时取得不错的性能。

通过考虑更多子矩阵乘积，还能推广这一技巧，进一步降低渐近复杂度。研究者已经多次做到了这一点。截至 2020 年，世界纪录是 $O(n^{2.3728596})$。能否在 $O(n^2)$ 甚至只要求在 $O(n^2 \log^k n)$ 时间内完成矩阵乘法，仍是一个未解问题。

## 延伸阅读

想深入了解理论，可以读读 Erik Demaine 的《[缓存无关算法与数据结构](https://erikdemaine.org/papers/BRICS2002/paper.pdf)》。
