---
title: Save a router and load it again
description: Write a router's patterns and data as JSON, and build a router again from that JSON, in JavaScript and in Go.
order: 5
group: Managing patterns
---
Use this to keep a router's patterns in a file or send them to another process. `JSON.stringify` writes a router as the entries that `list` gives, each a `pattern` and its `data`:

```js
const patrun = require('patrun')

const pm = patrun({ gex: true })
  .add({ a: 1 }, 'A')
  .add({ a: 1, b: 'x*' }, 'AX')

const text = JSON.stringify(pm)
text // → '[{"pattern":{"a":1},"data":"A"},{"pattern":{"a":1,"b":"x*"},"data":"AX"}]'
```

`JSON.stringify` calls the router's `toJSON`, which gives the same array as `list()`. Each value of a pattern is written in its type, so the number `1` is the JSON number `1`, and the string `'1'` would be `"1"`. A boolean is `true` or `false`. A router inside another value is written the same way, so `JSON.stringify({ routes: pm })` gives the entries under `routes`.

To load the router again, make a router with the same options, and add each entry to it:

<!-- test: after -->
```js
const loaded = patrun({ gex: true })
for (const e of JSON.parse(text)) loaded.add(e.pattern, e.data)

loaded.find({ a: 1, b: 'xyz' }) // → 'AX'
loaded.toString() === pm.toString() // → true
```

`JSON.parse` gives each value back in its type, so the loaded router holds the number `1`, as the first did, and a query must give the number:

<!-- test: after -->
```js
loaded.find({ a: '1', b: 'xyz' }) // → null
```

The options are not part of the JSON. A router made without `gex` takes `x*` as an exact value, so the same entries answer the same query in another way:

<!-- test: after -->
```js
const plain = patrun()
for (const e of JSON.parse(text)) plain.add(e.pattern, e.data)

plain.find({ a: 1, b: 'xyz' }) // → 'A'
```

## In Go

`json.Marshal` writes a router as the same array of entries, in the order of `List`, and `json.Unmarshal` reads it into a router. The options and patterns are fixed in the program, so an error from `NewWith` or `Add` is a bug, and the example panics on one:

```go
opts := patrun.Options{Gex: true}
pm, err := patrun.NewWith[string](opts)
if err != nil {
	panic(err)
}
err = errors.Join(
	pm.Add(map[string]any{"a": 1}, "A"),
	pm.Add(map[string]any{"a": 1, "b": "x*"}, "AX"),
)
if err != nil {
	panic(err)
}

text, err := json.Marshal(pm)
err          // → <nil>
string(text) // → [{"pattern":{"a":1},"data":"A"},{"pattern":{"a":1,"b":"x*"},"data":"AX"}]

loaded, err := patrun.NewWith[string](opts)
if err != nil {
	panic(err)
}

json.Unmarshal(text, loaded)                    // → <nil>
loaded.Find(map[string]any{"a": 1, "b": "xyz"}) // → "AX"
```

`UnmarshalJSON` replaces the patterns the router holds with the entries it reads, and keeps the router's options. If it returns an error, the router is as it was:

<!-- test: after -->
```go
bad := []byte(`[{"pattern":{"":1},"data":"E"}]`)
errors.Is(json.Unmarshal(bad, loaded), patrun.ErrEmptyKey) // → true
loaded.Find(map[string]any{"a": 1, "b": "xyz"})            // → "AX"
```

`UnmarshalJSON` reads the text by these rules:

- The JSON `null` changes nothing.
- An entry whose pattern is missing or `null` is refused with `ErrNilPattern`, and a key that is the empty string with `ErrEmptyKey`.
- An entry with no `data` member is refused with `ErrNoData`. The data `null` is read as the zero value of `T`.
- A value of a pattern is read in its type: a JSON string as a `string`, a number as a `float64`, and `true` and `false` as a `bool`. A number with more digits than a `float64` holds is read as the nearest `float64`, as `JSON.parse` reads it. A `null`, an array, an object, or a number too large for a `float64` is refused with `ErrValue`.
- Text that is not an array of entries is refused with the error of `encoding/json`, wrapped with the name of the method.

## What to watch for

The data must be something JSON can hold. A function, a `Map`, or a class instance does not come back as it went in. In Go, the type of the data must be one that `encoding/json` reads and writes.

In Go, give `json.Marshal` the pointer to the router, as `New` and `NewWith` return it. A `Router[T]` value that is not addressable is written as `{}`, with no error. `go vet` reports such a call. [The Go reference](/reference/go.html#json) shows both.

The two ports write the same entries, with each value in its type, and either can read what the other writes. One entry does not cross: Go writes data that is a `nil` pointer, map, or slice as `null`, and JavaScript's `add` refuses `null`. The bytes can differ: `encoding/json` writes `<`, `>`, and `&` inside a string as `\u003c`, `\u003e`, and `\u0026`, so a pattern with the interval `>5` is written as `\u003e5` in Go. Both mean the same string. The keys of a pattern can also come in another order, which changes nothing.

In Go, keep the text of a pattern valid UTF-8 if the router is to be saved. `encoding/json` writes U+FFFD in place of each byte that is not, so such a pattern does not come back as it was.

JSON that version 10 of the npm package wrote, or version 0.5 of the Go module, holds every value as a JSON string. A router loaded from it holds strings, so the number `1` in a query does not find the pattern of the string `'1'`. [Upgrade patrun](/how-to/upgrade.html#read-typed-values-from-list-matches-and-tojson) shows how to convert the values.

In JavaScript, `add` throws on the first entry it refuses, and the entries added before it stay in the router. Load into a new router, and use it only when every entry is in. [Handle a pattern that is refused](/how-to/handle-refused-patterns.html) says what `add` refuses.
