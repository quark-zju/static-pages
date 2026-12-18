---
title: GPU 编程
weight: 5
---

这是一份渲染成 HTML 的 Jupyter 笔记本。想跟着做练习，可以在 [Colab]() 里打开，也可以[下载]()到本地编辑。按原稿的说法，选前一种方式还得闯个小关，装好 CUDA 和它的 Python 绑定 PyCUDA。在基于 Debian 的系统上，下面两条命令应该就够了。
* `apt-get install nvidia-cuda-dev nvidia-cuda-toolkit`
* `pip install pycuda`

预备知识包括 Python 和 C 的基础语法、基本算法，以及计算机的大致工作原理。

## 摩尔定律的微妙之处

这张图大致勾勒出了 CPU 的发展历程。

<img width='600px' src='https://www.karlrupp.net/wp-content/uploads/2015/06/35years.png'>

**摩尔定律**说的是这样一个观察结果，微处理器上的晶体管数量大约每两年翻一番。这大致意味着性能也会翻倍。

可以看到，2005 年前后，设计思路发生了转变。

各个核心大体上彼此独立。

现代 GPU 出现在 21 世纪初。它们充分利用了特定应用领域的特点。

单个核心能跑多快，受物理规律制约。

一条绕不过去的限制就是光速。电磁波（光也是电磁波）从主板一头传到另一头，总得花那么一点时间。

其中有些还具备……

Google Colab 默认免费提供的 GPU [性能相当强](https://www.nvidia.com/content/dam/en-zz/Solutions/Data-Center/tesla-t4/t4-tensor-core-datasheet-951643.pdf)。我也不知道 Google 为什么愿意这么做，不过这可太棒了。

## 为什么需要多处理器？

拿英特尔酷睿 i7 来说，时钟频率……这就给出了一个上限。

可以分为两类……

## GPU 通用计算

有一阵子，对冲基金会去游戏公司挖做计算机图形学的人，看中的就是他们的计算功底。

有好几种选择。

这有点像 Windows 和 Linux。

这里我们就用 CUDA，因为它更普及，尤其是在深度学习这类大家不太纠结平台选择的领域。

## 异构计算

写 CUDA 程序时，代码会在两种不同的平台上并发执行，一边是装有一个或多个 CPU 的主机，另一边是一个或多个 GPU。

## GPU 与 CPU 的区别

### 线程

CPU 上的线程通常比较重。要支持多线程，操作系统得轮流安排线程占用 CPU 的执行资源。因此，上下文切换既慢，开销又大。

GPU 上的线程则非常轻。典型的系统里，成千上万个线程排队等着干活，每 32 个线程组成一个线程束。一个线程束需要等待时，GPU 直接换另一个来执行。所有活跃线程都有各自的寄存器，切换时无须换入换出寄存器内容或其他状态。分给每个线程的资源会一直保留到它执行完毕。

简单说，每个 CPU 核心的设计目标是尽量降低一两个线程的延迟。GPU 则要让大量轻量级线程并发执行，尽量提高吞吐量。

### 内存

主机和设备各有自己的物理内存。两者之间隔着 PCI Express（PCIe）总线，有时得通过总线把数据从主机内存传到设备内存，或反向传输。详见《支持 CUDA 的设备上运行的是什么？》。

照这种思路写程序，很容易就把 98% 的性能白白浪费掉。

## 安装 PyCUDA

很多语言都能用 CUDA。

这里有份很不错的文档 https://documen.tician.de/pycuda/index.html

在 Colab 中，依次选择“运行时 → 更改运行时类型 → 硬件加速器”，设为 GPU。


```python
# you may want to clear the output of this cell after installation
from IPython.display import clear_output
 
# this might take a while
!pip install pycuda

clear_output()
```


```python
import numpy as np

from pycuda.compiler import SourceModule
import pycuda.driver as drv
import pycuda.autoinit
```

## 基础知识

先看个简单的例子，再逐步深入。

## 核函数

写法和 C 或 C++ 很像，只是多了些专用的内建函数和修饰符。

CUDA 和普通 C 很接近，只是可以指定某些函数在设备上执行。具体实现各有差别，但流程大致如下。

得把计算机看作一台异构机器。数据分两处存放，一处在主机上，另一处在设备上。

* 把输入数据传到设备内存。
* 在设备上执行计算。
* 把结果取回来。

实际上，启动核函数是异步的，主程序无须停下来等它执行完。较新的设备甚至能并发运行多个核函数，之后再等它们返回结果。

## 经典的 $A + B$ 问题

我们会用 **NumPy** 做测试，配合主机端的工作。没装的话，运行 `pip install numpy`。

NumPy 是 Python 中用于线性代数和数组操作的库。它用 C 编写，效率很高，不过只在 CPU 上运行，正好拿来当性能基准。


```python
# lets generate our test data: two float arrays filled with something random
a = numpy.random.randn(100).astype('float32')
b = numpy.random.randn(100).astype('float32')
# the type needs to be specified in this case, because randn's default type is float64, but CUDA knows nothing about it

# we need to create space where kernel should write its answers to
dest = numpy.zeros_like(a)

# this is the kernel itself
mod = SourceModule("""
    __global__ void add(float *dest, float *a, float *b) {
        const int i = threadIdx.x;
        dest[i] = a[i] + b[i];
    }
""")

# you need to specify the source code, and PyCUDA will compile it
add_kernel = mod.get_function("add")

add_kernel(
    drv.Out(dest),  # specifies that this memory should be accessible for writing
    drv.In(a),  # specifies this should be accessible for reading
    drv.In(b),
    block=(100,1,1)  # we'll talk about it in a minute
)

assert np.allclose(dest, a + b), 'WA'  # checks that these are equal
print('OK')
```


      File "<ipython-input-27-afc857479fe4>", line 19
        %%time
        ^
    SyntaxError: invalid syntax



### 内存管理

用 CUDA C API 得自己显式分配内存，相比之下这里实在方便多了。

还有个 `drv.InOut` 函数，能让同一份数据既可读又可写。不过这里还得测试代码，所以教程里暂时不用它。

这个例子几乎都在操作内存，测性能意义不大。别急，很快就有更复杂的例子了。

GPU 有许多专用操作。好在 NVIDIA 显卡有个简单的管理办法，每张卡都有一个*计算能力*版本号（1.0、1.1、1.2、1.3、2.0 等）。在版本 $x$ 引入的特性，后续版本也都支持。编译时和运行时都可以查询版本。

各版本差异可查阅维基百科 https://en.wikipedia.org/wiki/CUDA#Version_features_and_specifications

## 同步

**归约**是对整个数组做汇总的操作。

考虑下面这个问题。


## 动态规划

考虑以下递推关系。


```python
## Problem: dynamic programming
```

## 工作量与延迟

现在我们要同时考虑工作量复杂度和步数复杂度。

有些任务没法并行，密码学里尤其常见。不过，也有些任务可以并行。

## 在 $O(\log n)$ 时间内完成数组求和

假设有一个含 $n$ 个元素的数组，我们想对它做某种满足结合律（即 $A*(B*C) = (A*B)*C$）的运算，比如求和。

通常写个简单的循环就行。

```c++
float s = 0;
for (int i = 0; i < n; i++) {
     s += a[i]; 
}
```

对应的计算图长这样。

<img width='400px' src='https://www.elemarjr.com/wp-content/uploads/2018/03/sequential_sum.png'>

从工作量来看，这已经最优了。可从步数来看，还需要 $O(n)$ 步。即便工作量稍大些，只要能并行，也值得考虑。

试试下面这种分治法。

<img width='400px' src='https://www.elemarjr.com/wp-content/uploads/2018/03/parallel_sum.png'>

工作量仍是 $O(n)$，实际上连加法次数都一模一样，但步数降到了 $O(\log n)$。

自上而下把递归展开就会发现，要算出每个所需的值……

<img width='400px' src='http://i.stack.imgur.com/Uehc3.png'>

## 小数组归约


```python
a = numpy.random.randn(2048).astype('float32')

mod = SourceModule("""
    __global__ void sum(float *dest, float *a, float *b) {
        const int i = threadIdx.x;
        // for l from 0 to logn:
        //   __sync_threads()
        //   if the thread is active
        //     sum two elements into where they belong
        // a[0] should containt the needed sum
    }
""")

sum_kernel = mod.get_function("sum")

add_kernel(
    drv.InOut(a),
    block=(1024,1,1)
)

assert np.allclose(dest, a + b), 'WA'  # checks that these are equal
print('OK')
```

## 线程束和线程块

每 32 个线程编成一组。受硬件架构所限，组里的线程要么等待，要么执行相同的操作。

<img width='300px' src='https://upload.wikimedia.org/wikipedia/commons/thumb/5/5b/Block-thread.svg/1920px-Block-thread.svg.png'>

索引换成二维、三维也能这么做。是不是有点出人意料？

## 原子操作

## 大数组归约

## 超大数组归约

现在问题复杂起来了。该仔细讲讲 GPU 究竟是怎样并行工作的了。




```python

```

## 稠密矩阵乘法

来看第一个真正值得动用 GPU 的例子，矩阵乘法。

## 排序

最后一项任务也是最难的一项，我们要实现排序。

你或许注意到了，前面我们一直很推崇分治法。

没错，分治法确实管用。但眼下还没有现成可用的算法。


```python
# we'll use a deep learning library for benchmarking because I'm not familiar with anything else 
import torch

a = torch.randn(10**8)
b = a.cuda()
```


```python
# this should run for ~15 secs
%time c = torch.sort(a)
%time c = torch.sort(b)
```

    CPU times: user 15.2 s, sys: 177 µs, total: 15.2 s
    Wall time: 15.2 s
    CPU times: user 274 ms, sys: 237 ms, total: 511 ms
    Wall time: 511 ms


足足快了 30 倍。现在知道要跟谁比了吧。


```python
b.sort()
```




    (tensor([-5.4567, -5.3551, -5.3288,  ...,  5.3529,  5.4484,  5.4486],
            device='cuda:0'),
     tensor([55083205,  8383169, 73705953,  ..., 79814161, 50474932, 27805828],
            device='cuda:0'))



排序算法分两类。一类由数据驱动。

另一类可以用排序网络表示和分析。下图就是我们要用的双调排序网络。

<img src='https://upload.wikimedia.org/wikipedia/commons/thumb/c/c6/BitonicSort.svg/1686px-BitonicSort.svg.png'>

它有 $O(\log n)$ 个阶段，合计有 $1 + 2 + 3 + \ldots + \log n = O(\log^2 n$ 层比较。各层之间无法并行，每层都会涉及数组的所有元素。因此，总工作量为 $O(n \log^ n)$，步数却只有 $O(\log^2 n)$，相当不错。

实现起来其实没那么难。为了讲清原理，先看一份速度较慢的 Python 递归实现。


```python
def bitonic_sort(a, up=False):
    if len(a) <= 1:
        return a
    else: 
        l = bitonic_sort(x[:len(a) // 2], True)
        r = bitonic_sort(x[len(a) // 2:], False)
        return bitonic_merge(first + second, up)

def bitonic_merge(a, up): 
    # assume input a is bitonic, and sorted list is returned 
    if len(a) == 1:
        return a
    else:
        bitonic_compare(a, up)
        l = bitonic_merge(a[:len(a) // 2], up)
        r = bitonic_merge(a[len(a) // 2:], up)
        return l + r

def bitonic_compare(a, up):
    dist = len(a) // 2
    for i in range(dist):  
        if (a[i] > a[i + dist]) == up:
            a[i], a[i + dist] = a[i + dist], x[i]  # this is how swap is done in Python
```


```python
bitonic_sort([57, 179, 42, 17, 300, 111])
```




    [300, 179, 111, 57, 42, 17]




```python
a = np.random.randn(10**8).astype('float32')
```


    ---------------------------------------------------------------------------

    NameError                                 Traceback (most recent call last)

    <ipython-input-27-58a927c14aae> in <module>()
    ----> 1 a = np.random.randn(10**8).astype('float32')
    

    NameError: name 'np' is not defined


## 为什么选 CUDA

大部分内容依然适用。

再强调一下，GPU 编程有很强的专用性。

SSE 和张量核心。

## 核函数

写法和 C 或 C++ 很像，只是多了些专用的内建函数和修饰符。

CUDA 和普通 C 很接近，只是可以指定某些函数在设备上执行。具体实现各有差别，但流程大致如下。

得把计算机看作一台异构机器。数据分两处存放，一处在主机上，另一处在设备上。

* 把输入数据传到设备内存。
* 在设备上执行计算。
* 把结果取回来。

实际上，启动核函数是异步的，主程序无须停下来等它执行完。较新的设备甚至能并发运行多个核函数，之后再等它们返回结果。

要理解 GPU，关键是知道它们针对应用场景做了极深的专门优化。

为此还有专用的内建函数。

如今很大一部分需求来自加密货币和深度学习。后者主要依赖两种运算，线性层用的矩阵乘法，以及计算机视觉中卷积层用的卷积。

起初，硬件支持每个 GPU 时钟周期完成一次乘加运算，例如 `x += y * z`。

Google 用的是张量处理单元。外界很难知道它内部到底怎么工作，因为这是只租不卖的专有硬件。

每个张量核心处理 4×4 的小矩阵，每个 GPU 时钟周期就能做一次矩阵乘加。它把两个 4×4 的 FP16 矩阵相乘，再把得到的 4×4 FP32 矩阵加进累加器。累加器也是一个 4×4 的 FP32 矩阵。

一个周期就能做这么多运算……

反正做深度学习通常也用不着更高的精度。


之所以叫混合精度，是因为输入矩阵用 FP16，乘积和累加器则用 FP32。

也许叫“4×4 矩阵核心”更贴切，不过 NVIDIA 的营销团队选了“张量核心”这个名字。

所以你看，这么比其实不太公平。

<img width='500px' src='https://static.seekingalpha.com/uploads/2018/8/11/275308-15340093003448672_origin.png'>

*<center>把图再往后延伸一点就知道了。去年十一月，比特币暴跌，NVIDIA 的股价跟着跌了 30%。换作我，可不会这么乐观。</center>*

最低甚至能用 int4（你没听错，只有 16 种取值）。

要写出高效的代码，得掌握大量这样的专门知识。所以从头写一个库往往不是好主意。

不过，为了学习，也为了好玩，今天我们还是来重新发明一次轮子，自己写矩阵乘法。

## 数组归约

看起来很简单，只要……

执行 `s += x` 时到底发生了什么？这一步其实可以拆成四步。

1. 把 $x$ 读入寄存器。
2. 把 $s$ 读入寄存器。
3. 计算 $s + x$。
4. 把结果写回 $s$ 原来的位置。

两个线程可能交错执行这些步骤。比如线程 A 刚读出 $s$，一纳秒后线程 B 就往同一位置写入了新值。线程 A 对此毫不知情，仍按旧值计算并写回，覆盖了 B 的更新。



提示：可以用原子操作解决。

对于较小的数据类型，硬件直接支持原子操作，速度快得多。

std::atomic 就是为多线程环境下的原子操作设计的。两个线程操作同一个变量时，必须格外小心，避免出现竞态条件。

## 存储器类型

如果让设备上的各类存储器比一比速度，名次大致如下。

寄存器宽度（即机器字长）为 32 位，但也支持 64 位操作，否则就没法寻址超过 4 GB 的内存了。

* 第一名是**寄存器**
  <br> 数据只有写入它的线程能看到，线程结束，数据也就失效了。
* 第二名是**共享内存**
  <br> 同一线程块中的线程都能访问，生命周期与线程块相同。线程可以借此通信、共享数据。这也就是为什么应该……
* 第三名是**常量内存**
  <br> 
* 第四名是纹理内存
* 局部内存和全局内存并列最后

眼下需要关注的是寄存器……

现在你得留意不同的……

访问一次全局内存要花上几百个周期。

## 练习：稠密矩阵乘法

这类矩阵中有不少其实是稀疏的。比如，你可以处理社交网络图或网页链接图。

很不错。不过，接下来我们得稍微给自己泼点冷水。
