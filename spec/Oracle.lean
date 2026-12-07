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
* `oracle rows` prints rows that the definition generates, for
  `test/data/spec.tsv`, which both ports then run as they run every file
  there. Every other section runs with gex on, where the star must mean
  the same. The later sections take their patterns from the pairs of one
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

/-- The pairs of a JSON object whose values are strings. -/
def pairsOf (json : Json) : Except String (List (Key × Value)) :=
  match json with
  | .obj kvs => kvs.toList.mapM fun (k, v) =>
      match v with
      | .str s => pure (k, s)
      | _ => throw s!"the value of {k} is not a string"
  | _ => throw "not an object"

/-- The pairs of a row's pattern. Both runners read a pattern they cannot
parse as `{}`. -/
def rowPairs (row : Row) : List (Key × Value) :=
  match Json.parse row.pat >>= pairsOf with
  | .ok pairs => pairs
  | .error _ => []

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

/-- Whether a value is a glob to the gex matcher: it has a `*` or a `?`,
and is not the star alone, which is the definition's own. -/
def isGlob (v : Value) : Bool :=
  v != star && v.any (fun c => c == '*' || c == '?')

/-- Whether a section is outside the definition: it turns on intervals,
or it turns on gex and adds or removes a pattern with a glob. -/
def outside (opts : Opts) (rows : List Row) : Bool :=
  opts.interval ||
  (opts.gex && rows.any fun row =>
    (row.op == "add" || row.op == "remove") && (rowPairs row).any (isGlob ·.2))

/-! ## Checking rows -/

def showData : Option String → String
  | some d => d
  | none => "null"

def collectJson (ds : List String) : String :=
  (Json.arr (ds.map Json.str).toArray).compress

def patternJson (p : Pattern) : Json :=
  Json.mkObj (p.map fun (k, v) => (k, Json.str v))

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

/-- The expected answer of a row whose answer is not data: in the third
column, where `list` has it, or else in the fourth. -/
def expected (row : Row) : Option String :=
  match row.data with
  | some d => if d.trimAscii.isEmpty then row.extra else some d
  | none => row.extra

/-- The expected answer of a `remove` row, if it has one: in the fourth
column, or else in the third. -/
def expectedRemove (row : Row) : Option String :=
  match row.extra with
  | some d => if d.trimAscii.isEmpty then row.data else some d
  | none => match row.data with
    | some d => if d.trimAscii.isEmpty then none else some d
    | none => none

/-- The operations a row can have. `clear` starts a section, and
`string`, the text of a router, is outside the definition. -/
def knownOps : List String :=
  ["add", "refuse", "remove", "find", "findexact", "collect", "collectexact",
    "list", "listexact", "matches", "get", "string", "clear"]

/-- What is wrong with a row whatever its section: an operation that no
runner knows, or an `add` with no data or with `null`, which both ports
refuse. -/
def rowProblem (file : String) (row : Row) : Option String :=
  let at_ := s!"{file}:{row.line}: {row.op} {row.pat}"
  if !knownOps.contains row.op then some s!"{at_}: unknown operation"
  else if row.op == "add" && (row.data.isNone || row.data == some "null") then
    some s!"{at_}: an add must have data: remove clears a pattern"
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
were checked. -/
def checkSection (file : String) (order : KeyOrder) (rows : List Row) :
    List String × Nat := Id.run do
  let mut r : Router String := Router.empty order
  let mut bad : List String := []
  let mut checked := 0
  if !validOrder order then
    let line := (rows.head?.map (·.line)).getD 0
    bad := bad ++ [s!"{file}:{line}: no router can be made with the key order {order}"]
  for row in rows do
    let pairs := rowPairs row
    let at_ := s!"{file}:{row.line}: {row.op} {row.pat}"
    match row.op with
    | "add" =>
      if !keyed pairs then
        bad := bad ++ [s!"{at_}: the definition cannot take this pattern"]
      r := r.add pairs (addData row)
    | "remove" =>
      if !keyed pairs then
        bad := bad ++ [s!"{at_}: the definition cannot take this pattern"]
      -- A row with an expected answer checks it: whether the pattern held
      -- data. A row without one only removes.
      match expectedRemove row with
      | some want =>
        checked := checked + 1
        let got := toString (r.held pairs)
        if want != "true" && want != "false" then
          bad := bad ++ [s!"{at_}: unreadable expectation: {want}"]
        else if got != want then
          bad := bad ++ [s!"{at_}: expected {want}, definition {got}"]
      | none => pure ()
      r := r.remove pairs
    | "refuse" =>
      checked := checked + 1
      if keyed pairs then
        bad := bad ++ [s!"{at_}: the definition takes this pattern"]
      -- For the model this changes nothing, as `Router.add_refused` shows.
      r := r.add pairs (addData row)
    | "find" =>
      checked := checked + 1
      let got := showData (r.find (queryOf pairs))
      let want := row.data.getD "null"
      if got != want then bad := bad ++ [s!"{at_}: expected {want}, definition {got}"]
    | "findexact" =>
      checked := checked + 1
      let got := showData (r.findExact pairs)
      let want := row.data.getD "null"
      if got != want then bad := bad ++ [s!"{at_}: expected {want}, definition {got}"]
    | "collect" =>
      checked := checked + 1
      let got := r.collect (queryOf pairs)
      match expectedCollect (row.data.getD "[]") with
      | .ok want =>
        if got != want then
          bad := bad ++ [s!"{at_}: expected {collectJson want}, definition {collectJson got}"]
      | .error e => bad := bad ++ [s!"{at_}: unreadable expectation: {e}"]
    | "collectexact" =>
      checked := checked + 1
      let got := r.collectExact pairs
      match expectedCollect (row.data.getD "[]") with
      | .ok want =>
        if got != want then
          bad := bad ++ [s!"{at_}: expected {collectJson want}, definition {collectJson got}"]
      | .error e => bad := bad ++ [s!"{at_}: unreadable expectation: {e}"]
    | "list" =>
      checked := checked + 1
      let got := r.list pairs
      match expectedList order (row.data.getD "[]") with
      | .ok want =>
        if got != want then
          bad := bad ++ [s!"{at_}: expected {listJson want}, definition {listJson got}"]
      | .error e => bad := bad ++ [s!"{at_}: unreadable expectation: {e}"]
    | "listexact" =>
      checked := checked + 1
      let got := r.listExact pairs
      match expectedList order ((expected row).getD "[]") with
      | .ok want =>
        if got != want then
          bad := bad ++ [s!"{at_}: expected {listJson want}, definition {listJson got}"]
      | .error e => bad := bad ++ [s!"{at_}: unreadable expectation: {e}"]
    | "matches" =>
      checked := checked + 1
      let got := r.matches (queryOf pairs)
      match expectedList order ((expected row).getD "[]") with
      | .ok want =>
        if got != want then
          bad := bad ++ [s!"{at_}: expected {listJson want}, definition {listJson got}"]
      | .error e => bad := bad ++ [s!"{at_}: unreadable expectation: {e}"]
    | "get" =>
      checked := checked + 1
      let got := showData (r.get pairs)
      let want := row.data.getD "null"
      if got != want then bad := bad ++ [s!"{at_}: expected {want}, definition {got}"]
    -- `string` rows are outside the definition, and `rowProblem` reports
    -- an operation that no runner knows.
    | _ => pure ()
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
have two whole numbers that come in one order as numbers and in the other
as text, 2 and 10. A pattern's value is the star one time in three. A
query's is now and then the star's own text, which is a value like any
other there. A query may have the empty string as a key, which no
pattern has. A partial pattern may be drawn with it too, but both ports
refuse to list for one, so no row is written for it: the draw is kept,
so that the rows after it are drawn as they were. -/
def keys : List Key := ["a", "b", "c", "constructor", "d"]
def subKeys : List Key := keys ++ ["z", ""]
/-- The keys that a section's key order may name: those of the patterns,
and one that only queries have. The later a key comes in the order of
text, the more often it is drawn, as naming it first changes more. -/
def orderKeys : List Key := ["a", "b", "c", "constructor", "d", "z", "b", "c", "constructor", "d"]
def partKeys : List Key := keys ++ keys ++ [""]
def exactVals : List Value := ["1", "2", "10", "toString"]
def patVals : List Value := exactVals ++ [star, star]
def subVals : List Value :=
  ["1", "2", "10", "toString", "1", "2", "10", "toString", "1", "2", "10", star]

/-- Some pairs, with distinct keys drawn from `ks` and values from `vs`. -/
def somePairs (ks : List Key) (vs : List Value) (n : Nat) : Gen (List (Key × Value)) := do
  let mut out : List (Key × Value) := []
  for _ in List.range n do
    let k ← pick ks
    if !(out.any (·.1 == k)) then
      out := out ++ [(k, ← pick vs)]
  return out

/-- A query's pairs from a pattern's: a value in place of each star. -/
def instance_ (p : Pattern) : Gen (List (Key × Value)) :=
  p.mapM fun (k, v) => do
    if v == star then return (k, ← pick subVals) else return (k, v)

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
    out := out ++ [s!"remove\t{(patternJson p).compress}\t\t{held}"]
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
  IO.println "# star. Every other section runs with gex on, where the star"
  IO.println "# must mean the same. A refuse row is an add that must be refused."
  IO.println "# A remove row gives, in its fourth column, whether the pattern held data."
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
