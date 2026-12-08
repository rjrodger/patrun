---
title: Print what a router holds
description: Print a router's patterns and data with toString or console.log, or the tree it keeps them in, to debug it or compare two routers.
order: 4
group: Managing patterns
---
Use this to see what a router holds while debugging, or to check that two routers hold the same patterns. `toString` gives one line for each pattern, with its data:

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 1 }, 'A').add({ a: 1, b: 1 }, 'AB')

pm.toString() // → 'a=1 -> <A>\na=1, b=1 -> <AB>'
pm.toString((data) => data.toLowerCase()) // → 'a=1 -> a\na=1, b=1 -> ab'
```

A function given to `toString` formats the data. A pair is written `key=value`, or `key~value` where a glob or an interval reads the value, and the star is `key=*`:

```js
const patrun = require('patrun')

const pm = patrun({ gex: true })
  .add({ cmd: 'list' }, 'LIST')
  .add({ cmd: 'l*' }, 'L-GLOB')
  .add({ cmd: '*' }, 'ANY')

pm.toString() // → 'cmd=list -> <LIST>\ncmd~l* -> <L-GLOB>\ncmd=* -> <ANY>'
```

A value is written so that its type shows. A number and a boolean are written bare. A string is written as its text, in double quotes where the bare text would read as a number or a boolean:

```js
const patrun = require('patrun')

const typed = patrun()
  .add({ a: 1 }, 'NUMBER')
  .add({ a: '1' }, 'STRING')
  .add({ a: true }, 'BOOLEAN')
  .add({ a: 'true' }, 'TEXT')
  .add({ a: 'x' }, 'X')

typed.toString() // → 'a=1 -> <NUMBER>\na=true -> <BOOLEAN>\na="1" -> <STRING>\na="true" -> <TEXT>\na=x -> <X>'
```

So `a=1` is the number and `a="1"` the string. A string such as `'1.0'` or `'01'` is written bare, as `a=1.0`, because no number is written so. A string that begins with a double quote is written in double quotes too, so that it does not read as a string in quotes: the three characters `"1"` are written `a=""1""`. The [JavaScript reference](/reference/javascript.html#tostringformatter) states the rule in full.

The lines come in the order that `list` gives the patterns, so the numbers come first, in the order of their value, not of their text:

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 10 }, 'TEN').add({ a: 9 }, 'NINE')

pm.toString() // → 'a=9 -> <NINE>\na=10 -> <TEN>'
```

A router gives `util.inspect` the text of `toString`, so `console.log(router)` prints the same lines:

<!-- test: after -->
```js
const util = require('node:util')

util.inspect(pm) // → 'a=9 -> <NINE>\na=10 -> <TEN>'
console.log(pm)
```

## Print the tree

`toTree` prints the tree the router keeps its patterns in, one key or value to a line, indented by depth. It takes a function to format the data, as `toString` does:

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 1 }, 'A').add({ a: 1, b: 1 }, 'AB')

pm.toTree() // → '\na:\n 1 -> <A>\n  b:\n   1 -> <AB>'
```

The [JavaScript reference](/reference/javascript.html#totreeformatter) states the text of `toTree`. How a router uses the tree is in [How the tree finds a match](/explanation/the-tree.html).

## In Go

`String` gives the same lines as `toString`, and `fmt.Println(router)` prints them:

```go
pm := patrun.New[string]()
err := errors.Join(
	pm.Add(map[string]any{"a": 1}, "A"),
	pm.Add(map[string]any{"a": 1, "b": "1"}, "AB"),
)
if err != nil {
	panic(err)
}

pm.String() == "a=1 -> <A>\na=1, b=\"1\" -> <AB>" // → true
fmt.Sprint(pm) == pm.String()                     // → true
```

`String` writes each value as `toString` does, so the number `1` is `a=1` and the string `"1"` is `b="1"`. It writes data of any type as `fmt.Sprint` writes it, inside `<` and `>`. The empty pattern's line starts with a space, since it has no pairs:

<!-- test: after -->
```go
counts := patrun.New[int]()
err = errors.Join(
	counts.Add(map[string]any{}, 0),
	counts.Add(map[string]any{"a": 1}, 7),
)
if err != nil {
	panic(err)
}

counts.String() == " -> <0>\na=1 -> <7>" // → true
```

The Go module has no `toTree`, and gives no text of the tree.

## What to watch for

The text depends only on the patterns and their data, not on the order of adding, so two routers that hold the same are the same text. An interval written in more than one way, such as `[10,20]` and `10..20`, is one pattern, and shows as it was last written.

The text is for reading, not for loading back. To save what a router holds and build it again, see [Save a router and load it again](/how-to/save-and-load.html).
