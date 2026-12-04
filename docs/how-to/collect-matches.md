---
title: Collect every match
description: Get the data of every pattern that matches a query, the least specific first, with collect and collectExact.
order: 4
group: Choosing the match
---
Use this when every pattern that applies to a query matters, not only the most specific one, as when each adds a layer of settings. `collect` gives the data of every pattern that matches, each pattern before those that add properties to it.

```js
const patrun = require('patrun')

const pm = patrun()
  .add({}, 'ROOT')
  .add({ a: 1 }, 'A')
  .add({ a: 1, b: 1 }, 'AB')
  .add({ a: '*', b: 1 }, 'SB')

pm.collect({ a: 1, b: 1 }) // → ['ROOT', 'A', 'AB', 'SB']
```

`collectExact` gives only the patterns that have every key of the query, in the order `find` would choose them. The first is what `findExact` gives:

<!-- test: after -->
```js
pm.collectExact({ a: 1, b: 1 }) // → ['AB', 'SB']
```

`find(query, false, true)` and `find(query, true, true)` do the same as the two.

## In Go

```go
pm := patrun.New()
pm.Add(map[string]string{}, s("ROOT"))
pm.Add(map[string]string{"a": "1"}, s("A"))
pm.Add(map[string]string{"a": "1", "b": "1"}, s("AB"))
pm.Add(map[string]string{"a": "*", "b": "1"}, s("SB"))

pm.Collect(map[string]string{"a": "1", "b": "1"})      // → ["ROOT", "A", "AB", "SB"]
pm.CollectExact(map[string]string{"a": "1", "b": "1"}) // → ["AB", "SB"]
```

## What to watch for

No match gives an empty list, never `null`. The order is that of the router's keys, not of adding: see [How a match is chosen](/reference/matching.html).
