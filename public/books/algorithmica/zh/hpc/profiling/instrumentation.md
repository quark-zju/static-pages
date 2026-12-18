---
title: 插桩
weight: 1
published: true
---

<!-- pv in Linux, pipes -->

*插桩*这个术语听起来很复杂，其实就是往程序中插入计时器和其他跟踪代码。最简单的例子是在类 Unix 系统中用 `time` 工具测量整个程序的执行时间。

更多时候，我们想知道程序的*哪些部分*需要优化。编译器和 IDE 自带的工具可以自动为指定函数计时，不过更稳妥的办法是利用语言提供的计时手段自己动手。

```cpp
clock_t start = clock();
do_something();
float seconds = float(clock() - start) / CLOCKS_PER_SEC;
printf("do_something() took %.4f", seconds);
```

有个细节需要注意，运行特别快的函数没法这样测量。`clock` 函数返回的时间戳以微秒（$10^{-6}$ 秒）为单位，调用本身还可能耗时几百纳秒。其他计时工具的粒度同样至少有一微秒。在底层优化的世界里，一微秒简直长得像永恒。

想提高精度，可以在循环中反复调用函数，只给整个循环计一次时，再用总时间除以迭代次数。

```cpp
#include <stdio.h>
#include <time.h>

const int N = 1e6;

int main() {
    clock_t start = clock();

    for (int i = 0; i < N; i++)
        clock(); // benchmarking the clock function itself

    float duration = float(clock() - start) / CLOCKS_PER_SEC;
    printf("%.2fns per iteration\n", 1e9 * duration / N);

    return 0;
}
```

还得确保测量不受缓存、编译器消除代码等因素的干扰。这本身就是个相当复杂的话题，我们会在[本章末尾](../benchmarking)详细讨论。

### 事件采样

插桩还可以收集其他类型的信息，帮助我们理解特定算法的性能。例如，

- 对哈希函数，我们关心输入的平均长度。
- 对二叉树，我们关心树的大小和高度。
- 对排序算法，我们想知道它做了多少次比较。

同样，可以在代码里插入计数器，计算这些与算法有关的统计量。

加入计数器的缺点是会引入额外开销。不过，只随机抽取很小一部分调用做统计，就能几乎完全消除这项开销。

```c++
void query() {
    if (rand() % 100 == 0) {
        // update statistics
    }
    // main logic
}
```

只要采样率足够低，每次调用就只多出生成一个随机数和判断一次条件的开销。有意思的是，借助一点统计学技巧，还能再优化一些。

从数学上看，我们在反复从[伯努利分布](https://en.wikipedia.org/wiki/Bernoulli_distribution)采样（$p$ 为采样率），直到第一次成功。还有一种分布直接描述伯努利试验直到第一次成功需要做多少次，叫作[几何分布](https://en.wikipedia.org/wiki/Geometric_distribution)。我们可以改为从这个分布采样，用结果初始化一个递减计数器。

```c++
void query() {
    static next_sample = geometric_distribution(sample_rate);
    if (next_sample--) {
        next_sample = geometric_distribution(sample_rate);
        // ...
    }
    // ...
}
```

这样就无须每次调用都生成新的随机数，只在决定收集统计数据时重置计数器即可。

在大型项目中，负责开发库算法的人经常用这类技巧收集性能分析数据，尽量少影响最终程序的性能。
