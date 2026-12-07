---
title: Match values with glob expressions
description: Turn on the gex option to let a pattern value use * and ? to match many values.
order: 2
group: Matching values
---
Use this when a pattern should match a family of values, such as every command that starts with `l`. With the `gex` option set to `true`, a pattern value that has a `*` or a `?` in it is a glob at every key: `*` stands for any run of characters and `?` for any one.

```js
const patrun = require('patrun')

const pm = patrun({ gex: true })
  .add({ a: 10 }, 'A')
  .add({ a: '1*' }, 'AA')
  .add({ a: '*' }, 'AAA')
  .add({ b: 1, c: 'x*y' }, 'BC')

pm.find({ a: 10 }) // → 'A'  exact
pm.find({ a: 12 }) // → 'AA'  glob
pm.find({ a: 2 }) // → 'AAA'  star
pm.find({ b: 1, c: 'xhy' }) // → 'BC'  exact and glob
```

A `*` on its own is not a glob. It is the star of [Match any value of a key](/how-to/require-a-key.html), the same with or without the option.

When two globs for the same key both match, the narrower one wins, whichever was added first:

```js
const patrun = require('patrun')

const pm = patrun({ gex: true })
  .add({ a: 'a*' }, 'STARTS-A')
  .add({ a: 'ab*' }, 'STARTS-AB')
  .add({ a: 'a?' }, 'A-AND-ONE')
  .add({ a: '*a*' }, 'HAS-A')

pm.find({ a: 'abc' }) // → 'STARTS-AB'  two fixed characters
pm.find({ a: 'ax' }) // → 'A-AND-ONE'  a? before a*
pm.find({ a: 'axy' }) // → 'STARTS-A'  a* before *a*
pm.find({ a: 'xa' }) // → 'HAS-A'
```

## Globs at some keys only

To keep globs to some keys, give `gex` a list of them. At any other key, a value such as `l*` is an exact value, which only `l*` itself matches:

```js
const patrun = require('patrun')

const pm = patrun({ gex: ['cmd'] })
  .add({ cmd: 'l*' }, 'L-CMD')
  .add({ note: 'l*' }, 'L-NOTE')

pm.find({ cmd: 'load' }) // → 'L-CMD'  a glob at cmd
pm.find({ note: 'load' }) // → null  l* is exact at note
pm.find({ note: 'l*' }) // → 'L-NOTE'
```

The list names each key once, and none is the empty string. An empty list puts globs at no key.

## In Go

Set `Options.Gex` for globs at every key:

```go
pm, err := patrun.NewWith[string](patrun.Options{Gex: true})
if err != nil {
	panic(err)
}
err = errors.Join(
	pm.Add(map[string]string{"a": "10"}, "A"),
	pm.Add(map[string]string{"a": "1*"}, "AA"),
	pm.Add(map[string]string{"a": "*"}, "AAA"),
)
if err != nil {
	panic(err)
}

pm.Find(map[string]string{"a": "10"}) // → "A"
pm.Find(map[string]string{"a": "12"}) // → "AA"
pm.Find(map[string]string{"a": "2"})  // → "AAA"
```

Set `Options.GexKeys` for globs at those keys only:

```go
pm, err := patrun.NewWith[string](patrun.Options{GexKeys: []string{"cmd"}})
if err != nil {
	panic(err)
}
err = errors.Join(
	pm.Add(map[string]string{"cmd": "l*"}, "L-CMD"),
	pm.Add(map[string]string{"note": "l*"}, "L-NOTE"),
)
if err != nil {
	panic(err)
}

pm.Find(map[string]string{"cmd": "load"})  // → "L-CMD"
pm.Find(map[string]string{"note": "load"}) // → not found
```

`GexKeys`, if not empty, keeps globs to its keys whatever `Gex` is. `NewWith` returns an error if `GexKeys` names a key twice or names the empty string:

```go
_, err := patrun.NewWith[string](patrun.Options{GexKeys: []string{"cmd", "cmd"}})
errors.Is(err, patrun.ErrRepeatedOptionKey) // → true
```

In Go, a glob must be valid UTF-8 to be compiled. A value with `*` or `?` that is not valid UTF-8, or that is too large to compile, is an exact value.

## What to watch for

An exact value beats a glob, and a glob beats the star. To write a literal `*` or `?` in a glob, double it: `**` is a star itself and `*?` a question mark itself. The order of two globs is in [How a match is chosen](/reference/matching.html#globs), and what a list of keys changes is in [Matchers and their keys](/reference/matching.html#matchers-and-their-keys). With a list of keys, the same holds for `get`, `remove`, and `list`: at a key not in the list, `l*` is asked for as an exact value. The globs are those of the [gex](https://github.com/rjrodger/gex) library.
