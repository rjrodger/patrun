import Patrun.Basic

/-!
# The orders

`Before` is a strict order, and it is total on the patterns that match
any one query, so the answer of find is unique. The answers of
findExact are unique too. All of it holds for every key order that a
router can have. The order of the values of one key in list is a strict
order of all values, in which two distinct values come one way or the
other.
-/

namespace Patrun

/-! The one fact about `<` on strings that the lexicographic order on
lists of strings needs and that Lean's core does not give as an instance,
from the core lemmas. -/

instance : Std.Antisymm (α := String) (¬ · < ·) :=
  ⟨fun _ _ h₁ h₂ => Std.le_antisymm (Std.not_lt.mp h₂) (Std.not_lt.mp h₁)⟩

instance (o : KeyOrder) : DecidableRel (Before o) := fun p p' => by
  unfold Before
  infer_instance

/-- Two distinct lists of strings come in one order or the other. -/
theorem lt_or_gt_of_ne {l₁ l₂ : List String} (h : l₁ ≠ l₂) : l₁ < l₂ ∨ l₂ < l₁ := by
  rcases List.le_total l₁ l₂ with h' | h'
  · rcases List.le_iff_lt_or_eq.mp h' with h' | h'
    · exact Or.inl h'
    · exact absurd h' h
  · rcases List.le_iff_lt_or_eq.mp h' with h' | h'
    · exact Or.inr h'
    · exact absurd h'.symm h

/-! ## The key order

The keys that a key order names come first, in the order it names them,
and the others after them in the order of their text. This is a strict
order of all keys, in which any two distinct keys come one way or the
other, and the labels of the keys come in the same order. So the lists of
strings that place a pattern compare its keys in the key order. -/

/-- A key order gives each key that it names its own place. -/
theorem KeyOrder.place_inj : ∀ {o : KeyOrder} {a b : Key} {i : Nat},
    o.place a = some i → o.place b = some i → a = b
  | [], _, _, _, h, _ => by simp [KeyOrder.place] at h
  | c :: rest, a, b, i, ha, hb => by
    simp only [KeyOrder.place] at ha hb
    by_cases hac : a = c
    · by_cases hbc : b = c
      · rw [hac, hbc]
      · rw [ite_eq_left hac] at ha
        rw [ite_eq_right hbc] at hb
        cases hpb : KeyOrder.place rest b with
        | none => simp [hpb] at hb
        | some j =>
          simp only [hpb, Option.map_some, Option.some.injEq] at hb ha
          omega
    · rw [ite_eq_right hac] at ha
      cases hpa : KeyOrder.place rest a with
      | none => simp [hpa] at ha
      | some j =>
        simp only [hpa, Option.map_some, Option.some.injEq] at ha
        by_cases hbc : b = c
        · rw [ite_eq_left hbc] at hb
          simp only [Option.some.injEq] at hb
          omega
        · rw [ite_eq_right hbc] at hb
          cases hpb : KeyOrder.place rest b with
          | none => simp [hpb] at hb
          | some j' =>
            simp only [hpb, Option.map_some, Option.some.injEq] at hb
            exact KeyOrder.place_inj hpa (by rw [hpb]; congr 1; omega)

/-- A key order names exactly the keys that have a place in it. -/
theorem KeyOrder.place_isSome_iff : ∀ {o : KeyOrder} {k : Key},
    (∃ i, o.place k = some i) ↔ k ∈ o
  | [], k => by simp [KeyOrder.place]
  | c :: rest, k => by
    have ih := KeyOrder.place_isSome_iff (o := rest) (k := k)
    by_cases hkc : k = c
    · simp [KeyOrder.place, hkc]
    · simp only [KeyOrder.place, List.mem_cons, hkc, false_or, ← ih]
      constructor
      · rintro ⟨i, hi⟩
        cases hp : KeyOrder.place rest k with
        | none => simp [hp] at hi
        | some j => exact ⟨j, rfl⟩
      · rintro ⟨j, hj⟩
        exact ⟨j + 1, by simp [hj]⟩

/-- Lists of one character repeated come in the order of their lengths. -/
theorem replicate_lt_replicate (c : Char) : ∀ {i j : Nat},
    List.replicate i c < List.replicate j c ↔ i < j
  | 0, 0 => by simp
  | 0, j + 1 => by simp [List.replicate_succ]
  | i + 1, 0 => by simp [List.replicate_succ]
  | i + 1, j + 1 => by
    rw [List.replicate_succ, List.replicate_succ, List.cons_lt_cons_iff]
    have ih := replicate_lt_replicate c (i := i) (j := j)
    have hc : ¬ c < c := Char.lt_irrefl c
    simp [ih, hc]

/-- Keys come in the order of their labels. -/
theorem KeyOrder.label_lt_iff (o : KeyOrder) (a b : Key) :
    o.label a < o.label b ↔ o.lt a b := by
  unfold KeyOrder.label KeyOrder.lt
  cases o.place a <;> cases o.place b <;>
    simp only [← String.toList_lt_toList_iff, String.toList_ofList, List.cons_lt_cons_iff]
  · have h : ¬ ('1' : Char) < '1' := by decide
    simp [h]
  · have h : ¬ ('1' : Char) < '0' := by decide
    simp [h]
  · have h : ('0' : Char) < '1' := by decide
    simp [h]
  · have h : ¬ ('0' : Char) < '0' := by decide
    simp [h, replicate_lt_replicate]

/-- No two keys share a label. -/
theorem KeyOrder.label_inj (o : KeyOrder) {a b : Key} (h : o.label a = o.label b) :
    a = b := by
  unfold KeyOrder.label at h
  cases ha : o.place a with
  | none =>
    cases hb : o.place b with
    | none =>
      simp only [ha, hb, String.ofList_inj, List.cons.injEq, true_and] at h
      exact String.ext h
    | some j =>
      simp only [ha, hb, String.ofList_inj, List.cons.injEq] at h
      exact absurd h.1 (by decide)
  | some i =>
    cases hb : o.place b with
    | none =>
      simp only [ha, hb, String.ofList_inj, List.cons.injEq] at h
      exact absurd h.1 (by decide)
    | some j =>
      simp only [ha, hb, String.ofList_inj, List.cons.injEq, true_and] at h
      have hij : i = j := by simpa using congrArg List.length h
      exact KeyOrder.place_inj ha (hij ▸ hb)

theorem KeyOrder.lt_irrefl (o : KeyOrder) (a : Key) : ¬ o.lt a a :=
  fun h => Std.lt_irrefl ((o.label_lt_iff a a).mpr h)

theorem KeyOrder.lt_trans (o : KeyOrder) {a b c : Key} (h₁ : o.lt a b) (h₂ : o.lt b c) :
    o.lt a c :=
  (o.label_lt_iff a c).mp
    (Std.lt_trans ((o.label_lt_iff a b).mpr h₁) ((o.label_lt_iff b c).mpr h₂))

/-- Two distinct keys come one way or the other in a key order. -/
theorem KeyOrder.lt_or_gt_of_ne (o : KeyOrder) {a b : Key} (h : a ≠ b) :
    o.lt a b ∨ o.lt b a := by
  have hl : o.label a ≠ o.label b := fun e => h (o.label_inj e)
  by_cases hab : o.label a < o.label b
  · exact Or.inl ((o.label_lt_iff a b).mp hab)
  · refine Or.inr ((o.label_lt_iff b a).mp ?_)
    by_cases hba : o.label b < o.label a
    · exact hba
    · exact absurd
        (Std.Antisymm.antisymm (r := (¬ · < · : String → String → Prop)) _ _ hab hba) hl

/-- A key order that names no keys is the order of the keys' text. -/
theorem KeyOrder.lt_nil (a b : Key) : KeyOrder.lt [] a b ↔ a < b :=
  Iff.rfl

/-- Two keys that a key order does not name come in the order of their
text. -/
theorem KeyOrder.lt_of_not_mem (o : KeyOrder) {a b : Key} (ha : a ∉ o) (hb : b ∉ o) :
    o.lt a b ↔ a < b := by
  have hpa : o.place a = none := by
    cases h : o.place a with
    | none => rfl
    | some i => exact absurd (KeyOrder.place_isSome_iff.mp ⟨i, h⟩) ha
  have hpb : o.place b = none := by
    cases h : o.place b with
    | none => rfl
    | some i => exact absurd (KeyOrder.place_isSome_iff.mp ⟨i, h⟩) hb
  simp [KeyOrder.lt, hpa, hpb]

/-- A key that a key order names comes before every key that it does not
name. -/
theorem KeyOrder.lt_of_mem_of_not_mem (o : KeyOrder) {a b : Key} (ha : a ∈ o)
    (hb : b ∉ o) : o.lt a b := by
  obtain ⟨i, hi⟩ := KeyOrder.place_isSome_iff.mpr ha
  have hpb : o.place b = none := by
    cases h : o.place b with
    | none => rfl
    | some j => exact absurd (KeyOrder.place_isSome_iff.mp ⟨j, h⟩) hb
  simp [KeyOrder.lt, hi, hpb]

/-- The key that a key order names first comes before every other key. -/
theorem KeyOrder.first_lt (k : Key) (rest : KeyOrder) {b : Key} (h : b ≠ k) :
    KeyOrder.lt (k :: rest) k b := by
  simp only [KeyOrder.lt, KeyOrder.place, ite_eq_right h, ↓reduceIte]
  cases KeyOrder.place rest b <;> simp

/-- No key comes before the key that a key order names first. -/
theorem KeyOrder.not_lt_first (k : Key) (rest : KeyOrder) (b : Key) :
    ¬ KeyOrder.lt (k :: rest) b k := by
  simp only [KeyOrder.lt, KeyOrder.place, ↓reduceIte]
  cases (if b = k then some 0 else (KeyOrder.place rest b).map (· + 1)) <;> simp

/-! ## The order of find -/

theorem Before.irrefl (o : KeyOrder) (p : Pattern) : ¬ Before o p p := by
  rintro (h | ⟨_, h⟩)
  · exact Nat.lt_irrefl _ h
  · exact List.lt_irrefl _ h

theorem Before.trans {o : KeyOrder} {p p' p'' : Pattern} (h₁ : Before o p p')
    (h₂ : Before o p' p'') : Before o p p'' := by
  rcases h₁ with h₁ | ⟨e₁, h₁⟩ <;> rcases h₂ with h₂ | ⟨e₂, h₂⟩
  · exact Or.inl (Nat.lt_trans h₂ h₁)
  · exact Or.inl (by omega)
  · exact Or.inl (by omega)
  · exact Or.inr ⟨e₁.trans e₂, List.lt_trans h₁ h₂⟩

theorem Before.asymm {o : KeyOrder} {p p' : Pattern} (h : Before o p p') :
    ¬ Before o p' p :=
  fun h' => Before.irrefl o p (h.trans h')

/-- Among patterns with as many pairs, the order of find is the order of
`rank`. -/
theorem Before.iff_rank_lt {o : KeyOrder} {p p' : Pattern} (h : p.length = p'.length) :
    Before o p p' ↔ p.rank o < p'.rank o := by
  constructor
  · rintro (hlt | ⟨_, hr⟩)
    · omega
    · exact hr
  · exact fun hr => Or.inr ⟨h, hr⟩

/-- The star's mark in `rank` tells a star from an exact value. -/
theorem star_iff_of_mark_eq {a b : Value}
    (h : (if a = star then "1" else "0") = (if b = star then "1" else "0")) :
    a = star ↔ b = star := by
  by_cases ha : a = star <;> by_cases hb : b = star <;> simp_all

/-- Two patterns that match the same query, with the same rank, are the
same pattern: they have the same keys, and the star at the same keys, and
the query fixes the other values. -/
theorem eq_of_rank_eq {o : KeyOrder} {p p' : Pattern} {q : Query} (hp : Matches p q)
    (hp' : Matches p' q) (h : p.rank o = p'.rank o) : p = p' := by
  induction p generalizing p' with
  | nil =>
    cases p' with
    | nil => rfl
    | cons b p' => simp [Pattern.rank] at h
  | cons a p ih =>
    cases p' with
    | nil => simp [Pattern.rank] at h
    | cons b p' =>
      simp only [Pattern.rank, List.flatMap_cons, List.cons_append, List.nil_append,
        List.cons.injEq] at h
      obtain ⟨hlabel, hmark, hrest⟩ := h
      have hk : a.1 = b.1 := o.label_inj hlabel
      obtain ⟨va, hva, ha⟩ := hp a (by simp)
      obtain ⟨vb, hvb, hb⟩ := hp' b (by simp)
      have hstar := star_iff_of_mark_eq hmark
      have hv : a.2 = b.2 := by
        by_cases hs : a.2 = star
        · rw [hs, hstar.mp hs]
        · have hs' : b.2 ≠ star := fun h' => hs (hstar.mpr h')
          rcases ha with ha | ha
          · exact absurd ha hs
          · rcases hb with hb | hb
            · exact absurd hb hs'
            · rw [hk] at hva
              rw [ha, hb, Option.some.inj (hva.symm.trans hvb)]
      have hab : a = b := Prod.ext hk hv
      subst hab
      congr 1
      exact ih (fun kv h => hp kv (by simp [h])) (fun kv h => hp' kv (by simp [h])) hrest

/-- Of two distinct patterns that match the same query, one comes
before the other. -/
theorem Before.total {o : KeyOrder} {p p' : Pattern} {q : Query} (hp : Matches p q)
    (hp' : Matches p' q) (hne : p ≠ p') : Before o p p' ∨ Before o p' p := by
  rcases Nat.lt_trichotomy p.length p'.length with h | h | h
  · exact Or.inr (Or.inl h)
  · have hk : p.rank o ≠ p'.rank o := fun hk => hne (eq_of_rank_eq hp hp' hk)
    rcases lt_or_gt_of_ne hk with h' | h'
    · exact Or.inl (Or.inr ⟨h, h'⟩)
    · exact Or.inr (Or.inr ⟨h.symm, h'⟩)
  · exact Or.inl (Or.inl h)

/-! ## The narrower pattern comes first

A pattern that contains another has every pair of it, or for a pair with
the star, its key. Then it is the narrower of the two: every query that
matches it matches the other. The order of find puts it first, whatever
the key order. So the order, and with it the key order, only ever chooses
between patterns of which neither is the narrower. -/

/-- A query that matches a pattern matches every pattern that it
contains. -/
theorem Matches.of_contains {p p' : Pattern} {q : Query} (hm : Matches p q)
    (h : p.Contains p') : Matches p' q := by
  intro kv hkv
  have hc := h kv hkv
  split at hc
  · rename_i hs
    simp only [Pattern.keys, List.mem_map] at hc
    obtain ⟨x, hx, hxk⟩ := hc
    obtain ⟨v, hv, _⟩ := hm x hx
    exact ⟨v, hxk ▸ hv, Or.inl hs⟩
  · exact hm kv hc

/-- The pattern with no pairs contains only itself. -/
theorem eq_nil_of_nil_contains {p' : Pattern} (h : Pattern.Contains [] p') : p' = [] := by
  cases p' with
  | nil => rfl
  | cons b p' =>
    have hb := h b (by simp)
    split at hb
    · simp [Pattern.keys] at hb
    · simp at hb

/-- In a pattern whose keys ascend, the first key comes before the key of
every later pair. -/
theorem lt_of_mem_tail {o : KeyOrder} {a : Key × Value} {p : Pattern}
    (hp : Pattern.Ascending o (a :: p)) : ∀ kv ∈ p, o.label a.1 < o.label kv.1 :=
  (List.pairwise_cons.mp hp).1

theorem Pattern.Ascending.tail {o : KeyOrder} {a : Key × Value} {p : Pattern}
    (hp : Pattern.Ascending o (a :: p)) : p.Ascending o :=
  (List.pairwise_cons.mp hp).2

/-- If the first key of a pattern comes before every key of another, the
pattern contains the other by its later pairs alone. -/
theorem contains_tail {o : KeyOrder} {a : Key × Value} {p p' : Pattern}
    (h : Pattern.Contains (a :: p) p') (hlt : ∀ kv ∈ p', o.label a.1 < o.label kv.1) :
    Pattern.Contains p p' := by
  intro kv hkv
  have hne : kv.1 ≠ a.1 := by
    intro e
    have hl := hlt kv hkv
    rw [e] at hl
    exact Std.lt_irrefl hl
  have hc := h kv hkv
  split at hc
  · rename_i hs
    rw [ite_eq_left hs]
    simp only [Pattern.keys, List.map_cons, List.mem_cons] at hc
    rcases hc with hc | hc
    · exact absurd hc hne
    · exact hc
  · rename_i hs
    rw [ite_eq_right hs]
    simp only [List.mem_cons] at hc
    rcases hc with hc | hc
    · exact absurd (congrArg Prod.fst hc) hne
    · exact hc

/-- If a pattern contains another whose first key is not its own first
key, its first key comes before the other's. -/
theorem first_key_lt {o : KeyOrder} {a b : Key × Value} {p p' : Pattern}
    (hp : Pattern.Ascending o (a :: p)) (h : Pattern.Contains (a :: p) (b :: p'))
    (hk : b.1 ≠ a.1) : o.label a.1 < o.label b.1 := by
  have hb := h b (by simp)
  split at hb
  · simp only [Pattern.keys, List.map_cons, List.mem_cons, List.mem_map] at hb
    rcases hb with hb | ⟨x, hx, hxk⟩
    · exact absurd hb hk
    · exact hxk ▸ lt_of_mem_tail hp x hx
  · simp only [List.mem_cons] at hb
    rcases hb with hb | hb
    · exact absurd (congrArg Prod.fst hb) hk
    · exact lt_of_mem_tail hp b hb

/-- What a pattern contains of another, pair by pair from the front: with
the same first key, the rest contains the rest, and otherwise the rest
contains all of the other. -/
theorem contains_cons {o : KeyOrder} {a b : Key × Value} {p p' : Pattern}
    (hp : Pattern.Ascending o (a :: p)) (hp' : Pattern.Ascending o (b :: p'))
    (h : Pattern.Contains (a :: p) (b :: p')) :
    (b.1 = a.1 ∧ Pattern.Contains p p') ∨ (b.1 ≠ a.1 ∧ Pattern.Contains p (b :: p')) := by
  by_cases hk : b.1 = a.1
  · refine Or.inl ⟨hk, contains_tail (o := o)
      (fun kv hkv => h kv (List.mem_cons_of_mem _ hkv)) ?_⟩
    intro kv hkv
    rw [← hk]
    exact lt_of_mem_tail hp' kv hkv
  · refine Or.inr ⟨hk, contains_tail (o := o) h ?_⟩
    have hab := first_key_lt hp h hk
    intro kv hkv
    rcases List.mem_cons.mp hkv with rfl | hkv
    · exact hab
    · exact Std.lt_trans hab (lt_of_mem_tail hp' kv hkv)

/-- A pattern has at least as many pairs as any pattern it contains. -/
theorem length_le_of_contains {o : KeyOrder} {p : Pattern} : ∀ {p' : Pattern},
    p.Ascending o → p'.Ascending o → p.Contains p' → p'.length ≤ p.length := by
  induction p with
  | nil =>
    intro p' _ _ h
    rw [eq_nil_of_nil_contains h]
    exact Nat.le_refl _
  | cons a p ih =>
    intro p' hp hp' h
    cases p' with
    | nil => exact Nat.zero_le _
    | cons b p' =>
      rcases contains_cons hp hp' h with ⟨_, hc⟩ | ⟨_, hc⟩
      · have := ih hp.tail hp'.tail hc
        simp only [List.length_cons]
        omega
      · have := ih hp.tail hp' hc
        simp only [List.length_cons] at this ⊢
        omega

/-- A pattern comes before every other pattern that it contains: of two
patterns that both match, the narrower is the one that find picks. -/
theorem Before.of_contains {o : KeyOrder} {p : Pattern} : ∀ {p' : Pattern},
    p.Ascending o → p'.Ascending o → p.Contains p' → p ≠ p' → Before o p p' := by
  induction p with
  | nil =>
    intro p' _ _ h hne
    exact absurd (eq_nil_of_nil_contains h).symm hne
  | cons a p ih =>
    intro p' hp hp' h hne
    cases p' with
    | nil => exact Or.inl (by simp)
    | cons b p' =>
      rcases contains_cons hp hp' h with ⟨hk, hc⟩ | ⟨_, hc⟩
      · have hle := length_le_of_contains hp.tail hp'.tail hc
        by_cases hab : a = b
        · subst hab
          have hne' : p ≠ p' := fun e => hne (by rw [e])
          rcases ih hp.tail hp'.tail hc hne' with hlt | ⟨heq, hr⟩
          · exact Or.inl (by simp only [List.length_cons]; omega)
          · refine Or.inr ⟨by simp only [List.length_cons]; omega, ?_⟩
            simp only [Pattern.rank, List.flatMap_cons, List.cons_append, List.nil_append]
            exact List.Lex.cons (List.Lex.cons hr)
        · -- The same key and another value: the contained pattern has the
          -- star there, and this one an exact value.
          have hbs : b.2 = star := by
            by_cases hbs : b.2 = star
            · exact hbs
            · have hb := h b (by simp)
              rw [ite_eq_right hbs] at hb
              rcases List.mem_cons.mp hb with hb | hb
              · exact absurd hb.symm hab
              · have hl := lt_of_mem_tail hp b hb
                rw [hk] at hl
                exact absurd hl Std.lt_irrefl
          have has : a.2 ≠ star := fun has => hab (Prod.ext hk.symm (has.trans hbs.symm))
          rcases Nat.lt_or_ge p'.length p.length with hlt | hge
          · exact Or.inl (by simp only [List.length_cons]; omega)
          · refine Or.inr ⟨by simp only [List.length_cons]; omega, ?_⟩
            simp only [Pattern.rank, List.flatMap_cons, List.cons_append, List.nil_append,
              ite_eq_right has, ite_eq_left hbs, hk]
            exact List.Lex.cons (List.Lex.rel (by decide))
      · have hle := length_le_of_contains hp.tail hp' hc
        exact Or.inl (by simp only [List.length_cons] at hle ⊢; omega)

/-! ## What the key order decides

Patterns with more pairs come first whatever the key order, and so does
the narrower of two patterns. Between two patterns with as many pairs,
the first pair at which they differ decides. If its keys differ, the
pattern whose key comes first in the key order is first, and this is all
that a key order changes. If its key is the same, the pattern with an
exact value there comes before the one with the star. So a router that
is told which key comes first prefers, of two patterns with as many
pairs, the one that has that key. -/

theorem append_lt_append_left (x : List String) {y z : List String} (h : y < z) :
    x ++ y < x ++ z := by
  induction x with
  | nil => exact h
  | cons c x ih => exact List.Lex.cons ih

theorem rank_append (o : KeyOrder) (l p : Pattern) :
    Pattern.rank o (l ++ p) = Pattern.rank o l ++ Pattern.rank o p := by
  simp [Pattern.rank]

/-- Of two patterns with as many pairs that begin with the same pairs,
the one whose next key comes first in the key order comes first. -/
theorem Before.of_key_lt {o : KeyOrder} (l : Pattern) {a b : Key × Value} {p p' : Pattern}
    (hlen : p.length = p'.length) (h : o.lt a.1 b.1) :
    Before o (l ++ a :: p) (l ++ b :: p') := by
  refine Or.inr ⟨by simp [hlen], ?_⟩
  rw [rank_append, rank_append]
  refine append_lt_append_left _ ?_
  simp only [Pattern.rank, List.flatMap_cons, List.cons_append, List.nil_append]
  exact List.Lex.rel ((o.label_lt_iff a.1 b.1).mpr h)

/-- Of two patterns with as many pairs that begin with the same pairs and
have the same next key, the one with an exact value for it comes before
the one with the star, in every key order. -/
theorem Before.of_exact_star {o : KeyOrder} (l : Pattern) {k : Key} {v : Value}
    {p p' : Pattern} (hlen : p.length = p'.length) (hv : v ≠ star) :
    Before o (l ++ (k, v) :: p) (l ++ (k, star) :: p') := by
  refine Or.inr ⟨by simp [hlen], ?_⟩
  rw [rank_append, rank_append]
  refine append_lt_append_left _ ?_
  simp only [Pattern.rank, List.flatMap_cons, List.cons_append, List.nil_append,
    ite_eq_right hv, ↓reduceIte]
  exact List.Lex.cons (List.Lex.rel (by decide))

/-- A pattern that has the key that the key order names first has it as
its first key. -/
theorem first_key_of_first_named {k : Key} {rest : KeyOrder} {a : Key × Value} {p : Pattern}
    (hp : Pattern.Ascending (k :: rest) (a :: p)) (hk : k ∈ Pattern.keys (a :: p)) :
    a.1 = k := by
  simp only [Pattern.keys, List.map_cons, List.mem_cons, List.mem_map] at hk
  rcases hk with hk | ⟨x, hx, hxk⟩
  · exact hk.symm
  · have hl := lt_of_mem_tail hp x hx
    rw [hxk] at hl
    exact absurd ((KeyOrder.label_lt_iff _ _ _).mp hl) (KeyOrder.not_lt_first k rest a.1)

/-- Of two patterns with as many pairs, one that has the key that the key
order names first comes before one that lacks it. -/
theorem Before.of_first_named {k : Key} {rest : KeyOrder} {p p' : Pattern}
    (hp : p.Ascending (k :: rest)) (hlen : p.length = p'.length)
    (hk : k ∈ p.keys) (hnk : k ∉ p'.keys) : Before (k :: rest) p p' := by
  cases p with
  | nil => simp [Pattern.keys] at hk
  | cons a p =>
    cases p' with
    | nil => simp at hlen
    | cons b p' =>
      have ha : a.1 = k := first_key_of_first_named hp hk
      have hb : b.1 ≠ k := fun e => hnk (by simp [Pattern.keys, e])
      refine Before.of_key_lt [] (by simpa using hlen) ?_
      rw [ha]
      exact KeyOrder.first_lt k rest hb

section

variable {α : Type}

/-- find has one answer. -/
theorem Find.unique {o : KeyOrder} {t : Table α} {q : Query} {a b : Option α}
    (ha : Find o t q a) (hb : Find o t q b) : a = b := by
  cases a with
  | none =>
    cases b with
    | none => rfl
    | some e =>
      obtain ⟨p', hp', _⟩ := hb
      exact absurd hp' (ha p' e)
  | some d =>
    cases b with
    | none =>
      obtain ⟨p, hp, _⟩ := ha
      exact absurd hp (hb p d)
    | some e =>
      obtain ⟨p, hp, hpb⟩ := ha
      obtain ⟨p', hp', hp'b⟩ := hb
      by_cases hp'p : p' = p
      · subst hp'p
        exact hp.2.1.symm.trans hp'.2.1
      · exact absurd (hp'b p d hp (Ne.symm hp'p)) (hpb p' e hp' hp'p).asymm

/-- findExact has one answer. -/
theorem FindExact.unique {o : KeyOrder} {t : Table α} {q : Query} {a b : Option α}
    (ha : FindExact o t q a) (hb : FindExact o t q b) : a = b := by
  cases a with
  | none =>
    cases b with
    | none => rfl
    | some e =>
      obtain ⟨p', hp', hp'c, _⟩ := hb
      exact absurd hp'c (ha p' e hp')
  | some d =>
    cases b with
    | none =>
      obtain ⟨p, hp, hpc, _⟩ := ha
      exact absurd hpc (hb p d hp)
    | some e =>
      obtain ⟨p, hp, hpc, hpb⟩ := ha
      obtain ⟨p', hp', hp'c, hp'b⟩ := hb
      by_cases hp'p : p' = p
      · subst hp'p
        exact hp.2.1.symm.trans hp'.2.1
      · exact absurd (hp'b p d hp hpc (Ne.symm hp'p)) (hpb p' e hp' hp'c hp'p).asymm

/-! The empty string is not a key of any pattern, so a query's value
for it makes no difference to find, and leaves findExact with nothing. -/

/-- A pattern that is a candidate for one query is a candidate for any
other that has the same values at every key but the empty string. -/
theorem Candidate.congr {o : KeyOrder} {t : Table α} {q q' : Query}
    (h : ∀ k, k ≠ "" → q k = q' k) {p : Pattern} {d : α}
    (hp : Candidate o t q p d) : Candidate o t q' p d := by
  obtain ⟨hc, ht, hm⟩ := hp
  refine ⟨hc, ht, ?_⟩
  intro kv hkv
  rw [← h kv.1 (hc.2 kv hkv)]
  exact hm kv hkv

/-- find answers alike for two queries that differ only in the value
they have for the empty string. -/
theorem Find.congr {o : KeyOrder} {t : Table α} {q q' : Query}
    (h : ∀ k, k ≠ "" → q k = q' k) {a : Option α} (ha : Find o t q a) :
    Find o t q' a := by
  have h' : ∀ k, k ≠ "" → q' k = q k := fun k hk => (h k hk).symm
  cases a with
  | none => exact fun p' e hp' => ha p' e (hp'.congr h')
  | some d =>
    obtain ⟨p, hp, hpb⟩ := ha
    exact ⟨p, hp.congr h, fun p' e hp' hne => hpb p' e (hp'.congr h') hne⟩

/-- No canonical pattern covers a query that has a value for the empty
string. -/
theorem not_covers_of_empty_key {o : KeyOrder} {p : Pattern} {q : Query} {v : Value}
    (hp : p.Canonical o) (hq : q "" = some v) : ¬ Covers p q := by
  intro hc
  have hk := hc "" v hq
  simp only [Pattern.keys, List.mem_map] at hk
  obtain ⟨kv, hkv, hkey⟩ := hk
  exact hp.2 kv hkv hkey

/-- findExact finds nothing for a query that has a value for the empty
string. -/
theorem FindExact.none_of_empty_key {o : KeyOrder} {t : Table α} {q : Query} {v : Value}
    (hq : q "" = some v) : FindExact o t q none :=
  fun _ _ hp' => not_covers_of_empty_key hp'.1 hq

/-- A pattern that matches and covers a query has exactly the keys the
query has a value for. -/
theorem mem_keys_iff_of_covers {p : Pattern} {q : Query}
    (hm : Matches p q) (hc : Covers p q) : ∀ k, k ∈ p.keys ↔ ∃ v, q k = some v := by
  intro k
  constructor
  · intro hk
    simp only [Pattern.keys, List.mem_map] at hk
    obtain ⟨kv, hkv, rfl⟩ := hk
    obtain ⟨v, hv, _⟩ := hm kv hkv
    exact ⟨v, hv⟩
  · rintro ⟨v, hv⟩
    exact hc k v hv

end

/-! ## matches

The entries that matches answers come in the order of find, which is
strict and total on the candidates for one query. So matches has one
answer, its first entry is what find answers, and its data are what
collect answers, in another order. -/

section

variable {α : Type}

/-- Two lists that hold the same items, each in an order that is
asymmetric, are the same list. -/
theorem eq_of_perm_of_pairwise {β : Type} {R : β → β → Prop}
    (hR : ∀ {a b}, R a b → ¬ R b a) :
    ∀ {l l' : List β}, l.Perm l' → l.Pairwise R → l'.Pairwise R → l = l'
  | [], _, hp, _, _ => hp.nil_eq
  | _ :: _, [], hp, _, _ => absurd hp.length_eq (by simp)
  | a :: l, b :: l', hp, h, h' => by
    by_cases hab : a = b
    · subst hab
      rw [eq_of_perm_of_pairwise hR ((List.perm_cons a).mp hp) h.of_cons h'.of_cons]
    · have ha : a ∈ l' := by
        have := hp.mem_iff.mp (List.mem_cons_self)
        simp only [List.mem_cons] at this
        exact this.resolve_left hab
      have hb : b ∈ l := by
        have := hp.mem_iff.mpr (List.mem_cons_self)
        simp only [List.mem_cons] at this
        exact this.resolve_left (Ne.symm hab)
      exact absurd ((List.pairwise_cons.mp h).1 b hb) (hR ((List.pairwise_cons.mp h').1 a ha))

/-- The patterns of the entries that matches answers are distinct. -/
theorem Matching.nodup {o : KeyOrder} {t : Table α} {q : Query} {es : List (Entry α)}
    (h : Matching o t q es) : es.Nodup :=
  h.2.imp fun {a b} hb (heq : a = b) => Before.irrefl o a.1 (heq ▸ hb)

/-- matches has one answer. -/
theorem Matching.unique {o : KeyOrder} {t : Table α} {q : Query} {es es' : List (Entry α)}
    (h : Matching o t q es) (h' : Matching o t q es') : es = es' := by
  have hp : es.Perm es' := (List.perm_ext_iff_of_nodup h.nodup h'.nodup).mpr
    fun e => (h.1 e.1 e.2).trans (h'.1 e.1 e.2).symm
  exact eq_of_perm_of_pairwise (fun hb => Before.asymm hb) hp h.2 h'.2

/-- The first entry that matches answers holds what find answers, and
when matches answers nothing, so does find. -/
theorem Matching.find {o : KeyOrder} {t : Table α} {q : Query} {es : List (Entry α)}
    (h : Matching o t q es) : Find o t q (es.head?.map (·.2)) := by
  cases es with
  | nil => exact fun p' e hc => by simpa using (h.1 p' e).mpr hc
  | cons a rest =>
    obtain ⟨p, d⟩ := a
    refine ⟨p, (h.1 p d).mp List.mem_cons_self, fun p' e hc hne => ?_⟩
    have hmem := (h.1 p' e).mpr hc
    simp only [List.mem_cons, Prod.mk.injEq] at hmem
    rcases hmem with ⟨heq, _⟩ | hmem
    · exact absurd heq hne
    · exact (List.pairwise_cons.mp h.2).1 (p', e) hmem

/-- The data that matches answers are what collect answers, in another
order. -/
theorem Matching.perm_collect {o : KeyOrder} {t : Table α} {q : Query}
    {es : List (Entry α)} {ds : List α}
    (h : Matching o t q es) (hc : Collect o t q ds) : (es.map (·.2)).Perm ds := by
  obtain ⟨ps, hps, hmem, hord⟩ := hc
  have hnd : ps.Nodup :=
    hord.imp fun {a b} hlt (heq : a = b) => List.lt_irrefl (a.1.rank o) (heq ▸ hlt)
  have hp : es.Perm ps := (List.perm_ext_iff_of_nodup h.nodup hnd).mpr
    fun e => (h.1 e.1 e.2).trans (hmem e.1 e.2).symm
  rw [← hps]
  exact hp.map _

end

/-! ## The order of list

The values of one key come in a strict order in which any two distinct
values come one way or the other: numbers, then `false` and `true`,
then texts, then the star. So the places of pairs come in such an order
too, and the order of `list` compares lists of places by it. -/

instance : DecidableRel Value.ListLt := fun a b => by
  cases a <;> cases b <;> unfold Value.ListLt <;> infer_instance

instance : DecidableRel (α := Place) (· < ·) := fun _ _ =>
  inferInstanceAs (Decidable (_ ∨ _))

/-- Of two rationals, neither below the other, they are the same. -/
theorem rat_eq_of_not_lt {m n : Rat} (h₁ : ¬ m < n) (h₂ : ¬ n < m) : m = n :=
  Rat.le_antisymm (Rat.not_lt.mp h₂) (Rat.not_lt.mp h₁)

theorem rat_lt_trans {a b c : Rat} (h₁ : a < b) (h₂ : b < c) : a < c :=
  Rat.not_le.mp fun h => Rat.not_le.mpr h₂ (Rat.le_trans h (Rat.le_of_lt h₁))

/-- A text is the star exactly when it is `*`. -/
@[simp] theorem Value.text_eq_star {s : String} : Value.text s = star ↔ s = "*" := by
  simp [star]

theorem Value.ListLt.irrefl (v : Value) : ¬ v.ListLt v := by
  cases v with
  | number n => exact Rat.lt_irrefl
  | boolean b => intro h; simp only [Value.ListLt] at h; simp_all
  | text s =>
    intro h
    simp only [Value.ListLt] at h
    rcases h with ⟨hs, h | h⟩
    · exact hs h
    · exact Std.lt_irrefl h

theorem Value.ListLt.trans {a b c : Value} (h₁ : a.ListLt b) (h₂ : b.ListLt c) :
    a.ListLt c := by
  cases a <;> cases b <;> cases c <;> simp only [Value.ListLt] at h₁ h₂ ⊢
  case number.number.number => exact rat_lt_trans h₁ h₂
  case boolean.boolean.boolean => exact ⟨h₁.1, h₂.2⟩
  case text.text.text s t u =>
    obtain ⟨hs, h₁⟩ := h₁
    obtain ⟨ht, h₂⟩ := h₂
    refine ⟨hs, ?_⟩
    rcases h₂ with h₂ | h₂
    · exact Or.inl h₂
    · rcases h₁ with h₁ | h₁
      · exact absurd h₁ ht
      · exact Or.inr (Std.lt_trans h₁ h₂)

theorem Value.ListLt.asymm {a b : Value} (h : a.ListLt b) : ¬ b.ListLt a :=
  fun h' => Value.ListLt.irrefl a (h.trans h')

/-- Two values, neither before the other in `list`, are the same. -/
theorem Value.ListLt.eq_of_not_lt {a b : Value} (h₁ : ¬ a.ListLt b) (h₂ : ¬ b.ListLt a) :
    a = b := by
  cases a <;> cases b <;> simp_all [Value.ListLt]
  case number.number m n => exact rat_eq_of_not_lt h₁ h₂
  case boolean.boolean a b => cases a <;> cases b <;> simp_all
  case text.text s t =>
    by_cases hs : s = "*" <;> by_cases ht : t = "*"
    · rw [hs, ht]
    · exact absurd (h₂ ht).1 (by simp [hs])
    · exact absurd (h₁ hs).1 (by simp [ht])
    · exact Std.Antisymm.antisymm (r := (¬ · < · : String → String → Prop)) _ _
        (h₁ hs).2 (h₂ ht).2

instance : Std.Irrefl (α := Place) (· < ·) :=
  ⟨fun a h => by
    rcases h with h | ⟨_, h⟩
    · exact Std.lt_irrefl h
    · exact Value.ListLt.irrefl _ h⟩

instance : Trans (α := Place) (· < ·) (· < ·) (· < ·) :=
  ⟨fun {a b c} h₁ h₂ => by
    rcases h₁ with h₁ | ⟨e₁, h₁⟩ <;> rcases h₂ with h₂ | ⟨e₂, h₂⟩
    · exact Or.inl (Std.lt_trans h₁ h₂)
    · exact Or.inl (e₂ ▸ h₁)
    · exact Or.inl (e₁ ▸ h₂)
    · exact Or.inr ⟨e₁.trans e₂, h₁.trans h₂⟩⟩

instance : Std.Asymm (α := Place) (· < ·) :=
  ⟨fun a _ h h' => Std.Irrefl.irrefl a (Trans.trans h h' : a < a)⟩

instance : Std.Trichotomous (α := Place) (· < ·) :=
  ⟨fun a b h₁ h₂ => by
    have hl : a.label = b.label := by
      by_cases h : a.label < b.label
      · exact absurd (Or.inl h) h₁
      · by_cases h' : b.label < a.label
        · exact absurd (Or.inl h') h₂
        · exact Std.Antisymm.antisymm (r := (¬ · < · : String → String → Prop)) _ _ h h'
    have hv : a.value = b.value := Value.ListLt.eq_of_not_lt
      (fun h => h₁ (Or.inr ⟨hl, h⟩)) (fun h => h₂ (Or.inr ⟨hl.symm, h⟩))
    cases a
    cases b
    simp_all⟩

/-- The order of `list` is transitive. -/
theorem listKey_le_trans {l₁ l₂ l₃ : List Place} (h₁ : l₁ ≤ l₂) (h₂ : l₂ ≤ l₃) :
    l₁ ≤ l₃ := by
  rcases List.le_iff_lt_or_eq.mp h₁ with h₁ | rfl
  · rcases List.le_iff_lt_or_eq.mp h₂ with h₂ | rfl
    · exact List.le_iff_lt_or_eq.mpr (Or.inl (List.lt_trans h₁ h₂))
    · exact List.le_iff_lt_or_eq.mpr (Or.inl h₁)
  · exact h₂

end Patrun
