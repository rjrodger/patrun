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
