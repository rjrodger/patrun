---
title: Build your first router
description: Install patrun, add patterns to a router, and find the data of the pattern that best matches each query, in JavaScript.
order: 1
---
In this tutorial we build a router of sales-tax rates in JavaScript. We add a general rate and some special cases, ask the router for the rate of a sale, and see how it chooses between patterns that both match. Then we take a pattern out again. It takes about 10 minutes.

You need Node.js 24 or later. Make a directory, and install patrun into it:

<!-- test: skip installs from the npm registry -->
```sh
npm install patrun
```

## Make a router

A router holds patterns, each with its data. Make one, and add a pattern for Ireland's standard rate. Write this in `tax.js`:

```js
const patrun = require('patrun')

const tax = patrun()
tax.add({ country: 'IE' }, 0.23)

tax.find({ country: 'IE' }) // → 0.23
```

A pattern is an object of properties. `add` stores the data `0.23` under the pattern `{ country: 'IE' }`, and `find` gives back the data of the pattern that matches the query.

## Ask about a sale

A query can say more than a pattern does. Ask about a sale of books in Ireland:

<!-- test: after -->
```js
tax.find({ country: 'IE', type: 'books' }) // → 0.23
```

The router has no pattern with `type`, so it ignores `type` and answers with the pattern for Ireland. A query matches a pattern when it has every property of the pattern, and whatever else it has makes no difference.

## Add a special case

Books in Ireland have a lower rate. Add a pattern for them:

<!-- test: after -->
```js
tax.add({ country: 'IE', type: 'books' }, 0)

tax.find({ country: 'IE', type: 'books' }) // → 0
tax.find({ country: 'IE', type: 'food' }) // → 0.23
```

Both patterns match a sale of books, and the router chose the one with two properties. The more properties of a pattern a query matches, the more specific the pattern, and the most specific one wins. Food has no pattern of its own, so it still gets the standard rate.

## Add another country

Add Germany, with its own reduced rate:

<!-- test: after -->
```js
tax.add({ country: 'DE' }, 0.19)
tax.add({ country: 'DE', type: 'books' }, 0.07)

tax.find({ country: 'DE', type: 'books' }) // → 0.07
tax.find({ country: 'FR' }) // → null
```

No pattern matches a sale in France, so `find` answers `null`. To give every query an answer, add the empty pattern, which every query matches:

<!-- test: after -->
```js
tax.add({}, 0.2)

tax.find({ country: 'FR' }) // → 0.2
tax.find({ country: 'DE' }) // → 0.19
```

The empty pattern has no properties, so every other pattern that matches is more specific, and it answers only when no other pattern does.

## See every pattern that matches

`collect` gives the data of every pattern that matches a query:

<!-- test: after -->
```js
tax.collect({ country: 'IE', type: 'books' }) // → [0.2, 0.23, 0]
```

That is the empty pattern, then Ireland, then books in Ireland. Each begins with the properties of the one before, so here they come from the least specific to the most.

`matches` gives the same patterns the other way round, the most specific first, and each with its pattern as well as its data:

<!-- test: after -->
```js
tax.matches({ country: 'IE', type: 'books' }).map((entry) => entry.data) // → [0, 0.23, 0.2]
```

The first of them is the one `find` answers with, books in Ireland.

## List what the router holds

`list` gives every pattern with its data:

<!-- test: after -->
```js
tax.list().length // → 5
tax.list({ country: 'DE' }).map((entry) => entry.data) // → [0.19, 0.07]
```

Given a partial pattern, it lists only the patterns that have its properties. Each entry has the `pattern` and its `data`, and each value of a pattern comes back as it was added: here, a string.

## The order of adding does not matter

Build the same router again, adding the patterns in the opposite order:

<!-- test: after -->
```js
const again = patrun()
  .add({}, 0.2)
  .add({ country: 'DE', type: 'books' }, 0.07)
  .add({ country: 'DE' }, 0.19)
  .add({ country: 'IE', type: 'books' }, 0)
  .add({ country: 'IE' }, 0.23)

again.find({ country: 'IE', type: 'books' }) // → 0
again.toString() === tax.toString() // → true
```

`add` returns the router, so the calls chain. `toString` gives one line for each pattern, in the order of `list`. The two routers hold the same patterns, so their text is the same, and they give the same answers: a router's answer depends on its patterns alone. We have built a table of rates that we can add to one case at a time!

## Take a pattern out

Germany's reduced rate for books is to end. Remove its pattern:

<!-- test: after -->
```js
tax.remove({ country: 'DE', type: 'books' }) // → true

tax.find({ country: 'DE', type: 'books' }) // → 0.19
tax.list().length // → 4
```

`remove` answers `true` because the pattern held data. With the pattern gone, a sale of books in Germany matches only the pattern for Germany, and gets its standard rate. Removing the same pattern again changes nothing, and answers `false`:

<!-- test: after -->
```js
tax.remove({ country: 'DE', type: 'books' }) // → false
```

## Next

To decide which of two patterns wins when they match the same number of properties, see [Choose which keys come first](/how-to/choose-key-order.html). The guide [See which patterns matched](/how-to/see-what-matched.html) shows which pattern answered a query. The rules that order every match are in [How a match is chosen](/reference/matching.html).
