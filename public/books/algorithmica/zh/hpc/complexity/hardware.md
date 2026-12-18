---
title: 现代硬件
weight: 1
ignoreIndexing: true
---

20 世纪 60 年代的超级计算机，按当时的标准来说速度并不慢。它们最大的缺点在于体积庞大、操作复杂，而且贵到只有超级大国的政府才负担得起。昂贵的根源就在于体积。它们需要大量定制部件，由拥有电气工程高等学位的专业人员在宏观尺度上一件件小心装配，整个过程根本无法扩大到批量生产的规模。

转折点是*微芯片*的诞生。一枚小小的芯片就是一个完整电路。它彻底改变了整个行业，或许也是 20 世纪最重要的发明。1965 年还要花几百万美元、装满一整个柜子的计算设备，到了 1975 年就能装进一块 [4 毫米见方的硅片](https://en.wikipedia.org/wiki/MOS_Technology_6502)[^size]里，售价只要 25 美元。价格的大幅下降引发了随后十年的家用计算机革命，Apple II、Atari 2600、Commodore 64 和 IBM PC 等机器走进了寻常百姓家。

[^size]: 实际的 CPU 一般有几厘米大，因为要考虑供电和散热，还得让人能把它插到主板上，不至于一路骂骂咧咧。

### 微芯片是怎样制造的

微芯片通过一种叫作[光刻](https://en.wikipedia.org/wiki/Photolithography)的工艺“印”在晶体硅片上，步骤包括

1. 生长[高纯度硅晶体](https://en.wikipedia.org/wiki/Wafer_(electronics))并切片，
2. 在上面涂一层[受光照后能溶解的物质](https://en.wikipedia.org/wiki/Photoresist)，
3. 按预定图案进行曝光，
4. 用化学方法[刻蚀](https://en.wikipedia.org/wiki/Etching_(microfabrication))露出的部分，
5. 去除残留的光刻胶，

……然后再花几个月时间，完成另外四五十道工序，才能把整颗 CPU 做出来。

![](../img/lithography.png)

仔细想想“曝光”这一步。用一组透镜把图案投射到小得多的区域上，就能得到具备全部所需特性的微型电路。靠着这招，20 世纪 70 年代的光学技术已经能在指甲盖大小的地方容纳几千个晶体管。与用宏观部件搭建的计算机相比，微芯片有几项关键优势。

- 时钟频率更高（此前受光速限制）；
- 可以扩大生产规模；
- 材料用量和功耗大幅下降，单件成本也随之降低。

除了这些立竿见影的好处，光刻还为进一步提高性能指明了方向。只要增强透镜的缩小能力，就能以较小的代价做出功能相同、尺寸更小的器件。

### 登纳德缩放定律

想想把微芯片缩小会发生什么。电路更小，所需材料就按比例减少。晶体管更小，开关所需的时间也更短（芯片内其他物理过程同样加快），因而可以降低电压、提高主频。

一个更具体的观察结果称为*登纳德缩放定律*。按照这条规律，把晶体管的线性尺寸缩小 30%，就会有以下效果。

- 晶体管密度翻倍（$0.7^2 \approx 0.5$）；
- 主频提高 40%（$\frac{1}{0.7} \approx 1.4$）；
- 整体*功率密度*保持不变。

单件制造成本取决于面积，使用成本则主要是电费[^power]。因此，每一代新芯片的总成本应该都差不多，但主频能提高 40%，晶体管数量还能翻倍。多出来的晶体管马上就能派上用场，比如增加新指令，或扩大字长，跟上存储芯片同步微缩的步伐。

[^power]: 一台繁忙的服务器运行两三年的电费，大致相当于芯片本身的制造成本。

设计时可以在能耗和性能之间做取舍，因此“180 nm”“65 nm”这类能直接反映晶体管密度的制造工艺精度，便成了衡量 CPU 效率的标志[^fidelity]。

[^fidelity]: 后来摩尔定律的步伐开始放缓，芯片制造商便不再按内部元件的尺寸给芯片划代。如今这些名字更像营销术语。[一个专门委员会](https://en.wikipedia.org/wiki/International_Technology_Roadmap_for_Semiconductors)每两年开一次会，把上一个工艺节点的名字除以二的平方根，四舍五入到最近的整数，宣布结果就是新节点的名字，然后开怀畅饮。“nm”已经不再表示纳米了。

在计算机发展史的大部分时期，光学微缩一直是性能提升的主要动力。英特尔前首席执行官戈登·摩尔在 1975 年预测，微处理器中的晶体管数量每两年就会翻一番。他的预测一直应验至今，后来被称为*摩尔定律*。

![](../img/dennard.ppm)

登纳德缩放定律和摩尔定律都只是敏锐的工程师总结出的经验规律，并非物理定律。由于基本的物理限制，两者迟早都会失效，最终的限制就是硅原子本身的大小。事实上，功耗问题已经让登纳德缩放定律失效了。

从热力学的角度看，计算机就是一台把电能转化为热量的高效设备。这些热量总得散出去，而一块毫米尺度的晶体能散掉多少热，有物理上限。为了让性能尽可能高，计算机工程师基本上就是在总功耗不变的前提下，选择尽可能高的主频。晶体管越小，电容就越小，切换状态需要的电压也越低，于是就能提高主频。

到了 2005 至 2007 年前后，*漏电*效应让这套办法失灵了。电路元件小到一定程度后，产生的磁场开始让邻近电路中的电子朝不该去的方向运动，造成额外发热，偶尔还会引起比特翻转。

要缓解这个问题，就得提高电压。为了抵消增加的功耗，又得降低主频。这样一来，晶体管密度越高，继续微缩的收益就越小。终于有一天，微缩再也无法提高主频，小型化的步伐也开始放缓。

<!--

### Power Efficiency

It may come as a surprise, but the primary metric for modern CPUs is not the clock frequency, but rather "useful operations per joule," or, more practically put, "useful operations per dollar."

Thermodynamically, a computer is just a very efficient device for converting electrical power into heat. This heat eventually needs to be removed, and it's not straightforward to do when you are working with a millimeter-scale crystal. There are physical limits to how much power you can consume and then dissipate.

Historically, the three main variables guiding microchip designs are power, performance, and area (PPA), commonly defined in watts, hertz, and nanometers. Until ~2005, cost, which was mainly a function of area, and performance, used to be the most important criteria. But as battery-driven mobile devices started replacing PCs, power quickly and firmly moved up on top of the list, followed by cost and performance.

Leakage: interfering magnetic fields make electrons move in the directions they are not supposed to and cause unnecessary heating. It isn't bad by itself: to mitigate it you need to increase the voltage, and it won't flick any bits. But the problem is that the smaller a circuit is, the harder it is to cope with this by isolating the wires. So modern chips keep the clock frequency at a level that won't cause overheat, although physically there aren't other reasons why they shouldn't.

-->

### 现代计算

登纳德缩放定律已经失效，但摩尔定律还没有谢幕。

主频趋于平稳，晶体管数量却仍在增加，使得新型*并行*硬件成为可能。CPU 设计的重心从缩短周期转向在一个周期内做更多有用的事。晶体管的演进也从缩小尺寸转向改变形状。

由此诞生的架构日益复杂，每个周期能做几十、几百甚至几千件不同的事。

![AMD 的 Zen CPU 核心裸片照片（约 14 亿个晶体管）](../img/die-shot.jpg)

近年来推动计算机设计发展的几条主要思路，都是在设法利用这些新增的晶体管。

- 让多条指令的执行过程重叠，使 CPU 各部分都有活干（流水线）；
- 不必总等前面的操作完成，就可以执行后面的操作（推测执行与乱序执行）；
- 增加多个执行单元，同时处理互相独立的操作（超标量处理器）；
- 扩大机器字长，乃至引入能把 128、256 或 512 位的数据块分组并对各组执行相同操作的指令（[SIMD](/hpc/simd/)）；
- 在芯片上增加[多级缓存](/hpc/cpu-cache/)，加快对 [RAM 和外存](/hpc/external-memory/)的访问（存储器并不完全遵循硅器件微缩的规律）；
- 在一块芯片上增加多个相同的核心（并行计算、GPU）；
- 在一块主板上安装多颗芯片，在数据中心部署多台价格较低的计算机（分布式计算）；
- 用定制硬件解决特定问题，提高芯片利用率（ASIC、FPGA）。

在现代计算机上，靠[数一数所有操作](../)来预测算法性能，误差可能大到几个数量级。我们需要新的计算模型，也需要其他评估算法性能的方法。

<!--

Pointer jumping and processing in most scripting languages: $10^7$
Branchy operations in native languages: $10^8$
Branchless scalar processing in native languages: $10^9$
Bandwidth-bound or complex SIMD applications: $10^{10}$
Linear algebra, single core: $10^{11}$
Typical desktop CPU: $10^{12}$
Typical mobile phone GPU: $10^{12}$
Typical integrated graphics card: $2 \cdot 10^{12}$
High-end gaming setups: $10^{13}$
Deep learning hardware: $10^{14}$
Deep learning full rigs: $10^{15}$
Being considered a supercomputer: $10^{16}$
Setups used to train LM neural networks: $5 \cdot 10^{17}$
Fugaku (#1): $2 \cdot 10^{18}$
Folding@home: $3 \cdot 10^{18}$

-->
