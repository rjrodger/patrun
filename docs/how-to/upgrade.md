---
title: Upgrade to patrun 10
description: Move a program from patrun 9 to patrun 10, and from the Go module 0.4 to 0.5, change by change.
order: 6
group: Using it in a program
---
Use this to move a program from version 9 of the npm package to version 10.0.0, or from version 0.4 of the Go module to 0.5.0. Both are breaking releases. For every call that still works, `find` gives the same answer, and the calls that ask for other answers change. The one exception is a router that was given an array as `gex` or `interval`, which [Options](#options) covers. Work down each list. Most of the old calls throw a `TypeError` in version 10, so a run of your tests finds them. The message for a removed flag names the method to call.

## The flags of find, list, and toString

Each flag has a method of its own:

| Version 9 | Version 10 |
|---|---|
| `find(q, true)` | `findExact(q)` |
| `find(q, false, true)` | `collect(q)` |
| `find(q, true, true)` | `collectExact(q)` |
| `findexact(q)` | `findExact(q)` |
| `list(part, true)` | `listExact(part)` |
| `toString(true)` | `toTree()` |
| `toString(f, true)` | `toTree(f)` |
| `inspect()` | `toString()`, or `console.log(router)`, which shows the same text |
| `top()` | nothing gives out the tree: `list()` for the patterns, or `toTree()` to show the tree |

`find` takes a query and nothing else:

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 1 }, 'A').add({ a: 1, b: 1 }, 'AB')

pm.findExact({ a: 1 }) // → 'A'
pm.collect({ a: 1, b: 1 }) // → ['A', 'AB']
pm.find({ a: 1 }, true) // throws TypeError
```

Version 9 read a flag as a condition reads a value, so `1` or `'yes'` set it as `true` did. Version 10 refuses every value that set a flag, so that a call written for a flag fails and gives no other answer. It passes over only `false`, `0`, `''`, `null`, `undefined`, and `NaN`.

`map` passes its callback an index and an array after each element. Version 9 read those as flags, so `queries.map(pm.find)` gave lists. In version 10 it throws. Give `find` to `map` inside a function, and `list` likewise:

<!-- test: after -->
```js
const queries = [{ a: 1 }, { a: 2 }]

queries.map((query) => pm.find(query)) // → ['A', null]
queries.map(pm.find) // throws TypeError
```

`toString()` gives its lines in the order of `list()`. Version 9 sorted the values as text, so it wrote `a=10` before `a=9`. Version 10 writes `a=9` first, so text saved from version 9 can differ from the text of the same router in version 10.

The other methods do not call the router's `find`. A program that replaced `router.find` to change what `findExact` or `collect` gave must change each of them in its own code.

## Adding and clearing a pattern

`add` requires data. To clear a pattern, call `remove`, which answers whether the pattern held data:

<!-- test: skip version 9 code, which throws in version 10 -->
```js
pm.add({ a: 1 }, null)
pm.add({ a: 1 })
```

<!-- test: after -->
```js
pm.remove({ a: 1 }) // → true
pm.remove({ a: 1 }) // → false
```

A key whose value is `undefined` or `null` was left out of a pattern in version 9. Version 10 refuses it, with a `TypeError`. Leave the key out yourself, as in `{ a: 1 }` in place of `{ a: 1, b: undefined }`. A symbol key, which version 9 ignored, is refused too.

`get` and `list`, given a pattern that `add` refuses, gave `null` and `[]` in version 9. They throw a `TypeError` in version 10, as `remove` does. [Handle a pattern that is refused](/how-to/handle-refused-patterns.html) shows how to catch it. A query is never refused.

## JSON

`toJSON()` gave the tree as JSON text. It gives the entries of `list()` in version 10, so `JSON.stringify(router)` writes the patterns and their data, encoded once. To indent the text, pass the indent to `JSON.stringify`:

<!-- test: after -->
```js
JSON.stringify(pm) // → '[{"pattern":{"a":"1","b":"1"},"data":"AB"}]'
JSON.stringify(pm, null, 2).includes('\n  {') // → true
```

To read the entries back, see [Save a router and load it again](/how-to/save-and-load.html). The tree as text is what `toTree()` gives.

## Options

`patrun` checks every option. It throws a `TypeError` for an option it does not know, and for a value of `gex`, `interval`, or `order` of the wrong type. Correct the name or the value:

```js
const patrun = require('patrun')

patrun({ glob: true }) // throws TypeError
patrun({ gex: true }).add({ a: 'x*' }, 'X').find({ a: 'xyz' }) // → 'X'
```

An option whose value is `undefined` or `null` counts as not given.

`gex` and `interval` take an array of keys, to give the matcher to those keys only. Version 9 turned the matcher on at every key for any value that a condition reads as true, so an array did what `true` does. If your program passed an array, pass `true` to keep its answers:

```js
const patrun = require('patrun')

const named = patrun({ gex: ['cmd'] }).add({ name: 'x*' }, 'X')
named.find({ name: 'xyz' }) // → null

const every = patrun({ gex: true }).add({ name: 'x*' }, 'X')
every.find({ name: 'xyz' }) // → 'X'
```

## The customiser

`patrun` takes options or nothing. Given a function, it throws a `TypeError`. Do what the customiser did before `add` or after `find`, in your own code.

A customiser that changed each pattern becomes a change to the pattern before `add`:

```js
const patrun = require('patrun')

const pm = patrun()
const add = (pattern, data) => pm.add({ ...pattern, foo: true }, data)

add({ a: 1 }, 'bar')
pm.find({ a: 1, foo: true }) // → 'bar'
```

A customiser that returned a function for `find` to call becomes a function stored as the data, which you call on what `find` gives:

```js
const patrun = require('patrun')

const pm = patrun()
pm.add({ role: 'admin' }, (query) => `welcome, ${query.name}`)

const query = { role: 'admin', name: 'Aoife' }
pm.find(query)(query) // → 'welcome, Aoife'
```

A customiser that kept several pieces of data for one pattern becomes an array stored as the data, which you change with `get` and `add`. An entry that `list` gives has no `find` member.

## The `Gex` export

The package does not export `Gex`. Require the `gex` package for it:

<!-- test: skip installs from the npm registry -->
```sh
npm install gex
```

<!-- test: skip version 9 code, which throws in version 10 -->
```js
const { Gex } = require('patrun')
```

```js
const { Gex } = require('gex')

Gex('x*').match('xyz') // → true
```

## The types

`Data` defaults to `unknown` in place of `any`, so a router made with no type gives data the compiler makes you check. Give the type of the data, as `patrun<number>()`, to keep the calls typed as they were. The type parameter `Found` is gone from every type, and so are the customiser's types `PatrunCustomizer`, `PatrunFind`, and `PatrunRemove`. The type of the data that `add` takes does not include `null` or `undefined`. The type of a pattern does not allow a value of `null` or `undefined`, or a symbol key. The [types reference](/reference/typescript.html) lists each type.

## In Go

The Go module 0.5.0 has a generic router, errors in place of panics, and data of any type:

| Version 0.4 | Version 0.5 |
|---|---|
| `*patrun.Patrun`, `*patrun.Router` | `*patrun.Router[T]` |
| `patrun.ListEntry`, `patrun.Entry` | `patrun.Entry[T]`, with JSON tags `pattern` and `data` |
| `patrun.New()` | `patrun.New[T]()` |
| `patrun.New(opts)` | `patrun.NewWith[T](opts)`, which returns an error |
| `Add(p, s("A"))`, data a `*string` | `Add(p, "A")`, data a `T`, held by value |
| `Add(p, nil)` to clear | `Remove(p)` |
| `Remove(p)` returns nothing | `Remove(p)` returns `(bool, error)`: whether it cleared data |
| `Add` returns the router | `Add` returns an error |
| `Find` gives a `*string` | `Find` gives a `T`, the zero value when nothing matches |
| `Get` gives `(*string, bool)`, and `nil` and `false` for a nil pattern or an empty key | `Get` gives `(T, bool, error)`, and an error for a nil pattern or an empty key |
| `Collect` gives `[]string` | `Collect` gives `[]T` |
| `List` gives `[]ListEntry`, and no entries for a part with an empty key | `List` gives `([]Entry[T], error)`, and an error for a part with an empty key |
| a panic in `Add` and `Remove` for a pattern they cannot take | an error that `errors.Is` tests |
| `ToJSON()`, the tree as JSON | `json.Marshal(router)`, the entries |
| `json.Marshal(router)` gives `{}` | `json.Marshal(router)` gives the entries, and `json.Unmarshal` reads them |
| `Top()` | nothing gives out the tree: `List(nil)` for the patterns |
| `String()` sorts values as text | `String()` in the order of `List` |
| `Matcher`, `MatchValue`, `GexMatcher`, `IntervalMatcher` | not exported: use the options |

A program in 0.5.0, which panics if `Add` returns an error, since its pattern is fixed in the program and an error is a bug:

```go
pm := patrun.New[string]()

err := pm.Add(map[string]string{"a": "1"}, "A")
if err != nil {
	panic(err)
}

pm.Find(map[string]string{"a": "1"})   // → "A"
pm.Remove(map[string]string{"a": "1"}) // → true
pm.Find(map[string]string{"a": "1"})   // → not found
```

The zero value of `Router[T]` is an empty router, ready to use. To keep shared data, as a `*string` gave, make `T` a pointer type. `Options` has `GexKeys` and `IntervalKeys`, to give a matcher to only some keys. A glob too large to compile is held as an exact value, where `Add` panicked.

## What to watch for

JSON that version 9 wrote with `toJSON()`, or the Go module 0.4 with `ToJSON()`, is the tree, not the entries, and version 10 cannot load it. Build the router from its patterns in version 10, and save it again. The [JavaScript reference](/reference/javascript.html) and the [Go reference](/reference/go.html) state every call of version 10.0.0 and 0.5.0.
