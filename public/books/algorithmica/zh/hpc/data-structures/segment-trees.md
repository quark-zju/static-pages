---
title: 线段树
weight: 4
published: true
---

[优化](../s-tree)[二分查找](../binary-search)时积累的经验可以用到许多数据结构上。

前几次我们都在优化 STL 中的东西，这次把目光转向*线段树*。大多数*普通*程序员，甚至多数计算机科学研究人员[^tcs]，可能都不熟悉这种数据结构。但由于速度快、实现简单，它在编程竞赛中[应用极为广泛](https://www.google.com/search?q=segment+tree+site%3Acodeforces.com&newwindow=1&sxsrf=APq-WBuTupSOnSn9JNEHhaqtmv0Uq0eogQ%3A1645969931499&ei=C4IbYrb2HYibrgS9t6qgDQ&ved=0ahUKEwj2p8_og6D2AhWIjYsKHb2bCtQQ4dUDCA4&uact=5&oq=segment+tree+site%3Acodeforces.com&gs_lcp=Cgdnd3Mtd2l6EAM6BwgAEEcQsAM6BwgAELADEEM6BAgjECc6BAgAEEM6BQgAEIAEOgYIABAWEB46BQghEKABSgQIQRgASgQIRhgAUMkFWLUjYOgkaANwAXgAgAHzAYgB9A-SAQYxNS41LjGYAQCgAQHIAQrAAQE&sclient=gws-wiz)。

[^tcs]: 理论计算机科学文献很少提到线段树，因为它相对较新（约在 2000 年发明），能做的事基本上[其他二叉树](https://en.wikipedia.org/wiki/Tree_(data_structure))也能做，而且在*渐近复杂度*上没有优势。不过实际运行时，它往往快得多。

（如果你已经了解背景，可以直接跳到[最后一节](#wide-segment-trees)看本文的新成果，速度达到树状数组的 4 至 12 倍的*宽线段树*。）

### 动态前缀和

<!--

This is a long article, and to make it less long, we will mostly be focusing on its simplest application -->

线段树很有意思，能做许多不同的事。不过本文只关注其中最简单又不失趣味的应用，即*动态前缀和问题*：

```cpp
void add(int k, int x); // react to a[k] += x (zero-based indexing)
int sum(int k);         // return the sum of the first k elements (from 0 to k - 1)
```

由于要支持两种操作，优化时就要考虑多个维度，最优解取决于操作的分布。例如，若其中一种操作极少出现，我们只需优化另一种，事情就相对简单了：

- 如果只关心*更新数组*的成本，就按原样存储数组，每次收到 `sum` 查询时直接[求和](/hpc/simd/reduction)。
- 如果只关心*查询前缀和*的成本，就预先存好前缀和，每次更新时都[从头全部重算](/hpc/algorithms/prefix)。

这两个方案都能用 $O(1)$ 的工作量完成一种操作，另一种却要 $O(n)$。当两种操作的频率相近时，可以牺牲一种操作的部分性能来提高另一种的性能。线段树恰好能做到这一点，让两种操作的工作量都达到 $O(\log n)$，取得平衡。

### 线段树的结构

线段树的基本思路如下：

- 计算整个数组的和，记在某个地方；
- 把数组分成两半，分别求和，也记下来；
- 再把每一半分成两半，算出四个和，照样记下来；
- ……如此递归，直到区间长度为一。

这些算出的子区间之和在逻辑上可以表示成一棵二叉树，这就是所谓的*线段树*：

![线段树中与 sum(11) 和 add(10) 操作有关的节点已高亮标出](../img/segtree-path.png)

线段树有几个很好的性质：

- 若底层数组有 $n$ 个元素，线段树恰好有 $(2n - 1)$ 个节点，其中 $n$ 个叶节点、$(n - 1)$ 个内部节点。这是因为每个内部节点把一个区间一分为二，完全拆分原区间 $[0, n-1]$ 只需进行 $(n - 1)$ 次这样的划分。
- 树高为 $\Theta(\log n)$。从根开始，每向下一层，节点数量大致翻倍，节点所对应的区间长度大致减半。
- 任意区间都能拆成 $O(\log n)$ 个互不相交的区间，每个都对应线段树中的一个节点。每层最多取两个节点就够了。

即使 $n$ 不是 2 的幂，最后一层可能没填满，这些性质也依然成立。第一条性质使我们只需 $O(n)$ 的内存就能存储整棵树，后两条则让我们能在 $O(\log n)$ 时间内解决问题：

- 处理 `add(k, x)` 时，把 `x` 加到所有对应区间包含元素 `k` 的节点上。前面已经说明，这样的节点只有 $O(\log n)$ 个。
- 回答 `sum(k)` 时，找到一组对应区间恰好拼成前缀 `[0, k)` 的节点，再把存储在其中的值加起来。前面也已说明，这样的节点至多有 $O(\log n)$ 个。

不过以上都还只是理论。稍后我们将看到，这种数据结构的实现方式多得惊人。

<!--

Note that by the same logic that each prefix can be covered by $O(\log n)$ nodes, each possible segment can also be covered by $O(\log n)$ nodes: you just possibly need at most two of them on each level. This lets us compute sums on any segment, although in this article we are not going to do it, instead reducing it to computing two prefix sums (from the right border, and the subtracting the prefix sum on the left border).

This is a general idea. Many different implementations possible, which we will explore one by one in this article.

Segment trees are built recursively: build a tree for left and right halves and merge results to get root.

Depending on the relative frequencies of the query types, the optimal solution may differ.

One way to do this is through a trick commonly called *square root decomposition*: we split the array (of size $n$) into blocks of approximately $\sqrt n$ elements,

sqrt

Enable [hugepages](/hpc/cpu-cache/paging) system-wide and forget about it.

Most of examples in this section are about optimizing some algorithms that are either included in standard library or take under 10 lines of code to implement naively, but we will start off with a bit more obscure example.

There are many things segment trees can do. Persistent structures, computational geometry. But for most of this article, we will focus on the dynamic (as opposed to static) prefix sum problem.

Segment trees are used for windowing queries or range queries in general, either by themselves or as part of a larger algorithm.

Functional programming, e.g., for implementing persistent arrays and derived structures.

-->

### 基于指针的实现

实现线段树最直接的做法，是把所有需要的信息都显式存放在节点中，包括数组区间的边界、区间和以及指向子节点的指针。

如果是在上“面向对象编程入门”课，我们大概会这样递归实现线段树：

```c++
struct segtree {
    int lb, rb;                         // the range this node is responsible for 
    int s = 0;                          // the sum of elements [lb, rb)
    segtree *l = nullptr, *r = nullptr; // pointers to its children

    segtree(int lb, int rb) : lb(lb), rb(rb) {
        if (lb + 1 < rb) { // if the node is not a leaf, create children
            int m = (lb + rb) / 2;
            l = new segtree(lb, m);
            r = new segtree(m, rb);
        }
    }

    void add(int k, int x) { /* react to a[k] += x */ }
    int sum(int k) { /* compute the sum of the first k elements */ }
};
```

如果要在已有数组上建树，可以把构造函数的主体改成这样：

```c++
if (lb + 1 == rb) {
    s = a[lb]; // the node is a leaf -- its sum is just the element a[lb]
} else {
    int t = (lb + rb) / 2;
    l = new segtree(lb, t);
    r = new segtree(t, rb);
    s = l->s + r->s; // we can use the sums of children that we've just calculated
}
```

我们不太关心建树时间。为减轻理解负担，后续实现一律假设数组初始值全为零。

现在实现 `add`，只需沿树下降直到叶节点，沿途给各节点的 `s` 字段加上增量：

```c++
void add(int k, int x) {
    s += x;
    if (l != nullptr) { // check whether it is a leaf node
        if (k < l->rb)
            l->add(k, x);
        else
            r->add(k, x);
    }
}
```

<!--

We can do largely the same with the prefix sum query, adding the sum stored in the left node each time we go right:

-->

计算区间和时，可以先检查查询区间是否完全覆盖当前区间，或者与之完全不相交。这两种情况都能立即返回当前节点的结果。否则就把查询递归地交给子节点，让它们自己处理：

```c++
int sum(int lq, int rq) {
    if (rb <= lq && rb <= rq) // if we're fully inside the query, return the sum
        return s;
    if (rq <= lb || lq >= rb) // if we don't intersect with the query, return zero
        return 0;
    return l->sum(lq, rq) + r->sum(lq, rq);
}
```

这个函数总共访问 $O(\log n)$ 个节点，因为只有当节点区间与查询区间部分重叠时才会递归到子节点，而这样的区间至多有 $O(\log n)$ 个。

求*前缀和*时，查询的左边界总是零，所以检查条件可以简化：

```c++
int sum(int k) {
    if (rb <= k)
        return s;
    if (lb >= k)
        return 0;
    return l->sum(k) + r->sum(k);
}
```

由于有两种操作，我们也有两组曲线要看：

![](../img/segtree-pointers.svg)

从软件工程实践来看，这个面向对象的实现相当不错。但以下几个问题让它的性能非常糟糕：

- 两种操作都用了[递归](/hpc/architecture/functions)，尽管 `add` 可以做尾调用优化。
- 两种操作都有难以预测的[分支](/hpc/pipelining/branching)，会导致 CPU 流水线停顿。
- 节点存储了额外的元数据。结构体占用 $4+4+4+8+8=28$ 字节，为了[内存对齐](/hpc/cpu-cache/alignment)还要填充到 32 字节，真正用来保存整数和的却只需 4 字节。
- 最重要的是，存在大量[指针追逐](/hpc/cpu-cache/latency)。明明单凭查询就能预先推断出需要哪些区间，却必须先读取指向子节点的指针，才能进入相应的子节点。

指针追逐的影响比其他所有问题大了好几个数量级。要消除它，就得去掉指针，把数据结构改为*隐式*的。

### 隐式线段树

线段树也是二叉树，因此可以用 [Eytzinger 布局](../binary-search#eytzinger-layout)把所有节点存进一个大数组里，用下标运算代替显式指针来遍历。

更正式地说，规定节点 $1$ 为根，保存整个数组 $[0, n)$ 的和。然后对每个对应区间 $[l, r]$ 的节点 $v$，定义如下：

- 节点 $2v$ 为其左孩子，对应区间 $[l, \lfloor \frac{l+r}{2} \rfloor)$；
- 节点 $(2v+1)$ 为其右孩子，对应区间 $[\lfloor \frac{l+r}{2} \rfloor, r)$。

当 $n$ 是 2 的幂时，这种布局能把整棵树存放得非常紧凑：

![隐式线段树的内存布局，高亮部分是与前图相同的查询路径](../img/segtree-layout.png)

但当 $n$ 不是 2 的幂时，布局就不再紧凑了。无论怎样划分区间，节点总数仍恰好为 $(2n - 1)$，但它们不再与 $[1, 2n)$ 范围内的下标一一对应。

例如，在一棵大小为 $17 = 2^4 + 1$ 的线段树中，一路向下走到最右侧的叶节点，看看会发生什么：

- 从编号为 $1$ 的根节点开始，它表示区间 $[0, 16]$；
- 走到节点 $3 = 2 \times 1 + 1$，表示区间 $[8, 16]$；
- 走到节点 $7 = 2 \times 2 + 1$，表示区间 $[12, 16]$；
- 走到节点 $15 = 2 \times 7 + 1$，表示区间 $[14, 16]$；
- 走到节点 $31 = 2 \times 15 + 1$，表示区间 $[15, 16]$；
- 最后到达节点 $63 = 2 \times 31 + 1$，表示区间 $[16, 16]$。

由于 $63 > 2 \times 17 - 1 = 33$，布局中出现了一些空位。不过树的结构没变，树高仍为 $O(\log n)$。暂时可以忽略这个问题，分配一个更大的数组来存储节点。可以证明，最右叶节点的下标永远不会超过 $4n$，所以分配这么多位置总是够用的：

```c++
int t[4 * N]; // contains the node sums
```

现在要实现 `add`，可以写一个类似的递归函数，用下标运算替换指针。由于节点中也不再存储区间边界，每次递归调用时都要重新计算边界并作为参数传入：

```c++
void add(int k, int x, int v = 1, int l = 0, int r = N) {
    t[v] += x;
    if (l + 1 < r) {
        int m = (l + r) / 2;
        if (k < m)
            add(k, x, 2 * v, l, m);
        else
            add(k, x, 2 * v + 1, m, r);
    }
}
```

前缀和查询的实现大体相同：

```c++
int sum(int k, int v = 1, int l = 0, int r = N) {
    if (l >= k)
        return 0;
    if (r <= k)
        return t[v];
    int m = (l + r) / 2;
    return sum(k, 2 * v, l, m)
         + sum(k, 2 * v + 1, m, r);
}
```

在递归函数里把五个变量传来传去显得有些笨拙，但从性能收益来看显然值得：

![](../img/segtree-topdown.svg)

除了内存占用少得多、更容易放进 CPU 缓存以外，这个实现最大的优点是可以利用[访存并行性](/hpc/cpu-cache/mlp)，并行读取所需节点，大幅缩短两种操作的运行时间。

要进一步提高性能，可以：

- 手动优化下标运算（比如注意到无论如何都要把 `v` 乘以 `2`）；
- 显式地用二进制移位代替除以二（因为[编译器有时无法自行完成这种替换](/hpc/compilation/contracts/#arithmetic)）；
- 最重要的是，去掉[递归](/hpc/architecture/functions)，改成纯迭代实现。

由于 `add` 是尾递归函数，且没有返回值，很容易改成单个 `while` 循环：

```c++
void add(int k, int x) {
    int v = 1, l = 0, r = N;
    while (l + 1 < r) {
        t[v] += x;
        v <<= 1;
        int m = (l + r) >> 1;
        if (k < m)
            r = m;
        else
            l = m, v++;
    }
    t[v] += x;
}
```

对 `sum` 查询做同样的改写稍难一些，因为有两次递归调用。关键在于，`k` 只能落在其中一半里，所以这两次调用中必有一次会立即返回。只要在沿树下降前先做这个判断即可：

```c++
int sum(int k) {
    int v = 1, l = 0, r = N, s = 0;
    while (true) {
        int m = (l + r) >> 1;
        v <<= 1;
        if (k >= m) {
            s += t[v++];
            if (k == m)
                break;
            l = m;
        } else {
            r = m;
        }
    }
    return s;
}
```

更新操作的性能提升不大（因为原来是尾递归，编译器已经做过类似优化），但在各种问题规模下，前缀和查询的运行时间都缩短了大约一半：

![](../img/segtree-iterative.svg)

这个实现仍有一些问题。内存用量最高可达必要用量的两倍，存在代价高昂的[分支](/hpc/pipelining/branching)，每轮迭代还要维护并重新计算数组边界。要解决这些问题，得稍微换个思路。

### 自底向上的实现

我们来重新定义隐式线段树的布局。这次先强制给所有叶节点分配 $[n, 2n)$ 范围内的编号，再递归地把节点 $k$ 的父节点定义为节点 $\lfloor \frac{k}{2} \rfloor$，由此反推整棵树的结构。

这种结构与之前基本一样。从任意节点出发，反复把编号除以二取整，仍能到达根（节点 $1$）。每个节点也仍然最多只有两个孩子，即 $2k$ 和 $(2k + 1)$，因为其他编号除以二向下取整后得到的父节点编号都不同。好处在于，我们强制叶节点从 $n$ 开始连续存放，因此数组只要原来一半大：

```c++
int t[2 * N];
```

当 $n$ 是 2 的幂时，树的结构和之前完全一样。实现操作时可以利用这种自底向上的思路，从第 $k$ 个叶节点出发（下标就是 $N + k$），沿树向上走到根：

```c++
void add(int k, int x) {
    k += N;
    while (k != 0) {
        t[k] += x;
        k >>= 1;
    }
}
```

要计算子区间 $[l, r)$ 的和，可以用两个指针分别指向尚待累加的首尾元素。每加入一个节点，就相应地递增左指针或递减右指针，直到二者汇合于同一个节点（即最近公共祖先）：

```c++
int sum(int l, int r) {
    l += N;
    r += N - 1;
    int s = 0;
    while (l <= r) {
        if ( l & 1) s += t[l++]; // l is a right child: add it and move to a cousin
        if (~r & 1) s += t[r--]; // r is a left child: add it and move to a cousin
        l >>= 1, r >>= 1;
    }
    return s;
}
```

令人意外的是，即使 $n$ 不是 2 的幂，两种操作也都能正确运行。要理解其中的原因，不妨看看一棵含 13 个元素的线段树：

![](../img/segtree-permuted.png)

最后一层的起始下标总是 2 的幂。若数组大小不是 2 的幂，叶节点序列开头的一段就会绕到树的右侧。神奇的是，这一点并没有给我们的实现带来麻烦：

- `add` 操作照常更新祖先节点，即使其中一些节点对应的是数组的一段前缀加一段后缀，而非连续的子区间。
- `sum` 查询仍然能算出正确的子区间和。即使 `l` 位于绕到右侧的前缀中，在逻辑上处于 `r` 的“右边”，最终 `l` 也会到达某一层的最后一个节点。一旦自增，它就会突然跳到下一层的第一个元素，之后一切照常进行。此时绕回部分该加的节点也都恰好加完了（见图中颜色较暗的节点）。

与自顶向下的做法相比，内存用量减半，也无须维护查询区间，因而代码更简单，速度也更快：

![](../img/segtree-bottomup.svg)

做基准测试时，我们使用计算一般子区间和的 `sum(l, r)` 过程，只是把 `l` 固定为 `0`。为了进一步加快前缀和查询，我们希望省去对 `l` 的维护，只移动右边界，如下所示：

```c++
int sum(int k) {
    int s = 0;
    k += N - 1;
    while (k != 0) {
        if (~k & 1) // if k is a right child
            s += t[k--];
        k = k >> 1;
    }
    return s;
}
```

相比之下，当 $n$ 不是 2 的幂时，这个前缀和实现就会出错。因为 `k` 可能位于绕到右侧的那一段，本来只想求很短一段前缀的和，结果却把几乎整个数组都加了进去。

要让它适用于任意大小的数组，可以重新排列叶节点，让它们在树的最后两层中按逻辑顺序从左到右排列。以上图为例，先给所有叶节点的下标加上 $3$，再把最后三个叶节点的下标减去 $13$，将它们上移一层。

一般情况下，用谓词执行只需几个周期就能完成这个操作：

```c++
const int last_layer = 1 << __lg(2 * N - 1);

// calculate the index of the leaf k
int leaf(int k) {
    k += last_layer;
    k -= (k >= 2 * N) * N;
    return k;
}
```

实现查询时，只需调用 `leaf` 函数来获取正确的叶节点下标：

```c++
void add(int k, int x) {
    k = leaf(k);
    while (k != 0) {
        t[k] += x;
        k >>= 1;
    }
}

int sum(int k) {
    k = leaf(k - 1);
    int s = 0;
    while (k != 0) {
        if (~k & 1)
            s += t[k--];
        k >>= 1;
    }
    return s;
}
```

最后再做一点改动。用[谓词执行](/hpc/pipelining/branchless)替换 `s += t[k--]` 这一行，就能去掉分支（最后一个分支除外，毕竟还要检查循环条件）：

```c++
int sum(int k) {
    k = leaf(k - 1);
    int s = 0;
    while (k != 0) {
        s += (~k & 1) ? t[k] : 0; // will be replaced with a cmov
        k = (k - 1) >> 1;
    }
    return s;
}
```

这些优化结合起来，让前缀和查询快了很多：

![](../img/segtree-branchless.svg)

注意，前缀和查询的延迟从 $2^{19}$ 就开始上升，早于 L3 缓存的容量边界 $2^{20}$。这是因为我们仍然存储了 $2n$ 个整数，而且无论最终是否要把它加到 `s` 上，都会先读取元素 `t[k]`。其实这两个问题都可以解决。

### 树状数组

隐式数据结构很棒。它能避免指针追逐，允许并行访问所有相关节点，而且节点中不存元数据，占用的空间也更少。比隐式结构更好的是*简洁*数据结构，它只需信息论意义上的最小存储空间，额外内存仅为 $O(1)$。

要把线段树变得简洁，就得审视节点中存储的值，找出冗余数据，也就是可以从其他值推导出来的值，再把它们去掉。注意到之前实现前缀和查询时，从来没用过右孩子中存的和。因此，对计算前缀和来说，这些节点就是冗余的：

<!--

One way to do this is to use the fact that for every node $v$ with children $l$ and $r$, we have $s_v = s_l + s_r$, so we only need to store two of these values, and we can in "triangle" $(l, v, r)$

For any node $p$, its sum $s_p$ equals to the sum $(s_l + s_r)$ stored in its children nodes. Therefore, for any such "triangle" of nodes, we only need to store any two of $s_p$, $s_l$, or $s_r$, and we can restore the other one from the $s_p = s_l + s_r$ identity.

-->

![](../img/segtree-succinct.png)

*树状数组*（Fenwick tree，又称*二进制索引树*，你很快就会明白这个名字的由来）就是一种利用上述观察去掉所有*右孩子*的线段树。相当于在每层中隔一个节点删一个，使节点总数与底层数组的元素个数相同。

```c++
int t[N + 1]; // +1 because we use use one-based indexing
```

为了紧凑存储这些区间和，树状数组放弃了 Eytzinger 布局。每个元素 $k$ 原本对应线段树最后一层的一个叶节点，现在它的位置存放的是从该节点向上遇到的第一个未被删除的节点的和。例如：

- 元素 $7$ 存放区间 $[0, 7]$ 的和（$282$）；
- 元素 $9$ 存放区间 $[8, 9]$ 的和（$-86$）；
- 元素 $10$ 存放区间 $[10, 10]$ 的和（$-52$，即元素本身）。

给定元素 $k$，怎样才能比模拟沿树下降更快地算出这个区间？准确地说，只需求左边界，因为右边界总是元素 $k$ 本身。原来，当树的大小是 2 的幂、下标从 1 开始时，有个巧妙的位运算技巧，只要把下标中最低位的 1 清零即可：

- 元素 $7 + 1 = 8 = 1000_2$ 的左边界是 $0000_2 = 0$；
- 元素 $9 + 1 = 10 = 1010_2$ 的左边界是 $1000_2 = 8$； 
- 元素 $10 + 1 = 11 = 1011_2$ 的左边界是 $1010_2 = 10$。

要提取整数中最低位的 1，可以用下面这个过程：

```c++
int lowbit(int x) {
    return x & -x;
}
```

这个技巧利用了有符号整数的二进制[补码](/hpc/arithmetic/integer)表示。计算 `-x` 时，实际上是从 2 的某个很大的幂中减去这个数。高位的一段比特翻转，末尾的一串零保持不变，唯一不变的 1 就是最低位的 1。做完 `x & -x` 后，也就只剩下这个 1。例如：

```
+90 = 64 + 16 + 8 + 2 = (0)10110
-90 = 00000 - 10110   = (1)01010
    → (+90) & (-90)   = (0)00010
```

<!-- More formally, a Fenwick tree is defined as the array $t_i = \sum_{k=f(i)}^i a_k$ where $f$ is some function for which $f(i) \leq i$. If $f$ is the "remove last bit" function (`x -= x & -x`), then both query and update would only require updating $O(\log n)$ different $t$. -->

到这里我们已经知道，树状数组就是一个长度为 `n` 的数组，其中每个元素 `k` 都等于原数组从 `k - lowbit(k) + 1` 到 `k` 的元素之和，两端都包括在内。现在可以实现查询了。

前缀和查询很容易实现。除了最前面的 `k - lowbit(k)` 个元素外，其余所需元素的和都已存入 `t[k]`。因此只需把它加到结果中，再跳到 `k - lowbit(k)` 继续这一过程，直到数组开头：

```c++
int sum(int k) {
    int s = 0;
    for (; k != 0; k -= lowbit(k))
        s += t[k];
    return s;
}
```

<!-- In a segment tree, this is equivalent to starting at the leaf `k` and jumping straight to the first ancestor that is a left child: -->

我们反复清除 `k` 中最低位的 1，这个过程等价于在线段树中访问同一批左孩子节点，因此每次 `sum` 查询最多访问 $O(\log n)$ 个节点：

![树状数组中一次前缀和查询的路径](../img/fenwick-sum.png)

为稍微加快 `sum` 查询，我们用 `k &= k - 1` 一步清除最低位的 1，比 `k -= k & -k` 少一条指令：

```c++
int sum(int k) {
    int s = 0;
    for (; k != 0; k &= k - 1)
        s += t[k];
    return s;
}
```

与前面的各种线段树实现不同，在树状数组中，要计算子区间和，取两个前缀和之差更简单也更高效：

```c++
// [l, r)
int sum (int l, int r) {
    return sum(r) - sum(l);
}
```

更新操作写起来更容易，理解起来却没那么直观。要把值 `x` 加到叶节点 `k` 的所有身为左孩子的祖先节点上。这些节点的下标 `m` 大于 `k`，同时满足 `m - lowbit(m) < k`，这样各自的区间才会包含 `k`。

所有这样的下标都要与 `k` 有一段公共前缀，接着在 `k` 中原为 `0` 的位置上有一个 `1`，之后是连续的零。这样消去这个 `1` 后，`m - lowbit(m)` 的结果就小于 `k`。可以用下面的迭代方法生成所有这样的下标：

```c++
void add(int k, int x) {
    for (k += 1; k <= N; k += k & -k)
        t[k] += x;
}
```

反复给 `k` 加上它最低位的 1，会让它越来越“偶”，并将它提升到线段树中下一个身为左孩子的祖先节点：

![树状数组中一次更新操作的路径](../img/fenwick-update.png)

现在，即使 $n$ 不是 2 的幂，代码也无须任何改动就能正确运行。这时树状数组对应的并非一棵大小为 $n$ 的线段树，而是一片由至多 $O(\log n)$ 棵大小为 2 的幂的线段树组成的*森林*。如果愿意，也可以把它看作一棵用零填充到更大的 2 的幂的线段树。无论哪种理解，各个过程始终只访问 $[1, n]$ 范围内的位置，因此仍然正确。

<!-- Sometimes people use `k -= k & -k` to iterate when processing the `sum` query, which makes this implementation delightfully symmetric. -->

树状数组的更新性能与优化后的自底向上线段树相近，前缀和查询则稍快一些：

![](../img/segtree-fenwick.svg)

图中有个奇怪的现象。一旦越过 L3 缓存的容量边界，耗时就会迅速攀升。这是[缓存相联度](/hpc/cpu-cache/associativity)造成的。最常访问的位置，其下标都能被 2 的较大幂次整除，因而映射到同一个缓存组，不断把彼此挤出缓存，降低了缓存的有效容量。

一种消除这种影响的办法是在布局中插入一些“空洞”，像这样：

```c++
inline constexpr int hole(int k) {
    return k + (k >> 10);
}

int t[hole(N) + 1];

void add(int k, int x) {
    for (k += 1; k <= N; k += k & -k)
        t[hole(k)] += x;
}

int sum(int k) {
    int res = 0;
    for (; k != 0; k &= k - 1)
        res += t[hole(k)];
    return res;
}
```

计算 `hole` 函数不在迭代之间的关键路径上，因此几乎没有额外开销，却能彻底消除缓存相联度引发的问题。在大数组上，延迟最低能降到原来的三分之一：

![](../img/segtree-fenwick-holes.svg)

树状数组很快，但仍有一些小问题。与[二分查找](../binary-search)类似，它的访存时间局部性不太好，因为很少访问的元素与访问最频繁的元素混在一起。此外，树状数组的迭代次数不固定，必须检查循环是否结束，很可能造成一次分支预测失败，尽管只有一次。

大概还有优化空间，不过这里先告一段落，转向一种截然不同的方法。如果你了解 [S 树](../s-tree)，也许已经猜到我们接下来要做什么了。

### 宽线段树

核心思路是，既然存储系统无论如何都会取回一整条[缓存行](/hpc/cpu-cache/cache-lines)，就尽量往里面填满有助于加快查询的信息。对线段树而言，这意味着在一个节点中存放多个数据项。这样可以降低树高，减少沿树向下或向上遍历时的迭代次数：

![](../img/segtree-wide.png)

我们把这种变体称为*宽线段树（B 叉线段树）*。

要实现这种布局，可以采用与 [S+ 树](../s-tree#implicit-b-tree-1)中类似的基于 [constexpr](/hpc/compilation/precalc) 的方法：

```c++
const int b = 4, B = (1 << b); // cache line size (in integers, not bytes)

// the height of the tree over an n-element array 
constexpr int height(int n) {
    return (n <= B ? 1 : height(n / B) + 1);
}

// where the h-th layer starts
constexpr int offset(int h) {
    int s = 0, n = N;
    while (h--) {
        n = (n + B - 1) / B;
        s += n * B;
    }
    return s;
}

constexpr int H = height(N);
alignas(64) int t[offset(H)]; // an array for storing nodes
```

这样一来，树高的缩减倍数约为 $\frac{\log_B n}{\log_2 n} = \log_2 B$（$B = 16$ 时为 $\sim4$ 倍）。不过，高效实现节点内部的操作变得不那么容易了。就我们的问题而言，主要有两种选择：

1. 在每个节点中存储 $B$ 个*区间和*（$B$ 个孩子各对应一个）。
2. 在每个节点中存储 $B$ 个*前缀和*（第 $i$ 项为前 $(i + 1)$ 个孩子的和）。

选第一种方案，`add` 操作与自底向上的线段树基本相同，但 `sum` 查询在访问每个节点时最多得累加 $B$ 个标量。选第二种方案，`sum` 查询会非常简单，但 `add` 操作每访问一个节点，都要给其中某段后缀加上 `x`。

无论选哪一种，都有一项操作只需在每个节点中访问一个标量，共做 $O(\log_B n)$ 次运算；另一项操作则要在每个节点中访问多达 $B$ 个标量，共做 $O(B \cdot \log_B n)$ 次运算。不过，可以用 [SIMD](/hpc/simd) 加速较慢的那项操作。SIMD 指令集没有快速的[水平归约](/hpc/simd/reduction)，但两个向量相加却很容易，因此我们选第二种方案，在每个节点中存储前缀和。

这样，`sum` 查询既极快又很容易实现：

```c++
int sum(int k) {
    int s = 0;
    for (int h = 0; h < H; h++)
        s += t[offset(h) + (k >> (h * b))];
    return s;
}
```

`add` 操作更复杂，也更慢。我们只给节点中的一段后缀加上一个数，为此可以[用掩码屏蔽](/hpc/simd/masking)不应修改的位置。

可以预先计算一个 $B \times B$ 的数组，存放 $B$ 个这样的掩码。对于节点内可能的 $B$ 个更新位置，每个掩码都指明各个前缀和是否需要更新：

```c++
struct Precalc {
    alignas(64) int mask[B][B];

    constexpr Precalc() : mask{} {
        for (int k = 0; k < B; k++)
            for (int i = 0; i < B; i++)
                mask[k][i] = (i > k ? -1 : 0);
    }
};

constexpr Precalc T;
```

除了这个掩码技巧，余下的计算都很简单，只用 [GCC 向量类型](/hpc/simd/intrinsics#gcc-vector-extensions)就能完成。处理 `add` 时，把广播后的 `x` 与相应掩码做按位与，再把结果加到节点存储的值上：

```c++
typedef int vec __attribute__ (( vector_size(32) ));

constexpr int round(int k) {
    return k & ~(B - 1); // = k / B * B
}

void add(int k, int x) {
    vec v = x + vec{};
    for (int h = 0; h < H; h++) {
        auto a = (vec*) &t[offset(h) + round(k)];
        auto m = (vec*) T.mask[k % B];
        for (int i = 0; i < B / 8; i++)
            a[i] += v & m[i];
        k >>= b;
    }
}
```

与树状数组相比，`sum` 查询的速度达到原来的 10 倍以上，`add` 操作最高达到 4 倍：

![](../img/segtree-simd.svg)

与 [S 树](../s-tree)相比，这个实现的块大小非常容易调整（真的只需改一个字符）。不出所料，块越大，更新耗时越长，因为要读取并处理更多缓存行。不过树高也随之减小，所以 `sum` 查询耗时会缩短：

![](../img/segtree-simd-others.svg)

与 [S+ 树](../s-tree/#modifications-and-further-optimizations)类似，最优内存布局很可能需要根据问题规模和操作分布，让不同层采用不同的块大小。不过这里就不再深入探索，优化到此为止。

<!-- Wide Fenwick trees make little sense. The speed of Fenwick trees comes from rapidly iterating over just the elements we need. -->

### 性能对比

宽线段树比其他常用的线段树实现快得多：

![](../img/segtree-popular.svg)

相对加速比达到了数量级上的差距：

![](../img/segtree-popular-relative.svg)

与最初基于指针的实现相比，宽线段树的前缀和查询和更新操作速度最高分别达到原来的 200 倍和 40 倍。不过，当数组足够大时，两种实现都完全受限于访存，加速比会分别降到约 60 和 15。

### 变体

为了让已经很长的文章稍微短一点，也为了与树状数组公平比较，我们只讨论了 32 位整数的前缀和问题。宽线段树也能支持其他常见的区间操作，不过要用 SIMD 高效实现，需要一些巧思。

*事先声明：* 下面的想法我一个也没实现过，所以其中有些可能存在致命缺陷。

要支持**其他数据类型**很简单。改一下向量类型，若元素大小不同，再改一下节点大小 $B$ 即可。这样也会改变树高，进而改变两种操作的总迭代次数。

更新的增量与前缀和查询的结果也可能有不同的取值范围。比如，常常只需支持“$\pm 1$”的更新，并保证前缀和查询结果总能用 32 位整数表示。如果结果能用 8 位表示，就可以直接使用 8 位的 `char`，让块大小为 $B=64$ 字节。这样树高的缩减倍数为 $\frac{\log_{16} n}{\log_{64} n} = \log_{16} 64 = 1.5$，两种操作也会按比例加速。

可惜这招在一般情况下行不通。不过，只要更新增量很小，我们仍有办法提速，那就是*缓冲*更新。仍以“$\pm 1$”为例，可以如愿把分支因子设为 $B=64$，每个节点存放 $B$ 个 32 位整数、$B$ 个 8 位有符号字符，以及一个 8 位计数器。计数器初始值为 $127$，每更新一次节点就减一。接下来，在节点中这样处理操作：

- 更新时，给 `char` 数组加上由 8 位的正负一经掩码处理后组成的向量，再将计数器减一。若计数器归零，就把 `char` 数组中的值[转换](https://www.intel.com/content/www/us/en/docs/intrinsics-guide/index.html#ig_expand=3037,3009,4870,6715,4845,3853,288,6570,90,7307,5993,2692,6946,6949,5456,6938,5456,1021,3007,514,518,7253,7183,3892,5135,5260,3915,4027,3873,7401,4376,4229,151,2324,2310,2324,591,4075,3011,3009,6130,4875,6385,5259,6385,6250,1395,7253,6452,7492,4669,4669,7253,1039,1029,4669,4707,7253,7242,848,879,848,7251,4275,879,874,849,833,6046,7250,4870,4872,4875,849,849,5144,4875,4787,4787,4787,3016,3018,5227,7359,7335,7392,4787,5259,5230,5230,5223,5214,6438,5229,488,483,6527,6527,6554,1829,1829,1829&techs=AVX,AVX2&text=cvtepi8_)为 32 位整数，加到整数数组上，然后清零 `char` 数组，把计数器重置为 127。
- 查询前缀和时，访问的节点不变，但要把 `int` 和 `char` 的值*都*加到结果中。

这种累积更新的技巧以增加约 25% 的内存用量为代价，最高能把性能提升到原来的 1.5 倍。

在 `add` 操作中引入条件分支、把 `char` 数组加到 `int` 数组上，这些操作相当慢。不过每 127 次迭代才需要合并一次，均摊下来几乎没有开销。`sum` 查询的处理时间会有所增加，但幅度不大，因为它主要取决于最慢的那次读取，迭代次数的影响反而较小。

**一般区间查询**可以用与树状数组相同的方法支持。把区间 $[l, r)$ 的和写成两个前缀 $[0, r)$ 和 $[0, l)$ 的和之差即可。

这也适用于加法以外的一些运算（如模素数乘法、异或等），不过运算必须*可逆*，也就是说，要能从最终结果中快速“抵消”左侧前缀的贡献。

**不可逆运算**也可以支持，不过它们仍应满足以下性质：

- 必须满足*结合律*，即 $(a \circ b) \circ c = a \circ (b \circ c)$。
- 必须存在*单位元*，即 $a \circ e = e \circ a = a$。

（要是你喜欢咬文嚼字，这样的代数结构叫作[幺半群](https://en.wikipedia.org/wiki/Monoid)。）

遗憾的是，运算不可逆时，前缀和的技巧就行不通了。此时必须改用[第一种方案](#wide-segment-trees)，为每个区间分别存储运算结果。这需要对两种操作做较大改动：

- 更新时，先替换叶节点中的一个标量，在该叶节点内做一次[水平归约](/hpc/simd/reduction/#horizontal-summation)，然后向上走，替换父节点中的一个标量，如此继续。
- 做区间归约查询时，分别沿左右边界的路径做纵向归约，得到两个向量，再把它们合为一个向量，最后做水平归约并返回答案。注意，仍要用掩码把查询范围以外的值替换成单位元。这次可能需要一些条件移动或混合指令，还要预先计算 $B \times B$ 个掩码，或者分别用两个掩码处理查询的左右边界。

这样两种操作都会慢很多，尤其是归约，不过应该还是比自底向上的线段树快。

**取最小值**是个很好的例外。如果元素的新值小于当前值，更新操作就可以再快一些。此时可以跳过水平归约，直接用标量代码更新 $\log_B n$ 个节点。

当大多数更新都属于这种情况时，这个办法非常快。例如，在边数多于顶点数的稀疏图上运行 Dijkstra 算法时就是如此。对这个问题，宽线段树可以充当高效的、键的取值范围固定的最小堆。

要实现**懒标记下传**，可以在节点中另存一个数组，记录延迟执行的操作。下传更新时，需要自顶向下遍历（只需反转 `for` 循环的方向，用 `k >> (h * b)` 计算第 `h` 级祖先），将当前节点的父节点中保存的延迟操作值[广播](/hpc/simd/moving/#broadcast)出去并重置，再用 SIMD 把这项操作应用到当前节点存储的所有值上。

有个小问题是，某些操作需要知道区间长度，例如同时支持求和与批量赋值时。可以通过填充元素使同层各区间等长，也可以预先计算区间长度并存在节点中，或者用谓词执行检查需要特殊处理的节点（每层最多有一个）。

<!--

**Persistent** trees

We mostly focused on the prefix sum problem, but this general structure can be used for other problems handled by segment trees:

- General sums and other reductions.
- Range minimum sum queries.
- Fixed-universe heaps.

Some more exotic applications, reliant on there being pointers, are expectedly harder. To implement dynamic trees, we could store the mapping between the node number and the tree in a hash table. For more complicated cases, such as whether wide segment trees can help in implementing persistent trees is an open question.

why b-ary Fenwick tree is not a good idea

-->

### 致谢

非常感谢 Giulio Ermanno Pibiri 与我合作完成这个案例。本文在很大程度上以他与 Rossano Venturini 于 2020 年合著的论文《[前缀和问题中的实际权衡](https://arxiv.org/pdf/2006.14552.pdf)》为基础。如果你对文中为节省篇幅而略过的细节感兴趣，我强烈推荐阅读原论文。

<!-- It has some more detailed discussions, as well as some other implementations or branchless top-down segment tree and why b-ary Fenwick tree is not a good idea. Intermediate structures we've skipped here. -->

自底向上线段树的代码和部分思路改编自 Oleksandr Bacherikov 于 2015 年发表的博文《[高效又简单的线段树](https://codeforces.com/blog/entry/18051)》。
