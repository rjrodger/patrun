import Patrun.Basic

/-!
# The orders

`Before` is a strict order, and it is total on the patterns that match
any one subject, so the answer of find is unique. The answers of
findexact are unique too.
-/

namespace Patrun

/-! The facts about `<` on strings that the lexicographic order on lists
of strings needs, from the core lemmas. -/

instance : Std.Irrefl (α := String) (· < ·) := ⟨String.lt_irrefl⟩

instance : Std.Asymm (α := String) (· < ·) := ⟨fun _ _ => String.lt_asymm⟩

instance : Trans (α := String) (β := String) (γ := String) (· < ·) (· < ·) (· < ·) :=
  ⟨String.lt_trans⟩

instance : Std.Antisymm (α := String) (¬ · < ·) :=
  ⟨fun _ _ h₁ h₂ => String.le_antisymm (String.not_lt.mp h₂) (String.not_lt.mp h₁)⟩

instance : DecidableRel Before := fun p q => by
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

theorem Before.irrefl (p : Pattern) : ¬ Before p p := by
  rintro (h | ⟨_, h⟩)
  · exact Nat.lt_irrefl _ h
  · exact List.lt_irrefl _ h

theorem Before.trans {p q r : Pattern} (h₁ : Before p q) (h₂ : Before q r) :
    Before p r := by
  rcases h₁ with h₁ | ⟨e₁, h₁⟩ <;> rcases h₂ with h₂ | ⟨e₂, h₂⟩
  · exact Or.inl (Nat.lt_trans h₂ h₁)
  · exact Or.inl (by omega)
  · exact Or.inl (by omega)
  · exact Or.inr ⟨e₁.trans e₂, List.lt_trans h₁ h₂⟩

theorem Before.asymm {p q : Pattern} (h : Before p q) : ¬ Before q p :=
  fun h' => Before.irrefl p (h.trans h')

/-- Among patterns with as many pairs, the order of find is the order of
`rank`. -/
theorem Before.iff_rank_lt {p q : Pattern} (h : p.length = q.length) :
    Before p q ↔ p.rank < q.rank := by
  constructor
  · rintro (hlt | ⟨_, hr⟩)
    · omega
    · exact hr
  · exact fun hr => Or.inr ⟨h, hr⟩

/-- The star's mark in `rank` tells a star from an exact value. -/
theorem star_iff_of_mark_eq {a b : Val}
    (h : (if a = star then "1" else "0") = (if b = star then "1" else "0")) :
    a = star ↔ b = star := by
  by_cases ha : a = star <;> by_cases hb : b = star <;> simp_all

/-- Two patterns that match the same subject, with the same rank, are the
same pattern: they have the same keys, and the star at the same keys, and
the subject fixes the other values. -/
theorem eq_of_rank_eq {p q : Pattern} {s : Subject} (hp : Matches p s)
    (hq : Matches q s) (h : p.rank = q.rank) : p = q := by
  induction p generalizing q with
  | nil =>
    cases q with
    | nil => rfl
    | cons b q => simp [Pattern.rank] at h
  | cons a p ih =>
    cases q with
    | nil => simp [Pattern.rank] at h
    | cons b q =>
      simp only [Pattern.rank, List.flatMap_cons, List.cons_append, List.nil_append,
        List.cons.injEq] at h
      obtain ⟨hk, hmark, hrest⟩ := h
      obtain ⟨va, hva, ha⟩ := hp a (by simp)
      obtain ⟨vb, hvb, hb⟩ := hq b (by simp)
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
      exact ih (fun kv h => hp kv (by simp [h])) (fun kv h => hq kv (by simp [h])) hrest

/-- Of two distinct patterns that match the same subject, one comes
before the other. -/
theorem Before.total {p q : Pattern} {s : Subject} (hp : Matches p s)
    (hq : Matches q s) (hne : p ≠ q) : Before p q ∨ Before q p := by
  rcases Nat.lt_trichotomy p.length q.length with h | h | h
  · exact Or.inr (Or.inl h)
  · have hk : p.rank ≠ q.rank := fun hk => hne (eq_of_rank_eq hp hq hk)
    rcases lt_or_gt_of_ne hk with h' | h'
    · exact Or.inl (Or.inr ⟨h, h'⟩)
    · exact Or.inr (Or.inr ⟨h.symm, h'⟩)
  · exact Or.inl (Or.inl h)

/-! ## The narrower pattern comes first

A pattern that contains another has every pair of it, or for a pair with
the star, its key. Then it is the narrower of the two: every subject that
matches it matches the other. The order of find puts it first. So the
order only ever chooses between patterns of which neither is the
narrower. -/

/-- A subject that matches a pattern matches every pattern that it
contains. -/
theorem Matches.of_contains {p q : Pattern} {s : Subject} (hm : Matches p s)
    (h : p.Contains q) : Matches q s := by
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
theorem eq_nil_of_nil_contains {q : Pattern} (h : Pattern.Contains [] q) : q = [] := by
  cases q with
  | nil => rfl
  | cons b q =>
    have hb := h b (by simp)
    split at hb
    · simp [Pattern.keys] at hb
    · simp at hb

/-- In a pattern whose keys ascend, the first key comes before the key of
every later pair. -/
theorem lt_of_mem_tail {a : Key × Val} {p : Pattern} (hp : Pattern.Ascending (a :: p)) :
    ∀ kv ∈ p, a.1 < kv.1 :=
  (List.pairwise_cons.mp hp).1

theorem Pattern.Ascending.tail {a : Key × Val} {p : Pattern}
    (hp : Pattern.Ascending (a :: p)) : p.Ascending :=
  (List.pairwise_cons.mp hp).2

/-- If the first key of a pattern comes before every key of another, the
pattern contains the other by its later pairs alone. -/
theorem contains_tail {a : Key × Val} {p q : Pattern}
    (h : Pattern.Contains (a :: p) q) (hlt : ∀ kv ∈ q, a.1 < kv.1) :
    Pattern.Contains p q := by
  intro kv hkv
  have hne : kv.1 ≠ a.1 := by
    intro e
    have hl := hlt kv hkv
    rw [e] at hl
    exact String.lt_irrefl _ hl
  have hc := h kv hkv
  split at hc
  · rename_i hs
    rw [if_pos hs]
    simp only [Pattern.keys, List.map_cons, List.mem_cons] at hc
    rcases hc with hc | hc
    · exact absurd hc hne
    · exact hc
  · rename_i hs
    rw [if_neg hs]
    simp only [List.mem_cons] at hc
    rcases hc with hc | hc
    · exact absurd (congrArg Prod.fst hc) hne
    · exact hc

/-- If a pattern contains another whose first key is not its own first
key, its first key comes before the other's. -/
theorem first_key_lt {a b : Key × Val} {p q : Pattern}
    (hp : Pattern.Ascending (a :: p)) (h : Pattern.Contains (a :: p) (b :: q))
    (hk : b.1 ≠ a.1) : a.1 < b.1 := by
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
theorem contains_cons {a b : Key × Val} {p q : Pattern}
    (hp : Pattern.Ascending (a :: p)) (hq : Pattern.Ascending (b :: q))
    (h : Pattern.Contains (a :: p) (b :: q)) :
    (b.1 = a.1 ∧ Pattern.Contains p q) ∨ (b.1 ≠ a.1 ∧ Pattern.Contains p (b :: q)) := by
  by_cases hk : b.1 = a.1
  · refine Or.inl ⟨hk, contains_tail (fun kv hkv => h kv (List.mem_cons_of_mem _ hkv)) ?_⟩
    intro kv hkv
    rw [← hk]
    exact lt_of_mem_tail hq kv hkv
  · refine Or.inr ⟨hk, contains_tail h ?_⟩
    have hab := first_key_lt hp h hk
    intro kv hkv
    rcases List.mem_cons.mp hkv with rfl | hkv
    · exact hab
    · exact String.lt_trans hab (lt_of_mem_tail hq kv hkv)

/-- A pattern has at least as many pairs as any pattern it contains. -/
theorem length_le_of_contains {p : Pattern} : ∀ {q : Pattern}, p.Ascending → q.Ascending →
    p.Contains q → q.length ≤ p.length := by
  induction p with
  | nil =>
    intro q _ _ h
    rw [eq_nil_of_nil_contains h]
    exact Nat.le_refl _
  | cons a p ih =>
    intro q hp hq h
    cases q with
    | nil => exact Nat.zero_le _
    | cons b q =>
      rcases contains_cons hp hq h with ⟨_, hc⟩ | ⟨_, hc⟩
      · have := ih hp.tail hq.tail hc
        simp only [List.length_cons]
        omega
      · have := ih hp.tail hq hc
        simp only [List.length_cons] at this ⊢
        omega

/-- A pattern comes before every other pattern that it contains: of two
patterns that both match, the narrower is the one that find picks. -/
theorem Before.of_contains {p : Pattern} : ∀ {q : Pattern}, p.Ascending → q.Ascending →
    p.Contains q → p ≠ q → Before p q := by
  induction p with
  | nil =>
    intro q _ _ h hne
    exact absurd (eq_nil_of_nil_contains h).symm hne
  | cons a p ih =>
    intro q hp hq h hne
    cases q with
    | nil => exact Or.inl (by simp)
    | cons b q =>
      rcases contains_cons hp hq h with ⟨hk, hc⟩ | ⟨_, hc⟩
      · have hle := length_le_of_contains hp.tail hq.tail hc
        by_cases hab : a = b
        · subst hab
          have hne' : p ≠ q := fun e => hne (by rw [e])
          rcases ih hp.tail hq.tail hc hne' with hlt | ⟨heq, hr⟩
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
              rw [if_neg hbs] at hb
              rcases List.mem_cons.mp hb with hb | hb
              · exact absurd hb.symm hab
              · have hl := lt_of_mem_tail hp b hb
                rw [hk] at hl
                exact absurd hl (String.lt_irrefl _)
          have has : a.2 ≠ star := fun has => hab (Prod.ext hk.symm (has.trans hbs.symm))
          rcases Nat.lt_or_ge q.length p.length with hlt | hge
          · exact Or.inl (by simp only [List.length_cons]; omega)
          · refine Or.inr ⟨by simp only [List.length_cons]; omega, ?_⟩
            simp only [Pattern.rank, List.flatMap_cons, List.cons_append, List.nil_append,
              if_neg has, if_pos hbs, hk]
            exact List.Lex.cons (List.Lex.rel (by decide))
      · have hle := length_le_of_contains hp.tail hq hc
        exact Or.inl (by simp only [List.length_cons] at hle ⊢; omega)

section

variable {α : Type}

/-- find has one answer. -/
theorem Find.unique {t : Table α} {s : Subject} {a b : Option α}
    (ha : Find t s a) (hb : Find t s b) : a = b := by
  cases a with
  | none =>
    cases b with
    | none => rfl
    | some e =>
      obtain ⟨q, hq, _⟩ := hb
      exact absurd hq (ha q e)
  | some d =>
    cases b with
    | none =>
      obtain ⟨p, hp, _⟩ := ha
      exact absurd hp (hb p d)
    | some e =>
      obtain ⟨p, hp, hpb⟩ := ha
      obtain ⟨q, hq, hqb⟩ := hb
      by_cases hqp : q = p
      · subst hqp
        exact hp.2.1.symm.trans hq.2.1
      · exact absurd (hqb p d hp (Ne.symm hqp)) (hpb q e hq hqp).asymm

/-- findexact has one answer. -/
theorem FindExact.unique {t : Table α} {s : Subject} {a b : Option α}
    (ha : FindExact t s a) (hb : FindExact t s b) : a = b := by
  cases a with
  | none =>
    cases b with
    | none => rfl
    | some e =>
      obtain ⟨q, hq, hqc, _⟩ := hb
      exact absurd hqc (ha q e hq)
  | some d =>
    cases b with
    | none =>
      obtain ⟨p, hp, hpc, _⟩ := ha
      exact absurd hpc (hb p d hp)
    | some e =>
      obtain ⟨p, hp, hpc, hpb⟩ := ha
      obtain ⟨q, hq, hqc, hqb⟩ := hb
      by_cases hqp : q = p
      · subst hqp
        exact hp.2.1.symm.trans hq.2.1
      · exact absurd (hqb p d hp hpc (Ne.symm hqp)) (hpb q e hq hqc hqp).asymm

/-! The empty string is not a key of any pattern, so a subject's value
for it makes no difference to find, and leaves findexact with nothing. -/

/-- A pattern that is a candidate for one subject is a candidate for any
other that has the same values at every key but the empty string. -/
theorem Candidate.congr {t : Table α} {s s' : Subject}
    (h : ∀ k, k ≠ "" → s k = s' k) {p : Pattern} {d : α}
    (hp : Candidate t s p d) : Candidate t s' p d := by
  obtain ⟨hc, ht, hm⟩ := hp
  refine ⟨hc, ht, ?_⟩
  intro kv hkv
  rw [← h kv.1 (hc.2 kv hkv)]
  exact hm kv hkv

/-- find answers alike for two subjects that differ only in the value
they have for the empty string. -/
theorem Find.congr {t : Table α} {s s' : Subject}
    (h : ∀ k, k ≠ "" → s k = s' k) {a : Option α} (ha : Find t s a) :
    Find t s' a := by
  have h' : ∀ k, k ≠ "" → s' k = s k := fun k hk => (h k hk).symm
  cases a with
  | none => exact fun q e hq => ha q e (hq.congr h')
  | some d =>
    obtain ⟨p, hp, hpb⟩ := ha
    exact ⟨p, hp.congr h, fun q e hq hne => hpb q e (hq.congr h') hne⟩

/-- No canonical pattern covers a subject that has a value for the empty
string. -/
theorem not_covers_of_empty_key {p : Pattern} {s : Subject} {v : Val}
    (hp : p.Canonical) (hs : s "" = some v) : ¬ Covers p s := by
  intro hc
  have hk := hc "" v hs
  simp only [Pattern.keys, List.mem_map] at hk
  obtain ⟨kv, hkv, hkey⟩ := hk
  exact hp.2 kv hkv hkey

/-- findexact finds nothing for a subject that has a value for the empty
string. -/
theorem FindExact.none_of_empty_key {t : Table α} {s : Subject} {v : Val}
    (hs : s "" = some v) : FindExact t s none :=
  fun _ _ hq => not_covers_of_empty_key hq.1 hs

/-- A pattern that matches and covers a subject has exactly the keys the
subject has a value for. -/
theorem mem_keys_iff_of_covers {p : Pattern} {s : Subject}
    (hm : Matches p s) (hc : Covers p s) : ∀ k, k ∈ p.keys ↔ ∃ v, s k = some v := by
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

end Patrun
