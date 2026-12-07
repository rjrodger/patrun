---
title: List the patterns a router holds
description: List every pattern and its data, the patterns that have the properties of a partial pattern, or only those that have no others.
order: 2
group: Managing patterns
---
Use this to see what a router holds, all of it or a part. `list` with no argument gives every pattern, each entry its `pattern` and its `data`:

```js
const patrun = require('patrun')

const pm = patrun()
  .add({ a: 1, b: 1 }, 'B1')
  .add({ a: 1, b: 2 }, 'B2')
  .add({ c: 3 }, 'C')

pm.list().length // → 3
pm.list({ a: 1 }) // → [{ pattern: { a: '1', b: '1' }, data: 'B1' }, { pattern: { a: '1', b: '2' }, data: 'B2' }]
```

Given a partial pattern, `list` gives the patterns that have every property of it. The values of a pattern come back as strings. A value of `'*'` in the partial pattern asks only that a pattern has the key:

<!-- test: after -->
```js
pm.list({ b: '*' }).map((entry) => entry.data) // → ['B1', 'B2']
pm.list({ a: 1, c: 1 }) // → []
```

To list only the patterns that have no other keys than the partial pattern's, use `listExact`:

<!-- test: after -->
```js
pm.listExact({ c: 3 }).map((entry) => entry.data) // → ['C']
pm.listExact({ a: 1 }) // → []
pm.listExact({ a: 1, b: '*' }).map((entry) => entry.data) // → ['B1', 'B2']
```

## In Go

`List` and `ListExact` take a partial pattern, or `nil` for every pattern. Each gives a slice of `Entry`, and an error for a partial pattern that `Add` would refuse:

```go
pm := patrun.New[string]()
err := errors.Join(
	pm.Add(map[string]string{"a": "1", "b": "1"}, "B1"),
	pm.Add(map[string]string{"a": "1", "b": "2"}, "B2"),
	pm.Add(map[string]string{"c": "3"}, "C"),
)
if err != nil {
	panic(err)
}

pm.List(map[string]string{"a": "1"})      // → [{"pattern":{"a":"1","b":"1"},"data":"B1"},{"pattern":{"a":"1","b":"2"},"data":"B2"}]
pm.ListExact(map[string]string{"c": "3"}) // → [{"pattern":{"c":"3"},"data":"C"}]
```

To read the data of each entry:

<!-- test: after -->
```go
entries, err := pm.List(nil)
if err != nil {
	panic(err)
}
data := []string{}
for _, e := range entries {
	data = append(data, e.Data)
}
data // → [B1 B2 C]
```

## What to watch for

A key the partial pattern leaves out is not a wildcard: name each key you want to filter on. A value is matched exactly, so with `gex` on, `{ a: 'x*' }` lists the patterns that have the glob `x*` itself, not those with values the glob would take.

The partial pattern is a pattern, so `list` and `listExact` refuse what `add` refuses. A key whose value is `null` makes them throw a `TypeError`. In Go, `List` and `ListExact` return an error for an empty-string key. `list()`, with no argument, lists every pattern.

<!-- test: after -->
```js
pm.list({ a: null }) // throws TypeError
```

The order of the list does not depend on the order of adding. It is stated in [How a match is chosen](/reference/matching.html#the-order-of-a-list).
