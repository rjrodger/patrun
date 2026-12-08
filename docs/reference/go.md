---
title: Go API
description: The Go package's constructors, options, methods, types, and errors, and where it differs from the JavaScript package.
order: 5
---
The package is `github.com/rjrodger/patrun/go`, imported as `patrun`. Its version is the constant `patrun.Version`, which is {{go_version}} in the latest release.

No exported function or method of the package panics, whatever it is given. A method that cannot take what it is given returns an error, and changes nothing. A panic in your own code stays yours: if the `MarshalJSON` or `UnmarshalJSON` of a `T` panics, the panic comes through `json.Marshal` or `json.Unmarshal`, and the router is left as it was. `String` writes a panic in the `String` method of a `T` as `fmt.Sprint` writes it, into the text.

## `Router[T]`

<!-- test: skip a type declaration, quoted from the package -->
```go
type Router[T any] struct {
	// unexported
}
```

A router whose data is of type `T`. A `T` may be any type.

The zero value of a `Router[T]` is an empty router with no options, ready to use. A router declared with `var`, or written as `patrun.Router[string]{}`, needs no constructor:

```go
pm := patrun.Router[string]{}
err := pm.Add(map[string]any{"a": 1}, "A")
if err != nil {
	panic(err)
}

pm.Find(map[string]any{"a": 1}) // → "A"
```

A `nil` `*Router[T]` reads as an empty router. `Find` and `FindExact` give the zero `T` and `false`, `Get` gives the zero `T`, `false`, and no error, `Collect`, `CollectExact`, `Matches`, `List`, and `ListExact` give `nil`, `Remove` gives `false` and no error, `String` gives the empty string, and `MarshalJSON` gives `[]`. A pattern that an empty router refuses is refused in the same way, so `Get(nil)` returns an error that wraps `ErrNilPattern`. `Add` and `UnmarshalJSON`, which would change it, return an error that wraps `ErrNilRouter`, whatever they are given. `encoding/json` calls neither method on a `nil` pointer: `json.Marshal` writes it as `null`, and `json.Unmarshal` into it returns that package's own error.

```go
none := (*patrun.Router[string])(nil)

none.Find(map[string]any{"a": 1})   // → not found
none.Remove(map[string]any{"a": 1}) // → false
err := none.Add(map[string]any{}, "X")
errors.Is(err, patrun.ErrNilRouter) // → true
```

The router holds its data by value: `Add` stores a copy of `data` as Go assigns it, and each method gives a copy. A pattern a method gives is a map of its own, so no caller can change a router's patterns through what a method returns. The copy of the data is the one a Go assignment makes: where `T` is or holds a pointer, a map, or a slice, the router and the caller share what it refers to. Choose such a `T` to share data on purpose.

## `func New[T any]() *Router[T]`

Makes an empty router with no options. It cannot fail. `New[T]()` is the same as `new(patrun.Router[T])`.

## `func NewWith[T any](opts Options) (*Router[T], error)`

Makes an empty router with the options `opts`. `NewWith` copies the slices of `opts`, so a later change to them changes nothing. It returns an error, and no router, if `Order`, `GexKeys`, or `IntervalKeys` names the empty string or names a key twice.

```go
pm, err := patrun.NewWith[string](patrun.Options{GexKeys: []string{"name"}})
if err != nil {
	panic(err)
}
err = errors.Join(
	pm.Add(map[string]any{"name": "a*"}, "GLOB"),
	pm.Add(map[string]any{"code": "a*"}, "EXACT"),
)
if err != nil {
	panic(err)
}

pm.Find(map[string]any{"name": "abc"}) // → "GLOB"
pm.Find(map[string]any{"code": "abc"}) // → not found
pm.Find(map[string]any{"code": "a*"})  // → "EXACT"

_, err = patrun.NewWith[string](patrun.Options{Order: []string{"a", "a"}})
errors.Is(err, patrun.ErrRepeatedOptionKey) // → true
_, err = patrun.NewWith[string](patrun.Options{GexKeys: []string{""}})
errors.Is(err, patrun.ErrEmptyOptionKey) // → true
```

## `Options`

<!-- test: skip a type declaration, quoted from the package -->
```go
type Options struct {
	Gex          bool
	GexKeys      []string
	Interval     bool
	IntervalKeys []string
	Order        []string
}
```

| Field | Does |
|---|---|
| `Gex` | Turns on the glob matcher at every key, unless `GexKeys` names keys. |
| `GexKeys` | If not empty, turns on the glob matcher at these keys only, whatever `Gex` is. |
| `Interval` | Turns on the interval matcher at every key, unless `IntervalKeys` names keys. |
| `IntervalKeys` | If not empty, turns on the interval matcher at these keys only, whatever `Interval` is. |
| `Order` | Names the keys that come first in the router's key order, in the order given. Every other key comes after them, in the order of its text. |

A glob matches strings only, and an interval numbers only. A value that is a number or a boolean is always an exact value. At a key where no matcher works, a string such as `a*` or `[1,2]` is an exact value. A glob that is not valid UTF-8, or that is too large for Go's `regexp` package to compile, is an exact value too. The matchers and the key order are stated in [How a match is chosen](/reference/matching.html#matchers-and-their-keys).

## Methods of `*Router[T]`

| Method | Does |
|---|---|
| `Add(pattern map[string]any, data T) error` | Stores `data` under `pattern`. Adding a pattern again replaces its data. |
| `Find(query map[string]any) (T, bool)` | The data of the pattern that best matches, and `true`; or the zero `T` and `false`. Keys no pattern has are ignored. |
| `FindExact(query map[string]any) (T, bool)` | As `Find`, taking only a pattern that has every key the query has a value for. |
| `Collect(query map[string]any) []T` | The data of every pattern that matches, in the [order of a list](/reference/matching.html#the-order-of-a-list), or `nil` if none does. |
| `CollectExact(query map[string]any) []T` | The data of every pattern that matches and has every key the query has a value for, in the order of `Find`, or `nil` if none does. |
| `Matches(query map[string]any) []Entry[T]` | An entry for every pattern that matches, in the [order of `Matches`](/reference/matching.html#the-order-of-matches), so the first is the one `Find` gives; or `nil` if none matches. |
| `Get(pattern map[string]any) (T, bool, error)` | The data stored at exactly the pattern, and whether it holds any. |
| `Remove(pattern map[string]any) (bool, error)` | Clears the data stored at exactly the pattern. Gives `true` if it held data, and `false` if it held none. |
| `List(part map[string]any) ([]Entry[T], error)` | An entry for every pattern that has every pair of `part`, in the order of a list, or `nil` if there is none. A `nil` or empty part lists every pattern. |
| `ListExact(part map[string]any) ([]Entry[T], error)` | As `List`, giving only the patterns that have no keys other than those of `part`. A `nil` or empty part gives the empty pattern's entry, if it holds data. |
| `String() string` | The patterns and their data, one line for each pattern, in the order of a list, in the line format of [`toString`](/reference/javascript.html#tostringformatter), with each value written so that its type shows. The data is written as `fmt.Sprint` writes it, in angle brackets. It makes a `*Router[T]` an `fmt.Stringer`, so `fmt.Println` prints the patterns. |
| `MarshalJSON() ([]byte, error)` | The entries of `List(nil)`, as a JSON array, each value of a pattern a JSON string, number, or boolean, which is `[]` for a router that holds nothing. The options are not written. |
| `UnmarshalJSON(data []byte) error` | Replaces the router's patterns with the entries in `data`, added in order, and keeps its options. See [JSON](#json). |

`Find`, `FindExact`, `Collect`, `CollectExact`, and `Matches` never fail: nothing matches a `nil` query. A value of `part` is had exactly, or is `"*"` for any value. `Get`, `Remove`, `List`, and `ListExact` have a glob as itself, and an interval by any of its spellings, at a key where that matcher works.

`Remove` also takes out of the router's tree every node that holds no data and leads to none. After a pattern is added and removed, the router is as if the pattern had never been added, with one exception. An interval is one value however it is written, and its node keeps the spelling it was last added with. If the removed pattern shares that node with a pattern that stays, the node keeps the removed pattern's spelling, and `String` and `List` show it.

```go
pm := patrun.New[string]()
err := errors.Join(
	pm.Add(map[string]any{}, "ROOT"),
	pm.Add(map[string]any{"a": 1}, "A"),
	pm.Add(map[string]any{"b": 2}, "B"),
)
if err != nil {
	panic(err)
}

pm.Collect(map[string]any{"a": 1, "b": 2}) // → ["ROOT", "A", "B"]
pm.Matches(map[string]any{"a": 1})         // → [{"pattern":{"a":1},"data":"A"},{"pattern":{},"data":"ROOT"}]
pm.Matches(map[string]any{"a": "1"})       // → [{"pattern":{},"data":"ROOT"}]
pm.ListExact(map[string]any{"a": 1})       // → [{"pattern":{"a":1},"data":"A"}]
pm.Get(map[string]any{"b": 2})             // → "B"
pm.Get(map[string]any{"b": "2"})           // → not found
pm.Remove(map[string]any{"b": 2})          // → true
pm.Remove(map[string]any{"b": 2})          // → false
fmt.Sprintf("%q", pm.String())             // → " -> <ROOT>\na=1 -> <A>"
```

The rules that decide a match are those of [How a match is chosen](/reference/matching.html), and the patterns a method takes are in [What patterns and queries hold](/reference/values.html#in-go).

## `Entry[T]`

<!-- test: skip a type declaration, quoted from the package -->
```go
type Entry[T any] struct {
	Pattern map[string]any `json:"pattern"`
	Data    T              `json:"data"`
}
```

One pattern and its data, as `Matches`, `List`, and `ListExact` give them. Each value of `Pattern` is a `string`, a `float64`, or a `bool`, whatever type of number was added.

## Errors

`Add`, `Get`, `Remove`, `List`, and `ListExact` return an error for a pattern `Add` cannot take, and `NewWith` for options it cannot take. Each error wraps one of these, which `errors.Is` tests:

| Error | Returned for |
|---|---|
| `ErrNilPattern` | a `nil` pattern, given to `Add`, `Get`, or `Remove`; an entry whose pattern is `null` or missing, given to `UnmarshalJSON` |
| `ErrEmptyKey` | a pattern or a part with the empty string as a key, given to `Add`, `Get`, `Remove`, `List`, `ListExact`, or `UnmarshalJSON` |
| `ErrValue` | a pattern or a part with a value that is not a value, given to `Add`, `Get`, `Remove`, `List`, or `ListExact`; an entry whose pattern has a value that is not a JSON string, number, or boolean, given to `UnmarshalJSON` |
| `ErrNilRouter` | `Add` or `UnmarshalJSON` called on a `nil` `*Router[T]` |
| `ErrEmptyOptionKey` | an `Order`, `GexKeys`, or `IntervalKeys` that names the empty string, given to `NewWith` |
| `ErrRepeatedOptionKey` | an `Order`, `GexKeys`, or `IntervalKeys` that names a key twice, given to `NewWith` |
| `ErrNoData` | an entry with no `data` member, given to `UnmarshalJSON` |

The text of an error is `patrun: <Method>: ` and then what is wrong, as in `patrun: Add: the pattern must be a map, not nil`. The error for a value names the key and says what the value was, as in `patrun: Add: the value of the key "a" must be a string, a number or a boolean, not nil`. What is a value is in [What patterns and queries hold](/reference/values.html#in-go).

```go
pm := patrun.New[string]()

err := pm.Add(nil, "X")
errors.Is(err, patrun.ErrNilPattern) // → true
err = pm.Add(map[string]any{"": 1}, "X")
errors.Is(err, patrun.ErrEmptyKey) // → true
err = pm.Add(map[string]any{"a": nil}, "X")
errors.Is(err, patrun.ErrValue) // → true
err.Error()                     // → patrun: Add: the value of the key "a" must be a string, a number or a boolean, not nil
pm.List(nil)                    // → []
```

## JSON

`json.Marshal` of a `*Router[T]` gives its entries in the order of `List`, as a JSON array of `{"pattern":{...},"data":...}`. The JSON means what `JSON.stringify` gives for a router of the JavaScript package with the same patterns and data, and each reads the other's, with one exception: data that is a `nil` pointer, map, or slice is written as `null`, which the JavaScript package's `add` refuses. The bytes can differ in two ways. `encoding/json` writes `<`, `>`, `&`, U+2028, and U+2029 in a string as escapes, so a pattern with the interval `>5` is written as `\u003e5`. It also writes the keys of a pattern in the order of their text, where JavaScript writes the keys that are whole numbers first.

A key or a value of a pattern that is not valid UTF-8 does not come back as it was. `encoding/json` writes U+FFFD in place of each bad byte, as it does in any string.

Give `json.Marshal` the pointer to a router, as `New` and `NewWith` return it. The methods are on `*Router[T]`, so `encoding/json` does not call `MarshalJSON` for a `Router[T]` value that is not addressable, and writes it as `{}`. `go vet` reports a `Router[T]` that is passed or copied by value, as it reports a copied `sync.Mutex`, so it reports the first call here:

```go
held := patrun.Router[string]{}

byValue, _ := json.Marshal(held)
string(byValue) // → {}

byPointer, _ := json.Marshal(&held)
string(byPointer) // → []
```

`json.Unmarshal` into a router replaces its patterns with the entries it reads, added in order, and keeps the router's options. The JSON `null` changes nothing. An entry whose `data` is `null` holds the zero `T`. `UnmarshalJSON` returns an error for text that is not such an array, for an entry with no `data` member, for an entry whose pattern is `null`, missing, or has the empty string as a key, for a value of a pattern that is not a string, a number, or a boolean, and for a `nil` router. A value of a pattern is read in its type: a JSON string as a `string`, a number as a `float64`, and `true` and `false` as a `bool`. A `null`, an array, or an object is not a value, and neither is a number too large for a `float64`. A `null` is not read as the empty string, which a pattern can have as a value. If it returns an error, the router is unchanged.

```go
pm := patrun.New[string]()
err := pm.Add(map[string]any{"a": 1, "b": "x", "c": true}, "A")
if err != nil {
	panic(err)
}

text, _ := json.Marshal(pm)
string(text) // → [{"pattern":{"a":1,"b":"x","c":true},"data":"A"}]

copied := patrun.New[string]()
json.Unmarshal(text, copied)                               // → <nil>
copied.Find(map[string]any{"a": 1, "b": "x", "c": true})   // → "A"
copied.Find(map[string]any{"a": "1", "b": "x", "c": true}) // → not found

err = json.Unmarshal([]byte(`[{"pattern":{"b":2}}]`), copied)
errors.Is(err, patrun.ErrNoData) // → true
err = json.Unmarshal([]byte(`[{"pattern":{"b":null},"data":"B"}]`), copied)
errors.Is(err, patrun.ErrValue)                          // → true
copied.Find(map[string]any{"a": 1, "b": "x", "c": true}) // → "A"
```

## Calls from many goroutines

A router has no lock. `Find`, `FindExact`, `Collect`, `CollectExact`, `Matches`, `Get`, `List`, `ListExact`, `String`, and `MarshalJSON` only read it, on the zero value too, so any number of goroutines may call them at once. `Add`, `Remove`, and `UnmarshalJSON` change it, and must not run at the same time as any other call. Add the patterns first and then share the router, or guard it with a `sync.RWMutex`.

## Where Go differs from JavaScript

| JavaScript | Go |
|---|---|
| A pattern's values are strings, numbers, or booleans | A pattern is a `map[string]any`, whose values are strings, booleans, or numbers of [the Go types that are values](/reference/values.html#in-go), each number held as a `float64` |
| Data is anything but `null` and `undefined` | Data is a `T`, any type |
| `find` gives `null` when nothing matches | `Find` gives the zero `T` and `false` |
| `add` returns the router, for chaining | `Add` returns an error |
| A method throws a `TypeError` | A method returns an error |
| `patrun(options)` | `New`, or `NewWith(opts)` |
| `gex: ['name']`, `interval: ['size']` | `GexKeys`, `IntervalKeys` |
| `toString`, and `console.log` | `String`, and `fmt.Println` |
| `toTree` | none |
| `JSON.stringify(router)` | `json.Marshal(router)`, which means the same, though its bytes can differ, as [JSON](#json) says |
| A message names the method in lower case, as `patrun: add:` | A message names the method as Go spells it, as `patrun: Add:` |

The answers are the same: a router of each, given the same patterns, gives the same data for the same query. The one exception is a glob too large for Go's `regexp` package to compile, which the Go module holds as an exact value, as [`Options`](#options) says. Go orders keys as Go compares strings, which for UTF-8 is by code point, as JavaScript's order is.
