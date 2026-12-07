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

A function given to `toString` formats the data. The lines come in the order that `list` gives the patterns, so a number comes in the order of its value, not of its text:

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

How a router uses the tree is in [How the tree finds a match](/explanation/the-tree.html).

## In Go

`String` gives the same lines as `toString`, and `fmt.Println(router)` prints them:

```go
pm := patrun.New[string]()
err := errors.Join(
	pm.Add(map[string]string{"a": "1"}, "A"),
	pm.Add(map[string]string{"a": "1", "b": "1"}, "AB"),
)
if err != nil {
	panic(err)
}

pm.String() == "a=1 -> <A>\na=1, b=1 -> <AB>" // → true
fmt.Sprint(pm) == pm.String()                 // → true
```

The Go module has no `toTree`, and gives no text of the tree.

## What to watch for

The text depends only on the patterns and their data, not on the order of adding, so two routers that hold the same are the same text. An interval written in more than one way shows as it was last written.

The text is for reading, not for loading back. To save what a router holds and build it again, see [Save a router and load it again](/how-to/save-and-load.html).
