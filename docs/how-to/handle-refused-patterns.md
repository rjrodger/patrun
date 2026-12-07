---
title: Handle a pattern that is refused
description: Catch the TypeError that a refused pattern throws in JavaScript, and test the error that the Go module returns.
order: 5
group: Using it in a program
---
Use this when patterns come from outside the program, as from a file or a request, and one of them may be wrong. A router refuses a pattern it cannot hold, and a refused call changes nothing. In JavaScript, `add` refuses each of these with a `TypeError`:

- A pattern that is not an object.
- A key whose value is `undefined` or `null`.
- A key that is the empty string, or a symbol.
- A value that is not a string, a number, or a boolean.
- No data, or data that is `undefined` or `null`.

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 1 }, 'A')

pm.add({ a: 1, b: undefined }, 'AB') // throws TypeError
pm.add({ '': 1 }, 'E') // throws TypeError
pm.add({ a: [1, 2] }, 'L') // throws TypeError
pm.add({ b: 1 }) // throws TypeError

pm.list() // → [{ pattern: { a: '1' }, data: 'A' }]
```

`get`, `remove`, `list`, and `listExact` refuse the same patterns, apart from data, which they do not take. To clear a pattern, call `remove`.

To go on after a refused pattern, catch the `TypeError`, and let any other error through:

<!-- test: after -->
```js
function tryAdd(router, pattern, data) {
  try {
    router.add(pattern, data)
    return null
  } catch (err) {
    if (err instanceof TypeError) return err.message
    throw err
  }
}

tryAdd(pm, { c: 3 }, 'C') // → null
tryAdd(pm, { c: null }, 'C').startsWith('patrun: add: ') // → true
```

The message names the method, says what is wrong, and shows what it got.

## In Go

`Add`, `Get`, `Remove`, `List`, and `ListExact` return an error for a nil pattern or a key that is the empty string. Test it with `errors.Is`, against the errors the module exports:

```go
pm := patrun.New[string]()

err := pm.Add(map[string]string{"": "1"}, "E")
errors.Is(err, patrun.ErrEmptyKey) // → true

err = pm.Add(nil, "N")
errors.Is(err, patrun.ErrNilPattern) // → true

_, err = pm.Remove(map[string]string{"": "1"})
errors.Is(err, patrun.ErrEmptyKey) // → true

pm.List(nil) // → []
```

A nil part means no part to `List` and `ListExact`, so `List(nil)` gives every pattern. Nothing in the module panics.

## What to watch for

A query is never refused. `find`, `findExact`, `collect`, `collectExact`, and `matches` take any value, and ignore a key whose value `add` would refuse. In JavaScript, a query that is not an object matches nothing:

<!-- test: after -->
```js
pm.find({ a: 1, b: undefined }) // → 'A'
pm.find(null) // → null
```

In Go, nothing matches a nil query, so `Find(nil)` gives the zero value and `false`.

The options of a router are checked as well. In JavaScript, `patrun` throws a `TypeError` for an option it does not know. In Go, `NewWith` returns an error for an `Order`, `GexKeys`, or `IntervalKeys` that names the empty string or names a key twice. Each is stated in the [JavaScript reference](/reference/javascript.html) and the [Go reference](/reference/go.html).
