# patrun for Go

patrun matches a `map[string]any` against a set of patterns, and gives
the data of the pattern that matches most specifically. This is
the Go port of the [JavaScript package](https://www.npmjs.com/package/patrun),
and it gives the same answers to the same patterns.

The documentation of both ports is at
[rjrodger.github.io/patrun](https://rjrodger.github.io/patrun/), and the
[Go API reference](https://rjrodger.github.io/patrun/reference/go.html)
states this package in full.

## Install

<!-- test: skip fetches from the Go module proxy -->
```sh
go get github.com/rjrodger/patrun/go
```

## Example

```go
package main

import (
	"fmt"
	"log"

	patrun "github.com/rjrodger/patrun/go"
)

func main() {
	pm := patrun.New[string]()
	if err := pm.Add(map[string]any{"a": 1}, "A"); err != nil {
		log.Fatal(err)
	}
	if err := pm.Add(map[string]any{"a": 1, "b": "x"}, "AB"); err != nil {
		log.Fatal(err)
	}

	d, ok := pm.Find(map[string]any{"a": 1, "b": "x"})
	fmt.Println(d, ok) // AB true

	_, ok = pm.Find(map[string]any{"a": "1"})
	fmt.Println(ok) // false
}
```

A query matches a pattern when it has every key of the pattern, and a
pattern with more matching keys beats one with fewer. A value is a
string, a number, or a boolean, and it keeps its type. So the string
`"1"` does not match the number `1`, and the last query finds nothing. `New[T]` makes a
router whose data is of type `T`, here a string. `Add` returns an error
for a pattern it cannot take, and no function of the package panics.
[Build your first router in Go](https://rjrodger.github.io/patrun/tutorials/first-router-go.html)
is a lesson that starts from here.

## Licence

Copyright (c) 2013-2025, Richard Rodger and other contributors. MIT:
see [`LICENSE`](https://github.com/rjrodger/patrun/blob/master/LICENSE).
