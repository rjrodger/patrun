package patrun

import (
	"fmt"
	"math/rand"
	"reflect"
	"sort"
	"strings"
	"testing"
)

// Get gives the data held at exactly a pattern. Shared cases for both
// ports are in data/get.tsv, and the rows that the definition generates
// are in data/spec.tsv.
func TestGet(t *testing.T) {
	sp := func(v string) *string { return &v }

	get := func(pm *Patrun, pat map[string]string) string {
		res, ok := pm.Get(pat)
		if ok != (res != nil) {
			t.Errorf("Get(%v) gave %v and %v", pat, res, ok)
		}
		if !ok {
			return "<none>"
		}
		return *res
	}

	expect := func(pm *Patrun, pat map[string]string, want string) {
		t.Helper()
		if got := get(pm, pat); got != want {
			t.Errorf("Get(%v) expected %q, got %q", pat, want, got)
		}
	}

	t.Run("exactly the pattern", func(t *testing.T) {
		pm := New()
		pm.Add(map[string]string{}, sp("ROOT"))
		pm.Add(map[string]string{"a": "1"}, sp("A"))
		pm.Add(map[string]string{"a": "1", "b": "2"}, sp("AB"))
		pm.Add(map[string]string{"b": "2"}, sp("B"))

		expect(pm, map[string]string{}, "ROOT")
		expect(pm, map[string]string{"a": "1"}, "A")
		expect(pm, map[string]string{"a": "1", "b": "2"}, "AB")
		expect(pm, map[string]string{"b": "2"}, "B")

		// Not a pattern with fewer pairs, more pairs, or another value,
		// which Find would settle for.
		if res, ok := pm.Find(map[string]string{"a": "1", "z": "9"}); !ok || *res != "A" {
			t.Errorf("Find should settle for a:1")
		}
		expect(pm, map[string]string{"a": "1", "z": "9"}, "<none>")
		expect(pm, map[string]string{"a": "2"}, "<none>")
		expect(pm, map[string]string{"b": "2", "c": "3"}, "<none>")
		expect(pm, map[string]string{"z": "1"}, "<none>")

		// An empty matcher holds nothing, not even at the empty pattern.
		expect(New(), map[string]string{}, "<none>")
		expect(New(), map[string]string{"a": "1"}, "<none>")
	})

	t.Run("the star and a glob as themselves", func(t *testing.T) {
		pm := New(Options{Gex: true})
		pm.Add(map[string]string{"a": "*"}, sp("STAR"))
		pm.Add(map[string]string{"a": "x*"}, sp("GLOB"))
		pm.Add(map[string]string{"a": "x?"}, sp("ONE"))
		pm.Add(map[string]string{"a": "x**"}, sp("ESCAPED"))
		pm.Add(map[string]string{"a": "xy"}, sp("XY"))

		expect(pm, map[string]string{"a": "xy"}, "XY")
		expect(pm, map[string]string{"a": "xz"}, "<none>")
		expect(pm, map[string]string{"a": "*"}, "STAR")
		expect(pm, map[string]string{"a": "x*"}, "GLOB")
		expect(pm, map[string]string{"a": "x?"}, "ONE")
		expect(pm, map[string]string{"a": "x**"}, "ESCAPED")
		expect(pm, map[string]string{"a": "y*"}, "<none>")
		expect(pm, map[string]string{"a": "**"}, "<none>")

		// Without gex, a value with a * in it is an exact value, and the
		// star alone is still the star.
		plain := New()
		plain.Add(map[string]string{"a": "*"}, sp("STAR"))
		plain.Add(map[string]string{"a": "x*"}, sp("TEXT"))
		expect(plain, map[string]string{"a": "*"}, "STAR")
		expect(plain, map[string]string{"a": "x*"}, "TEXT")
		expect(plain, map[string]string{"a": "xy"}, "<none>")
	})

	t.Run("an interval by any spelling", func(t *testing.T) {
		pm := New(Options{Interval: true})
		pm.Add(map[string]string{"n": "[1,5]"}, sp("ONE-TO-FIVE"))
		pm.Add(map[string]string{"n": ">10"}, sp("OVER-TEN"))
		pm.Add(map[string]string{"n": "3"}, sp("THREE"))

		expect(pm, map[string]string{"n": "[1,5]"}, "ONE-TO-FIVE")
		expect(pm, map[string]string{"n": ">=1&<=5"}, "ONE-TO-FIVE")
		expect(pm, map[string]string{"n": "1..5"}, "ONE-TO-FIVE")
		expect(pm, map[string]string{"n": "> 10"}, "OVER-TEN")
		expect(pm, map[string]string{"n": "3"}, "THREE")

		// A number that the interval takes is not the interval.
		expect(pm, map[string]string{"n": "2"}, "<none>")
		expect(pm, map[string]string{"n": "[1,6]"}, "<none>")
		expect(pm, map[string]string{"n": ">=10"}, "<none>")
	})

	t.Run("a pattern left holding nothing", func(t *testing.T) {
		pm := New()
		pm.Add(map[string]string{"a": "1"}, sp("A"))
		pm.Add(map[string]string{"a": "1", "b": "2"}, sp("AB"))
		pm.Add(map[string]string{"c": "1"}, sp("C"))
		pm.Add(map[string]string{"d": "1"}, sp(""))

		pm.Remove(map[string]string{"a": "1"})
		pm.Add(map[string]string{"c": "1"}, nil)

		expect(pm, map[string]string{"a": "1"}, "<none>")
		expect(pm, map[string]string{"c": "1"}, "<none>")
		expect(pm, map[string]string{"a": "1", "b": "2"}, "AB")

		// The empty string is data.
		expect(pm, map[string]string{"d": "1"}, "")
	})

	t.Run("what is no pattern holds nothing", func(t *testing.T) {
		pm := New(Options{Gex: true})
		pm.Add(map[string]string{}, sp("ROOT"))
		pm.Add(map[string]string{"a": "1"}, sp("A"))

		// Remove and Add panic for these. Get is only asked.
		if msg := panicMessage(func() {
			expect(pm, nil, "<none>")
			expect(pm, map[string]string{"": "1"}, "<none>")
			expect(pm, map[string]string{"a": "1", "": "1"}, "<none>")
		}); msg != "" {
			t.Errorf("Get panicked: %s", msg)
		}

		if panicMessage(func() { pm.Remove(nil) }) == "" {
			t.Errorf("Remove(nil) should panic")
		}
	})

	t.Run("with a key order", func(t *testing.T) {
		pm := New(Options{Gex: true, Order: []string{"srv"}})
		pm.Add(map[string]string{"cmd": "list", "srv": "user"}, sp("BOTH"))
		pm.Add(map[string]string{"srv": "user"}, sp("SRV"))
		pm.Add(map[string]string{"cmd": "l*"}, sp("CMD"))

		expect(pm, map[string]string{"srv": "user", "cmd": "list"}, "BOTH")
		expect(pm, map[string]string{"srv": "user"}, "SRV")
		expect(pm, map[string]string{"cmd": "l*"}, "CMD")
		expect(pm, map[string]string{"cmd": "list"}, "<none>")
	})

	t.Run("the data itself", func(t *testing.T) {
		// Get gives the pointer that was added, as Find does.
		pm := New()
		data := sp("A")
		pm.Add(map[string]string{"a": "1"}, data)
		if res, _ := pm.Get(map[string]string{"a": "1"}); res != data {
			t.Errorf("Get should give the data that was added")
		}
	})
}

// A full listing, with nothing asked for, walks the whole tree. What List
// gives for a filter must be the patterns of the full listing that have
// every pair of the filter, in the same order, however List reaches them.
func TestListAgainstFullListing(t *testing.T) {
	keys := []string{"a", "b", "c", "srv", "cmd"}
	vals := []string{"x", "y", "xy", "1", "2", "10", "*", "x*", "?y", "x?",
		">1", "[1,5]", "<=2", "1.0", "", "=2", "(0,10)", "**", "x**", "*?",
		"1..5", ">=1&<=5", "> 1", "02"}

	optsets := []Options{
		{},
		{Gex: true},
		{Interval: true},
		{Gex: true, Interval: true},
		{Gex: true, Order: []string{"srv", "cmd"}},
		{Gex: true, Interval: true, Order: []string{"c"}},
	}

	rnd := rand.New(rand.NewSource(20261202))

	randomMap := func(max int) map[string]string {
		m := map[string]string{}
		for n := rnd.Intn(max + 1); n > 0; n-- {
			m[keys[rnd.Intn(len(keys))]] = vals[rnd.Intn(len(vals))]
		}
		return m
	}

	show := func(es []ListEntry) string {
		var b strings.Builder
		for _, e := range es {
			ks := make([]string, 0, len(e.Match))
			for k := range e.Match {
				ks = append(ks, k)
			}
			sort.Strings(ks)
			for _, k := range ks {
				fmt.Fprintf(&b, "%s=%q,", k, e.Match[k])
			}
			b.WriteString("->" + e.Data + ";")
		}
		return b.String()
	}

	checked, listed, held := 0, 0, 0

	for round := 0; round < 4000; round++ {
		opts := optsets[rnd.Intn(len(optsets))]
		pm := New(opts)

		for i, n := 0, 1+rnd.Intn(16); i < n; i++ {
			pat := randomMap(3)
			if rnd.Intn(8) == 0 {
				pm.Remove(pat)
			} else {
				d := fmt.Sprintf("D%d", i)
				pm.Add(pat, &d)
			}
		}

		all := pm.List(nil)

		// Whether a pattern's value is the one asked for: the same text,
		// or a matcher's value that is the same, as an interval is by any
		// of its spellings. A matcher of one pattern tells.
		same := func(key, held, asked string) bool {
			if held == asked {
				return true
			}
			one := New(Options{Gex: opts.Gex, Interval: opts.Interval})
			d := "D"
			one.Add(map[string]string{key: held}, &d)
			_, ok := one.Get(map[string]string{key: asked})
			return ok
		}

		for q := 0; q < 10; q++ {
			filter := randomMap(3)
			if rnd.Intn(3) == 0 && len(all) > 0 {
				filter = map[string]string{}
				for k, v := range all[rnd.Intn(len(all))].Match {
					if rnd.Intn(4) != 0 {
						filter[k] = v
					}
				}
			}

			var want []ListEntry
			for _, e := range all {
				has := true
				for k, asked := range filter {
					v, ok := e.Match[k]
					if !ok || (asked != "*" && !same(k, v, asked)) {
						has = false
						break
					}
				}
				if has {
					want = append(want, e)
				}
			}

			got := pm.List(filter)
			checked++
			listed += len(got)

			if show(got) != show(want) {
				t.Fatalf("%+v: List(%v)\n  expected %s\n  got      %s\n  of       %s",
					opts, filter, show(want), show(got), show(all))
			}

			// Get gives the data of the one pattern that has the filter's
			// pairs and no others, with a star where the filter has one.
			var exact *ListEntry
			for i := range want {
				e := &want[i]
				if len(e.Match) != len(filter) {
					continue
				}
				stars := true
				for k, asked := range filter {
					if (asked == "*") != (e.Match[k] == "*") {
						stars = false
					}
				}
				if stars {
					if exact != nil {
						t.Fatalf("%+v: two patterns are %v: %s", opts, filter, show(want))
					}
					exact = e
				}
			}

			res, ok := pm.Get(filter)
			if exact == nil {
				if ok {
					t.Fatalf("%+v: Get(%v) expected none, got %q of %s", opts, filter, *res, show(all))
				}
			} else {
				held++
				if !ok || *res != exact.Data {
					t.Fatalf("%+v: Get(%v) expected %q of %s", opts, filter, exact.Data, show(all))
				}
			}
		}
	}

	if checked < 40000 || listed < 20000 || held < 5000 {
		t.Errorf("too little was checked: %d listings, %d patterns listed, %d patterns held", checked, listed, held)
	}
}

// Patterns that share no key lie along one skip path. Added last key
// first, each goes to the head of it at once. List follows the path in a
// loop, so it is no deeper for a long one.
func TestListManyKeys(t *testing.T) {
	pm := New()
	count := 20000
	name := func(i int) string { return fmt.Sprintf("k%05d", i) }

	for i := count - 1; i >= 0; i-- {
		d := fmt.Sprint(i)
		pm.Add(map[string]string{name(i): "1"}, &d)
	}

	last := map[string]string{name(count - 1): "1"}

	if got := pm.List(last); len(got) != 1 || got[0].Data != fmt.Sprint(count-1) {
		t.Errorf("List of the last key gave %v", got)
	}
	if got := pm.List(map[string]string{name(7): "*"}); len(got) != 1 {
		t.Errorf("List of a key with a star gave %v", got)
	}
	if got := pm.List(map[string]string{"nokey": "1"}); len(got) != 0 {
		t.Errorf("List of a key that no pattern has gave %v", got)
	}
	if got := pm.List(nil); len(got) != count {
		t.Errorf("List gave %d patterns, expected %d", len(got), count)
	}
	if res, ok := pm.Get(last); !ok || *res != fmt.Sprint(count-1) {
		t.Errorf("Get of the last key gave %v", res)
	}

	pm.Remove(last)
	if _, ok := pm.Get(last); ok {
		t.Errorf("Get of a pattern that was removed gave data")
	}
	if got := pm.List(nil); len(got) != count-1 {
		t.Errorf("List gave %d patterns, expected %d", len(got), count-1)
	}
}

// The pairs of a pattern lie one after another down the tree, and a
// listing goes as far down as a pattern has pairs.
func TestListManyPairs(t *testing.T) {
	pm := New(Options{Gex: true})
	count := 20000
	name := func(i int) string { return fmt.Sprintf("k%05d", i) }

	long := make(map[string]string, count)
	shorter := make(map[string]string, count)
	for i := 0; i < count; i++ {
		long[name(i)] = "v"
		if i < count-1 {
			shorter[name(i)] = "v"
		}
	}

	add := func(pat map[string]string, data string) { pm.Add(pat, &data) }
	add(long, "LONG")
	add(shorter, "SHORTER")
	add(map[string]string{name(0): "v"}, "ONE")
	add(map[string]string{name(0): "v*", name(count - 1): "*"}, "GLOB")

	data := func(list []ListEntry) string {
		out := make([]string, 0, len(list))
		for _, entry := range list {
			out = append(out, entry.Data)
		}
		return strings.Join(out, ",")
	}

	for _, c := range []struct {
		pat  map[string]string
		want string
	}{
		{nil, "ONE,SHORTER,LONG,GLOB"},
		{long, "LONG"},
		{shorter, "SHORTER,LONG"},
		{map[string]string{name(count - 1): "v"}, "LONG"},
		{map[string]string{name(count - 1): "*"}, "LONG,GLOB"},
		{map[string]string{name(count - 2): "*"}, "SHORTER,LONG"},
		{map[string]string{name(0): "v*"}, "GLOB"},
	} {
		if got := data(pm.List(c.pat)); got != c.want {
			t.Errorf("List of %d pairs gave %s, expected %s", len(c.pat), got, c.want)
		}
	}

	// Each pattern is listed with every pair it has.
	if listed := pm.List(long); len(listed) != 1 || !reflect.DeepEqual(listed[0].Match, long) {
		t.Errorf("List of the long pattern did not give its pairs")
	}

	if res, ok := pm.Get(long); !ok || *res != "LONG" {
		t.Errorf("Get of the long pattern gave %v", res)
	}
	if res, ok := pm.Find(long); !ok || *res != "LONG" {
		t.Errorf("Find of the long pattern gave %v", res)
	}

	pm.Remove(long)
	if _, ok := pm.Get(long); ok {
		t.Errorf("Get of a pattern that was removed gave data")
	}
	if got := data(pm.List(nil)); got != "ONE,SHORTER,GLOB" {
		t.Errorf("List gave %s after the long pattern was removed", got)
	}
	if got := data(pm.List(long)); got != "" {
		t.Errorf("List of the long pattern gave %s after it was removed", got)
	}
}

// A branch whose patterns have too few pairs for those asked for is not
// entered. The answers are those of a full walk.
func TestListShallowBranches(t *testing.T) {
	sp := func(v string) *string { return &v }
	pm := New(Options{Gex: true})

	for i := 0; i < 50; i++ {
		a := fmt.Sprintf("a%d", i)
		pm.Add(map[string]string{"a": a}, sp("A"+fmt.Sprint(i)))
		pm.Add(map[string]string{"a": a, "b": fmt.Sprintf("b%d", i%3)}, sp("AB"+fmt.Sprint(i)))
	}
	pm.Add(map[string]string{"a": "a7", "b": "b1", "c": "c1"}, sp("ABC"))
	pm.Add(map[string]string{"b": "b1", "c": "c1"}, sp("BC"))
	pm.Add(map[string]string{"c": "c1", "d": "*"}, sp("CD"))

	data := func(pat map[string]string) string {
		var out []string
		for _, e := range pm.List(pat) {
			out = append(out, e.Data)
		}
		return strings.Join(out, ",")
	}

	expect := func(pat map[string]string, want string) {
		t.Helper()
		if got := data(pat); got != want {
			t.Errorf("List(%v) expected %q, got %q", pat, want, got)
		}
	}

	expect(map[string]string{"b": "b1", "c": "c1"}, "ABC,BC")
	expect(map[string]string{"c": "c1"}, "ABC,BC,CD")
	expect(map[string]string{"c": "c1", "d": "*"}, "CD")
	expect(map[string]string{"a": "a7", "b": "*", "c": "*"}, "ABC")
	expect(map[string]string{"a": "*", "b": "*", "c": "*", "d": "*"}, "")

	pm.Remove(map[string]string{"b": "b1", "c": "c1"})
	expect(map[string]string{"b": "b1", "c": "c1"}, "ABC")
}

// One value of a key with many: List looks it up.
func BenchmarkListOneValue(b *testing.B) {
	pm := New(Options{Gex: true})
	for i := 0; i < 10000; i++ {
		d := fmt.Sprint(i)
		pm.Add(map[string]string{"topic": fmt.Sprintf("t%d", i)}, &d)
	}
	pat := map[string]string{"topic": "t5000"}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if len(pm.List(pat)) != 1 {
			b.Fatal("not listed")
		}
	}
}

func BenchmarkGet(b *testing.B) {
	pm := New(Options{Gex: true})
	for i := 0; i < 10000; i++ {
		d := fmt.Sprint(i)
		pm.Add(map[string]string{"cmd": fmt.Sprintf("c%d", i), "role": fmt.Sprintf("r%d", i%50)}, &d)
	}
	pat := map[string]string{"cmd": "c5000", "role": "r0"}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, ok := pm.Get(pat); !ok {
			b.Fatal("not held")
		}
	}
}
