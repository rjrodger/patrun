# Changes

What each release of the Go module changed. The npm package has its
own list in [ts/CHANGELOG.md](https://github.com/rjrodger/patrun/blob/master/ts/CHANGELOG.md).

## 0.6.0

A breaking change of the API, made in the npm package at the same time,
as its 11.0.0. A value keeps its type. The module took strings only: a
pattern and a query were each a `map[string]string`, so a number went
in as its text. Now a value is a string, a number or a boolean. The
number `1` and the string `"1"` are two values, and so are `true` and
`"true"`.

### Changed

- **Every `map[string]string` of the API is `map[string]any`.** This
  covers the patterns of `Add`, `Get` and `Remove`, the queries of
  `Find`, `FindExact`, `Collect`, `CollectExact` and `Matches`, the
  parts of `List` and `ListExact`, and `Entry.Pattern`. A map literal
  of strings compiles as it is once its type is changed. Write a number
  as a number where you meant one.

  ```go
  // before
  err := r.Add(map[string]string{"port": "80"}, "web")
  res, ok := r.Find(map[string]string{"port": "80"})

  // after
  err := r.Add(map[string]any{"port": 80}, "web")
  res, ok := r.Find(map[string]any{"port": 80})
  ```

- **A value is a string, a number, or a boolean.** The Go types taken
  are `string`, `bool`, `float64`, `float32`, `int`, `int8`, `int16`,
  `int32`, `int64`, `uint`, `uint8`, `uint16`, `uint32` and `uint64`.
  A number is held as a `float64`, so `1`, `int8(1)` and `1.0` are one
  value, and `-0` is held as `0`. A named type, `json.Number`, `nil`,
  a `uintptr`, a complex number, a pointer, a slice, a map and a struct
  are not values. Neither are NaN, the infinities and an integer that a
  `float64` cannot hold exactly, such as `int64(1<<53 + 1)`. Convert a
  named type to its underlying type before you add it.
- **`Add`, `Get`, `Remove`, `List` and `ListExact` refuse a value that
  is not one** with an error. `errors.Is` tells it as the new
  `ErrValue`, and its text names the key. In a query, such a key is as
  if the query lacked it.
- **A pattern that comes back holds `string`, `float64` and `bool`
  values.** This covers `List`, `ListExact`, `Matches` and
  `json.Marshal`. Read a number back with `v.(float64)`.
- **A glob takes strings only, and an interval numbers only.** The
  glob `1*` no longer takes the number `10`, and the interval `>5` no
  longer takes the string `"7"`. Give an interval's key a number in the
  query. A glob and an interval are still written as strings in a
  pattern, and a number or a boolean in a pattern is always an exact
  value.
- **`List` gives the values of a key by type.** The numbers come first
  in ascending order, then `false` and `true`, then the strings by code
  point. The globs, the intervals and the star follow, as before. A
  string of digits is a string now, so `"10"` comes before `"2"`, after
  every number.
- **`String` writes a value so that its type shows.** A number is
  written as JavaScript's `String` writes it: `1`, `1.5`, `1e+21`,
  `1e-7`. A string is written as its text, in double quotes when the
  text alone would read as a number or a boolean. So `{"a": 1}` is
  `a=1` and `{"a": "1"}` is `a="1"`. A string such as `"1.0"` or `"01"`
  stays bare, as no finite number is written that way. A string that
  begins with a double quote is written in double quotes too, and
  nothing is escaped. So the three characters `"1"` are written
  `a=""1""`, and a value written with a double quote first is always a
  string. A glob or an interval, after the `~`, is written as it is.
- **`UnmarshalJSON` reads a value in its JSON type**: a string, a
  number, or a boolean. A number with more digits than a `float64`
  holds is read as the nearest `float64`, as JavaScript's `JSON.parse`
  reads it. It refuses any other JSON value, and a number too large for
  a `float64`, with an error that `errors.Is` tells as `ErrValue`. JSON
  that 0.5.0 wrote holds every value as a string, so a router loaded
  from it holds the strings that 0.5.0 held.
- **`Find` reads the type of each value it meets.** On a router of
  2,000 patterns of strings, `Find` took about 10% longer than in
  0.5.0. A `FindExact` that found nothing took about 70% longer: it
  then reads the whole query once, to count the keys that have a value.
  `BenchmarkFind` and `BenchmarkFindExact` measure both.

## 0.5.0

A breaking change of the API, made in the npm package at the same time,
as its 10.0.0. No exported function or method panics now: each refusal
is a returned error. A panic in the data's own `MarshalJSON` or
`UnmarshalJSON` still passes on, and leaves the router as it was. A
router is generic in the type of its data, and its zero value is ready
to use. The answers of `Find`, `FindExact`, `Collect`, `CollectExact`,
`Get` and `List` do not change.

### Removed

- **The types `Patrun` and `ListEntry`, and their aliases.** `Router[T]`
  and `Entry[T]` replace them, with the data of type `T`.
- **`Top`**, which gave the tree. Nothing replaces it.
- **`ToJSON`**, which gave the tree as JSON. `json.Marshal` of a router
  now gives its entries (see below).
- **The exported matcher types**: `Matcher`, `MatchValue`, `GexMatcher`
  and `IntervalMatcher`. Globs and intervals are turned on with
  `Options`, as before.
- **The variadic `New`**, which took any number of `Options`, read only
  the first, and panicked on a bad `Order`. `New[T]()` takes none, and
  `NewWith[T](opts)` takes them and returns an error.
- **`Add` with nil data**, which cleared a pattern. `Remove` clears it.

### Changed

- **Data is held by value, of any type.** `Find` gave the pointer that
  `Add` was given, so a caller could write into the router through it.
  Now a method returns a copy. A caller who wants shared data chooses a
  pointer type for `T`.

  ```go
  // before
  p := patrun.New(patrun.Options{Gex: true})
  d := "A"
  p.Add(map[string]string{"a": "x*"}, &d)
  res, ok := p.Find(map[string]string{"a": "xy"}) // *string

  // after
  r, err := patrun.NewWith[string](patrun.Options{Gex: true})
  err = r.Add(map[string]string{"a": "x*"}, "A")
  res, ok := r.Find(map[string]string{"a": "xy"}) // string
  ```

- **`Add` returns an error, not the router**, so calls no longer chain.
  For a nil pattern or one with the empty string as a key it returned
  nothing and panicked. `Remove` panicked too.
- **`Get` returns `(T, bool, error)`.** It gave nil and false for a nil
  pattern or one with the empty string as a key. It now returns the
  error that `Add` returns.

  ```go
  // before
  res, ok := p.Get(pattern)
  // after
  res, ok, err := r.Get(pattern)
  ```

- **`Remove` returns `(bool, error)`**: true if the pattern held data,
  which is now cleared, and false if it held none. It also takes out of
  the tree every node that then holds no data and leads to none, so
  memory does not grow with cycles of adding and removing. Before, the
  nodes stayed.

  ```go
  // before
  p.Remove(pattern)
  // after
  removed, err := r.Remove(pattern)
  ```

- **`List` returns `([]Entry[T], error)`.** A nil part still lists every
  pattern. A part with the empty string as a key gave no entries; it now
  returns the error that `Add` returns.
- **`String` gives the patterns in the order of `List`.** It sorted the
  values of a key as text, so `a=10` came before `a=9`, where `List`
  gives 9 first. The format of a line does not change. Data is written
  as `fmt.Sprint` writes it.
- **`json.Marshal` of a router gives its entries**, in the order of
  `List`, as a JSON array of `{"pattern":{...},"data":...}`: the entries
  that the npm package's `toJSON` gives. `encoding/json` writes `<`,
  `>` and `&` in a string as escapes, so the bytes can differ from the
  npm package's, and mean the same. Give `json.Marshal` the pointer: a
  `Router[T]` value that is not addressable is still written as `{}`.
  It gave `{}` for the pointer too.
- **`Entry` has JSON tags**, so `json.Marshal` of one entry writes
  `"pattern"` and `"data"`, where `ListEntry` wrote `"Pattern"` and
  `"Data"`.
- **A key or a value that is not valid UTF-8 does not survive JSON.**
  `Add` takes it, and `json.Marshal` of the router writes U+FFFD in place
  of each bad byte, as `encoding/json` writes any string, so the pattern
  read back is not the pattern that was added.
- **The errors.** Each is wrapped with the name of the method, in the
  form `patrun: Add: the pattern must be a map, not nil`, and
  `errors.Is` tells it: `ErrNilPattern`, `ErrEmptyKey`, `ErrNilRouter`,
  `ErrEmptyOptionKey`, `ErrRepeatedOptionKey` and `ErrNoData`. On an
  error nothing changes.
- **A glob too large for the regexp package to compile** is an exact
  value, as one that is not valid UTF-8 is. Adding it panicked.
- `go.mod` no longer marks the gex requirement `// indirect`.

### Added

- **The zero value of a `Router` is an empty router**, ready to use. A
  nil `*Router` reads as an empty one, and its `Add` returns
  `ErrNilRouter`. Reading a zero router writes nothing to it.
- **`go vet` reports a `Router` that is copied**, as it reports a
  `sync.Mutex` that is copied: passed by value, assigned, or given to
  `json.Marshal` or `fmt.Println` as a value and not a pointer.
- **`NewWith`** checks `Order`, `GexKeys` and `IntervalKeys`: each must
  name no key twice and not the empty string. It copies them.
- **`Options.GexKeys` and `Options.IntervalKeys`** turn globs or
  intervals on at the keys they name alone. At any other key a value such
  as `x*` or `[1,2]` is an exact value. `*` still means any value at
  every key.
- **`Matches(query)`** gives an entry for every pattern that matches the
  query: the patterns whose data `Collect` gives, most specific first,
  so the data of the first is what `Find` gives.
- **`ListExact(part)`** lists the patterns that have exactly the keys of
  the part. With an empty or nil part it lists the empty pattern, if it
  holds data.
- **`UnmarshalJSON`** reads the entries that `MarshalJSON` writes into a
  router, in place of its patterns, and keeps its options. A value of a
  pattern must be a string: a `null` is refused, as a number is, and is
  not read as the empty string.
- The tests of the shared rows in `test/data/` run the operations
  `matches`, `listexact` and `string`, the result of a `remove`, and the
  names of keys as the `gex` and `interval` options. They fail on an
  operation they do not know, and on an `add` row with no data or
  `null`.

### Changed: how the order of the matches is stated

- The package comment, the comment of `Collect`, the pages, and `spec/`
  now state the order as the module has it. Of two patterns with as
  many pairs, the first pair at which they differ decides. If its keys
  differ, the key order decides. If its key is the same, its value does:
  an exact value, then a glob, then an interval, then the star. They
  said that the keys decide first, and the values only between patterns
  with the same keys. That is wrong for `{"a": "*", "b": "x"}` and
  `{"a": "1", "c": "x"}`: `Find` of `{"a": "1", "b": "x", "c": "x"}`
  answers with the second, as `a` differs first.
- `Collect` and `List` compare patterns the same way, and the number of
  pairs does not decide: `{"a": "1", "b": "2"}` comes before
  `{"b": "2"}`, as `a` comes before `b`. A pattern comes before one that
  has all its pairs and more only when its pairs begin the other's. The
  comment of `Collect` said from wider to narrower patterns.
- Rows in `test/data/` pin both orders, with a key order, and with a
  glob or an interval where the patterns differ.

## 0.4.0

One set of names, shared with the npm package and the definition in
[`spec/`](https://github.com/rjrodger/patrun/tree/master/spec). One of
them breaks: a `ListEntry` names its pattern `Pattern`, where it was
`Match`. No answer changes, and no call.

### Changed: the entries of `List`

- `ListEntry.Match` is now `ListEntry.Pattern`. Only the name changes.
  It is the one that every other part of the module gives a pattern. The
  npm package's entry takes it too, and so do the `list` rows in
  `test/data/`.
- **Code that reads `e.Match` no longer compiles.** Change it to
  `e.Pattern`. `Match` is not kept as a second name.

### Added

- `Router` is another name for `Patrun`, and `Entry` for `ListEntry`.
  `spec/` names them so, and the npm package names them `PatrunRouter`
  and `PatrunEntry`. Each is an alias, so a `*Router` is a `*Patrun`,
  with nothing to convert.

### Changed

- `Find`, `FindExact`, `Collect` and `CollectExact` name their parameter
  `query`, as these documents call it. It was `pat`, though it is no
  pattern. The npm package and `spec/`, which said subject, now say
  query too.
- `Add`, `Remove` and `Get` name their parameter `pattern`. `List`
  names its own `part`, for the partial pattern that it is asked, as
  `spec/` and the npm package name it. Each was `pat`.
- These documents call a `Patrun` a **router**, its order of keys its
  **key order**, and what it builds its **tree**. They said matcher and
  trie. A matcher is now only what reads a glob or an interval. What
  `List` is asked is a **partial pattern**, which some comments called a
  filter. The entries below say matcher as they did when they were
  written.
- The documentation is a site, https://rjrodger.github.io/patrun, shared
  with the npm package, and every example on it is run against the
  module. The README is now a short page that links to it. The module's
  path is unchanged.

## 0.3.0

A new method, `Get`, and a `List` that looks up the exact values it is
asked for. No answer of 0.2.0 changes.

```sh
go get github.com/rjrodger/patrun/go@v0.3.0
```

### Added

- `Get(pattern)` gives the data held at exactly a pattern, and whether
  the pattern holds any. `Find` answers for a query, with the pattern
  that matches it best. `Get` asks what one pattern itself holds: not a
  pattern with fewer pairs, which `Find` would settle for, nor one with
  more, which `List` would give. A glob and the `*` are asked for as
  themselves, and an interval by any of its spellings. It goes down the
  tree by the pattern's own pairs, as `Add` does. An exact value is
  looked up, however many values its key has. Like `Find`, it passes
  over the keys that come before each of the pattern's own, and it
  looks for a glob or an interval among those of its key one at a time.
  It only reads the matcher, so goroutines may call it at once, and it
  does not panic: `nil`, and a map with the empty string as a key, hold
  nothing. See "Get the data of one pattern" in the README.
- [`spec/`](https://github.com/rjrodger/patrun/tree/master/spec)
  defines `Get`, and writes rows for it that both ports run.

### Changed: what `List` costs

`List` gives the same patterns in the same order.

- An exact value that is asked for is looked up. 0.2.0 sorted every
  value of the key and went through them all, and copied two maps at
  every value. Listing one pattern in a matcher of 10,000 took 2 ms,
  and takes under a millionth of a second. A glob or an interval that
  is asked for is still looked for among those of its key, one at a
  time.
- `List` follows the patterns that share no key in a loop, and keeps
  one list of the pairs on its way. Listing every pattern of 10,000
  takes about half the time.
- A glob that is asked for is not compiled, by `List`, by `Remove`, by
  `Get`, or by an `Add` with no data.
- A branch of the tree whose patterns have too few pairs for those
  asked for is not gone into.

A key that is not asked for, or is asked for with `*`, still has each
of its values gone into, as its patterns may be anywhere under them.

## 0.2.0

The first version that `go get` can install:

```sh
go get github.com/rjrodger/patrun/go@v0.2.0
```

0.1.0 and 0.1.1 named the module `github.com/rjrodger/patrun` in
`go.mod`, but it lives in `go/` and is tagged `go/vX.Y.Z`, so neither
path could be installed. The module is now
`github.com/rjrodger/patrun/go`.

`Find` now answers by its documented rules in every case, and the
module answers as the TypeScript package does for every row that the
two share in `test/data/`. For exact values and the `*`, what a
matcher answers is defined and proved in
[`spec/`](https://github.com/rjrodger/patrun/tree/master/spec).

### Changed: which pattern `Find` picks

- The pattern with the most matching pairs always wins. 0.1.1 took the
  first key, in alphabetical order, whose value matched, so a short
  pattern on an early key hid a longer one on later keys. With
  `a:1 -> A` and `b:2,c:3 -> B`, the query `a:1,b:2,c:3` gave `A`. It
  gives `B`.
- A key that the query lacks matches nothing. In 0.1.1 it matched a
  pattern's empty string, and with `Gex` on, its `*`.
- With `Gex` or `Interval` on, the narrower of two globs, or of two
  intervals, comes first: the one that takes only values that the
  other takes too. 0.1.1 took the one that was added first. Every glob
  comes before every interval, an exact value before both, and the `*`
  after them. The README gives the tests that decide it.
- `Collect` gives the data of the patterns that match by a glob, an
  interval or the `*`, as well as by exact values.

### Changed: the `*`

- A pattern value of `*` takes any value, and asks only that the query
  has a value for the key. It needs no option. In 0.1.1, without
  `Gex`, it was the exact text `*`. To ask for that text itself, turn
  `Gex` on and write `**`.
- With `Gex` on it means the same, and is no longer a glob. It is
  tried after the exact value, the globs and the intervals of its key.
- `String` shows it as `a=*`, where 0.1.1 with `Gex` on showed `a~*`.
  `List` gives the patterns that have one.

### Changed: what `Add`, `Remove` and `List` take

- `Add` and `Remove` panic, and change nothing, for a pattern that is
  `nil` or that has the empty string as a key. 0.1.1 took
  `Add(nil, data)` as the empty pattern, which matches every query,
  and lost a pattern with an empty key when another pattern was added.
- `Remove` clears the pattern it is given. It can clear the empty
  pattern, and a pattern that was never added changes nothing. In
  0.1.1, removing `a:1,b:2` could clear `a:1`, and removing the empty
  pattern did nothing.
- A value of the partial pattern that `List` takes is had exactly, or
  is `*`, which asks only that a pattern has the key. In 0.1.1 a `*`
  there listed nothing.
- `List` gives the patterns that have a glob, an interval or the `*`,
  which 0.1.1 left out. The values of a key come whole numbers first,
  in numeric order, then the other exact values as text, then the
  globs, then the intervals, then the `*`. The empty pattern is listed
  only when the partial pattern has no pairs.

### Changed: intervals

- Two intervals with the same numbers and different tests are
  different patterns. In 0.1.1, `[10,20]` and `<10||>20` shared one
  place in the tree, and the data of the second answered for the test
  of the first.
- A number is the whole of a value, written in decimal: an optional
  sign, digits with an optional fraction, and an optional exponent.
  0.1.1 took `inf`, underscores and hexadecimal floats as numbers.
- A value that gives no working interval is an exact value. In 0.1.1,
  with `Interval` on, a pattern value such as `1.0` could never be
  found.
- An interval written in two ways is one pattern, and it is kept as it
  was last written. `=10&=10` is the test `=10`, where it matched
  nothing.

### Changed: `ToJSON`

- `ToJSON` returns the tree, with the names that the TypeScript
  package's `toJSON` gives. In 0.1.1 it returned `{}` for every
  matcher. The text is the same for the same patterns and data, in
  whatever order they were added.

### Added

- `Options.Order` names the keys that come first in the matcher's
  order of keys: `New(Options{Order: []string{"srv"}})`. Of two
  patterns with as many pairs, the one that has `srv` is then
  preferred. Every other key comes after, in alphabetical order, and a
  pattern with more pairs still wins. `New` panics if a key is named
  twice, or is the empty string. See "Choose which keys come first" in
  the README.
- `CollectExact` gives the data of every pattern that matches and has
  every key of the query, in the order of `Find`.
- The package says which calls may run at once: `Find`, `FindExact`,
  `Collect`, `CollectExact`, `List`, `String` and `ToJSON` only read
  the matcher, so any number of goroutines may call them together.
  `Add` and `Remove` change it, and must not run while any other call
  does.

### Other

- The tests run in CI, with the race detector, and the sources are
  kept as `gofmt` lays them out.
- Issues closed: #30, #31, #33, #38, #40 to #46, #48, #50 and #51.
