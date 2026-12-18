---
title: 同步原语
weight: 2
---

来看下面这个循环。

```cpp
int s = 0;

for (int i = 0; i < n; i++) {
    s += a[i];
}
```

可以试着把它改成并行版本。

```cpp
int s = 0;

#pragma omp parallel for
for (int i = 0; i < n; i++) {
    s += a[i];
}
```

这里用到了下一章才会讲的 OpenMP。现在只需知道，它会启动若干线程，把工作均分给这些线程。在 C++ 里直接使用线程，也能写出等价的函数。

问题在于……
