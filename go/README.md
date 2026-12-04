# patrun (Go)

A fast pattern matcher on `map[string]string` properties.

**Version:** `0.1.0` (exported as the `patrun.Version` constant in `patrun.go`).

This is the Go port of the [JavaScript / TypeScript `patrun`
package](../README.md). The behavior matches the JS version except for
points called out in the
[Explanation](#explanation-design-notes-and-go-specific-caveats)
section.

---

## Tutorial: your first patrun

Install:

```sh
go get github.com/rjrodger/patrun/go
```

Register a few patterns and look one up:

```go
package main

import (
    "fmt"

    patrun "github.com/rjrodger/patrun/go"
)

func s(v string) *string { return &v }

func main() {
    pm := patrun.New()
    pm.Add(map[string]string{"a": "1"},               s("A"))
    pm.Add(map[string]string{"a": "1", "b": "1"},     s("B"))
    pm.Add(map[string]string{"a": "1", "b": "2"},     s("C"))

    if d, ok := pm.Find(map[string]string{"a": "1"}); ok {
        fmt.Println(*d) // "A"
    }

    // unknown keys in the query are ignored
    if d, ok := pm.Find(map[string]string{"a": "1", "z": "9"}); ok {
        fmt.Println(*d) // "A"
    }

    // more specific patterns win
    if d, ok := pm.Find(map[string]string{"a": "1", "b": "2"}); ok {
        fmt.Println(*d) // "C"
    }

    // no match
    if _, ok := pm.Find(map[string]string{"a": "2"}); !ok {
        fmt.Println("no match")
    }
}
```

The router stores patterns in a tree keyed by sorted property names,
so `Find` makes the minimum number of comparisons needed to pick out
the most specific match.

Data is held as `*string`. `nil` is no data: a pattern with none holds
nothing and is never found, so `Add` with `nil` clears a pattern. The
empty string is data like any other. The helper
`s := func(v string) *string { return &v }` is just a convenience.

---

## How-to guides

### Pick the most specific match

This is the default behavior of `Find`:

```go
pm := patrun.New()
pm.Add(map[string]string{"a": "1"},                       s("A"))
pm.Add(map[string]string{"a": "1", "b": "1"},             s("AB"))

pm.Find(map[string]string{"a": "1", "b": "1"}) // -> "AB"
pm.Find(map[string]string{"a": "1", "b": "9"}) // -> "A"  (falls back)
pm.Find(map[string]string{"a": "1"})           // -> "A"
```

Property names are checked in alphabetical order, so `{a, b}` and
`{b, a}` produce the same tree.

The pattern with the most matched pairs wins, even when its keys come
later in the alphabet. Alphabetical order only decides between
patterns with the same number of pairs:

```go
pm := patrun.New()
pm.Add(map[string]string{"a": "1"},                       s("A"))
pm.Add(map[string]string{"b": "2", "c": "3"},             s("BC"))

pm.Find(map[string]string{"a": "1", "b": "2", "c": "3"}) // -> "BC" (two pairs beat one)
pm.Find(map[string]string{"a": "1", "b": "2"})           // -> "A"
```

A pattern key must be present in the query to match. A pattern with an
empty-string value, or a `*`, does not match a query that lacks the
key.

### Know which pattern wins when several match

For any query, the patterns that match it come in one order, and `Find`
gives the first. The order does not depend on the order in which the
patterns were added. It is decided by these three tests, in turn:

1. The pattern with more pairs comes first.
2. Of patterns with as many pairs, the one whose keys come first: the
   keys of each, in alphabetical order, are compared one by one.
3. Of patterns with the same keys, the one with an exact value at the
   first key where the other has a `"*"`.

Two different patterns that match the same query always differ in one
of the three, so there is never a tie. With `Gex` or `Interval` on,
test 3 has more steps: at the first key where two patterns differ, an
exact value comes first, then a glob, then an interval, then `"*"`, and
of two globs or two intervals the narrower. That holds for patterns that
have no key in common too. Test 2 decides between them, with the keys
in alphabetical order unless you say which come first: see
[Choose which keys come first](#choose-which-keys-come-first).

```go
pm := patrun.New()
pm.Add(map[string]string{"b": "2"},           s("B"))
pm.Add(map[string]string{"a": "1"},           s("A"))
pm.Add(map[string]string{"b": "2", "c": "3"}, s("BC"))
pm.Add(map[string]string{"a": "1", "d": "4"}, s("AD"))

pm.Find(map[string]string{"a": "1", "b": "2"})                     // -> "A"   a comes before b
pm.Find(map[string]string{"a": "1", "b": "2", "c": "3", "d": "4"}) // -> "AD"  a, d comes before b, c
```

The order between two unrelated patterns is fixed, but it is only
alphabetical. If a query that matches both should get something else,
say so with a pattern for the two together. It has more pairs, so it
wins:

```go
pm.Add(map[string]string{"a": "1", "b": "2"}, s("A-AND-B"))
pm.Find(map[string]string{"a": "1", "b": "2"}) // -> "A-AND-B"
```

Keys are compared as Go compares strings, which for UTF-8 is by code
point, so upper case comes before lower case: `Z` before `a`.

### Choose which keys come first

Test 2 above compares keys in alphabetical order. If some keys should
decide before the others, name them in `Options.Order`. They come
first, in the order you give, and every other key comes after them, in
alphabetical order as before:

```go
plain := patrun.New()
plain.Add(map[string]string{"cmd": "list"}, s("CMD"))
plain.Add(map[string]string{"srv": "user"}, s("SRV"))

plain.Find(map[string]string{"cmd": "list", "srv": "user"}) // -> "CMD"  cmd comes before srv

pm := patrun.New(patrun.Options{Order: []string{"srv"}})
pm.Add(map[string]string{"cmd": "list"}, s("CMD"))
pm.Add(map[string]string{"srv": "user"}, s("SRV"))

pm.Find(map[string]string{"cmd": "list", "srv": "user"}) // -> "SRV"  srv comes first
```

With `Order: []string{"srv", "role"}` the key order is `srv`, then
`role`, then the rest alphabetically. So of two patterns with as many
pairs, one that has `srv` comes before one that lacks it.

The key order is all that the option changes. A pattern with more
pairs still comes first, whatever its keys, and so does the narrower of
two patterns:

```go
pm.Add(map[string]string{"cmd": "list", "role": "admin"}, s("CMD-ROLE"))

pm.Find(map[string]string{"cmd": "list", "role": "admin", "srv": "user"})
// -> "CMD-ROLE"  two pairs beat one
```

Test 3 looks at the keys in the same order. Of two patterns with the
same keys, the one with an exact value at the first key in the order
comes first:

```go
stars := patrun.New(patrun.Options{Order: []string{"srv"}})
stars.Add(map[string]string{"cmd": "list", "srv": "*"}, s("ANY-SRV"))
stars.Add(map[string]string{"cmd": "*", "srv": "user"}, s("ANY-CMD"))

stars.Find(map[string]string{"cmd": "list", "srv": "user"}) // -> "ANY-CMD"  exact at srv
```

With no order the first key is `cmd`, and the answer is `"ANY-SRV"`.

A router keeps the order it was made with: `New` copies the slice. It
is the order in which `Collect` and `List` give patterns, and the order
of the keys that `String` prints.

`Order` names each key once, and a key is not the empty string. `New`
panics for any other order, as `Add` does for a pattern it cannot take.
It may name keys that no pattern has, which changes nothing.

### Require all keys to match

`FindExact` only returns data when the pattern has every key of the
query, and matches it:

```go
pm := patrun.New()
pm.Add(map[string]string{"a": "1"},           s("A"))
pm.Add(map[string]string{"a": "1", "b": "1"}, s("AB"))

pm.FindExact(map[string]string{"a": "1"})           // -> "A"
pm.FindExact(map[string]string{"a": "1", "b": "1"}) // -> "AB"
pm.FindExact(map[string]string{"a": "1", "b": "9"}) // -> not found
pm.FindExact(map[string]string{"a": "1", "z": "9"}) // -> not found: no pattern has both a and z
```

### Require a key, whatever its value

A pattern value of `"*"` takes any value. The query must have the key,
and it does not matter what its value is:

```go
pm := patrun.New()
pm.Add(map[string]string{"role": "math", "cmd": "sum"}, s("SUM"))
pm.Add(map[string]string{"role": "math", "cmd": "*"},   s("ANY"))

pm.Find(map[string]string{"role": "math", "cmd": "sum"})     // -> "SUM"  an exact value comes first
pm.Find(map[string]string{"role": "math", "cmd": "product"}) // -> "ANY"
pm.Find(map[string]string{"role": "math", "cmd": ""})        // -> "ANY"  the empty string is a value
pm.Find(map[string]string{"role": "math"})                   // -> not found: no cmd
```

This needs no option, and means the same when `Gex` is on. A star
counts as a matched pair, so the pattern with the most pairs still
wins. Between patterns with the same keys, the one with an exact value
comes before the one with a star.

### Collect every match along the path

`Collect` returns the data of every pattern that matches, a pattern
before those that add pairs to it:

```go
pm := patrun.New()
pm.Add(map[string]string{},                              s("ROOT"))
pm.Add(map[string]string{"a": "1"},                      s("A"))
pm.Add(map[string]string{"a": "1", "b": "1"},            s("AB"))
pm.Add(map[string]string{"a": "*", "b": "1"},            s("SB"))

pm.Collect(map[string]string{"a": "1", "b": "1"})
// -> ["ROOT", "A", "AB", "SB"]
```

`CollectExact` returns only the patterns that have every key of the
query, in the order `Find` would pick them. The first is what
`FindExact` returns:

```go
pm.CollectExact(map[string]string{"a": "1", "b": "1"})
// -> ["AB", "SB"]
```

### Match values with glob expressions

Enable the `gex` matcher to use `*` and `?` wildcards within pattern
values:

```go
pm := patrun.New(patrun.Options{Gex: true})
pm.Add(map[string]string{"a": "10"},                 s("A"))
pm.Add(map[string]string{"a": "1*"},                 s("AA"))
pm.Add(map[string]string{"a": "*"},                  s("AAA"))
pm.Add(map[string]string{"b": "1", "c": "x*y"},      s("BC"))

pm.Find(map[string]string{"a": "10"})                // -> "A"    exact
pm.Find(map[string]string{"a": "12"})                // -> "AA"   glob
pm.Find(map[string]string{"a": "2"})                 // -> "AAA"  star
pm.Find(map[string]string{"b": "1", "c": "xhy"})     // -> "BC"   exact + glob
```

A `*` on its own is not a glob. It is the star of
[Require a key, whatever its value](#require-a-key-whatever-its-value),
which is the same with or without `Gex`.

The most-specific rule applies as usual: a glob match counts as a
matched pair, so the pattern with the most pairs wins. Between
patterns with the same number of pairs, an exact value beats a glob,
and a glob beats the star.

Of two globs for the same key that both match, the narrower wins,
whichever was added first. A glob is narrower than another when it
takes only values that the other takes too. The globs of a key come
in this order:

1. The glob with more fixed characters comes first.
2. Then the one with more `?`s.
3. Then the one with fewer `*`s.
4. Then the one whose text comes first.

```go
pm := patrun.New(patrun.Options{Gex: true})
pm.Add(map[string]string{"a": "a*"},  s("STARTS-A"))
pm.Add(map[string]string{"a": "ab*"}, s("STARTS-AB"))
pm.Add(map[string]string{"a": "a?"},  s("A-AND-ONE"))
pm.Add(map[string]string{"a": "*a*"}, s("HAS-A"))

pm.Find(map[string]string{"a": "abc"}) // -> "STARTS-AB"  two fixed characters
pm.Find(map[string]string{"a": "ax"})  // -> "A-AND-ONE"  a? before a*
pm.Find(map[string]string{"a": "axy"}) // -> "STARTS-A"   a* before *a*
pm.Find(map[string]string{"a": "xa"})  // -> "HAS-A"
```

`**` is a star itself and `*?` a question mark itself. They are fixed
characters like any other. Where neither of two globs is the narrower,
as with `1*` and `*2`, the order is still fixed, by these same tests.

A glob must be valid UTF-8 to be compiled. A value with `*` or `?`
that is not valid UTF-8 is an exact value instead.

### Match numeric intervals

Enable the `Interval` matcher for numeric-range pattern values:

```go
pm := patrun.New(patrun.Options{Interval: true})
pm.Add(map[string]string{"x": "<10"},     s("low"))
pm.Add(map[string]string{"x": "[10,20]"}, s("mid"))
pm.Add(map[string]string{"x": ">20"},     s("high"))

pm.Find(map[string]string{"x": "5"})  // -> "low"
pm.Find(map[string]string{"x": "15"}) // -> "mid"
pm.Find(map[string]string{"x": "42"}) // -> "high"
```

Supported forms include `>n`, `>=n`, `<n`, `<=n`, `=n`, ranges with
brackets `[a,b]` / `(a,b)`, joined comparisons `>=10&<20`, alternations
`<10||>20`, and the dotted form `10..20`.

A value needs an operator or a range to be an interval. A number on its
own, such as `10` or `1.0`, is an exact value, and is matched as text:
write `=10` to match the number.

A query's value matches an interval when it is a number in it. It is a
number only when the whole of it is a decimal number: an optional sign,
digits with an optional fraction, and an optional exponent, as in `15`,
`-1.5` or `2e3`. A value with spaces, or with anything after the
number, is no number, so `"15 "` and `"15px"` match no interval. Neither
do `Infinity`, `inf`, `NaN`, hexadecimal such as `0x1p4`, or underscores
such as `1_000`, though `strconv.ParseFloat` takes them. The numbers in
a pattern are read the same way, and a value with any other is an exact
value.

An exact value beats an interval, and an interval beats the star. Of two
intervals for the same key that both match, the narrower wins, whichever
was added first. The intervals of a key come in this order:

1. An interval with two ends, then one that goes on for ever one way,
   such as `>10`, then one with a gap, such as `<10||>20`.
2. With two ends, the shorter first, and one number before any. One way
   for ever, the one that starts further along: `>20` before `>10`. With
   a gap, the longer gap first.
3. Then the one with fewer of its ends included: `(10,20)`, then
   `[10,20)`, then `[10,20]`.

```go
pm := patrun.New(patrun.Options{Interval: true})
pm.Add(map[string]string{"x": ">10"},     s("OVER-10"))
pm.Add(map[string]string{"x": "[10,20]"}, s("TEN-TO-TWENTY"))
pm.Add(map[string]string{"x": "[14,16]"}, s("AROUND-15"))
pm.Add(map[string]string{"x": "=15"},     s("FIFTEEN"))

pm.Find(map[string]string{"x": "15"}) // -> "FIFTEEN"
pm.Find(map[string]string{"x": "16"}) // -> "AROUND-15"
pm.Find(map[string]string{"x": "18"}) // -> "TEN-TO-TWENTY"
pm.Find(map[string]string{"x": "30"}) // -> "OVER-10"
```

Where neither of two intervals is the narrower, the order is still
fixed: by these tests, and then by their numbers, the lower first.

An interval can be written in more than one way: `[10,20]`, `10..20`
and `>=10&<=20` are one pattern. Adding it again, however written,
replaces its data, and `Remove` and `List` find it by any spelling. `=1`
and `[1,1]` take the same number with different tests, and are two
patterns.

### Both at once

`Gex` and `Interval` can be enabled together:

```go
pm := patrun.New(patrun.Options{Gex: true, Interval: true})
```

A value can then match a glob and an interval for the same key, as `15`
matches `1*` and `[10,20]`. Every glob comes before every interval.

### List every registered pattern

Pass an empty map (or `nil`) to `List` to dump all stored patterns:

```go
for _, e := range pm.List(nil) {
    fmt.Printf("%v -> %s\n", e.Pattern, e.Data)
}
```

Pass a partial pattern to filter the list:

```go
pm := patrun.New()
pm.Add(map[string]string{"a": "1", "b": "1"}, s("B1"))
pm.Add(map[string]string{"a": "1", "b": "2"}, s("B2"))

pm.List(map[string]string{"a": "1"})
// -> [{a:1 b:1 -> B1}, {a:1 b:2 -> B2}]
```

A `"*"` in the partial pattern asks only that a pattern has the key:

```go
pm.List(map[string]string{"b": "*"})
// -> every pattern that has a b
```

A value of the partial pattern is had exactly, or is `"*"`. It is never
a test of other values: with `Gex` on, `"a": "x*"` lists the patterns
that have the glob `x*` itself, and not those with values that `x*`
would take. An interval is asked for by any of its spellings. Omitted
keys are *not* equivalent to a wildcard — you must specify each key you
want to filter on. A partial pattern with the empty string as a key
lists nothing, as no pattern has that key. The empty pattern has no
pairs, so it is listed only when the partial pattern has none.

Patterns are listed key by key, in the router's key order, and
the values of a key in ranking order: the exact values, whole numbers
first, in numeric order, and then the others as text; then the globs;
then the intervals; then `"*"`. A pattern comes before those that add
pairs to it. The order never depends on the order of adding:

```go
pm := patrun.New()
pm.Add(map[string]string{"a": "x"},  s("X"))
pm.Add(map[string]string{"a": "10"}, s("TEN"))
pm.Add(map[string]string{"a": "*"},  s("ANY"))
pm.Add(map[string]string{"a": "9"},  s("NINE"))

pm.List(nil)
// -> NINE, TEN, X, ANY
```

An exact value that is asked for is looked up, however many values its
key has. A glob or an interval that is asked for is looked for among
those of its key, one at a time. A key that is not asked for, or is
asked for with `"*"`, has each of its values looked into. A branch whose
patterns have too few pairs for those still asked for is left.

### Get the data of one pattern

`Find` answers for a query: it gives the data of the pattern that
matches best. To ask what one pattern itself holds, use `Get`:

```go
pm := patrun.New(patrun.Options{Gex: true})
pm.Add(map[string]string{"cmd": "list"}, s("LIST"))
pm.Add(map[string]string{"cmd": "l*"},   s("L-GLOB"))
pm.Add(map[string]string{"cmd": "*"},    s("ANY"))

pm.Find(map[string]string{"cmd": "load"}) // -> "L-GLOB", true  the pattern that matches
pm.Get(map[string]string{"cmd": "load"})  // -> nil, false      no pattern is cmd:load
pm.Get(map[string]string{"cmd": "l*"})    // -> "L-GLOB", true  the pattern with that glob
pm.Get(map[string]string{"cmd": "*"})     // -> "ANY", true     the pattern with the star
pm.Get(map[string]string{"cmd": "list"})  // -> "LIST", true
```

`Get` gives the data of exactly the pattern it is given, and whether
that pattern holds any: not a pattern with fewer pairs, which `Find`
would settle for, nor one with more, which `List` would give. A glob
and the `"*"` are asked for as themselves, and an interval by any of
its spellings.

It goes down the tree by the pattern's own pairs, as `Add` does. An
exact value is looked up, however many values its key has. Like `Find`,
it passes over the keys that come before each of the pattern's own, and
it looks for a glob or an interval among those of its key one at a
time.

`Get` is only asked, so it does not panic: for `nil`, and for a map
with the empty string as a key, it gives `nil` and `false`.

### Remove a pattern

```go
pm.Remove(map[string]string{"a": "1", "b": "1"})
```

`Remove` clears the data of exactly the pattern it is given. A pattern
that was never added changes nothing, and sibling patterns under the
same tree prefix are unaffected. `Add` with `nil` data does the same:

```go
pm.Add(map[string]string{"a": "1", "b": "1"}, nil) // as Remove
```

### Give `Add` a pattern it can take

A pattern is a map that is not `nil`, and none of its keys is the empty
string. `Add` and `Remove` panic if given anything else, as
`http.ServeMux.Handle` does for a pattern it cannot take, and leave the
router as it was:

```go
pm.Add(nil, s("X"))                            // panics
pm.Add(map[string]string{"": "1"}, s("X"))     // panics
pm.Add(map[string]string{}, s("ROOT"))         // fine: the empty pattern, which matches every query
pm.Add(map[string]string{"a": ""}, s("EMPTY")) // fine: the empty string is a value
```

A query may be any map. Nothing matches a `nil` query, not even the
empty pattern. A key that is the empty string is one that no pattern
has: `Find` passes over it, and `FindExact` finds nothing.

### Share a router between goroutines

A `Patrun` has no lock. `Find`, `FindExact`, `Collect`, `CollectExact`,
`Get`, `List`, `String` and `ToJSON` only read it, so any number of
goroutines may call them at once. `Add` and `Remove` change it, and must not run at
the same time as any other call.

Most routers are built once and then only read, which needs nothing
more: add the patterns, then share the router. If patterns change
while it is in use, guard it:

```go
var mu sync.RWMutex

mu.RLock()
data, ok := pm.Find(query)
mu.RUnlock()

mu.Lock()
pm.Add(pattern, data)
mu.Unlock()
```

### Inspect the tree

`String()` (also satisfies `fmt.Stringer`) renders the tree as a flat
list of patterns and their data:

```go
fmt.Println(pm.String())
// a=1 -> <A>
// a=1, b=1 -> <AB>
```

`ToJSON()` returns the raw internal tree as JSON, useful for
debugging. It uses the names that the JS version's `toJSON` gives, so
the two trees can be compared: `k` is a node's key, `v` the node of
each value of the key, `g` the matchers' values for it, `s` the skip
path, and `d` the data, written in that order.

The values of a key are written in the order that `List` gives them,
and the matchers' values in ranking order. So the text is the same for
the same patterns and data, in whatever order they were added, and two
routers can be compared by it. An interval that was written in more
than one way shows as it was last written.

---

## Reference

### `func New(opts ...Options) *Patrun`

Construct a new router. Pass at most one `Options` (the variadic form
keeps the no-arg call ergonomic). `New` panics if `Options.Order` names
a key twice, or names the empty string.

`Router` is another name for `Patrun`: the name that the TypeScript
port, as `PatrunRouter`, and the definition in [`spec/`](../spec/) give
it. It is an alias, so a `*patrun.Router` is a `*patrun.Patrun`.

### `Options`

```go
type Options struct {
    Gex      bool     // enable glob matching on values that have a * or ? in them
    Interval bool     // enable numeric interval matching on values
    Order    []string // the keys that come first in the key order
}
```

`Order` names the keys that come first in the router's key order,
in the order given. Every other key comes after them, in alphabetical
order. See [Choose which keys come first](#choose-which-keys-come-first).

### Methods on `*Patrun`

| Method                                                 | Description                                                              |
| ------------------------------------------------------ | ------------------------------------------------------------------------ |
| `Add(pattern map[string]string, data *string) *Patrun` | Register a pattern. Returns the receiver for chaining. With `nil` data, clears the pattern as `Remove` does. Panics if the pattern is `nil` or has the empty string as a key. |
| `Find(query map[string]string) (*string, bool)`        | Most-specific match; falls back to wider matches. Unknown keys ignored. Nothing matches a `nil` query. |
| `FindExact(query map[string]string) (*string, bool)`   | Exact match — the pattern must have every key of the query.              |
| `Collect(query map[string]string) []string`            | The data of every pattern that matches, a pattern before those that add pairs to it. |
| `CollectExact(query map[string]string) []string`       | The data of every pattern that matches and has every key of the query, in the order of `Find`. |
| `Get(pattern map[string]string) (*string, bool)`       | The data stored at exactly the given pattern, and whether it holds any. Does not panic: `nil`, and a map with the empty string as a key, hold nothing. |
| `List(part map[string]string) []ListEntry`             | All registered patterns, optionally filtered by a partial pattern. `nil` lists them all. |
| `Remove(pattern map[string]string)`                    | Clear the data stored at exactly the given pattern. Panics as `Add` does. |
| `String() string`                                      | Human-readable rendering of all registered patterns.                     |
| `ToJSON() string`                                      | JSON of the internal tree (debugging). The same text for the same patterns and data, whatever the order of adding. |
| `Top() *keymap`                                        | Internal tree root (debugging).                                          |

### `ListEntry`

```go
type ListEntry struct {
    Pattern map[string]string
    Data    string
}
```

`Entry` is another name for `ListEntry`: the name that the TypeScript
port, as `PatrunEntry`, and the definition give it. It is an alias, so a
`[]patrun.Entry` is a `[]patrun.ListEntry`.

### Matcher extension points

`Patrun` consults a slice of `Matcher`s to recognise non-literal
pattern values. Built-ins are `GexMatcher` (enabled by `Options.Gex`)
and `IntervalMatcher` (enabled by `Options.Interval`).

```go
type Matcher interface {
    Make(key, fix string) (MatchValue, bool)
}

type MatchValue interface {
    Match(val string) bool
    Same(other MatchValue) bool
    Kind() string
    Fix() string
    Keymap() *keymap
    SetKeymap(km *keymap)
}
```

### Constants

```go
const Version = "0.3.0"
```

---

## Explanation: design notes and Go-specific caveats

`patrun` is a decision-tree builder for code that would otherwise grow
a long `if`/`else` chain over property values — sales-tax rules,
plugin dispatch, request routing. The two rules that drive every
behavior are:

1. More specific matches win. "More specific" means more matched
   key/value pairs, not pattern insertion order.
2. Property names are compared in alphabetical order, so the tree
   layout is independent of how callers build the pattern map. This
   order decides between matches with the same number of pairs. When
   the names are the same, a match on an exact value comes before a
   match on a `*`. `Options.Order` puts the names you choose before
   the others in that order.

Together the rules put the patterns that match a query in one order,
with no ties, so `Find` has one answer and it never depends on the
order of adding. The order always puts the narrower pattern first: one
that has every pair of another, or, where the other has a `*`, the key.
[`spec/`](../spec/) proves both for exact values and the `*`.

**Why `map[string]string` instead of `map[string]any`?** The original
JS API coerces all keys and values to strings before storing them, so
the Go port commits to that contract at the type level. Numeric and
boolean keys are the caller's responsibility to format consistently
(e.g. `strconv.Itoa`, `strconv.FormatFloat`). The interval matcher
parses values back to `float64` at match time when enabled.

**Why `*string` for data?** Go has no `undefined`, so the port uses a
nil pointer to mean "no data here," as `null` and `undefined` do in the
JS implementation. This keeps the tree-walk logic identical. A tiny
helper (`func s(v string) *string { return &v }`) is enough to hide it
at call sites.

**Differences from the JS version.**

- The JS `add(pattern, data)` accepts arbitrary `data` (objects,
  functions, anything). The Go version stores a `*string`. To attach
  rich data, store a key into your own table.
- The JS version supports a `custom` callback passed to
  `patrun(custom)` that can rewrite patterns at insert time and wrap
  finds/removes. The Go port does not yet expose this; the matcher
  interface (`Matcher` / `MatchValue`) covers the most common use
  case (gex, intervals).
- The JS version exposes `inspect` as an alias for `toString`. Go
  uses `String()` (the `fmt.Stringer` convention) and `ToJSON()`.

**Why a tree at all?** A linear scan of N patterns is O(N) per
lookup. In the tree, `Find` follows only the branches that the query
matches. When one pattern accounts for all of the query's keys, that
is O(K) in the number of *distinct* keys in that pattern. When several
patterns match the same query, `Find` visits each of them to compare
their sizes, and stops as soon as no remaining branch could match more
pairs. For workloads with many patterns sharing a common prefix
(Seneca's plugin actions are the canonical example) this is a
significant win.

**Star paths.** When a pattern omits a key that a sibling pattern
includes, `add` builds an `s` ("star") branch that the lookup falls
back to. This is what lets `{a:1}` still match `{a:1, b:9}` even
though `b` was registered elsewhere — without it, more-specific
matches would shadow wider matches incorrectly. `Find` follows the
star branch as well as the matching value, and keeps the match with
more pairs, so a short pattern on an early key does not hide a longer
pattern on later keys.

---

## License

Copyright (c) 2013-2025, Richard Rodger and other contributors.
Licensed under [MIT](../LICENSE).
