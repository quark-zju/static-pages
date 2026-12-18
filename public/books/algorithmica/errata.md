# 《现代硬件上的算法》中文对照版勘误

基于 Algorithmica 的 `ed1945c` 版英文源文件。下列路径均相对于 `content/english/`，数字是英文 Markdown 的行号。阅读器中的“译注”与此表共用同一份数据。这里记录翻译时发现的问题，未对全书做逐项事实审查。遇到原文错误时，优先保留原式供对照，译文已纠正的地方另作说明。

## 已定位的条目

### 01 · 明确错误 · CPU 周期总数
`hpc/complexity/languages.md:87`

1.4 GHz 的处理器运行 630 秒，共约 8.82 × 10¹¹ 个时钟周期，接近 10¹²。原文的 10¹⁵ 高了三个数量级。

### 02 · 明确错误 · 虚函数表与函数长度
`hpc/architecture/indirect.md:103`

原文说编译器会把各派生类的方法填充到相同长度，并用对象里的 RTTI 偏移量定位实现。常见的实现通过对象中的虚表指针找到表，再按槽位取函数入口。槽位可以固定，函数体无须等长。C++ 语言也没有规定必须采用某种虚表布局。参见 [Itanium C++ ABI §2.5](https://itanium-cxx-abi.github.io/cxx-abi/abi.html#vtable)。

### 03 · 明确错误 · Bélády 算法的淘汰方向
`hpc/external-memory/policies.md:24`

缓存已满且需要腾出位置时，应淘汰下次使用时间最晚的块，永不再用的块优先淘汰。原文写成了保留该块。中文已按正确方向翻译。参见 [卡内基梅隆大学课程讲义，第 35 页](https://course.ece.cmu.edu/~ece344/course_documents/18344-f24-lecture8.pdf#page=35)。

### 04 · 明确错误 · 一级 TLB 覆盖范围
`hpc/cpu-cache/paging.md:26`

按文中给定的 64 个表项、每页 4 KiB 计算，覆盖范围是 64 × 4 KiB = 256 KiB。原式中的 512 KiB 需要 128 个这样的表项。

### 05 · 明确错误 · 独立与不相关
`hpc/stats.md:35`

不独立的随机变量也可能线性不相关。例如 X 等概率取 −1、0、1，令 Y = X²。Y 由 X 决定，两者不独立，但协方差为零。这里宜将“相关”改为“不独立”。

### 06 · 排版错误 · 概率密度积分
`hpc/stats.md:48`

上限 b 前漏了上标符号，积分微元前也多了一个反斜杠。建议写作 `P(a ≤ X ≤ b) = ∫ₐᵇ p(x) dx`。

### 07 · 明确错误 · 期望的线性
`hpc/stats.md:63`

常数 a 提到求和号外后，求和号内应只剩 xᵢpᵢ。正确推导为 E[aX] = Σ a xᵢpᵢ = a Σ xᵢpᵢ = a E[X]。接下来的加法证明可直接用边缘分布求和，无须假设独立。

### 08 · 明确错误 · 生日问题的下界
`hpc/stats.md:214`

令 X 恒为 0 就能反驳 P(X = 0) ≤ E[X]。若有 n 人、m 个等可能且独立选择的生日，n ≤ m 时，无碰撞概率为各项 (1 − i/m) 的乘积，i 从 0 到 n−1。利用 1 − u ≤ exp(−u)，得到无碰撞概率至多为 exp(−n(n−1)/(2m))。当 n²/m 趋于无穷时，碰撞概率因而趋于 1。n > m 时一定碰撞。

### 09 · 明确错误 · 指示变量的方差
`hpc/stats.md:329`

指示变量 I 满足 I² = I，所以 Var(I) = p − p² = p(1−p)，最大值为 1/4。原文多算了一倍。n 次独立采样的均值方差至多为 1/(4n)。后文较宽松的上界仍可用，样本量的渐近阶不变。

### 10 · 排版错误 · 双调排序的工作量
`hpc/parallel/gpu/_index.en.md:333`

比较层数的式子缺少右括号，工作量式子的指数缺少数字 2。双调排序网络有 O(log² n) 层，每层有 O(n) 次比较，总工作量为 O(n log² n)。

### 11 · 需复核 · 二分查找的预取地址
`hpc/data-structures/binary-search.md:455`

文中提到无效预取通常由硬件忽略。移植代码时还需单独检查 C++ 层面的地址计算，形成越过数组尾后位置的指针可能已经触发未定义行为。是否存在问题取决于实际分配范围和传给内建函数的表达式。参见 [C++ 草案中的指针加法规则](https://eel.is/c++draft/expr.add)。

### 12 · 明确错误 · 8 位累加器的迭代次数
`hpc/simd/masking.md:346`

按原式向下取整，⌊(256−1)/8⌋ = 31。若使用有符号 8 位累加器，正数上限为 127，⌊127/8⌋ 才是 15。实际实现还要核对累加器的符号和每轮最大增量。

### 13 · 明确错误 · 浮点数的舍入中点
`hpc/arithmetic/errors.md:24`

单精度下，2²⁴ 之后紧邻的可表示数是 2²⁴ + 2。两者的中点才是 2²⁴ + 1。原文将中点写成了右端点，中文已纠正。

### 14 · 需补充背景 · RSA 公钥指数
`hpc/number-theory/cryptography.md:15`

原稿把 e = 3 描述为通常的选取方式。以 [OpenSSL 3.4 的 RSA 密钥生成选项](https://docs.openssl.org/3.4/man1/openssl-genpkey/#rsa-key-generation-options)为例，默认公钥指数为 65537。读者不宜把草稿中的示例当作配置建议。

### 15 · 明确错误 · RSA 解密指数与取模
`hpc/number-theory/cryptography.md:19`

原稿在解密式左边误写了公钥指数 e，同时省略了取模。对于整数代表元，RSA 加密原语计算 c = mᵉ mod n，解密原语计算 m = cᵈ mod n，其中 d 是私钥指数。完整的加密方案还包含消息编码等步骤。参见 [RFC 8017 §5.1](https://www.rfc-editor.org/rfc/rfc8017#section-5.1)。

### 16 · 需补充背景 · HTTPS 中的密钥协商
`hpc/number-theory/cryptography.md:25`

第 23～25 行和第 39 行容易让人以为浏览器总是先用 RSA 传送密钥，再用 AES 加密。TLS 1.3 已移除静态 RSA 密钥交换。以常见的证书握手为例，双方可通过临时 Diffie–Hellman 密钥交换建立共享秘密，服务器则用证书和签名证明身份。RSA 仍可用于签名。参见 [RFC 8446 §1.2](https://www.rfc-editor.org/rfc/rfc8446#section-1.2) 和 [§4.4.3](https://www.rfc-editor.org/rfc/rfc8446#section-4.4.3)。

### 17 · 明确错误 · AES 密钥长度
`hpc/number-theory/cryptography.md:63`

原文的 196 位应为 192 位。[NIST FIPS 197](https://csrc.nist.gov/pubs/fips/197/final) 规定的三种 AES 密钥长度为 128、192 和 256 位。这里仅核对算法规格，原稿未写完的审批条件仍待考证。

### 18 · 需补充背景 · 量子计算实验的历史记录
`hpc/number-theory/cryptography.md:67`

原稿提到的 4,088,459 可追溯到 [Dash 等人 2018 年的论文](https://arxiv.org/abs/1805.10478)。论文报告的是特定整数的精确搜索实验。它不能单独证明截至 2019 年的最高纪录，也不能据此推断通用肖尔算法的实验规模。
