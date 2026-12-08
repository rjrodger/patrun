---
title: What patterns and queries hold
description: The keys and values a pattern and a query may have in each port, and what each function does with anything else.
order: 2
---
A pattern names what a router holds, so a function that takes a pattern refuses one it cannot hold. A query only asks, so a function that takes a query never refuses it: it answers that nothing matches.

## In JavaScript

A pattern and a query are each a map: an object written as a literal, such as `{ a: 1 }` or what `JSON.parse` returns, or an object made with `Object.create(null)`. Nothing else is a map: not `null`, an array, a string, a number, a function, or an instance of a class, a `Map` among them.

Only what a map holds itself counts. A pattern's pairs are the keys `Object.keys` lists, with their values. A query has a value for a key when the key is its own and the value is a string, a finite number, or a boolean.

| | A pattern | A query |
|---|---|---|
| a key | a string that is not empty | any string |
| a value | a string, a finite number, or a boolean | a string, a finite number, or a boolean, or else no value |
| a value of `null` or `undefined` | refused | the key has no value |
| a value of `NaN`, `Infinity`, or `-Infinity` | refused | the key has no value |
| a symbol as a key | refused | not read |

A value keeps its type. Two values are the same when they have the same type and are equal in it:

- Two strings are the same when they are the same text.
- Two numbers are the same when they are equal as numbers: `1` and `1.0` are one value, and so are `0` and `-0`, which is held and given back as `0`.
- `true` is the same as `true`, and `false` as `false`.

So the number `1` is not the string `'1'`, and `true` is not the string `'true'`. The star, `'*'`, is a string, and takes a value of any type: see [How a match is chosen](/reference/matching.html#what-matches-a-query). Keys such as `__proto__` or `constructor` are strings like any other, and a router never changes other objects for them.

A pattern is refused when it is not a map, or when it has a key that is the empty string or a symbol, or a key whose value is not a string, a finite number, or a boolean. Each function does this with a pattern it refuses, or with a query that is not a map:

| Function | Does |
|---|---|
| `add`, `get`, `remove`, `list`, `listExact` | throws a `TypeError`, and changes nothing |
| `find`, `findExact` | gives `null` |
| `collect`, `collectExact`, `matches` | gives `[]` |

`list()`, `list(null)`, and `list(undefined)` list every pattern. `listExact()` and `listExact(null)` are `listExact({})`, which gives the empty pattern's entry. A key of a query whose value a pattern could not have is passed over, as a key the query does not have.

```js
const patrun = require('patrun')

const pm = patrun().add({}, 'ROOT').add({ length: 3 }, 'LEN3')

pm.add(null, 'X') // throws TypeError
pm.add({ '': 1 }, 'X') // throws TypeError
pm.add({ a: undefined }, 'X') // throws TypeError
pm.add({ a: NaN }, 'X') // throws TypeError
pm.add({ [Symbol('a')]: 1 }, 'X') // throws TypeError
pm.get({ a: null }) // throws TypeError
pm.list({ a: [1] }) // throws TypeError
pm.find('abc') // → null
pm.find([1, 2, 3]) // → null
pm.find({ length: 3 }) // → 'LEN3'
pm.find({ length: 3.0 }) // → 'LEN3'
pm.find({ length: '3' }) // → 'ROOT'  a string, not the number 3
pm.find({ length: 3, a: null }) // → 'LEN3'
pm.find({ length: 3, a: Infinity }) // → 'LEN3'
pm.collect({ a: [1] }) // → ['ROOT']
```

A query must give the same value each time one of its keys is read. `find` may read a key more than once, so a getter, or a `Proxy`, that answers differently each time has no defined match.

What a glob and an interval take at a key where a matcher works is in [How a match is chosen](/reference/matching.html#matchers-and-their-keys).

## In Go

A pattern and a query are each a `map[string]any`. A pattern is not `nil`, and none of its keys is the empty string. Data is a `T`, of any type, and every `T` is data, its zero value included.

A value of a pattern or a query is a value of one of these Go types, and of no other:

| Go type | Is held as |
|---|---|
| `string` | a string |
| `bool` | a boolean |
| `float64`, `float32` | a number, as a `float64` |
| `int`, `int8`, `int16`, `int32`, `int64` | a number, as a `float64` |
| `uint`, `uint8`, `uint16`, `uint32`, `uint64` | a number, as a `float64` |

Values are the same as in JavaScript: of the same type, and equal in it. `int(1)`, `uint8(1)`, and `1.0` are one value, which is not the string `"1"`. A pattern that `List`, `ListExact`, or `Matches` gives holds a `string`, a `bool`, or a `float64` for each value.

Nothing else is a value: not `nil`, a `uintptr`, a complex number, a named type such as `type Code string`, `json.Number`, a pointer, a slice, a map, or a struct. A number is not a value if it is `NaN` or infinite, or if it is an integer that a `float64` cannot hold exactly, such as `int64(9007199254740993)`. Two different integers are never one value.

| Given | Does |
|---|---|
| `Add`, `Get`, or `Remove` with a `nil` pattern | returns an error that wraps `ErrNilPattern`, and changes nothing |
| `Add`, `Get`, `Remove`, `List`, or `ListExact` with an empty key | returns an error that wraps `ErrEmptyKey`, and changes nothing |
| `Add`, `Get`, `Remove`, `List`, or `ListExact` with a value that is not a value | returns an error that wraps `ErrValue`, and changes nothing |
| `List` with `nil` | lists every pattern |
| `ListExact` with `nil` | lists the empty pattern, as with an empty map |
| `Find`, `FindExact`, `Collect`, `CollectExact`, or `Matches` with `nil` | finds nothing |
| `Find`, `FindExact`, `Collect`, `CollectExact`, or `Matches` with a value that is not a value | passes over the key, as a key the query does not have |

```go
pm := patrun.New[string]()
err := errors.Join(
	pm.Add(map[string]any{}, "ROOT"),
	pm.Add(map[string]any{"a": ""}, "EMPTY"),
	pm.Add(map[string]any{"n": 1}, "ONE"),
)
if err != nil {
	panic(err)
}

err = pm.Add(nil, "X")
errors.Is(err, patrun.ErrNilPattern) // → true
err = pm.Add(map[string]any{"": 1}, "X")
errors.Is(err, patrun.ErrEmptyKey) // → true
err = pm.Add(map[string]any{"a": nil}, "X")
errors.Is(err, patrun.ErrValue)           // → true
pm.Find(map[string]any{"a": ""})          // → "EMPTY"
pm.Find(map[string]any{"n": 1.0})         // → "ONE"
pm.Find(map[string]any{"n": uint8(1)})    // → "ONE"
pm.Find(map[string]any{"n": "1"})         // → "ROOT"
pm.Find(map[string]any{"n": 1, "a": nil}) // → "ONE"
pm.Find(nil)                              // → not found
```

The empty pattern matches every query but `nil`. A query key that is the empty string is one no pattern has: `Find` passes over it, and `FindExact` finds nothing. The errors are listed in the [Go API](/reference/go.html#errors).
