---
title: Share a Go router between goroutines
description: Read a Go router from many goroutines at once, and guard it with a lock when its patterns change while it is in use.
order: 4
group: Using it in a program
---
Use this when more than one goroutine uses a router. A `Router` has no lock of its own. `Find`, `FindExact`, `Collect`, `CollectExact`, `Matches`, `Get`, `List`, `ListExact`, `String`, and `MarshalJSON` only read it, so any number of goroutines may call them at once. `Add`, `Remove`, and `UnmarshalJSON` change it, and must not run at the same time as any other call.

Most routers are built once and then only read, which needs nothing more: add the patterns, then share the router. If patterns change while it is in use, guard it with a `sync.RWMutex`:

```go
pm := patrun.New[string]()
var mu sync.RWMutex

mu.Lock()
err := pm.Add(map[string]string{"a": "1"}, "A")
mu.Unlock()
if err != nil {
	panic(err)
}

mu.RLock()
data, ok := pm.Find(map[string]string{"a": "1"})
mu.RUnlock()

data // → A
ok   // → true
```

## What to watch for

A read under the read lock may run beside other reads, and a change under the write lock runs alone. The same holds for a router that is the zero value of `Router`, which is an empty router: its reading methods do not change it.

The lock guards the router, not the data in it. Data of a pointer type is shared with every caller that finds it, and needs a guard of its own if a goroutine changes what it points to. The package's tests run with Go's race detector, which checks that concurrent reads are safe.
