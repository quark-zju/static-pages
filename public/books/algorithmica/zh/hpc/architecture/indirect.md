---
title: 间接跳转
weight: 4
---

汇编时，所有标号都会转换成地址（绝对地址或相对地址），再编码到跳转指令中。

也可以根据寄存器里存放的变量值跳转，这叫作*计算跳转*。

```nasm
jmp rax
```

这种跳转在动态语言和复杂控制流的实现中有一些有趣的用途。

### 多路分支

如果你已经忘了 `switch` 语句的作用，看看下面这段按美国评分制度计算绩点的小程序。

```cpp
switch (grade) {
    case 'A':
        return 4.0;
        break;
    case 'B':
        return 3.0;
        break;
    case 'C':
        return 2.0;
        break;
    case 'D':
        return 1.0;
        break;
    case 'E':
    case 'F':
        return 0.0;
        break;
    default:
        return NAN;
}
```

我自己都记不清上一次在教学以外的场合用 switch 是什么时候了。一般来说，switch 语句等价于一连串的“if、else if、else if、else if……”，因此很多语言甚至没有这种语句。不过，实现解析器、解释器等状态机时，这类控制结构很重要。状态机往往只包含一个 `while (true)` 循环，里面放一条 `switch (state)` 语句。

如果能控制变量的取值范围，就可以利用计算跳转玩个小技巧。要省去 $n$ 次条件分支，可以建一张*跳转表*，存放各个可能的跳转目标的指针或偏移量，然后直接用变量 `state` 查表，它的取值范围是 $[0, n)$。

当各个取值足够密集时，编译器就会用这个技巧（不要求完全连续，只要表里留几个空位也划算就行）。也可以用*计算型 goto* 显式实现。

```cpp
void weather_in_russia(int season) {
    static const void* table[] = {&&winter, &&spring, &&summer, &&fall};
    goto *table[season];

    winter:
        printf("Freezing\n");
        return;
    spring:
        printf("Dirty\n");
        return;
    summer:
        printf("Dry\n");
        return;
    fall:
        printf("Windy\n");
        return;
}
```

编译器有时很难优化基于 switch 的代码，因此实现状态机时经常直接用 `goto` 语句。`glibc` 里与 I/O 有关的部分就有大量这样的例子。

### 动态分派

间接跳转也是实现运行时多态的关键。

举个老掉牙的例子。抽象类 `Animal` 有个虚方法 `.speak()`，还有两个具体实现，一个是汪汪叫的 `Dog`，另一个是喵喵叫的 `Cat`。

```cpp
struct Animal {
    virtual void speak() { printf("<abstract animal sound>\n");}
};

struct Dog {
    void speak() override { printf("Bark\n"); }
};

struct Cat {
    void speak() override { printf("Meow\n"); }
};
```

我们想创建一只动物，在事先不知道它的类型的情况下调用它的 `.speak()` 方法，并设法让程序执行正确的实现。

```c++
Dog sparkles;
Cat mittens;

Animal *catdog = (rand() & 1) ? &sparkles : &mittens;
catdog->speak();
```

这种行为有很多实现方式，C++ 用的是*虚函数表*。

对于 `Animal` 的所有具体实现，编译器先给各个方法（即相应的指令序列）补齐长度，使同一方法在各个类中的长度完全一致（在 `ret` 后插入一些[填充指令](../layout)），再把它们依次写到指令存储区的某个位置。接着，编译器在结构体中（也就是在每个实例中）加入一个*运行时类型信息*字段。它实质上是这块内存区域内的一个偏移量，指向该类虚方法的正确实现。

调用虚方法时，程序从结构体实例中取出这个偏移量字段，用它发起一次普通的函数调用。这里利用了各派生类中对应方法和其他字段的偏移量完全相同这一点。

当然，这会带来一些开销。

- 和[分支预测失败](/hpc/pipelining)一样，清空流水线可能会多耗费约 15 个周期。
- 编译器很可能无法内联这次函数调用。
- 类实例的大小会增加几个字节（取决于具体实现）。
- 二进制文件也会略微增大。

出于这些原因，性能要求严格的应用通常会避免使用运行时多态。
