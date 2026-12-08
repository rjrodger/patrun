---
title: Match numbers by interval
description: Turn on the interval option to let a pattern value match a range of numbers, such as >10 or [10,20].
order: 3
group: Matching values
---
Use this when a pattern should match a range of numbers, such as an amount over a threshold. With the `interval` option set to `true`, a pattern value written with an operator or as a range is an interval at every key, and a query's value matches it when the value is a number in it. The query must give a number: a string never meets an interval, even a string of digits.

```js
const patrun = require('patrun')

const pm = patrun({ interval: true })
  .add({ x: '<10' }, 'low')
  .add({ x: '[10,20]' }, 'mid')
  .add({ x: '>20' }, 'high')

pm.find({ x: 5 }) // → 'low'
pm.find({ x: 15 }) // → 'mid'
pm.find({ x: 42 }) // → 'high'
pm.find({ x: '42' }) // → null  a string, not a number
```

The forms an interval takes are in [How a match is chosen](/reference/matching.html#intervals): `>10`, `<=10`, `=10`, `[10,20]`, `(10,20)`, `10..20`, `>=10&<20`, and `<10||>20`, among them.

When two intervals for the same key both match, the narrower one wins, whichever was added first:

```js
const patrun = require('patrun')

const pm = patrun({ interval: true })
  .add({ x: '>10' }, 'OVER-10')
  .add({ x: '[10,20]' }, 'TEN-TO-TWENTY')
  .add({ x: '[14,16]' }, 'AROUND-15')
  .add({ x: '=15' }, 'FIFTEEN')

pm.find({ x: 15 }) // → 'FIFTEEN'
pm.find({ x: 16 }) // → 'AROUND-15'
pm.find({ x: 18 }) // → 'TEN-TO-TWENTY'
pm.find({ x: 30 }) // → 'OVER-10'
```

## Intervals at some keys only

To keep intervals to some keys, give `interval` a list of them. At any other key, a value such as `[1,2]` is an exact value, which only `[1,2]` itself matches:

```js
const patrun = require('patrun')

const pm = patrun({ interval: ['amount'] })
  .add({ amount: '>100' }, 'LARGE')
  .add({ code: '[1,2]' }, 'CODE')

pm.find({ amount: 150 }) // → 'LARGE'  an interval at amount
pm.find({ code: 1 }) // → null  [1,2] is exact at code
pm.find({ code: '[1,2]' }) // → 'CODE'
```

The list names each key once, and none is the empty string. An empty list puts intervals at no key.

## In Go

Set `Options.Interval` for intervals at every key. A Go query gives a number to meet an interval, as an `int`, a `float64`, or another of [the Go types that are numbers](/reference/values.html#in-go):

```go
pm, err := patrun.NewWith[string](patrun.Options{Interval: true})
if err != nil {
	panic(err)
}
err = errors.Join(
	pm.Add(map[string]any{"x": "<10"}, "low"),
	pm.Add(map[string]any{"x": "[10,20]"}, "mid"),
	pm.Add(map[string]any{"x": ">20"}, "high"),
)
if err != nil {
	panic(err)
}

pm.Find(map[string]any{"x": 5})         // → "low"
pm.Find(map[string]any{"x": 15.5})      // → "mid"
pm.Find(map[string]any{"x": int64(42)}) // → "high"
pm.Find(map[string]any{"x": "42"})      // → not found
```

Set `Options.IntervalKeys` for intervals at those keys only:

```go
pm, err := patrun.NewWith[string](patrun.Options{IntervalKeys: []string{"amount"}})
if err != nil {
	panic(err)
}
err = errors.Join(
	pm.Add(map[string]any{"amount": ">100"}, "LARGE"),
	pm.Add(map[string]any{"code": "[1,2]"}, "CODE"),
)
if err != nil {
	panic(err)
}

pm.Find(map[string]any{"amount": 150}) // → "LARGE"
pm.Find(map[string]any{"code": 1})     // → not found
```

`IntervalKeys`, if not empty, keeps intervals to its keys whatever `Interval` is. `NewWith` returns an error if `IntervalKeys` names a key twice or names the empty string:

```go
_, err := patrun.NewWith[string](patrun.Options{IntervalKeys: []string{""}})
errors.Is(err, patrun.ErrEmptyOptionKey) // → true
```

## What to watch for

A query's value meets an interval only when it is a number. A value read from a URL, a form, or a file is a string, so convert it, as with `Number(value)` in JavaScript or `strconv.ParseFloat` in Go, before the query. `'15'`, `'15px'`, and `true` match no interval.

A number on its own in a pattern, such as `10`, is an exact value, which matches the number `10` and not the string `'10'`. A pattern value is an interval only when it is a string written as one, such as `'=10'`.

An exact value beats an interval, and an interval beats the star. `interval` can be on together with `gex`, and then a glob and an interval at one key take different values: a glob takes strings, and an interval numbers. So the string `'15'` meets the glob `1*` and the number `15` meets the interval `[10,20]`, and no value meets both.

`[10,20]`, `10..20`, and `>=10&<=20` are one pattern at a key where intervals apply. Adding it again in any of its spellings replaces its data, and `remove`, `get`, and `list` find it by any of them. At a key not in the list, each spelling is an exact value of its own. What a list of keys changes is in [Matchers and their keys](/reference/matching.html#matchers-and-their-keys).
