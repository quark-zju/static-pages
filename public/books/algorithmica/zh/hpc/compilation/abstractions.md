---
title: 有代价的抽象
weight: 7
draft: true
---

总体来说，抽象是个好东西。用得好，既能减少代码量，又能减轻程序员的心智负担。

不过，抽象往往会带来性能开销。使用共享库时，要多花几个周期搬运数据，才能正确调用库函数。调用虚方法时，难以准确预测接下来要执行哪段代码，效果就像分支预测失败一样。

C++ 和 Rust 等语言大力倡导*零成本*抽象，即不增加运行时开销、至少在原理上可以被编译器完全消除的抽象。但实际中并没有真正的零成本抽象，编译器技术还没到那个水平。

**虚函数。** 运行时多态的任何形式都算。

**边界检查。** 不过编译器很擅长消除这类检查。

**一般而言，任何复杂的代码都算。** 有个例子一直让我很烦，那就是 C++ 标准库里的 `std::min`。它屡屡输给手写的取最小值操作，原因是它没有简单地写成 `return (a < b ? a : b)`，为了通用性还用上了长度可变的初始化列表和迭代器。

```cpp
template<typename _Tp> GLIBCXX14_CONSTEXPR inline _Tp min(initializer_list<_Tp> __l) {
    return *std::min_element(__l.begin(), __l.end());
}
```

把小程序改写得更直接、更贴近硬件通常不难。只要一层层去掉抽象，编译器迟早会如你所愿。

面向对象语言，尤其是函数式语言里，有些抽象就这么难以穿透。因此，编写解释器、运行时系统、数据库等性能关键软件时，人们常常偏爱接近 C 的写法，少用更高级语言的风格。

留着浓密大胡子的 C 语言和汇编程序员。

### 内存

指针追逐。

```c++
typedef vector< vector<int> > matrix;
matrix a(n, vector<int>(n, 0));

int val = a[i][j];
```

这最多能让耗时翻倍，因为你得先取出

```c++
int a = new int[n * n];
memset(a, 0, 4 * n* n);

int val = a[i * n + j];
```

如果实在想要一层抽象，可以写个包装器。

```c++
template<typename T>
struct Matrix {
    int x, y, n, N;
    T* data;
    T* operator[](int i) { return data + (x + i) * N + y; }
};
```

例如，[缓存无关的矩阵转置](/hpc/external-memory/oblivious)可以这样写。

```c++
Matrix<T> subset(int _x, int _y, int _n) { return {_n, _x, _y, N, data}; }

Matrix<T> transpose() {
    if (n <= 32) {
        for (int i = 0; i < n; i++)
            for (int j = 0; j < i; j++)
                swap((*this)[j][i], (*this)[i][j]);
    } else {
        auto A = subset(x, y, n / 2).transpose();
        auto B = subset(x + n / 2, y, n / 2).transpose();
        auto C = subset(x, y + n / 2, n / 2).transpose();
        auto D = subset(x + n / 2, y + n / 2, n / 2).transpose();
        for (int i = 0; i < n; i++)
            for (int j = 0; j < n; j++)
                swap(B[i][j], C[i][j]);
    }

    return *this;
}
```

我个人更喜欢写底层代码，因为优化起来更容易。

这样更清爽吗？我看未必。
