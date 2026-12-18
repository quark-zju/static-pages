---
title: 优化逻辑回归
weight: 5
draft: true
---

在机器学习中，最流行的黑箱分类方法或许就是逻辑回归。

假设我们要把 $28 \times 28$ 的黑白数字图片分为 10 类（0 到 9）：

![MNIST 数据集收录了加拿大一些学生在答题卡上手写的数字](../img/mnist.png)

具体计算过程如下。要把 $n$ 维数据归入 $m$ 个类别之一，先将输入向量乘以一个 $n \times m$ 的参数矩阵，再对输出的 $m$ 维向量应用一个特殊的函数 softmax：

$$
softmax(x)\_k = \frac{e^{x_k}}{\sum_i^m e_{x_i}}
$$

换句话说，这个函数先对输入向量的每个元素取指数，再做归一化，使各元素之和为 1。输出的 $m$ 个正数之和为 1，因此可以把它们看作样本属于各个类别的概率分布。取概率最高的类别，就得到了模型的预测结果。

我们用大量样本拟合参数矩阵，尽量让模型答对更多题。这里不细讲拟合方法。拟合完成后，就要用模型做*推理*，即给它输入新数据，得到预测结果。

性能工程师需要了解的机器学习知识差不多就这些。眼下我们只关注计算。

```c++
float w[10][28*28];
// 796 x 10
int predict(float a) {
    float s[10] = {0};

    for (int k = 0; k < 10; k++)
        for (int i = 0; i < 28*28; i++)
            s[k] += a[i] * w[k][i];

    // there is not problem with calculating exponent of small numbers,
    // but exponent of large numbers may overflow
    int mx = *std::max_element(s, s + 10);
    float sumexp = 0;
    for (int i = 0; i < 10; i++) {
        s[i] = exp(s[i] - mx);
        sumexp += s[i];
    }

    int argmax = 0;
    
    for (int i = 0; i < 10; i++) {
        s[i] /= sumexp;
        if (s[i] > s[argmax])
            argmax = i;
    }

    return argmax;
}
```

这个例子总共才一万次左右的运算，实在不值得优化。但实际应用的规模可能大得多。比如神经网络的原理也差不多，只是变换的步骤更多，矩阵乘法后接一个 softmax 只是其中一种组合。

这类计算也可能出现在程序的热点部分。比如，国际象棋程序会用类似的模型评估局面（即胜率）。顺带一提，棋子估值的“1-3-3-5-9”经验法则就可以这样得出。把大量棋局转化为双方各类棋子的数量差，再训练一个逻辑回归模型，得到的权重大致就是这组数。其他游戏的评分方式也类似。

首先可以发现，softmax 其实可以省掉。最大的 logit（即应用 softmax 前的数值）在变换后仍然最大，所以只需在矩阵乘法之后求 argmax。

头脑清醒的人都不会用 C++ 训练机器学习模型。

### 量化

机器学习往往既不需要很大的数值范围，也不需要很高的精度。机器学习本来就要学出对数据微小扰动不敏感的函数。输入数据都有噪声，计算过程有点噪声又何妨？况且误差往往会相互抵消。我们还可以把矩阵参数限制在一定范围内。

降低精度有两个好处：

1. 读取数据更快。
2. 一条 SIMD 指令可以同时处理更多的值。

```c++
char w[10][28*28];

int predict(char a) {
    short max = 0, argmax = 0;

    for (int k = 0; k < 10; k++) {
        short s = 0;
        for (int i = 0; i < 28*28; i++)
            s += a[i] * w[k][i];
        if (s > max)
            s = 0, argmax = k;
    }

    return argmax;
}
```
