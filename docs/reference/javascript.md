---
title: JavaScript API
description: The patrun function, its options, and every method of a router, in JavaScript.
order: 3
---
The package exports one function, `patrun`, which makes a router, and nothing else: the glob library it uses inside is not exported. Load it with `require('patrun')`, or `import patrun from 'patrun'`. The types are in [TypeScript types](/reference/typescript.html).

## `patrun(options?)`

Makes a router. The function is also exported by name as `Patrun`, and both can be called with `new` or without it.

`options` is omitted, `null`, `undefined`, or a map of options. Every option is checked, and `patrun` throws a `TypeError` for anything else. The options are:

| Option | Value | Does |
|---|---|---|
| `gex` | `true`, `false`, or an array of keys | Turns on the glob matcher: at every key with `true`, or at the keys the array names. |
| `interval` | `true`, `false`, or an array of keys | Turns on the interval matcher: at every key with `true`, or at the keys the array names. |
| `order` | an array of keys | Names the keys that come first in the router's key order, in the order given. |

An array of keys holds strings that are not empty, none of them twice. An empty array names no key, so `gex: []` turns the glob matcher on at no key. An option whose value is `null` or `undefined` is not given, and has its default: no matcher, and no keys named first. Every other key comes after the keys of `order`, in the order of its text. The matchers, the keys they work at, and the key order are stated in [How a match is chosen](/reference/matching.html#matchers-and-their-keys).

`patrun` throws a `TypeError`:

- for an option it does not know, with the option's name in the message;
- for a value of `gex`, `interval`, or `order` that is not one of the values above, or an array that names a key twice or names the empty string;
- for a function, which is not a map of options, with a message that says the customiser of earlier versions was removed;
- for anything that is not a map, `null`, or `undefined`.

```js
const { Patrun } = require('patrun')

const pm = Patrun({ gex: ['name'], order: ['name'] })

pm instanceof Patrun // → true
Patrun({ gexx: true }) // throws TypeError
Patrun({ gex: ['name', 'name'] }) // throws TypeError
Patrun({ order: 'name' }) // throws TypeError
Patrun(() => {}) // throws TypeError
Patrun({ gex: null, order: undefined }).add({ a: 'x*' }, 'X').find({ a: 'xy' }) // → null
```

`router instanceof Patrun` is `true` for every router, and so is `router instanceof patrun`, since the default export is the same function. A method works when it is taken off its router: `queries.map(router.collect)` collects for each query. Each method calls the router's own code, so replacing `router.find` on a router changes no other method.

## `.add(pattern, data)`

Stores `data` under `pattern`, and returns the router. Adding a pattern again replaces its data.

`pattern` is a map whose keys are strings that are not empty and whose values are strings, finite numbers, or booleans. Each value keeps its type, so `{ a: 1 }` and `{ a: '1' }` are two patterns. For any other pattern `add` throws a `TypeError` and changes nothing: see [What patterns and queries hold](/reference/values.html).

`data` is required. It may be anything but `null` and `undefined`. With `data` left out, or `null` or `undefined`, `add` throws a `TypeError` whose message names `remove`, and changes nothing. To clear a pattern, call `remove`.

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 1 }, 'A')

pm.add({ a: 2 }) // throws TypeError
pm.add({ a: 2 }, null) // throws TypeError
pm.add({ a: 2, b: undefined }, 'X') // throws TypeError
pm.add({ a: NaN }, 'X') // throws TypeError
pm.add({ a: '1' }, 'TEXT')
pm.list().length // → 2
```

## `.find(query)`

Gives the data of the pattern that best matches `query`, or `null` if none matches. The best match is the first in the [order of the matches](/reference/matching.html#the-order-of-the-matches). Keys of `query` that no pattern has are ignored.

`find` takes a query and nothing else. It throws a `TypeError` if its second or its third argument is anything but `false`, `0`, `''`, `null`, `undefined`, or `NaN`. The message names `findExact` and `collect`, which are the methods to call. The [upgrade guide](/how-to/upgrade.html#the-flags-of-find-list-and-tostring) says why.

`map` passes its callback an index and an array after each element, so `queries.map(router.find)` throws. Give `find` to `map` inside a function, as the example does.

`find` never throws for a query. What is not a map gives `null`, and a key whose value `add` would refuse is ignored. A query's value matches a pattern's exact value only when the two have the same type, so `{ a: '1' }` does not match the pattern `{ a: 1 }`.

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 1 }, 'A').add({ a: 1, b: 2 }, 'AB')

pm.find({ a: 1, b: 2 }) // → 'AB'
pm.find({ a: 1, b: null }) // → 'A'
pm.find({ a: '1' }) // → null
pm.find({ a: 1, b: 2 }, true) // throws TypeError
const queries = [{ a: 1 }, { a: 2 }]
queries.map((query) => pm.find(query)) // → ['A', null]
queries.map(pm.find) // throws TypeError
```

## `.findExact(query)`

As `find`, taking only a pattern that has every key `query` has a value for. Gives `null` if none matches.

## `.collect(query)`

Gives an array of the data of every pattern that matches `query`, empty if none does. The array is in the [order of a list](/reference/matching.html#the-order-of-a-list), which is not the order in which `find` chooses. For that order, see `matches`.

## `.collectExact(query)`

Gives an array of the data of every pattern that matches `query` and has every key it has a value for, empty if none does. The array is in the order in which `find` would choose them.

## `.matches(query)`

Gives an array of `{ pattern, data }`, one entry for each pattern that matches `query`, empty if none does. The entries are those whose data `collect` gives, in the [order of `matches`](/reference/matching.html#the-order-of-matches): the most specific first. So the first entry's data is what `find` gives, whenever anything matches.

Each entry is a fresh object, and its `pattern` has each value in its type, as `list` gives them.

```js
const patrun = require('patrun')

const pm = patrun().add({}, 'ROOT').add({ a: 1 }, 'A').add({ b: 2 }, 'B')

pm.collect({ a: 1, b: 2 }) // → ['ROOT', 'A', 'B']
pm.matches({ a: 1, b: 2 }).map((entry) => entry.data) // → ['A', 'B', 'ROOT']
pm.matches({ a: 1 }) // → [{ pattern: { a: 1 }, data: 'A' }, { pattern: {}, data: 'ROOT' }]
```

## `.get(pattern)`

Gives the data stored at exactly `pattern`, or `null` if it holds none. The data is given as it was added. At a key where a matcher works, a glob is had as itself and an interval by any of its spellings. The star is had as itself at every key.

`get` throws a `TypeError` for a pattern `add` would refuse.

## `.remove(pattern)`

Clears the data stored at exactly `pattern`. Gives `true` if the pattern held data, and `false` if it held none. A pattern is had as `get` has it.

`remove` also takes out of the router's tree every node that holds no data and leads to none. After a pattern is added and removed, the router is as if the pattern had never been added: `toTree` gives the same text, and every method gives the same answers. There is one exception. An interval is one value however it is written, and its node keeps the spelling it was last added with. If the removed pattern shares that node with a pattern that stays, the node keeps the removed pattern's spelling.

`remove` throws a `TypeError` for a pattern `add` would refuse, and changes nothing.

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 1 }, 'A')
const before = pm.toTree()

pm.add({ a: 1, b: 2 }, 'AB')
pm.remove({ a: 1, b: 2 }) // → true
pm.remove({ a: 1, b: 2 }) // → false
pm.toTree() === before // → true
pm.remove({ a: null }) // throws TypeError
```

Here the interval `[1,2]` is added again as `1..2` by a longer pattern, and keeps that spelling once the longer pattern is removed:

```js
const patrun = require('patrun')

const pm = patrun({ interval: true }).add({ a: '[1,2]' }, 'X')

pm.add({ a: '1..2', b: 1 }, 'Y')
pm.remove({ a: '1..2', b: 1 }) // → true
pm.toString() // → 'a~1..2 -> <X>'
```

## `.list(part?)`

Gives an array of `{ pattern, data }`, one entry for each pattern that has every pair of the partial pattern `part`. With no `part`, or `null` or `undefined`, lists every pattern. A value of `part` is had exactly, or is `'*'` for any value. Each entry is a fresh object, and its `pattern` has each value in its type: a string as a string, a number as a number, and a boolean as a boolean. The order is the [order of a list](/reference/matching.html#the-order-of-a-list).

`list` throws a `TypeError` for a `part` that `add` would refuse as a pattern. It also throws a `TypeError`, whose message names `listExact`, if its second argument is anything but `false`, `0`, `''`, `null`, `undefined`, or `NaN`. So `list` too is given to `map` inside a function.

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 1 }, 'A').add({ a: 1, b: 2 }, 'AB')

pm.list({ a: 1 }) // → [{ pattern: { a: 1 }, data: 'A' }, { pattern: { a: 1, b: 2 }, data: 'AB' }]
pm.list({ b: '*' }) // → [{ pattern: { a: 1, b: 2 }, data: 'AB' }]
pm.list({ a: '1' }) // → []
pm.list({ a: 1 }, true) // throws TypeError
```

## `.listExact(part?)`

As `list`, giving only the patterns that have no keys other than those of `part`. With no `part`, it is `listExact({})`, which gives the entry of the empty pattern, if that holds data.

```js
const patrun = require('patrun')

const pm = patrun().add({}, 'ROOT').add({ a: 1 }, 'A').add({ a: 1, b: 2 }, 'AB')

pm.listExact({ a: 1 }) // → [{ pattern: { a: 1 }, data: 'A' }]
pm.listExact() // → [{ pattern: {}, data: 'ROOT' }]
```

## `.toString(formatter?)`

Gives the patterns and their data as text, one line for each pattern, in the [order of a list](/reference/matching.html#the-order-of-a-list). A line is the pattern's pairs, in the router's key order and separated by `, `, then ` -> `, then the data. A pair is `key=value`, or `key~value` where a matcher reads the value as a glob or an interval. The star is `key=*`.

The value is written so that its type shows:

| Value | Written as | For example |
|---|---|---|
| a number | as `String(number)` writes it | `a=1`, `a=1.5`, `a=-3`, `a=1e+21` |
| a boolean | `true` or `false` | `a=true` |
| a string that reads as a number or a boolean, or that begins with a double quote | its text in double quotes | `a="1"`, `a="true"`, `a=""x"` |
| any other string | its text | `a=x`, `a=1.0`, `a=01`, `a=Infinity` |

A string reads as a number when it is exactly what `String` writes for some finite number, and as a boolean when it is `true` or `false`. `'1.0'`, `'01'`, `'-0'`, `'NaN'`, and `'Infinity'` are written bare, because `String` writes no finite number so. Nothing in a string is escaped. So a value written with a double quote first is always a string in double quotes, and its text is what lies between the first character and the last. Two values that differ are never written alike.

A glob or an interval, after the `~`, is written as it is, whatever it begins with. The empty pattern has no pairs, so its line starts with the space before `->`.

`formatter(data)` gives the text of each piece of data. Without one, the text of the data is written in angle brackets. The default never throws: data that has no text, such as a symbol or an object with no prototype, is still written.

`toString` throws a `TypeError`, whose message names `toTree`, if its first argument is `true`, or if its second is anything but `false`, `0`, `''`, `null`, `undefined`, or `NaN`.

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 10 }, 'TEN').add({ a: 9 }, 'NINE')

pm.toString() // → 'a=9 -> <NINE>\na=10 -> <TEN>'
patrun().add({ a: '1' }, 'S').add({ a: 1 }, 'N').add({ a: true }, 'T').toString() // → 'a=1 -> <N>\na=true -> <T>\na="1" -> <S>'
patrun({ gex: true }).add({}, 'R').add({ a: 'x*' }, 'G').add({ a: '*' }, 'S').toString() // → ' -> <R>\na~x* -> <G>\na=* -> <S>'
pm.toString((data) => data.toLowerCase()) // → 'a=9 -> nine\na=10 -> ten'
pm.toString(true) // throws TypeError
```

## `.toTree(formatter?)`

Gives the router's tree as text, for a person to read. It shows each key of the tree with its values below it, indented: the exact values, then the globs and intervals, then the star. A value is written as `toString` writes it, so that its type shows. It shows the data at the node where a pattern's keys run out, and the skip paths, which pass over a key. The layout of the text is not part of the API. `formatter` is as for `toString`. The text has a level for each pair of a pattern, so for a pattern of many thousands of pairs it is very large, and `toTree` can throw a `RangeError`. `toString` and `list` have no such limit.

How the tree is built is in [How the tree finds a match](/explanation/the-tree.html).

## `.toJSON()`

Gives what `list()` gives: an array of `{ pattern, data }` for every pattern, each value of a pattern in its type. Its arguments are ignored. So `JSON.stringify(router)` gives the entries as JSON, and so does `JSON.stringify` of an object that holds a router, as `{ r: router }`.

A router is made again from the entries by adding each one:

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 1 }, 'A').add({ a: 1, b: 2 }, 'AB')
const text = JSON.stringify(pm)

text // → '[{"pattern":{"a":1},"data":"A"},{"pattern":{"a":1,"b":2},"data":"AB"}]'

const copy = patrun()
for (const entry of JSON.parse(text)) copy.add(entry.pattern, entry.data)

copy.find({ a: 1, b: 2 }) // → 'AB'
```

The new router takes no options from the text: give it the options of the first.

## `console.log(router)`

A router has a method under `Symbol.for('nodejs.util.inspect.custom')`, which gives what `toString()` gives. So `console.log(router)` and `util.inspect(router)` show the router's patterns, one line for each.

```js
const patrun = require('patrun')
const util = require('node:util')

const pm = patrun().add({ a: 1 }, 'A')

util.inspect(pm) // → 'a=1 -> <A>'
```

## Errors

Every error the package throws is a `TypeError`. A method's message is `patrun: <method>: <what is wrong>, not <what it got>`, as in `patrun: add: the data must be given (use remove to clear a pattern), not undefined`. The messages of `patrun` itself name no method, as in `patrun: the options are gex, interval and order, not "gexx"`.
