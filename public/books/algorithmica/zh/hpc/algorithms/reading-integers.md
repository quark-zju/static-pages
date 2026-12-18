---
title: 读取十进制整数
weight: 10
draft: true
---

我写了个新的整数解析算法，速度约为 scanf 的 35 倍。

（真不是愚人节玩笑，尽管听上去确实离谱。）

处理器为 2 GHz 的 Zen 2，编译器为 Clang 13。

离谱。

### Iostream

### Scanf

### 同步

### Getchar

### 缓冲

### SIMD

http://0x80.pl/notesen/2014-10-12-parsing-decimal-numbers-part-1-swar.html


### 串行处理

### 基于转置的方法

### 指令级并行


### 改进

指令级并行的收益不会那么大。

这里有个很大的限制。我们得到了整数，甚至还可以对它们应用其他解析算法。

每字节 1.75 个周期。 

AVX-512 的优势既来自更宽的 SIMD 通道，也来自专门的筛选指令。

这部分约占总耗时的 2%，可以用专门的处理流程来优化。用任意数字填充缓冲区即可。

### 后续工作

下次我们来*写出*整数。

利用 Rabin-Karp 算法计算哈希值的方式可以设计出字符串搜索算法，不过这种做法似乎无法保证结果*完全准确*。

## 致谢

http://0x80.pl/articles/simd-parsing-int-sequences.html

https://stackoverflow.com/questions/25622745/transpose-an-8x8-float-using-avx-avx2/25627536#25627536
