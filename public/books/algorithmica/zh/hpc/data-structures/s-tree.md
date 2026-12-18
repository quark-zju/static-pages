---
title: 静态 B 树
weight: 2
---

本节承接[上一节](../binary-search)。之前我们通过消除分支、改进内存布局来优化二分查找。这次仍然在有序数组中查找，不过每次可以读取和比较多个元素。

本节把为二分查找开发的技巧推广到*静态 B 树*，再利用 [SIMD 指令](/hpc/simd)进一步加速。具体来说，我们将设计两种新的隐式数据结构：

- [第一种](#b-tree-layout)采用 B 树的内存布局。视数组大小而定，速度最高为 `std::lower_bound` 的 8 倍，占用的空间与原数组相同，只需重新排列数组元素。
- [第二种](#b-tree-layout-1)采用 B+ 树的内存布局。速度最高为 `std::lower_bound` 的 15 倍，只多用 6% 至 7% 的内存。如果能保留原来的有序数组，索引本身只需占用**相当于原数组** 6% 至 7% 的内存。

传统 B 树带有指针，每个节点包含几百至几千个键，还留有空位。为与它们区分开来，我们把这两种具体的内存布局分别称为 *S 树*和 *S+ 树*[^name]。

[^name]: [与 B 树类似](https://en.wikipedia.org/wiki/B-tree#Origin)，“你越是琢磨 S 树里的 S 代表什么，就越能理解 S 树。”

<!--

Similar to how the B in B-trees stands for many thing in We even have more claim to it than Bayer had on B-tree: it is succinct, static, simd, my name, my surname.

- *S-tree*: an approach based on the implicit (pointer-free) B-layout accelerated with SIMD operations to perform search efficiently while using less memory bandwidth and is ~8x faster on small arrays and 5x faster on large arrays.
- *S+ tree*: an approach similarly based on the B+ layout and achieves up to 15x faster for small arrays and ~7x faster on large arrays. Uses 6-7% of the array memory.

There is a an obscure data structure in computer vision.

The last two approaches use SIMD, which technically disqualifies it from being binary search. This is technically not a drop-in replacement, since it requires some preprocessing, but I can't recall a lot of scenarios where you obtain a sorted array but can't spend linear time on preprocessing.

-->

据我所知，这比现有的[方法](http://kaldewey.com/pubs/FAST__SIGMOD10.pdf)有了显著改进。和以前一样，我们用 Clang 10 为 Zen 2 CPU 编译，但大多数其他平台，包括基于 Arm 的芯片，应该也能获得大致相同的性能提升。如果想在自己的机器上测试，可以使用最终实现的[单文件基准测试程序](https://github.com/sslotin/amh-code/blob/main/binsearch/standalone.cc)。

本文篇幅较长。由于还要作为[教材](/hpc/)中的案例，为便于教学，我们将逐步改进算法。如果你已经是行家，在几乎没有背景说明的情况下也能轻松读懂大量使用[内建函数](/hpc/simd/intrinsics)的代码，可以直接跳到[最终实现](#implicit-b-tree-1)。

## B 树布局

B 树允许节点拥有两个以上的子节点，从而推广了二叉搜索树的概念。$k$ 阶 B 树的每个节点最多可以按序存放 $B = (k - 1)$ 个键，以及最多 $k$ 个指向子节点的指针。对于每个子节点 $i$，其子树中的所有键都介于父节点的第 $(i - 1)$ 个和第 $i$ 个键之间（如果相应的键存在）。

![一棵 4 阶 B 树](../img/b-tree.jpg)

这种做法的主要优势在于，树高缩短为原来的几分之一，缩减倍数为 $\frac{\log_2 n}{\log_k n} = \frac{\log k}{\log 2} = \log_2 k$。同时，只要单个节点能装进一个[存储块](/hpc/external-memory/hierarchy/)，读取一个节点的耗时就基本不变。

B 树最初主要用于管理磁盘上的数据库。在磁盘上，随机读取一个字节的延迟与顺序读取接下来 1 MB 数据的耗时相当。这里我们把块大小定为 $B = 16$ 个元素，即 $64$ 字节，恰好是一条缓存行。与二分查找相比，树高和每次查询需要读取的缓存行总数都缩小了 $\log_2 17 \approx 4$ 倍。

### 隐式 B 树

在 B 树节点中存储和读取指针会浪费宝贵的缓存空间，降低性能。不过，插入和删除时要改变树的结构，指针不可或缺。如果没有更新，树的结构是*静态*的，就可以去掉指针，让它成为*隐式*数据结构。

一种办法是把 [Eytzinger 编号法](../binary-search#eytzinger-layout)推广到 $(B + 1)$ 叉树：

- 根节点的编号为 $0$。
- 节点 $k$ 有 $(B + 1)$ 个子节点，编号为 $\\{k \cdot (B + 1) + i + 1\\}$，其中 $i \in [0, B]$。

这样，只需分配一个大型二维数组来存储键，靠下标运算定位树中的子节点，额外内存只需 $O(1)$：

```c++
const int B = 16;

int nblocks = (n + B - 1) / B;
int btree[nblocks][B];

int go(int k, int i) { return k * (B + 1) + i + 1; }
```

<!-- todo: exact height -->

这种编号方式自然得到一棵完全或近乎完全的 B 树，树高为 $\Theta(\log_{B + 1} n)$。如果初始数组长度不是 $B$ 的倍数，就用该数据类型的最大值补齐最后一块。

### 构建

构建 B 树的方法类似于构建 Eytzinger 数组，遍历搜索树即可：

```c++
void build(int k = 0) {
    static int t = 0;
    if (k < nblocks) {
        for (int i = 0; i < B; i++) {
            build(go(k, i));
            btree[k][i] = (t < n ? a[t++] : INT_MAX);
        }
        build(go(k, B));
    }
}
```

这种做法之所以正确，是因为初始数组中的每个值都会复制到结果数组中的唯一位置。每向下进入一个子节点，$k$ 都要乘以 $(B + 1)$，所以树高为 $\Theta(\log_{B+1} n)$。

注意，这种编号法会造成轻微的不平衡。越靠左的子节点，子树可能越大。不过只有 $O(\log_{B+1} n)$ 个父节点会出现这种情况。

### 查找

要查找下界，就读出节点内的 $B$ 个键，找到第一个不小于 $x$ 的键 $a_i$，进入第 $i$ 个子节点，如此继续直到叶节点。找出这个键有多种办法。例如，可以在节点内做一次小规模的二分查找，迭代 $O(\log B)$ 次。也可以用 $O(B)$ 时间逐个比较，直到找到局部下界，运气好的话还能提前退出循环。

不过我们有 [SIMD](/hpc/simd) 可用。它不擅长处理分支，所以我们干脆把全部 $B$ 个元素都比较一遍，根据比较结果生成位掩码，再用 `ffs` 指令找出第一个不小于目标值的元素所对应的位：

```cpp
int mask = (1 << B);

for (int i = 0; i < B; i++)
    mask |= (btree[k][i] >= x) << i;

int i = __builtin_ffs(mask) - 1;
// now i is the number of the correct child node
```

可惜编译器还没聪明到能把这段代码[自动向量化](/hpc/simd/auto-vectorization/)，只能手动优化。用 AVX2 可以一次加载 8 个元素，与查找键比较，生成[向量掩码](/hpc/simd/masking/)，再用 `movemask` 提取标量掩码。下面用一个简化的例子来说明：

```center
       y = 4        17       65       103     
       x = 42       42       42       42      
   y ≥ x = 00000000 00000000 11111111 11111111
           ├┬┬┬─────┴────────┴────────┘       
movemask = 0011                               
           ┌─┘                                
     ffs = 3                                  
```

由于一次只能处理 8 个元素（半个块，也就是半条缓存行），必须把元素分成两组，再合并两个 8 位掩码。为了方便，可以把比较条件改成 `x > y`，先计算取反后的掩码：

```c++
typedef __m256i reg;

int cmp(reg x_vec, int* y_ptr) {
    reg y_vec = _mm256_load_si256((reg*) y_ptr); // load 8 sorted elements
    reg mask = _mm256_cmpgt_epi32(x_vec, y_vec); // compare against the key
    return _mm256_movemask_ps((__m256) mask);    // extract the 8-bit mask
}
```

现在只需调用两次这个函数，再合并掩码，就能处理整个块：

```c++
int mask = ~(
    cmp(x, &btree[k][0]) +
    (cmp(x, &btree[k][8]) << 8)
);
```

沿树下降时，对掩码调用 `ffs` 得到正确的子节点编号，再调用之前定义的 `go` 函数即可：

```c++
int i = __builtin_ffs(mask) - 1;
k = go(k, i);
```

最后返回结果时，最方便的做法是直接从最后访问的节点中取出 `btree[k][i]`。问题是，有时 $x$ 恰好大于节点内的所有键，局部下界就不存在（$i \ge B$）。理论上可以像 [Eytzinger 二分查找](../binary-search/#search-implementation)那样，在计算出最后一个下标*之后*再还原正确的元素。不过这次没有巧妙的位运算技巧可用，得做许多次[除以 17 的运算](/hpc/arithmetic/division)，速度很慢，几乎肯定不划算。

更简单的做法是，记住沿树下降时最后一次找到的局部下界，最终返回它：

```c++
int lower_bound(int _x) {
    int k = 0, res = INT_MAX;
    reg x = _mm256_set1_epi32(_x);
    while (k < nblocks) {
        int mask = ~(
            cmp(x, &btree[k][0]) +
            (cmp(x, &btree[k][8]) << 8)
        );
        int i = __builtin_ffs(mask) - 1;
        if (i < B)
            res = btree[k][i];
        k = go(k, i);
    }
    return res;
}
```

这个实现大幅领先之前所有的二分查找实现：

![](../img/search-btree.svg)

成绩已经很不错了，但还可以进一步优化。

### 优化

首先，给数组分配[大页](/hpc/cpu-cache/paging)内存：

```c++
const int P = 1 << 21;                        // page size in bytes (2MB)
const int T = (64 * nblocks + P - 1) / P * P; // can only allocate whole number of pages
btree = (int(*)[16]) std::aligned_alloc(P, T);
madvise(btree, T, MADV_HUGEPAGE);
```

对于较大的数组，性能略有提升：

![](../img/search-btree-hugepages.svg)

为了公平比较，理想情况下也该给[之前的所有实现](../binary-search)启用大页。不过影响不大，因为那些实现都采用了某种预取手段，能缓解这个问题。

准备工作完成，下面开始真正的优化。首先要尽可能把变量改为编译期常量，这样编译器就能把常量嵌入机器码、展开循环、简化算术运算，还能免费替我们做许多其他优化。具体来说，我们希望预先知道树高：

<!-- todo: maybe this can be computed simpler? -->

```c++
constexpr int height(int n) {
    // grow the tree until its size exceeds n elements
    int s = 0, // total size so far
        l = B, // size of the next layer
        h = 0; // height so far
    while (s + l - B < n) {
        s += l;
        l *= (B + 1);
        h++;
    }
    return h;
}

const int H = height(N);
```

<!--

```c++
constexpr std::pair<int, int> precalc(int n) {
    int s = 0, // total size
        l = B, // size of next layer
        h = 0; // height so far
    while (s + l - B < n) {
        s += l;
        l *= (B + 1);
        h++;
    }
    int r = (n - s + B - 1) / B; // remaining blocks on the last layer
    return {h, s / B + (r + B) / (B + 1) * (B + 1)};
}

const int [height, nblocks] = precalc(N);
```

-->

接着可以加快节点内下界的查找。之前分两块处理，每块 8 个元素，再合并两个 8 位掩码。现在改用 [packs](https://www.intel.com/content/www/us/en/docs/intrinsics-guide/index.html#ig_expand=3037,4870,6715,4845,3853,90,7307,5993,2692,6946,6949,5456,6938,5456,1021,3007,514,518,7253,7183,3892,5135,5260,3915,4027,3873,7401,4376,4229,151,2324,2310,2324,4075,6130,4875,6385,5259,6385,6250,1395,7253,6452,7492,4669,4669,7253,1039,1029,4669,4707,7253,7242,848,879,848,7251,4275,879,874,849,833,6046,7250,4870,4872,4875,849,849,5144,4875,4787,4787,4787,5227,7359,7335,7392,4787,5259,5230,5223,6438,488,483,6165,6570,6554,289,6792,6554,5230,6385,5260,5259,289,288,3037,3009,590,604,5230,5259,6554,6554,5259,6547,6554,3841,5214,5229,5260,5259,7335,5259,519,1029,515,3009,3009,3011,515,6527,652,6527,6554,288,3841,5230,5259,5230,5259,305,5259,591,633,633,5259,5230,5259,5259,3017,3018,3037,3018,3017,3016,3013,5144&text=_mm256_packs_epi32&techs=AVX,AVX2) 指令直接合并向量掩码，只需执行一次 `movemask` 就能提取结果：

```c++
unsigned rank(reg x, int* y) {
    reg a = _mm256_load_si256((reg*) y);
    reg b = _mm256_load_si256((reg*) (y + 8));

    reg ca = _mm256_cmpgt_epi32(a, x);
    reg cb = _mm256_cmpgt_epi32(b, x);

    reg c = _mm256_packs_epi32(ca, cb);
    int mask = _mm256_movemask_epi8(c);

    // we need to divide the result by two because we call movemask_epi8 on 16-bit masks:
    return __tzcnt_u32(mask) >> 1;
}
```

这条指令将两个寄存器中的 32 位整数转换为 16 位整数，装入一个寄存器。用在这里，正好把两个向量掩码合二为一。注意，我们调换了比较顺序，这样最后就不用给掩码取反，不过一开始必须把查找键减去[^float] 1 才能得到正确结果（否则实现的就是 `upper_bound`）。

[^float]: 如果键是[浮点数](/hpc/arithmetic/float)，先考虑一下 `upper_bound` 是否够用。若一定要用 `lower_bound`，给查找键减去 1 或机器 epsilon 都不行，必须[取前一个可表示的数](https://stackoverflow.com/questions/10160079/how-to-find-nearest-next-previous-double-value-numeric-limitsepsilon-for-give)。除了一些边界情况，基本做法就是把位模式重新解释为整数，减去 1，再重新解释为浮点数（由于 [IEEE-754 浮点数](/hpc/arithmetic/ieee-754)在内存中的存储方式，这招神奇地奏效了）。

问题在于，这条指令会以一种奇怪的方式交错排列，把结果按 `a1 b1 a2 b2` 的顺序写入，而我们想要的是 `a1 a2 b1 b2`。许多 AVX2 指令都有这个习惯。纠正顺序需要对结果向量做[置换](/hpc/simd/shuffling)，但可以在预处理时就对每个节点做置换，省去查询时的操作：

```c++
void permute(int *node) {
    const reg perm = _mm256_setr_epi32(4, 5, 6, 7, 0, 1, 2, 3);
    reg* middle = (reg*) (node + 4);
    reg x = _mm256_loadu_si256(middle);
    x = _mm256_permutevar8x32_epi32(x, perm);
    _mm256_storeu_si256(middle, x);
}
```

现在，每构建完一个节点就立即调用 `permute(&btree[k])`。交换中间元素大概还有更快的办法，不过目前预处理时间不太重要，先到这里。

这段新的 SIMD 代码明显快得多，因为多做一次 `movemask` 很慢，混合两个掩码也要好几条指令。可惜现在元素顺序变了，不能再直接用 `res = btree[k][i]` 更新结果。可以对 `i` 做些位运算来解决，但实际测试发现，查一张小表更快，还无须引入新分支：

```c++
const int translate[17] = {
    0, 1, 2, 3,
    8, 9, 10, 11,
    4, 5, 6, 7,
    12, 13, 14, 15,
    0
};

void update(int &res, int* node, unsigned i) {
    int val = node[translate[i]];
    res = (i < B ? val : res);
}
```

这个 `update` 过程要花一些时间，不过它不在迭代之间的关键路径上，所以对实际性能影响不大。

把这些步骤拼起来（略去其他几项小优化）：

```c++
int lower_bound(int _x) {
    int k = 0, res = INT_MAX;
    reg x = _mm256_set1_epi32(_x - 1);
    for (int h = 0; h < H - 1; h++) {
        unsigned i = rank(x, &btree[k]);
        update(res, &btree[k], i);
        k = go(k, i);
    }
    // the last branch:
    if (k < nblocks) {
        unsigned i = rank(x, btree[k]);
        update(res, &btree[k], i);
    }
    return res;
}
```

这一番折腾省下了约 15% 至 20% 的时间：

![](../img/search-btree-optimized.svg)

到目前为止，成果似乎不太令人满意，不过这些优化思路后面还能用上。

当前实现主要有两个问题：

- `update` 过程的成本相当高，尤其考虑到它多半派不上用场。每 17 次查询中，平均有 16 次能直接从最后一块取出结果。
- 迭代次数不固定，会引发与 [Eytzinger 二分查找](../binary-search/#removing-the-last-branch)类似的分支预测问题。这次也能从图上看出来，只是延迟峰值的周期变成了 $2^4$。

要解决这些问题，需要稍微调整一下布局。

## B+ 树布局

大多数时候，人们说起 B 树，其实指的是 *B+ 树*。这种变体将节点分成两类：

- *内部节点*最多存储 $B$ 个键和 $(B + 1)$ 个指向子节点的指针。第 $i$ 个键总是等于第 $(i + 1)$ 个子节点所对应子树中的最小键。
- *数据节点*又称*叶节点*，最多存储 $B$ 个键，还存有指向下一个叶节点的指针。如果用这种结构实现键值映射，还可以为每个键存放一个关联值。

这种做法的优点包括查找更快（内部节点只存键，不存关联值），以及可以快速遍历一个区间内的条目（沿着指向下一个叶节点的指针前进）。代价是要多占一些内存，因为内部节点中得保存键的副本。

![一棵 4 阶 B+ 树](../img/bplus.png)

回到我们的应用场景，这种布局能解决前面提到的两个问题：

- 所求的下界要么是最后到达的节点内的局部下界，要么是下一个叶节点的首键。因此无须在每次迭代时调用 `update`。
- B+ 树从根部向上生长，而非从叶节点向下生长，所以所有叶节点的深度都相同，无须分支。 <!-- todo: elaborate on that -->

缺点是这种布局不再*紧凑*。存储内部节点需要额外的内存，确切地说，约为原数组大小的 $\frac{1}{16}$。不过换来的性能提升完全值得。

### 隐式 B+ 树

为了把指针运算写得更清楚，我们把整棵树存入同一个一维数组。为了尽量减少运行时的下标计算，我们把每一层连续存放在数组中，并用编译时算好的偏移量寻址。第 `h` 层编号为 `k` 的节点，其键从 `btree[offset(h) + k * B]` 开始存放，第 `i` 个子节点则位于 `btree[offset(h - 1) + (k * (B + 1) + i) * B]`。

要实现这些操作，还需要几个 `constexpr` 函数：

```c++
// number of B-element blocks in a layer with n keys
constexpr int blocks(int n) {
    return (n + B - 1) / B;
}

// number of keys on the layer previous to one with n keys
constexpr int prev_keys(int n) {
    return (blocks(n) + B) / (B + 1) * B;
}

// height of a balanced n-key B+ tree
constexpr int height(int n) {
    return (n <= B ? 1 : height(prev_keys(n)) + 1);
}

// where the layer h starts (layer 0 is the largest)
constexpr int offset(int h) {
    int k = 0, n = N;
    while (h--) {
        k += blocks(n) * B;
        n = prev_keys(n);
    }
    return k;
}

const int H = height(N);
const int S = offset(H); // the tree size is the offset of the (non-existent) layer H

int *btree; // the tree itself is stored in a single hugepage-aligned array of size S
```

注意，各层按逆序存储，但每层内的节点及其中的数据仍按从左到右的顺序存放。层号也自下而上排列，叶节点在第 0 层，根节点在第 `H - 1` 层。这些约定没有特别的理由，只是代码写起来稍方便些。

### 构建

从有序数组 `a` 构建树时，先把它复制到第 0 层，并用无穷大补齐：

```c++
memcpy(btree, a, 4 * N);

for (int i = N; i < S; i++)
    btree[i] = INT_MAX;
```

接着逐层构建内部节点。要确定每个键的值，先进入它右边的子树，之后一直向左走，直到到达叶节点，再取叶节点的首键。它就是这棵子树中的最小键：

```c++
for (int h = 1; h < H; h++) {
    for (int i = 0; i < offset(h + 1) - offset(h); i++) {
        // i = k * B + j
        int k = i / B,
            j = i - k * B;
        k = k * (B + 1) + j + 1; // compare to the right of the key
        // and then always to the left
        for (int l = 0; l < h - 1; l++)
            k *= (B + 1);
        // pad the rest with infinities if the key doesn't exist 
        btree[offset(h) + i] = (k * B < N ? btree[k * B] : INT_MAX);
    }
}
```

最后收个尾，对内部节点中的键做置换，以便更快地查找：

```c++
for (int i = offset(1); i < S; i += B)
    permute(btree + i);
```

我们从 `offset(1)` 开始，特意跳过叶节点，保留原数组的排序。原因是，一旦置换了键，就得像 `update` 那样做复杂的下标转换，而作为最后一步时，它会落在关键路径上。因此，唯独这一层改回最初通过混合掩码求局部下界的做法。

### 查找

查找过程比 B 树布局更简单了。无须执行 `update`，迭代次数也固定了，只是最后一轮要特殊处理：

```c++
int lower_bound(int _x) {
    unsigned k = 0; // we assume k already multiplied by B to optimize pointer arithmetic
    reg x = _mm256_set1_epi32(_x - 1);
    for (int h = H - 1; h > 0; h--) {
        unsigned i = permuted_rank(x, btree + offset(h) + k);
        k = k * (B + 1) + i * B;
    }
    unsigned i = direct_rank(x, btree + k);
    return btree[k + i];
}
```

换成 B+ 布局的收益相当可观，S+ 树的速度是优化后的 S 树的 1.5 至 3 倍：

![](../img/search-bplus.svg)

图右端的尖峰是因为 L1 TLB 容量不够。它有 64 个表项，最多能覆盖 64 × 2 = 128 MB 数据，恰好是存储 `2^25` 个整数所需的空间。S+ 树有约 7% 的额外内存开销，因此稍早一些就碰到了上限。

### 与 `std::lower_bound` 比较

从二分查找一路走来，我们已经取得了很大进展：

![](../img/search-all.svg)

在这样的尺度下，看相对加速比更有意义：

![](../img/search-relative.svg)

图左端出现陡降，是因为 `std::lower_bound` 的运行时间随数组大小平滑增长，而 S+ 树的运行时间在局部保持不变，只有在需要新增一层时才会跳升。

有个重要的细节我们还没讨论。测到的其实是*吞吐量的倒数*，即执行大量查询所用的总时间除以查询次数，这与实际延迟有所区别：

```c++
clock_t start = clock();

for (int i = 0; i < m; i++)
    checksum ^= lower_bound(q[i]);

float seconds = float(clock() - start) / CLOCKS_PER_SEC;
printf("%.2f ns per query\n", 1e9 * seconds / m);
```

要测量*实际*延迟，需要在循环的相邻迭代之间引入依赖，保证上一次查询完成后，下一次查询才能开始：

```c++
int last = 0;

for (int i = 0; i < m; i++) {
    last = lower_bound(q[i] ^ last);
    checksum ^= last;
}
```

从实际延迟来看，加速比就没那么惊人了：

![](../img/search-relative-latency.svg)

S+ 树的性能提升很大程度上来自消除分支和尽量减少访存请求。这样能让更多相邻查询重叠执行，从结果来看，平均约有三次查询同时进行。

<!-- grouping requests together explicitly? -->

除了做高频交易的人，可能没什么人关心实际延迟。大家哪怕嘴上说的是“延迟”，实际测的也往往是吞吐量。不过，要预测用户应用中可能获得的加速比，仍要考虑这个区别。

### 变体与进一步优化

<!--

Bloated:

```c++
void permute32(int *node) {
    // a b c d 1 2 3 4 -> (a c) (b d) (1 3) (2 4) -> (a c) (1 3) (b d) (2 4)
    reg x = _mm256_load_si256((reg*) (node + 8));
    reg y = _mm256_load_si256((reg*) (node + 16));
    _mm256_storeu_si256((reg*) (node + 8), y);
    _mm256_storeu_si256((reg*) (node + 16), x);
    permute16(node);
    permute16(node + 16);
}

unsigned permuted_rank32(reg x, int *node) {
    reg a = _mm256_load_si256((reg*) node);
    reg b = _mm256_load_si256((reg*) (node + 8));
    reg c = _mm256_load_si256((reg*) (node + 16));
    reg d = _mm256_load_si256((reg*) (node + 24));

    reg ca = _mm256_cmpgt_epi32(a, x);
    reg cb = _mm256_cmpgt_epi32(b, x);
    reg cc = _mm256_cmpgt_epi32(c, x);
    reg cd = _mm256_cmpgt_epi32(d, x);

    reg cab = _mm256_packs_epi32(ca, cb);
    reg ccd = _mm256_packs_epi32(cc, cd);
    reg cabcd = _mm256_packs_epi16(cab, ccd);
    unsigned mask = _mm256_movemask_epi8(cabcd);

    return __tzcnt_u32(mask);
}
```

```c++
unsigned rank32(reg x, int *node) {
    unsigned mask = cmp(x, node)
                  | (cmp(x, node + 8) << 8)
                  | (cmp(x, node + 16) << 16)
                  | (cmp(x, node + 24) << 24);
```

That's it. This implementation should outperform even the [state-of-the-art indexes](http://kaldewey.com/pubs/FAST__SIGMOD10.pdf) used in high-performance databases, though it's mostly due to the fact that data structures used in real databases have to support fast updates while we don't.

The problem has more dimensions.

-->

要减少每次查询的访存次数，可以增大块。一个 32 元素节点占两条缓存行和四个 AVX2 寄存器。在其中查找局部下界时，可以用[类似的技巧](https://github.com/sslotin/amh-code/blob/a74495a2c19dddc697f94221629c38fee09fa5ee/binsearch/bplus32.cc#L94)，通过两条 `packs_epi32` 和一条 `packs_epi16` 合并掩码。

还可以尝试控制树的各层分别驻留在哪一级缓存中，以提高缓存利用率。具体办法是把节点预取到[指定层级](/hpc/cpu-cache/prefetching/#software-prefetching)，并在查询时使用[非临时性读取](/hpc/cpu-cache/bandwidth/#bypassing-the-cache)。

我针对这些优化实现了两个版本，一个把块大小改为 32，另一个在最后一次读取时采用非临时性读取。两者都没能提高吞吐量：

![](../img/search-bplus-other.svg)

……不过确实降低了延迟：

![](../img/search-latency-bplus.svg)

以下几个想法我还没能实现，但认为很有前景：

- 让不同层采用不同的块大小。增加一层每节点 32 个元素的开销，比增加两个单独层级的开销小。此外，根节点经常没填满，有时也许只需容纳 8 个键，甚至只需一个。针对给定数组大小选出最优的分层配置，应该能消除相对加速比曲线中的尖峰，使它更接近自己的上包络线。
  
  我知道怎样用代码生成来做到这一点，但我希望找到一个通用方案，所以尝试用现代 C++ 的功能来[实现](
https://github.com/sslotin/amh-code/blob/main/binsearch/bplus-adaptive.cc)，但这样一来编译器就无法生成最优代码。
- 把节点和它下面一两代的后代节点放在一组（约 300 个节点、5000 个键），使它们在内存中彼此靠近，思路类似于 [FAST](http://kaldewey.com/pubs/FAST__SIGMOD10.pdf) 所说的分层分块。这能减轻 TLB 未命中的影响，也可能降低延迟，因为内存控制器预期接下来还会有附近的读取请求，可能会让 [RAM 行缓冲区](/hpc/cpu-cache/aos-soa/#ram-specific-timings)保持打开。
- 有选择地在某些层使用预取。除了有 $\frac{1}{17}$ 的概率直接取到所需节点，如果数据总线空闲，硬件预取器还可能顺带取来一些相邻节点。这样做对 TLB 和行缓冲区也有与分块相同的效果。

其他可以尝试的小优化包括：

- 如果只需要下标，不需要值，也可以对最后一层节点中的键做置换。
- 把各层的存储顺序调转过来，改为从左到右，让最前面的几层位于同一页。
- 用汇编重写整个实现，因为编译器似乎不太擅长处理指针运算。
- 用[混合](/hpc/simd/masking)代替 `packs`。可以把节点中的键按奇偶位置分组（`[1 3 5 7] [2 4 6 8]`），与查找键比较，再把第一个寄存器掩码的低 16 位和第二个寄存器掩码的高 16 位混合起来。许多架构上混合稍快一些，而且打包与混合使用的端口集合不同，交替使用也许会有帮助。（感谢 Hacker News 上的 Const-me [提出](https://news.ycombinator.com/item?id=30381912)这个建议。）
- 用 [popcount](/hpc/simd/shuffling/#shuffles-and-popcount) 代替 `tzcnt`。下标 `i` 等于小于 `x` 的键的个数，所以可以把 `x` 与所有键比较，任意合并向量掩码，调用 `maskmov`，再用 `popcnt` 统计置位的个数。这样就无须按任何特定顺序存储键，既能省掉置换步骤，也能把这个过程用于最后一层。
- 把第 $i$ 个键改为第 $i$ 个子节点所对应子树的*最大*键，取代第 $(i + 1)$ 个子节点所对应子树的*最小*键。这样不影响正确性，还能保证结果就在最后访问的节点中，无须再去取下一个相邻节点的首个元素，从而减少一些缓存行读取。   

注意，目前的实现专为 AVX2 编写，移植到其他平台可能需要较大的改动。把它移植到支持 AVX-512 的 Intel CPU 和支持 128 位 NEON 的 Arm CPU 上会很有意思，后者可能要用一些[技巧](https://github.com/WebAssembly/simd/issues/131)才能实现。

<!--

Mobile and some older CPUs only have 128-bit wide registers, and some high-end CPUs have 512-bit registers. and some computers even have different cache line size. NEON would require some [trickery](https://github.com/WebAssembly/simd/issues/131)

-->

如果实现这些优化，性能再提高 10% 至 30%，在某些平台上处理大数组时速度超过 `std::lower_bound` 的 10 倍，我也不会惊讶。

### 用作动态树

与 `std::set` 等基于指针的树相比，优势更加明显。基准测试中，我们插入相同的元素（不统计插入耗时），再执行相同的下界查询，S+ 树的速度最高可达对方的 30 倍： 

![](../img/search-set-relative.svg)

这表明，用同样的方法很可能也能大幅提高*动态*搜索树的性能。

为验证这一猜想，我给每个节点加上一个含 17 个下标的数组，指向各个子节点应在的位置。沿树下降时，通过这个数组找到子节点，取代通常的隐式编号。该数组与树分开存储，没有对齐，甚至没有放在大页上。唯一的优化是预取节点的第一个和最后一个指针。

我还加入了 [Abseil 的 B 树](https://abseil.io/blog/20190812-btree)作为对照，这是我知道的唯一一种广泛使用的 B 树实现。它的表现只比 `std::lower_bound` 略好，而带指针的 S+ 树在大数组上能快到约 15 倍：

<!--

My next priorities is to adapt it to segment trees, which I know how to do, and to B-trees, which I don't exactly know how to do. But comparing to `std::set` hints that there may be up to 30x improvements:

`absl::btree_set`, the only widely-used B-tree implementation I know, is just slightly faster than binary search.

-->

![](../img/search-set-relative-all.svg)

当然，这样比较并不公平，因为实现动态搜索树还要考虑更多维度的问题。

我们还得实现更新操作。它的效率不会那么高，为此还得牺牲一些扇出。不过，视你如何定义“更快”而定，速度达到 `std::set` 的 10 到 20 倍、`absl::btree_set` 的 3 到 5 倍似乎仍有可能。这也是我们[接下来要尝试](../b-tree)的事情之一。


<!--

A ~15x improvement is definitely worth it — and the memory overhead is not large, as we only need to store pointers (indices, actually) for internal nodes. It may be higher, because we need to fetch two separate memory blocks, or lower, because we need to handle updates somehow. Either way, this will be an interesting optimization problem.

though it's mostly due to the fact that data structures used in real databases have to support fast updates while we don't.

The problem has more dimensions.

-->

### 致谢

置换后查找 16 个元素的技巧，来自 Cory Nelson 在 [Stack Overflow 上的这篇回答](https://stackoverflow.com/questions/20616605/using-simd-avx-sse-for-tree-traversal)。

<!--

I stole some pictures from blogs and I can't find the originals.

-->


