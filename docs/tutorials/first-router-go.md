---
title: Build your first router in Go
description: Add patterns to a Go router, and find the data of the pattern that best matches each query.
order: 2
---
In this tutorial we build a router of sales-tax rates in Go, the same router as [Build your first router](/tutorials/first-router.html) builds in JavaScript. We add a general rate and a special case, and see the router choose between them. It takes about 10 minutes.

You need Go 1.24 or later. Make a module, and add patrun to it:

<!-- test: skip fetches from the Go module proxy -->
```sh
go mod init example.com/tax
go get github.com/rjrodger/patrun/go
```

## Write the program

A Go router matches maps whose values are strings, numbers, or booleans, of the type `map[string]any`. `patrun.New[string]()` makes one that holds a string as each pattern's data. Write this in `main.go`:

```go
package main

import (
	"fmt"
	"log"

	patrun "github.com/rjrodger/patrun/go"
)

func main() {
	tax := patrun.New[string]()

	if err := tax.Add(map[string]any{"country": "IE"}, "23%"); err != nil {
		log.Fatal(err)
	}
	if err := tax.Add(map[string]any{"country": "IE", "type": "books"}, "0%"); err != nil {
		log.Fatal(err)
	}

	rate, ok := tax.Find(map[string]any{"country": "IE", "type": "books"})
	fmt.Println(rate, ok) // 0% true

	rate, ok = tax.Find(map[string]any{"country": "IE", "type": "food"})
	fmt.Println(rate, ok) // 23% true

	_, ok = tax.Find(map[string]any{"country": "FR"})
	fmt.Println(ok) // false
}
```

Run it:

<!-- test: skip the build runs the program above and checks what it prints -->
```sh
go run .
```

It prints `0% true`, then `23% true`, then `false`.

`Add` returns an error when it cannot take a pattern, as when a key is the empty string, and the program stops on one. `Find` gives the data and `true` when a pattern matches. When none does, it gives the zero value of the type of the data, the empty string here, and `false`.

## What the router did

A sale of books matches both patterns, and the router chose the one with two properties: the most specific pattern wins. A sale of food has no pattern of its own, so it matched the pattern for Ireland alone, and `type` made no difference. No pattern matches a sale in France.

The JavaScript router gives the same answers to the same patterns, and the [Go reference](/reference/go.html) says where the two ports differ.

## Next

The [how-to guides](/how-to/) show each task in Go after its JavaScript. To list what a router holds, see [List the patterns a router holds](/how-to/list-patterns.html). To test the error that `Add` returns, see [Handle a pattern that is refused](/how-to/handle-refused-patterns.html).
