---
title: 搜索树
weight: 3
---

在[上一篇文章](../s-tree)中，我们设计并实现了*静态* B 树，用来加速有序数组中的二分查找。[最后一节](../s-tree/#as-a-dynamic-tree)简要讨论了如何让树重新支持*动态*操作，同时保留 [SIMD](/hpc/simd) 带来的性能优势。我们还给 S+ 树的内部节点加上显式指针，沿指针遍历，验证了预测。

本文接着实现这个设想，为整数键设计一棵具备基本功能的搜索树。[测试结果](#evaluation)显示，执行 `lower_bound` 和 `insert` 时，速度最高分别为 `std::set` 的 18 倍和 8 倍、[`absl::btree`](https://abseil.io/blog/20190812-btree) 的 7 倍和 2 倍，而且还有很大的改进空间。

存储 32 位整数时，这种结构的额外内存开销约为 30%，最终实现[不到 150 行 C++ 代码](https://github.com/sslotin/amh-code/blob/main/b-tree/btree-final.cc)。它很容易推广到其他算术类型以及短字符串或定长字符串，比如哈希值、国家代码和股票代码。

<!--

7-18x/3-8x speedup over `std::set` and 3-7x/1.5-2x

that we call *B− tree*

-->

## B− 树

其他案例通常从小改动开始，逐步优化。这次我们只实现一种数据结构，称为 *B− 树*。它以 [B+ 树](../s-tree/#b-tree-layout-1)为基础，只有几处细微差别：

- B− 树节点中，除了内部节点指向子节点的指针，不存储其他指针或任何元数据（B+ 树的叶节点还存有指向下一叶节点的指针）。这样，叶节点中的键就能恰好填满缓存行。
- 我们把第 $i$ 个键定义为第 $i$ 个子节点所对应子树的*最大*键，取代第 $(i + 1)$ 个子节点所对应子树的*最小*键。这样到达叶节点后就无须再读取其他节点了（在 B+ 树中，叶节点的所有键可能都小于查找键，这时还要去下一个叶节点取它的首个元素）。

我们还采用了比通常更小的节点大小 $B=32$。为什么不用 [S+ 树上最优](../s-tree/#modifications-and-further-optimizations)的 $16$ 呢？这里读取指针有额外开销，树高降低约 20% 的收益超过了每个节点要处理两倍元素的成本。此外，这还能加快 `insert` 操作，因为平均每插入 $\frac{B}{2}$ 次就要做一次代价高昂的节点分裂。

<!--

We will discuss other node sizes later.

This is needed simd to be efficient (we will discuss other node sizes later).

There is some overhead, so it makes sense to use more than one cache line.

Analogous to the B+ tree,

-->

### 内存布局

虽然从软件工程角度看可能不够理想，这里还是把整棵树放在一个预先分配的大数组里，叶节点与内部节点共用这块空间：

```c++
const int R = 1e8;
alignas(64) int tree[R];
```

为简化实现，我们还预先用无穷大填满数组：

```c++
for (int i = 0; i < R; i++)
    tree[i] = INT_MAX;
```

（严格来说，拿这种做法与底层使用 `new` 的 `std::set` 等结构相比有点取巧。不过内存分配和初始化都不是这里的瓶颈，所以对评测结果影响很小。）

两类节点都按键的大小顺序连续存放，并用首个键在数组中的下标标识节点：

- 叶节点最多存 $(B - 1)$ 个键，用无穷大补齐到 $B$ 个元素。
- 内部节点最多存 $(B - 2)$ 个键，补齐到 $B$ 个元素，另有最多 $(B - 1)$ 个子节点下标，也补齐到 $B$ 个元素。

这样设计各有用意：

- 填充保证叶节点恰占 2 条缓存行，内部节点恰占 4 条缓存行。
- 特意[用下标代替指针](/hpc/cpu-cache/pointers/)，既节省缓存空间，又能加快 SIMD 搬运。  
  （下文中“指针”和“下标”会交替使用。）
- 虽然下标和键分属不同的缓存行，我们仍把下标紧挨着键存放，[这样做是有原因的](/hpc/cpu-cache/aos-soa/)。
- 我们刻意在叶节点中“浪费”一个数组位置，在内部节点中“浪费” $2+1=3$ 个位置，用于节点分裂时存放临时结果。

最初，树中只有一个空叶节点作为根：

```c++
const int B = 32;

int root = 0;   // where the keys of the root start
int n_tree = B; // number of allocated array cells
int H = 1;      // current tree height
```

要“分配”新节点，只需增加 `n_tree` 的值。叶节点加 $B$，内部节点加 $2 B$。 

新节点只能由已满的节点分裂产生，所以除根以外，每个节点至少半满。这意味着每个整数占 4 到 8 字节（其中内部节点约占 $\frac{1}{16}$）。顺序插入时接近前者，遇到刻意构造的对抗性输入时接近后者。如果查询服从均匀分布，节点平均填充率约为 75%，推算下来每个元素约占 5.2 字节。

与基于指针的二叉树相比，B 树非常节省内存。比如，`std::set` 至少需要三个指针（分别指向左孩子、右孩子和父节点），光是这些就要 $3 \times 8 = 24$ 字节。考虑到[结构体填充](/hpc/cpu-cache/alignment/)，键和元数据还要再占至少 $8$ 字节。

### 查找

查找占操作总数 90% 以上的情况很常见。即使比例没这么高，树上的其他操作通常也要先定位一个键，所以我们先来实现和优化查找。

之前实现 [S 树](../s-tree/#optimization)时，由于混合和打包指令的工作方式比较特殊，我们最终打乱了键的存放顺序。对于*动态树*，这样存储会让插入难以实现，因此这里要换个思路。

要找元素 `x` 在有序数组中应处的位置，除了求“第一个不小于 `x` 的元素的下标”，还可以求“小于 `x` 的元素个数”。于是有了这样的思路：把所有键和 `x` 比较，将得到的向量掩码合成一个 32 位掩码（只要一一对应，每一位对应哪个元素都无所谓），然后对它调用 `popcnt`，返回小于 `x` 的元素个数。

用这个技巧可以高效完成节点内查找，无须任何重排：

```c++
typedef __m256i reg;

reg cmp(reg x, int *node) {
    reg y = _mm256_load_si256((reg*) node);
    return _mm256_cmpgt_epi32(x, y);
}

// returns how many keys are less than x
unsigned rank32(reg x, int *node) {
    reg m1 = cmp(x, node);
    reg m2 = cmp(x, node + 8);
    reg m3 = cmp(x, node + 16);
    reg m4 = cmp(x, node + 24);

    // take lower 16 bits from m1/m3 and higher 16 bits from m2/m4
    m1 = _mm256_blend_epi16(m1, m2, 0b01010101);
    m3 = _mm256_blend_epi16(m3, m4, 0b01010101);
    m1 = _mm256_packs_epi16(m1, m3); // can also use blendv here, but packs is simpler

    unsigned mask = _mm256_movemask_epi8(m1);
    return __builtin_popcount(mask);    
}
```

注意，采用这个过程后，必须用无穷大填充“键区”，所以空出来的位置就不能存放元数据了（除非愿意在加载 SIMD 通道时多花几个周期，用掩码把它们滤掉）。

现在实现 `lower_bound`，只需像在 S+ 树里那样沿树下降，不过算出子节点编号后还要读取指针：

```c++
int lower_bound(int _x) {
    unsigned k = root;
    reg x = _mm256_set1_epi32(_x);
    
    for (int h = 0; h < H - 1; h++) {
        unsigned i = rank32(x, &tree[k]);
        k = tree[k + B + i];
    }

    unsigned i = rank32(x, &tree[k]);

    return tree[k + i];
}
```

查找很容易实现，额外开销也不大。难点在于插入。

### 插入

要正确实现插入，需要写很多代码。好在其中大部分很少执行，无须过于在意性能。多数时候只要走到叶节点（这一步我们已经解决了），再把一段末尾的键向右移动一位，插入新键即可。偶尔还需要分裂节点、更新某些祖先节点，或者两者都做。不过这些情况比较少见，先来关注最常走的执行路径。

要在一个含有 $(B - 1)$ 个有序元素的数组中插入新键，可以先把这些元素加载到向量寄存器中，再按[预先计算](/hpc/compilation/precalc/)的掩码将它们向右错开一位[写回](/hpc/simd/masking)。掩码指明了给定 `i` 时需要写入哪些元素：

```c++
struct Precalc {
    alignas(64) int mask[B][B];

    constexpr Precalc() : mask{} {
        for (int i = 0; i < B; i++)
            for (int j = i; j < B - 1; j++)
                // everything from i to B - 2 inclusive needs to be moved
                mask[i][j] = -1;
    }
};

constexpr Precalc P;

void insert(int *node, int i, int x) {
    // need to iterate right-to-left to not overwrite the first element of the next lane
    for (int j = B - 8; j >= 0; j -= 8) {
        // load the keys
        reg t = _mm256_load_si256((reg*) &node[j]);
        // load the corresponding mask
        reg mask = _mm256_load_si256((reg*) &P.mask[i][j]);
        // mask-write them one position to the right
        _mm256_maskstore_epi32(&node[j + 1], mask, t);
    }
    node[i] = x; // finally, write the element itself
}
```

这个 [constexpr 小技巧](/hpc/compilation/precalc/)是我们用到的唯一一项 C++ 特性。

还有其他做法，有些可能更高效，不过暂且到此为止。

分裂节点时，需要把一半的键移到另一个节点。我们再写一个基础操作来完成这件事：

```c++
// move the second half of a node and fill it with infinities
void move(int *from, int *to) {
    const reg infs = _mm256_set1_epi32(INT_MAX);
    for (int i = 0; i < B / 2; i += 8) {
        reg t = _mm256_load_si256((reg*) &from[B / 2 + i]);
        _mm256_store_si256((reg*) &to[i], t);
        _mm256_store_si256((reg*) &from[B / 2 + i], infs);
    }
}
```

有了这两个向量函数，就可以小心翼翼地实现插入了：

```c++
void insert(int _x) {
    // the beginning of the procedure is the same as in lower_bound,
    // except that we save the path in case we need to update some of our ancestors
    unsigned sk[10], si[10]; // k and i on each iteration
    //           ^------^ We assume that the tree height does not exceed 10
    //                    (which would require at least 16^10 elements)
    
    unsigned k = root;
    reg x = _mm256_set1_epi32(_x);

    for (int h = 0; h < H - 1; h++) {
        unsigned i = rank32(x, &tree[k]);

        // optionally update the key i right away
        tree[k + i] = (_x > tree[k + i] ? _x : tree[k + i]);
        sk[h] = k, si[h] = i; // and save the path
        
        k = tree[k + B + i];
    }

    unsigned i = rank32(x, &tree[k]);

    // we can start computing the is-full check before insertion completes
    bool filled  = (tree[k + B - 2] != INT_MAX);

    insert(tree + k, i, _x);

    if (filled) {
        // the node needs to be split, so we create a new leaf node
        move(tree + k, tree + n_tree);
        
        int v = tree[k + B / 2 - 1]; // new key to be inserted
        int p = n_tree;              // pointer to the newly created node
        
        n_tree += B;

        for (int h = H - 2; h >= 0; h--) {
            // ascend and repeat until we reach the root or find a the node is not split
            k = sk[h], i = si[h];

            filled = (tree[k + B - 3] != INT_MAX);

            // the node already has a correct key (the right one)
            //                  and a correct pointer (the left one)
            insert(tree + k,     i,     v);
            insert(tree + k + B, i + 1, p);
            
            if (!filled)
                return; // we're done

            // create a new internal node
            move(tree + k,     tree + n_tree);     // move keys
            move(tree + k + B, tree + n_tree + B); // move pointers

            v = tree[k + B / 2 - 1];
            tree[k + B / 2 - 1] = INT_MAX;

            p = n_tree;
            n_tree += 2 * B;
        }

        // if reach here, this means we've reached the root,
        // and it was split into two, so we need a new root
        tree[n_tree] = v;

        tree[n_tree + B] = root;
        tree[n_tree + B + 1] = p;

        root = n_tree;
        n_tree += 2 * B;
        H++;
    }
}
```

这里还有不少低效之处，不过好在 `if (filled)` 的主体很少执行，平均约每插入 $\frac{B}{2}$ 次才执行一次。插入性能也不是我们的首要目标，就先这样吧。

## 评测

我们只实现了 `insert` 和 `lower_bound`，因此也只测这两项。

为了让评测在合理的时间内完成，基准测试循环交替执行两步：

- 逐次调用 `insert`，将数据结构的规模从 $1.17^k$ 增至 $1.17^{k+1}$，记录耗时。
- 随机执行 $10^6$ 次 `lower_bound` 查询，记录耗时。

规模从 $10^4$ 开始，到 $10^7$ 结束，总共约 $50$ 个数据点。两类查询的数据都在 $[0, 2^{30})$ 范围内均匀生成，各阶段之间相互独立。由于生成的数据允许键重复，实际参与比较的是 `std::multiset` 和 `absl::btree_multiset`[^absl]，为了简洁，下文仍称为 `std::set` 和 `absl::btree`。三组测试都在系统层面启用了[大页](/hpc/cpu-cache/paging)。

[^absl]: 如果你也认为只与 Abseil 的 B 树比较还不够有说服力，[欢迎](https://github.com/sslotin/amh-code/tree/main/b-tree)把自己喜欢的搜索树加入基准测试。

<!--

Keys are uniform, but we should not rely on that fact (e.g., using interpolation search).

It is common that >90% of operations are lookups. Optimizing searches is important because every other operation starts with locating a key.

I apologize to everyone else, but this is sort of your fault for not using a public benchmark.

-->

B− 树的表现符合最初的预测，至少查找操作是这样：

![](../img/btree-absolute.svg)

相对加速比随数据结构的规模变化。查找和插入速度分别是 STL 的 7 至 18 倍和 3 至 8 倍，是 Abseil 的 3 至 7 倍和 1.5 至 2 倍：

![](../img/btree-relative.svg)

插入速度只有全程使用标量代码的 `absl::btree` 的 1.5 至 2 倍。插入之所以*这么*慢，我猜最可能是因为数据依赖。树节点可能发生变化，所以 CPU 必须等上一次操作完成，才能开始处理下一次操作（两种操作的[实际延迟](../s-tree/#comparison-with-stdlower_bound)大致相同，约为 `lower_bound` 吞吐量倒数的 3 倍）。

![](../img/btree-absl.svg)

结构较小时，`lower_bound` 的[吞吐量倒数](../s-tree/#comparison-with-stdlower_bound)呈阶梯状增长。只需访问根节点时为 3.5 纳秒，访问两个节点时增至 6.5 纳秒，三个节点时增至 12 纳秒，之后开始访问 L2 缓存（图中未示出），曲线也变得平缓些，但每当树高增加，仍能看到明显的尖峰。

有意思的是，即使只存一个键，B− 树也能胜过 `absl::btree`。后者会因[分支预测失败](/hpc/pipelining/branching/)停顿约 5 纳秒，而 B− 树的查找过程完全没有分支。

### 可能的优化

以前优化数据结构时，把尽可能多的变量变成编译期常量很有帮助。编译器可以将这些常量直接写进机器码，简化运算，展开所有循环，还能顺手做许多其他优化。

如果树高固定，这根本不成问题。虽然树高会变化，但也*基本上*是固定的。它很少改变，事实上，在我们的基准测试条件下，树高最大也只有 6。

可以针对几个不同的树高，分别把高度当作编译期常量，提前编译好 `insert` 和 `lower_bound` 函数，再随着树的生长切换版本。C++ 的惯用做法是用虚函数，但我更喜欢显式地使用原始函数指针，像这样：

```c++
void (*insert_ptr)(int);
int (*lower_bound_ptr)(int);

void insert(int x) {
    insert_ptr(x);
}

int lower_bound(int x) {
    return lower_bound_ptr(x);
}
```

接着定义以树高为参数的函数模板，并在 `insert` 函数内增加树高的那段代码中，随树高改变而更新指针：

```c++
template <int H>
void insert_impl(int _x) {
    // ...
}

template <int H>
void insert_impl(int _x) {
    // ...
    if (/* tree grows */) {
        // ...
        insert_ptr = &insert_impl<H + 1>;
        lower_bound_ptr = &lower_bound_impl<H + 1>;
    }
}

template <>
void insert_impl<10>(int x) {
    std::cerr << "This depth was not supposed to be reached" << std::endl;
    exit(1);
}
```

<!--
insert_ptr = &insert_impl<1>;
lower_bound_ptr = &lower_bound_impl<1>;
-->

我试过这个办法，没能获得性能提升。不过我仍对它寄予厚望，因为理论上编译器可以消掉 `sk` 和 `si`，彻底省去临时存储，所有数据都只读一次、算一次，让 `insert` 快得多。

增大块也可能加快插入，因为节点分裂会变少，代价是查找变慢。还可以试试为不同层设置不同的节点大小，叶节点或许应该比内部节点更大。

**另一种思路**是在插入时把多出来的键移到兄弟节点，尽量推迟节点分裂。

其中一种变体叫 B* 树。当前节点满了，就把最后一个键移到下一个节点。两个节点都满时，就把它们一起拆成三个填充率为 ⅔ 的节点。这样既降低了额外内存开销（节点平均填充率为 ⅚），又增大了扇出、降低了树高，对所有操作都有好处。

这种方法甚至可以推广为三个节点分裂成四个等形式，不过继续推广会让 `insert` 变慢。

**还有一个思路**是去掉部分指针。例如，对大树而言，或许可以用一棵容纳约 $16 \cdot 17$ 个元素的小型 [S+ 树](../s-tree)充当根。根很少变化，每次变化时从头重建即可。可惜这种做法无法推广到整棵树。我记得有篇论文说，要把动态结构变成完全隐式的结构，每次操作就得付出 $\Omega(\sqrt n)$ 的代价。

还可以尝试一些非树形的数据结构，比如[跳表](https://en.wikipedia.org/wiki/Skip_list)。甚至已经有人[成功将它向量化](https://doublequan.github.io/)，不过加速比并不突出。我对跳表本身还有多少优化空间不太乐观，尽管在并发环境下，它也许能获得更高的总吞吐量。

### 其他操作

要*删除*一个键，同样可以先定位，再用掩码写入的技巧把它从节点中移除。若节点仍至少半满，就完成了。否则尝试从右边相邻的兄弟节点借一个键。若兄弟节点有超过 $\frac{B}{2}$ 个键，就把它的首键追加到当前节点末尾，并把它其余的键左移一位。否则，当前节点与下一个节点的键数都不超过 $\frac{B}{2}$，可以将它们合并，再移到父节点继续迭代删除一个键。

我们可能还想实现*迭代*。批量读取从 `l` 到 `r` 的所有键是很常见的操作，比如数据库中的 `SELECT abc ORDER BY xyz` 一类查询。为了快速迭代，B+ 树通常在数据层存放指向下一节点的指针。B− 树的节点小得多，照搬这种做法可能会遇到[指针追逐](/hpc/cpu-cache/latency/)问题。回到父节点一次读出它的全部 $B$ 个指针，就能避开这个问题，可能还更快。因此，祖先节点栈（即 `insert` 中用的 `sk` 和 `si` 数组）可以充当迭代器，甚至可能优于在节点中另存指针。

我们很容易实现 `std::set` 的几乎所有功能，但和其他 B 树一样，B− 树很难直接替代 `std::set`，原因在于指针稳定性要求。只要元素没被删除，指向它的指针就应始终有效，而频繁分裂、合并节点时很难保证这一点。这是搜索树乃至大多数数据结构都面临的一大难题，指针稳定性和高性能几乎无法兼得。

<!--
Maybe if the C++ standard adds something like `std::set_with_unstable_pointers`

We can't store junk in keys.
-->

## 致谢

感谢 Google 的 [Danila Kutenin](https://danlark.org/) 与我深入探讨 B 树的适用场景以及 Abseil 中 B 树的使用情况。

<!-- One interesting use case is *rope*, also known as *cord*, which is used for wrapping strings in a tree to support mass operations. For example, editing a very large text file. Which is the topic. -->
