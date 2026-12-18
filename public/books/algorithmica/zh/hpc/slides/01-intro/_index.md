---
title: 为什么不能只看大 O？
outputs: [Reveal]
---

# 性能工程

Sergey Slotin

$x + y$

2022 年 5 月 7 日

---

### 关于我

- 曾是[算法竞赛选手](https://codeforces.com/profile/sslotin)
- 创办了 [Algorithmica.org](https://ru.algorithmica.org/cs)，也是 [Tinkoff Generation](https://algocode.ru/) 的“联合创始人”
- 著有[《现代硬件上的算法》](https://en.algorithmica.org/hpc/)，这几讲就以它为基础
- Twitter 账号为 [＠sergey_slotin](https://twitter.com/sergey_slotin)，Telegram 账号为 [＠bydlokoder](https://t.me/bydlokoder)，其他平台用 ＠sslotin

----

### 关于这门短课

- 从底层优化算法
- 两天，六讲
- **第一天**　CPU 体系结构与汇编、流水线、SIMD 编程
- **第二天**　CPU 缓存与内存、二分查找、树形数据结构
- 预备知识为 CS 102、C/C++
- 不留作业，但鼓励大家复现案例 https://github.com/sslotin/amh-code

---

## 第 0 讲　为什么不能只看大 O？

*（《现代硬件上的算法》第一章）*

---

## RAM 计算模型

- 定义一组*基本操作*（读、写、加、乘、除）
- 各项操作顺序执行，每项都有固定的*开销*
- 运行时间 ≈ 各项基本操作的执行次数与对应开销乘积之和

----

![](https://en.algorithmica.org/hpc/complexity/img/cpu.png =400x)

- CPU 的“基本操作”称为*指令*
- 指令的“开销”称为*延迟*，单位是时钟周期
- CPU 的状态保存在若干*寄存器*里，指令会改变这些状态
- 把执行过的指令的延迟加起来，再除以*时钟频率*（CPU 每秒经历的周期数），就能换算成实际时间 <!-- .element: class="fragment" data-fragment-index="1" -->
- 时钟频率会波动，做分析时还是数周期更有用 <!-- .element: class="fragment" data-fragment-index="1" -->

----

![](https://external-preview.redd.it/6PIp0RLbdWFGFUOT6tFuufpMlplgWdnXWOmjuqkpMMU.jpg?auto=webp&s=9bed495f3dbb994d7cdda33cc114aba1cebd30e2 =400x)

http://ithare.com/infographics-operation-costs-in-cpu-clock-cycles/

----

### 渐近复杂度

![](https://en.algorithmica.org/hpc/complexity/img/complexity.jpg =400x)

当 $n$ 足够大时，我们只关心渐近复杂度，$O(n) = O(1000 \cdot n)$

$\implies$ 基本操作的开销不影响复杂度，因而无关紧要 <!-- .element: class="fragment" data-fragment-index="1" -->

可我们真能处理“足够大”的 $n$ 吗？ <!-- .element: class="fragment" data-fragment-index="2" -->

---

复杂度理论诞生时，计算机可不是今天这副模样

![](https://upload.wikimedia.org/wikipedia/commons/thumb/4/4e/Eniac.jpg/640px-Eniac.jpg =500x)

个头大，价格高，想快也快不起来（受光速限制）

----

![](https://researchresearch-news-wordpress-media-live.s3.eu-west-1.amazonaws.com/2022/02/microchip_fingertip-738x443.jpg =500x)

微型电路缩短了信号传播所需的时间

----

<style>
.randomname{
    display: flex;
    flex: 1em 5em;
}
</style>

<div class="randomname">

<div style="flex: 1; margin-top: -30px">

![](https://en.algorithmica.org/hpc/complexity/img/lithography.png =450x)    

</div>

<div style="flex: 2">

芯片通过[光刻](https://en.wikipedia.org/wiki/Photolithography)工艺“印”在硅片上。

1. 生长出[高纯度硅晶体](https://en.wikipedia.org/wiki/Wafer_(electronics))，再切成薄片
2. 涂上一层[光刻胶](https://en.wikipedia.org/wiki/Photoresist)
3. 按预定图案曝光
4. 用化学方法[刻蚀](https://en.wikipedia.org/wiki/Etching_(microfabrication))露出的部分
5. 去掉剩余的光刻胶

（接下来还得花上几个月，经过四五十道工序，才能做完 CPU 的其余部分）
    
</div>

</div>

----

微芯片和光刻技术的发展带来了几项好处。

- 时钟频率更高
- 可以大规模生产
- 材料和能源消耗**大幅**下降，成本也随之降低

----

![](https://upload.wikimedia.org/wikipedia/commons/4/49/MOS_6502AD_4585_top.jpg =500x)

MOS Technology 6502 (1975), Atari 2600 (1977), Apple II (1977), Commodore 64 (1982)

----

改进路线也很明确，增强透镜的分辨能力，把芯片做得更小

**摩尔定律**　晶体管数量每两年翻一番。<!-- .element: class="fragment" data-fragment-index="1" -->

----

**登纳德缩放定律**　把芯片的长和宽各缩小 30%

- 晶体管密度翻倍（$0.7^2 \approx 0.5$）
- 时钟频率提高 40%（$\frac{1}{0.7} \approx 1.4$）
- 整体*功率密度*保持不变
  （硬件的散热能力有物理上限）

$\implies$ 每换一代，总成本大致不变，但频率能提高 40%，晶体管能多一倍

（多出来的晶体管可以用来增加指令、扩展字长等）<!-- .element: class="fragment" data-fragment-index="1" -->

----

2005 年前后，*漏电*问题让登纳德缩放定律失效了。

- 晶体管变得非常小
- $\implies$ 它们的磁场开始干扰相邻电路
- $\implies$ 额外发热，偶尔还会发生位翻转
- $\implies$ 为了解决问题，只好提高电压
- $\implies$ 为了控制功耗，又得降低时钟频率

----

![](https://en.algorithmica.org/hpc/complexity/img/dennard.ppm =600x)

时钟频率的上限

---

时钟频率已经趋于平稳，但可用的晶体管还在增加。

- **流水线**　让相邻指令的执行部分重叠，让 CPU 的各个部件都有活干
- **乱序执行**　不必等前面的指令全部执行完
- **超标量处理**　给同类执行单元多配几套
- **缓存**　在芯片上增加多级高速存储，加快内存访问
- **SIMD**　增加一次能处理 128、256 或 512 位数据的指令
- **并行计算**　在同一块芯片上放多个相同的核心
- **分布式计算**　使用一块主板上的多颗芯片，或多台计算机
- **FPGA 和 ASIC**　用定制硬件解决特定问题

----

![](https://en.algorithmica.org/hpc/complexity/img/die-shot.jpg =500x)

在现代计算机上，光靠数操作次数来预测算法性能，结果可能差好几个数量级

---

### 矩阵乘法

```python
n = 1024

a = [[random.random()
      for row in range(n)]
      for col in range(n)]

b = [[random.random()
      for row in range(n)]
      for col in range(n)]

c = [[0
      for row in range(n)]
      for col in range(n)]

for i in range(n):
    for j in range(n):
        for k in range(n):
            c[i][j] += a[i][k] * b[k][j]
```

用纯 Python 将两个 $1024 \times 1024$ 的矩阵相乘，需要 630 秒，也就是 10 分半钟

每次乘法约需 880 个周期

----

```java
public class Matmul {
    static int n = 1024;
    static double[][] a = new double[n][n];
    static double[][] b = new double[n][n];
    static double[][] c = new double[n][n];

    public static void main(String[] args) {
        Random rand = new Random();

        for (int i = 0; i < n; i++) {
            for (int j = 0; j < n; j++) {
                a[i][j] = rand.nextDouble();
                b[i][j] = rand.nextDouble();
                c[i][j] = 0;
            }
        }

        for (int i = 0; i < n; i++)
            for (int j = 0; j < n; j++)
                for (int k = 0; k < n; k++)
                    c[i][j] += a[i][k] * b[k][j];
    }
}
```

Java 用时 10 秒，速度是原来的 63 倍

每次乘法约需 13 个周期

----

```c
#define n 1024
double a[n][n], b[n][n], c[n][n];

int main() {
    for (int i = 0; i < n; i++) {
        for (int j = 0; j < n; j++) {
            a[i][j] = (double) rand() / RAND_MAX;
            b[i][j] = (double) rand() / RAND_MAX;
        }
    }

    for (int i = 0; i < n; i++)
        for (int j = 0; j < n; j++)
            for (int k = 0; k < n; k++)
                c[i][j] += a[i][k] * b[k][j];
    
    return 0;
}
```

用 `GCC -O3` 需要 9 秒，加上 `-march=native` 和 `-ffast-math` 后，编译器会把代码向量化，用时降到 0.6 秒。

----

```python
import time
import numpy as np

n = 1024

a = np.random.rand(n, n)
b = np.random.rand(n, n)

start = time.time()

c = np.dot(a, b)

duration = time.time() - start
print(duration)
```

BLAS 只需约 0.12 秒
（速度约为自动向量化的 C 代码的 5 倍、纯 Python 的 5250 倍）
