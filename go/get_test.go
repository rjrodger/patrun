package patrun

import (
	"errors"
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
	expect := func(pm *Router[string], pat map[string]string, want string) {
		t.Helper()
		if got := mustGet(t, pm, pat); got != want {
			t.Errorf("Get(%v) expected %q, got %q", pat, want, got)
		}
	}

	t.Run("exactly the pattern", func(t *testing.T) {
		pm := New[string]()
		mustAdd(t, pm, map[string]string{}, "ROOT")
		mustAdd(t, pm, map[string]string{"a": "1"}, "A")
		mustAdd(t, pm, map[string]string{"a": "1", "b": "2"}, "AB")
		mustAdd(t, pm, map[string]string{"b": "2"}, "B")

		expect(pm, map[string]string{}, "ROOT")
		expect(pm, map[string]string{"a": "1"}, "A")
		expect(pm, map[string]string{"a": "1", "b": "2"}, "AB")
		expect(pm, map[string]string{"b": "2"}, "B")

		// Not a pattern with fewer pairs, more pairs, or another value,
		// which Find would settle for.
		if found(pm, map[string]string{"a": "1", "z": "9"}) != "A" {
			t.Errorf("Find should settle for a:1")
		}
		expect(pm, map[string]string{"a": "1", "z": "9"}, "<none>")
		expect(pm, map[string]string{"a": "2"}, "<none>")
		expect(pm, map[string]string{"b": "2", "c": "3"}, "<none>")
		expect(pm, map[string]string{"z": "1"}, "<none>")

		// An empty router holds nothing, not even at the empty pattern.
		expect(New[string](), map[string]string{}, "<none>")
		expect(New[string](), map[string]string{"a": "1"}, "<none>")
	})

	t.Run("the star and a glob as themselves", func(t *testing.T) {
		pm := newWith(t, Options{Gex: true})
		mustAdd(t, pm, map[string]string{"a": "*"}, "STAR")
		mustAdd(t, pm, map[string]string{"a": "x*"}, "GLOB")
		mustAdd(t, pm, map[string]string{"a": "x?"}, "ONE")
		mustAdd(t, pm, map[string]string{"a": "x**"}, "ESCAPED")
		mustAdd(t, pm, map[string]string{"a": "xy"}, "XY")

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
		plain := New[string]()
		mustAdd(t, plain, map[string]string{"a": "*"}, "STAR")
		mustAdd(t, plain, map[string]string{"a": "x*"}, "TEXT")
		expect(plain, map[string]string{"a": "*"}, "STAR")
		expect(plain, map[string]string{"a": "x*"}, "TEXT")
		expect(plain, map[string]string{"a": "xy"}, "<none>")
	})

	t.Run("an interval by any spelling", func(t *testing.T) {
		pm := newWith(t, Options{Interval: true})
		mustAdd(t, pm, map[string]string{"n": "[1,5]"}, "ONE-TO-FIVE")
		mustAdd(t, pm, map[string]string{"n": ">10"}, "OVER-TEN")
		mustAdd(t, pm, map[string]string{"n": "3"}, "THREE")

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
		pm := New[string]()
		mustAdd(t, pm, map[string]string{"a": "1"}, "A")
		mustAdd(t, pm, map[string]string{"a": "1", "b": "2"}, "AB")
		mustAdd(t, pm, map[string]string{"c": "1"}, "C")
		mustAdd(t, pm, map[string]string{"d": "1"}, "")

		mustRemove(t, pm, map[string]string{"a": "1"})
		mustRemove(t, pm, map[string]string{"c": "1"})

		expect(pm, map[string]string{"a": "1"}, "<none>")
		expect(pm, map[string]string{"c": "1"}, "<none>")
		expect(pm, map[string]string{"a": "1", "b": "2"}, "AB")

		// The empty string is data.
		expect(pm, map[string]string{"d": "1"}, "")
	})

	t.Run("what is no pattern holds nothing", func(t *testing.T) {
		pm := newWith(t, Options{Gex: true})
		mustAdd(t, pm, map[string]string{}, "ROOT")
		mustAdd(t, pm, map[string]string{"a": "1"}, "A")

		// Get refuses these with an error, as Add and Remove do.
		for _, c := range []struct {
			pat map[string]string
			is  error
		}{
			{nil, ErrNilPattern},
			{map[string]string{"": "1"}, ErrEmptyKey},
			{map[string]string{"a": "1", "": "1"}, ErrEmptyKey},
		} {
			data, ok, err := pm.Get(c.pat)
			if !errors.Is(err, c.is) || ok || data != "" {
				t.Errorf("Get(%v) expected %v, got %q, %v, %v", c.pat, c.is, data, ok, err)
			}
			if _, err := pm.Remove(c.pat); !errors.Is(err, c.is) {
				t.Errorf("Remove(%v) expected %v, got %v", c.pat, c.is, err)
			}
		}
	})

	t.Run("with a key order", func(t *testing.T) {
		pm := newWith(t, Options{Gex: true, Order: []string{"srv"}})
		mustAdd(t, pm, map[string]string{"cmd": "list", "srv": "user"}, "BOTH")
		mustAdd(t, pm, map[string]string{"srv": "user"}, "SRV")
		mustAdd(t, pm, map[string]string{"cmd": "l*"}, "CMD")

		expect(pm, map[string]string{"srv": "user", "cmd": "list"}, "BOTH")
		expect(pm, map[string]string{"srv": "user"}, "SRV")
		expect(pm, map[string]string{"cmd": "l*"}, "CMD")
		expect(pm, map[string]string{"cmd": "list"}, "<none>")
	})

	t.Run("the data itself", func(t *testing.T) {
		// Get gives a copy of the data that was added, as Find does: a
		// change to it changes nothing in the router.
		pm := New[[2]string]()
		mustAdd(t, pm, map[string]string{"a": "1"}, [2]string{"A", "B"})
		got, ok, err := pm.Get(map[string]string{"a": "1"})
		if err != nil || !ok || got != [2]string{"A", "B"} {
			t.Fatalf("Get should give the data that was added, got %v", got)
		}
		got[0] = "CHANGED"
		again, _, _ := pm.Get(map[string]string{"a": "1"})
		fromFind, _ := pm.Find(map[string]string{"a": "1"})
		if again[0] != "A" || fromFind[0] != "A" {
			t.Errorf("a change to what Get gave changed the router: %v, %v", again, fromFind)
		}

		// A pointer is shared, as the caller chose.
		shared := New[*string]()
		text := "A"
		mustAdd(t, shared, map[string]string{"a": "1"}, &text)
		if p, _, _ := shared.Get(map[string]string{"a": "1"}); p != &text {
			t.Errorf("Get should give the pointer that was added")
		}
	})
}

// A full listing, with nothing asked for, walks the whole tree. What List
// gives for a partial pattern must be the patterns of the full listing
// that have every pair of it, in the same order, however List reaches
// them.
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

	show := func(es []Entry[string]) string {
		var b strings.Builder
		for _, e := range es {
			ks := make([]string, 0, len(e.Pattern))
			for k := range e.Pattern {
				ks = append(ks, k)
			}
			sort.Strings(ks)
			for _, k := range ks {
				fmt.Fprintf(&b, "%s=%q,", k, e.Pattern[k])
			}
			b.WriteString("->" + e.Data + ";")
		}
		return b.String()
	}

	checked, listed, held := 0, 0, 0

	for round := 0; round < 4000; round++ {
		opts := optsets[rnd.Intn(len(optsets))]
		pm := newWith(t, opts)

		for i, n := 0, 1+rnd.Intn(16); i < n; i++ {
			pat := randomMap(3)
			if rnd.Intn(8) == 0 {
				mustRemove(t, pm, pat)
			} else {
				mustAdd(t, pm, pat, fmt.Sprintf("D%d", i))
			}
		}

		all := mustList(t, pm, nil)

		// Whether a pattern's value is the one asked for: the same text,
		// or a matcher's value that is the same, as an interval is by any
		// of its spellings. A router of one pattern tells.
		same := func(key, held, asked string) bool {
			if held == asked {
				return true
			}
			one := newWith(t, Options{Gex: opts.Gex, Interval: opts.Interval})
			mustAdd(t, one, map[string]string{key: held}, "D")
			return mustGet(t, one, map[string]string{key: asked}) != "<none>"
		}

		for q := 0; q < 10; q++ {
			part := randomMap(3)
			if rnd.Intn(3) == 0 && len(all) > 0 {
				part = map[string]string{}
				for k, v := range all[rnd.Intn(len(all))].Pattern {
					if rnd.Intn(4) != 0 {
						part[k] = v
					}
				}
			}

			var want []Entry[string]
			for _, e := range all {
				has := true
				for k, asked := range part {
					v, ok := e.Pattern[k]
					if !ok || (asked != "*" && !same(k, v, asked)) {
						has = false
						break
					}
				}
				if has {
					want = append(want, e)
				}
			}

			got := mustList(t, pm, part)
			checked++
			listed += len(got)

			if show(got) != show(want) {
				t.Fatalf("%+v: List(%v)\n  expected %s\n  got      %s\n  of       %s",
					opts, part, show(want), show(got), show(all))
			}

			// Get gives the data of the one pattern that has the partial
			// pattern's pairs and no others, with a star where that has one.
			var exact *Entry[string]
			for i := range want {
				e := &want[i]
				if len(e.Pattern) != len(part) {
					continue
				}
				stars := true
				for k, asked := range part {
					if (asked == "*") != (e.Pattern[k] == "*") {
						stars = false
					}
				}
				if stars {
					if exact != nil {
						t.Fatalf("%+v: two patterns are %v: %s", opts, part, show(want))
					}
					exact = e
				}
			}

			res := mustGet(t, pm, part)
			if exact == nil {
				if res != "<none>" {
					t.Fatalf("%+v: Get(%v) expected none, got %q of %s", opts, part, res, show(all))
				}
			} else {
				held++
				if res != exact.Data {
					t.Fatalf("%+v: Get(%v) expected %q of %s", opts, part, exact.Data, show(all))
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
	pm := New[string]()
	count := 20000
	name := func(i int) string { return fmt.Sprintf("k%05d", i) }

	for i := count - 1; i >= 0; i-- {
		mustAdd(t, pm, map[string]string{name(i): "1"}, fmt.Sprint(i))
	}

	last := map[string]string{name(count - 1): "1"}

	if got := mustList(t, pm, last); len(got) != 1 || got[0].Data != fmt.Sprint(count-1) {
		t.Errorf("List of the last key gave %v", got)
	}
	if got := mustList(t, pm, map[string]string{name(7): "*"}); len(got) != 1 {
		t.Errorf("List of a key with a star gave %v", got)
	}
	if got := mustList(t, pm, map[string]string{"nokey": "1"}); len(got) != 0 {
		t.Errorf("List of a key that no pattern has gave %v", got)
	}
	if got := mustList(t, pm, nil); len(got) != count {
		t.Errorf("List gave %d patterns, expected %d", len(got), count)
	}
	if res := mustGet(t, pm, last); res != fmt.Sprint(count-1) {
		t.Errorf("Get of the last key gave %v", res)
	}

	if !mustRemove(t, pm, last) {
		t.Errorf("Remove of the last key gave false")
	}
	if mustGet(t, pm, last) != "<none>" {
		t.Errorf("Get of a pattern that was removed gave data")
	}
	if got := mustList(t, pm, nil); len(got) != count-1 {
		t.Errorf("List gave %d patterns, expected %d", len(got), count-1)
	}
}

// The pairs of a pattern lie one after another down the tree, and a
// listing goes as far down as a pattern has pairs.
func TestListManyPairs(t *testing.T) {
	pm := newWith(t, Options{Gex: true})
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

	add := func(pat map[string]string, data string) { mustAdd(t, pm, pat, data) }
	add(long, "LONG")
	add(shorter, "SHORTER")
	add(map[string]string{name(0): "v"}, "ONE")
	add(map[string]string{name(0): "v*", name(count - 1): "*"}, "GLOB")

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
		if got := datas(mustList(t, pm, c.pat)); got != c.want {
			t.Errorf("List of %d pairs gave %s, expected %s", len(c.pat), got, c.want)
		}
	}

	// Each pattern is listed with every pair it has.
	if listed := mustList(t, pm, long); len(listed) != 1 || !reflect.DeepEqual(listed[0].Pattern, long) {
		t.Errorf("List of the long pattern did not give its pairs")
	}

	if res := mustGet(t, pm, long); res != "LONG" {
		t.Errorf("Get of the long pattern gave %v", res)
	}
	if res := found(pm, long); res != "LONG" {
		t.Errorf("Find of the long pattern gave %v", res)
	}

	if !mustRemove(t, pm, long) {
		t.Errorf("Remove of the long pattern gave false")
	}
	if mustGet(t, pm, long) != "<none>" {
		t.Errorf("Get of a pattern that was removed gave data")
	}
	if got := datas(mustList(t, pm, nil)); got != "ONE,SHORTER,GLOB" {
		t.Errorf("List gave %s after the long pattern was removed", got)
	}
	if got := datas(mustList(t, pm, long)); got != "" {
		t.Errorf("List of the long pattern gave %s after it was removed", got)
	}
}

// A branch whose patterns have too few pairs for those asked for is not
// entered. The answers are those of a full walk.
func TestListShallowBranches(t *testing.T) {
	pm := newWith(t, Options{Gex: true})

	for i := 0; i < 50; i++ {
		a := fmt.Sprintf("a%d", i)
		mustAdd(t, pm, map[string]string{"a": a}, "A"+fmt.Sprint(i))
		mustAdd(t, pm, map[string]string{"a": a, "b": fmt.Sprintf("b%d", i%3)}, "AB"+fmt.Sprint(i))
	}
	mustAdd(t, pm, map[string]string{"a": "a7", "b": "b1", "c": "c1"}, "ABC")
	mustAdd(t, pm, map[string]string{"b": "b1", "c": "c1"}, "BC")
	mustAdd(t, pm, map[string]string{"c": "c1", "d": "*"}, "CD")

	data := func(pat map[string]string) string { return datas(mustList(t, pm, pat)) }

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

	mustRemove(t, pm, map[string]string{"b": "b1", "c": "c1"})
	expect(map[string]string{"b": "b1", "c": "c1"}, "ABC")
}

// One value of a key with many: List looks it up.
func BenchmarkListOneValue(b *testing.B) {
	pm := newWith(b, Options{Gex: true})
	for i := 0; i < 10000; i++ {
		mustAdd(b, pm, map[string]string{"topic": fmt.Sprintf("t%d", i)}, fmt.Sprint(i))
	}
	pat := map[string]string{"topic": "t5000"}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if len(mustList(b, pm, pat)) != 1 {
			b.Fatal("not listed")
		}
	}
}

func BenchmarkGet(b *testing.B) {
	pm := newWith(b, Options{Gex: true})
	for i := 0; i < 10000; i++ {
		mustAdd(b, pm, map[string]string{"cmd": fmt.Sprintf("c%d", i), "role": fmt.Sprintf("r%d", i%50)}, fmt.Sprint(i))
	}
	pat := map[string]string{"cmd": "c5000", "role": "r0"}
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, ok, _ := pm.Get(pat); !ok {
			b.Fatal("not held")
		}
	}
}
