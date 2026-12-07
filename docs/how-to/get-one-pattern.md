---
title: Get the data of one pattern
description: Read back the data stored at exactly one pattern with get, not the data of the pattern that best matches.
order: 1
group: Managing patterns
---
Use this to see whether a pattern is there before adding to it, or to read back what `add` stored. `find` answers for a query; `get` answers for one pattern itself:

```js
const patrun = require('patrun')

const pm = patrun({ gex: true })
  .add({ cmd: 'list' }, 'LIST')
  .add({ cmd: 'l*' }, 'L-GLOB')
  .add({ cmd: '*' }, 'ANY')

pm.find({ cmd: 'load' }) // → 'L-GLOB'  the pattern that matches
pm.get({ cmd: 'load' }) // → null  no pattern is cmd:load
pm.get({ cmd: 'l*' }) // → 'L-GLOB'  the pattern with that glob
pm.get({ cmd: '*' }) // → 'ANY'  the pattern with the star
```

To add to what a pattern holds, read it with `get` and add the result:

```js
const patrun = require('patrun')

const pm = patrun().add({ a: 1 }, ['x'])

const held = pm.get({ a: 1 })
pm.add({ a: 1 }, (held || []).concat('y'))
pm.get({ a: 1 }) // → ['x', 'y']
```

## In Go

`Get` gives the data, whether the pattern holds any, and an error for a pattern that `Add` would refuse:

```go
pm, err := patrun.NewWith[string](patrun.Options{Gex: true})
if err != nil {
	panic(err)
}
err = pm.Add(map[string]string{"cmd": "l*"}, "L-GLOB")
if err != nil {
	panic(err)
}

pm.Find(map[string]string{"cmd": "load"}) // → "L-GLOB"
pm.Get(map[string]string{"cmd": "load"})  // → not found
pm.Get(map[string]string{"cmd": "l*"})    // → "L-GLOB"

_, _, err = pm.Get(map[string]string{"": "l*"})
errors.Is(err, patrun.ErrEmptyKey) // → true
```

## What to watch for

`get` never settles for a pattern with fewer properties, as `find` does, nor gives one with more, as `list` does. A glob and the star are asked for as themselves, and an interval by any of its spellings.

`get` takes a pattern, not a query, so it refuses what `add` refuses. A key whose value is `null` or `undefined`, for example, makes `get` throw:

<!-- test: after -->
```js
pm.get({ a: null }) // throws TypeError
```

What a pattern may hold, and what each port refuses, is in [What patterns and queries hold](/reference/values.html). To handle a refusal in a program, see [Handle a pattern that is refused](/how-to/handle-refused-patterns.html).
