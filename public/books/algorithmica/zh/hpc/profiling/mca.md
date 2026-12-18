---
title: 机器码分析器
weight: 4
---

*机器码分析器*接收一小段汇编代码，利用编译器掌握的信息，[模拟](../simulation)这段代码在特定微架构上的执行过程，输出整个代码块的延迟和吞吐量，以及精确到每个周期的 CPU 内部各种资源的使用情况。

### 使用 `llvm-mca`

机器码分析器有很多，我个人偏爱 `llvm-mca`。一般可以用包管理器把它和 `clang` 一起安装。也可以使用网页工具 [UICA](https://uica.uops.info)，或在 [Compiler Explorer](https://godbolt.org/) 中选择“Analysis”语言进行分析。

`llvm-mca` 会按指定次数反复运行给定的汇编片段，统计每条指令的资源使用情况，帮助我们定位瓶颈。

用数组求和做个简单的例子。

```asm
loop:
    addl (%rax), %edx
    addq $4, %rax
    cmpq %rcx, %rax
    jne	 loop
````

下面是 `llvm-mca` 针对 Skylake 微架构的分析结果。

```yaml
Iterations:        100
Instructions:      400
Total Cycles:      108
Total uOps:        500

Dispatch Width:    6
uOps Per Cycle:    4.63
IPC:               3.70
Block RThroughput: 0.8
```

它先输出循环和硬件的总体信息。

- 循环“运行”了 100 次，在 108 个周期内共执行 400 条指令，平均[每周期执行的指令数](/hpc/complexity/hardware)（IPC）为 $\frac{400}{108} \approx 3.7$。
- CPU 理论上每周期最多可执行 6 条指令（[分派宽度](/hpc/architecture/layout)）。
- 理论上每轮循环平均只需 0.8 个周期（[代码块吞吐量的倒数](/hpc/pipelining/tables)）。
- 这里的“uOps”指 CPU 将每条指令拆分后得到的微操作（比如融合的加载加法指令由两个微操作组成）。

接下来是每条指令的具体信息。

```yaml
Instruction Info:
[1]: uOps
[2]: Latency
[3]: RThroughput
[4]: MayLoad
[5]: MayStore
[6]: HasSideEffects (U)

[1]    [2]    [3]    [4]    [5]    [6]    Instructions:
 2      6     0.50    *                   addl	(%rax), %edx
 1      1     0.25                        addq	$4, %rax
 1      1     0.25                        cmpq	%rcx, %rax
 1      1     0.50                        jne	-11
```

这些信息在[指令表](/hpc/pipelining/tables)里都能查到。

- 每条指令拆成多少个微操作。
- 每条指令需要多少周期才能完成（延迟）。
- 考虑到同一指令的多个实例可以同时执行，每条指令摊下来需要多少周期（吞吐量的倒数）。

接着输出的可能是最重要的部分，用来了解哪些指令在何时、何处执行。

```yaml
Resource pressure by instruction:
[0]    [1]    [2]    [3]    [4]    [5]    [6]    [7]    [8]    [9]    Instructions:
 -      -     0.01   0.98   0.50   0.50    -      -     0.01    -     addl (%rax), %edx
 -      -      -      -      -      -      -     0.01   0.99    -     addq $4, %rax
 -      -      -     0.01    -      -      -     0.99    -      -     cmpq %rcx, %rax
 -      -     0.99    -      -      -      -      -     0.01    -     jne  -11
```

争用执行端口会引发[结构冒险](/hpc/pipelining/hazards)，所以在追求吞吐量的循环中，端口经常成为瓶颈。这张图有助于诊断原因。它没有给出精确到周期的甘特图之类的东西，但汇总了每条指令使用各执行端口的情况，让你看出哪个端口负载过重。

<!--

CPU 非常复杂，不过可以简单理解为内部有几个“端口”，各自专门处理某类指令。这些端口经常成为瓶颈，上面的图表有助于查明原因。

现在讨论具体原理还为时尚早，我们会在最后一章详细介绍。

-->
