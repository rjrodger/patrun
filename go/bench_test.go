package patrun

import (
	"fmt"
	"math/rand"
	"testing"
)

// benchRouter makes a router of 2,000 patterns over eight keys, and 1,000
// queries, each the pattern of one of them with one more pair, and wide
// more pairs that no pattern has. With mixed, a value is a string, a
// number or a boolean; otherwise every value is a string.
func benchRouter(mixed bool, wide int) (*Router[int], []map[string]any) {
	rng := rand.New(rand.NewSource(1))
	keys := []string{"a", "b", "c", "d", "e", "f", "g", "h"}
	val := func() any {
		n := rng.Intn(50)
		if mixed {
			switch rng.Intn(3) {
			case 0:
				return n
			case 1:
				return n%2 == 0
			}
		}
		return fmt.Sprintf("v%d", n)
	}

	r := New[int]()
	pats := make([]map[string]any, 0, 2000)
	for i := 0; i < 2000; i++ {
		p := map[string]any{}
		for j, n := 0, 1+rng.Intn(5); j < n; j++ {
			p[keys[rng.Intn(len(keys))]] = val()
		}
		_ = r.Add(p, i)
		pats = append(pats, p)
	}

	queries := make([]map[string]any, 0, 1000)
	for i := 0; i < 1000; i++ {
		q := map[string]any{}
		for k, v := range pats[rng.Intn(len(pats))] {
			q[k] = v
		}
		q[keys[rng.Intn(len(keys))]] = val()
		for j := 0; j < wide; j++ {
			q[fmt.Sprintf("extra%d", j)] = "z"
		}
		queries = append(queries, q)
	}
	return r, queries
}

func benchFind(b *testing.B, mixed bool, wide int, exact bool) {
	r, queries := benchRouter(mixed, wide)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if exact {
			r.FindExact(queries[i%len(queries)])
		} else {
			r.Find(queries[i%len(queries)])
		}
	}
}

func BenchmarkFind(b *testing.B) {
	b.Run("strings", func(b *testing.B) { benchFind(b, false, 0, false) })
	b.Run("mixed", func(b *testing.B) { benchFind(b, true, 0, false) })
}

// BenchmarkFindWide asks with 20 keys more than any pattern has.
func BenchmarkFindWide(b *testing.B) {
	b.Run("strings", func(b *testing.B) { benchFind(b, false, 20, false) })
	b.Run("mixed", func(b *testing.B) { benchFind(b, true, 20, false) })
}

// BenchmarkFindExact asks mostly for what no pattern is exactly, and in
// the hit runs for a pattern that the router holds.
func BenchmarkFindExact(b *testing.B) {
	b.Run("strings", func(b *testing.B) { benchFind(b, false, 0, true) })
	b.Run("mixed", func(b *testing.B) { benchFind(b, true, 0, true) })
	b.Run("strings-hit", func(b *testing.B) { benchFindHit(b, false) })
	b.Run("mixed-hit", func(b *testing.B) { benchFindHit(b, true) })
}

// benchFindHit asks FindExact for the patterns that the router holds.
func benchFindHit(b *testing.B, mixed bool) {
	r, _ := benchRouter(mixed, 0)
	entries, _ := r.List(nil)
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, ok := r.FindExact(entries[i%len(entries)].Pattern); !ok {
			b.Fatal("a pattern that the router holds was not found")
		}
	}
}
