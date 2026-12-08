# patrun

[![npm](https://img.shields.io/npm/v/patrun)](https://www.npmjs.com/package/patrun)
[![CI](https://github.com/rjrodger/patrun/actions/workflows/build.yml/badge.svg)](https://github.com/rjrodger/patrun/actions/workflows/build.yml)
[![go](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fproxy.golang.org%2Fgithub.com%2Frjrodger%2Fpatrun%2Fgo%2F%40latest&query=%24.Version&label=go)](https://pkg.go.dev/github.com/rjrodger/patrun/go)

patrun matches an object's properties against a set of patterns, and
gives the data of the pattern that matches most specifically. It
replaces a chain of `if` statements with a table of patterns that can
be added to, listed, and printed. The [Seneca](https://senecajs.org)
framework uses it to choose the action that handles each message.

The documentation is at
[rjrodger.github.io/patrun](https://rjrodger.github.io/patrun/).

The name is the Irish *patrún*, a pattern, said *pah-troon*.

## Install

<!-- test: skip installs from the npm registry -->
```sh
npm install patrun
```

A Go port is published as the module `github.com/rjrodger/patrun/go`.

## Example

```js
const patrun = require('patrun')

const pm = patrun()
  .add({ a: 1 }, 'A')
  .add({ a: 1, b: 1 }, 'B')
  .add({ a: 1, b: 2 }, 'C')

pm.find({ a: 1 }) // → 'A'
pm.find({ a: 1, b: 1 }) // → 'B'
pm.find({ a: 1, z: 9 }) // → 'A'
pm.find({ a: 2 }) // → null
pm.find({ a: '1' }) // → null
pm.remove({ a: 1, b: 2 }) // → true
```

A query matches a pattern when it has every property of the pattern,
and a pattern with more matching properties beats one with fewer. A
property that no pattern has is ignored. The order of adding makes no
difference. `remove` takes a pattern out, and answers whether it held
data.

A value is a string, a number, or a boolean, and it keeps its type. The
number `1` and the string `'1'` are two values, so `{ a: '1' }` does not
match the pattern `{ a: 1 }`.

[Build your first router](https://rjrodger.github.io/patrun/tutorials/first-router.html)
is a lesson that starts from here, and
[How a match is chosen](https://rjrodger.github.io/patrun/reference/matching.html)
states every rule.

## Licence

Copyright (c) 2013-2025, Richard Rodger and other contributors. MIT:
see [`LICENSE`](https://github.com/rjrodger/patrun/blob/master/LICENSE).
