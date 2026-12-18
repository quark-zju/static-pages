---
title: 中断与系统调用
weight: 9
draft: true
---

```asm
global _start

section .text

_start:
  mov rax, 1        ; write(
  mov rdi, 1        ;   STDOUT_FILENO,
  mov rsi, msg      ;   "Hello, world!\n",
  mov rdx, msglen   ;   sizeof("Hello, world!\n")
  syscall           ; );

  mov rax, 60       ; exit(
  mov rdi, 0        ;   EXIT_SUCCESS
  syscall           ; );

section .rodata
  msg: db "Hello, world!", 10
  msglen: equ $ - msg
```

中断的开销很大，正常执行路径上不该出现中断。异常也是如此。

系统调用有一定的开销，所以通常会尽量少用。例如，I/O 一般都有缓冲，这样就能一次向操作系统提交一整块数据，比如 4KB。
