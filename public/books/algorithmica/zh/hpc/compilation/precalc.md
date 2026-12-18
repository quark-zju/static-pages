---
title: 预计算
weight: 8
---

如果编译器能推断出某个变量不依赖用户提供的任何数据，就可以在编译时算出它的值，直接嵌入生成的机器码中，把它变成常量。

这项优化对性能很有帮助，但 C++ 标准没有规定它，因此编译器*没有义务*这么做。遇到实现困难或耗时很长的编译期计算时，编译器可能会放弃这个机会。

### 常量表达式

现代 C++ 提供了一种更可靠的办法，可以把函数标为 `constexpr`。用常量参数调用时，就能保证在编译期算出结果。

```c++
constexpr int fibonacci(int n) {
    if (n <= 2)
        return 1;
    return fibonacci(n - 1) + fibonacci(n - 2);
}

static_assert(fibonacci(10) == 55);
```

这类函数受到一些限制，比如只能调用其他 `constexpr` 函数、不能分配内存，除此之外都按原样执行。

注意，虽然 `constexpr` 函数在运行时没有开销，但仍会增加编译时间，所以多少也要考虑一下效率，别往里面塞 NP 完全问题。

```c++
constexpr int fibonacci(int n) {
    int a = 1, b = 1;
    while (n--) {
        int c = a + b;
        a = b;
        b = c;
    }
    return b;
}
```

早期的 C++ 标准有更多限制，比如函数内部不能维护任何状态，只能靠递归，整个过程写起来更像 Haskell 而不像 C++。从 C++17 开始，甚至可以用命令式写法计算静态数组，这在预先生成查找表时很实用。

```c++
struct Precalc {
    int isqrt[1000];

    constexpr Precalc() : isqrt{} {
        for (int i = 0; i < 1000; i++)
            isqrt[i] = int(sqrt(i));
    }
};

constexpr Precalc P;

static_assert(P.isqrt[42] == 6);
```

注意，如果传给 `constexpr` 函数的参数并非常量，编译器就不一定会在编译时求值。

```c++
for (int i = 0; i < 100; i++)
    cout << fibonacci(i) << endl;
```

在这个例子中，虽然迭代次数固定，传给 `fibonacci` 的参数在编译时也已知，但严格来说这些参数并非编译期常量。是否优化这个循环由编译器决定，计算量大时，它往往选择放弃。

<!--

### 代码生成

很多语言支持在编译时计算*数据*，却没有哪种语言能始终生成高效的代码。

一个重要的例子是生成词法分析器和语法分析器，这通常在……中完成。

例如，CUDA 和 OpenCL 基本上就是 C，不支持元编程。

有一段时间（或许至今如此），这些语言都没法展开循环，所以人们会写一个 [jinja 模板](https://jinja.palletsprojects.com/en/3.0.x/)，用 Python 调用它，然后再编译。

用模板引擎生成代码很常见。例如，CUDA（一种 GPU 编程语言）不支持循环展开

-->
