---
title: Why every value is a string
description: Why patrun stores and matches values as text, takes only maps, refuses a pattern it cannot hold, and in Go returns errors and holds data of any type.
order: 3
---
A pattern's values in patrun are text. A number or a boolean in a JavaScript pattern is stored as the text JavaScript gives it, and matched as text. The Go port goes further and takes only `map[string]string`.

## Why text

Matching by text keeps the rules simple. `{ a: 1 }` matches a pattern made with `{ a: '1' }`, and there is no question of whether `1` equals `'1'`, or `true` equals `'true'`: each is its text, and texts are equal or they are not. The order of a list puts whole numbers in numeric order, which is the one place a value's number shows.

The cost is that text is not a number. `10` as a pattern value is the text `10`, and does not match `10.0`. Where a pattern needs numbers, the interval matcher reads the text back as a number when it matches, so `=10` matches both.

## Why only maps

A pattern and a query are maps: their own properties are their keys and values, and nothing else counts. An array, a class instance, or a `Map` has properties of its own, but they are not what the caller means by a pattern, so patrun refuses them as patterns and matches nothing for them as queries. What an object inherits never counts, so a property added to `Object.prototype` by other code cannot change a match. Inside, nothing a router keeps inherits from `Object.prototype` either.

## Why a pattern is refused and a query is not

A pattern is written by the program. It names something the router holds, whether it is given to `add`, `get`, `remove`, `list`, or `listExact`. A pattern the router cannot hold is a mistake in the program, so each of those functions refuses it, in JavaScript by throwing a `TypeError`. A key with no value is refused too. Leaving the key out would store a different pattern from the one the program wrote, and nothing would report it.

A query often comes from outside the program: a message, a request, or a row of data. Its keys are whatever that source sends, and a key that no pattern could have is one no pattern asks about. So `find`, `collect`, and `matches` never refuse a query. They pass over what they cannot read, and answer that nothing matches where nothing does.

`add` also refuses a pattern with no data. A router that took `null` as data would hold a pattern that `find` cannot tell from an empty one. `remove` is the one way to clear a pattern, and it says whether there was data to clear. [What patterns and queries hold](/reference/values.html) lists what each function does.

## Why Go returns errors

patrun is a component other code is built on, and in Go it never panics. Only a panic in the caller's own code, such as the `MarshalJSON` of its data, is passed on. A panic in a library ends the caller's program for a mistake the caller could have handled, and a router is often given patterns read from configuration or another service. So every method that takes a pattern returns an error for one it cannot hold, and changes nothing. A caller tests the error with `errors.Is`, and decides what the mistake means for its own program. The reading methods take any query and cannot fail, as in JavaScript.

## Why Go takes strings, and data of any type

JavaScript turns every value into text before storing it, so the Go port takes text at the type level: `map[string]string`. Formatting a number is the caller's work, with `strconv`.

The data is another matter. A router exists to give back the data of a match, and that data is whatever the program needs: a handler, a price, a struct of settings. So a `Router[T]` holds data of any type `T`. A program does not keep a table of its own beside the router, looked up by a key the router gives back, and kept in step with the router on every add and remove.

The data is held by value, as Go assigns it. A caller that changes the data it added, or the data a method gave it, changes a copy of its own, so a router shared between goroutines changes only through its own methods. That holds as far as a Go assignment copies. Where `T` is or holds a pointer, a map, or a slice, the router and the caller share what it refers to. A program that wants to share data with the router on purpose chooses such a `T`.

Go has no `null` for an arbitrary `T`, so `Find` gives a `bool` beside the data: the zero `T` and `false` when nothing matches. Every `T`, its zero value included, is data, and `Remove` is the one way to clear a pattern, as in JavaScript.
