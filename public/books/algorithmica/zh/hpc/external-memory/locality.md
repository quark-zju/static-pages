---
title: 空间局部性与时间局部性
weight: 8
---

<!--

In some environments, the programmer has no direct control over caching. Moreover, sometimes we don't even know the high-level characteristics of the cache hierarchy, such as the memory size of each layer, the block size, the strategy used for cache eviction, or even the number of cache layers.

-->

要从访存角度精确评估算法性能，得考虑缓存系统的多项特征，包括缓存有几级、每一级的[容量和块大小](../hierarchy)、各级具体采用的[淘汰策略](../policies)，有时甚至还要考虑[内存分页](../virtual)机制的细节。

在设计算法的初期，先撇开这些细节会很有帮助。比起计算理论上的缓存命中率，定性分析缓存性能往往更有意义。

<!--

In some environments, the programmer has no direct control over caching. Moreover, sometimes we don't even know the high-level characteristics of the cache hierarchy, such as the memory size of each layer, the block size, the strategy used for cache eviction, or even the number of cache layers.

In this article, we continue designing algorithms for the external memory model and address the problem of assessing I/O performance when some details of the cache system are unknown.

-->

从这个角度看，缓存的复用程度主要体现在两个方面。

- *时间局部性*指在较短的时间内反复访问同一份数据，两次请求之间数据很可能一直留在缓存中。
- *空间局部性*指访问的元素在内存中的位置彼此接近，很可能随同一个块一起取回。

换句话说，时间局部性好，意味着同一位置很可能很快再次被访问。空间局部性好，意味着下一次访问很可能落在附近。

本节将通过几个案例说明，这些抽象概念如何帮助我们实际优化程序。

### 深度优先与广度优先

以归并排序为例，分治算法有两种实现思路。

- 用递归实现，即“深度优先”。这也是常见的写法，先排左半边，再排右半边，最后归并结果。
- 用迭代实现，即“广度优先”。先处理最底层，遍历整个数据集，把奇数位和偶数位上的元素两两比较。然后把前两个元素和接下来的两个元素归并，再把第三对和第四对归并，依此类推。

第二种写法看起来麻烦些，但应该更快吧？毕竟递归总是很慢，对不对？

一般来说，递归[确实慢](/hpc/architecture/functions)，但归并排序和许多类似的分治算法是例外。迭代的好处在于只做顺序 I/O，递归的时间局部性却好得多。一旦某个区间能完整装入缓存，在接下来更深的各层递归中，它都会留在缓存里，后续访问也就更快。

事实上，只需把数组切分 $O(\log \frac{N}{M})$ 次就能达到这个条件，因此总共只需读取 $O(\frac{N}{B} \log \frac{N}{M})$ 个块。而迭代版本无论如何都得从头读完整个数组 $O(\log N)$ 次。递归带来的加速比为 $O(\frac{\log N}{\log N - \log M})$，有时能快一个数量级。

实际运行时，递归本身仍有一定开销。因此可以采用混合算法，递归到较深的层次就改用迭代代码，不必一直递归到基本情形。

### 动态规划

用类似的思路分析动态规划的实现，却会得出相反的结论。考虑经典的*背包问题*。给定 $N$ 件物品，每件物品的价格 $c_i$ 都是正整数。要从中选出一些物品，使总价在不超过给定常数 $W$ 的前提下尽可能高。

为此，引入*状态* $f[n, w]$，表示只从前 $n$ 件物品中挑选且总价不超过 $w$ 时能达到的最高总价。对第 $n$ 件物品，分别考虑选和不选两种情况，借助之前的状态做出最优决策，就能在 $O(1)$ 时间内算出每个状态的值。

Python 提供了一个很方便的装饰器 `lru_cache`，可以用它来实现记忆化递归。

```python
@lru_cache
def f(n, w):
    # check if we have no items to choose
    if n == 0:
        return 0
    
    # check if we can't pick the last item (note zero-based indexing)
    if c[n - 1] > w:
        return f(n - 1, w)
    
    # otherwise, we can either pick the last item or not
    return max(f(n - 1, w), c[n - 1] + f(n - 1, w - c[n - 1]))
```

计算 $f[N, W]$ 时，递归最多会访问 $O(N \cdot W)$ 个不同的状态。渐近复杂度虽好，实际运行起来却相当慢。即便完全消除 Python 递归和 LRU 缓存所需的全部[哈希表查询](../policies/#implementing-caching)开销，程序依然很慢，因为大部分时间都在做随机 I/O。

另一种做法是用二维数组存储动态规划的状态，把递归改写成简洁的嵌套循环。

```cpp
int f[N + 1][W + 1] = {0}; // this zero-fills the array

for (int n = 1; n <= N; n++)
    for (int w = 0; w <= W; w++)
        f[n][w] = c[n - 1] > w ?
                  f[n - 1][w] :
                  max(f[n - 1][k], c[n - 1] + f[n - 1][w - c[n - 1]]);
```

注意，计算下一层只需要用到上一层。因此，只要缓存装得下一层，就只需向外存写入 $O(\frac{N \cdot W}{B})$ 个块。

此外，如果只关心最终答案，保留最近一层就够了，整个二维数组可以缩减为一个存放 $W$ 个值的一维数组，空间复杂度只有 $O(W)$。为了简化代码，可以稍微调整状态定义，只存一个布尔值，表示能否用已经考虑过的物品恰好凑出总价 $w$。这样计算起来还更快。

```cpp
bool f[W + 1] = {0};
f[0] = 1;
for (int n = 0; n < N; n++)
    for (int x = W - c[n]; x >= 0; x--)
        f[x + c[n]] |= f[x];
```

顺便一提，现在只剩下简单的位运算了，还可以用位集进一步优化。

```cpp
std::bitset<W + 1> b;
b[0] = 1;
for (int n = 0; n < N; n++)
    b |= b << c[n];
```

令人意外的是，这段代码还有优化空间。后面我们会再回到这个问题。

### 稀疏表

*稀疏表*是一种*静态*数据结构，常用来解决*静态区间最小值查询（RMQ）*问题，更一般地说，也能处理其他类似的*幂等区间归约*。形式上，可以把它定义为一个大小为 $\log n \times n$ 的二维数组。

$$
t[k][i] = \min \{ a_i, a_{i+1}, \ldots, a_{i+2^k-1} \}
$$

通俗地说，凡是长度为 2 的幂的区间，都存下它的最小值。

利用这张表，可以在常数时间内求出任意区间的最小值。因为对任意区间，总能找到两个长度相同且为 2 的幂的子区间，它们可以重叠，并集恰好覆盖整个区间。

![](../img/sparse-table.png)

因此，只要取这两个预先算好的最小值中较小的一个，就得到了答案。

```cpp
int rmq(int l, int r) { // half-interval [l; r)
    int t = __lg(r - l);
    return min(mn[t][l], mn[t][r - (1 << t)]);
}
```

`__lg` 是 GCC 提供的内建函数，用来计算以 2 为底的对数并向下取整。内部用 `clz`（统计前导零）指令得到前导零个数，再根据整数位宽（对 32 位整数就是 32）做减法，因此只需几个周期。

这里提到稀疏表，是因为它有多种构造方法，访存效率各不相同。一般来说，可以用动态规划在 $O(n \log n)$ 时间内建表，按 $i$ 或 $k$ 递增的顺序遍历，套用下面的恒等式。

$$
t[k][i] = \min(t[k-1][i], t[k-1][i+2^{k-1}])
$$

现在需要做两个选择。表示长度对数的 $k$ 放在第一维还是第二维？循环时先遍历 $k$ 再遍历 $i$，还是反过来？共有 $2×2=4$ 种建表方式，其中最优的一种如下。

```cpp
int mn[logn][maxn];

memcpy(mn[0], a, sizeof a);

for (int l = 0; l < logn - 1; l++)
    for (int i = 0; i + (2 << l) <= n; i++)
        mn[l + 1][i] = min(mn[l][i], mn[l][i + (1 << l)]);
```

只有这种内存布局与遍历顺序的组合，才能让每一趟扫描都干净利落地按线性顺序进行，速度约为其他写法的三倍。作为练习，请考察其余三种写法，想想它们*为什么*更慢。

### 结构体数组与数组结构体

假设你要实现一棵二叉树，打算把各个字段分别存放在不同数组里。

```cpp
int left_child[maxn], right_child[maxn], key[maxn], size[maxn];
```

这种把各个字段分开存放的内存布局称为*数组结构体*（SoA）。在大多数树操作中，访问一个节点后，很快就会用到其中全部或大部分数据。如果分开存储，各字段就会散落在不同的内存块里。即使有些字段已经在缓存中，只要还有字段没命中，就得等最慢的那个取回来。

如果改用结构体数组（AoS），同一个节点的数据就能放在同一个块里，一次全部取回，读取的块数约为原来的四分之一。

```cpp
struct Node {
    int left_child, right_child, key, size;
};

Node t[maxn];
```

实现数据结构时通常优先考虑 AoS 布局，但 SoA 也有用武之地。它在查找时表现较差，在线性扫描时却好得多。

这种设计差异对数据处理应用很重要。例如，数据库可以采用*行式存储*或*列式存储*（也称*列存*）。

- *行式存储*适合从大型数据集中查找少量对象，或取回对象的全部或大部分字段。例如 PostgreSQL、MongoDB。
- *列式存储*适合大数据处理与分析，在这些场景下，为了计算某些统计量，本来就要扫描全部数据。例如 ClickHouse、Hbase。

列式存储还有一个好处。不同字段分别存储在外存的不同区域，因此可以只读取所需的字段。
