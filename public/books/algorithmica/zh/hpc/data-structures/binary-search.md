---
title: 二分查找
weight: 1
published: true
---

<!-- mention interpolation search and radix trees? -->

性能工程的最终目标，是让用户手里的应用跑得更快。不过，听说某个数据库的性能提高了 5%～10%，大家多半兴奋不起来。没错，软件工程师拿工资就是干这个的。可这类优化往往牵涉太多细节，又紧紧依赖某个系统，很难直接用到别的软件上。

性能工程里最让人眼前一亮的例子，往往是把教科书上的算法提速好几倍。大家都知道这些算法，也都觉得它们简单得不能再简单，压根儿就没想过还有优化的余地。偏偏这些优化既简单又有启发性，还很容易用到别处。更出人意料的是，这样的例子其实不少。

<!-- Yet, with remarkable periodicity, these can be optimized to ridiculous levels of performance. -->

这一节，我们就来看看这样一个基础算法——*二分查找*。我们会写出两个变体，每个都不到 15 行代码。具体能快多少取决于问题规模，最快能达到 `std::lower_bound` 的 4 倍。

第一个版本靠的是消除[分支](/hpc/pipelining/branching)。第二个版本还调整了内存布局，让[缓存系统](/hpc/cpu-cache)更好地发挥作用。严格来说，后者没法直接替换 `std::lower_bound`，因为开始查询前得先把数组元素重新排一遍。不过，既然已经拿到了排好序的数组，却连线性时间的预处理都做不起，这样的场景我还真想不出几个。

<!--

- *Branchless binary search* that is up to 3x faster on *small* arrays and can act as a drop-in replacement to `std::lower_bound`.
- *Eytzinger binary search* that rearranges the elements of a sorted array in a cache-friendly way of is also 3x faster on small arrays and 2x faster on large arrays.

-->

照例交代一下测试环境。CPU 采用 [Zen 2](https://www.7-cpu.com/cpu/Zen2.html) 架构，内存为 [DDR4-2666](/hpc/cpu-cache/)，默认编译器是 Clang 10。你的机器上结果可能不同，强烈建议你[亲自试试](https://godbolt.org/z/14rd5Pnve)。

<!--

It performs slightly worse on array sizes that fit lower layers of cache, but in low-bandwidth environments it can be up to 3x faster (or 7x faster than `std::lower_bound`). GCC sucked on all benchmarks, so we will mostly be using Clang (10.0). The CPU is a Zen 2, although the results should be transferrable to other platforms, including most Arm-based chips.

The CPU is a Zen 2, and as always, the results are a bit architecture dependant, although the results should be transferrable to other platforms, including most Arm-based chips.

This is a large article, which will turn into a multi-hour read. If you feel comfortable reading [intrinsic](/hpc/simd/intrinsics)-heavy code without any context whatsoever, you can skim through the first four implementation and jump straight to the last section.

Build up understanding gradually, but you can skip them.

-->

## 二分查找

<!--

For our benchmark, we create an array of random integers of size `n` and sort it. Then, each implementations can do some preprocessing:

```c++
void prepare(int *a, int n);
int lower_bound(int x);
```

Already sorted array `t` of size `n`.

We are going ot create an array named `a` into array named `t`.

-->

要找出第一个不小于 `x` 的元素，给定的是有序数组 `t`，其中有 `n` 个整数。随便翻一本计算机入门教材，你都能找到下面这种标准写法。

```c++
int lower_bound(int x) {
    int l = 0, r = n - 1;
    while (l < r) {
        int m = (l + r) / 2;
        if (t[m] >= x)
            r = m;
        else
            l = m + 1;
    }
    return t[l];
}
```

<!-- We maintain the indices of first and the last element that may be the answer, compare the element the middle to the key `x`, and then shrink the search interval by half depending how the comparison went. Beautiful in its simplicity. -->

找出查找区间的中间元素，和 `x` 比一下，把区间缩小一半。简洁得漂亮。

`std::lower_bound` 的思路差不多，只是为了兼容迭代器不支持随机访问的容器，写法得更通用一些。它用起点和长度表示查找区间，而非左右端点。为了做到这一点，[Clang](https://github.com/llvm-mirror/libcxx/blob/78d6a7767ed57b50122a161b91f59f19c9bd0d19/include/algorithm#L4169) 和 [GCC](https://github.com/gcc-mirror/gcc/blob/d9375e490072d1aae73a93949aa158fcd2a27018/libstdc%2B%2B-v3/include/bits/stl_algobase.h#L1023) 的实现都用上了下面这一大坨元编程代码。

```c++
template <class _Compare, class _ForwardIterator, class _Tp>
_LIBCPP_CONSTEXPR_AFTER_CXX17 _ForwardIterator
__lower_bound(_ForwardIterator __first, _ForwardIterator __last, const _Tp& __value_, _Compare __comp)
{
    typedef typename iterator_traits<_ForwardIterator>::difference_type difference_type;
    difference_type __len = _VSTD::distance(__first, __last);
    while (__len != 0)
    {
        difference_type __l2 = _VSTD::__half_positive(__len);
        _ForwardIterator __m = __first;
        _VSTD::advance(__m, __l2);
        if (__comp(*__m, __value_))
        {
            __first = ++__m;
            __len -= __l2 + 1;
        }
        else
            __len = __l2;
    }
    return __first;
}
```

只要编译器能消除这些抽象，生成的机器码就大同小异，平均延迟也相差无几。[不出所料](/hpc/cpu-cache/latency)，数组越大，延迟越高。

![](../img/search-std.svg)

大多数人不会手写二分查找，所以这里就用 Clang 的 `std::lower_bound` 作基准。

### 瓶颈在哪儿？

先别急着看优化后的代码。二分查找到底慢在哪儿？

用 [perf](/hpc/profiling/events) 跑一下 `std::lower_bound`，你会发现，大部分时间都花在一条[条件跳转](/hpc/architecture/loops)指令上。

```nasm
       │35:   mov    %rax,%rdx
  0.52 │      sar    %rdx
  0.33 │      lea    (%rsi,%rdx,4),%rcx
  4.30 │      cmp    (%rcx),%edi
 65.39 │    ↓ jle    b0
  0.07 │      sub    %rdx,%rax
  9.32 │      lea    0x4(%rcx),%rsi
  0.06 │      dec    %rax
  1.37 │      test   %rax,%rax
  1.11 │    ↑ jg     35
```

这种[流水线停顿](/hpc/)让查找无法继续，主要有两个[原因](/hpc/pipelining/hazards)。

- 一是*控制冒险*。这里有个无法预测的[分支](/hpc/pipelining/branching)，因为查询值和数组中的键都是独立随机抽取的。每次预测失败，处理器都得停上 10～15 个周期，清空流水线再重新填满。
- 二是*数据冒险*。跳转得等前面的比较完成，比较又得等其中一个操作数从存储系统里取回来。这个数究竟存在哪一层，决定了我们[要等多久](/hpc/cpu-cache/latency)，可能是 0 个周期，也可能是 300 个。

下面就来逐一排除这两个障碍。

## 消除分支

可以用[谓词执行](/hpc/pipelining/branchless)代替分支。为了方便改写，我们借用 STL 的做法，用起点和长度表示查找区间，先把循环改成这样。

```c++
int lower_bound(int x) {
    int *base = t, len = n;
    while (len > 1) {
        int half = len / 2;
        if (base[half - 1] < x) {
            base += half;
            len = len - half;
        } else {
            len = half;
        }
    }
    return *base;
}
```

注意，每轮迭代对 `len` 做的事，无非是除以二，再根据比较结果向下或向上取整。这个条件判断似乎有点多余。不如干脆约定，每次都向上取整。

```c++
int lower_bound(int x) {
    int *base = t, len = n;
    while (len > 1) {
        int half = len / 2;
        if (base[half - 1] < x)
            base += half;
        len -= half; // = ceil(len / 2)
    }
    return *base;
}
```

这样一来，每轮只需用一条[条件移动](/hpc/pipelining/branchless/)指令更新查找区间的起点，再把长度减半。

```c++
int lower_bound(int x) {
    int *base = t, len = n;
    while (len > 1) {
        int half = len / 2;
        base += (base[half - 1] < x) * half; // will be replaced with a "cmov"
        len -= half;
    }
    return *base;
}
```

<!-- pre-compute base pointer for next iteration? -->

这个循环和标准二分查找走的路径并不总是相同。由于区间长度一律*向上*取整，访问的元素会略有不同，偶尔还会多比较一次。好处是，除了每轮的计算更简单，只要数组长度固定，循环次数也就固定了，分支预测失败随之彻底消失。

和许多用到谓词执行的技巧一样，这招很挑编译器。换个编译器，甚至只改一下函数的调用方式，分支都可能留在原地，或者生成的代码不够理想。在 Clang 10 上效果很好，小数组上的速度能达到原来的 2.5～3 倍。

<!-- todo: update numbers -->

![](../img/search-branchless.svg)

有趣的是，数组一大，它反而慢了。这就奇怪了。此时延迟主要来自内存，两种算法访问内存的方式又基本一样，照理说速度应该差不多，甚至无分支版本还能略快一点。

换个角度想，带分支的版本究竟快在哪儿？有了分支，CPU 就可以选一条路径[推测执行](/hpc/pipelining/branching/)。还没来得及确认该往哪边走，它就已经开始取左边或右边的键了。效果相当于一次隐式[预取](/hpc/cpu-cache/prefetching)。

无分支版本享受不到这个好处。处理器把 `cmov` 当作普通指令，分支预测器可不会偷看它的操作数来猜下一步。作为补偿，我们可以在软件里显式预取左右两个子节点的键。

```c++
int lower_bound(int x) {
    int *base = t, len = n;
    while (len > 1) {
        int half = len / 2;
        len -= half;
        __builtin_prefetch(&base[len / 2 - 1]);
        __builtin_prefetch(&base[half + len / 2 - 1]);
        base += (base[half - 1] < x) * half;
    }
    return *base;
}
```

<!-- todo: rerun this too -->

加上预取后，两种实现在大数组上的表现就差不多了。

![](../img/search-branchless-prefetch.svg)

无分支版本的曲线还是升得更快些。带分支的版本还能顺手预取“孙辈”“曾孙辈”等更深层的节点。当然，越往后，猜对的概率越低，每多做一次推测读取，收益都会呈指数衰减。

无分支版本也能提前多取几层，可要发出的预取请求数也会呈指数增长。我们换个思路来优化内存访问。

## 优化布局

二分查找发出的内存请求有一种很特别的模式。

![](../img/binary-search.png)

每次请求的元素有多大可能已经在缓存里？这些访问的[数据局部性](/hpc/external-memory/locality/)怎么样？

- 最后三四次访问的*空间局部性*似乎不错，很可能落在同一条[缓存行](/hpc/cpu-cache/cache-lines)里。可在此之前，每次访问都得在内存里跳出老远。
- 最开始的十来次访问，*时间局部性*似乎不错。走到这一步，可能的比较路径还不算多，所以总会反复和那几个中间元素比较，它们很可能已在缓存里。

想知道不同查询能复用缓存里的数据有多重要，不妨做个实验。每轮都在当前查找区间里随机挑一个元素来比较，不再固定挑中间那个。

```c++
int lower_bound(int x) {
    int l = 0, r = n - 1;
    while (l < r) {
        int m = l + rand() % (r - l);
        if (t[m] >= x)
            r = m;
        else
            l = m + 1;
    }
    return t[l];
}
```

[理论上](#appendix-random-binary-search)，这种随机二分查找平均只比普通版本多做 30%～40% 的比较。可真拿大数组在机器上一跑，耗时却变成了原来的约 6 倍。

![](../img/search-random.svg)

光凭调用 `rand()` 慢，还解释不了这么大的差距。在 L2 与 L3 的交界处，可以清楚地看到内存延迟开始超过生成随机数和[取模](/hpc/arithmetic/division)的开销。现在很可能从头到尾取到的元素都不在缓存里。原先需要操心的只是结尾那一小段。

[缓存相联度](/hpc/cpu-cache/associativity)也可能拖慢查找。如果数组长度是某个很大的二次幂的倍数，这些“热点”元素的下标也会被一些很大的二次幂整除，结果都映射到同一个缓存组，互相挤出缓存。比如，长度为 $2^{20}$ 时，每次二分查找约需 360 纳秒，而长度为 $(2^{20} + 123)$ 时只要约 300 纳秒，相差 20%。这个问题[有办法解决](https://en.wikipedia.org/wiki/Fibonacci_search_technique)，不过眼下还有更要紧的事。为了避开这类缓存效应，下面的数组长度一律取 $\lfloor 1.17^k \rfloor$，其中 $k$ 为整数。

当前内存布局的真正问题在于冷热元素混放，没能充分利用时间局部性。比如，每次查询头一个要读的 $\lfloor n/2 \rfloor$，很可能和几乎从来不读的 $\lfloor n/2 \rfloor + 1$ 挤在同一条缓存行里。

<!--  (sometimes literally never — if it is the first element in a search range of three, and it is indeed the lower bound, we just compare against the middle and deduce it has to be the first element without ever even fetching it) — this is not true -->

下面这张热力图展示了长度为 31 的数组中，每个元素参与比较的预期频率。

![](../img/binary-heat.png)

理想的布局应该把热元素放在一起，冷元素也放在一起。给数组元素重新编号，再按新编号排列，就能得到这样一种对缓存更友好的布局。我们要用的编号法已经有近五百年历史了，而且你多半见过。

### Eytzinger 布局

**Michaël Eytzinger** 是 16 世纪的奥地利贵族，以研究谱系闻名。他最出名的成果是一套给祖先编号的方法，叫作 *Ahnentafel*，德语的意思是“祖先表”。

那时候，家世是件大事，把家世记下来却很费钱。*祖先表*能用很小的篇幅记下一个人的家谱，不必再花额外的地方画图。

它按固定顺序逐代列出一个人的直系祖先。先给本人编号 1，再递归地应用同一条规则。编号为 $k$ 的人，父亲编号为 $2k$，母亲编号为 $(2k+1)$。

以[保罗一世](https://en.wikipedia.org/wiki/Paul_I_of_Russia)为例，他是[彼得大帝](https://en.wikipedia.org/wiki/Peter_the_Great)的曾外孙。

1. 保罗一世
2. 彼得三世（保罗的父亲）
3. [叶卡捷琳娜二世](https://en.wikipedia.org/wiki/Catherine_the_Great)（保罗的母亲）
4. 卡尔·腓特烈（彼得的父亲，保罗的祖父）
5. 安娜·彼得罗芙娜（彼得的母亲，保罗的祖母）
6. 克里斯蒂安·奥古斯特（叶卡捷琳娜的父亲，保罗的外祖父）
7. 约翰娜·伊丽莎白（叶卡捷琳娜的母亲，保罗的外祖母）

这套编号除了紧凑，还有几个有趣的性质。偶数号全是男性，奇数号除 1 号外全是女性。只要知道沿途的父系、母系关系，就能算出某位祖先的编号。比如，从保罗一世往上追溯，依次是彼得三世、安娜·彼得罗芙娜、彼得大帝，所以彼得大帝的编号应该是 $((1 \times 2) \times 2 + 1) \times 2 = 10$。

**在计算机科学中**，这套编号法广泛用于堆、线段树等二叉树的隐式实现。树里不存指针，原先填人名的地方现在放的是数组元素。

把这种布局用在二分查找上，结果如下。

![最后一层的节点从左到右连续排列，因此这棵树略有些不平衡](../img/eytzinger.png)

查找时，从数组的第一个元素出发，每轮根据比较结果跳到 $2 k$ 或 $(2k + 1)$ 即可。

![](../img/eytzinger-search.png)

时间局部性一下就好多了，事实上从理论上说已经最优。节点越靠近树根，在数组里的位置就越靠前，也就越有可能直接从缓存中读到。

![](../img/eytzinger-heat.png)

换个角度看，我们先把下标为偶数的元素依次写到新数组末尾，再从剩下的元素里挑出偶数下标的那一半，紧挨着写在前面。如此反复，直到把根节点放到数组开头。

### 构造

要构造 Eytzinger 数组，可以像上面那样按奇偶性[筛选](/hpc/simd/shuffling/#permutations-and-lookup-tables) $O(\log n)$ 轮。这或许是最快的办法，不过为了让代码短些，这里改用遍历原查找树的方式来构造。

```c++
int a[n], t[n + 1]; // the original sorted array and the eytzinger array we build
//              ^ we need one element more because of one-based indexing

void eytzinger(int k = 1) {
    static int i = 0; // <- careful running it on multiple arrays
    if (k <= n) {
        eytzinger(2 * k);
        t[k] = a[i++];
        eytzinger(2 * k + 1);
    }
}
```

函数接收当前节点编号 `k`，先递归写入查找区间中点左边的所有元素，再写入当前要比较的元素，最后递归写入右边的所有元素。听起来有点绕，抓住下面三点就能看出它为什么是对的。

- 总共恰好写入 `n` 个元素。因为在 `if` 的语句体里，每个 `k` 从 `1` 到 `n` 都只出现一次。
- 每写入一次，指针 `i` 就前进一步，所以取出的恰好是原数组中依次相邻的元素。
- 轮到写入编号为 `k` 的节点时，它左边的所有元素都已经写完了（恰好是 `i`）。

虽然用了递归，这段代码其实很快。所有读取都是顺序的，同一时刻的写入也只涉及 $O(\log n)$ 个不同的内存块。不过，要维护这种排列，无论想清楚怎么做，还是实际算起来，都麻烦得多。往有序数组里插入一个元素，只需把后面那一段右移一位。换成 Eytzinger 数组，几乎得整个重建。

注意，这种遍历和所得的排列与普通二分查找隐含的那棵“树”并不完全对应。比如，左子树可能比右子树大，最多能有右子树的两倍。不过关系不大，两种方法得到的树深都是 $\lceil \log_2 n \rceil$。

还要注意，Eytzinger 数组的下标从 1 开始。后面会看到，这一点对性能很重要。下标 0 的位置可以放一个特殊值，找不到下界时就返回它，类似于 `a.end()` 在 `std::lower_bound` 中的作用。

### 实现查找

现在只靠下标就能沿树往下走。从 $k=1$ 出发，往左走就执行 $k := 2k$，往右走就执行 $k := 2k + 1$。连查找区间的边界都不用保存和重算了。规则这么简单，分支自然也能省掉。

```c++
int k = 1;
while (k <= n)
    k = 2 * k + (t[k] < x);
```

唯一麻烦的是怎么找回答案的下标，因为 $k$ 并不直接指向它。看看这个例子，对应的树在上面已经画过了。

<!--
    array:  0 1 2 3 4 5 6 7 8 9                           
eytzinger:  6 3 7 1 5 8 9 0 2 4                           
1st range:  -------------------  k := 1                    
2nd range:  -------------        k := 2*k     = 2   (6 ≥ 3)
3rd range:  -------              k := 2*k     = 4   (3 ≥ 3)
4th range:      ---              k := 2*k + 1 = 9   (1 < 3)
5th range:        -              k := 2*k + 1 = 19  (2 < 3)
-->

<pre class='center-pre'>
    array:  0 1 2 3 4 5 6 7 8 9                            
eytzinger:  <u>6</u> <u>3</u> 7 <u>1</u> 5 8 9 0 <u>2</u> 4                            
1st range:  ------------?------  k := 2*k     = 2   (6 ≥ 3)
2nd range:  ------?------        k := 2*k     = 4   (3 ≥ 3)
3rd range:  --?----              k := 2*k + 1 = 9   (1 < 3)
4th range:      ?--              k := 2*k + 1 = 19  (2 < 3)
5th range:        !                                        
</pre>

<!-- do we need the last comparison? -->

这里我们在数组 $[0, …, 9]$ 中查找 $x=3$ 的下界。依次和 $6$、$3$、$1$、$2$ 比较，路径是左、左、右、右，最后得到 $k = 19$，连合法的数组下标都算不上。

窍门在于看清最后几步。除非答案是数组最后一个元素，否则途中一定有一次拿 $x$ 和答案比较。发现答案不小于 $x$ 之后，我们会往左走一次，随后一路向右，直到叶子，因为接下来和 $x$ 比较的元素都比它小。所以想找回答案，只需回退末尾连续的几次右转，再多退一步。

有个很漂亮的办法。每次右转都会在 $k$ 的二进制表示里留下一个 1。数一数末尾连续的 1 有几个，再把 $k$ 右移这么多位外加一位就行了。具体做法是先按位取反（`~k`），再用“查找第一个置位”的指令。

```c++
int lower_bound(int x) {
    int k = 1;
    while (k <= n)
        k = 2 * k + (t[k] < x);
    k >>= __builtin_ffs(~k);
    return t[k];
}
```

跑一下看看……嗯，结果好像没*那么*好。

![](../img/search-eytzinger.svg)

小数组上的延迟与无分支二分查找相当，毕竟核心代码只有两行，倒也不奇怪。问题是，延迟曲线早早就开始往上蹿了。Eytzinger 布局丢掉了空间局部性带来的好处，最后比较的三四个元素不再挤在同一条缓存行里，而得分别去取。

你可能会问，时间局部性变好了，难道还补不回来吗？以前一条缓存行只有约 $\frac{1}{16}$ 的空间用来存放一个热点元素，现在整条都用上了。有效缓存容量相当于扩大了 16 倍，查找开头能命中缓存的请求也就多了 $\log_2 16 = 4$ 次。

再想一想就会发现，还真补不回来。原来顺手缓存的另外 15 个元素并非毫无用处，而且硬件预取器还可能把相邻的缓存行也取回来。如果此次请求已接近查找尾声，后面要读的元素很可能全在缓存里了。这样算来，最后可能命中缓存的其实有六七次之多，远超三四次。

这么一看，换布局似乎是个馊主意。别急，还有办法让它值回票价。

### 预取

和前面的无分支二分查找一样，我们可以用软件预取掩盖内存延迟。这次左右子节点不必各发一条预取指令。它们在 Eytzinger 数组里紧挨着，下标分别是 $2 k$ 和 $(2k + 1)$，很可能就在同一条缓存行里，一条指令就够了。

再往下一层也一样。节点 $k$ 的孙辈在内存中同样连续排列。

```
2 * 2 * k           = 4 * k
2 * 2 * k + 1       = 4 * k + 1
2 * (2 * k + 1)     = 4 * k + 2
2 * (2 * k + 1) + 1 = 4 * k + 3
```

<!--
\begin{aligned}
   2 \cdot 2 \cdot k       &= 4 \cdot k
\\ 2 \cdot 2 \cdot k + 1   &= 4 \cdot k + 1
\\ 2 \cdot (2 \cdot k) + 1 &= 4 \cdot k + 2
\\ 2 \cdot (2 \cdot k + 1) + 1 &= 4 \cdot k + 3
\end{aligned}
-->

一条指令也能把它们所在的缓存行取回来。有意思……既然如此，何必只提前取一层？不妨看看一条缓存行最多能装下多少个同一层的后代，直接取那一层。答案是 $\frac{64}{4} = 16$ 个，也就是往下数第四代，下标从 $16k$ 到 $(16k + 15)$。

不过，随便挑这 16 个元素中的一个来预取，很可能只能取回一部分。它们也许跨了两条缓存行。我们当然可以把第一个*和*最后一个都预取一遍，但要想只发一次请求，得注意第一个元素的下标 $16k$ 能被 $16$ 整除。因此，它的地址等于数组基址加上一个偏移量，而这个偏移量恰好是缓存行大小 $16 \cdot 4 = 64$ 的整数倍。只要数组从一条缓存行的起点开始，这 $16$ 个后代就一定在同一条缓存行上。正合我意。

所以，只需把数组[对齐](/hpc/cpu-cache/alignment)。

```c++
t = (int*) std::aligned_alloc(64, 4 * (n + 1));
```

然后每轮预取下标为 $16 k$ 的元素。

```c++
int lower_bound(int x) {
    int k = 1;
    while (k <= n) {
        __builtin_prefetch(t + k * 16);
        k = 2 * k + (t[k] < x);
    }
    k >>= __builtin_ffs(~k);
    return t[k];
}
```

在大数组上，速度达到了上一版的 3～4 倍，约为 `std::lower_bound` 的 2 倍。只加了两行代码，挺值。

![](../img/search-eytzinger-prefetch.svg)

说到底，我们是把预取提前了四步，让多个内存请求重叠执行，从而隐藏延迟。如果计算本身不花时间，理论上速度应该能达到原来的 4 倍左右。实际加速要温和一些。

还可以试着提前四步以上，甚至仍然只发一条预取指令。我们只请求第一条缓存行，指望硬件顺手把相邻的几条也取回来。这招有没有用，就看具体硬件了。

```c++
__builtin_prefetch(t + k * 32);
```

还有一点，最后几次预取其实没必要，地址甚至可能落在程序获分配的内存区域之外。多数现代 CPU 会把无效预取当成空操作，一般没什么问题，但在某些平台上可能拖慢速度。可以试着把最后四轮左右单独拆出来，去掉里面的预取。

这招让我们最多能提前四步读取元素，代价是拿富余的内存[带宽](/hpc/cpu-cache/bandwidth)换更低的[延迟](/hpc/cpu-cache/latency)。如果在不同硬件线程上同时跑多个实例，或者后台恰好还有别的计算在大量访问内存，基准测试结果就会[明显受影响](/hpc/cpu-cache/sharing)。

我们还能做得更好。与其每次并行取四条缓存行，能不能把需要读取的缓存行数*减到四分之一*？[下一节](../s-tree)就来看看这种思路。

<!--

But that was a small detour. Let's get back to optimizing for *large* arrays.

[Part 2](https://algorithmica.org/en/b-tree) explores efficient implementation of implicit static B-trees in bandwidth-constrained environment.

-->

### 消除最后一个分支

最后再收个尾。注意到 Eytzinger 查找的曲线有些凹凸不平了吗？这可不是随机噪声。放大看看。

![](../img/search-eytzinger-small.svg)

当数组长度形如 $1.5 \cdot 2^k$ 时，延迟会多出约 10 纳秒。这是循环本身的分支预测错了，确切地说，错在最后那一次。当数组长度离二次幂较远时，很难预测循环究竟要跑 $\lfloor \log_2 n \rfloor$ 轮还是 $\lfloor \log_2 n \rfloor + 1$ 轮。于是有一半的概率会恰好预测错一次。

一个办法是用正无穷把数组补到下一个二次幂，不过这有点浪费内存。我们可以先跑完固定的最少轮数，再用谓词执行处理最后一次比较。必要时把比较对象换成一个占位元素，保证它小于 $x$，这样还原答案时，这次比较就会被抵消。

```c++
t[0] = -1; // an element that is less than x
iters = std::__lg(n + 1);

int lower_bound(int x) {
    int k = 1;

    for (int i = 0; i < iters; i++)
        k = 2 * k + (t[k] < x);

    int *loc = (k <= n ? t + k : t);
    k = 2 * k + (*loc < x);

    k >>= __builtin_ffs(~k);

    return t[k];
}
```

现在曲线平滑了。小数组上也只比无分支二分查找慢几个周期。

![](../img/search-eytzinger-branchless.svg)

有意思的是，这回 GCC 没能把分支换成 `cmov`，Clang 却做到了。比分一比一。

### 附录：随机二分查找

顺便说一句，精确求出随机二分查找的期望比较次数，本身就是一道很有意思的数学题。不妨先自己试试！

如果想用*算法*算出来，可以做动态规划。记 $f_n$ 为在长度为 $n$ 的查找区间里寻找一个随机下界所需的期望比较次数。根据之前算出的 $f_n$，枚举全部 $(n - 1)$ 种可能的划分，就能求出它。

$$
f_n = \sum_{l = 1}^{n - 1} \frac{1}{n-1} \cdot \left( f_l \cdot \frac{l}{n} + f_{n - l} \cdot \frac{n - l}{n} \right) + 1
$$

直接套公式，算法复杂度为 $O(n^2)$。把求和项重新排一下，就有了优化的余地。

$$
\begin{aligned}
f_n &= \sum_{i = 1}^{n - 1} \frac{ f_i \cdot i + f_{n - i} \cdot (n - i) }{ n \cdot (n - 1) } + 1
\\  &= \frac{2}{n \cdot (n - 1)} \cdot \sum_{i = 1}^{n - 1} f_i \cdot i + 1
\end{aligned}
$$

要更新 $f_n$，只需求出 $f_i \cdot i$ 在所有 $i < n$ 上的和。为此引入两个新变量。

$$
g_n = f_n \cdot n,
\;\;
s_n = \sum_{i=1}^{n} g_n
$$

现在可以依次递推。

$$
\begin{aligned}
g_n &= f_n \cdot n
     = \frac{2}{n-1} \cdot \sum_{i = 1}^{n - 1} g_i + n
     = \frac{2}{n - 1} \cdot s_{n - 1} + n
\\ s_n &= s_{n - 1} + g_n
\end{aligned}
$$

这样就得到了一个 $O(n)$ 的算法。还能再进一步，把 $g_n$ 代入 $s_n$ 的递推式。

$$
\begin{aligned}
s_n &= s_{n - 1} + \frac{2}{n - 1} \cdot s_{n - 1} + n
\\  &= (1 + \frac{2}{n - 1}) \cdot s_{n - 1} + n
\\  &= \frac{n + 1}{n - 1} \cdot s_{n - 1} + n
\end{aligned}
$$

<!-- todo: can we simplify the proof and get rid of r? -->

下一步稍微绕一点。我们这样定义 $r_n$。

$$
\begin{aligned}
r_n &= \frac{s_n}{n}
\\  &= \frac{1}{n} \cdot \left(\frac{n + 1}{n - 1} \cdot s_{n - 1} + n\right)
\\  &= \frac{n + 1}{n} \cdot \frac{s_{n - 1}}{n - 1} + 1
\\  &= \left(1 + \frac{1}{n}\right) \cdot r_{n - 1} + 1
\end{aligned}
$$

把它代入之前求出的 $g_n$ 的公式。

$$
g_n = \frac{2}{n - 1} \cdot s_{n - 1} + n = 2 \cdot r_{n - 1} + n
$$

回忆一下，$g_n = f_n \cdot n$，于是可以把 $r_{n - 1}$ 表示成 $f_n$ 的函数。

$$
f_n \cdot n = 2 \cdot r_{n - 1} + n
\implies
r_{n - 1} = \frac{(f_n - 1) \cdot n}{2}
$$

最后一步。刚才我们把 $r_n$ 写成了 $r_{n - 1}$ 的函数，又把 $r_{n - 1}$ 写成了 $f_n$ 的函数。把这两步串起来，就能把 $f_{n + 1}$ 写成 $f_n$ 的函数。

$$
\begin{aligned}
&&\quad r_n &= \left(1 + \frac{1}{n}\right) \cdot r_{n - 1} + 1
\\ &\Rightarrow & \frac{(f_{n + 1} - 1) \cdot (n + 1)}{2} &= \left(1 + \frac{1}{n}\right) \cdot \frac{(f_n - 1) \cdot n}{2} + 1
\\ &&&= \frac{n + 1}{2} \cdot (f_n - 1) + 1
\\ &\Rightarrow & (f_{n + 1} - 1) &= (f_{n} - 1) + \frac{2}{n + 1}
\\ &\Rightarrow &f_{n + 1} &= f_{n} + \frac{2}{n + 1}
\\ &\Rightarrow &f_{n} &= f_{n - 1} + \frac{2}{n}
\\ &\Rightarrow &f_{n} &= \sum_{k = 2}^{n} \frac{2}{k}
\end{aligned}
$$

最后这个式子是[调和级数](https://en.wikipedia.org/wiki/Harmonic_series_(mathematics))部分和的两倍。大家知道，部分和与 $\ln n$ 渐近等价（当 $n \to \infty$ 时）。所以，随机二分查找的比较次数约为普通二分查找的 $\frac{2 \ln n}{\log_2 n} = 2 \ln 2 \approx 1.386$ 倍。

### 致谢

本文的主要灵感来自 Paul-Virak Khuong 和 Pat Morin 的论文《[面向比较查找的数组布局](https://arxiv.org/pdf/1509.05053.pdf)》。论文长达 46 页，更详细地讨论了这里介绍的几种方法，以及许多效果稍差的方案。强烈推荐你也读一读，这是我最喜欢的性能工程论文之一。

感谢 Marshall Lochbaum [给出](https://github.com/algorithmica-org/algorithmica/issues/57)随机二分查找的证明。靠我自己肯定推不出来。

这些漂亮的布局示意图也是我很久以前从某个博客上偷来的。如今既想不起博客的名字，也忘了图片用的是什么许可协议，反向搜图也找不到了。无论你是谁，多谢你高抬贵手，不来告我！
