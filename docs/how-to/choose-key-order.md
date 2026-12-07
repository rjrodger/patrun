---
title: Choose which keys come first
description: Name the keys that decide first between patterns that match as many properties, with the order option.
order: 2
group: Choosing the match
---
Use this when, of two patterns that both match with as many properties, the one with a certain key should win, whatever the alphabet says. Name those keys in the `order` option: they come first, in the order you give, and every other key comes after them in alphabetical order.

```js
const patrun = require('patrun')

const plain = patrun()
  .add({ cmd: 'list' }, 'CMD')
  .add({ srv: 'user' }, 'SRV')

plain.find({ cmd: 'list', srv: 'user' }) // → 'CMD'  cmd comes before srv

const pm = patrun({ order: ['srv'] })
  .add({ cmd: 'list' }, 'CMD')
  .add({ srv: 'user' }, 'SRV')

pm.find({ cmd: 'list', srv: 'user' }) // → 'SRV'  srv comes first
```

With `{ order: ['srv', 'role'] }` the key order is `srv`, then `role`, then the rest alphabetically.

The key order is all that the option changes. A pattern with more properties still wins, whatever its keys:

<!-- test: after -->
```js
pm.add({ cmd: 'list', role: 'admin' }, 'CMD-ROLE')

pm.find({ cmd: 'list', role: 'admin', srv: 'user' }) // → 'CMD-ROLE'
```

Of two patterns with the same keys, the one with an exact value at the first key in the order wins over one with `'*'` there:

```js
const patrun = require('patrun')

const stars = patrun({ order: ['srv'] })
  .add({ cmd: 'list', srv: '*' }, 'ANY-SRV')
  .add({ cmd: '*', srv: 'user' }, 'ANY-CMD')

stars.find({ cmd: 'list', srv: 'user' }) // → 'ANY-CMD'  exact at srv
```

With no order the first key is `cmd`, and the answer is `'ANY-SRV'`.

## In Go

Name the keys in `Options.Order`, and make the router with `NewWith`, which checks the options:

```go
pm, err := patrun.NewWith[string](patrun.Options{Order: []string{"srv"}})
if err != nil {
	panic(err)
}
err = errors.Join(
	pm.Add(map[string]string{"cmd": "list"}, "CMD"),
	pm.Add(map[string]string{"srv": "user"}, "SRV"),
)
if err != nil {
	panic(err)
}

pm.Find(map[string]string{"cmd": "list", "srv": "user"}) // → "SRV"
```

`NewWith` copies the slice, so changing it afterwards changes nothing.

## What to watch for

A router keeps the order it was made with. The order names each key once, and no key is the empty string. For any other order, `patrun` throws a `TypeError`. Go's `NewWith` returns no router and an error, which `errors.Is` tells as `ErrRepeatedOptionKey` or `ErrEmptyOptionKey`:

```js
const patrun = require('patrun')

patrun({ order: ['srv', 'srv'] }) // throws TypeError
```

```go
_, err := patrun.NewWith[string](patrun.Options{Order: []string{"srv", "srv"}})
errors.Is(err, patrun.ErrRepeatedOptionKey) // → true
```

The order may name keys that no pattern has, which changes nothing.

The same order decides how `collect`, `list`, and `toString` give patterns. The [JavaScript reference](/reference/javascript.html#patrunoptions) and the [Go reference](/reference/go.html#options) state the option in full.
