import Patrun.Basic
import Patrun.Order

/-!
# The model

A router computed from its key order and a list of the patterns that
hold data, with a proof for each operation that it answers as the
definition says. The oracle runs this model to check the shared rows.
-/

namespace Patrun

/-! ## Lists of pairs -/

section Lookup

variable {κ β : Type} [BEq κ] [LawfulBEq κ]

theorem lookup_mem : ∀ {l : List (κ × β)} {k : κ} {b : β},
    l.lookup k = some b → (k, b) ∈ l
  | [], _, _, h => by simp at h
  | (k', b') :: l, k, b, h => by
    by_cases hk : k = k'
    · subst hk
      simp [List.lookup] at h
      subst h
      simp
    · have hk' : (k == k') = false := by simp [hk]
      simp only [List.lookup, hk'] at h
      exact List.mem_cons_of_mem _ (lookup_mem h)

theorem lookup_of_mem : ∀ {l : List (κ × β)} {k : κ} {b : β},
    (l.map (·.1)).Nodup → (k, b) ∈ l → l.lookup k = some b
  | [], _, _, _, h => by simp at h
  | (k', b') :: l, k, b, hn, h => by
    simp only [List.map_cons, List.nodup_cons] at hn
    simp only [List.mem_cons, Prod.mk.injEq] at h
    rcases h with ⟨rfl, rfl⟩ | h
    · simp [List.lookup]
    · have hk : k ≠ k' := fun e => hn.1 (e ▸ List.mem_map.mpr ⟨(k, b), h, rfl⟩)
      have hk' : (k == k') = false := by simp [hk]
      simp only [List.lookup, hk']
      exact lookup_of_mem hn.2 h

theorem lookup_isSome_of_mem : ∀ {l : List (κ × β)} {kv : κ × β},
    kv ∈ l → ∃ b, l.lookup kv.1 = some b
  | [], _, h => by simp at h
  | (k', b') :: l, kv, h => by
    by_cases hk : kv.1 = k'
    · exact ⟨b', by simp [List.lookup, hk]⟩
    · simp only [List.mem_cons] at h
      rcases h with rfl | h
      · exact absurd rfl hk
      · obtain ⟨b, hb⟩ := lookup_isSome_of_mem h
        have hk' : (kv.1 == k') = false := by simp [hk]
        exact ⟨b, by simp only [List.lookup, hk', hb]⟩

theorem lookup_filter_self : ∀ {l : List (κ × β)} {k : κ},
    (l.filter (fun e => e.1 != k)).lookup k = none
  | [], _ => rfl
  | (k', b') :: l, k => by
    by_cases hk : k' = k
    · subst hk
      simp [lookup_filter_self]
    · have hk' : (k == k') = false := by simpa using Ne.symm hk
      simp [hk, List.lookup, hk', lookup_filter_self]

theorem lookup_filter_ne : ∀ {l : List (κ × β)} {k q : κ},
    q ≠ k → (l.filter (fun e => e.1 != k)).lookup q = l.lookup q
  | [], _, _, _ => rfl
  | (k', b') :: l, k, q, hq => by
    by_cases hk : k' = k
    · subst hk
      have hq' : (q == k') = false := by simpa using hq
      simp [List.lookup, hq', lookup_filter_ne hq]
    · simp [hk, List.lookup, lookup_filter_ne hq]

end Lookup

/-! ## Canonical patterns -/

/-- Insert a pair into a pattern that is canonical for a key order,
replacing the value of its key if the pattern has it. -/
def insertPair (o : KeyOrder) (kv : Key × Value) : Pattern → Pattern
  | [] => [kv]
  | a :: rest =>
    if o.label kv.1 < o.label a.1 then kv :: a :: rest
    else if kv.1 = a.1 then kv :: rest
    else a :: insertPair o kv rest

/-- The canonical pattern of a list of pairs, for a key order. Of two
pairs with one key, the later wins, as when the keys of an object are set
in turn. -/
def canon (o : KeyOrder) (pairs : List (Key × Value)) : Pattern :=
  pairs.foldl (fun p kv => insertPair o kv p) []

theorem string_lt_of_not_lt {a b : String} (h : ¬ b < a) (hne : a ≠ b) : a < b := by
  by_cases hab : a < b
  · exact hab
  · exact absurd (Std.Antisymm.antisymm (r := (¬ · < · : String → String → Prop)) a b hab h) hne

theorem mem_insertPair {o : KeyOrder} {kv x : Key × Value} {p : Pattern} :
    x ∈ insertPair o kv p → x = kv ∨ x ∈ p := by
  induction p with
  | nil =>
    intro h
    simp only [insertPair, List.mem_singleton] at h
    exact Or.inl h
  | cons a rest ih =>
    intro h
    by_cases h₁ : o.label kv.1 < o.label a.1
    · simp only [insertPair, h₁, ↓reduceIte] at h
      simpa using h
    · by_cases h₂ : kv.1 = a.1
      · simp only [insertPair, h₁, ↓reduceIte] at h
        rw [ite_eq_left h₂] at h
        simp only [List.mem_cons] at h ⊢
        rcases h with h | h
        · exact Or.inl h
        · exact Or.inr (Or.inr h)
      · simp only [insertPair, h₁, h₂, ↓reduceIte, List.mem_cons] at h
        simp only [List.mem_cons]
        rcases h with h | h
        · exact Or.inr (Or.inl h)
        · rcases ih h with h | h
          · exact Or.inl h
          · exact Or.inr (Or.inr h)

theorem insertPair_ascending {o : KeyOrder} {kv : Key × Value} {p : Pattern}
    (hp : p.Ascending o) : (insertPair o kv p).Ascending o := by
  induction p with
  | nil => simp [insertPair, Pattern.Ascending]
  | cons a rest ih =>
    unfold Pattern.Ascending at hp
    rw [List.pairwise_cons] at hp
    by_cases h₁ : o.label kv.1 < o.label a.1
    · simp only [insertPair, h₁, ↓reduceIte, Pattern.Ascending]
      rw [List.pairwise_cons]
      refine ⟨?_, List.pairwise_cons.mpr hp⟩
      intro x hx
      simp only [List.mem_cons] at hx
      rcases hx with rfl | hx
      · exact h₁
      · exact Std.lt_trans h₁ (hp.1 x hx)
    · by_cases h₂ : kv.1 = a.1
      · simp only [insertPair, h₁, ↓reduceIte, Pattern.Ascending]
        rw [ite_eq_left h₂, List.pairwise_cons]
        exact ⟨fun x hx => h₂ ▸ hp.1 x hx, hp.2⟩
      · simp only [insertPair, h₁, h₂, ↓reduceIte, Pattern.Ascending]
        rw [List.pairwise_cons]
        refine ⟨?_, ih hp.2⟩
        intro x hx
        rcases mem_insertPair hx with rfl | hx
        · exact string_lt_of_not_lt h₁ (fun e => h₂ (o.label_inj e).symm)
        · exact hp.1 x hx

theorem insertPair_canonical {o : KeyOrder} {kv : Key × Value} {p : Pattern}
    (hk : kv.1 ≠ "") (hp : p.Canonical o) : (insertPair o kv p).Canonical o := by
  refine ⟨insertPair_ascending hp.1, ?_⟩
  intro x hx
  rcases mem_insertPair hx with rfl | hx
  · exact hk
  · exact hp.2 x hx

instance (o : KeyOrder) : Decidable o.Valid := by
  unfold KeyOrder.Valid
  infer_instance

/-- Whether some pairs can make a pattern: none of them has the empty
string for its key. -/
def keyed (pairs : List (Key × Value)) : Bool :=
  pairs.all (fun kv => kv.1 != "")

theorem keyed_iff {pairs : List (Key × Value)} :
    keyed pairs = true ↔ ∀ kv ∈ pairs, kv.1 ≠ "" := by
  simp [keyed]

theorem canon_canonical {o : KeyOrder} {pairs : List (Key × Value)}
    (hk : keyed pairs = true) : (canon o pairs).Canonical o := by
  unfold canon
  suffices h : ∀ (l : List (Key × Value)) (acc : Pattern), (∀ kv ∈ l, kv.1 ≠ "") →
      acc.Canonical o → (l.foldl (fun p kv => insertPair o kv p) acc).Canonical o from
    h pairs [] (keyed_iff.mp hk) ⟨List.Pairwise.nil, by simp⟩
  intro l
  induction l with
  | nil => exact fun _ _ h => h
  | cons kv rest ih =>
    intro acc hl hacc
    exact ih _ (fun x hx => hl x (List.mem_cons_of_mem _ hx))
      (insertPair_canonical (hl kv (by simp)) hacc)

/-! ## Matching -/

/-- Whether a pattern matches a query, computed: the query has a
value for each of its keys, and the value is the pair's unless the pair's
is the star. -/
def isMatch (p : Pattern) (q : Query) : Bool :=
  p.all (fun kv =>
    match q kv.1 with
    | some v => kv.2 == star || kv.2 == v
    | none => false)

theorem isMatch_iff {p : Pattern} {q : Query} : isMatch p q = true ↔ Matches p q := by
  simp only [isMatch, Matches, List.all_eq_true]
  constructor
  · intro h kv hkv
    have hkv' := h kv hkv
    cases hq : q kv.1 with
    | none => simp [hq] at hkv'
    | some v =>
      simp only [hq, Bool.or_eq_true, beq_iff_eq] at hkv'
      exact ⟨v, rfl, hkv'⟩
  · intro h kv hkv
    obtain ⟨v, hv, hor⟩ := h kv hkv
    simp only [hv, Bool.or_eq_true, beq_iff_eq]
    exact hor

/-- Whether a pattern matches a query can be computed, by `isMatch`. -/
instance (p : Pattern) (q : Query) : Decidable (Matches p q) :=
  decidable_of_iff _ isMatch_iff

/-- A finite query, from its pairs. -/
def queryOf (pairs : List (Key × Value)) : Query :=
  fun k => pairs.lookup k

/-! So `decide` proves whether a pattern matches a finite query. A value
is the same as another only with the same type. -/

example : Matches [("a", "1"), ("b", "*")] (queryOf [("a", "1"), ("b", "2")]) := by decide

example : ¬ Matches [("a", "1"), ("b", "*")] (queryOf [("a", "1")]) := by decide

example : Matches [("a", 1), ("b", true), ("c", 1.5)]
    (queryOf [("a", 1.0), ("b", true), ("c", 1.50)]) := by decide

example : ¬ Matches [("a", 1)] (queryOf [("a", "1")]) := by decide

example : ¬ Matches [("b", true)] (queryOf [("b", "true")]) := by decide

/-- The star takes a value of any type. -/
example : Matches [("a", "*"), ("b", "*"), ("c", "*")]
    (queryOf [("a", "x"), ("b", 2), ("c", false)]) := by decide

/-- A decimal written as a value is `Rat`'s own reading of it. -/
theorem Value.ofScientific_eq (m : Nat) (s : Bool) (e : Nat) :
    (OfScientific.ofScientific m s e : Value) =
      Value.number (OfScientific.ofScientific m s e) := by
  simp only [OfScientific.ofScientific, Rat.ofScientific_def]
  rfl

/-- Whether a pattern has every key of a finite query, computed. -/
def covers (p : Pattern) (pairs : List (Key × Value)) : Bool :=
  pairs.all (fun kv => kv.1 ∈ p.keys)

theorem covers_iff {p : Pattern} {pairs : List (Key × Value)} :
    covers p pairs = true ↔ Covers p (queryOf pairs) := by
  simp only [covers, List.all_eq_true, decide_eq_true_eq]
  constructor
  · intro h k v hkv
    exact h (k, v) (lookup_mem hkv)
  · intro h kv hkv
    obtain ⟨v, hv⟩ := lookup_isSome_of_mem hkv
    exact h kv.1 v hv

/-! ## The router -/

/-- A router: its key order, and the patterns that hold data, each with
its data. -/
structure Router (α : Type) where
  order : KeyOrder
  entries : List (Entry α)

namespace Router

variable {α : Type}

/-- A router with a key order and no patterns. -/
def empty (o : KeyOrder) : Router α := ⟨o, []⟩

/-- The table a router holds. -/
def table (r : Router α) : Table α :=
  fun p => r.entries.lookup p

/-- Every pattern of a valid router is canonical for its key order, and
none appears twice. `add` and `remove` keep a router valid. -/
def Valid (r : Router α) : Prop :=
  (∀ e ∈ r.entries, e.1.Canonical r.order) ∧ (r.entries.map (·.1)).Nodup

/-- Store data at the canonical pattern of some pairs, or with no data,
store nothing there. Pairs that cannot make a pattern, as one of them has
the empty string for its key, change nothing: both ports refuse them with
an error. -/
def add (r : Router α) (pairs : List (Key × Value)) (d : Option α) : Router α :=
  if keyed pairs then
    ⟨r.order, r.entries.filter (fun e => e.1 != canon r.order pairs) ++
      d.toList.map (fun x => (canon r.order pairs, x))⟩
  else r

/-- Store nothing at the canonical pattern of some pairs. -/
def remove (r : Router α) (pairs : List (Key × Value)) : Router α :=
  r.add pairs none

theorem empty_valid (o : KeyOrder) : (empty o : Router α).Valid :=
  ⟨by simp [empty], by simp [empty]⟩

/-- Pairs that cannot make a pattern leave the router as it was. -/
theorem add_refused (r : Router α) {pairs : List (Key × Value)} (d : Option α)
    (hk : keyed pairs = false) : r.add pairs d = r := by
  simp [add, hk]

/-- A router keeps the key order it was made with. -/
@[simp] theorem add_order (r : Router α) (pairs : List (Key × Value)) (d : Option α) :
    (r.add pairs d).order = r.order := by
  unfold add
  split <;> rfl

@[simp] theorem remove_order (r : Router α) (pairs : List (Key × Value)) :
    (r.remove pairs).order = r.order :=
  add_order r pairs none

theorem add_valid {r : Router α} (hr : r.Valid) (pairs : List (Key × Value))
    (d : Option α) : (r.add pairs d).Valid := by
  by_cases hk : keyed pairs = true
  · simp only [add, hk, ↓reduceIte]
    constructor
    · intro e he
      simp only [List.mem_append, List.mem_filter, List.mem_map, Option.mem_toList] at he
      rcases he with ⟨he, _⟩ | ⟨x, _, rfl⟩
      · exact hr.1 e he
      · exact canon_canonical hk
    · simp only [List.map_append, List.nodup_append]
      refine ⟨hr.2.sublist (List.filter_sublist.map _), ?_, ?_⟩
      · cases d <;> simp
      · intro a ha b hb
        simp only [List.mem_map, List.mem_filter, bne_iff_ne, ne_eq] at ha
        cases d <;> simp_all
  · rw [add_refused r d (by simpa using hk)]
    exact hr

/-- `add` changes the table as the definition's `Table.add` does, for
pairs that can make a pattern. -/
theorem table_add (r : Router α) {pairs : List (Key × Value)} (d : Option α)
    (hk : keyed pairs = true) :
    (r.add pairs d).table = r.table.add (canon r.order pairs) d := by
  funext p'
  simp only [table, add, hk, ↓reduceIte, Table.add, List.lookup_append]
  by_cases hp' : p' = canon r.order pairs
  · subst hp'
    simp only [lookup_filter_self, Option.none_or, ↓reduceIte]
    cases d <;> simp
  · rw [lookup_filter_ne hp', ite_eq_right hp']
    have hp'' : (p' == canon r.order pairs) = false := by simp [hp']
    cases h : r.entries.lookup p' <;> cases d <;> simp [List.lookup, hp'']

/-! ## find -/

/-- Of a list of entries, the one whose pattern comes first. -/
def best (o : KeyOrder) : List (Entry α) → Option (Entry α)
  | [] => none
  | e :: es =>
    match best o es with
    | none => some e
    | some b => if Before o e.1 b.1 then some e else some b

theorem best_mem {o : KeyOrder} : ∀ {l : List (Entry α)} {b : Entry α},
    best o l = some b → b ∈ l
  | [], _, h => by simp [best] at h
  | e :: es, b, h => by
    cases hb : best o es with
    | none =>
      simp only [best, hb, Option.some.injEq] at h
      subst h
      simp
    | some b' =>
      simp only [best, hb] at h
      split at h
      · cases h
        simp
      · cases h
        exact List.mem_cons_of_mem _ (best_mem hb)

theorem best_eq_none {o : KeyOrder} : ∀ {l : List (Entry α)}, best o l = none → l = []
  | [], _ => rfl
  | e :: es, h => by
    cases hb : best o es with
    | none => simp [best, hb] at h
    | some b' =>
      simp only [best, hb] at h
      split at h <;> simp at h

theorem best_first {o : KeyOrder} {q : Query} :
    ∀ {l : List (Entry α)} {b : Entry α},
    (∀ e ∈ l, Matches e.1 q) → (l.map (·.1)).Nodup → best o l = some b →
    ∀ e ∈ l, e.1 = b.1 ∨ Before o b.1 e.1
  | [], _, _, _, h => by simp [best] at h
  | e :: es, b, hm, hn, h => by
    simp only [List.map_cons, List.nodup_cons] at hn
    have hm' : ∀ x ∈ es, Matches x.1 q := fun x hx => hm x (List.mem_cons_of_mem _ hx)
    cases hb : best o es with
    | none =>
      have hnil := best_eq_none hb
      subst hnil
      simp only [best, Option.some.injEq] at h
      subst h
      intro x hx
      simp only [List.mem_singleton] at hx
      subst hx
      exact Or.inl rfl
    | some b' =>
      have ih := best_first hm' hn.2 hb
      have hb'mem := best_mem hb
      simp only [best, hb] at h
      split at h
      · rename_i hbef
        simp only [Option.some.injEq] at h
        subst h
        intro x hx
        simp only [List.mem_cons] at hx
        rcases hx with rfl | hx
        · exact Or.inl rfl
        · rcases ih x hx with h' | h'
          · exact Or.inr (by rw [h']; exact hbef)
          · exact Or.inr (hbef.trans h')
      · rename_i hbef
        simp only [Option.some.injEq] at h
        subst h
        intro x hx
        simp only [List.mem_cons] at hx
        rcases hx with rfl | hx
        · have hne : x.1 ≠ b'.1 := fun heq =>
            hn.1 (heq ▸ List.mem_map.mpr ⟨b', hb'mem, rfl⟩)
          rcases Before.total (o := o) (hm x (by simp))
            (hm b' (List.mem_cons_of_mem _ hb'mem)) hne with h' | h'
          · exact absurd h' hbef
          · exact Or.inr h'
        · exact ih x hx

/-- find: the data of the matching pattern that comes first. -/
def find (r : Router α) (q : Query) : Option α :=
  (best r.order (r.entries.filter (fun e => isMatch e.1 q))).map (·.2)

theorem find_spec {r : Router α} (hr : r.Valid) (q : Query) :
    Find r.order r.table q (r.find q) := by
  unfold find
  have hnd : ((r.entries.filter (fun e => isMatch e.1 q)).map (·.1)).Nodup :=
    hr.2.sublist (List.filter_sublist.map _)
  have hall : ∀ e ∈ r.entries.filter (fun e => isMatch e.1 q), Matches e.1 q :=
    fun e he => isMatch_iff.mp (List.mem_filter.mp he).2
  cases hb : best r.order (r.entries.filter (fun e => isMatch e.1 q)) with
  | none =>
    have hnil := best_eq_none hb
    show ∀ p' e, ¬ Candidate r.order r.table q p' e
    intro p' e ⟨_, hp', hm⟩
    have hin : (p', e) ∈ r.entries.filter (fun e => isMatch e.1 q) :=
      List.mem_filter.mpr ⟨lookup_mem hp', isMatch_iff.mpr hm⟩
    rw [hnil] at hin
    simp at hin
  | some b =>
    have hbm := List.mem_filter.mp (best_mem hb)
    show ∃ p, Candidate r.order r.table q p b.2 ∧
      ∀ p' e, Candidate r.order r.table q p' e → p' ≠ p → Before r.order p p'
    refine ⟨b.1, ⟨hr.1 b hbm.1, lookup_of_mem hr.2 hbm.1, isMatch_iff.mp hbm.2⟩, ?_⟩
    intro p' e ⟨_, hp', hm⟩ hne
    have hin : (p', e) ∈ r.entries.filter (fun e => isMatch e.1 q) :=
      List.mem_filter.mpr ⟨lookup_mem hp', isMatch_iff.mpr hm⟩
    rcases best_first hall hnd hb (p', e) hin with h | h
    · exact absurd h hne
    · exact h

/-- find answers alike for two routers with the same key order that hold
the same table, however their patterns were added. -/
theorem find_eq_of_table_eq {r r' : Router α} (hr : r.Valid) (hr' : r'.Valid)
    (ho : r.order = r'.order) (h : r.table = r'.table) (q : Query) :
    r.find q = r'.find q :=
  Find.unique (find_spec hr q) (by rw [ho, h]; exact find_spec hr' q)

/-! ## findExact -/

/-- findExact, for a finite query: the data of the first, in the order
of find, of the matching patterns that have every key of the query. -/
def findExact (r : Router α) (pairs : List (Key × Value)) : Option α :=
  (best r.order (r.entries.filter
    (fun e => isMatch e.1 (queryOf pairs) && covers e.1 pairs))).map (·.2)

theorem findExact_spec {r : Router α} (hr : r.Valid) (pairs : List (Key × Value)) :
    FindExact r.order r.table (queryOf pairs) (r.findExact pairs) := by
  unfold findExact
  have hnd : ((r.entries.filter
      (fun e => isMatch e.1 (queryOf pairs) && covers e.1 pairs)).map (·.1)).Nodup :=
    hr.2.sublist (List.filter_sublist.map _)
  have hall : ∀ e ∈ r.entries.filter
      (fun e => isMatch e.1 (queryOf pairs) && covers e.1 pairs),
      Matches e.1 (queryOf pairs) := fun e he =>
    isMatch_iff.mp (Bool.and_eq_true_iff.mp (List.mem_filter.mp he).2).1
  have hin : ∀ p' e, Candidate r.order r.table (queryOf pairs) p' e →
      Covers p' (queryOf pairs) →
      (p', e) ∈ r.entries.filter
        (fun e => isMatch e.1 (queryOf pairs) && covers e.1 pairs) :=
    fun p' e ⟨_, hp', hm⟩ hc => List.mem_filter.mpr
      ⟨lookup_mem hp', Bool.and_eq_true_iff.mpr ⟨isMatch_iff.mpr hm, covers_iff.mpr hc⟩⟩
  cases hb : best r.order (r.entries.filter
      (fun e => isMatch e.1 (queryOf pairs) && covers e.1 pairs)) with
  | none =>
    have hnil := best_eq_none hb
    show ∀ p' e, Candidate r.order r.table (queryOf pairs) p' e →
      ¬ Covers p' (queryOf pairs)
    intro p' e hp' hc
    have := hin p' e hp' hc
    rw [hnil] at this
    simp at this
  | some b =>
    have hbm := List.mem_filter.mp (best_mem hb)
    have hbk := Bool.and_eq_true_iff.mp hbm.2
    show ∃ p, Candidate r.order r.table (queryOf pairs) p b.2 ∧
      Covers p (queryOf pairs) ∧
      ∀ p' e, Candidate r.order r.table (queryOf pairs) p' e → Covers p' (queryOf pairs) →
        p' ≠ p → Before r.order p p'
    refine ⟨b.1, ⟨hr.1 b hbm.1, lookup_of_mem hr.2 hbm.1, isMatch_iff.mp hbk.1⟩,
      covers_iff.mp hbk.2, ?_⟩
    intro p' e hp' hc hne
    rcases best_first hall hnd hb (p', e) (hin p' e hp' hc) with h | h
    · exact absurd h hne
    · exact h

/-! ## collect -/

/-- The order of collect, as a comparison for sorting. -/
def rankLe (o : KeyOrder) (a b : Entry α) : Bool :=
  decide (a.1.rank o ≤ b.1.rank o)

/-- collect: the data of every matching pattern, in the order of
`rank`. -/
def collect (r : Router α) (q : Query) : List α :=
  ((r.entries.filter (fun e => isMatch e.1 q)).mergeSort (rankLe r.order)).map (·.2)

theorem collect_spec {r : Router α} (hr : r.Valid) (q : Query) :
    Collect r.order r.table q (r.collect q) := by
  have hperm := List.mergeSort_perm (r.entries.filter (fun e => isMatch e.1 q))
    (rankLe r.order)
  refine ⟨(r.entries.filter (fun e => isMatch e.1 q)).mergeSort (rankLe r.order),
    rfl, ?_, ?_⟩
  · intro p d
    rw [hperm.mem_iff, List.mem_filter]
    constructor
    · rintro ⟨hmem, hm⟩
      exact ⟨hr.1 _ hmem, lookup_of_mem hr.2 hmem, isMatch_iff.mp hm⟩
    · rintro ⟨_, hl, hm⟩
      exact ⟨lookup_mem hl, isMatch_iff.mpr hm⟩
  · have hsorted := List.pairwise_mergeSort (le := rankLe r.order)
      (fun a b c hab hbc => by
        simp only [rankLe, decide_eq_true_eq] at hab hbc ⊢
        exact List.le_trans hab hbc)
      (fun a b => by
        simp only [rankLe, Bool.or_eq_true, decide_eq_true_eq]
        exact List.le_total _ _)
      (r.entries.filter (fun e => isMatch e.1 q))
    have hnd : (((r.entries.filter (fun e => isMatch e.1 q)).mergeSort
        (rankLe r.order)).map (·.1)).Nodup :=
      (hperm.map _).nodup_iff.mpr (hr.2.sublist (List.filter_sublist.map _))
    rw [List.Nodup, List.pairwise_map] at hnd
    refine (hsorted.and hnd).imp_of_mem ?_
    intro a b ha hb ⟨hle, hne⟩
    have ha' := isMatch_iff.mp (List.mem_filter.mp (hperm.mem_iff.mp ha)).2
    have hb' := isMatch_iff.mp (List.mem_filter.mp (hperm.mem_iff.mp hb)).2
    have hk : a.1.rank r.order ≠ b.1.rank r.order :=
      fun hk => hne (eq_of_rank_eq ha' hb' hk)
    simp only [rankLe, decide_eq_true_eq] at hle
    rcases List.le_iff_lt_or_eq.mp hle with h | h
    · exact h
    · exact absurd h hk

/-- collectExact, for a finite query: the data of every matching
pattern that has every key of the query, in the order of `rank`. -/
def collectExact (r : Router α) (pairs : List (Key × Value)) : List α :=
  ((r.entries.filter
    (fun e => isMatch e.1 (queryOf pairs) && covers e.1 pairs)).mergeSort
      (rankLe r.order)).map (·.2)

theorem collectExact_spec {r : Router α} (hr : r.Valid) (pairs : List (Key × Value)) :
    CollectExact r.order r.table (queryOf pairs) (r.collectExact pairs) := by
  have hperm := List.mergeSort_perm (r.entries.filter
    (fun e => isMatch e.1 (queryOf pairs) && covers e.1 pairs)) (rankLe r.order)
  refine ⟨(r.entries.filter
    (fun e => isMatch e.1 (queryOf pairs) && covers e.1 pairs)).mergeSort
      (rankLe r.order), rfl, ?_, ?_⟩
  · intro p d
    rw [hperm.mem_iff, List.mem_filter]
    constructor
    · rintro ⟨hmem, hmc⟩
      have hmc' := Bool.and_eq_true_iff.mp hmc
      exact ⟨⟨hr.1 _ hmem, lookup_of_mem hr.2 hmem, isMatch_iff.mp hmc'.1⟩,
        covers_iff.mp hmc'.2⟩
    · rintro ⟨⟨_, hl, hm⟩, hc⟩
      exact ⟨lookup_mem hl,
        Bool.and_eq_true_iff.mpr ⟨isMatch_iff.mpr hm, covers_iff.mpr hc⟩⟩
  · have hsorted := List.pairwise_mergeSort (le := rankLe r.order)
      (fun a b c hab hbc => by
        simp only [rankLe, decide_eq_true_eq] at hab hbc ⊢
        exact List.le_trans hab hbc)
      (fun a b => by
        simp only [rankLe, Bool.or_eq_true, decide_eq_true_eq]
        exact List.le_total _ _)
      (r.entries.filter (fun e => isMatch e.1 (queryOf pairs) && covers e.1 pairs))
    have hnd : (((r.entries.filter
        (fun e => isMatch e.1 (queryOf pairs) && covers e.1 pairs)).mergeSort
        (rankLe r.order)).map (·.1)).Nodup :=
      (hperm.map _).nodup_iff.mpr (hr.2.sublist (List.filter_sublist.map _))
    rw [List.Nodup, List.pairwise_map] at hnd
    refine (hsorted.and hnd).imp_of_mem ?_
    intro a b ha hb ⟨hle, hne⟩
    have ha' := isMatch_iff.mp (Bool.and_eq_true_iff.mp
      (List.mem_filter.mp (hperm.mem_iff.mp ha)).2).1
    have hb' := isMatch_iff.mp (Bool.and_eq_true_iff.mp
      (List.mem_filter.mp (hperm.mem_iff.mp hb)).2).1
    have hk : a.1.rank r.order ≠ b.1.rank r.order :=
      fun hk => hne (eq_of_rank_eq ha' hb' hk)
    simp only [rankLe, decide_eq_true_eq] at hle
    rcases List.le_iff_lt_or_eq.mp hle with h | h
    · exact h
    · exact absurd h hk

/-! ## matches -/

/-- The order of find, as a comparison for sorting: more pairs first, and
among patterns with as many pairs, the order of `rank`. -/
def beforeLe (o : KeyOrder) (a b : Entry α) : Bool :=
  decide (b.1.length < a.1.length ∨ (a.1.length = b.1.length ∧ a.1.rank o ≤ b.1.rank o))

/-- matches: every pattern that holds data and matches the query, with
its data, in the order of find. -/
def «matches» (r : Router α) (q : Query) : List (Entry α) :=
  (r.entries.filter (fun e => isMatch e.1 q)).mergeSort (beforeLe r.order)

theorem matches_spec {r : Router α} (hr : r.Valid) (q : Query) :
    Matching r.order r.table q (r.matches q) := by
  have hperm := List.mergeSort_perm (r.entries.filter (fun e => isMatch e.1 q))
    (beforeLe r.order)
  refine ⟨?_, ?_⟩
  · intro p d
    unfold «matches»
    rw [hperm.mem_iff, List.mem_filter]
    constructor
    · rintro ⟨hmem, hm⟩
      exact ⟨hr.1 _ hmem, lookup_of_mem hr.2 hmem, isMatch_iff.mp hm⟩
    · rintro ⟨_, hl, hm⟩
      exact ⟨lookup_mem hl, isMatch_iff.mpr hm⟩
  · have hsorted := List.pairwise_mergeSort (le := beforeLe r.order)
      (fun a b c hab hbc => by
        simp only [beforeLe, decide_eq_true_eq] at hab hbc ⊢
        rcases hab with hab | ⟨hab, hab'⟩ <;> rcases hbc with hbc | ⟨hbc, hbc'⟩
        · exact Or.inl (Nat.lt_trans hbc hab)
        · exact Or.inl (by omega)
        · exact Or.inl (by omega)
        · exact Or.inr ⟨hab.trans hbc, List.le_trans hab' hbc'⟩)
      (fun a b => by
        simp only [beforeLe, Bool.or_eq_true, decide_eq_true_eq]
        rcases Nat.lt_trichotomy a.1.length b.1.length with h | h | h
        · exact Or.inr (Or.inl h)
        · rcases List.le_total (a.1.rank r.order) (b.1.rank r.order) with h' | h'
          · exact Or.inl (Or.inr ⟨h, h'⟩)
          · exact Or.inr (Or.inr ⟨h.symm, h'⟩)
        · exact Or.inl (Or.inl h))
      (r.entries.filter (fun e => isMatch e.1 q))
    have hnd : (((r.entries.filter (fun e => isMatch e.1 q)).mergeSort
        (beforeLe r.order)).map (·.1)).Nodup :=
      (hperm.map _).nodup_iff.mpr (hr.2.sublist (List.filter_sublist.map _))
    rw [List.Nodup, List.pairwise_map] at hnd
    unfold «matches»
    refine (hsorted.and hnd).imp_of_mem ?_
    intro a b ha hb ⟨hle, hne⟩
    have ha' := isMatch_iff.mp (List.mem_filter.mp (hperm.mem_iff.mp ha)).2
    have hb' := isMatch_iff.mp (List.mem_filter.mp (hperm.mem_iff.mp hb)).2
    simp only [beforeLe, decide_eq_true_eq] at hle
    rcases hle with h | ⟨h, h'⟩
    · exact Or.inl h
    · have hk : a.1.rank r.order ≠ b.1.rank r.order :=
        fun hk => hne (eq_of_rank_eq ha' hb' hk)
      rcases List.le_iff_lt_or_eq.mp h' with h' | h'
      · exact Or.inr ⟨h, h'⟩
      · exact absurd h' hk

/-- find answers the data of the first entry that matches answers, or
nothing when matches answers none. -/
theorem find_eq_matches_head {r : Router α} (hr : r.Valid) (q : Query) :
    r.find q = (r.matches q).head?.map (·.2) :=
  Find.unique (find_spec hr q) (matches_spec hr q).find

/-- The data that matches answers are those that collect answers, in
another order. This holds for any router. -/
theorem matches_perm_collect (r : Router α) (q : Query) :
    ((r.matches q).map (·.2)).Perm (r.collect q) :=
  ((List.mergeSort_perm _ _).map _).trans ((List.mergeSort_perm _ _).map _).symm

/-! ## list -/

/-- Whether a pattern contains a partial pattern, computed: it has every
pair of it, or for a pair with the star, the pair's key. -/
def containsAll (p part : Pattern) : Bool :=
  part.all (fun kv => if kv.2 = star then decide (kv.1 ∈ p.keys) else decide (kv ∈ p))

theorem containsAll_iff {p part : Pattern} :
    containsAll p part = true ↔ p.Contains part := by
  simp only [containsAll, Pattern.Contains, List.all_eq_true]
  constructor
  · intro h kv hkv
    have hkv' := h kv hkv
    split at hkv' <;> rename_i hs
    · rw [ite_eq_left hs]
      exact of_decide_eq_true hkv'
    · rw [ite_eq_right hs]
      exact of_decide_eq_true hkv'
  · intro h kv hkv
    have hkv' := h kv hkv
    split at hkv' <;> rename_i hs
    · rw [ite_eq_left hs]
      exact decide_eq_true hkv'
    · rw [ite_eq_right hs]
      exact decide_eq_true hkv'

/-- The order of list, as a comparison for sorting. -/
def listLe (o : KeyOrder) (a b : Entry α) : Bool :=
  decide (a.1.listKey o ≤ b.1.listKey o)

/-- list: every pattern that holds data and contains the partial
pattern, with its data, in the order of `listKey`. -/
def list (r : Router α) (part : Pattern) : List (Entry α) :=
  (r.entries.filter (fun e => containsAll e.1 part)).mergeSort (listLe r.order)

/-- The place of a pair in `list` is the label of its key and then the
value itself. -/
theorem listKey_cons (o : KeyOrder) (kv : Key × Value) (p : Pattern) :
    Pattern.listKey o (kv :: p) = ⟨o.label kv.1, kv.2⟩ :: p.listKey o :=
  rfl

theorem listKey_inj {o : KeyOrder} : ∀ {p p' : Pattern},
    p.listKey o = p'.listKey o → p = p'
  | [], [], _ => rfl
  | [], _ :: _, h => by simp [Pattern.listKey] at h
  | _ :: _, [], h => by simp [Pattern.listKey] at h
  | a :: p, b :: p', h => by
    simp only [listKey_cons, List.cons.injEq, Place.mk.injEq] at h
    obtain ⟨⟨h₁, h₂⟩, h₃⟩ := h
    have hab : a = b := Prod.ext (o.label_inj h₁) h₂
    subst hab
    congr 1
    exact listKey_inj h₃

theorem list_spec {r : Router α} (hr : r.Valid) (part : Pattern) :
    Listing r.order r.table part (r.list part) := by
  have hperm := List.mergeSort_perm (r.entries.filter (fun e => containsAll e.1 part))
    (listLe r.order)
  refine ⟨?_, ?_⟩
  · intro p d
    unfold list
    rw [hperm.mem_iff, List.mem_filter]
    constructor
    · rintro ⟨hmem, hc⟩
      exact ⟨hr.1 _ hmem, lookup_of_mem hr.2 hmem, containsAll_iff.mp hc⟩
    · rintro ⟨_, hl, hc⟩
      exact ⟨lookup_mem hl, containsAll_iff.mpr hc⟩
  · have hsorted := List.pairwise_mergeSort (le := listLe r.order)
      (fun a b c hab hbc => by
        simp only [listLe, decide_eq_true_eq] at hab hbc ⊢
        exact listKey_le_trans hab hbc)
      (fun a b => by
        simp only [listLe, Bool.or_eq_true, decide_eq_true_eq]
        exact List.le_total _ _)
      (r.entries.filter (fun e => containsAll e.1 part))
    have hnd : (((r.entries.filter (fun e => containsAll e.1 part)).mergeSort
        (listLe r.order)).map (·.1)).Nodup :=
      (hperm.map _).nodup_iff.mpr (hr.2.sublist (List.filter_sublist.map _))
    rw [List.Nodup, List.pairwise_map] at hnd
    unfold list
    refine (hsorted.and hnd).imp_of_mem ?_
    intro a b _ _ ⟨hle, hne⟩
    have hk : a.1.listKey r.order ≠ b.1.listKey r.order :=
      fun hk => hne (listKey_inj hk)
    simp only [listLe, decide_eq_true_eq] at hle
    rcases List.le_iff_lt_or_eq.mp hle with h | h
    · exact h
    · exact absurd h hk

/-- Whether a pattern has no other keys than a partial pattern,
computed. -/
def keysWithin (p part : Pattern) : Bool :=
  p.keys.all (fun k => decide (k ∈ part.keys))

theorem keysWithin_iff {p part : Pattern} :
    keysWithin p part = true ↔ p.KeysWithin part := by
  simp [keysWithin, Pattern.KeysWithin]

/-- listExact: every pattern that holds data, contains the partial
pattern and has no other keys than it, with its data, in the order of
`listKey`. -/
def listExact (r : Router α) (part : Pattern) : List (Entry α) :=
  (r.entries.filter (fun e => containsAll e.1 part && keysWithin e.1 part)).mergeSort
    (listLe r.order)

theorem listExact_spec {r : Router α} (hr : r.Valid) (part : Pattern) :
    ListingExact r.order r.table part (r.listExact part) := by
  have hperm := List.mergeSort_perm
    (r.entries.filter (fun e => containsAll e.1 part && keysWithin e.1 part))
    (listLe r.order)
  refine ⟨?_, ?_⟩
  · intro p d
    unfold listExact
    rw [hperm.mem_iff, List.mem_filter, Bool.and_eq_true]
    constructor
    · rintro ⟨hmem, hc, hw⟩
      exact ⟨hr.1 _ hmem, lookup_of_mem hr.2 hmem, containsAll_iff.mp hc,
        keysWithin_iff.mp hw⟩
    · rintro ⟨_, hl, hc, hw⟩
      exact ⟨lookup_mem hl, containsAll_iff.mpr hc, keysWithin_iff.mpr hw⟩
  · have hsorted := List.pairwise_mergeSort (le := listLe r.order)
      (fun a b c hab hbc => by
        simp only [listLe, decide_eq_true_eq] at hab hbc ⊢
        exact listKey_le_trans hab hbc)
      (fun a b => by
        simp only [listLe, Bool.or_eq_true, decide_eq_true_eq]
        exact List.le_total _ _)
      (r.entries.filter (fun e => containsAll e.1 part && keysWithin e.1 part))
    have hnd : (((r.entries.filter
        (fun e => containsAll e.1 part && keysWithin e.1 part)).mergeSort
        (listLe r.order)).map (·.1)).Nodup :=
      (hperm.map _).nodup_iff.mpr (hr.2.sublist (List.filter_sublist.map _))
    rw [List.Nodup, List.pairwise_map] at hnd
    unfold listExact
    refine (hsorted.and hnd).imp_of_mem ?_
    intro a b _ _ ⟨hle, hne⟩
    have hk : a.1.listKey r.order ≠ b.1.listKey r.order :=
      fun hk => hne (listKey_inj hk)
    simp only [listLe, decide_eq_true_eq] at hle
    rcases List.le_iff_lt_or_eq.mp hle with h | h
    · exact h
    · exact absurd h hk

/-! ## get -/

/-- get: the data held at the canonical pattern of some pairs. Pairs that
cannot make a pattern, as one of them has the empty string for its key,
hold nothing; both ports refuse them with an error. -/
def get (r : Router α) (pairs : List (Key × Value)) : Option α :=
  if keyed pairs then r.table (canon r.order pairs) else none

/-- get answers as the definition says, for pairs that can make a
pattern. -/
theorem get_spec (r : Router α) {pairs : List (Key × Value)}
    (hk : keyed pairs = true) :
    Get r.table (canon r.order pairs) (r.get pairs) := by
  simp [Get, get, hk]

/-- Pairs that cannot make a pattern hold nothing. -/
theorem get_refused (r : Router α) {pairs : List (Key × Value)}
    (hk : keyed pairs = false) : r.get pairs = none := by
  simp [get, hk]

/-- What is added at a pattern is what get then gives for it: the data,
or nothing when no data was added. -/
theorem get_add_same (r : Router α) {pairs : List (Key × Value)} (d : Option α)
    (hk : keyed pairs = true) : (r.add pairs d).get pairs = d := by
  simp [get, hk, table_add r d hk, Table.add]

/-- A pattern that is removed holds nothing. -/
theorem get_remove_same (r : Router α) {pairs : List (Key × Value)}
    (hk : keyed pairs = true) : (r.remove pairs).get pairs = none :=
  get_add_same r none hk

/-- An add at one pattern leaves what get gives for every other. -/
theorem get_add_other (r : Router α) {pairs other : List (Key × Value)}
    (d : Option α) (hk : keyed pairs = true)
    (hne : canon r.order other ≠ canon r.order pairs) :
    (r.add pairs d).get other = r.get other := by
  simp [get, table_add r d hk, Table.add, hne]

/-- A pattern contains itself as a partial pattern: at a star, it has the
key. -/
theorem contains_self (p : Pattern) : p.Contains p := by
  intro kv hkv
  split
  · exact List.mem_map_of_mem hkv
  · exact hkv

/-- A pattern that holds data is listed for itself, with that data: get
gives what list gives for the pattern, of the patterns that contain it,
at the pattern itself. -/
theorem get_mem_list {r : Router α} (hr : r.Valid) {pairs : List (Key × Value)}
    {d : α} (h : r.get pairs = some d) :
    (canon r.order pairs, d) ∈ r.list (canon r.order pairs) := by
  by_cases hk : keyed pairs = true
  · simp only [get, hk, ↓reduceIte] at h
    exact ((list_spec hr (canon r.order pairs)).1 _ _).mpr
      ⟨canon_canonical hk, h, contains_self _⟩
  · simp [get, hk] at h

/-! ## remove -/

/-- What remove answers for some pairs: whether their canonical pattern
holds data, which `remove` then clears. Pairs that cannot make a pattern
hold nothing; both ports refuse them with an error. -/
def held (r : Router α) (pairs : List (Key × Value)) : Bool :=
  (r.get pairs).isSome

/-- remove answers as the definition says, for pairs that can make a
pattern. -/
theorem held_spec (r : Router α) {pairs : List (Key × Value)}
    (hk : keyed pairs = true) :
    Remove r.table (canon r.order pairs) (r.held pairs) := by
  simp [Remove, held, get, hk]

/-- Once a pattern is removed, removing it again answers that it held
nothing. -/
theorem held_remove (r : Router α) {pairs : List (Key × Value)}
    (hk : keyed pairs = true) : (r.remove pairs).held pairs = false := by
  simp [held, get_remove_same r hk]


end Router

end Patrun
