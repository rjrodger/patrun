/-!
# The definition

What a patrun matcher answers, for patterns whose values are exact
strings or the star, which takes any value. The matchers that a matcher
can be given besides, globs and intervals, are outside it.

The definition says what the right answer is, as relations over the
table of patterns that hold data, and not how to compute it. A matcher
is a function from patterns to the data each holds, if any, whatever the
order in which the patterns were added. `Patrun.Model` computes the same
answers and proves that they are the ones defined here.

A matcher may be told which keys come first: its key order. Every answer
that depends on an order of keys is defined for the matcher's own.
-/

namespace Patrun

/-- A key. Both ports hold keys as strings. -/
abbrev Key := String

/-- A value. The TypeScript port converts a pattern's values to strings
when it stores them, and the Go port takes strings. -/
abbrev Val := String

/-- The star: the pattern value that takes any value. A pair with it asks
only that the subject has a value for the key. No pattern can ask for the
star's own text as an exact value. -/
def star : Val := "*"

/-- A pattern: key/value pairs. -/
abbrev Pattern := List (Key × Val)

/-- A key order: the keys that a matcher is told come first, in the order
they are to come. A matcher has one from when it is made, and it never
changes. A matcher that is told nothing has the empty one. -/
abbrev KeyOrder := List Key

/-- A key order that a matcher can be made with: it names no key twice,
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

/-- The order of keys under a key order. The keys that it names come in
the order it names them, and before every other key. The other keys come
in the order of their text, which is the order of all keys when the key
order names none. -/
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
  | some i => String.mk ('0' :: List.replicate i '1')
  | none => String.mk ('1' :: k.data)

/-- The keys of a pattern ascend strictly, in the order of keys that a
key order gives. Each key then appears once, and two such patterns with
the same pairs are the same list. -/
def Pattern.Ascending (o : KeyOrder) (p : Pattern) : Prop :=
  p.Pairwise (fun a b => o.label a.1 < o.label b.1)

/-- A pattern is canonical for a key order when its keys ascend strictly
in that order and none of them is the empty string, which is not a key.
The definition speaks only of the patterns that are canonical for the
matcher's key order: a pattern added in any order of keys is stored as
its canonical form, and one that has the empty string as a key cannot be
added at all. Both ports refuse it. -/
def Pattern.Canonical (o : KeyOrder) (p : Pattern) : Prop :=
  p.Ascending o ∧ ∀ kv ∈ p, kv.1 ≠ ""

/-- The keys of a pattern, in its order. -/
def Pattern.keys (p : Pattern) : List Key :=
  p.map (·.1)

/-- What find is asked about: the value a subject has for each key, if
any. The README says which of a JavaScript object's properties give
values. A subject may have a value for the empty string. No pattern has
that key, so find never asks for it (`Find.congr`), and findexact, which
needs a pattern with every key of the subject, finds nothing
(`FindExact.none_of_empty_key`). -/
abbrev Subject := Key → Option Val

/-- A pattern matches a subject when the subject has a value for the key
of every pair of the pattern, and that value is the pair's unless the
pair's is the star. So a star matches any value, the empty string too,
but not a subject with no value for the key. Keys of the subject that the
pattern lacks make no difference. -/
def Matches (p : Pattern) (s : Subject) : Prop :=
  ∀ kv ∈ p, ∃ v, s kv.1 = some v ∧ (kv.2 = star ∨ kv.2 = v)

/-- Where a pattern comes among patterns with as many pairs: its pairs in
order, each as the label of its key and then `0` for an exact value or
`1` for the star. Compared item by item, the pattern whose keys come
first in the key order is first, and of two patterns with the same keys,
the one with an exact value at the first key where the other has the
star. -/
def Pattern.rank (o : KeyOrder) (p : Pattern) : List String :=
  p.flatMap (fun kv => [o.label kv.1, if kv.2 = star then "1" else "0"])

/-- The order in which find prefers patterns. More pairs come first, and
a pair with the star counts as a pair. Patterns with as many pairs come
in the order of `rank`, which is where the matcher's key order counts.
Two distinct patterns that match the same subject always come in one
order or the other, as `Before.total` shows, so no order of adding is
needed to break a tie. -/
def Before (o : KeyOrder) (p q : Pattern) : Prop :=
  q.length < p.length ∨ (p.length = q.length ∧ p.rank o < q.rank o)

/-- The state of a matcher: the data, if any, held at each pattern. -/
abbrev Table (α : Type) := Pattern → Option α

section

variable {α : Type}

/-- `add` stores data at a pattern. Adding no data, as `null` in
TypeScript or `nil` in Go, leaves the pattern holding nothing, which is
also what `remove` does. -/
def Table.add (t : Table α) (p : Pattern) (d : Option α) : Table α :=
  fun q => if q = p then d else t q

/-- A canonical pattern that holds data and matches the subject. -/
def Candidate (o : KeyOrder) (t : Table α) (s : Subject) (p : Pattern) (d : α) : Prop :=
  p.Canonical o ∧ t p = some d ∧ Matches p s

/-- What find answers: the data of the candidate that comes before every
other candidate, or nothing when there is no candidate. -/
def Find (o : KeyOrder) (t : Table α) (s : Subject) : Option α → Prop
  | some d => ∃ p, Candidate o t s p d ∧
      ∀ q e, Candidate o t s q e → q ≠ p → Before o p q
  | none => ∀ q e, ¬ Candidate o t s q e

/-- A pattern covers a subject when it has every key the subject has a
value for. -/
def Covers (p : Pattern) (s : Subject) : Prop :=
  ∀ k v, s k = some v → k ∈ p.keys

/-- What findexact answers: the data of the candidate that covers the
subject, so that its keys are exactly the subject's, and that comes
before every other such candidate, or nothing when there is none. The
others can differ from it only in where they have the star. -/
def FindExact (o : KeyOrder) (t : Table α) (s : Subject) : Option α → Prop
  | some d => ∃ p, Candidate o t s p d ∧ Covers p s ∧
      ∀ q e, Candidate o t s q e → Covers q s → q ≠ p → Before o p q
  | none => ∀ q e, Candidate o t s q e → ¬ Covers q s

/-- What find answers with `collect` and without `exact`: the data of
every candidate, in the order of `rank`, where a pattern whose pairs
begin another's comes first. This is the order in which both ports walk
their trees, which they build in the matcher's key order. -/
def Collect (o : KeyOrder) (t : Table α) (s : Subject) (ds : List α) : Prop :=
  ∃ ps : List (Pattern × α),
    ps.map (·.2) = ds ∧
    (∀ p d, (p, d) ∈ ps ↔ Candidate o t s p d) ∧
    ps.Pairwise (fun a b => a.1.rank o < b.1.rank o)

/-- What find answers with both `exact` and `collect`: the data of every
candidate that covers the subject, in the order of `rank`. These are the
patterns among which findexact picks the first. They have the same keys,
the subject's, and so as many pairs, so that for them the order of `rank`
is the order of find, as `Before.iff_rank_lt` shows. -/
def CollectExact (o : KeyOrder) (t : Table α) (s : Subject) (ds : List α) : Prop :=
  ∃ ps : List (Pattern × α),
    ps.map (·.2) = ds ∧
    (∀ p d, (p, d) ∈ ps ↔ Candidate o t s p d ∧ Covers p s) ∧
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
def isWhole (v : Val) : Bool :=
  !v.isEmpty && v.all Char.isDigit && (v == "0" || v.front != '0')

/-- Where a value comes among the values of one key in `list`: whole
numbers first, in numeric order, then the other values as text, and the
star last, as it ranks. Of two whole numbers the shorter is the smaller,
and two of one length compare as text, so a whole number is placed by
its length, written as that many marks, and then by its text. -/
def valueKey (v : Val) : List String :=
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
def Listing (o : KeyOrder) (t : Table α) (part : Pattern) (es : List (Pattern × α)) : Prop :=
  (∀ p d, (p, d) ∈ es ↔ p.Canonical o ∧ t p = some d ∧ p.Contains part) ∧
  es.Pairwise (fun a b => a.1.listKey o < b.1.listKey o)

/-- What get answers for a pattern: the data that the pattern itself
holds, and nothing when it holds none. Only that very pattern counts. A
pattern that matches its pairs, as find would match a subject with them,
does not, nor does one that contains them, as list would give. So a
star, here, is the star: get asks for the pattern that has it, and not
for one with any value at that key. -/
def Got (t : Table α) (p : Pattern) (a : Option α) : Prop :=
  a = t p

end

end Patrun
