---
title: Match any value of a key
description: Give a pattern the value '*' to match a query that has the key, whatever its value.
order: 1
group: Matching values
---
Use this when a pattern needs a key to be there but does not care what it holds. A pattern value of `'*'` takes any value, and the query must still have one:

```js
const patrun = require('patrun')

const pm = patrun()
  .add({ role: 'math', cmd: 'sum' }, 'SUM')
  .add({ role: 'math', cmd: '*' }, 'ANY')

pm.find({ role: 'math', cmd: 'sum' }) // → 'SUM'  an exact value comes first
pm.find({ role: 'math', cmd: 'product' }) // → 'ANY'
pm.find({ role: 'math', cmd: '' }) // → 'ANY'  the empty string is a value
pm.find({ role: 'math' }) // → null  no cmd, so no match
```

## In Go

```go
pm := patrun.New[string]()
err := errors.Join(
	pm.Add(map[string]any{"role": "math", "cmd": "sum"}, "SUM"),
	pm.Add(map[string]any{"role": "math", "cmd": "*"}, "ANY"),
)
if err != nil {
	panic(err)
}

pm.Find(map[string]any{"role": "math", "cmd": "product"}) // → "ANY"
pm.Find(map[string]any{"role": "math"})                   // → not found
```

## What to watch for

The star needs no option, and means the same at every key, with globs or intervals turned on or not. It counts as a matched property, so a pattern with a star and another property beats one with a single exact property. Between two patterns with the same keys, the one with an exact value at the first key where their values differ beats the one with a star there. The star takes a string, a number, or a boolean. A query value of any other kind, `null` and `NaN` among them, is no value, and a star does not match it: see [What patterns and queries hold](/reference/values.html).
