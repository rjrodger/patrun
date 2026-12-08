---
title: TypeScript types
description: The types the package exports, and what each one describes.
order: 4
---
Each type is exported by name: `import type { PatrunRouter } from 'patrun'`. The methods they type are in the [JavaScript API](/reference/javascript.html).

| Type | What it is |
|---|---|
| `PatrunRouter<Data>` | A router. `Data` is what a pattern holds, and is `unknown` if not given. |
| `PatrunMaker` | The type of `patrun` and of `Patrun`: called, or made with `new`, with `PatrunOptions`, `null`, or nothing. It takes `Data` as a type argument, so `patrun<string>()` is a `PatrunRouter<string>`. |
| `PatrunOptions` | The options, each optional: `gex` and `interval`, each a `boolean`, a `readonly string[]`, or `null`, and `order`, a `readonly string[]` or `null`. |
| `PatrunEntry<Data>` | One entry of what `list`, `listExact`, `matches`, and `toJSON` give: `pattern`, a map of keys to `PatrunValue`s, each value in its type, and `data`, a `Data`. |
| `PatrunValue` | A value of a pattern: a `string`, a `number`, or a `boolean`. |
| `PatrunPattern` | A pattern: a map of keys to `PatrunValue`s. |
| `PatrunPatternOf<P>` | What an object of type `P` must be for `add`, `get`, `remove`, `list`, and `listExact` to take it: no symbol for a key, and each of its members a `PatrunValue`. An interface, a type alias, or a `Record` whose members are values is a pattern, and so is one with optional members. |
| `PatrunQuery` | What `find`, `findExact`, `collect`, `collectExact`, and `matches` are asked about: any map, `{ [key: string]: any }`. |
| `PatrunSubject` | Another name for `PatrunQuery`, kept so that code that names it still compiles. Deprecated. |

The methods of a `PatrunRouter<Data>` have these types:

| Method | Gives |
|---|---|
| `add(pattern, data: Data & {})` | the router. `data` is required, and its type does not take `null` or `undefined`. |
| `find(query)`, `findExact(query)`, `get(pattern)` | `Data \| null` |
| `collect(query)`, `collectExact(query)` | `Data[]` |
| `matches(query)`, `list(part?)`, `listExact(part?)`, `toJSON()` | `PatrunEntry<Data>[]`. A `part` may be `null`. |
| `remove(pattern)` | `boolean` |
| `toString(formatter?)`, `toTree(formatter?)` | `string`. A `formatter` is a `(data: Data) => string`. |

`find` takes one argument, and `list`, `listExact`, `toString`, and `toTree` at most one each. A call that passes `true` after the query, the part, or the formatter does not compile, and neither do `findexact`, `inspect`, and `top`. `queries.map(router.find)` does compile, since a callback may take fewer arguments than `map` passes it, and then throws when it runs, as [`find`](/reference/javascript.html#findquery) says.

A router of no stated `Data` holds `unknown`, so what `find` gives must be narrowed before it is used. A pattern whose member is a `Date`, an array, or an object does not compile, and neither does an instance of a class with methods.

What compiles is not in every case what a function takes when it runs. A query may be any object to the types, so an array or an instance of a class compiles, and matches nothing. A string compiles neither as a query nor as a pattern, though `find` would answer `null` for it. An instance of a class with no methods compiles as a pattern, and `add` throws a `TypeError` for it. `NaN` and `Infinity` are of type `number`, so a pattern that holds one compiles, and `add` throws a `TypeError` for it.
