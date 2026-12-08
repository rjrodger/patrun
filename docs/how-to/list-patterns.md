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
pm.list({ a: 1 }) // → [{ pattern: { a: 1, b: 1 }, data: 'B1' }, { pattern: { a: 1, b: 2 }, data: 'B2' }]
```

Given a partial pattern, `list` gives the patterns that have every property of it. Each value of a pattern comes back in its type, a number as a number. A value of `'*'` in the partial pattern asks only that a pattern has the key:

<!-- test: after -->
```js
pm.list({ b: '*' }).map((entry) => entry.data) // → ['B1', 'B2']
pm.list({ a: 1, c: 1 }) // → []
pm.list({ a: '1' }) // → []  the string '1' is not the number 1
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
	pm.Add(map[string]any{"a": 1, "b": 1}, "B1"),
	pm.Add(map[string]any{"a": 1, "b": 2}, "B2"),
	pm.Add(map[string]any{"c": 3}, "C"),
)
if err != nil {
	panic(err)
}

pm.List(map[string]any{"a": 1})      // → [{"pattern":{"a":1,"b":1},"data":"B1"},{"pattern":{"a":1,"b":2},"data":"B2"}]
pm.ListExact(map[string]any{"c": 3}) // → [{"pattern":{"c":3},"data":"C"}]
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

Each value of an entry's `Pattern` is a `string`, a `bool`, or a `float64`, whatever type of number was added:

<!-- test: after -->
```go
b, ok := entries[0].Pattern["b"].(float64)
b  // → 1
ok // → true
```

## What to watch for

A key the partial pattern leaves out is not a wildcard: name each key you want to filter on. A value is matched exactly, so with `gex` on, `{ a: 'x*' }` lists the patterns that have the glob `x*` itself, not those with values the glob would take.

The partial pattern is a pattern, so `list` and `listExact` refuse what `add` refuses. A key whose value is `null` makes them throw a `TypeError`. In Go, `List` and `ListExact` return an error for an empty-string key. `list()`, with no argument, lists every pattern.

<!-- test: after -->
```js
pm.list({ a: null }) // throws TypeError
```

The order of the list does not depend on the order of adding. The values of a key come by type: the numbers first, in numeric order, then `false` and `true`, then the strings, by their text. A string of digits is a string, so `'10'` comes before `'9'`, and after every number:

```js
const patrun = require('patrun')

const pm = patrun()
  .add({ v: '10' }, 'S10')
  .add({ v: '9' }, 'S9')
  .add({ v: 10 }, 'N10')
  .add({ v: 9 }, 'N9')

pm.list().map((entry) => entry.data) // → ['N9', 'N10', 'S10', 'S9']
```

The order is stated in full in [How a match is chosen](/reference/matching.html#the-order-of-a-list).
