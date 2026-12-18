---
title: 数论
weight: 7
---

1940 年，英国数学家 [G. H. 哈代](https://en.wikipedia.org/wiki/G._H._Hardy)发表了著名随笔《[一个数学家的辩白](https://en.wikipedia.org/wiki/A_Mathematician%27s_Apology)》，探讨一种观点，即研究数学应该出于对数学本身的追求，而非为了它的应用。

与数学类似，计算机科学的各个领域也构成了一条光谱，一端是数理逻辑和可计算性理论，另一端是网页编程和应用开发。我猜你更偏应用一些。我写这本书是想说，相比于理论计算机科学，投身实用算法设计的人实在太少。既然你已经读到了第 7 章，大概也认同这个观点。

不过，无论各人对此怎么看，都不难理解哈代的心情。写下这篇随笔时，他已 62 岁，亲眼目睹了第一次世界大战和当时仍在进行的第二次世界大战带来的浩劫。科学一旦被用来制造武器，战争的破坏力也随之剧增。作为数论学家，哈代很庆幸自己在一个“无用”的领域工作，不必面对道德困境。他写道：

> 迄今还没有人发现数论或相对论在战争中有何用处，看来往后许多年也不大可能有人发现。

讽刺的是，仅仅 5 年后，这番话就被证明大错特错。原子弹研制成功，离不开人们对相对论的[理解](https://en.wikipedia.org/wiki/Einstein%E2%80%93Szil%C3%A1rd_letter)。与此同时，计算机时代的密码学也开始萌芽，其理论基础很大一部分来自数论。本章的主题就是数论中的计算问题。

<!--

One can find calm in pursuing "useless" math and not having to face any moral dilemmas.

Hardy seems somewhat gratified that his own field has no applications:

A scientist faces a moral dilemma because some of their inventions may do more harm than good. One may find calm in pursing "useless" math.

Hardy seems to find calm in pursuing "useless" math and not having to face any moral dilemmas:

Scientists often face a moral dilemma because some of their inventions may do more harm than good.

One can find calm in pursuing "useless" math and not facing any moral dilemmas. Hardy seems somewhat gratified that his own field has no applications:

If your field has no applications, you don't have to face any moral dilemmas — and Hardy seems to be his own field, number theory, has none:

somewhat proudly pointing out that his field has no practical applications:

A scientist faces a moral dilemma because some of its inventions may do more harm than good. One can find calm in pursuing useless math. Hardy himself specialized in number theory, and he was content about it not having any applications:

It is ironic that within just 5 years number theory was the basis of cracking Enigma and relativity theory developing atomic bomb respectively.

Number theory has many more applications.

-->
