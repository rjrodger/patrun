# The definition

A definition of what a patrun matcher answers, in Lean 4, for patterns
whose values are exact strings or the star `*`, which takes any value.
That is all that Seneca, the main user of patrun, asks of it. The
matchers that a matcher can be given besides are outside it for now:
globs (#35) and intervals (#36).

It says what the right answer is, as relations over the table of
patterns that hold data, and not how to compute it. A model computes the
answers, and every operation of the model is proved to give the answer
the definition gives. An oracle runs the model against the rows that the
TypeScript and Go ports share in `test/data/`, and writes more rows for
them to run.

It needs nothing but Lean 4.24.1 itself, with no Mathlib, and builds in
seconds.

| File | What it holds |
| --- | --- |
| `Patrun/Basic.lean` | The definition: patterns, subjects, matching, the order of `find`, and what `find`, `findexact`, collect and `list` answer |
| `Patrun/Order.lean` | That the order of `find` is strict and total on the patterns that match a subject, so `find` and `findexact` each have one answer |
| `Patrun/Model.lean` | The model, a list of the patterns that hold data, with a proof for each operation |
| `Oracle.lean` | `oracle check DIR` and `oracle rows` |

## The definition in brief

A **pattern** is a list of key/value pairs whose keys ascend strictly, so
each key appears once. A pattern added with its keys in any order is
stored in that form.

A **subject** gives each key a value or none. A pattern **matches** a
subject when the subject has a value for the key of every pair of the
pattern, and that value is the pair's, unless the pair's value is the
star.

The **star** is the pattern value `*`. A pair with it asks only that
the subject has a value for the key. Any value will do, the empty string
too, but a subject with no value for the key does not match. It is
always on: it is no matcher's, and means the same when gex is on.

A matcher is a **table**: the data, if any, at each pattern. `add` sets a
pattern's data. `add` with no data, and `remove`, leave the pattern with
none. The order in which patterns were added makes no difference.

**`find`** answers the data of the matching pattern that comes first in
this order: more pairs first, where a pair with the star counts as a
pair. Among patterns with as many pairs, the one whose keys come first,
compared key by key. Among patterns with the same keys, the one with an
exact value at the first key where the other has the star. Two distinct
patterns that match one subject always come in one order or the other,
since the subject fixes their exact values, so no tie is left to break.

**`findexact`** answers the data of the matching pattern that has every
key of the subject. If several do, they differ only in where they have
the star, and the first of them in the order of `find` is the answer.

**collect**, `find(subject, false, true)`, answers the data of every
matching pattern, ordered by their keys compared key by key, then an
exact value before the star, where a pattern whose pairs begin another's
comes first.

**`list(partial)`** answers every pattern that holds data and has every
pair of the partial pattern, with its data. A pair of the partial
pattern with the star asks only that a pattern has the key. The order is
pair by pair: by key, then an exact value before the star, then by
value.

## What is proved

- `Before.irrefl`, `Before.trans`, `Before.asymm`: the order of `find` is
  strict.
- `Before.total`: two distinct patterns that match one subject come in
  one order or the other.
- `Find.unique`, `FindExact.unique`: each has one answer.
- `Router.find_spec`, `findExact_spec`, `collect_spec`, `list_spec`: the
  model answers as defined, for any valid router.
- `Router.add_valid`, `Router.table_add`: `add` and `remove` keep a router
  valid and change its table as defined.
- `Router.find_eq_of_table_eq`: two routers with the same table answer
  `find` alike, however their patterns were added.

The proofs use only Lean's standard axioms.

## How the ports map onto it

Both ports store a pattern's values as strings. TypeScript converts a
value to a string when it is added and leaves out a key whose value is
`null` or `undefined`. Go takes `map[string]string`. Data `null` in
TypeScript or `nil` in Go is no data.

For a subject, Go's `map[string]string` is the definition's subject. In
TypeScript, a key has a value when the subject has, or inherits from
anything but `Object.prototype`, a string, a number or a boolean there.
A number or boolean is matched as the string it converts to. Any other
value, such as `null`, an object or an array, is no value.

## Running it

With Lean 4.24.1 on the `PATH`, or with `elan`, which reads
`lean-toolchain`, run this from the repository root:

```sh
make spec
```

That checks every proof, checks every row in `test/data/` that the
definition covers, and writes `test/data/spec.tsv`. The CI job then
fails if that file differs from the committed one.

## The rows

`oracle check` reads the rows as the ports' runners do. It skips the
sections that turn on intervals, and those that turn on gex and add a
glob. A star alone is not a glob, so a section with gex on whose only
special value is the star is checked. It checks each `find`,
`findexact`, `collect` and `list` row against the definition. All 274 of
the hand-written rows it covers agree.

`oracle rows` writes `test/data/spec.tsv`: 60 sections of random patterns
and subjects, with the answers the definition gives. A pattern's value
is the star one time in three, and keys and values such as `constructor`
and `toString` are among the rest. Every other section runs with gex on,
where the star must mean the same. They are generated from a fixed seed,
so every run writes the same rows. Both ports run them as they run every
file in `test/data/`, and pass them. The rows keep clear of the
differences below.

## Where the ports differ from the definition

Both ports, so the rows avoid these:

1. `list` with a partial pattern that has pairs also lists the empty
   pattern `{}`, if it holds data. Every other pattern must have the
   partial's pairs. Issue #30.
2. `remove({})` does nothing, so the data of the empty pattern cannot be
   removed. Issue #31.
3. `remove` of a pattern that was never added can remove another. After
   `add({a:1})` and `add({a:1,b:2})`, `remove({a:1,c:3})` removes the
   data of `{a:1}`. Issue #31.

TypeScript only, where Go agrees with the definition, all in issue #32:

4. `list` gives a key's exact values in the order they were added, with
   integer-like values first in numeric order. The definition and Go sort
   them as strings. All three give the star after the exact values.
5. `list` leaves out a pattern whose data is falsy, such as `''` or `0`.
6. Collect includes the `null` data of a pattern added with `null`.
7. Keys are compared by UTF-16 code unit, where the definition and Go
   compare code points. The two orders differ only between characters
   above U+FFFF and those from U+E000 to U+FFFF.
8. `findexact` counts the keys that `Object.keys` lists, so a key whose
   value is not a string, number or boolean makes it answer `null`.

Outside the definition: the gex matcher (#35) and the interval matcher
(#36), customizers, `find` with both `exact` and `collect`, and
`toString`, `toJSON` and `top`. With a matcher on, an exact value comes
before a matcher's value, and a matcher's value before the star.
