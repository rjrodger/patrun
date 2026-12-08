import Patrun
import Lean.Data.Json

/-!
# The oracle

Runs the model of `Patrun.Model`, which is proved to answer as the
definition says, against the rows that both ports share.

* `oracle check DIR` reads every `.tsv` file in `DIR`, as the ports'
  runners do, and checks each `find`, `findexact`, `collect`,
  `collectexact`, `matches`, `list`, `listexact` and `get` row against
  the definition, for the key order that the section's options give,
  and each `remove` row that gives an answer, whether the pattern held
  data. A `refuse` row is an add that both ports must refuse: it checks
  that the definition cannot take the pattern either, and that every
  `add` and `remove` row has a pattern it can take. Sections that turn
  on intervals, or that turn on gex and add a glob, are outside the
  definition and are skipped, whether the matcher is on for every key or
  for the keys it names. A lone star is not a glob, so a gex section
  whose only special value is the star is checked. `string` rows, the
  text of a router, are outside the definition too. It fails if any row
  disagrees, if an `add` row has no data or `null`, which both ports
  refuse, and on an operation that it does not know.

  A value in a row is a JSON string, number or boolean, read in its
  type: a string as a text, and a number as the double nearest it,
  which both ports hold. Any other JSON value, `null`, an array or an
  object, is not a value, and neither is a number too large for a
  double. In a query, a key with such a value is as if the query lacked
  it. A pattern or a partial pattern with one is one that both ports
  refuse, and that the definition cannot take, so a `refuse` row may
  have one, and any other row with one is reported.
* `oracle rows` prints rows that the definition generates, for
  `test/data/spec.tsv`, which both ports then run as they run every file
  there. Its values are of every type, and a query has now and then a
  value of another type that is written as a pattern's value is, such
  as `"1"` for `1`, which the pattern must then not match. Every other
  section runs with gex on, where the star must mean the same, and where
  no number or boolean is a glob. The later sections take their patterns from the pairs of one
  query, so that many patterns match it and the order of find must
  choose between them, and most of them run with a key order.
-/

open Lean Patrun

/-! ## Reading rows -/

/-- A row of a shared TSV file. -/
structure Row where
  line : Nat
  op : String
  pat : String
  data : Option String
  extra : Option String

/-- The rows of a file, as both runners read them: trimmed, without
blank lines or comments, split at tabs. -/
def readRows (text : String) : List Row :=
  (text.splitOn "\n").zipIdx.filterMap fun (raw, i) =>
    let line := raw.trimAscii.copy
    if line.isEmpty || line.startsWith "#" then none
    else
      let parts := line.splitOn "\t"
      some {
        line := i + 1
        op := parts.headD ""
        pat := (parts.getD 1 "").trimAscii.copy |> fun p => if p.isEmpty then "{}" else p
        data := parts[2]?
        extra := parts[3]?
      }

/-! ## Numbers

Both ports hold a number as an IEEE-754 double. A JSON number in a row is
read as the double nearest it, ties to even, as both ports' JSON readers
read it, and that double is held as the rational it is. A number whose
nearest double is an infinity is no value. -/

/-- The double nearest a rational, ties to even, as the rational that it
is, or nothing when the nearest is an infinity. A finite double is `q`
times `2^e`, with `q` below `2^53` and `e` from `-1074` to `971`. -/
def nearestDouble (r : Rat) : Option Rat :=
  if r.num = 0 then some 0 else
  let n := r.num.natAbs
  let d := r.den
  -- `n / d` over `2^e`, rounded down, with what is left over and the
  -- divisor it is left over from.
  let scaled (e : Int) : Nat × Nat × Nat :=
    if 0 ≤ e then (n / (d * 2 ^ e.toNat), n % (d * 2 ^ e.toNat), d * 2 ^ e.toNat)
    else (n * 2 ^ (-e).toNat / d, n * 2 ^ (-e).toNat % d, d)
  -- The exponent at which the quotient has 53 bits: `n / d` over
  -- `2^e0` lies strictly between `2^51` and `2^53`.
  let e0 : Int := (n.log2 : Int) - (d.log2 : Int) - 52
  let e1 := if (scaled e0).1 < 2 ^ 52 then e0 - 1 else e0
  -- Below the least normal exponent, the double is subnormal.
  let e := max e1 (-1074)
  let (q, rest, div) := scaled e
  let q := if 2 * rest > div || (2 * rest == div && q % 2 == 1) then q + 1 else q
  if 1024 ≤ (q.log2 : Int) + e then none
  else
    let v : Rat := if 0 ≤ e then ((q * 2 ^ e.toNat : Nat) : Rat) else mkRat q (2 ^ (-e).toNat)
    some (if r.num < 0 then -v else v)

/-- The number that a JSON number is: the double nearest it. -/
def numberOf (n : JsonNumber) : Option Rat :=
  nearestDouble (mkRat n.mantissa (10 ^ n.exponent))

/-- A double as a JSON number, exactly: a double is a rational whose
denominator is a power of two, `2^k`, so it has `k` decimal places. Read
back, the exact decimal is the same double. A rational that is not a
double is written as the double nearest it. -/
def numberJson (r : Rat) : JsonNumber :=
  let r := (nearestDouble r).getD 0
  let k := r.den.log2
  { mantissa := r.num * (5 ^ k : Nat), exponent := k }

/-- A value of a row: a JSON string, number or boolean. Any other JSON
value, `null`, an array or an object, is not a value, and neither is a
number whose nearest double is an infinity. -/
def valueOf : Json → Option Value
  | .str s => some (.text s)
  | .bool b => some (.boolean b)
  | .num n => (numberOf n).map .number
  | _ => none

def valueJson : Value → Json
  | .text s => .str s
  | .number n => .num (numberJson n)
  | .boolean b => .bool b

/-- The pairs of a JSON object, each with its value if it has one. -/
def rawPairsOf (json : Json) : Except String (List (Key × Option Value)) :=
  match json with
  | .obj kvs => pure (kvs.toList.map fun (k, v) => (k, valueOf v))
  | _ => throw "not an object"

/-- The pairs of a JSON object whose values are all values. -/
def pairsOf (json : Json) : Except String (List (Key × Value)) := do
  (← rawPairsOf json).mapM fun (k, v) => match v with
    | some v => pure (k, v)
    | none => throw s!"the value of {k} is not a string, a number or a boolean"

/-- The pairs of a row's pattern, each with its value if it has one. Both
runners read a pattern they cannot parse as `{}`. -/
def rawPairs (row : Row) : List (Key × Option Value) :=
  match Json.parse row.pat >>= rawPairsOf with
  | .ok pairs => pairs
  | .error _ => []

/-- The pairs of a row's pattern, where it is a pattern or a partial
pattern: nothing when one of its values is not a value, which both
ports refuse. -/
def patternPairs (row : Row) : Option (List (Key × Value)) :=
  (rawPairs row).mapM fun (k, v) => v.map (k, ·)

/-- The pairs of a row's query: a key whose value is not a value is as if
the query lacked it, in both ports. -/
def queryPairs (row : Row) : List (Key × Value) :=
  (rawPairs row).filterMap fun (k, v) => v.map (k, ·)

/-- Whether the definition can take a row's pattern: its values are all
values, and none of its keys is the empty string. -/
def takes (row : Row) : Bool :=
  (patternPairs row).any keyed

/-- What a `clear` row's options give the section after it: the matchers
they turn on, for every key or for the keys they name, and the key
order. -/
structure Opts where
  gex : Bool := false
  interval : Bool := false
  order : KeyOrder := []

def optsOf (row : Row) : Opts :=
  match row.extra.map Json.parse with
  | some (.ok opts) =>
    -- A matcher is on for every key with `true`, and for the keys it
    -- names with an array of them.
    let on (name : String) := match opts.getObjVal? name with
      | .ok (.bool b) => b
      | .ok (.arr _) => true
      | _ => false
    let order := match opts.getObjVal? "order" with
      | .ok (.arr ks) => ks.toList.map fun k => match k with
        | .str s => s
        | _ => ""
      | _ => []
    { gex := on "gex", interval := on "interval", order }
  | _ => {}

/-- Whether a router can be made with a key order, as `KeyOrder.Valid`
defines it. A key that is not a string is read as the empty string,
which no key order can name. -/
def validOrder (o : KeyOrder) : Bool :=
  decide o.Valid

/-- The rows of a file in sections, each starting after a `clear`, with
the options of the section. -/
def sections (rows : List Row) : List (Opts × List Row) :=
  let step := fun (acc : List (Opts × List Row) × Opts × List Row) (row : Row) =>
    let (done, opts, cur) := acc
    if row.op == "clear" then
      ((if cur.isEmpty then done else done ++ [(opts, cur)]), optsOf row, [])
    else (done, opts, cur ++ [row])
  let (done, opts, cur) := rows.foldl step ([], {}, [])
  if cur.isEmpty then done else done ++ [(opts, cur)]

/-- Whether a value is a glob to the gex matcher: it is a text that has
a `*` or a `?`, and is not the star alone, which is the definition's
own. A number or a boolean is never a glob. -/
def isGlob : Value → Bool
  | .text s => s != "*" && s.any (fun c => c == '*' || c == '?')
  | _ => false

/-- Whether a section is outside the definition: it turns on intervals,
or it turns on gex and adds or removes a pattern with a glob. -/
def outside (opts : Opts) (rows : List Row) : Bool :=
  opts.interval ||
  (opts.gex && rows.any fun row =>
    (row.op == "add" || row.op == "remove") &&
      (rawPairs row).any fun (_, v) => v.any isGlob)

/-! ## Checking rows -/

def showData : Option String → String
  | some d => d
  | none => "null"

def collectJson (ds : List String) : String :=
  (Json.arr (ds.map Json.str).toArray).compress

def patternJson (p : Pattern) : Json :=
  Json.mkObj (p.map fun (k, v) => (k, valueJson v))

def listJson (es : List (Entry String)) : String :=
  (Json.arr (es.map fun (p, d) =>
    Json.mkObj [("pattern", patternJson p), ("data", Json.str d)]).toArray).compress

/-- The data of an `add` or `refuse` row: `null` is no data. An `add` row
with no data is an error that `rowProblem` reports. -/
def addData (row : Row) : Option String :=
  match row.data with
  | some "null" => none
  | some d => some d
  | none => none

/-- The expected answer of a row whose answer is not data, in the third
column, as for every operation but `add` and `refuse`. An empty third
column is no answer. -/
def expected (row : Row) : Option String :=
  match row.data with
  | some d => if d.trimAscii.isEmpty then none else some d
  | none => none

/-- The operations a row can have. `clear` starts a section, and
`string`, the text of a router, is outside the definition. -/
def knownOps : List String :=
  ["add", "refuse", "remove", "find", "findexact", "collect", "collectexact",
    "list", "listexact", "matches", "get", "string", "clear"]

/-- What is wrong with a row whatever its section: an operation that no
runner knows, an `add` with no data or with `null`, which both ports
refuse, or anything in the fourth column of a row but a `clear` row,
whose options are the only thing that column holds. An answer put there
would otherwise go unchecked. -/
def rowProblem (file : String) (row : Row) : Option String :=
  let at_ := s!"{file}:{row.line}: {row.op} {row.pat}"
  if !knownOps.contains row.op then some s!"{at_}: unknown operation"
  else if row.op == "add" && (row.data.isNone || row.data == some "null") then
    some s!"{at_}: an add must have data: remove clears a pattern"
  else if row.op != "clear" && (row.extra.any (!·.trimAscii.isEmpty)) then
    some s!"{at_}: only a clear row has a fourth column, its options"
  else none

/-- The expected answer of a `list` row, read back into patterns that
are canonical for the section's key order. -/
def expectedList (o : KeyOrder) (text : String) :
    Except String (List (Entry String)) := do
  let arr ← (← Json.parse text).getArr?
  arr.toList.mapM fun e => do
    let m ← pairsOf (← e.getObjVal? "pattern")
    let d ← (← e.getObjVal? "data").getStr?
    pure (canon o m, d)

/-- The expected answer of a `collect` row. -/
def expectedCollect (text : String) : Except String (List String) := do
  let arr ← (← Json.parse text).getArr?
  arr.toList.mapM Json.getStr?

/-- Run a section through the model, with the section's key order, and
return a message for each row that disagrees with it, and how many rows
were checked. A query's pairs are those whose values are values. A
pattern, or a partial pattern, with a value that is not a value is not
one that the definition can take, as both ports refuse it. -/
def checkSection (file : String) (order : KeyOrder) (rows : List Row) :
    List String × Nat := Id.run do
  let mut r : Router String := Router.empty order
  let mut bad : List String := []
  let mut checked := 0
  if !validOrder order then
    let line := (rows.head?.map (·.line)).getD 0
    bad := bad ++ [s!"{file}:{line}: no router can be made with the key order {order}"]
  for row in rows do
    let q := queryPairs row
    let at_ := s!"{file}:{row.line}: {row.op} {row.pat}"
    let cannot := s!"{at_}: the definition cannot take this pattern"
    match row.op, patternPairs row with
    | "add", some pairs =>
      if !keyed pairs then bad := bad ++ [cannot]
      r := r.add pairs (addData row)
    | "remove", some pairs =>
      if !keyed pairs then bad := bad ++ [cannot]
      -- A row with an expected answer checks it: whether the pattern held
      -- data. A row without one only removes.
      match expected row with
      | some want =>
        checked := checked + 1
        let got := toString (r.held pairs)
        if want != "true" && want != "false" then
          bad := bad ++ [s!"{at_}: unreadable expectation: {want}"]
        else if got != want then
          bad := bad ++ [s!"{at_}: expected {want}, definition {got}"]
      | none => pure ()
      r := r.remove pairs
    | "refuse", pat =>
      checked := checked + 1
      match pat with
      | some pairs =>
        if keyed pairs then
          bad := bad ++ [s!"{at_}: the definition takes this pattern"]
        -- For the model this changes nothing, as `Router.add_refused`
        -- shows.
        r := r.add pairs (addData row)
      | none => pure ()
    | "find", _ =>
      checked := checked + 1
      let got := showData (r.find (queryOf q))
      let want := row.data.getD "null"
      if got != want then bad := bad ++ [s!"{at_}: expected {want}, definition {got}"]
    | "findexact", _ =>
      checked := checked + 1
      let got := showData (r.findExact q)
      let want := row.data.getD "null"
      if got != want then bad := bad ++ [s!"{at_}: expected {want}, definition {got}"]
    | "collect", _ =>
      checked := checked + 1
      let got := r.collect (queryOf q)
      match expectedCollect (row.data.getD "[]") with
      | .ok want =>
        if got != want then
          bad := bad ++ [s!"{at_}: expected {collectJson want}, definition {collectJson got}"]
      | .error e => bad := bad ++ [s!"{at_}: unreadable expectation: {e}"]
    | "collectexact", _ =>
      checked := checked + 1
      let got := r.collectExact q
      match expectedCollect (row.data.getD "[]") with
      | .ok want =>
        if got != want then
          bad := bad ++ [s!"{at_}: expected {collectJson want}, definition {collectJson got}"]
      | .error e => bad := bad ++ [s!"{at_}: unreadable expectation: {e}"]
    | "list", some pairs =>
      checked := checked + 1
      let got := r.list pairs
      match expectedList order (row.data.getD "[]") with
      | .ok want =>
        if got != want then
          bad := bad ++ [s!"{at_}: expected {listJson want}, definition {listJson got}"]
      | .error e => bad := bad ++ [s!"{at_}: unreadable expectation: {e}"]
    | "listexact", some pairs =>
      checked := checked + 1
      let got := r.listExact pairs
      match expectedList order ((expected row).getD "[]") with
      | .ok want =>
        if got != want then
          bad := bad ++ [s!"{at_}: expected {listJson want}, definition {listJson got}"]
      | .error e => bad := bad ++ [s!"{at_}: unreadable expectation: {e}"]
    | "matches", _ =>
      checked := checked + 1
      let got := r.matches (queryOf q)
      match expectedList order ((expected row).getD "[]") with
      | .ok want =>
        if got != want then
          bad := bad ++ [s!"{at_}: expected {listJson want}, definition {listJson got}"]
      | .error e => bad := bad ++ [s!"{at_}: unreadable expectation: {e}"]
    | "get", some pairs =>
      checked := checked + 1
      let got := showData (r.get pairs)
      let want := row.data.getD "null"
      if got != want then bad := bad ++ [s!"{at_}: expected {want}, definition {got}"]
    -- A pattern with a value that is not a value, in any row but
    -- `refuse`, is one that both ports refuse.
    | "add", none | "remove", none | "list", none | "listexact", none | "get", none =>
      bad := bad ++ [cannot]
    -- `string` rows are outside the definition, and `rowProblem` reports
    -- an operation that no runner knows.
    | _, _ => pure ()
  return (bad, checked)

def check (dir : System.FilePath) : IO UInt32 := do
  let entries ← dir.readDir
  let files := (entries.filter (·.fileName.endsWith ".tsv")).map (·.fileName)
  let files := files.qsort (· < ·)
  let mut failures := 0
  for name in files do
    let text ← IO.FS.readFile (dir / name)
    let all := readRows text
    for b in all.filterMap (rowProblem name) do
      IO.eprintln b
      failures := failures + 1
    let secs := sections all
    let mut checked := 0
    let mut skipped := 0
    for (opts, rows) in secs do
      if outside opts rows then
        skipped := skipped + 1
      else
        let (bad, n) := checkSection name opts.order rows
        checked := checked + n
        for b in bad do
          IO.eprintln b
        failures := failures + bad.length
    let strings := (all.filter (·.op == "string")).length
    let stringNote := if strings == 0 then "" else s!", {strings} string rows skipped"
    IO.println s!"{name}: {checked} rows checked, {skipped} sections with globs or intervals skipped{stringNote}"
  if failures == 0 then
    IO.println "every row agrees with the definition"
    return 0
  else
    IO.eprintln s!"{failures} rows disagree with the definition"
    return 1

/-! ## Generating rows -/

/-- A small deterministic generator, so that the rows are the same on
every run. -/
abbrev Gen := StateM UInt64

def next : Gen UInt64 := do
  let s ← get
  let s' := s * 6364136223846793005 + 1442695040888963407
  set s'
  return s' >>> 33

/-- A number below `n`. -/
def below (n : Nat) : Gen Nat := do
  return (← next).toNat % n

def pick {β} [Inhabited β] (xs : List β) : Gen β := do
  return xs[← below xs.length]!

/-- Keys and values, among them names that `Object.prototype` has, which
are strings like any other. The keys sort as they are listed. The values
are of every type, and most have a twin of another type that is written
alike, so that a value of one type must not be taken for another: `1`
and `"1"`, `10` and `"10"`, `true` and `"true"`, `false` and `"false"`.
The numbers 2 and 10 come in one order as numbers, and their texts
would come in the other. A pattern's value is the star one time in three. A query's is now and
then the star's own text, which is a value like any other there. A
query may have the empty string as a key, which no pattern has. A
partial pattern may be drawn with it too, but both ports refuse to list
for one, so no row is written for it: the draw is kept, so that the
rows after it are drawn as they were. -/
def keys : List Key := ["a", "b", "c", "constructor", "d"]
def subKeys : List Key := keys ++ ["z", ""]
/-- The keys that a section's key order may name: those of the patterns,
and one that only queries have. The later a key comes in the order of
text, the more often it is drawn, as naming it first changes more. -/
def orderKeys : List Key := ["a", "b", "c", "constructor", "d", "z", "b", "c", "constructor", "d"]
def partKeys : List Key := keys ++ keys ++ [""]
def exactVals : List Value :=
  [1, "1", 10, "10", 2, true, "true", false, "false", "toString", 1.5, .number (-3)]
def patVals : List Value := exactVals ++ List.replicate 6 star
def subVals : List Value := exactVals ++ [star]

/-- Some pairs, with distinct keys drawn from `ks` and values from `vs`. -/
def somePairs (ks : List Key) (vs : List Value) (n : Nat) : Gen (List (Key × Value)) := do
  let mut out : List (Key × Value) := []
  for _ in List.range n do
    let k ← pick ks
    if !(out.any (·.1 == k)) then
      out := out ++ [(k, ← pick vs)]
  return out

/-- Values of two types that are written alike. -/
def twins : List (Value × Value) :=
  [(1, "1"), (10, "10"), (true, "true"), (false, "false")]

/-- The value of the other type that is written alike, if there is one. -/
def twin (v : Value) : Value :=
  match twins.lookup v, (twins.map Prod.swap).lookup v with
  | some w, _ => w
  | none, some w => w
  | none, none => v

/-- A query's pairs from a pattern's: a value in place of each star, and
one time in four, in place of an exact value, its twin of the other
type, which the pattern must then not match. -/
def instance_ (p : Pattern) : Gen (List (Key × Value)) :=
  p.mapM fun (k, v) => do
    if v == star then return (k, ← pick subVals)
    else if (← below 4) == 0 then return (k, twin v)
    else return (k, v)

def row (op : String) (p : Pattern) (data : String) : String :=
  s!"{op}\t{(patternJson p).compress}\t{data}"

/-- A query: often one that a pattern holding data matches, with or
without one more pair, so that findExact finds something, and otherwise
drawn at random, with keys no pattern has. A query's pairs come in no
order, and are written in the order of their keys' text. -/
def someQuery (pats : List Pattern) : Gen (List (Key × Value)) := do
  match ← below 3 with
  | 0 => return ← instance_ (← pick pats)
  | 1 => return canon [] ((← instance_ (← pick pats)) ++ (← somePairs subKeys subVals 1))
  | _ => return ← somePairs subKeys subVals (← below 5)

/-- A key order for a section: up to three keys, in the order drawn. One
time in four it names no key. -/
def someOrder : Gen KeyOrder := do
  let mut out : KeyOrder := []
  for _ in List.range (← below 4) do
    let k ← pick orderKeys
    if !(out.contains k) then out := out ++ [k]
  return out

/-! Patterns that compete. A section whose patterns are drawn at random
seldom has two patterns with as many pairs that match one query, which
is where the key order counts. So the later sections take every
pattern from the pairs of one query, the base, which then matches them
all. -/

/-- A base: an exact value for each key. -/
def someBase : Gen (List (Key × Value)) :=
  keys.mapM fun k => do return (k, ← pick exactVals)

/-- Some distinct keys, `n` of them where there are as many. -/
def someKeys (n : Nat) : Gen (List Key) := do
  let mut out : List Key := []
  for _ in List.range (4 * keys.length) do
    let k ← pick keys
    if out.length < n && !(out.contains k) then out := out ++ [k]
  return out

/-- The pairs of a pattern that the base matches: some of the base's
pairs, with the star in place of one value in three. Two times in three
it has `width` pairs, as most patterns of its section do, so that they
come in the order of their keys. One time in three it has the keys of a
pattern drawn before, so that the two differ only in where they have the
star, and findExact must choose between them: half of those times it has
the star exactly where the other has a value. -/
def competingPairs (base : List (Key × Value)) (width : Nat) (pats : List Pattern) :
    Gen (List (Key × Value)) := do
  let again := (← below 3) == 0
  let wide := (← below 3) != 0
  let flip := (← below 2) == 0
  if again && !pats.isEmpty then
    let p ← pick pats
    p.mapM fun (k, v) => do
      let exact := (base.lookup k).getD v
      let starred := (← below 3) == 0
      return (k, if flip then (if v == star then exact else star)
        else if starred then star else exact)
  else
    let ks ← if wide then someKeys width else someKeys (← below 5)
    (base.filter fun (k, _) => ks.contains k).mapM fun (k, v) => do
      return (k, if (← below 3) == 0 then star else v)

/-- The `clear` row that ends a section, with the options of the section
after it. -/
def clearRow (gex : Bool) (order : KeyOrder) : String :=
  let opts := (if gex then [("gex", Json.bool true)] else []) ++
    (if order.isEmpty then [] else [("order", Json.arr (order.map Json.str).toArray)])
  if opts.isEmpty then "clear" else s!"clear\t\{}\t\t{(Json.mkObj opts).compress}"

/-- A query for a section whose patterns compete: the base, or the base
without one pair, or with another value for one key, or only its pairs
for the keys of one pattern, which findExact can then find, or a query
as any other section has. -/
def competingQuery (base : List (Key × Value)) (pats : List Pattern) :
    Gen (List (Key × Value)) := do
  match ← below 6 with
  | 0 => return base
  | 1 => return base.eraseIdx (← below base.length)
  | 2 =>
    let i ← below base.length
    let v ← pick exactVals
    return base.zipIdx.map fun ((k, w), j) => if j == i then (k, v) else (k, w)
  | 3 | 4 =>
    let p ← pick pats
    return base.filter fun (k, _) => p.keys.contains k
  | _ => someQuery pats

/-- The rows of one section, which runs with the key order `order`. With
`compete`, its patterns are taken from one base. -/
def genSection (id : Nat) (order : KeyOrder) (compete : Bool) : Gen (List String) := do
  let canon := Patrun.canon order
  let base ← if compete then someBase else pure []
  let width ← if compete then pure (1 + (← below 3)) else pure 0
  let query := fun (pats : List Pattern) =>
    if compete then competingQuery base pats else someQuery pats
  -- Patterns are added in the order they are drawn: no answer depends on
  -- the order of adding.
  let mut pats : List Pattern := []
  let count ← if compete then pure (4 + (← below 5)) else pure (1 + (← below 6))
  for _ in List.range count do
    let pairs ← if compete then competingPairs base width pats
      else somePairs keys patVals (← below 4)
    let p := canon pairs
    if !(pats.contains p) then pats := pats ++ [p]
  let named := pats.zipIdx.map fun (p, i) => (p, s!"S{id}P{i + 1}")
  let mut r : Router String := Router.empty order
  let mut out : List String := [s!"# section {id}"]
  for (p, d) in named do
    r := r.add p (some d)
    out := out ++ [row "add" p d]
  -- One section in three tries a pattern with the empty string as a key,
  -- which both ports must refuse, and which changes nothing.
  if (← below 3) == 0 then
    let p := canon ((← somePairs keys patVals (← below 3)) ++ [("", ← pick patVals)])
    let before := r.entries
    r := r.add p (some s!"S{id}X")
    if r.entries == before then
      out := out ++ [row "refuse" p s!"S{id}X"]
  for _ in List.range 8 do
    let q ← query pats
    out := out ++ [row "find" (canon q) (showData (r.find (queryOf q))),
      row "findexact" (canon q) (showData (r.findExact q)),
      row "collect" (canon q) (collectJson (r.collect (queryOf q))),
      row "collectexact" (canon q) (collectJson (r.collectExact q)),
      -- The patterns that collect gives, with their data, most specific
      -- first.
      row "matches" (canon q) (listJson (r.matches (queryOf q)))]
    -- The same pairs as a pattern: get asks for that pattern itself, and
    -- a star among them for the pattern that has the star. Pairs with the
    -- empty string as a key hold nothing, but both ports refuse to be
    -- asked for them, so no row asks.
    if keyed q then
      out := out ++ [row "get" (canon q) (showData (r.get q))]
  -- Where several patterns have the same keys, findExact must choose
  -- among them for the base's pairs at those keys.
  -- The base matches every pattern of its section, and matches gives
  -- them all in the order by which find chooses.
  if compete then
    out := out ++ [row "matches" (canon base) (listJson (r.matches (queryOf base)))]
    for ks in (pats.map (·.keys)).eraseDups do
      if (pats.filter (·.keys == ks)).length > 1 then
        let q := base.filter fun (k, _) => ks.contains k
        out := out ++ [row "findexact" (canon q) (showData (r.findExact q)),
          row "collectexact" (canon q) (collectJson (r.collectExact q))]
  for _ in List.range 3 do
    let part ← match ← below 2 with
      | 0 => somePairs partKeys patVals (← below 3)
      | _ => do
        let p ← pick pats
        pure (p.take (← below (p.length + 1)))
    -- A partial pattern with the empty string as a key lists nothing,
    -- but both ports refuse it, so no row asks for one.
    if keyed part then
      out := out ++ [row "list" (canon part) (listJson (r.list part)),
        row "listexact" (canon part) (listJson (r.listExact part))]
  -- Patterns are left holding nothing by remove, which answers whether
  -- the pattern held data. One time in three the pattern is drawn afresh,
  -- so that it may never have been added, and then nothing changes and
  -- remove answers false.
  for _ in List.range (1 + (← below 2)) do
    let p ← match ← below 3 with
      | 0 => pure (canon (← somePairs keys patVals (← below 4)))
      | _ => pick pats
    let held := r.held p
    r := r.remove p
    -- This draw chose, once, between remove and an add with no data. It is
    -- kept so that the rows after it are drawn as they were.
    let _ ← below 2
    out := out ++ [s!"remove\t{(patternJson p).compress}\t{held}"]
  for _ in List.range 4 do
    let q ← query pats
    out := out ++ [row "find" (canon q) (showData (r.find (queryOf q))),
      row "collect" (canon q) (collectJson (r.collect (queryOf q))),
      row "matches" (canon q) (listJson (r.matches (queryOf q)))]
  out := out ++ [row "list" [] (listJson (r.list []))]
  -- Every pattern that was added, now that some hold nothing. These rows
  -- draw nothing, so the rows before and after them are as they were.
  for (p, _) in named do
    out := out ++ [row "get" p (showData (r.get p))]
  return out

/-- How many sections draw their patterns at random and have no key
order, and how many sections there are. -/
def plainSections : Nat := 60
def allSections : Nat := 100

def rows : IO UInt32 := do
  IO.println "# Rows that the definition in spec/ writes, with `make spec`."
  IO.println "# Do not edit them by hand. Both ports run them as they run"
  IO.println "# every file here. The definition covers exact values and the"
  IO.println "# star. A value is a string, a number or a boolean, and is the"
  IO.println "# same as another only with the same type: 1 is not \"1\"."
  IO.println "# Every other section runs with gex on, where the star must mean"
  IO.println "# the same. A refuse row is an add that must be refused."
  IO.println "# A remove row gives, in its third column, whether the pattern held data."
  IO.println s!"# Sections {plainSections + 1} to {allSections} take their patterns from the pairs of one"
  IO.println "# query, so that many patterns match it and the order of find must"
  IO.println "# choose. Most of them run with a key order, which is among the"
  IO.println "# options on the clear row before the section."
  IO.println "# Columns: operation\tpattern (JSON)\tdata\texpected\toptions (JSON, optional)"
  IO.println ""
  let gen : Gen (List String) := do
    let mut out : List String := []
    let mut order : KeyOrder := []
    for i in List.range allSections do
      out := out ++ (← genSection (i + 1) order (i ≥ plainSections))
      -- Section i + 1 is followed by section i + 2, which has gex on if
      -- its number is even, and may have a key order if it comes after
      -- the plain sections. The key order is drawn after the rows of the
      -- section before it, so that the plain sections are the same rows
      -- whether or not any section has a key order.
      order ← if i + 1 < plainSections || i + 1 == allSections then pure []
        else someOrder
      out := out ++ [clearRow (i % 2 == 0) order, ""]
    return out
  let (lines, _) := gen.run 20261201
  for l in lines do
    IO.println l
  return 0

def main (args : List String) : IO UInt32 := do
  match args with
  | ["check", dir] => check dir
  | ["rows"] => rows
  | _ =>
    IO.eprintln "usage: oracle check DIR | oracle rows"
    return 2
