# patrun for Go

patrun matches a `map[string]string` against a set of patterns, and
gives the data of the pattern that matches most specifically. This is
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

	patrun "github.com/rjrodger/patrun/go"
)

func s(v string) *string { return &v }

func main() {
	pm := patrun.New()
	pm.Add(map[string]string{"a": "1"}, s("A"))
	pm.Add(map[string]string{"a": "1", "b": "2"}, s("AB"))

	d, ok := pm.Find(map[string]string{"a": "1", "b": "2"})
	fmt.Println(*d, ok) // AB true
}
```

A query matches a pattern when it has every key of the pattern, and a
pattern with more matching keys beats one with fewer. A pattern's data
is a `*string`, and `nil` is no data.
[Build your first router in Go](https://rjrodger.github.io/patrun/tutorials/first-router-go.html)
is a lesson that starts from here.

## Licence

Copyright (c) 2013-2025, Richard Rodger and other contributors. MIT:
see [`LICENSE`](https://github.com/rjrodger/patrun/blob/master/LICENSE).
