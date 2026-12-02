import Patrun
import Lean.Data.Json

/-!
# The oracle

Runs the model of `Patrun.Model`, which is proved to answer as the
definition says, against the rows that both ports share.

* `oracle check DIR` reads every `.tsv` file in `DIR`, as the ports'
  runners do, and checks each `find`, `findexact`, `collect`,
  `collectexact` and `list` row against the definition. A `refuse` row is an add that both ports
  must refuse: it checks that the definition cannot take the pattern
  either, and that every `add` and `remove` row has a pattern it can
  take. Sections that turn on intervals, or that turn on gex and add a
  glob, are outside the definition and are skipped. A lone star is not a
  glob, so a gex section whose only special value is the star is
  checked. It fails if any row disagrees.
* `oracle rows` prints rows that the definition generates, for
  `test/data/spec.tsv`, which both ports then run as they run every file
  there. Every other section runs with gex on, where the star must mean
  the same.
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
    let line := raw.trim
    if line.isEmpty || line.startsWith "#" then none
    else
      let parts := line.splitOn "\t"
      some {
        line := i + 1
        op := parts.headD ""
        pat := (parts.getD 1 "").trim |> fun p => if p.isEmpty then "{}" else p
        data := parts[2]?
        extra := parts[3]?
      }

/-- The pairs of a JSON object whose values are strings. -/
def pairsOf (json : Json) : Except String (List (Key × Val)) :=
  match json with
  | .obj kvs => kvs.toList.mapM fun (k, v) =>
      match v with
      | .str s => pure (k, s)
      | _ => throw s!"the value of {k} is not a string"
  | _ => throw "not an object"

/-- The pairs of a row's pattern. Both runners read a pattern they cannot
parse as `{}`. -/
def rowPairs (row : Row) : List (Key × Val) :=
  match Json.parse row.pat >>= pairsOf with
  | .ok pairs => pairs
  | .error _ => []

/-- The matchers that a `clear` row's options turn on for the section
after it. -/
structure Opts where
  gex : Bool := false
  interval : Bool := false

def optsOf (row : Row) : Opts :=
  match row.extra.map Json.parse with
  | some (.ok opts) =>
    let on (name : String) := match opts.getObjVal? name with
      | .ok (.bool b) => b
      | _ => false
    { gex := on "gex", interval := on "interval" }
  | _ => {}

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
def isGlob (v : Val) : Bool :=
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

def listJson (es : List (Pattern × String)) : String :=
  (Json.arr (es.map fun (p, d) =>
    Json.mkObj [("match", patternJson p), ("data", Json.str d)]).toArray).compress

/-- The data of an `add` row: `null` adds no data. -/
def addData (row : Row) : Option String :=
  match row.data with
  | some "null" => none
  | some d => some d
  | none => none

/-- The expected answer of a `list` row, read back into patterns. -/
def expectedList (text : String) : Except String (List (Pattern × String)) := do
  let arr ← (← Json.parse text).getArr?
  arr.toList.mapM fun e => do
    let m ← pairsOf (← e.getObjVal? "match")
    let d ← (← e.getObjVal? "data").getStr?
    pure (canon m, d)

/-- The expected answer of a `collect` row. -/
def expectedCollect (text : String) : Except String (List String) := do
  let arr ← (← Json.parse text).getArr?
  arr.toList.mapM Json.getStr?

/-- Run a section through the model, and return a message for each row
that disagrees with it, and how many rows were checked. -/
def checkSection (file : String) (rows : List Row) : List String × Nat := Id.run do
  let mut r : Router String := Router.empty
  let mut bad : List String := []
  let mut checked := 0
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
      r := r.remove pairs
    | "refuse" =>
      checked := checked + 1
      if keyed pairs then
        bad := bad ++ [s!"{at_}: the definition takes this pattern"]
      -- For the model this changes nothing, as `Router.add_refused` shows.
      r := r.add pairs (addData row)
    | "find" =>
      checked := checked + 1
      let got := showData (r.find (subjectOf pairs))
      let want := row.data.getD "null"
      if got != want then bad := bad ++ [s!"{at_}: expected {want}, definition {got}"]
    | "findexact" =>
      checked := checked + 1
      let got := showData (r.findExact pairs)
      let want := row.data.getD "null"
      if got != want then bad := bad ++ [s!"{at_}: expected {want}, definition {got}"]
    | "collect" =>
      checked := checked + 1
      let got := r.collect (subjectOf pairs)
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
      match expectedList (row.data.getD "[]") with
      | .ok want =>
        if got != want then
          bad := bad ++ [s!"{at_}: expected {listJson want}, definition {listJson got}"]
      | .error e => bad := bad ++ [s!"{at_}: unreadable expectation: {e}"]
    | _ => pure ()
  return (bad, checked)

def check (dir : System.FilePath) : IO UInt32 := do
  let entries ← dir.readDir
  let files := (entries.filter (·.fileName.endsWith ".tsv")).map (·.fileName)
  let files := files.qsort (· < ·)
  let mut failures := 0
  for name in files do
    let text ← IO.FS.readFile (dir / name)
    let secs := sections (readRows text)
    let mut checked := 0
    let mut skipped := 0
    for (opts, rows) in secs do
      if outside opts rows then
        skipped := skipped + 1
      else
        let (bad, n) := checkSection name rows
        checked := checked + n
        for b in bad do
          IO.eprintln b
        failures := failures + bad.length
    IO.println s!"{name}: {checked} rows checked, {skipped} sections with globs or intervals skipped"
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
subject's is now and then the star's own text, which is a value like any
other there. A subject, and a partial pattern, may have the empty string
as a key, which no pattern has. -/
def keys : List Key := ["a", "b", "c", "constructor", "d"]
def subKeys : List Key := keys ++ ["z", ""]
def partKeys : List Key := keys ++ keys ++ [""]
def patVals : List Val := ["1", "2", "10", "toString", star, star]
def subVals : List Val :=
  ["1", "2", "10", "toString", "1", "2", "10", "toString", "1", "2", "10", star]

/-- Some pairs, with distinct keys drawn from `ks` and values from `vs`. -/
def somePairs (ks : List Key) (vs : List Val) (n : Nat) : Gen (List (Key × Val)) := do
  let mut out : List (Key × Val) := []
  for _ in List.range n do
    let k ← pick ks
    if !(out.any (·.1 == k)) then
      out := out ++ [(k, ← pick vs)]
  return out

/-- A subject's pairs from a pattern's: a value in place of each star. -/
def instance_ (p : Pattern) : Gen (List (Key × Val)) :=
  p.mapM fun (k, v) => do
    if v == star then return (k, ← pick subVals) else return (k, v)

def row (op : String) (p : Pattern) (data : String) : String :=
  s!"{op}\t{(patternJson p).compress}\t{data}"

/-- A subject: often one that a pattern holding data matches, with or
without one more pair, so that findexact finds something, and otherwise
drawn at random, with keys no pattern has. -/
def someSubject (pats : List Pattern) : Gen (List (Key × Val)) := do
  match ← below 3 with
  | 0 => return ← instance_ (← pick pats)
  | 1 => return canon ((← instance_ (← pick pats)) ++ (← somePairs subKeys subVals 1))
  | _ => return ← somePairs subKeys subVals (← below 5)

/-- The rows of one section. `gexNext` says whether the section after it
runs with gex on. -/
def genSection (id : Nat) (gexNext : Bool) : Gen (List String) := do
  -- Patterns are added in the order they are drawn: no answer depends on
  -- the order of adding.
  let mut pats : List Pattern := []
  for _ in List.range (1 + (← below 6)) do
    let p := canon (← somePairs keys patVals (← below 4))
    if !(pats.contains p) then pats := pats ++ [p]
  let named := pats.zipIdx.map fun (p, i) => (p, s!"S{id}P{i + 1}")
  let mut r : Router String := Router.empty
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
    let s ← someSubject pats
    out := out ++ [row "find" (canon s) (showData (r.find (subjectOf s))),
      row "findexact" (canon s) (showData (r.findExact s)),
      row "collect" (canon s) (collectJson (r.collect (subjectOf s))),
      row "collectexact" (canon s) (collectJson (r.collectExact s))]
  for _ in List.range 3 do
    let part ← match ← below 2 with
      | 0 => somePairs partKeys patVals (← below 3)
      | _ => do
        let p ← pick pats
        pure (p.take (← below (p.length + 1)))
    out := out ++ [row "list" (canon part) (listJson (r.list part))]
  -- Patterns are left holding nothing in both ways, by remove and by an add
  -- with no data. One time in three the pattern is drawn afresh, so that
  -- it may never have been added, and then nothing changes.
  for _ in List.range (1 + (← below 2)) do
    let p ← match ← below 3 with
      | 0 => pure (canon (← somePairs keys patVals (← below 4)))
      | _ => pick pats
    r := r.remove p
    if (← below 2) == 0 then
      out := out ++ [s!"remove\t{(patternJson p).compress}"]
    else
      out := out ++ [row "add" p "null"]
  for _ in List.range 4 do
    let s ← someSubject pats
    out := out ++ [row "find" (canon s) (showData (r.find (subjectOf s))),
      row "collect" (canon s) (collectJson (r.collect (subjectOf s)))]
  let clear := if gexNext then "clear\t{}\t\t{\"gex\":true}" else "clear"
  out := out ++ [row "list" [] (listJson (r.list [])), clear, ""]
  return out

def rows : IO UInt32 := do
  IO.println "# Rows that the definition in spec/ writes, with `make spec`."
  IO.println "# Do not edit them by hand. Both ports run them as they run"
  IO.println "# every file here. The definition covers exact values and the"
  IO.println "# star. Every other section runs with gex on, where the star"
  IO.println "# must mean the same. A refuse row is an add that must be refused."
  IO.println "# Columns: operation\tpattern (JSON)\tdata\texpected\toptions (JSON, optional)"
  IO.println ""
  let gen : Gen (List String) := do
    let mut out : List String := []
    for i in List.range 60 do
      -- Section i + 1 is followed by section i + 2, which has gex on if
      -- its number is even.
      out := out ++ (← genSection (i + 1) (i % 2 == 0))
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
