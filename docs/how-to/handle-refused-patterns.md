---
title: Handle a pattern that is refused
description: Catch the TypeError that a refused pattern throws in JavaScript, and test the error that the Go module returns.
order: 5
group: Using it in a program
---
Use this when patterns come from outside the program, as from a file or a request, and one of them may be wrong. A router refuses a pattern it cannot hold, and a refused call changes nothing. In JavaScript, `add` refuses each of these with a `TypeError`:

- A pattern that is not a map: an object literal, or an object with no prototype. An array, a class instance, and `null` are refused.
- A key whose value is `undefined` or `null`.
- A key that is the empty string, or a symbol.
- A value that is not a string, a number, or a boolean.
- A number that is `NaN`, `Infinity`, or `-Infinity`.
- No data, or data that is `undefined` or `null`.

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 1 }, 'A')

pm.add({ a: 1, b: undefined }, 'AB') // throws TypeError
pm.add({ '': 1 }, 'E') // throws TypeError
pm.add({ a: [1, 2] }, 'L') // throws TypeError
pm.add({ a: NaN }, 'N') // throws TypeError
pm.add({ b: 1 }) // throws TypeError

pm.list() // → [{ pattern: { a: 1 }, data: 'A' }]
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

Each message starts with `patrun:` and the name of the method, then says what is wrong. Most also say what the call was given:

<!-- test: after -->
```js
tryAdd(pm, { c: [3] }, 'C') // → 'patrun: add: the value of the key "c" must be a string, a number or a boolean, not an array'
tryAdd(pm, { c: Infinity }, 'C') // → 'patrun: add: the value of the key "c" must be a string, a number or a boolean, not Infinity'
tryAdd(pm, { d: 4 }) // → 'patrun: add: the data must be given (use remove to clear a pattern), not undefined'
```

## In Go

`Add`, `Get`, `Remove`, `List`, and `ListExact` return an error for a nil pattern, a key that is the empty string, or a value that is not a string, a number, or a boolean, and change nothing. Test it with `errors.Is`, against the errors the module exports:

```go
pm := patrun.New[string]()

err := pm.Add(map[string]any{"": 1}, "E")
errors.Is(err, patrun.ErrEmptyKey) // → true

err = pm.Add(nil, "N")
errors.Is(err, patrun.ErrNilPattern) // → true

err = pm.Add(map[string]any{"a": []int{1, 2}}, "L")
errors.Is(err, patrun.ErrValue) // → true

_, err = pm.Remove(map[string]any{"": 1})
errors.Is(err, patrun.ErrEmptyKey) // → true

pm.List(nil) // → []
err.Error()  // → patrun: Remove: the pattern must not have the empty string as a key
```

The error is one of the module's errors, wrapped with the name of the method. A nil part means no part to `List` and `ListExact`, so `List(nil)` gives every pattern. Nothing in the module panics.

The module exports seven errors:

| Error | Returned by | When |
|---|---|---|
| `ErrNilPattern` | `Add`, `Get`, `Remove`, `UnmarshalJSON` | a pattern is nil, or an entry's pattern is missing or `null` |
| `ErrEmptyKey` | `Add`, `Get`, `Remove`, `List`, `ListExact`, `UnmarshalJSON` | a key is the empty string |
| `ErrValue` | `Add`, `Get`, `Remove`, `List`, `ListExact`, `UnmarshalJSON` | a value is not a string, a number, or a boolean, or is `NaN`, an infinity, or an integer a `float64` cannot hold exactly. In JSON, a value is `null`, an array, an object, or a number too large for a `float64` |
| `ErrNilRouter` | `Add`, `UnmarshalJSON` | the router is a nil `*Router` |
| `ErrEmptyOptionKey` | `NewWith` | `Order`, `GexKeys`, or `IntervalKeys` names the empty string |
| `ErrRepeatedOptionKey` | `NewWith` | `Order`, `GexKeys`, or `IntervalKeys` names a key twice |
| `ErrNoData` | `UnmarshalJSON` | an entry has no `data` member |

A nil `*Router` reads as an empty router, and refuses a pattern as an empty router does. The calls that would add to it return an error whatever they are given:

<!-- test: after -->
```go
none := (*patrun.Router[string])(nil)

errors.Is(none.Add(map[string]any{"a": 1}, "A"), patrun.ErrNilRouter) // → true
none.Find(map[string]any{"a": 1})                                     // → not found
none.Remove(map[string]any{"a": 1})                                   // → false
```

## What to watch for

A query is never refused. `find`, `findExact`, `collect`, `collectExact`, and `matches` take any value, and ignore a key whose value `add` would refuse. In JavaScript, a query that is not a map matches nothing:

<!-- test: after -->
```js
pm.find({ a: 1, b: undefined }) // → 'A'
pm.find({ a: 1, b: NaN }) // → 'A'
pm.find(null) // → null
```

In Go, nothing matches a nil query, so `Find(nil)` gives the zero value and `false`. A query key whose value is not a value, such as `nil` or a value of a named type, is passed over.

The options of a router are checked as well. In JavaScript, `patrun` throws a `TypeError` for an option it does not know, and for a value of the wrong type. Its message names no method, as in `patrun: the options are gex, interval and order, not "glob"`. In Go, `NewWith` returns `ErrEmptyOptionKey` or `ErrRepeatedOptionKey`. Each is stated in the [JavaScript reference](/reference/javascript.html) and the [Go reference](/reference/go.html).
