---
title: 纤程
weight: 3
---

*纤程*是由编程语言自身实现的轻量级线程。要让纤程能从上次停下的地方继续运行，语言就得维护自己的运行时。

```go
package main

import (
	"fmt"
	"time"
)

func say(s string) {
	for i := 0; i < 5; i++ {
		time.Sleep(100 * time.Millisecond)
		fmt.Println(s)
	}
}

func main() {
	go say("world")
	say("hello")
}
```

具体来说，语言运行时维护着一组线程，随时可以接手续跑之前暂停的任务。这就叫 N:M 调度。

其他语言也有类似的运行时，比如 C++ 和 Rust。
