---
title: 预取
weight: 6
---

如果能预测接下来可能访问的数据在哪里，就可以利用存储硬件提供的[并发能力](../mlp)提前*预取*数据。当流水线中没有[数据冒险或控制冒险](/hpc/pipelining/hazards)时，这很容易做到。CPU 只需提前查看指令流，乱序执行访存操作即可。

有时指令流中还看不到接下来要访问的位置，却仍有很大把握能预测出来。这时可以用其他方式预取。

- 显式预取。单独读取下一个数据字或同一缓存行中的任意字节，让它进入更靠近核心的缓存。
- 隐式预取。采用顺序遍历等简单的访问模式，存储硬件识别后就能自动开始预取。

隐藏访存延迟是提高性能的关键，因此本节将深入探讨预取技巧。

### 硬件预取

稍加修改[指针追逐](../latency)基准测试，就能展示硬件预取的效果。这次生成排列时，让 CPU 在遍历排列的过程中依次请求连续的缓存行，但在每条缓存行内部仍然随机访问各个元素。

```cpp
int p[15], q[N];

iota(p, p + 15, 1);

for (int i = 0; i + 16 < N; i += 16) {
    random_shuffle(p, p + 15);
    int k = i;
    for (int j = 0; j < 15; j++)
        k = q[k] = i + p[j];
    q[k] = i + 16;
}
```

这里没必要画图，因为画出来只会是一条水平线。无论数组多大，延迟都是 3 纳秒。指令调度器依旧不知道下一步要取什么，但硬件预取器光看访存记录就能识别其中的规律，提前开始载入下一条缓存行，从而降低延迟。

大多数情况下，硬件预取已经足够聪明，但它只能识别简单的模式。可以同时正向或反向遍历多个数组，步长稍大一些也行，不过差不多就到此为止了。再复杂一点，预取器就摸不着头脑，得靠我们出手相助。

### 软件预取

软件预取最简单的做法是用 `mov` 或其他访存指令载入缓存行中的任意字节。不过 CPU 还有一条专用的 `prefetch` 指令，只把缓存行调入更近的缓存，不做其他操作。C 和 C++ 标准都没有规定这条指令，但大多数编译器都提供了对应的内建函数 `__builtin_prefetch`。

```c++
__builtin_prefetch(&a[k]);
```

想找个能体现它用处的*简单*例子还真不容易。要让指针追逐基准测试从软件预取中受益，构造的排列必须同时满足三个条件，既能绕完整个数组，又让硬件预取器无法预测，还要能轻松算出接下来的地址。

好在可以利用[线性同余生成器](https://en.wikipedia.org/wiki/Linear_congruential_generator)的周期性质。当模数 $n$ 为素数时，可以选择合适的参数使生成器的周期恰好为 $n$。让当前下标充当生成器的状态，用它生成排列，就能满足所有要求。

```cpp
const int n = find_prime(N); // largest prime not exceeding N

for (int i = 0; i < n; i++)
    q[i] = (2 * i + 1) % n;
```

运行这段代码，性能与普通随机排列相当。但现在我们可以提前看一眼后面的元素了。

```cpp
int k = 0;

for (int t = 0; t < K; t++) {
    for (int i = 0; i < n; i++) {
        __builtin_prefetch(&q[(2 * k + 1) % n]);
        k = q[k];
    }
}
```

计算下一个地址有些开销，但只要数组足够大，速度就能接近原来的两倍。

![](../img/sw-prefetch.svg)

有趣的是，利用线性同余函数的下述规律，还能一次向前预取不止一个元素。

$$
\begin{aligned}
   f(x)   &= 2 \cdot x + 1
\\ f^2(x) &= 4 \cdot x + 2 + 1
\\ f^3(x) &= 8 \cdot x + 4 + 2 + 1
\\ &\ldots
\\ f^k(x) &= 2^k \cdot x + (2^k - 1)
\end{aligned}
$$

因此，要提前载入往后数第 `D` 个元素，可以这样做。

```cpp
__builtin_prefetch(&q[((1 << D) * k + (1 << D) - 1) % n]);
```

如果每次迭代都发出这个请求，平均就能同时预取前方的 `D` 个元素，使吞吐量达到原来的 `D` 倍。先不考虑 `D` 过大时整数溢出等问题，平均延迟可以任意接近计算下一个下标的成本（这里主要耗在[取模运算](/hpc/arithmetic/division)上）。

![](../img/sw-prefetch-others.svg)

注意，这个例子是刻意构造的。在实际程序里尝试加入软件预取，失败的时候往往比成功多。主要原因是必须额外发出一条访存指令，它可能会与其他指令争用资源。相比之下，这里的硬件预取只在内存和缓存总线空闲时才启动，因此不会造成这种干扰。

软件预取还可以指定把数据取到哪一级缓存。当你不确定是否会用到某份数据，又不想把 L1 缓存里已有的内容挤出去时，就可以这么做。内建函数 `_mm_prefetch` 的第二个参数是一个指定缓存级别的整数。这个技巧配合[非临时载入与存储](../bandwidth#bypassing-the-cache)使用很有用。

<!--

In the bandwidth benchmark, we iterated over array and fetched its elements. Although separately each memory read in that case is not different from the fetch in pointer chasing, they run much faster because they can are overlapped: and in fact, CPU issues read requests in advance without waiting for the old ones to complete, so that the results come about the same time as the CPU needs them.

Apart from having a very large pipeline and using the fact that scheduler can look ahead in it, modern memory controllers can detect simple patterns such as iterating backwards, forwards, including using constant small-ish strides.

### Speculative Execution

In fact, this sometimes works even when we are not sure which instruction is going to be executed next due to [speculative execution]. Consider the following example:

```cpp
bool cond = some_long_memory_operation();

if (cond)
    do_this_fast_operation();
else
    do_that_fast_operation();
```

What most modern CPUs do is they start evaluating one (most likely) branch without waiting for the condition to be computed. If they are right, then you will progress faster, and if they are wrong, the worst thing will happen is they discard some useless computation. This includes memory operations too, including cache system — because, well, we wait for a hundred cycles anyway, why not evaluate at least one of the branches ahead of time. By the way, this is what Meltdown was all about.

-->
