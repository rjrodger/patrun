# The definition

A definition of what a patrun router answers, in Lean 4, for patterns
whose values are exact values or the star `*`, which takes any value. A
value is a string, a number or a boolean.
That is all that Seneca, the main user of patrun, asks of it. The
matchers that a router can be given besides are outside it for now:
globs (#35) and intervals (#36).

It says what the right answer is, as relations over the table of
patterns that hold data, and not how to compute it. A model computes the
answers, and every operation of the model is proved to give the answer
the definition gives. An oracle runs the model against the rows that the
TypeScript and Go ports share in `test/data/`, and writes more rows for
them to run.

It needs nothing but Lean 4.36.0 itself, with no Mathlib, and builds in
seconds.

| File | What it holds |
| --- | --- |
| `Patrun/Basic.lean` | The definition: values, patterns, key orders, queries, matching, the order of `find`, and what `find`, `findExact`, `collect`, `collectExact`, `matches`, `list`, `listExact`, `get` and `remove` answer |
| `Patrun/Order.lean` | That a key order is a strict order of all keys, and the order of `list` a strict order of all values, that the order of `find` is strict and total on the patterns that match a query, so `find`, `findExact` and `matches` each have one answer, that it puts the narrower of two patterns first, what a key order decides, and that `matches` begins with what `find` answers and holds what `collect` answers |
| `Patrun/Model.lean` | The model, a key order and a list of the patterns that hold data, with a proof for each operation |
| `Oracle.lean` | `oracle check DIR` and `oracle rows` |

## The definition in brief

A **value** is a string, a number or a boolean, and nothing else. It is
the same as another value only when both have the same type and are
equal in it. The number `1` is not the string `"1"`, and `true` is not
the string `"true"`. A number is a rational, so `1` and `1.0` are one
number, and `0` and `-0` are one number, `0`. Both ports hold a number
as a double, and every finite double is a rational, so their numbers
are equal, and come in order, exactly as the definition's do. NaN and
the infinities are not values. The definition calls a string a text, as
Lean's own `String` is what a text holds.

A router has a **key order**: the keys that it is told come first, in
the order they are to come. Those keys come before every other key, and
the others come in the order of their text, as strings of code points.
With no keys named, that is the order of all keys. A router keeps the
key order it was made with.

A **pattern** is a list of key/value pairs whose keys ascend strictly in
the router's key order, so each key appears once, and none of whose
keys is the empty string. A pattern added with its keys in any order is
stored in that form. The empty string is not a key: pairs that have it
make no pattern, and adding them changes nothing. Both ports refuse them
with an error.

A **query** gives each key a value or none. A pattern **matches** a
query when the query has a value for the key of every pair of the
pattern, and that value is the pair's, unless the pair's value is the
star. A query may have a value for the empty string. As no pattern has
that key, the value makes no difference to `find`, and `findExact` finds
nothing for such a query.

The **star** is the pattern value `*`, the string, and only the
string: no number or boolean is the star. A pair with it asks only that
the query has a value for the key. Any value of any type will do, the
empty string too, but a query with no value for the key does not match.
It is always on: it is no matcher's, and means the same when gex is on.

A router is a **table**: the data, if any, at each pattern. `add` sets a
pattern's data, and `remove` leaves the pattern with none. The
definition's `Table.add` with no data is `remove`: neither port can add
a pattern with no data. The order in which patterns were added makes no
difference.

**`find`** answers the data of the matching pattern that comes first in
this order: more pairs first, where a pair with the star counts as a
pair. Between patterns with as many pairs, the first pair at which they
differ decides. If its keys differ, the pattern whose key comes first
in the key order is first. If its key is the same, the pattern with an
exact value comes before the one with the star. Two distinct patterns
that match one query always come in one order or the other, since the
query fixes their exact values, so no tie is left to break.

**`findExact`** answers the data of the matching pattern that has every
key of the query. If several do, they differ only in where they have
the star, and the first of them in the order of `find` is the answer.

**`collect`** answers the data of every matching pattern, ordered pair
by pair: the first pair at which two patterns differ decides, by its
key in the key order, or, if its key is the same, an exact value before
the star. A pattern whose pairs begin another's comes first, and the
number of pairs does not decide.

**`collectExact`** answers the data of every matching pattern that has
every key of the query, in the same order. Those patterns have the same
keys, so for them it is the order of `find`, and the first is what
`findExact` answers.

**`matches`** answers every matching pattern with its data, each once,
in the order of `find`: more pairs first, and between patterns with as
many pairs, the order of `collect`. So its first pattern holds what
`find` answers, and its data are what `collect` answers, in another
order.

Both ports have these five by these names, which Go writes with a
capital.

**`list(part)`** answers every pattern that holds data and has every
pair of the partial pattern, with its data. A pair of the partial
pattern with the star asks only that a pattern has the key. The empty
pattern has only the pairs of the partial pattern with none. A partial
pattern with the empty string as a key lists nothing. The order is pair
by pair: by key in the key order, and then by value, where a pattern
whose pairs begin another's comes first. The values of a key come by
type: numbers first, ascending; then `false`, then `true`; then
strings, in the order of their code points; then the star. A string of
digits is a string, so `"10"` comes before `"2"`, and both come after
every number and boolean.

**`listExact(part)`** answers, of the patterns that `list(part)`
answers, those that have no other keys than the partial pattern, in the
same order. So each has exactly its keys, and its pairs, where a pair of
the partial pattern with the star takes any value. For the partial
pattern with no pairs, it is the empty pattern, if that holds data.

**`get(pattern)`** answers the data that the pattern itself holds, or
nothing. Only that very pattern counts: not one that matches its pairs,
as `find` would match a query with them, nor one that has them among
others, as `list` would give. So a star is asked for as the star: the
answer is the data of the pattern that has it. Pairs that cannot make a
pattern, as one has the empty string for its key, hold nothing.

**`remove(pattern)`** answers whether the pattern held data, and leaves
it holding none. Only that very pattern counts, as for `get`.

So that where a pattern comes can be given as a list, the definition
gives each key a **label**: `0` and then as many `1`s as its place for
a key that the key order names, and `1` and then the key for any other.
Keys come in the order of their labels, and no two keys share one. For
`find` and `collect` a pattern is placed by a list of strings, its
labels and a mark for each star. For `list` it is placed by a list of
places, the label of each pair's key and its value.

## What is proved

Each of these holds for every key order.

- `KeyOrder.lt_irrefl`, `KeyOrder.lt_trans`, `KeyOrder.lt_or_gt_of_ne`: a
  key order is a strict order of all keys, and two distinct keys come
  one way or the other.
- `KeyOrder.lt_of_mem_of_not_mem`, `KeyOrder.lt_of_not_mem`,
  `KeyOrder.lt_nil`: a key that the order names comes before every key
  that it does not, two keys that it does not name come in the order of
  their text, and with no keys named that is the order of all keys.
- `KeyOrder.label_lt_iff`, `KeyOrder.label_inj`: keys come in the order
  of their labels, and no two keys share a label.
- `Value.ListLt.irrefl`, `Value.ListLt.trans`,
  `Value.ListLt.eq_of_not_lt`: the order of the values of one key in
  `list` is strict, and two distinct values come one way or the other.
  So a pattern has one place in `list`, and `Router.listKey_inj` shows
  that no two patterns share one.
- `Before.irrefl`, `Before.trans`, `Before.asymm`: the order of `find` is
  strict.
- `Before.total`: two distinct patterns that match one query come in
  one order or the other.
- `Before.of_contains`: a pattern comes before every other pattern that
  it contains, which is one that has each of its pairs or, for a pair
  with the star, its key. `Matches.of_contains`: every query that
  matches the first matches the second. So the narrower of two patterns
  always comes first, and the order only chooses between patterns of
  which neither is the narrower.
- `Before.of_key_lt`, `Before.of_exact_star`: between two patterns with
  as many pairs, the first pair at which they differ decides. If its
  keys differ, the pattern whose key comes first in the key order is
  first, which is all that a key order changes. If its key is the same,
  the pattern with an exact value comes before the one with the star.
- `Before.of_first_named`: of two patterns with as many pairs, one that
  has the key that the key order names first comes before one that
  lacks it.
- `Find.unique`, `FindExact.unique`, `Matching.unique`: each has one
  answer.
- `Matching.find`: the first pattern that `matches` answers holds what
  `find` answers, and when `matches` answers none, `find` answers
  nothing.
- `Matching.perm_collect`: the data that `matches` answers are those
  that `collect` answers, in another order.
- `Find.congr`: the value a query has for the empty string makes no
  difference to `find`.
- `FindExact.none_of_empty_key`: `findExact` finds nothing for a query
  that has a value for the empty string.
- `Router.find_spec`, `findExact_spec`, `collect_spec`,
  `collectExact_spec`, `matches_spec`, `list_spec`, `listExact_spec`,
  `get_spec`, `held_spec`: the model answers as defined, for any valid
  router. `held` is what the model's `remove` answers.
- `Router.find_eq_matches_head`: the model's `find` answers the data of
  the first entry of its `matches`, for any valid router.
- `Router.matches_perm_collect`: the data of the model's `matches` are
  those of its `collect`, in another order, for any router.
- `Router.get_add_same`, `Router.get_remove_same`,
  `Router.get_add_other`: `get` gives what was last added at a pattern,
  nothing once it is removed, and an add at one pattern leaves what
  `get` gives for every other.
- `Router.held_remove`: once a pattern is removed, `remove` answers
  that it holds nothing.
- `Router.get_mem_list`: a pattern that holds data is among those that
  `list` gives for it, with that data.
- `Router.get_refused`: pairs with the empty string as a key hold
  nothing.
- `Router.add_valid`, `Router.table_add`: `add` and `remove` keep a router
  valid and change its table as defined.
- `Router.add_order`: they leave it the key order it was made with.
- `Router.add_refused`: pairs with the empty string as a key leave a
  router as it was.
- `Router.find_eq_of_table_eq`: two routers with the same key order and
  the same table answer `find` alike, however their patterns were added.

The proofs use only Lean's standard axioms.

## How the ports map onto it

Both ports hold a value in its type, and convert none. TypeScript takes
a string, a number or a boolean for a value, and refuses any other
value, `null`, `undefined`, NaN and the infinities among them. Go takes
a `map[string]any`, whose values are a `string`, a `bool`, or a number
of one of these types: `float64`, `float32`, `int`, `uint`, and the
sized integers `int8` to `int64` and `uint8` to `uint64`. It holds a
number as a `float64`, and takes nothing else as a value: not `nil`, a
`uintptr`, a complex number, a named type, a pointer, a slice, a map or
a struct, nor NaN, the infinities, or an integer that a `float64` cannot
hold exactly. Both ports refuse a pattern with any other value, and both
give back `-0` as `0`.

Both ports' `add` needs data. TypeScript refuses `null` or `undefined`
data with a `TypeError`, and Go's `Add` takes a value of the router's
data type. `remove` leaves a pattern holding nothing, and answers
whether it held data.

A pattern or a query is a map. In Go that is a `map[string]any`.
In TypeScript it is an object written as a literal, or one with no
prototype, and a pattern's keys are those that `Object.keys` lists. A
pattern with a symbol for a key is refused.

The key order is the `order` option in TypeScript and `Options.Order`
in Go: a list of the keys that come first. Both ports refuse one that
names a key twice, or names the empty string, when the router is made,
with a `TypeError` in TypeScript and an error from `NewWith` in Go, and
TypeScript refuses one that is not an array of strings.
`KeyOrder.Valid` says which key orders a router can be made with. The
definition gives every list of keys a meaning, the first place of a key
counting, and nothing that is proved needs more.

For a query, a key has a value when it holds a value, of a type that
the port takes. Any other, such as `null` or `nil`, an object or an
array, NaN or an infinity, is no value, and the query is as if it
lacked the key. In TypeScript the key must also be the query's own,
enumerable or not, and nothing that the query inherits is a value.

The definition has only maps, so it does not say what a port does with
anything else. Both ports treat it by what was asked. `add`, `remove`
and `get` refuse a pattern that is no map, `null` or `nil` among them:
TypeScript throws a `TypeError`, and Go returns an error that wraps
`ErrNilPattern`. `list` and `listExact` take `null` or `undefined` in
TypeScript, or `nil` in Go, as the partial pattern with no pairs, and
refuse any other value that is no map. `find`, `findExact`, `collect`,
`collectExact` and `matches` match nothing for a query that is no map.

Where the definition answers nothing for pairs that cannot make a
pattern, as one has the empty string for its key, in `get`, `list` and
`listExact`, both ports refuse them as `add` and `remove` do.
TypeScript throws a `TypeError`. Go returns an error that wraps
`ErrEmptyKey` for the empty string as a key, and one that wraps
`ErrValue` for a value that is not a value. A query may still have a
value for the empty string.

## Running it

With Lean 4.36.0 on the `PATH`, or with `elan`, which reads
`lean-toolchain`, run this from the repository root:

```sh
make spec
```

That checks every proof, checks every row in `test/data/` that the
definition covers, and writes `test/data/spec.tsv`. The build fails on
a warning, and so on a proof left as `sorry`. The CI job then fails if
`test/data/spec.tsv` differs from the committed one.

## Requiring it from another package

Another Lean package can state and prove things about patterns, queries
and routers from the definition. Require it in that package's
`lakefile.toml`, at a commit of this repository:

```toml
[[require]]
name = "patrun-spec"
git = "https://github.com/rjrodger/patrun"
rev = "<commit>"
subDir = "spec"
```

`<commit>` is the full hash of the commit to pin. `import Patrun` then
gives the definition, the proofs and the model, in the namespace
`Patrun`.

Lake builds a required package with the toolchain of the package that
requires it. The definition is checked with Lean 4.36.0 only, so pin
that version in the `lean-toolchain` of the package that requires it.

A value is written in Lean as what it is: a string literal is a text,
`true` and `false` are booleans, and a numeral or a decimal such as
`1.5` is a number. A negative number is written with its constructor,
as `.number (-3)`. `Basic.lean` gives the coercions that do it.

`Matches` is decidable, so `decide` proves whether a pattern matches a
query that `queryOf` makes from its pairs:

```lean
example : Matches [("a", "1"), ("b", "*")] (queryOf [("a", "1"), ("b", "2")]) := by decide

example : ¬ Matches [("a", 1)] (queryOf [("a", "1")]) := by decide
```

## The rows

`oracle check` reads the rows as the ports' runners do. A value in a
row is a JSON string, number or boolean, read in its type. A number is
read as the double nearest it, ties to even, as the ports' JSON readers
read it, and is then the rational that double is. A key of a query
whose value is not a value, such as `null`, an array or an object, is
as if the query lacked it. A pattern with such a value is one that the
definition cannot take, as both ports refuse it, so a `refuse` row may
have one. Where the oracle writes a number, it writes the double's exact
decimal, which both ports read back as the same double. It skips the
sections that turn on intervals, and those that turn on gex and add a
glob, whether the matcher is on for every key or for the keys that the
options name. A star alone is not a glob, so a section with gex on
whose only special value is the star is checked. It checks each
`find`, `findexact`, `collect`, `collectexact`, `matches`, `list`,
`listexact` and `get` row against the definition, and each `remove`
row that gives an answer, `true` or `false`, in its third column. A
`refuse` row is an add that both ports must refuse: it checks that the
definition cannot take that pattern either, and that it can take the
pattern of every `add` and `remove` row. A section is checked for the
key order that its options give, and a key order that no router can be
made with is reported. A `string` row, the text of a router, is outside
the definition, and is skipped. The check fails on an `add` row with no
data or with `null`, which both ports refuse, on an operation that it
does not know, and on a row other than `clear` that has a fourth
column: the third column holds the data of an `add` or `refuse` and the
answer of every other operation, and the fourth only a `clear` row's
options. Every hand-written row that it covers agrees.

`oracle rows` writes `test/data/spec.tsv`: 100 sections of patterns and
queries, 7,306 rows to check, with the answers the definition gives. A
pattern's value is the star one time in three, and keys and values such
as `constructor` and `toString` are among the rest. The values are
strings, numbers and booleans, and most have a twin of another type that
is written alike: `1` and `"1"`, `10` and `"10"`, `true` and `"true"`,
`false` and `"false"`. A query drawn from a pattern has now and then the
twin of one of the pattern's values, which the pattern must then not
match. 340 rows have another answer if every value is read as its
string. Version 10.0.0 of the npm package, which read every value so,
gives another answer for 341: in `list` it also put a string of digits
before the other strings. Queries now and then have the empty string as
a key, and some sections try to add a pattern that has it, which must be
refused. No `get`, `list` or `listexact` row asks for such pairs, as
both ports refuse them. The numbers 2 and 10 are among the values, which
come in one order as numbers and would come in the other as strings.
Patterns are added in the order they are drawn, and are left holding
nothing by `remove`, some of them patterns that were never added, and
each `remove` row gives its answer. Every other section runs with gex
on, where the star must mean the same. Each query is asked of `find`,
`collect` and `matches`, and each partial pattern of `list` and
`listExact`. The pairs of each query are also asked for as a pattern,
with `get`, and so is every pattern that was added, once some of them
have been left holding nothing.

The first 60 sections draw their patterns at random and have no key
order. They seldom have two patterns with as many pairs that match one
query, which is where the key order counts. So the other 40 take
every pattern from the pairs of one query, which then matches them
all, and `matches` is asked for that query too: most of a section's
patterns have as many pairs, and some have the same keys and differ in
where they have the star. 27 of the 40 run with a key order of up to
three keys, and 283 of their rows have another answer if the key order
is left out. Of the 1,240 `matches` rows, 507 give more than one
pattern, 328 give two or more with as many pairs, and 281 give their
data in another order than `collect` does.

The rows are generated from a fixed seed, so every run writes the same
rows. Both ports run them as they run every file in `test/data/`.

## Where the ports stand

Both ports answer as the definition says for everything it covers, and
the rows keep clear of nothing that the ports take: they list with
pairs beside the empty pattern, remove the empty pattern and patterns
that were never added, and give values in every order.

The two ports have the same operations. Both have `matches`, and
`listExact`, which is a method of its own, not an argument of `list`.
In both, `add` needs data and `remove` clears a pattern, answering
whether it held data: the definition's `add` with no data is the ports'
`remove`. Neither has a customiser, `top`, or the tree as JSON.

Outside the definition: the gex matcher (#35) and the interval matcher
(#36), on every key or on the keys named, and a router's text and
JSON. `toString` in TypeScript and `String` in Go give a line for each
pattern, in the order of `list`, and TypeScript's `toTree` gives the
tree. The JSON of a router is the entries that `list` gives.

What the ports do with the two matchers no longer depends on the order
of adding, which was what kept them out of a definition whose router is
only the data at each pattern. At one key, an exact value comes before a
matcher's value, and a matcher's value before the star. Every glob comes
before every interval. Of two globs, or two intervals, the narrower
comes first: the one that takes only values that the other takes too.
The READMEs give the tests that decide it. Both ports check them over
every small glob and interval, 4,958 and 44,671 pairs of which one is
the narrower, and `test/data/rank.tsv` has the cases they share. That is
a check and not a proof: the proof belongs here, beside
`Before.of_contains`, when the two matchers are described. A glob takes
strings only, and an interval numbers only: a number or a boolean never
meets a glob, and a string, even one of digits, never meets an
interval. A pattern value that is a number or a boolean is always an
exact value. `list` gives the patterns that have a matcher's value.
