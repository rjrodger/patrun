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
theorem keys_lt_or_gt {l₁ l₂ : List String} (h : l₁ ≠ l₂) : l₁ < l₂ ∨ l₂ < l₁ := by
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

/-- Two patterns that match the same subject, with the same keys in the
same order, are the same pattern: the subject fixes the values. -/
theorem eq_of_keys_eq {p q : Pattern} {s : Subject} (hp : Matches p s)
    (hq : Matches q s) (h : p.keys = q.keys) : p = q := by
  induction p generalizing q with
  | nil =>
    cases q with
    | nil => rfl
    | cons b q => simp [Pattern.keys] at h
  | cons a p ih =>
    cases q with
    | nil => simp [Pattern.keys] at h
    | cons b q =>
      simp only [Pattern.keys, List.map_cons, List.cons.injEq] at h
      obtain ⟨hk, hrest⟩ := h
      have ha : s a.1 = some a.2 := hp a (by simp)
      have hb : s b.1 = some b.2 := hq b (by simp)
      rw [hk] at ha
      have hab : a = b := Prod.ext hk (Option.some.inj (ha.symm.trans hb))
      subst hab
      congr 1
      exact ih (fun kv h => hp kv (by simp [h])) (fun kv h => hq kv (by simp [h])) hrest

/-- Of two distinct patterns that match the same subject, one comes
before the other. -/
theorem Before.total {p q : Pattern} {s : Subject} (hp : Matches p s)
    (hq : Matches q s) (hne : p ≠ q) : Before p q ∨ Before q p := by
  rcases Nat.lt_trichotomy p.length q.length with h | h | h
  · exact Or.inr (Or.inl h)
  · have hk : p.keys ≠ q.keys := fun hk => hne (eq_of_keys_eq hp hq hk)
    rcases keys_lt_or_gt hk with h' | h'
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

/-- Two canonical patterns with the same pairs are the same list. -/
theorem Pattern.eq_of_mem_iff {p q : Pattern} (hp : p.Canonical) (hq : q.Canonical)
    (h : ∀ kv, kv ∈ p ↔ kv ∈ q) : p = q := by
  induction p generalizing q with
  | nil =>
    cases q with
    | nil => rfl
    | cons b q => exact absurd ((h b).mpr (by simp)) (by simp)
  | cons a p ih =>
    cases q with
    | nil => exact absurd ((h a).mp (by simp)) (by simp)
    | cons b q =>
      unfold Pattern.Canonical at hp hq
      rw [List.pairwise_cons] at hp hq
      have ha : a = b ∨ a ∈ q := by simpa using (h a).mp (by simp)
      have hb : b = a ∨ b ∈ p := by simpa using (h b).mpr (by simp)
      have hab : a = b := by
        rcases ha with ha | ha
        · exact ha
        · rcases hb with hb | hb
          · exact hb.symm
          · exact absurd (hq.1 a ha) (String.lt_asymm (hp.1 b hb))
      subst hab
      congr 1
      apply ih hp.2 hq.2
      intro kv
      constructor
      · intro hkv
        have : kv = a ∨ kv ∈ q := by simpa using (h kv).mp (by simp [hkv])
        rcases this with rfl | this
        · exact absurd (hp.1 kv hkv) (String.lt_irrefl _)
        · exact this
      · intro hkv
        have : kv = a ∨ kv ∈ p := by simpa using (h kv).mpr (by simp [hkv])
        rcases this with rfl | this
        · exact absurd (hq.1 kv hkv) (String.lt_irrefl _)
        · exact this

/-- A pattern that matches and covers a subject has exactly the
subject's pairs. -/
theorem mem_iff_of_covers {p : Pattern} {s : Subject}
    (hm : Matches p s) (hc : Covers p s) : ∀ kv, kv ∈ p ↔ s kv.1 = some kv.2 := by
  intro kv
  constructor
  · exact hm kv
  · intro hs
    have hk := hc kv.1 kv.2 hs
    simp only [Pattern.keys, List.mem_map] at hk
    obtain ⟨kv', hkv', hk'⟩ := hk
    have hv : kv'.2 = kv.2 := by
      have := hm kv' hkv'
      rw [hk'] at this
      exact Option.some.inj (this.symm.trans hs)
    have : kv' = kv := Prod.ext hk' hv
    exact this ▸ hkv'

/-- findexact has one answer. -/
theorem FindExact.unique {t : Table α} {s : Subject} {a b : Option α}
    (ha : FindExact t s a) (hb : FindExact t s b) : a = b := by
  cases a with
  | none =>
    cases b with
    | none => rfl
    | some e =>
      obtain ⟨q, hq, hqc⟩ := hb
      exact absurd hqc (ha q e hq)
  | some d =>
    cases b with
    | none =>
      obtain ⟨p, hp, hpc⟩ := ha
      exact absurd hpc (hb p d hp)
    | some e =>
      obtain ⟨p, hp, hpc⟩ := ha
      obtain ⟨q, hq, hqc⟩ := hb
      have hpq : p = q := Pattern.eq_of_mem_iff hp.1 hq.1 (fun kv => by
        rw [mem_iff_of_covers hp.2.2 hpc, mem_iff_of_covers hq.2.2 hqc])
      subst hpq
      exact hp.2.1.symm.trans hq.2.1

end

end Patrun
