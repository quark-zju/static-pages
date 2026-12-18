---
title: 外部排序
weight: 4
published: true
---

现在来试试为新的[外存模型](../model)设计一些实用算法。本节将从简单的操作出发，逐步构造出*外部排序*算法，再看看它有哪些有趣的应用。

这个算法以标准归并排序为基础，因此先来推导其中最重要的基本操作。

### 归并

**问题。** 给定两个长度分别为 $N$ 和 $M$ 的有序数组 $a$ 和 $b$，将它们的所有元素合并成一个长度为 $N + M$ 的有序数组 $c$。

归并有序数组的标准双指针写法如下。

```cpp
void merge(int *a, int *b, int *c, int n, int m) {
    int i = 0, j = 0;
    for (int k = 0; k < n + m; k++) {
        if (i < n && (j == m || a[i] < b[j]))
            c[k] = a[i++];
        else
            c[k] = b[j++];
    }
}
```

从访存的角度看，我们只需顺序读完 $a$ 和 $b$ 的所有元素，再顺序写出 $c$ 的所有元素。这些读写都能借助缓冲区完成，因此共需 $SCAN(N+M)$ 次 I/O 操作。

到目前为止，例子都很简单，分析方法与 RAM 模型也相差无几，只需把最终结果除以块大小 $B$。接下来这个例子就不同了。

**$k$ 路归并。** 把上述算法推广到总长度为 $N$ 的 $k$ 个数组。每次同样查看 $k$ 个候选值，选出最小的一个写入 $c$，再将对应的迭代器向前推进一位。

在标准 RAM 模型中，渐近复杂度会乘上一个因子 $k$，因为每填入一个新元素都需要进行 $O(k)$ 次比较。但在外存模型中，内存里的计算全都免费。只要内存装得下 $(k+1)$ 个完整的块，也就是 $k = O(\frac{M}{B})$，渐近复杂度就不会改变。

还记得介绍计算模型时做的[假设 $M \gg B$](../model) 吗？如果存在 $\epsilon > 0$ 使得 $M \geq B^{1+ε}$，那么内存能容纳的块数足以应付任何次多项式级别的需求，当然也能容纳 $O(\frac{M}{B})$ 个块。这个条件称为*高缓存假设*（tall cache assumption），许多其他外存算法也要用到它。

### 归并排序

标准归并排序在通常意义上的复杂度为 $O(N \log_2 N)$。算法共有 $O(\log_2 N)$ 层，每一层都要遍历全部 $N$ 个元素，在线性时间内完成归并。

在外存模型中，一次读入 $M$ 个元素后，就可以“免费”给它们排序，因为数据已经在内存里了。因此，可以把数组切成 $O(\frac{N}{M})$ 个连续的段，先分别排好序，作为递归的基本情形，再开始归并。

![](../img/k-way.png)

就 I/O 操作而言，这相当于归并排序的前 $O(\log M)$ 层免费。剩下需要付出代价的只有 $O(\log_2 \frac{N}{M})$ 层，每层归并总共需要 $O(\frac{N}{B})$ 次 I/O 操作。因此，总 I/O 复杂度为

$$
O\left(\frac{N}{B} \log_2 \frac{N}{M}\right)
$$

这已经相当快了。假如有 1 GB 内存和 10 GB 数据，那么按这个估算，排序的工作量只比读取数据的三倍多一点。有趣的是，我们还能做得更好。

### $k$ 路归并排序

前面刚讲过，在外存模型里，归并 $k$ 个数组和归并两个数组一样容易，付出读取它们的代价就行。何不把这个结论用在这里？

和之前一样，先在内存中分别排好每个长度为 $M$ 的段。接下来每轮归并时，按内存能支持的最大路数做 $k$ 路归并，尽可能多地一次合并多个有序段。这样能大幅降低归并树的高度，同时每层依然只需 $O(\frac{N}{B})$ 次 I/O 操作。

一次能归并多少个有序数组？每个数组都需要在内存里留出一个块的位置，所以能归并 $k = \frac{M}{B}$ 个。总层数降至 $\log_{\frac{M}{B}} \frac{N}{M}$，总复杂度也就降到了

$$
SORT(N) \stackrel{\text{def}}{=} O\left(\frac{N}{B} \log_{\frac{M}{B}} \frac{N}{M} \right)
$$

注意，刚才的例子里有 10 GB 数据、1 GB 内存，机械硬盘的块大小约为 1 MB。这样一来，$\frac{M}{B} = 1000$，$\frac{N}{M} = 10$，对数项甚至小于 1（具体来说，$\log_{1000} 10 = \frac{1}{3}$）。给数组排序当然不可能比读一遍还快。因此，这个分析适用于数据集极大、内存较小或块较大的情形，如今在现实中已经不多见了。

### 实际实现

在更贴近现实的条件下，无需用到 $\log_{\frac{M}{B}} \frac{N}{M}$ 层，两层就够了。第一层把数据分成每段 $M$ 个元素分别排序，第二层一次归并所有段。从 I/O 的角度看，整个数据集只需扫描两遍。用 1 GB 内存和 1 MB 的块，这种方法能给大小达 1 TB 的数组排序。

下面是第一阶段的 C++ 实现。程序打开一个几 GB 大的二进制文件，里面存着无序整数。程序每次读取 256 MB，在内存中排好序，再依次写入名为 `part-000.bin`、`part-001.bin`、`part-002.bin` 等的文件。

```cpp
const int B = (1<<20) / 4; // 1 MB blocks of integers
const int M = (1<<28) / 4; // available memory

FILE *input = fopen("input.bin", "rb");
std::vector<FILE*> parts;

while (true) {
    static int part[M]; // better delete it right after
    int n = fread(part, 4, M, input);

    if (n == 0)
        break;
    
    // sort a block in-memory
    std::sort(part, part + n);
    
    char fpart[sizeof "part-999.bin"];
    sprintf(fpart, "part-%03d.bin", parts.size());

    printf("Writing %d elements into %s...\n", n, fpart);

    FILE *file = fopen(fpart, "wb");
    fwrite(part, 4, n, file);
    fclose(file);
    
    file = fopen(fpart, "rb");
    parts.push_back(file);
}

fclose(input);
```

接下来只剩归并了。现代机械硬盘的带宽可以很高，需要归并的段也可能很多，因此除了 I/O 效率，还要考虑如何加快 $k$ 路归并，避免每次用 $O(k)$ 次比较来找最小值。为这 $k$ 个元素维护一个最小堆，就能把每个元素的处理时间降到 $O(\log k)$，做法与堆排序几乎一样。

来看看具体实现。首先，需要一个堆（C++ 中的 `priority_queue`）。

```c++
struct Pointer {
    int key, part; // the element itself and the number of its part

    bool operator<(const Pointer& other) const {
        return key > other.key; // std::priority_queue is a max-heap by default
    }
};

std::priority_queue<Pointer> q;
```

接着，分配并填充缓冲区。

```c++
const int nparts = parts.size();

auto buffers = new int[nparts][B]; // buffers for each part
int *l = new int[nparts],          // # of already processed buffer elements
    *r = new int[nparts];          // buffer size (in case it isn't full)

// now we add fill the buffer for each part and add their elements to the heap
for (int part = 0; part < nparts; part++) {
    l[part] = 1; // if the element is in the heap, we also consider it "processed"
    r[part] = fread(buffers[part], 4, B, parts[part]);
    q.push({buffers[part][0], part});
}
```

现在只要不断从堆里弹出元素，写入结果文件，直到堆为空。注意要分批读写。

```cpp
FILE *output = fopen("output.bin", "w");

int outbuffer[B]; // the output buffer
int buffered = 0; // number of elements in it

while (!q.empty()) {
    auto [key, part] = q.top();
    q.pop();

    // write the minimum to the output buffer
    outbuffer[buffered++] = key;
    // check if it needs to be committed to the file
    if (buffered == B) {
        fwrite(outbuffer, 4, B, output);
        buffered = 0;
    }

    // fetch a new block of that part if needed
    if (l[part] == r[part]) {
        r[part] = fread(buffers[part], 4, B, parts[part]);
        l[part] = 0;
    }

    // read a new element from that part unless we've already processed all of it
    if (l[part] < r[part]) {
        q.push({buffers[part][l[part]], part});
        l[part]++;
    }
}

// write what's left of the output buffer
fwrite(outbuffer, 4, buffered, output);

//clean up
delete[] buffers;
for (FILE *file : parts)
    fclose(file);
fclose(output);
```

这份实现看起来效率不算高，也不太安全（毕竟基本上就是纯 C 代码），不过用来演示如何使用底层内存 API 倒是很合适。

### 连接

排序通常是其他操作的中间步骤。外部排序有一项重要的实际用途，即数据库等数据处理应用中的连接操作（也就是 SQL 中的 join）。

**问题。** 给定两张由元组 $(x_i, a_{x_i})$ 和 $(y_i, b_{y_i})$ 构成的表，输出由满足 $x_k = y_k$ 的元组 $(k, a_{x_k}, b_{y_k})$ 构成的表。

最优做法是先将两张表分别排序，再用标准的双指针法归并。I/O 复杂度和排序相同。如果数组已经有序，就只需要 $O(\frac{N}{B})$ 次 I/O 操作。这就是为什么大多数数据处理应用（数据库、MapReduce 系统等）都喜欢让表至少保持局部有序。

**其他方法。** 注意，上述分析只适用于外存场景，也就是内存装不下整个数据集的情况。实际应用中，其他方法可能更快。

最简单的可能是*哈希连接*，大致做法如下。

```python
def join(a, b):
    d = dict(a)
    for x, y in b:
        if x in d:
            yield d[x]
```

在外存中，用哈希表连接两张表并不可行，因为需要读 $O(M)$ 次块，每次却只用到块里的一个元素。

另一种思路是改用基数排序等其他排序算法。具体来说，如果内存够大，能为每种可能的键值维护一个缓冲区，基数排序就只需读 $O(\frac{N}{B} \cdot w)$ 次块。当键较短、数据集较大时，这样做可能更快。
