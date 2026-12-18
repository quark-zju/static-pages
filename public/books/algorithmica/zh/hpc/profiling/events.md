---
title: 统计性能分析
weight: 2
---

用[插桩](../instrumentation)做性能分析相当费事，尤其是想同时了解程序里多处小段代码的表现时。即使能用工具自动完成一部分工作，插桩本身的开销仍让某些细粒度统计数据难以获取。

有一种对程序干扰更小的办法，每隔一段随机长度的时间中断程序，看看指令指针停在哪里。指针落在各函数代码块里的次数大致与执行各函数的总耗时成正比。这样还能获取其他有用信息，比如查看[调用栈](/hpc/architecture/functions)，了解函数之间的调用关系。

原则上，只要用 `gdb` 运行程序，时不时随机按一下 `ctrl+c` 就能做到。不过，现代 CPU 和操作系统为这类性能分析提供了专门的工具。

### 硬件事件

硬件*性能计数器*是微处理器内置的特殊寄存器，能记录某些硬件活动发生的次数。把它们加到芯片上的成本很低，因为本质上它们就是接了一根触发信号线的二进制计数器。

每个性能计数器都与大片电路相连，可以配置成每当特定硬件事件发生时就加一，例如分支预测失败或缓存未命中。程序开始时把计数器清零，运行结束时输出里面的值，就能得到整个执行期间某个事件发生的确切次数。

还可以通过分时复用跟踪多个事件，即每隔相同的时间暂停程序，重新配置计数器。这时得到的是统计估计值，无法做到完全精确。要注意，不能简单地靠提高采样频率来提高精度，因为这样对性能的影响太大，会让分布失真。所以，要同时收集多项统计数据，得让程序运行更长时间。

总体而言，基于事件的统计性能分析通常是诊断性能问题最简单有效的办法。

### 用 perf 分析性能

采用上述事件采样技术的性能分析工具称为*统计性能分析器*。这类工具很多，本书主要使用 Linux 内核随附的 [perf](https://perf.wiki.kernel.org/)。在其他系统上，可以使用英特尔的 [VTune](https://software.intel.com/content/www/us/en/develop/tools/oneapi/components/vtune-profiler.html#gs.cuc0ks)，就我们的用途而言，两者功能大致相当。VTune 可以免费使用，但属于专有软件，每 90 天要续一次社区许可证，而 perf 是自由软件。

perf 是一款根据程序实际运行情况生成报告的命令行工具。它无须源码，能分析的应用范围很广，哪怕涉及多个进程、需要与操作系统交互也没问题。

为了方便讲解，我写了个小程序，创建一个包含一百万个随机整数的数组，排序后在上面执行一百万次二分查找。

```c++
void setup() {
    for (int i = 0; i < n; i++)
        a[i] = rand();
    std::sort(a, a + n);
}

int query() {
    int checksum = 0;
    for (int i = 0; i < n; i++) {
        int idx = std::lower_bound(a, a + n, rand()) - a;
        checksum += idx;
    }
    return checksum;
}
```

编译好（`g++ -O3 -march=native example.cc -o run`）之后，用 `perf stat ./run` 运行，就会输出执行期间各项基本性能事件发生的次数。

```yaml
 Performance counter stats for './run':

        646.07 msec task-clock:u               # 0.997 CPUs utilized          
             0      context-switches:u         # 0.000 K/sec                  
             0      cpu-migrations:u           # 0.000 K/sec                  
         1,096      page-faults:u              # 0.002 M/sec                  
   852,125,255      cycles:u                   # 1.319 GHz (83.35%)
    28,475,954      stalled-cycles-frontend:u  # 3.34% frontend cycles idle (83.30%)
    10,460,937      stalled-cycles-backend:u   # 1.23% backend cycles idle (83.28%)
   479,175,388      instructions:u             # 0.56  insn per cycle         
                                               # 0.06  stalled cycles per insn (83.28%)
   122,705,572      branches:u                 # 189.925 M/sec (83.32%)
    19,229,451      branch-misses:u            # 15.67% of all branches (83.47%)

   0.647801770 seconds time elapsed
   0.647278000 seconds user
   0.000000000 seconds sys
```

可以看出，程序耗时 0.53 秒，共经历 8.52 亿个周期，有效时钟频率为 1.32 GHz，期间执行了 4.79 亿条指令。还有 1.227 亿次分支，其中 15.7% 预测失败。

用 `perf list` 可以列出支持的全部事件，再用 `-e` 选项指定想看的事件列表。例如，诊断二分查找的性能时，我们最关心的是缓存未命中。

```yaml
> perf stat -e cache-references,cache-misses ./run

91,002,054      cache-references:u                                          
44,991,746      cache-misses:u      # 49.440 % of all cache refs
```

单用 `perf stat` 只是给整个程序设置性能计数器。它能告诉你分支预测总共失败多少次，却没法告诉你*在哪里*失败，更别提*为什么*失败了。

要试试前面说的暂停整个程序的办法，需要先用 `perf record <cmd>` 记录性能分析数据并写入 `perf.data` 文件，再调用 `perf report` 查看。我强烈建议你亲自试试，因为最后这条命令会打开一个彩色的交互界面。如果现在不方便操作，我就尽量用文字描述清楚。

调用 `perf report` 后，首先会显示一份类似 `top` 的交互式报告，列出各个函数的耗时占比。

```
Overhead  Command  Shared Object        Symbol
  63.08%  run      run                  [.] query
  24.98%  run      run                  [.] std::__introsort_loop<...>
   5.02%  run      libc-2.33.so         [.] __random
   3.43%  run      run                  [.] setup
   1.95%  run      libc-2.33.so         [.] __random_r
   0.80%  run      libc-2.33.so         [.] rand
```

注意，列出的只是每个函数的*自身开销*，不含被调用函数的耗时（例如 `setup` 调用了 `std::__introsort_loop`，但 3.43% 只算调用方自身的开销）。有些工具可以把 perf 报告转换成[火焰图](https://www.brendangregg.com/flamegraphs.html)，看起来更直观。还要考虑函数可能被内联，这里的 `std::lower_bound` 显然就是如此。perf 也会跟踪共享库（如 `libc`），一般还会跟踪程序启动的其他进程。只要愿意，你甚至可以用 perf 启动浏览器，看看里面发生了什么。

接下来，可以“放大”任意一个函数，查看更详细的信息，其中一项就是带热力图的反汇编代码。以 `query` 的汇编为例。

```asm
       │20: → call   rand@plt
       │      mov    %r12,%rsi
       │      mov    %eax,%edi
       │      mov    $0xf4240,%eax
       │      nop    
       │30:   test   %rax,%rax
  4.57 │    ↓ jle    52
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
       │52:   sub    %r12,%rsi
  2.22 │      sar    $0x2,%rsi
  0.33 │      add    %esi,%ebp
  0.20 │      dec    %ebx
       │    ↑ jne    20
```

左栏表示指令指针停在某一行的次数占采样总数的比例。可以看出，约 65% 的时间花在跳转指令上。它前面有个比较操作，这说明控制流在这里等待比较结果。

由于[流水线](/hpc/pipelining)和乱序执行等复杂机制，在现代 CPU 上很难明确定义“此刻”。指令指针会稍微往前偏移一点，数据也就略有误差。指令级数据仍很有用，但想深入到单个周期，就得换用[更精确的办法](../simulation)。

<!-- flame graphs -->
