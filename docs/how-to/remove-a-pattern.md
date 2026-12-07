---
title: Remove a pattern
description: Clear the data of exactly one pattern with remove, leaving every other pattern as it was.
order: 3
group: Managing patterns
---
Use this when a pattern no longer applies. `remove` clears the data of exactly the pattern it is given, and answers `true` if the pattern held data:

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 1 }, 'A').add({ a: 1, b: 1 }, 'AB')

pm.remove({ a: 1, b: 1 }) // → true
pm.find({ a: 1, b: 1 }) // → 'A'
pm.remove({ a: 1, b: 1 }) // → false  nothing left to clear
```

`remove` is the one way to clear a pattern. `add` needs data, and throws for none, for `null`, and for `undefined`:

<!-- test: after -->
```js
pm.add({ a: 1 }) // throws TypeError
pm.add({ a: 1 }, null) // throws TypeError
pm.find({ a: 1 }) // → 'A'  the refused add changed nothing
```

## In Go

`Remove` gives whether it cleared data, and an error for a pattern that `Add` would refuse:

```go
pm := patrun.New[string]()
err := errors.Join(
	pm.Add(map[string]string{"a": "1"}, "A"),
	pm.Add(map[string]string{"a": "1", "b": "1"}, "AB"),
)
if err != nil {
	panic(err)
}

pm.Remove(map[string]string{"a": "1", "b": "1"}) // → true
pm.Find(map[string]string{"a": "1", "b": "1"})   // → "A"
pm.Remove(map[string]string{"a": "1", "b": "1"}) // → false
```

Go's `Add` has no form without data, so `Remove` is the one way to clear a pattern in Go too.

## What to watch for

Removing a pattern that was never added changes nothing, and answers `false`. Patterns that share keys with the one removed are not affected. After `remove`, the router is as if the pattern had never been added. Its tree loses every node that holds no data and leads to none:

<!-- test: after -->
```js
pm.toTree() === patrun().add({ a: 1 }, 'A').toTree() // → true
```

The one exception is an interval written in more than one way. If another pattern still uses the interval, it keeps the spelling it was last added with, even when the pattern removed gave that spelling:

```js
const patrun = require('patrun')

const pm = patrun({ interval: true })
  .add({ x: '[1,5]' }, 'A')
  .add({ x: '1..5', y: 1 }, 'B')

pm.remove({ x: '1..5', y: 1 }) // → true
pm.toString() // → 'x~1..5 -> <A>'
```

A pattern that `add` would refuse makes `remove` throw a `TypeError` in JavaScript, and return an error in Go. For how to handle that, see [Handle a pattern that is refused](/how-to/handle-refused-patterns.html).
