package patrun

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"reflect"
	"runtime/debug"
	"strings"
	"testing"
	"time"
)

// Over random runs of adds and removes, every node counts its branches by
// reach, and has the reach, that a count made again gives, after every
// step. At the end the tree, the counts too, is the tree of a router that
// was only given the patterns that are left.
func TestCountsEveryStep(t *testing.T) {
	rng := rand.New(rand.NewSource(20261208))

	for round := 0; round < 1500; round++ {
		opts := randomOptions[rng.Intn(len(randomOptions))]
		pats := randomPatterns(rng, 1+rng.Intn(16), randomKeys, randomVals)
		r := newWith(t, opts)

		for op := 0; op < 40; op++ {
			pat := pats[rng.Intn(len(pats))]
			if rng.Intn(3) == 0 {
				mustRemove(t, r, pat)
			} else {
				mustAdd(t, r, pat, fmt.Sprint("D", op))
			}
			checkReach(t, r.top, true)
		}

		// The patterns that are left, with their data. Two spellings of
		// one interval are one pattern, which both of them get.
		fresh := newWith(t, opts)
		for _, i := range rng.Perm(len(pats)) {
			if data, held, _ := r.Get(pats[i]); held {
				mustAdd(t, fresh, pats[i], data)
			}
		}
		if got, want := shapeWith(r.top, true), shapeWith(fresh.top, true); got != want {
			t.Fatalf("round %d, %+v: after adds and removes the tree is\n%s\nnot\n%s", round, opts, got, want)
		}
	}
}

// Remove costs as much as the pattern has pairs, and not as much as a key
// of it has values. A key with n values, emptied a pattern at a time, cost
// time that grew as n squared when each Remove set the reach of a node
// again from all its values.
//
// Each time is held to a bound in the time it takes to add the n patterns,
// so that the bound holds on a slow machine and under the race detector.
// At n = 30,000, removing every pattern took 0.8 to 1.1 times as long as
// adding them, and adding and removing the furthest 0.7 to 0.9 times, with
// the race detector too, where the code that looked at every value took
// 1,239 and 735 times as long. The bounds, 35 and 25 times, are more than
// 20 times each of the first and less than a twentieth of each of the
// second.
func TestRemoveCost(t *testing.T) {
	const n = 30000
	pats := make([]map[string]string, n)
	for i := range pats {
		pats[i] = map[string]string{"a": fmt.Sprint(i)}
	}
	fill := func() *Router[int] {
		r := New[int]()
		for i, pat := range pats {
			if err := r.Add(pat, i); err != nil {
				t.Fatalf("Add(%v): %v", pat, err)
			}
		}
		return r
	}
	best := func(times int, f func() time.Duration) time.Duration {
		d := f()
		for k := 1; k < times; k++ {
			d = min(d, f())
		}
		return d
	}

	adding := best(10, func() time.Duration {
		start := time.Now()
		fill()
		return time.Since(start)
	})

	// Every pattern is removed.
	removing := best(5, func() time.Duration {
		r := fill()
		start := time.Now()
		for _, pat := range pats {
			if removed, err := r.Remove(pat); !removed || err != nil {
				t.Fatalf("Remove(%v) gave %v, %v", pat, removed, err)
			}
		}
		d := time.Since(start)
		if r.top != nil && !r.top.empty() {
			t.Fatalf("the tree is not empty after every pattern is removed")
		}
		return d
	})

	// The one pattern that reaches furthest is added and removed again and
	// again, so that each Remove changes the reach of the top node.
	far := map[string]string{"a": "7", "b": "x"}
	cycling := best(5, func() time.Duration {
		r := fill()
		start := time.Now()
		for k := 0; k < 10000; k++ {
			if err := r.Add(far, -1); err != nil {
				t.Fatalf("Add(%v): %v", far, err)
			}
			if removed, err := r.Remove(far); !removed || err != nil {
				t.Fatalf("Remove(%v) gave %v, %v", far, removed, err)
			}
		}
		d := time.Since(start)
		if r.top.m != 1 {
			t.Fatalf("the top node reaches %d, not 1", r.top.m)
		}
		return d
	})

	t.Logf("adding %d patterns: %v; removing them: %v; adding and removing the furthest 10,000 times: %v", n, adding, removing, cycling)

	if bound := 35 * adding; removing > bound {
		t.Errorf("removing %d patterns took %v, more than %v, 35 times adding them", n, removing, bound)
	}
	if bound := 25 * adding; cycling > bound {
		t.Errorf("adding and removing the furthest pattern 10,000 times took %v, more than %v, 25 times adding %d patterns", cycling, bound, n)
	}
}

// No method goes down the tree, or along it, by calling itself once for
// each pair, so a pattern of 200,000 pairs is listed, found and removed
// with a stack far smaller than such calls would need. The stack of every
// goroutine is held to 1 MiB for the test, about 5 bytes for each pair,
// where listing by calls needed about 400 bytes for each pair, 80 MB for
// this pattern, and ran out of stack at 8 MiB.
//
// A goroutine that runs out of stack ends the program, and no recover
// holds it, so a failure of this test ends the test binary.
func TestHugePattern(t *testing.T) {
	const n = 200000
	huge := make(map[string]string, n)
	for i := 0; i < n; i++ {
		huge[fmt.Sprintf("k%06d", i)] = fmt.Sprint(i % 7)
	}
	short := []map[string]string{
		{},
		{"k000001": "1"},
		{"k000000": "0", "k199999": "*"},
		{"k100000": "x*"},
		{"z": "1"},
	}

	defer debug.SetMaxStack(debug.SetMaxStack(1 << 20))

	r := newWith(t, Options{Gex: true, Interval: true})
	for i, pat := range short {
		mustAdd(t, r, pat, fmt.Sprint("S", i))
	}
	mustAdd(t, r, huge, "HUGE")

	// Every pattern is listed once, the huge one first, as it has the
	// first pairs of the key order.
	all, err := r.List(nil)
	if err != nil || len(all) != len(short)+1 {
		t.Fatalf("List(nil) gave %d entries, %v", len(all), err)
	}
	if all[1].Data != "HUGE" || !reflect.DeepEqual(all[1].Pattern, huge) {
		t.Fatalf("List(nil) did not give the huge pattern second, after the empty one")
	}
	if got, err := r.List(huge); err != nil || len(got) != 1 || got[0].Data != "HUGE" {
		t.Fatalf("List(huge) gave %d entries, %v", len(got), err)
	}
	if got, err := r.ListExact(huge); err != nil || len(got) != 1 || got[0].Data != "HUGE" {
		t.Fatalf("ListExact(huge) gave %d entries, %v", len(got), err)
	}
	if got, err := r.ListExact(map[string]string{"z": "1"}); err != nil || len(got) != 1 || got[0].Data != "S4" {
		t.Fatalf("ListExact(z=1) gave %v, %v", got, err)
	}

	if lines := strings.Split(r.String(), "\n"); len(lines) != len(short)+1 || !strings.HasSuffix(lines[1], " -> <HUGE>") || strings.Count(lines[1], ", ") != n-1 {
		t.Fatalf("String gave %d lines, not %d, or not the huge pattern second", len(lines), len(short)+1)
	}

	text, err := json.Marshal(r)
	if err != nil {
		t.Fatalf("json.Marshal: %v", err)
	}
	back := newWith(t, Options{Gex: true, Interval: true})
	if err := json.Unmarshal(text, back); err != nil {
		t.Fatalf("json.Unmarshal: %v", err)
	}
	if again, _ := back.List(nil); !reflect.DeepEqual(again, all) {
		t.Fatalf("the router read back from JSON lists other entries")
	}

	if got, ok := r.Find(huge); !ok || got != "HUGE" {
		t.Fatalf("Find(huge) gave %q, %v", got, ok)
	}
	if got, ok := r.FindExact(huge); !ok || got != "HUGE" {
		t.Fatalf("FindExact(huge) gave %q, %v", got, ok)
	}
	if got := r.Collect(huge); !reflect.DeepEqual(got, []string{"S0", "HUGE", "S2", "S1"}) {
		t.Fatalf("Collect(huge) gave %v", got)
	}
	if got := r.CollectExact(huge); !reflect.DeepEqual(got, []string{"HUGE"}) {
		t.Fatalf("CollectExact(huge) gave %v", got)
	}
	if got := r.Matches(huge); len(got) != 4 || got[0].Data != "HUGE" || !reflect.DeepEqual(got[0].Pattern, huge) {
		t.Fatalf("Matches(huge) gave %d entries", len(got))
	}
	if got, ok, err := r.Get(huge); err != nil || !ok || got != "HUGE" {
		t.Fatalf("Get(huge) gave %q, %v, %v", got, ok, err)
	}

	if removed := mustRemove(t, r, huge); !removed {
		t.Fatalf("Remove(huge) gave false")
	}
	checkReach(t, r.top, true)
	if left, _ := r.List(nil); len(left) != len(short) {
		t.Fatalf("after Remove(huge), List(nil) gave %d entries", len(left))
	}
}
