---
title: 基准测试
weight: 6
---

多数优秀的软件工程实践都在以某种方式缩短*开发周期*。你希望更快地编译软件（构建系统），尽早发现错误（静态分析、持续集成），新版一准备好就发布（持续部署），还能及时响应用户反馈（敏捷开发）。

性能工程也一样。方法得当的话，它也该是个循环。

1. 运行程序，收集指标。
2. 找出瓶颈。
3. 消除瓶颈，回到第 1 步。

本节将讨论基准测试，介绍一些缩短这个周期、加快迭代的实用技巧。多数建议源于写这本书的经历，因此你能在本书的[代码仓库](https://github.com/sslotin/ahm-code)中找到许多实际使用这些配置的例子。

### 在 C++ 中做基准测试

基准测试代码有几种写法。最常见的大概是把要比较的几种同语言实现放到同一个文件里，在 `main` 函数中分别调用它们，在同一份源码里算出所有需要的指标。

这种方法的缺点是要写许多样板代码，每个实现都得复制一遍。借助元编程可以缓解一部分问题。例如，要对多种[最大公约数算法](/hpc/algorithms/gcd)的实现做基准测试，下面这个高阶函数可以大幅减少测试代码量。

```c++
const int N = 1e6, T = 1e9 / N;
int a[N], b[N];

void timeit(int (*f)(int, int)) {
    clock_t start = clock();

    int checksum = 0;

    for (int t = 0; t < T; t++)
        for (int i = 0; i < n; i++)
            checksum ^= f(a[i], b[i]);
    
    float seconds = float(clock() - start) / CLOCKS_PER_SEC;

    printf("checksum: %d\n", checksum);
    printf("%.2f ns per call\n", 1e9 * seconds / N / T);
}

int main() {
    for (int i = 0; i < N; i++)
        a[i] = rand(), b[i] = rand();
    
    timeit(std::gcd);
    timeit(my_gcd);
    timeit(my_another_gcd);
    // ...

    return 0;
}
```

这种方法开销很低，能让你多做实验，[得到更准确的结果](../noise)。虽然还有些重复操作，不过大部分都能借助框架自动完成。C++ 里最流行的选择是 [Google 的基准测试库](https://github.com/google/benchmark)。有些编程语言还自带方便的基准测试工具，特别值得一提的是 [Python 的 timeit 函数](https://docs.python.org/3/library/timeit.html)和 [Julia 的 @benchmark 宏](https://github.com/JuliaCI/BenchmarkTools.jl)。

C 和 C++ 虽然*运行效率*高，*开发效率*却算不上一流，做数据分析时尤其如此。如果算法依赖输入规模等参数，每种实现都要收集多个数据点，最好把基准测试代码接入外部环境，换用其他工具分析结果。

### 分离不同实现

要提高模块化程度和复用性，可以把测试和分析代码全部从算法实现中分离出来，再把各个版本分别写在不同文件里，统一接口。

在 C/C++ 中，可以建一个公共头文件（如 `gcd.hh`），放入函数接口，并把所有基准测试代码放进其中的 `main` 函数。

```c++
int gcd(int a, int b); // to be implemented

// for data structures, you also need to create a setup function
// (unless the same preprocessing step for all versions would suffice)

int main() {
    const int N = 1e6, T = 1e9 / N;
    int a[N], b[N];
    // careful: local arrays are allocated on the stack and may cause stack overflow
    // for large arrays, allocate with "new" or create a global array

    for (int i = 0; i < N; i++)
        a[i] = rand(), b[i] = rand();

    int checksum = 0;

    clock_t start = clock();

    for (int t = 0; t < T; t++)
        for (int i = 0; i < n; i++)
            checksum += gcd(a[i], b[i]);
    
    float seconds = float(clock() - start) / CLOCKS_PER_SEC;

    printf("%d\n", checksum);
    printf("%.2f ns per call\n", 1e9 * seconds / N / T);
    
    return 0;
}
```

然后给各个版本分别创建实现文件（比如 `v1.cc`、`v2.cc` 等，有合适的名字也可以起得更有意义些），让它们都包含那个公共头文件。

```c++
#include "gcd.hh"

int gcd(int a, int b) {
    if (b == 0)
        return a;
    else
        return gcd(b, a % b);
}
```

这么做的目的就是无须改动任何源码文件，在命令行里就能测试某个指定版本。为此，还可以把算法的各项参数也开放出来，比如从命令行参数中解析它们。

```c++
int main(int argc, char* argv[]) {
    int N = (argc > 1 ? atoi(argv[1]) : 1e6);
    const int T = 1e9 / N;

    // ...
}
```

另一种办法是使用 C 风格的全局宏定义，编译时用 `-D N=...` 选项传入。

```c++
#ifndef N
#define N 1000000
#endif

const int T = 1e9 / N;
```

这样就能利用编译期常量，对某些算法的性能可能大有好处。代价是每次修改参数都得重新构建程序，要遍历一系列参数值收集指标就会耗时得多。

### Makefile

<!-- TODO -->

拆分源文件后，就可以用 [Make](https://en.wikipedia.org/wiki/Make_(software)) 等能缓存构建结果的系统加快编译。

我通常会把下面这份 Makefile 稍作改动，用在各个项目里。

```c++
compile = g++ -std=c++17 -O3 -march=native -Wall

%: %.cc gcd.hh
	$(compile) $< -o $@ 

%.s: %.cc gcd.hh
	$(compile) -S -fverbose-asm $< -o $@

%.run: %
	@./$<

.PHONY: %.run
```

现在要编译 `example.cc`，只需运行 `make example`，用 `make example.run` 还能自动运行它。

也可以把计算统计量的脚本加到 Makefile 里，或加入对 `perf stat` 的调用，让性能分析自动完成。

### Jupyter 笔记本

为了加快上层的数据分析工作，可以创建一个 Jupyter 笔记本，把所有脚本放在里面，图也都在里面画。

写个包装函数来测试指定实现会很方便，让它只返回一个标量结果。

```python
def bench(source, n=2**20):
    !make -s {source}
    if _exit_code != 0:
        raise Exception("Compilation failed")
    res = !./{source} {n} {q}
    duration = float(res[0].split()[0])
    return duration
```

接下来就能用它写出简洁的分析代码。

```python
ns = list(int(1.17**k) for k in range(30, 60))
baseline = [bench('std_lower_bound', n=n) for n in ns]
results = [bench('my_binary_search', n=n) for n in ns]

# plotting relative speedup for different array sizes
import matplotlib.pyplot as plt

plt.plot(ns, [x / y for x, y in zip(baseline, results)])
plt.show()
```

一旦建立起这套工作流程，迭代速度就会快得多，你也能把精力集中在优化算法本身上。
