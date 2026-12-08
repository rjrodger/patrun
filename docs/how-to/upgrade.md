---
title: Upgrade patrun
description: Move a program to the next release of patrun, in which a value keeps its type, or from patrun 9 to 10 and from the Go module 0.4 to 0.5, change by change.
order: 6
group: Using it in a program
---
Use this to move a program to a newer release of the npm package or the Go module. Each breaking release has a part of its own. [The next release](#the-next-release-a-value-keeps-its-type), the release after 10.0.0 and 0.5.0, reads every value in its type. [From version 9 to version 10](#from-version-9-to-version-10) covers 10.0.0 and 0.5.0. A program on version 9 or 0.4 works through the older part first, then the newer.

## The next release: a value keeps its type

The next release of the npm package and of the Go module reads each value of a pattern and a query in its type. Version 10 of the npm package read a number or a boolean as the string it converts to, so `{ a: 1 }` and `{ a: '1' }` were one pattern. Version 0.5 of the Go module took strings only. In the next release `{ a: 1 }` and `{ a: '1' }` are two patterns, and `1` matches `1` and `1.0` but not `'1'`. [Why a value keeps its type](/explanation/typed-values.html) gives the reasons.

In JavaScript, no call that worked before throws for this change, apart from one with `NaN` or an infinity. A query that gives a value in another type than the pattern's finds nothing, or a less specific pattern. So the tests that find the change are those that check answers. A Go program does not compile until its maps change, as [Change Go's maps](#change-gos-maps-to-mapstringany) shows. Work down each list.

### Give a query the type of the pattern

A query matches a pattern's value only with a value of the same type. Give the number where the pattern has a number, and the boolean where it has a boolean:

```js
const patrun = require('patrun')

const pm = patrun().add({ size: 1 }, 'ONE').add({ ok: true }, 'OK')

pm.find({ size: 1 }) // → 'ONE'
pm.find({ size: '1' }) // → null
pm.find({ ok: true }) // → 'OK'
pm.find({ ok: 'true' }) // → null
```

A value read from a URL, a form, a header, or a file is a string. Convert it before the query, or write the pattern with the string, so that the two have one type:

<!-- test: after -->
```js
const params = new URLSearchParams('size=1')

pm.find({ size: Number(params.get('size')) }) // → 'ONE'
```

`NaN`, `Infinity`, and `-Infinity` are not values. Version 10 stored them as the strings `'NaN'`, `'Infinity'`, and `'-Infinity'`. In the next release `add`, `get`, `remove`, `list`, and `listExact` throw a `TypeError` for one, and a query passes over the key that has one:

<!-- test: after -->
```js
pm.add({ size: NaN }, 'X') // throws TypeError
pm.find({ size: 1, ok: NaN }) // → 'ONE'
```

### Give an interval a number, and a glob a string

An interval takes numbers only, and a glob strings only. Version 10 read a string of digits as a number for an interval, and a number as its text for a glob. In the next release, the string `'20'` meets no interval, and the number `10` meets no glob:

```js
const patrun = require('patrun')

const pm = patrun({ gex: ['name'], interval: ['size'] })
  .add({ size: '>10' }, 'BIG')
  .add({ name: '1*' }, 'ONE-NAME')

pm.find({ size: 20 }) // → 'BIG'
pm.find({ size: '20' }) // → null
pm.find({ name: '10' }) // → 'ONE-NAME'
pm.find({ name: 10 }) // → null
```

A pattern's interval and glob are still strings, such as `'>10'` and `'1*'`. A number or a boolean in a pattern is an exact value, whatever matchers are on.

### Read typed values from list, matches, and toJSON

`list`, `listExact`, `matches`, and `toJSON` give each value of a pattern in its type: a number as a number, and a boolean as a boolean. Version 10 gave every value as a string. Code that compares a value of an entry's `pattern` with a string, such as `entry.pattern.a === '1'`, compares it with the value in its type:

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 1, b: 'x', c: true }, 'ABC')

pm.list() // → [{ pattern: { a: 1, b: 'x', c: true }, data: 'ABC' }]
JSON.stringify(pm) // → '[{"pattern":{"a":1,"b":"x","c":true},"data":"ABC"}]'
```

JSON that version 10 wrote holds every value as a JSON string. Loaded into the next release, `{"a":"1"}` is the pattern of the string `'1'`, which the number `1` does not find. Convert each value that was a number or a boolean as you add the entries again:

<!-- test: after -->
```js
const saved = '[{"pattern":{"a":"1"},"data":"A"}]'
const loaded = patrun()
for (const e of JSON.parse(saved)) loaded.add({ ...e.pattern, a: Number(e.pattern.a) }, e.data)

loaded.find({ a: 1 }) // → 'A'
```

Only the program knows which of its values are numbers, so the conversion is the program's own. Or build the router again from the program's patterns, and save it again.

In TypeScript, the `pattern` of a `PatrunEntry` is a map of `PatrunValue`s, each a `string`, a `number`, or a `boolean`, where it was a map of strings. Code that uses a value as a `string` narrows its type first.

### The order of list, and the text of toString

The values of a key come by type: the numbers first, in numeric order, then `false` and `true`, then the strings, in the order of their text. Version 10 put the strings of whole numbers first, in numeric order. In the next release a string of digits is a string, so `'10'` comes before `'9'`, after every number. The order of `find`, `collect`, and `matches` does not change.

`toString` writes each value so that its type shows. A number and a boolean are written bare. So is a string, unless its bare text would read as another value. Such a string is written in double quotes: one whose text is `true` or `false`, one whose text is what a number is written as, and one that begins with a double quote. [`.toString`](/reference/javascript.html#tostringformatter) states the rule in full.

```js
const patrun = require('patrun')

const pm = patrun().add({ a: '1' }, 'S').add({ a: 1 }, 'N').add({ a: 'x' }, 'X')

pm.toString() // → 'a=1 -> <N>\na="1" -> <S>\na=x -> <X>'
```

Text saved from `toString` in version 10 can differ from the text of the same router in the next release. In Go, `String` writes the same lines.

### Change Go's maps to `map[string]any`

Every `map[string]string` of the Go API is a `map[string]any` in the next release: a pattern, a query, a part, and `Entry[T].Pattern`. No exported name is removed or renamed, and one is added, the error `ErrValue`:

| Version 0.5 | The next release |
|---|---|
| `Add(map[string]string{"size": "1"}, data)` | `Add(map[string]any{"size": 1}, data)`, or `"1"` to keep a string |
| `Find`, `Collect`, `Matches`, and the others take a `map[string]string` | they take a `map[string]any` |
| `Entry[T].Pattern` is a `map[string]string` | `Entry[T].Pattern` is a `map[string]any`, whose values are `string`, `float64`, and `bool` |
| `UnmarshalJSON` refuses a number or a boolean in a pattern | `UnmarshalJSON` reads each value in its type |
| `String()` writes `size=1` for the string `"1"` | `String()` writes `size="1"` for the string `"1"`, and `size=1` for the number |
| no error for a value | `ErrValue`, for a value that is not a string, a number, or a boolean |

A value is a `string`, a `bool`, or a number, held as a `float64`. A number is of one of Go's built-in integer and floating-point types, apart from `uintptr`: [What patterns and queries hold](/reference/values.html#in-go) lists them. A string that held a number, formatted with `strconv`, can now be the number itself. Change it in the pattern and in every query that is to match it, or keep both strings. A value of a named type, such as `type Code string`, is not a value: convert it, as `string(code)`.

```go
pm := patrun.New[string]()
err := pm.Add(map[string]any{"size": 1, "name": "x"}, "X")
if err != nil {
	panic(err)
}

pm.Find(map[string]any{"size": 1, "name": "x"})   // → "X"
pm.Find(map[string]any{"size": "1", "name": "x"}) // → not found
pm.List(nil)                                      // → [{"pattern":{"name":"x","size":1},"data":"X"}]

type Code string

err = pm.Add(map[string]any{"code": Code("c")}, "C")
errors.Is(err, patrun.ErrValue) // → true
```

Every number in a pattern that `List`, `ListExact`, or `Matches` gives is a `float64`, whatever type of number was added. Code that read a value of `Entry[T].Pattern` as a `string` asserts its type, as `e.Pattern["size"].(float64)`.

JSON that version 0.5 wrote holds every value as a JSON string, and `UnmarshalJSON` reads each as a string. So a router loaded from it holds the patterns that version 0.5 held, and a query finds one with the string, not the number. To hold a number, add the entry again with the value converted, as [the JavaScript above](#read-typed-values-from-list-matches-and-tojson) does, and save the router again.

### What to check after the upgrade

A pattern and a query that both give a value as a string still match as they did, with one exception: an interval. A pattern writes an interval as a string, such as `'>10'`, and the interval takes numbers only. So a query that met an interval with a string of digits no longer meets it. Every query of version 0.5 of the Go module gave strings, so each one that met an interval changes.

The other change is where one side gives a number or a boolean and the other a string. Find each query built from text, such as a URL, a form, a header, or a file, and convert its values to the types of the patterns. What each port takes is stated in [What patterns and queries hold](/reference/values.html).

## From version 9 to version 10

Version 10.0.0 of the npm package and 0.5.0 of the Go module are breaking releases. For every call that still works, `find` gives the same answer, and the calls that ask for other answers change. The one exception is a router that was given an array as `gex` or `interval`, which [Options](#options) covers. Work down each list. Most of the old calls throw a `TypeError` in version 10, so a run of your tests finds them. The message for a removed flag names the method to call.

### The flags of find, list, and toString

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

### Adding and clearing a pattern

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

### JSON

`toJSON()` gave the tree as JSON text. It gives the entries of `list()` in version 10, so `JSON.stringify(router)` writes the patterns and their data, encoded once. To indent the text, pass the indent to `JSON.stringify`:

<!-- test: after -->
```js
JSON.stringify(pm) // → '[{"pattern":{"a":1,"b":1},"data":"AB"}]'
JSON.stringify(pm, null, 2).includes('\n  {') // → true
```

To read the entries back, see [Save a router and load it again](/how-to/save-and-load.html). The tree as text is what `toTree()` gives.

### Options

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

### The customiser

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

### The `Gex` export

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

### The types

`Data` defaults to `unknown` in place of `any`, so a router made with no type gives data the compiler makes you check. Give the type of the data, as `patrun<number>()`, to keep the calls typed as they were. The type parameter `Found` is gone from every type, and so are the customiser's types `PatrunCustomizer`, `PatrunFind`, and `PatrunRemove`. The type of the data that `add` takes does not include `null` or `undefined`. The type of a pattern does not allow a value of `null` or `undefined`, or a symbol key. The [types reference](/reference/typescript.html) lists each type.

### In Go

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

A program for 0.5.0, written with the maps that [the next release](#the-next-release-a-value-keeps-its-type) takes. It panics if `Add` returns an error, since its pattern is fixed in the program and an error is a bug:

```go
pm := patrun.New[string]()

err := pm.Add(map[string]any{"a": 1}, "A")
if err != nil {
	panic(err)
}

pm.Find(map[string]any{"a": 1})   // → "A"
pm.Remove(map[string]any{"a": 1}) // → true
pm.Find(map[string]any{"a": 1})   // → not found
```

The zero value of `Router[T]` is an empty router, ready to use. To keep shared data, as a `*string` gave, make `T` a pointer type. `Options` has `GexKeys` and `IntervalKeys`, to give a matcher to only some keys. A glob too large to compile is held as an exact value, where `Add` panicked.

### What to watch for

JSON that version 9 wrote with `toJSON()`, or the Go module 0.4 with `ToJSON()`, is the tree, not the entries, and version 10 cannot load it. Build the router from its patterns in version 10, and save it again. The [JavaScript reference](/reference/javascript.html) and the [Go reference](/reference/go.html) state every call as it is now, with the change of [the next release](#the-next-release-a-value-keeps-its-type).
