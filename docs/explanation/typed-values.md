---
title: Why a value keeps its type
description: Why patrun matches a number as a number and a string as a string, takes only maps, refuses a pattern it cannot hold, and in Go returns errors and holds data of any type.
order: 3
---
A pattern's values in patrun are strings, numbers, and booleans, and each keeps its type. The number `1` and the string `'1'` are two values, and a query matches a pattern's value only with a value of the same type. The Go port takes `map[string]any`, and holds every number as a `float64`.

## Why a value keeps its type

Each of the three types has an equality of its own, and each is well defined. Two strings are equal when they are the same text, two numbers when they are the same number, and two booleans when both are `true` or both `false`. Nothing is gained by converting a value to text before comparing it, because each type can already be compared as it is.

The conversion would also lose something. As text, `true` and `'true'` are one value, and so are `1` and `'1'`. A program that wrote one of them did not mean the other. A message with `{ ok: 'true' }` in it has been through a form or a query string, and one with `{ ok: true }` has not, and a router that matched both alike could not tell its program which it was given.

A number kept as a number behaves as a number. `1` and `1.0` are one number, so they are one value, and so are `0` and `-0`. A list puts every number of a key in numeric order, fractions and negative numbers among them. As text, `'1.0'` and `'1'` differ, and `'10'` sorts before `'9'`.

## What it costs

A query must give each value in the type the pattern has. A value read from a URL, a form, a header, or a CSV file arrives as a string, and a string finds nothing where the pattern has a number. The program converts the value where it reads it, once.

patrun could guess instead, and read a string of digits as a number. The guess would be wrong for the postcode `'01234'`, whose leading zero a number loses, and for the version `'1.10'`, which is not the number `1.1`. Only the program knows which of its strings are numbers, so the program decides.

`NaN`, `Infinity`, and `-Infinity` are not values. `NaN` is not equal to itself, so a pattern that held it could never be found, and JSON has no way to write any of the three. A pattern with one is refused, and a query with one has no value for that key.

## Why a matcher takes one type

A glob is about text: `l*` asks what a string begins with. An interval is about numbers: `>10` asks where a number lies. Each matcher takes values of the type it is about, and nothing is converted for it. So the glob `1*` does not take the number `10`, and the interval `>5` does not take the string `'7'`.

A program that wants a glob to take a number gives the query a string, and one that wants an interval to take a string of digits gives the query a number. The choice is in the program, where the program can see it.

## Why only maps

A pattern and a query are maps: their own properties are their keys and values, and nothing else counts. An array, a class instance, or a `Map` has properties of its own, but they are not what the caller means by a pattern, so patrun refuses them as patterns and matches nothing for them as queries. What an object inherits never counts, so a property added to `Object.prototype` by other code cannot change a match. Inside, nothing a router keeps inherits from `Object.prototype` either.

## Why a pattern is refused and a query is not

A pattern is written by the program. It names something the router holds, whether it is given to `add`, `get`, `remove`, `list`, or `listExact`. A pattern the router cannot hold is a mistake in the program, so each of those functions refuses it, in JavaScript by throwing a `TypeError`. A key with no value is refused too. Leaving the key out would store a different pattern from the one the program wrote, and nothing would report it.

A query often comes from outside the program: a message, a request, or a row of data. Its keys are whatever that source sends, and a key that no pattern could have is one no pattern asks about. So `find`, `collect`, and `matches` never refuse a query. They pass over what they cannot read, and answer that nothing matches where nothing does.

`add` also refuses a pattern with no data. A router that took `null` as data would hold a pattern that `find` cannot tell from an empty one. `remove` is the one way to clear a pattern, and it says whether there was data to clear. [What patterns and queries hold](/reference/values.html) lists what each function does.

## Why Go returns errors

patrun is a component other code is built on, and in Go it never panics. Only a panic in the caller's own code, such as the `MarshalJSON` of its data, is passed on. A panic in a library ends the caller's program for a mistake the caller could have handled, and a router is often given patterns read from configuration or another service. So every method that takes a pattern returns an error for one it cannot hold, and changes nothing. A caller tests the error with `errors.Is`, and decides what the mistake means for its own program. The reading methods take any query and cannot fail, as in JavaScript.

## Why Go takes `map[string]any`, and data of any type

Go has no type that is a string, a number, or a boolean and nothing else. So the Go port takes `map[string]any`, and reads the type of each value when it is given one. A `map[string]any` is also what `encoding/json` makes of a JSON object, so a pattern read from JSON can be given to `Add` as it is.

The port takes the types Go has for these values: `string`, `bool`, and the built-in integer and floating-point types, apart from `uintptr`. A type of the program's own, such as `type Code string`, is not taken, nor is `json.Number`, a pointer, or `nil`. A named type has a meaning in the program that patrun cannot see, so patrun does not guess at it. The program converts such a value to the built-in type it means.

Every number is held as a `float64`, as JavaScript holds a number, so the two ports agree on which numbers are one value. `int(1)` and `float64(1)` are one value, as `1` and `1.0` are in JavaScript. An integer that a `float64` cannot hold exactly, such as `9007199254740993`, would become the value of another integer, so `Add` refuses it. A pattern that a method gives back holds a `float64` for each number, whatever type of number was added.

The data is another matter. A router exists to give back the data of a match, and that data is whatever the program needs: a handler, a price, a struct of settings. So a `Router[T]` holds data of any type `T`. A program does not keep a table of its own beside the router, looked up by a key the router gives back, and kept in step with the router on every add and remove.

The data is held by value, as Go assigns it. A caller that changes the data it added, or the data a method gave it, changes a copy of its own, so a router shared between goroutines changes only through its own methods. That holds as far as a Go assignment copies. Where `T` is or holds a pointer, a map, or a slice, the router and the caller share what it refers to. A program that wants to share data with the router on purpose chooses such a `T`.

Go has no `null` for an arbitrary `T`, so `Find` gives a `bool` beside the data: the zero `T` and `false` when nothing matches. Every `T`, its zero value included, is data, and `Remove` is the one way to clear a pattern, as in JavaScript.
