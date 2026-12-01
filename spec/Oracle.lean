import Patrun
import Lean.Data.Json

/-!
# The oracle

Runs the model of `Patrun.Model`, which is proved to answer as the
definition says, against the rows that both ports share.

* `oracle check DIR` reads every `.tsv` file in `DIR`, as the ports'
  runners do, and checks each `find`, `findexact`, `collect` and `list`
  row against the definition. Sections that turn on globs or intervals
  are outside the definition and are skipped. It fails if any row
  disagrees.
* `oracle rows` prints rows that the definition generates, for
  `test/data/spec.tsv`, which both ports then run as they run every file
  there.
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

/-- Whether a `clear` row's options turn on a matcher outside the
definition. -/
def matcherOn (row : Row) : Bool :=
  match row.extra.map Json.parse with
  | some (.ok opts) =>
    let on (name : String) := match opts.getObjVal? name with
      | .ok (.bool b) => b
      | _ => false
    on "gex" || on "interval"
  | _ => false

/-- The rows of a file in sections, each starting after a `clear`, with
whether the section is outside the definition. -/
def sections (rows : List Row) : List (Bool × List Row) :=
  let step := fun (acc : List (Bool × List Row) × Bool × List Row) (row : Row) =>
    let (done, skip, cur) := acc
    if row.op == "clear" then
      ((if cur.isEmpty then done else done ++ [(skip, cur)]), matcherOn row, [])
    else (done, skip, cur ++ [row])
  let (done, skip, cur) := rows.foldl step ([], false, [])
  if cur.isEmpty then done else done ++ [(skip, cur)]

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
    | "add" => r := r.add pairs (addData row)
    | "remove" => r := r.remove pairs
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
    for (skip, rows) in secs do
      if skip then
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
are strings like any other. The keys sort as they are listed. -/
def keys : List Key := ["a", "b", "c", "constructor", "d"]
def vals : List Val := ["1", "2", "3", "toString"]

/-- Some pairs, with distinct keys drawn from `ks`. -/
def somePairs (ks : List Key) (n : Nat) : Gen (List (Key × Val)) := do
  let mut out : List (Key × Val) := []
  for _ in List.range n do
    let k ← pick ks
    if !(out.any (·.1 == k)) then
      out := out ++ [(k, ← pick vals)]
  return out

def row (op : String) (p : Pattern) (data : String) : String :=
  s!"{op}\t{(patternJson p).compress}\t{data}"

/-- A subject: often a pattern that holds data, with or without one more
pair, so that findexact finds something, and otherwise drawn at random,
with a key no pattern has. -/
def someSubject (pats : List Pattern) : Gen (List (Key × Val)) := do
  match ← below 3 with
  | 0 => return ← pick pats
  | 1 => return canon ((← pick pats) ++ (← somePairs (keys ++ ["z"]) 1))
  | _ => return ← somePairs (keys ++ ["z"]) (← below 5)

/-- The rows of one section, with the router they leave. -/
def genSection (id : Nat) : Gen (List String) := do
  let mut drawn : List Pattern := []
  for _ in List.range (1 + (← below 6)) do
    let p := canon (← somePairs keys (← below 4))
    if !(drawn.contains p) then drawn := drawn ++ [p]
  -- Added in the order of `list`, so that the TypeScript port, which
  -- lists the values of a key in the order they were added, lists them as
  -- the definition does.
  let pats := drawn.mergeSort (fun a b => decide (a.listKey ≤ b.listKey))
  let named := pats.zipIdx.map fun (p, i) => (p, s!"S{id}P{i + 1}")
  let mut r : Router String := Router.empty
  let mut out : List String := [s!"# section {id}"]
  for (p, d) in named do
    r := r.add p (some d)
    out := out ++ [row "add" p d]
  for _ in List.range 8 do
    let s ← someSubject pats
    out := out ++ [row "find" (canon s) (showData (r.find (subjectOf s))),
      row "findexact" (canon s) (showData (r.findExact s)),
      row "collect" (canon s) (collectJson (r.collect (subjectOf s)))]
  for _ in List.range 3 do
    let part ← match ← below 2 with
      | 0 => somePairs keys (← below 3)
      | _ => do
        let p ← pick pats
        pure (p.take (← below (p.length + 1)))
    -- Both ports list the empty pattern for any partial pattern: see the
    -- README. So no row lists with pairs while the empty pattern holds data.
    if part.isEmpty || (r.table []).isNone then
      out := out ++ [row "list" (canon part) (listJson (r.list part))]
  for _ in List.range (1 + (← below 2)) do
    let p ← pick pats
    -- Neither port can remove the empty pattern: see the README.
    if !p.isEmpty then
      r := r.remove p
      out := out ++ [s!"remove\t{(patternJson p).compress}"]
  for _ in List.range 4 do
    let s ← someSubject pats
    out := out ++ [row "find" (canon s) (showData (r.find (subjectOf s))),
      row "collect" (canon s) (collectJson (r.collect (subjectOf s)))]
  out := out ++ [row "list" [] (listJson (r.list [])), "clear", ""]
  return out

def rows : IO UInt32 := do
  IO.println "# Rows that the definition in spec/ writes, with `make spec`."
  IO.println "# Do not edit them by hand. Both ports run them as they run"
  IO.println "# every file here. The definition covers exact values only."
  IO.println "# Columns: operation\tpattern (JSON)\tdata\texpected"
  IO.println ""
  let gen : Gen (List String) := do
    let mut out : List String := []
    for i in List.range 40 do
      out := out ++ (← genSection (i + 1))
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
