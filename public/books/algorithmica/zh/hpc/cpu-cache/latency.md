---
title: 访存延迟
weight: 2
---

[带宽](../bandwidth)的概念虽然更复杂，观察和测量起来却比延迟容易得多。只要连续发出大量相互独立的读写请求，调度器就能提前看到这些请求，重新排列并重叠执行，从而隐藏延迟，最大限度地提高总吞吐量。

要测量*延迟*，就得设计一个让 CPU 无法“作弊”的实验，不能让它提前知道接下来会访问哪些内存位置。一个办法是生成一个大小为 $N$、恰好构成单个环的随机排列，然后沿着这个排列反复绕圈。

```cpp
int p[N], q[N];

// generating a random permutation
iota(p, p + N, 0);
random_shuffle(p, p + N);

// this permutation may contain multiple cycles,
// so instead we use it to construct another permutation with a single cycle
int k = p[N - 1];
for (int i = 0; i < N; i++)
    k = q[k] = p[i];

for (int t = 0; t < K; t++)
    for (int i = 0; i < N; i++)
        k = q[k];
```

这样遍历数组中的所有元素，比顺序遍历*慢得多*，足足差了几个数量级。它既无法利用 [SIMD](/hpc/simd)，还会导致[流水线停顿](/hpc/pipelining)，大量指令堵在一起，全都在等内存送回同一份数据。

这种不利于性能的访问模式称为*指针追逐*，在数据结构中非常常见，尤其是用高级语言编写的数据结构。这些语言为了支持动态类型，往往会在堆上分配大量对象，并用指针引用它们。

![](../img/latency-throughput.svg)

讨论延迟时，用周期或纳秒比用吞吐量单位更直观。因此把上图的纵坐标取倒数，得到下图。

![](../img/permutation-latency.svg)

注意，这两张图里的陡变都不像带宽图上那么明显。原因是即使数组无法完全装入上一级缓存，访问时仍有一定概率命中它。

### 理论延迟

更严格地说，若缓存系统共有 $k$ 级，各级容量为 $s_i$、延迟为 $l_i$，那么平均延迟不能简单地取最慢一级的访问时间，而应按下式计算。

$$
E[L] = \frac{
      s_1 \cdot l_1
    + (s_2 - s_1) \cdot l_2
%    + (s_3 - s_2) \cdot l_3
    + \ldots
    + (N - s_k) \cdot l_{RAM}
    }{N}
$$

如果把最慢一级缓存之前的所有细节都抽象掉，公式就可以简化为

$$
E[L] = \frac{N \cdot l_{last} - C}{N} = l_{last} - \frac{C}{N}
$$

随着 $N$ 增大，期望延迟逐渐趋近 $l_{last}$。眯起眼睛看，吞吐量（延迟的倒数）曲线大致像是由几段经过平移和缩放的双曲线拼起来的。

$$
\begin{aligned}
E[L]^{-1} &= \frac{1}{l_{last} - \frac{C}{N}}
\\        &= \frac{N}{N \cdot l_{last} - C}
\\        &= \frac{1}{l_{last}} \cdot \frac{N + \frac{C}{l_{last}} - \frac{C}{l_{last}}}{N - \frac{C}{l_{last}}}
\\        &= \frac{1}{l_{last}} \cdot \left(\frac{1}{N \cdot \frac{l_{last}}{C} - 1} + 1\right)
\\        &= \frac{1}{k \cdot (x - x_0)} + y_0
\end{aligned}
$$

要得到各级缓存的实际延迟，可以反复应用第一个公式，先求出 $l_1$，再求 $l_2$，依此类推。也可以直接读取每次陡变之前的值，与真实延迟的偏差应该在 10%～15% 以内。

还有更直接的延迟测量方法，比如使用[非临时读取](../bandwidth)，不过这里的基准测试更能反映实际的访问模式。

<!--

E[L] \approx \frac{s_{k} \cdot l_{k} + (N - s_k) \cdot l_{k+1}}{N}
= l_{k+1} - \frac{s_k \cdot (l_{k+1} - l_k)}{N} 

-->

### 主频的影响

与带宽类似，CPU 各级缓存的延迟都随主频按比例变化，RAM 则不同。打开自动加速功能改变主频，就能观察到这种差异。

![](../img/permutation-boost.svg)

换成相对加速比来画，结果就好理解多了。

![](../img/permutation-boost-speedup.svg)

你可能会以为，数组完全装得进 CPU 缓存时，速度会翻倍，数组放在 RAM 中时，两者速度大致相同。实际情况有些出入。即使访问 RAM，主频较低时也会多出一小段固定延迟。原因在于 CPU 向主存发出读请求前，得先检查自己的缓存，以便把 RAM 带宽留给可能需要它的其他进程。

[虚拟内存的实现细节](../paging)和 [RAM 特有的时序参数](../mlp)也会对访存延迟产生些许影响。后面会再讨论这些因素。
