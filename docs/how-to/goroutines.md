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

A read under the read lock may run beside other reads, and a change under the write lock runs alone. The zero value of `Router` is an empty router, ready to use, and its reading methods do not change it either. The [Go reference](/reference/go.html#calls-from-many-goroutines) states the contract.

The lock guards the router, not the data in it. The router holds data by value, and each method gives back a copy. Data of a type that refers to something else, such as a pointer, a slice, or a map, still shares what it refers to with every caller that finds it. That shared value needs a guard of its own if a goroutine changes it. The package's tests run with Go's race detector, which checks that concurrent reads are safe.
