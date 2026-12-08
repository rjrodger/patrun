/-!
# The definition

What a patrun router answers, for patterns whose values are exact
strings or the star, which takes any value. The matchers that a router
can be given besides, globs and intervals, are outside it.

The definition says what the right answer is, as relations over the
table of patterns that hold data, and not how to compute it. A router
is a function from patterns to the data each holds, if any, whatever the
order in which the patterns were added. `Patrun.Model` computes the same
answers and proves that they are the ones defined here.

A router may be told which keys come first: its key order. Every answer
that depends on a key order is defined for the router's own.
-/

namespace Patrun

/-- A key. Both ports hold keys as strings. -/
abbrev Key := String

/-- A value. Both ports hold a value as a string and compare strings. The
TypeScript port takes a string, a number or a boolean for a value, in a
pattern and in a query, and reads a number or a boolean as the string it
converts to, so `1` and `'1'` are one value. The Go port takes strings. -/
abbrev Value := String

/-- The star: the pattern value that takes any value. A pair with it asks
only that the query has a value for the key. No pattern can ask for the
star's own text as an exact value. -/
def star : Value := "*"

/-- A pattern: key/value pairs. -/
abbrev Pattern := List (Key × Value)

/-- A key order: the keys that a router is told come first, in the order
they are to come. A router has one from when it is made, and it never
changes. A router that is told nothing has the empty one. -/
abbrev KeyOrder := List Key

/-- A key order that a router can be made with: it names no key twice,
and it does not name the empty string, which is not a key. Both ports
refuse any other. What follows gives every list of keys a meaning, the
first place of a key counting, and needs no more of a key order than
that it is one. -/
def KeyOrder.Valid (o : KeyOrder) : Prop :=
  o.Nodup ∧ "" ∉ o

/-- The place of a key among the keys that a key order names, if the
order names it. -/
def KeyOrder.place : KeyOrder → Key → Option Nat
  | [], _ => none
  | a :: rest, k => if k = a then some 0 else (KeyOrder.place rest k).map (· + 1)

/-- When one key comes before another in a key order. The keys that it
names come in the order it names them, and before every other key. The
other keys come in the order of their text, which is the whole order
when the key order names none. -/
def KeyOrder.lt (o : KeyOrder) (a b : Key) : Prop :=
  match o.place a, o.place b with
  | some i, some j => i < j
  | some _, none => True
  | none, some _ => False
  | none, none => a < b

/-- A string for each key, such that keys come in the order of their
labels: `KeyOrder.label_lt_iff` shows that this is the order of
`KeyOrder.lt`, and `KeyOrder.label_inj` that no two keys share a label.
The label of a key that the order names is `0` and then as many `1`s as
its place, and the label of any other key is `1` and then the key. With
labels, where a pattern comes can be given as a list of strings. -/
def KeyOrder.label (o : KeyOrder) (k : Key) : String :=
  match o.place k with
  | some i => String.ofList ('0' :: List.replicate i '1')
  | none => String.ofList ('1' :: k.toList)

/-- The keys of a pattern ascend strictly in a key order. Each key then
appears once, and two such patterns with the same pairs are the same
list. -/
def Pattern.Ascending (o : KeyOrder) (p : Pattern) : Prop :=
  p.Pairwise (fun a b => o.label a.1 < o.label b.1)

/-- A pattern is canonical for a key order when its keys ascend strictly
in that order and none of them is the empty string, which is not a key.
The definition speaks only of the patterns that are canonical for the
router's key order: a pattern added with its keys in any order is stored
as its canonical form, and one that has the empty string as a key cannot
be added at all. Both ports refuse it. -/
def Pattern.Canonical (o : KeyOrder) (p : Pattern) : Prop :=
  p.Ascending o ∧ ∀ kv ∈ p, kv.1 ≠ ""

/-- The keys of a pattern, in its order. -/
def Pattern.keys (p : Pattern) : List Key :=
  p.map (·.1)

/-- What find is asked about: the value a query has for each key, if
any. The README says which of a JavaScript object's properties give
values. A query may have a value for the empty string. No pattern has
that key, so find never asks for it (`Find.congr`), and findExact, which
needs a pattern with every key of the query, finds nothing
(`FindExact.none_of_empty_key`). -/
abbrev Query := Key → Option Value

/-- A pattern matches a query when the query has a value for the key
of every pair of the pattern, and that value is the pair's unless the
pair's is the star. So a star matches any value, the empty string too,
but not a query with no value for the key. Keys of the query that the
pattern lacks make no difference. -/
def Matches (p : Pattern) (q : Query) : Prop :=
  ∀ kv ∈ p, ∃ v, q kv.1 = some v ∧ (kv.2 = star ∨ kv.2 = v)

/-- Where a pattern comes among patterns with as many pairs: its pairs in
order, each as the label of its key and then `0` for an exact value or
`1` for the star. Compared item by item, the first pair at which two
patterns have different keys, or one an exact value and the other the
star, decides: the pattern whose key there comes first in the key order
is first, and with the same key there, the one with the exact value.
Two exact values of one key are not told apart, and no two patterns
that match one query have them. -/
def Pattern.rank (o : KeyOrder) (p : Pattern) : List String :=
  p.flatMap (fun kv => [o.label kv.1, if kv.2 = star then "1" else "0"])

/-- The order in which find prefers patterns. More pairs come first, and
a pair with the star counts as a pair. Patterns with as many pairs come
in the order of `rank`, which is where the router's key order counts.
Two distinct patterns that match the same query always come in one
order or the other, as `Before.total` shows, so no order of adding is
needed to break a tie. -/
def Before (o : KeyOrder) (p p' : Pattern) : Prop :=
  p'.length < p.length ∨ (p.length = p'.length ∧ p.rank o < p'.rank o)

/-- The state of a router: the data, if any, held at each pattern. -/
abbrev Table (α : Type) := Pattern → Option α

/-- An entry: a pattern with the data it holds. `list` gives entries.
Both ports name the two parts of one `pattern` and `data`, as the rows
in `test/data/` do. -/
abbrev Entry (α : Type) := Pattern × α

section

variable {α : Type}

/-- `add` stores data at a pattern. With no data it leaves the pattern
holding nothing, which is what `remove` does: neither port can add a
pattern with no data. -/
def Table.add (t : Table α) (p : Pattern) (d : Option α) : Table α :=
  fun p' => if p' = p then d else t p'

/-- A canonical pattern that holds data and matches the query. -/
def Candidate (o : KeyOrder) (t : Table α) (q : Query) (p : Pattern) (d : α) : Prop :=
  p.Canonical o ∧ t p = some d ∧ Matches p q

/-- What find answers: the data of the candidate that comes before every
other candidate, or nothing when there is no candidate. -/
def Find (o : KeyOrder) (t : Table α) (q : Query) : Option α → Prop
  | some d => ∃ p, Candidate o t q p d ∧
      ∀ p' e, Candidate o t q p' e → p' ≠ p → Before o p p'
  | none => ∀ p' e, ¬ Candidate o t q p' e

/-- A pattern covers a query when it has every key the query has a
value for. -/
def Covers (p : Pattern) (q : Query) : Prop :=
  ∀ k v, q k = some v → k ∈ p.keys

/-- What findExact answers: the data of the candidate that covers the
query, so that its keys are exactly the query's, and that comes
before every other such candidate, or nothing when there is none. The
others can differ from it only in where they have the star. -/
def FindExact (o : KeyOrder) (t : Table α) (q : Query) : Option α → Prop
  | some d => ∃ p, Candidate o t q p d ∧ Covers p q ∧
      ∀ p' e, Candidate o t q p' e → Covers p' q → p' ≠ p → Before o p p'
  | none => ∀ p' e, Candidate o t q p' e → ¬ Covers p' q

/-- What collect answers: the data of every candidate, in the order of
`rank`, where a pattern whose pairs begin another's comes first. This is
the order in which both ports walk their trees, which they build in the
router's key order. -/
def Collect (o : KeyOrder) (t : Table α) (q : Query) (ds : List α) : Prop :=
  ∃ ps : List (Entry α),
    ps.map (·.2) = ds ∧
    (∀ p d, (p, d) ∈ ps ↔ Candidate o t q p d) ∧
    ps.Pairwise (fun a b => a.1.rank o < b.1.rank o)

/-- What collectExact answers: the data of every candidate that covers
the query, in the order of `rank`. These are the patterns among which
findExact picks the first. They have the same keys, the query's, and so
as many pairs, so that for them the order of `rank` is the order of
find, as `Before.iff_rank_lt` shows. -/
def CollectExact (o : KeyOrder) (t : Table α) (q : Query) (ds : List α) : Prop :=
  ∃ ps : List (Entry α),
    ps.map (·.2) = ds ∧
    (∀ p d, (p, d) ∈ ps ↔ Candidate o t q p d ∧ Covers p q) ∧
    ps.Pairwise (fun a b => a.1.rank o < b.1.rank o)

/-- A pattern contains a partial pattern when it has every pair of it. A
pair of the partial pattern with the star asks only that the pattern has
the key, with any value, the star included. No canonical pattern contains
a partial pattern that has the empty string as a key, so `list` gives
nothing for one. The empty pattern contains only the partial pattern
with no pairs. -/
def Pattern.Contains (p part : Pattern) : Prop :=
  ∀ kv ∈ part, if kv.2 = star then kv.1 ∈ p.keys else kv ∈ p

/-- A whole number: a value written in digits, with no leading zero. -/
def isWhole (v : Value) : Bool :=
  !v.isEmpty && v.all Char.isDigit && (v == "0" || v.front != '0')

/-- Where a value comes among the values of one key in `list`: whole
numbers first, in numeric order, then the other values as text, and the
star last, as it ranks. Of two whole numbers the shorter is the smaller,
and two of one length compare as text, so a whole number is placed by
its length, written as that many marks, and then by its text. -/
def valueKey (v : Value) : List String :=
  if v = star then ["2", "", v]
  else if isWhole v then ["0", "".pushn '0' v.length, v]
  else ["1", "", v]

/-- The order of `list`: pair by pair, by key in the key order and then
by value as `valueKey` places it, where a pattern whose pairs begin
another's comes first. As each pattern is canonical, comparing its pairs
laid end to end, each key as its label, gives that order. -/
def Pattern.listKey (o : KeyOrder) (p : Pattern) : List String :=
  p.flatMap (fun kv => o.label kv.1 :: valueKey kv.2)

/-- What list answers for a partial pattern: every canonical pattern
that holds data and contains it, with its data, in the order of
`listKey`. The partial pattern's own pairs may come in any order. -/
def Listing (o : KeyOrder) (t : Table α) (part : Pattern) (es : List (Entry α)) : Prop :=
  (∀ p d, (p, d) ∈ es ↔ p.Canonical o ∧ t p = some d ∧ p.Contains part) ∧
  es.Pairwise (fun a b => a.1.listKey o < b.1.listKey o)

/-- What matches answers for a query: every candidate, with its data,
each once, the most specific first. That is the order of find: more
pairs first, and among patterns with as many pairs, the order of
`rank`, which is the order of collect. So its first entry holds what
find answers (`Matching.find`), and its data are what collect answers,
in another order (`Matching.perm_collect`). -/
def Matching (o : KeyOrder) (t : Table α) (q : Query) (es : List (Entry α)) : Prop :=
  (∀ p d, (p, d) ∈ es ↔ Candidate o t q p d) ∧
  es.Pairwise (fun a b => Before o a.1 b.1)

/-- A pattern has no other keys than a partial pattern when each of its
keys is a key of the partial pattern. -/
def Pattern.KeysWithin (p part : Pattern) : Prop :=
  ∀ k ∈ p.keys, k ∈ part.keys

/-- What listExact answers for a partial pattern: every canonical
pattern that holds data, contains it, and has no other keys than it,
with its data, in the order of `listKey`. So a pattern listed has
exactly the keys of the partial pattern, and the pairs of the partial
pattern, where a pair with the star takes any value. For the partial
pattern with no pairs, it is the empty pattern, if that holds data. -/
def ListingExact (o : KeyOrder) (t : Table α) (part : Pattern) (es : List (Entry α)) : Prop :=
  (∀ p d, (p, d) ∈ es ↔
    p.Canonical o ∧ t p = some d ∧ p.Contains part ∧ p.KeysWithin part) ∧
  es.Pairwise (fun a b => a.1.listKey o < b.1.listKey o)

/-- What remove answers for a pattern: whether the pattern held data.
Either way it holds none after, as `Table.add` with no data says. -/
def Remove (t : Table α) (p : Pattern) (b : Bool) : Prop :=
  b = (t p).isSome

/-- What get answers for a pattern: the data that the pattern itself
holds, and nothing when it holds none. Only that very pattern counts. A
pattern that matches its pairs, as find would match a query with them,
does not, nor does one that contains them, as list would give. So a
star, here, is the star: get asks for the pattern that has it, and not
for one with any value at that key. -/
def Get (t : Table α) (p : Pattern) (a : Option α) : Prop :=
  a = t p

end

end Patrun
