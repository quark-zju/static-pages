---
title: 算术运算
weight: 6
published: true
---

正如本书反复展示的那样，熟悉指令集中那些鲜为人知的角落，往往能带来丰厚的回报。对于 x86 这样的 [CISC](/hpc/architecture/isa) 平台尤其如此。按不同的统计口径，x86 目前大约有 [1000 到 4000 条](https://stefanheule.com/blog/how-many-x86-64-instructions-are-there-anyway/)不同的指令。

其中大多数指令都与算术有关。要用好这些指令来优化算术运算，既需要丰富的知识和娴熟的技巧，也需要相当的创造力。因此，本章将讨论数的表示方法及其在数值算法中的应用。

<!--

Knowing darker corners of the instruction set can be very fruitful, especially in the case of [CISC](/hpc/architecture/isa) platforms like x86, which currently has [somewhere between 1000 and 4000](https://stefanheule.com/blog/how-many-x86-64-instructions-are-there-anyway/) distinct instructions, depending on how you count.

In this chapter, we will discuss number representations and their use in numerical algorithms, as well as some core mathematical concepts in algebra and number theory that are often overlooked in computer science curricula.

-->
