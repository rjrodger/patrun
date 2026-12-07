---
title: See which patterns matched
description: Get the pattern and data of every pattern that matches a query, most specific first, with matches.
order: 5
group: Choosing the match
---
Use this when the data alone does not say enough, as when a log must record which pattern answered a query. `matches` gives an entry for every pattern that matches the query, each with its `pattern` and its `data`. The most specific pattern comes first:

```js
const patrun = require('patrun')

const pm = patrun()
  .add({}, 'ROOT')
  .add({ a: 1 }, 'A')
  .add({ a: 1, b: 1 }, 'AB')
  .add({ b: 1 }, 'B')

pm.matches({ a: 1, b: 1 }) // → [{ pattern: { a: '1', b: '1' }, data: 'AB' }, { pattern: { a: '1' }, data: 'A' }, { pattern: { b: '1' }, data: 'B' }, { pattern: {}, data: 'ROOT' }]
```

The first entry is the pattern that `find` answers by:

<!-- test: after -->
```js
pm.find({ a: 1, b: 1 }) // → 'AB'
pm.matches({ a: 1, b: 1 })[0].pattern // → { a: '1', b: '1' }
```

The order is the one by which `find` chooses. A pattern with more properties comes first. Patterns with as many properties as each other come in the order of `list`, so here `{ a: 1 }` comes before `{ b: 1 }`.

`collect` gives the same patterns' data, without their patterns, and in the order of `list`:

<!-- test: after -->
```js
pm.collect({ a: 1, b: 1 }) // → ['ROOT', 'A', 'AB', 'B']
```

## In Go

`Matches` gives a slice of `Entry`, most specific first. The patterns are fixed in the program, so an error from `Add` is a bug, and the example panics on one, as [Pick the most specific match](/how-to/pick-most-specific.html) explains:

```go
pm := patrun.New[string]()
err := errors.Join(
	pm.Add(map[string]string{}, "ROOT"),
	pm.Add(map[string]string{"a": "1"}, "A"),
	pm.Add(map[string]string{"a": "1", "b": "1"}, "AB"),
	pm.Add(map[string]string{"b": "1"}, "B"),
)
if err != nil {
	panic(err)
}

pm.Matches(map[string]string{"a": "1", "b": "1"}) // → [{"pattern":{"a":"1","b":"1"},"data":"AB"},{"pattern":{"a":"1"},"data":"A"},{"pattern":{"b":"1"},"data":"B"},{"pattern":{},"data":"ROOT"}]
pm.Collect(map[string]string{"a": "1", "b": "1"}) // → ["ROOT", "A", "AB", "B"]
```

## What to watch for

When no pattern matches, `matches` gives an empty array, and `Matches` a slice with no entries. Each entry is a copy, and the values of its pattern are strings, as `list` gives them. Changing an entry does not change the router.

The data of `matches` is the data of `collect`, in another order. To layer data from the general to the special, use `collect`, as [Collect every match](/how-to/collect-matches.html) shows. The order of the matches is stated in [How a match is chosen](/reference/matching.html).
