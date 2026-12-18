---
title: 进程
weight: 1
---

有些场合用进程很合适。

系统调用 fork() 会创建一个新进程，称为子进程。它与调用 fork() 的进程（父进程）并发运行。创建完成后，两个进程都从 fork() 之后的下一条指令继续执行。子进程继承了父进程的程序计数器（PC）、CPU 寄存器状态以及已打开的文件。

fork() 不接受参数，返回一个整数。下面来看 fork() 的返回值。

```cpp
#include <stdio.h> 
#include <sys/types.h> 
#include <unistd.h> 
int main() { 
    // make two process which run same 
    // program after this instruction 
    fork(); 
  
    printf("Hello world!\n"); 
    return 0; 
} 
```

主要缺点是额外开销大。进程由操作系统管理，需要这种粒度的隔离时才会用到独立进程。

通过 fork 创建的父子进程无法直接查看或修改对方的私有内存。
