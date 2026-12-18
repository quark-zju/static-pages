---
title: 事件驱动的并发
weight: 4
---

你可能在 JavaScript 里见过这种做法。这类语言用事件循环不断处理事件。由于会阻塞的操作大多是 I/O，用一个线程就能应付。

```js
var callback = function() {
    console.log("Button clicked")
}

document.getElementById('someButton').addEventListener("click", callback)
```

事件驱动的环境通常采用单线程。需要用到多个线程时，可以把请求分片，交给不同的线程处理。

## Actor 模型

有一种更通用的做法，叫作 *Actor 模型*。

它在 JVM 生态中非常流行。

```scala
import akka.actor.Actor
import akka.actor.ActorSystem
import akka.actor.Props

class HelloActor extends Actor {
  def receive = {
    case "hello" => println("hello back at you")
    case _       => println("huh?")
  }
}

object Main extends App {
  val system = ActorSystem("HelloSystem")
  // default Actor constructor
  val helloActor = system.actorOf(Props[HelloActor], name = "helloactor")
  helloActor ! "hello"
  helloActor ! "buenos dias"
}
```

使用消息代理有个很大的好处。通信双方可以彼此解耦，甚至能把 Actor 移到网络中的另一台机器上，从而实现分布式计算。
