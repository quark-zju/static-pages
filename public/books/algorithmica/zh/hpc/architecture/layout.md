---
title: 机器码布局
weight: 10
published: true
---

计算机工程师习惯把 [CPU 流水线](/hpc/pipelining)分成两部分。*前端*从内存取出指令并解码，*后端*负责调度并最终执行指令。性能瓶颈通常出现在执行阶段，因此本书会把大部分精力放在后端优化上。

有时情况恰好相反，前端提供指令的速度太慢，后端吃不饱。原因有很多，归根结底都和机器码在内存中的布局有关。它对性能的影响有时颇为离奇，比如删除无用代码、交换 if 的两个分支，甚至只是改变函数声明的顺序，都可能让程序变快或变慢。

### CPU 前端

要把机器码转化为指令，让 CPU 理解程序员的意图，首先得经过两个值得关注的重要阶段，即*取指*和*解码*。

在**取指**阶段，CPU 只需从主存加载一个固定大小的字节块，其中包含若干条指令的二进制编码。在 x86 上，块大小通常是 32 字节，不同机器可能有所不同。有个重要的细节，这个块必须[对齐](/hpc/cpu-cache/cache-lines)，也就是说，起始地址必须是块大小（这里是 32B）的整数倍。

<!-- todo: what happens when an instruction crosses the boundary? -->

接着是**解码**阶段。CPU 检查这块字节，丢弃指令指针之前的内容，把剩下的字节拆分成指令。机器指令的编码长度不一，像 `inc rax` 这样简单又常见的指令只占一个字节，而某些冷门指令还编码了常量和改变行为的前缀，最长能占 15 字节。因此，一个 32 字节的块能解码出多少条指令并不固定，但每周期有个由机器决定的上限，称为*解码宽度*。我的 CPU（[Zen 2](https://en.wikichip.org/wiki/amd/microarchitectures/zen_2)）解码宽度是 4，也就是说，每个周期最多能解码 4 条指令并交给下一阶段。

各阶段按流水线方式工作。如果 CPU 能确定（或[预测](/hpc/pipelining/branching/)）接下来需要哪个指令块，取指阶段就会立刻加载下一块，无须等当前块的最后一条指令解码完毕。

<!--

已解码指令流缓冲区（DSB）

循环流检测器（LSD）

-->

### 代码对齐

其他条件相同时，编译器一般倾向于选择机器码较短的指令，这样每个 32B 的取指块能容纳更多指令，二进制文件也更小。但由于取指块必须对齐，有时反过来做更好。

假设要执行的指令序列恰好从一个按 32B 对齐的块的最后一个字节开始。第一条指令或许能立刻执行，但要执行后续指令，就得多等一个周期再取一次指令。如果这段代码从 32B 边界开始，最多就能同时解码并执行 4 条指令（除非指令特别长或彼此依赖）。

考虑到这一点，编译器经常会做一种看似有害的优化，有时特意选用机器码更长的指令，甚至插入什么都不做的占位指令[^nop]，让关键跳转目标按合适的 2 的幂次对齐。

[^nop]: 这种指令称为空操作（no-op），简称 NOP。在 x86 上，什么都不做的“正式写法”是 `xchg rax, rax`（把寄存器和自身交换）。CPU 能识别它，除了解码以外，不会额外花周期执行它。简写 `nop` 对应同样的机器码。

在 GCC 中，可以用 `-falign-labels=n` 指定对齐策略。想更有针对性，还可以把 `-labels` [换成](https://gcc.gnu.org/onlinedocs/gcc/Optimize-Options.html) `-function`、`-loops` 或 `-jumps`。在 `-O2` 和 `-O3` 优化级别下，这项优化默认开启，未指定具体对齐值时会采用依机器而定的默认值（通常很合理）。

<!-- Having to decode a bunch of extra NOPs is usually not a problem. -->

### 指令缓存

存取指令和存取数据基本使用同一套[内存系统](/hpc/cpu-cache)，区别在于靠近处理器的几级缓存可能会为指令单设*指令缓存*（毕竟你不会希望一次随机数据读取把处理这份数据的代码挤出去）。

以下两种情况下，指令缓存至关重要。

- 不知道接下来会执行哪些指令，需要以[低延迟](/hpc/cpu-cache/latency)取出下一个指令块。
- 正在执行一长串编码很长、处理起来却很快的指令，需要[高带宽](/hpc/cpu-cache/bandwidth)。

因此，对机器码体积庞大的程序，内存系统可能成为瓶颈。这也限制了前面讨论的几种优化技巧的适用范围。

- [函数内联](../functions)并非总是最优选择，因为它减少代码共享，增大二进制文件，需要更多指令缓存。
- 即使编译时就知道迭代次数，[循环展开](../loops)也只在一定程度内有益。展开过头，CPU 就得同时从主存读取指令和数据，内存带宽很可能成为瓶颈。
- [代码对齐](#code-alignment)的粒度过大也会增大二进制文件，占用更多指令缓存。与缓存未命中、等待从主存取回指令相比，取指多花一个周期的代价微不足道。

另一个值得注意的地方是，把常用指令序列放在相同的[缓存行](/hpc/cpu-cache/cache-lines)和[内存页](/hpc/cpu-cache/paging)上，可以改善[缓存局部性](/hpc/external-memory/locality)。要提高指令缓存利用率，应当把热代码集中在一起，冷代码也集中在一起，并尽可能删除死代码（用不到的代码）。想深入了解这个思路，可以看看 Facebook 的[二进制优化与布局工具](https://engineering.fb.com/2018/06/19/data-infrastructure/accelerate-large-scale-applications-with-bolt/)，它最近刚刚[并入](https://github.com/llvm/llvm-project/commit/4c106cfdf7cf7eec861ad3983a3dd9a9e8f3a8ae) LLVM。

### 不对称的分支

假设出于某种原因，你需要一个计算整数区间长度的辅助函数。它接收 $x$ 和 $y$ 两个参数，为方便起见，区间既可以是 $[x, y]$，也可以是 $[y, x]$，哪个非空就用哪个。用普通的 C 语言，你大概会这样写。

```c++
int length(int x, int y) {
    if (x > y)
        return x - y;
    else
        return y - x;
}
```

用 x86 汇编实现时，选择就多得多了，而且不同写法对性能影响明显。先试着把这段代码直接翻译成汇编。

```nasm
length:
    cmp  edi, esi
    jle  less
    ; x > y
    sub  edi, esi
    mov  eax, edi
done:
    ret
less:
    ; x <= y
    sub  esi, edi
    mov  eax, esi
    jmp  done
```

原来的 C 代码看上去很对称，汇编版本却不对称。这引出了一个有趣的现象，其中一个分支执行起来稍快一些。当 `x > y` 时，CPU 只需执行从 `cmp` 到 `ret` 的 5 条指令，如果函数已对齐，一次取指就能取齐。而当 `x <= y` 时，还得多跳转两次。

我们可以合理地假设 `x > y` *不太可能*发生（谁会去算一个颠倒了端点的区间的长度呢？），它更像是几乎从不出现的例外。我们可以检测这种情况，直接交换 `x` 和 `y`。

```c++
int length(int x, int y) {
    if (x > y)
        swap(x, y);
    return y - x;
}
```

相应的汇编如下，这也是只有 if 没有 else 时的典型写法。

```nasm
length:
    cmp  edi, esi
    jle  normal     ; if x <= y, no swap is needed, and we can skip the xchg
    xchg edi, esi
normal:
    sub  esi, edi
    mov  eax, esi
    ret
```

指令总数从 8 条降到了 6 条。不过，针对我们假定的情况，优化还不够彻底。如果认为 `x > y` 永远不会发生，那么加载永远不会执行的 `xchg edi, esi` 就是浪费。可以把它移出正常执行路径来解决这个问题。

```nasm
length:
    cmp  edi, esi
    jg   swap
normal:
    sub  esi, edi
    mov  eax, esi
    ret
swap:
    xchg edi, esi
    jmp normal
```

这个技巧在处理各类例外情况时都很方便。在高级语言里，可以给编译器一个[提示](/hpc/compilation/situational)，告诉它哪个分支更可能执行。

```c++
int length(int x, int y) {
    if (x > y) [[unlikely]]
        swap(x, y);
    return y - x;
}
```

只有确定某个分支极少走到时，这样优化才有好处。否则，还有比代码布局更重要的[其他因素](/hpc/pipelining/hazards)，促使编译器尽可能彻底消除分支。这里可以换用专门的“条件传送”指令，大致对应三元表达式 `(x > y ? y - x : x - y)` 或调用 `abs(x - y)`。

```nasm
length:
    mov   edx, edi
    mov   eax, esi
    sub   edx, esi
    sub   eax, edi
    cmp   edi, esi
    cmovg eax, edx  ; "mov if edi > esi"
    ret
```

消除分支是个重要话题，我们会用[下一章的大量篇幅](/hpc/pipelining/branching)详细讨论。

<!--

这种架构上的特点

代码中有分支时，各分支对应的指令序列在内存中有多种排布方式，令人意外的是……

```nasm
length:
    mov   edx, edi
    mov   eax, esi
    sub   edx, esi
    sub   eax, edi
    cmp   edi, esi
    cmovg eax, edx  ; "mov if edi > esi"
    ret
```

假如 `x > y` 从不或几乎从不出现，带分支的版本会少执行 2 条指令。

https://godbolt.org/z/bb3a3ahdE

（编译器无法做这个优化，因为严格来说它[无权这么做](/hpc/compilation/contracts)。即使 `y - x` 合法，`x - y` 仍可能上溢或下溢，导致未定义行为。虽然这样做完全正确，但我猜编译器就是不敢执行。）

我们会用[下一章的大量篇幅](/hpc/pipelining/branching)详细讨论。

反正不会执行的东西，也就没必要解码。

一般来说，要把极少执行的代码移到远处，哪怕只有 if 没有 else 也是如此。

-->
