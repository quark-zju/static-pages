---
title: 函数与递归
weight: 3
published: true
---

在汇编中“调用函数”，需要先[跳转](../loops)到函数开头，再跳回来。这里有两个重要问题。

1. 如果调用者和被调用者把数据存在同一批寄存器里怎么办？
2. “回来”是回到哪里？

只要在内存里专门留一块地方，在调用函数前写入从函数返回所需的全部信息，就能同时解决这两个问题。这块地方称为*栈*。

### 栈

硬件栈的工作方式和软件栈一样，实现起来也类似，只需两个指针。

- *基址指针*标记栈的起点，按惯例存放在 `rbp` 中。
- *栈指针*标记栈的最后一个元素，按惯例存放在 `rsp` 中。

调用函数时，先把所有局部变量压栈（其他情况下也可以这么做，例如寄存器不够用时），再把当前指令指针压栈，然后跳到函数开头。退出函数时，查看栈顶保存的指针，跳到它指向的位置，再小心地把栈中的变量一一读回原来的寄存器。

<!--

访问函数参数和局部变量时，分别在 `ebp` 的基础上加上或减去固定偏移量。

ebp 实际指向上一帧的基址指针，调试器得以沿栈回溯，查看其他栈帧里的局部变量。由此可以做些有趣的事，比如暂停程序，看看哪些函数调用了哪些函数。

push ebp      ; Preserve current frame pointer
mov ebp, esp  ; Create new frame pointer pointing to current stack top
sub esp, 20   ; allocate 20 bytes worth of locals on stack.

启用省略帧指针的优化后，这部分操作就省掉了。ebp 可以腾出来当普通寄存器，局部变量直接通过 esp 加偏移量访问。不过调试器也就无法直接访问之前调用的栈帧，调试会稍微麻烦些。

函数开始时执行*函数序言*，把原来的基址指针保存到栈上，再设置 `rbp = rsp`。

-->

这些操作都能用普通访存和跳转指令实现。不过它们太常用了，所以有 4 条专用指令。

- `push` 在栈指针指向的位置写入数据，并减小栈指针。
- `pop` 从栈指针指向的位置读取数据，并增大栈指针。
- `call` 把下一条指令的地址压到栈顶，然后跳到指定标号。
- `ret` 从栈顶读出返回地址并跳转过去。

要不是它们确实是硬件指令，你大概会叫它们“语法糖”。它们相当于把下面每组两条指令融合成了一条。

```nasm
; "push rax"
sub rsp, 8
mov QWORD PTR[rsp], rax

; "pop rax"
mov rax, QWORD PTR[rsp]
add rsp, 8

; "call func"
push rip ; <- instruction pointer (although accessing it like that is probably illegal)
jmp func

; "ret"
pop  rcx ; <- choose any unused register
jmp rcx
```

`rbp` 与 `rsp` 之间的内存区域叫作*栈帧*，函数的局部变量通常就存在这里。程序启动时会预先分配栈空间。如果压入的数据超出栈容量（Linux 默认是 8MB），就会发生*栈溢出*错误。现代操作系统直到你实际读写某段地址空间时才会分配相应的内存页，所以尽可以把栈设得很大。这个大小更像是栈内存的用量上限，每个程序无须用满这个额度。

<!--

函数一开始就保存帧指针 `rbp`，再把 `rsp` 的值赋给它，处理起来会很方便。这样退出函数时只需恢复 `rbp`，就可以把这个函数的局部变量统统抛在脑后。这串操作称为*函数序言*，通常大致如下（编译器经常会把它优化掉）。

```nasm
push rbp     ; preserve the current frame pointer
mov rbp, rsp ; create a new frame pointer pointing to the current top of the stack
sub rsp, 20  ; allocate 20 bytes worth of locals on stack
```

-->

<!--
专门用作栈的内存区域（称为*栈帧*）和其他内存区域没什么不同，在程序启动时分配。你还可以耍些花招，比如

函数会执行一段*序言*，通常大致如下。

```nasm
push rbp     ; preserve the current frame pointer
mov rbp, rsp ; create a new frame pointer pointing to the current top of the stack
sub rsp, 20  ; allocate 20 bytes worth of locals on stack
```

注意，栈中的数据从高地址往低地址写。这只是惯例，反过来也可以。需要“离开”函数或某个作用域（比如 `if` 或 `for` 的主体）时，只需增大栈指针。

-->

### 调用约定

编译器和操作系统的开发者最终就如何编写和调用函数达成了一套[约定](https://wiki.osdev.org/Calling_Conventions)。借助这些约定，我们得以实现一些[了不起的软件工程技术](/hpc/compilation/stages/)，例如把程序拆成多个单元分别编译，复用编译好的库，甚至用不同的编程语言编写这些库。

来看下面这个 C 语言例子。

```c
int square(int x) {
    return x * x;
}

int distance(int x, int y) {
    return square(x) + square(y);
}
```

<!--

编译时不开任何优化选项，生成的汇编如下。

```nasm
square:
    push    rbp
    mov     rbp, rsp
    mov     DWORD PTR [rbp-4], edi
    mov     eax, DWORD PTR [rbp-4]
    imul    eax, eax
    pop     rbp
    ret
length:
    push    rbp
    mov     rbp, rsp
    push    rbx
    sub     rsp, 8
    mov     DWORD PTR [rbp-12], edi
    mov     DWORD PTR [rbp-16], esi
    mov     eax, DWORD PTR [rbp-12]
    mov     edi, eax
    call    square
    mov     ebx, eax
    mov     eax, DWORD PTR [rbp-16]
    mov     edi, eax
    call    square
    add     eax, ebx
    mov     rbx, QWORD PTR [rbp-8]
    leave
    ret
```
-->

按照约定，函数依次用 `rdi`、`rsi`、`rdx`、`rcx`、`r8`、`r9` 接收参数（不够用时，剩余参数放在栈上），把返回值放入 `rax`，然后返回。因此，`square` 这样简单的单参数函数可以这么实现。

```nasm
square:             ; x = edi, ret = eax
    imul edi, edi
    mov  eax, edi
    ret
```

每次从 `distance` 调用它时，只需费点事保存好调用方的局部变量。

```nasm
distance:           ; x = rdi/edi, y = rsi/esi, ret = rax/eax
    push rdi
    push rsi
    call square     ; eax = square(x)
    pop  rsi
    pop  rdi

    mov  ebx, eax   ; save x^2
    mov  rdi, rsi   ; move new x=y

    push rdi
    push rsi
    call square     ; eax = square(x=y)
    pop  rsi
    pop  rdi

    add  eax, ebx   ; x^2 + y^2
    ret
```

其中还有许多细节，这里就不展开了。毕竟本书关注的是性能，而处理函数调用的最佳办法其实是尽量省掉调用本身。

### 内联

对于这样的小函数，数据在栈上进进出出的开销相当明显。之所以得这样做，是因为一般无法知道被调用者会不会修改存着局部变量的寄存器。不过，只要能看到 `square` 的代码，就可以把数据暂存在确定不会被修改的寄存器里。

```nasm
distance:
    call square
    mov  ebx, eax
    mov  edi, esi
    call square
    add  eax, ebx
    ret
```

这样好多了，但仍在隐式访问栈内存，每次调用函数都要把指令指针压栈再弹出。在这样简单的情况下，可以把被调用者的代码直接嵌入调用者，解决寄存器冲突，从而*内联*函数调用。以刚才的例子来说，结果如下。

```nasm
distance:
    imul edi, edi       ; edi = x^2
    imul esi, esi       ; esi = y^2
    add  edi, esi
    mov  eax, edi       ; there is no "add eax, edi, esi", so we need a separate mov
    ret
```

这和优化编译器生成的代码已经很接近了，只是编译器还会用 [lea 技巧](../assembly)，让最终的机器码再短几个字节。

```nasm
distance:
    imul edi, edi       ; edi = x^2
    imul esi, esi       ; esi = y^2
    lea  eax, [rdi+rsi] ; eax = x^2 + y^2
    ret
```

这种情况下内联函数的好处很明显，编译器一般也会[自动内联](/hpc/compilation/situational)。不过有时内联也有坏处，我们[稍后](../layout)再谈。

### 尾调用消除

如果被调用者不调用其他函数，或者至少不涉及递归调用，内联就很简单。接下来看一个更复杂的例子，递归计算阶乘。

```cpp
int factorial(int n) {
    if (n == 0)
        return 1;
    return factorial(n - 1) * n;
}
```

等价的汇编如下。

```nasm
; n = edi, ret = eax
factorial:
    test edi, edi   ; test if a value is zero
    jne  nonzero    ; (the machine code of "cmp rax, 0" would be one byte longer)
    mov  eax, 1     ; return 1
    ret
nonzero:
    push edi        ; save n to use later in multiplication
    sub  edi, 1
    call factorial  ; call f(n - 1)
    pop  edi
    imul eax, edi
    ret
```

即便函数有递归，往往也可以通过调整结构来消除调用。*尾递归*函数就能这样做，这类函数在递归调用后立刻返回。既然调用后无事可做，栈上也就无须保存任何东西，可以放心地用跳回函数开头的指令代替递归调用，实际上就是把函数变成了循环。

要把 `factorial` 改写成尾递归形式，可以多传一个“当前乘积”参数。

```cpp
int factorial(int n, int p = 1) {
    if (n == 0)
        return p;
    return factorial(n - 1, p * n);
}
```

接着就能很容易地把这个函数化成循环。

```nasm
; assuming n > 0
factorial:
    mov  eax, 1
loop:
    imul eax, edi
    sub  edi, 1
    jne  loop
    ret
```

递归有时很慢，主要是因为需要读写栈上的数据，迭代算法和经过优化的尾递归算法则无须这么做。这个概念在函数式编程中很重要，因为那里没有循环，只能用函数。少了尾调用消除，函数式程序运行起来就会多耗费大量时间和内存。
