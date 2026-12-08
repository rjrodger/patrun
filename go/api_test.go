package patrun

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/rand"
	"reflect"
	"sort"
	"strings"
	"testing"
)

// The zero value of a Router is an empty router with no options, ready to
// use. A nil *Router reads as an empty router, and refuses a change.
func TestZeroValue(t *testing.T) {
	var r Router[string]

	if _, ok := r.Find(map[string]any{}); ok {
		t.Errorf("Find on a zero router found something")
	}
	if got, _ := r.List(nil); len(got) != 0 {
		t.Errorf("List on a zero router gave %v", got)
	}
	if r.String() != "" {
		t.Errorf("String on a zero router gave %q", r.String())
	}
	if removed, err := r.Remove(map[string]any{"a": "1"}); removed || err != nil {
		t.Errorf("Remove on a zero router gave %v, %v", removed, err)
	}

	mustAdd(t, &r, map[string]any{"a": "x*"}, "A")
	mustAdd(t, &r, map[string]any{}, "ROOT")
	if got := found(&r, map[string]any{"a": "x*"}); got != "A" {
		t.Errorf("Find(a=x*) expected A, got %s", got)
	}
	// No matcher is on: x* is an exact value.
	if got := found(&r, map[string]any{"a": "xy"}); got != "ROOT" {
		t.Errorf("Find(a=xy) expected ROOT, got %s", got)
	}
	if got := datas(r.Matches(map[string]any{"a": "x*"})); got != "A,ROOT" {
		t.Errorf("Matches expected A,ROOT, got %s", got)
	}
	if got := mustGet(t, &r, map[string]any{"a": "x*"}); got != "A" {
		t.Errorf("Get expected A, got %s", got)
	}
	if !mustRemove(t, &r, map[string]any{"a": "x*"}) {
		t.Errorf("Remove expected true")
	}
	if got := r.String(); got != " -> <ROOT>" {
		t.Errorf("String expected the empty pattern alone, got %q", got)
	}

	// New gives the same as the zero value.
	if !reflect.DeepEqual(New[int](), &Router[int]{}) {
		t.Errorf("New is not the zero value")
	}

	var none *Router[string]
	if _, ok := none.Find(map[string]any{}); ok {
		t.Errorf("Find on a nil router found something")
	}
	if _, ok := none.FindExact(map[string]any{}); ok {
		t.Errorf("FindExact on a nil router found something")
	}
	if none.Collect(map[string]any{}) != nil || none.CollectExact(map[string]any{}) != nil || none.Matches(map[string]any{}) != nil {
		t.Errorf("a nil router collected something")
	}
	if _, ok, err := none.Get(map[string]any{}); ok || err != nil {
		t.Errorf("Get on a nil router gave %v, %v", ok, err)
	}
	if _, _, err := none.Get(nil); !errors.Is(err, ErrNilPattern) {
		t.Errorf("Get(nil) on a nil router expected ErrNilPattern, got %v", err)
	}
	if removed, err := none.Remove(map[string]any{}); removed || err != nil {
		t.Errorf("Remove on a nil router gave %v, %v", removed, err)
	}
	if got, err := none.List(nil); got != nil || err != nil {
		t.Errorf("List on a nil router gave %v, %v", got, err)
	}
	if got, err := none.ListExact(nil); got != nil || err != nil {
		t.Errorf("ListExact on a nil router gave %v, %v", got, err)
	}
	if none.String() != "" {
		t.Errorf("String on a nil router gave %q", none.String())
	}
	if b, err := none.MarshalJSON(); string(b) != "[]" || err != nil {
		t.Errorf("MarshalJSON on a nil router gave %s, %v", b, err)
	}
	err := none.Add(map[string]any{}, "X")
	if !errors.Is(err, ErrNilRouter) || err.Error() != "patrun: Add: the router must not be nil" {
		t.Errorf("Add on a nil router expected ErrNilRouter, got %v", err)
	}
	// Add names the router before the pattern: a nil router holds nothing,
	// whatever it is given.
	for _, pattern := range []map[string]any{nil, {"": "x"}} {
		if err := none.Add(pattern, "X"); !errors.Is(err, ErrNilRouter) {
			t.Errorf("Add(%v) on a nil router expected ErrNilRouter, got %v", pattern, err)
		}
	}
	// A method that leaves a router as it is refuses a pattern on a nil
	// router as it does on an empty one.
	if _, err := none.Remove(nil); !errors.Is(err, ErrNilPattern) {
		t.Errorf("Remove(nil) on a nil router expected ErrNilPattern, got %v", err)
	}
	if _, err := none.List(map[string]any{"": "x"}); !errors.Is(err, ErrEmptyKey) {
		t.Errorf("List on a nil router expected ErrEmptyKey, got %v", err)
	}
	if _, err := none.ListExact(map[string]any{"": "x"}); !errors.Is(err, ErrEmptyKey) {
		t.Errorf("ListExact on a nil router expected ErrEmptyKey, got %v", err)
	}
}

// NewWith refuses an option that names the empty string or a key twice,
// and copies the slices it is given.
func TestNewWith(t *testing.T) {
	refused := []struct {
		opts Options
		is   error
		want string
	}{
		{Options{Order: []string{""}}, ErrEmptyOptionKey,
			"patrun: NewWith: Order names the empty string: an option must not name the empty string, which is not a key"},
		{Options{Order: []string{"a", ""}}, ErrEmptyOptionKey,
			"patrun: NewWith: Order names the empty string: an option must not name the empty string, which is not a key"},
		{Options{Order: []string{"a", "a"}}, ErrRepeatedOptionKey,
			`patrun: NewWith: Order names "a" twice: an option must not name a key twice`},
		{Options{Order: []string{"srv", "role", "srv"}}, ErrRepeatedOptionKey,
			`patrun: NewWith: Order names "srv" twice: an option must not name a key twice`},
		{Options{Order: []string{`a"b`, `a"b`}}, ErrRepeatedOptionKey,
			`patrun: NewWith: Order names "a\"b" twice: an option must not name a key twice`},
		{Options{GexKeys: []string{""}}, ErrEmptyOptionKey,
			"patrun: NewWith: GexKeys names the empty string: an option must not name the empty string, which is not a key"},
		{Options{Gex: true, GexKeys: []string{"a", "b", "a"}}, ErrRepeatedOptionKey,
			`patrun: NewWith: GexKeys names "a" twice: an option must not name a key twice`},
		{Options{IntervalKeys: []string{"n", ""}}, ErrEmptyOptionKey,
			"patrun: NewWith: IntervalKeys names the empty string: an option must not name the empty string, which is not a key"},
		{Options{IntervalKeys: []string{"n", "n"}}, ErrRepeatedOptionKey,
			`patrun: NewWith: IntervalKeys names "n" twice: an option must not name a key twice`},
	}
	for _, c := range refused {
		r, err := NewWith[string](c.opts)
		if r != nil || !errors.Is(err, c.is) || err.Error() != c.want {
			t.Errorf("NewWith(%+v) expected the error %q, got %v, %v", c.opts, c.want, r, err)
		}
	}

	// Keys that differ are not the same key, however alike.
	alike := []string{"a", "A", " a", "a ", "1", "01", "é", "é", "\xff"}
	if _, err := NewWith[string](Options{Order: alike, GexKeys: alike, IntervalKeys: alike}); err != nil {
		t.Errorf("NewWith with keys that differ: %v", err)
	}

	// The slices are copied.
	gexKeys := []string{"a"}
	intervalKeys := []string{"n"}
	r := newWith(t, Options{GexKeys: gexKeys, IntervalKeys: intervalKeys})
	gexKeys[0], intervalKeys[0] = "b", "m"
	mustAdd(t, r, map[string]any{"a": "x*"}, "A")
	mustAdd(t, r, map[string]any{"n": ">1"}, "N")
	if found(r, map[string]any{"a": "xy"}) != "A" || found(r, map[string]any{"n": 2}) != "N" {
		t.Errorf("a change to the slices changed the keys of the matchers")
	}
}

// GexKeys and IntervalKeys turn a matcher on at the keys they name alone.
// At any other key a value such as x* or [1,2] is an exact value, in a
// pattern and in what Get, Remove and List are asked. The star means "has
// the key" at every key, with or without matchers.
func TestNamedKeys(t *testing.T) {
	for _, opts := range []Options{
		{GexKeys: []string{"g", "both"}, IntervalKeys: []string{"n", "both"}},
		{Gex: true, Interval: true, GexKeys: []string{"g", "both"}, IntervalKeys: []string{"n", "both"}},
	} {
		r := newWith(t, opts)
		for _, key := range []string{"g", "n", "both", "x"} {
			mustAdd(t, r, map[string]any{key: "a*"}, key+":GLOB")
			mustAdd(t, r, map[string]any{key: "[1,2]"}, key+":RANGE")
			mustAdd(t, r, map[string]any{key: "*"}, key+":STAR")
		}

		finds := []struct {
			query map[string]any
			want  string
		}{
			{map[string]any{"g": "ab"}, "g:GLOB"},
			{map[string]any{"g": 1.5}, "g:STAR"},
			{map[string]any{"g": "1.5"}, "g:STAR"},
			{map[string]any{"g": "[1,2]"}, "g:RANGE"},
			{map[string]any{"n": "ab"}, "n:STAR"},
			{map[string]any{"n": "a*"}, "n:GLOB"},
			{map[string]any{"n": 1.5}, "n:RANGE"},
			{map[string]any{"n": "1.5"}, "n:STAR"},
			{map[string]any{"n": true}, "n:STAR"},
			{map[string]any{"both": "ab"}, "both:GLOB"},
			{map[string]any{"both": 1.5}, "both:RANGE"},
			{map[string]any{"both": "1.5"}, "both:STAR"},
			{map[string]any{"both": "z"}, "both:STAR"},
			{map[string]any{"x": "ab"}, "x:STAR"},
			{map[string]any{"x": 1.5}, "x:STAR"},
			{map[string]any{"x": "a*"}, "x:GLOB"},
			{map[string]any{"x": "[1,2]"}, "x:RANGE"},
		}
		for _, f := range finds {
			if got := found(r, f.query); got != f.want {
				t.Errorf("%+v: Find(%v) expected %s, got %s", opts, f.query, f.want, got)
			}
		}

		want := strings.Join([]string{
			"both~a* -> <both:GLOB>", "both~[1,2] -> <both:RANGE>", "both=* -> <both:STAR>",
			"g=[1,2] -> <g:RANGE>", "g~a* -> <g:GLOB>", "g=* -> <g:STAR>",
			"n=a* -> <n:GLOB>", "n~[1,2] -> <n:RANGE>", "n=* -> <n:STAR>",
			"x=[1,2] -> <x:RANGE>", "x=a* -> <x:GLOB>", "x=* -> <x:STAR>",
		}, "\n")
		if got := r.String(); got != want {
			t.Errorf("%+v: String expected\n%s\ngot\n%s", opts, want, got)
		}

		// An interval by another spelling is the interval where intervals
		// are on, and another text elsewhere.
		if got := mustGet(t, r, map[string]any{"n": "1..2"}); got != "n:RANGE" {
			t.Errorf("%+v: Get(n=1..2) expected n:RANGE, got %s", opts, got)
		}
		if got := mustGet(t, r, map[string]any{"x": "1..2"}); got != "<none>" {
			t.Errorf("%+v: Get(x=1..2) expected none, got %s", opts, got)
		}
		if got := datas(mustList(t, r, map[string]any{"g": "[1,2]"})); got != "g:RANGE" {
			t.Errorf("%+v: List(g=[1,2]) expected g:RANGE, got %s", opts, got)
		}
		if mustRemove(t, r, map[string]any{"x": "1..2"}) {
			t.Errorf("%+v: Remove(x=1..2) expected false", opts)
		}
		if !mustRemove(t, r, map[string]any{"x": "[1,2]"}) || !mustRemove(t, r, map[string]any{"g": "a*"}) {
			t.Errorf("%+v: Remove expected true", opts)
		}
		if got := found(r, map[string]any{"g": "ab"}); got != "g:STAR" {
			t.Errorf("%+v: Find(g=ab) after Remove expected g:STAR, got %s", opts, got)
		}
	}

	// With no keys named, Gex and Interval mean every key.
	all := newWith(t, Options{Gex: true, Interval: true})
	mustAdd(t, all, map[string]any{"x": "a*"}, "GLOB")
	mustAdd(t, all, map[string]any{"y": "[1,2]"}, "RANGE")
	if found(all, map[string]any{"x": "ab"}) != "GLOB" || found(all, map[string]any{"y": 1.5}) != "RANGE" {
		t.Errorf("Gex and Interval should work at every key")
	}
}

// Data of any type is held by value.
func TestDataTypes(t *testing.T) {
	type service struct {
		Name string
		Port int
	}
	r := newWithT[service](t, Options{Gex: true})
	mustAdd(t, r, map[string]any{"role": "user"}, service{"users", 80})
	mustAdd(t, r, map[string]any{"role": "user", "cmd": "l*"}, service{"lister", 81})

	if s, ok := r.Find(map[string]any{"role": "user", "cmd": "list"}); !ok || s != (service{"lister", 81}) {
		t.Errorf("Find expected lister, got %v, %v", s, ok)
	}
	if s, ok := r.Find(map[string]any{"role": "x"}); ok || s != (service{}) {
		t.Errorf("Find of nothing expected the zero service and false, got %v, %v", s, ok)
	}
	if got := r.Collect(map[string]any{"role": "user", "cmd": "list"}); !reflect.DeepEqual(got, []service{{"lister", 81}, {"users", 80}}) {
		t.Errorf("Collect gave %v", got)
	}
	got := r.Matches(map[string]any{"role": "user", "cmd": "list"})
	got[0].Data.Name = "CHANGED"
	if s, _ := r.Find(map[string]any{"role": "user", "cmd": "list"}); s.Name != "lister" {
		t.Errorf("a change to what Matches gave changed the router")
	}
	if got := r.String(); got != "cmd~l*, role=user -> <{lister 81}>\nrole=user -> <{users 80}>" {
		t.Errorf("String gave %q", got)
	}

	n := New[int]()
	mustAdd(t, n, map[string]any{"a": 1}, 0)
	mustAdd(t, n, map[string]any{"a": 2}, 2)
	if v, ok := n.Find(map[string]any{"a": 1}); !ok || v != 0 {
		t.Errorf("Find(a=1) expected 0 and true, got %v, %v", v, ok)
	}
	if v, ok := n.Find(map[string]any{"a": 3}); ok || v != 0 {
		t.Errorf("Find(a=3) expected 0 and false, got %v, %v", v, ok)
	}
	if got := n.String(); got != "a=1 -> <0>\na=2 -> <2>" {
		t.Errorf("String gave %q", got)
	}
	b, _ := json.Marshal(n)
	if string(b) != `[{"pattern":{"a":1},"data":0},{"pattern":{"a":2},"data":2}]` {
		t.Errorf("json.Marshal gave %s", b)
	}

	// Data whose String panics is written as fmt writes it, not a panic.
	p := New[*panicker]()
	mustAdd(t, p, map[string]any{"a": "1"}, &panicker{})
	mustAdd(t, p, map[string]any{"a": "2"}, nil)
	if got := p.String(); !strings.Contains(got, "PANIC") {
		t.Errorf("String of data whose String panics gave %q", got)
	}
}

type panicker struct{}

func (*panicker) String() string { panic("no text") }

func newWithT[T any](t testing.TB, opts Options) *Router[T] {
	t.Helper()
	r, err := NewWith[T](opts)
	if err != nil {
		t.Fatalf("NewWith(%+v): %v", opts, err)
	}
	return r
}

// checkReach fails unless every node's reach is the most pairs that a
// pattern has from it on: one more than the reach of a value's node, or
// the reach along the skip path. It fails unless every node's counts of its
// branches by reach are a count of them made again: how many reach as far
// as the node, and one count for each reach below that a branch has, in
// order, or nil with none. It also fails on a node that leads nowhere and
// holds nothing, below the top.
func checkReach[T any](t testing.TB, km *keymap[T], top bool) {
	t.Helper()
	if km == nil {
		return
	}
	if !top && km.empty() {
		t.Fatalf("a node holds nothing and leads nowhere")
	}
	if km.v != nil && km.valueCount() == 0 && len(km.g) == 0 {
		t.Fatalf("a node has the key %q with no values", km.k)
	}
	m := 0
	byReach := map[int]int{}
	branch := func(r int) {
		m = max(m, r)
		if r > 0 {
			byReach[r]++
		}
	}
	if km.s != nil {
		checkReach(t, km.s, false)
		branch(km.s.m)
	}
	if km.o != nil && km.o.n == nil && km.o.false == nil && km.o.true == nil {
		t.Fatalf("a node of the key %q holds no number or boolean, but not nil", km.k)
	}
	if km.o != nil && km.o.n != nil && len(km.o.n) == 0 {
		t.Fatalf("a node of the key %q holds an empty map of numbers", km.k)
	}
	if km.v == nil && km.o != nil {
		t.Fatalf("a node with no key holds numbers or booleans")
	}
	km.values(func(val value, node *keymap[T]) {
		if val.kind == kindNumber && math.Signbit(val.n) && val.n == 0 {
			t.Fatalf("a node of the key %q holds -0", km.k)
		}
		checkReach(t, node, false)
		branch(node.m + 1)
	})
	for _, held := range km.g {
		checkReach(t, held.node, false)
		branch(held.node.m + 1)
	}
	if km.m != m {
		t.Fatalf("a node of the key %q has the reach %d, not %d", km.k, km.m, m)
	}
	var count []reachCount
	for r := 1; r < m; r++ {
		if n := byReach[r]; n > 0 {
			count = append(count, reachCount{r: r, n: n})
		}
	}
	var below []reachCount
	if km.c != nil {
		below = *km.c
		if len(below) == 0 {
			t.Fatalf("a node of the key %q points to no counts below its reach", km.k)
		}
	}
	if int(km.n) != byReach[m] || !reflect.DeepEqual(below, count) {
		t.Fatalf("a node of the key %q counts %d branches at its reach %d and %v below it, not %d and %v", km.k, km.n, m, below, byReach[m], count)
	}
}

// randomPatterns makes n distinct patterns from the keys and values.
func randomPatterns(rng *rand.Rand, n int, keys []string, vals []any) []map[string]any {
	seen := map[string]bool{}
	var out []map[string]any
	for len(out) < n {
		pat := map[string]any{}
		for j, pairs := 0, rng.Intn(4); j < pairs; j++ {
			pat[keys[rng.Intn(len(keys))]] = vals[rng.Intn(len(vals))]
		}
		if name := patternName(pat); !seen[name] {
			seen[name] = true
			out = append(out, pat)
		}
	}
	return out
}

var (
	randomKeys = []string{"a", "b", "c", "srv", "role"}
	randomVals = []any{
		"x", "y", "1", "2", "9", "10", "*", "x*", "?", "*y", "x?", "**",
		">1", "[1,5]", "<=2", "=2", "(0,10)", "1..3", ">=1&<=5", "",
		1, 2.0, int8(9), uint(10), -0.0, 1.5, true, false, "true",
	}
	randomOptions = []Options{
		{},
		{Gex: true},
		{Interval: true},
		{Gex: true, Interval: true},
		{Gex: true, Interval: true, Order: []string{"srv", "role"}},
		{Order: []string{"c", "a"}},
		{GexKeys: []string{"a", "srv"}, IntervalKeys: []string{"b", "srv"}},
	}
)

// Remove takes out the nodes that hold nothing and lead nowhere: after an
// add and a remove, the tree is the tree of a router that never had the
// pattern, with globs, intervals, the star, key orders, and other patterns
// on the same path.
func TestRemovePrunes(t *testing.T) {
	rng := rand.New(rand.NewSource(20261207))

	for round := 0; round < 3000; round++ {
		opts := randomOptions[rng.Intn(len(randomOptions))]
		pats := randomPatterns(rng, 1+rng.Intn(12), randomKeys, randomVals)

		// The base router has every pattern but one.
		out := rng.Intn(len(pats))
		base := newWith(t, opts)
		with := newWith(t, opts)
		for i, pat := range pats {
			if i != out {
				mustAdd(t, base, pat, fmt.Sprint("D", i))
			}
		}
		for i, pat := range pats {
			mustAdd(t, with, pat, fmt.Sprint("D", i))
		}
		checkReach(t, with.top, true)

		// Equal patterns that the router holds as one, as two spellings of
		// one interval are, make the base hold it still.
		if _, held, _ := base.Get(pats[out]); held {
			continue
		}

		if !mustRemove(t, with, pats[out]) {
			t.Fatalf("Remove(%v) expected true", pats[out])
		}
		checkReach(t, with.top, true)
		// An interval that a longer pattern shares is kept as it was last
		// spelled, which may be as the pattern that was removed spelled
		// it, so intervals are compared by what they are.
		if got, want := shapeWith(with.top, true), shapeWith(base.top, true); got != want {
			t.Fatalf("%+v: after adding and removing %v, the tree is\n%s\nnot\n%s", opts, pats[out], got, want)
		}

		// Removing every pattern, in any order, leaves the empty tree.
		for _, i := range rng.Perm(len(pats)) {
			if i != out {
				// Two spellings of one interval are one pattern, which
				// the first of them removes.
				_, held, _ := with.Get(pats[i])
				if mustRemove(t, with, pats[i]) != held {
					t.Fatalf("Remove(%v) expected %v", pats[i], held)
				}
				checkReach(t, with.top, true)
			}
		}
		if got := shape(with.top); got != shape[string](nil) {
			t.Fatalf("%+v: after removing every pattern, the tree is %s", opts, got)
		}
	}

	// Many cycles of add and remove leave nothing behind.
	r := newWith(t, Options{Gex: true, Interval: true})
	mustAdd(t, r, map[string]any{"keep": "1"}, "KEEP")
	before := shape(r.top)
	for i := 0; i < 1000; i++ {
		pat := map[string]any{"a": i, "c": fmt.Sprint(i), "b": fmt.Sprintf("x%d*", i), "n": fmt.Sprintf(">%d", i)}
		mustAdd(t, r, pat, "X")
		mustRemove(t, r, pat)
	}
	if got := shape(r.top); got != before {
		t.Errorf("add and remove cycles left %s, not %s", got, before)
	}
}

// Matches gives the entries of the patterns whose data Collect gives, the
// most specific first: by number of pairs, most first, and then in the
// order of Collect. The data of the first is what Find gives.
func TestMatchesLaw(t *testing.T) {
	rng := rand.New(rand.NewSource(7))
	queryVals := []any{"x", "y", "xy", "1", "2", "1.5", "10", "*", "?", "x*", "", "3",
		1, 2, 1.5, 10.0, 3, true, false, "true", nil, math.NaN(), []int{1}}
	matched := 0

	for round := 0; round < 3000; round++ {
		opts := randomOptions[rng.Intn(len(randomOptions))]
		r := newWith(t, opts)
		for i, pat := range randomPatterns(rng, rng.Intn(16), randomKeys, randomVals) {
			mustAdd(t, r, pat, fmt.Sprint("D", i))
		}

		for q := 0; q < 10; q++ {
			query := map[string]any{}
			for j, pairs := 0, rng.Intn(5); j < pairs; j++ {
				query[randomKeys[rng.Intn(len(randomKeys))]] = queryVals[rng.Intn(len(queryVals))]
			}

			collected := r.Collect(query)
			entries := r.Matches(query)
			where := fmt.Sprintf("%+v: query %v of\n%s", opts, query, r.String())

			got := make([]string, len(entries))
			for i, e := range entries {
				got[i] = e.Data
			}
			a, b := append([]string{}, collected...), append([]string{}, got...)
			sort.Strings(a)
			sort.Strings(b)
			if !reflect.DeepEqual(a, b) {
				t.Fatalf("Matches gave %v, Collect %v: %s", got, collected, where)
			}

			data, ok := r.Find(query)
			if ok != (len(entries) > 0) || (ok && entries[0].Data != data) {
				t.Fatalf("Matches gave %v, Find %q, %v: %s", got, data, ok, where)
			}
			if ok {
				matched++
			}

			place := map[string]int{}
			for i, d := range collected {
				place[d] = i
			}
			for i := 1; i < len(entries); i++ {
				x, y := entries[i-1], entries[i]
				if len(x.Pattern) < len(y.Pattern) ||
					(len(x.Pattern) == len(y.Pattern) && place[x.Data] > place[y.Data]) {
					t.Fatalf("Matches is out of order at %d: %v: %s", i, got, where)
				}
			}

			// Each entry's pattern is the pattern that holds its data.
			for _, e := range entries {
				if held, _, _ := r.Get(e.Pattern); held != e.Data {
					t.Fatalf("Matches gave the pattern %v for %q, which holds %q: %s", e.Pattern, e.Data, held, where)
				}
			}
		}
	}
	if matched < 5000 {
		t.Errorf("too few queries matched: %d", matched)
	}
}

// ListExact lists the patterns that have exactly the keys of the part: a
// value is had exactly, or is "*" for any value. An empty or nil part
// lists the empty pattern, if it holds data.
func TestListExact(t *testing.T) {
	r := newWith(t, Options{Gex: true, Interval: true})
	mustAdd(t, r, map[string]any{}, "ROOT")
	mustAdd(t, r, map[string]any{"a": "1"}, "A1")
	mustAdd(t, r, map[string]any{"a": "x*"}, "AGLOB")
	mustAdd(t, r, map[string]any{"a": "*"}, "ASTAR")
	mustAdd(t, r, map[string]any{"a": "1", "b": "2"}, "AB")
	mustAdd(t, r, map[string]any{"a": "[1,2]", "b": "*"}, "ARANGE-B")
	mustAdd(t, r, map[string]any{"b": "2"}, "B")
	mustAdd(t, r, map[string]any{"a": 1}, "ANUM")
	mustAdd(t, r, map[string]any{"a": true}, "ATRUE")

	exact := func(part map[string]any) string {
		got, err := r.ListExact(part)
		if err != nil {
			t.Fatalf("ListExact(%v): %v", part, err)
		}
		return datas(got)
	}
	for _, c := range []struct {
		part map[string]any
		want string
	}{
		{nil, "ROOT"},
		{map[string]any{}, "ROOT"},
		{map[string]any{"a": "1"}, "A1"},
		{map[string]any{"a": 1}, "ANUM"},
		{map[string]any{"a": uint16(1)}, "ANUM"},
		{map[string]any{"a": true}, "ATRUE"},
		{map[string]any{"a": "true"}, ""},
		{map[string]any{"a": "*"}, "ANUM,ATRUE,A1,AGLOB,ASTAR"},
		{map[string]any{"a": "x*"}, "AGLOB"},
		{map[string]any{"a": "xy"}, ""},
		{map[string]any{"a": "*", "b": "*"}, "AB,ARANGE-B"},
		{map[string]any{"a": "1..2", "b": "*"}, "ARANGE-B"},
		{map[string]any{"b": "*"}, "B"},
		{map[string]any{"c": "*"}, ""},
	} {
		if got := exact(c.part); got != c.want {
			t.Errorf("ListExact(%v) expected %q, got %q", c.part, c.want, got)
		}
	}

	empty := New[string]()
	mustAdd(t, empty, map[string]any{"a": "1"}, "A")
	if got, err := empty.ListExact(nil); len(got) != 0 || err != nil {
		t.Errorf("ListExact(nil) with no empty pattern gave %v, %v", got, err)
	}

	// Against List: the entries of List that have as many keys as the part.
	rng := rand.New(rand.NewSource(99))
	for round := 0; round < 1500; round++ {
		opts := randomOptions[rng.Intn(len(randomOptions))]
		r := newWith(t, opts)
		pats := randomPatterns(rng, 1+rng.Intn(14), randomKeys, randomVals)
		for i, pat := range pats {
			mustAdd(t, r, pat, fmt.Sprint("D", i))
		}
		for q := 0; q < 8; q++ {
			part := map[string]any{}
			for k, v := range pats[rng.Intn(len(pats))] {
				switch rng.Intn(3) {
				case 0:
					part[k] = "*"
				case 1:
					part[k] = v
				}
			}
			var want []Entry[string]
			for _, e := range mustList(t, r, part) {
				if len(e.Pattern) == len(part) {
					want = append(want, e)
				}
			}
			got, err := r.ListExact(part)
			if err != nil || !reflect.DeepEqual(got, want) {
				t.Fatalf("%+v: ListExact(%v) gave %v, %v, expected %v", opts, part, got, err, want)
			}
		}
	}
}

// String gives a line for each pattern in the order of List: the numbers
// ascending, then false and true, then the strings as text, so the number
// 9 comes before the number 10, and the string "10" before the string "9".
// A string that reads as a number or a boolean is written in quotes.
func TestStringOrder(t *testing.T) {
	r := New[string]()
	for _, v := range []any{10, "10", 9.0, "9", "b", uint8(100), true, "true", false, "*"} {
		mustAdd(t, r, map[string]any{"a": v}, fmt.Sprintf("A%T%v", v, v))
	}
	mustAdd(t, r, map[string]any{"a": 9, "b": "1"}, "A9B1")
	want := strings.Join([]string{
		"a=9 -> <Afloat649>",
		`a=9, b="1" -> <A9B1>`,
		"a=10 -> <Aint10>",
		"a=100 -> <Auint8100>",
		"a=false -> <Aboolfalse>",
		"a=true -> <Abooltrue>",
		`a="10" -> <Astring10>`,
		`a="9" -> <Astring9>`,
		"a=b -> <Astringb>",
		`a="true" -> <Astringtrue>`,
		"a=* -> <Astring*>",
	}, "\n")
	if got := r.String(); got != want {
		t.Errorf("String expected\n%s\ngot\n%s", want, got)
	}

	rng := rand.New(rand.NewSource(5))
	for round := 0; round < 1000; round++ {
		opts := randomOptions[rng.Intn(len(randomOptions))]
		r := newWith(t, opts)
		for i, pat := range randomPatterns(rng, rng.Intn(14), randomKeys, randomVals) {
			mustAdd(t, r, pat, fmt.Sprint("D", i))
		}
		var lines []string
		if s := r.String(); s != "" {
			lines = strings.Split(s, "\n")
		}
		entries := mustList(t, r, nil)
		if len(lines) != len(entries) {
			t.Fatalf("String has %d lines for %d patterns", len(lines), len(entries))
		}
		for i, e := range entries {
			if !strings.HasSuffix(lines[i], " -> <"+e.Data+">") {
				t.Fatalf("line %d of String is %q, for %v", i, lines[i], e)
			}
			for k, v := range e.Pattern {
				val, ok := valueOf(v)
				if !ok {
					t.Fatalf("List gave %v, which is not a value", e)
				}
				if !strings.Contains(lines[i], k+"="+val.text()) && !strings.Contains(lines[i], k+"~"+val.s) {
					t.Fatalf("line %d of String is %q, for %v", i, lines[i], e)
				}
			}
		}
	}
}

// No exported function or method panics, whatever it is given.
func TestNoPanics(t *testing.T) {
	type named string
	odd := []any{
		"", "*", "**", "?", "*?", "\xff", "\xff*", "a\x00b", "[", "]", "[1,", "(1,2", ">", "<=",
		"..", "1..", "..2", "=", "==", "&&", "||", ">1||", "[1,2]", "[2,1]", "<0||>9", "1e999",
		"-0", "NaN", "Infinity", "0x10", ">1e308&<-1e308", "[1e-400,1]", "1.0", " ", "\t",
		"é*", "*\U0001F600", strings.Repeat("*?", 200), strings.Repeat("[", 50), "(,)",
		nil, 0, -0.0, 1, 1.5, true, false, math.NaN(), math.Inf(1), math.Inf(-1),
		float32(math.Inf(-1)), math.MaxFloat64, math.SmallestNonzeroFloat64,
		int64(math.MaxInt64), int64(math.MinInt64), uint64(math.MaxUint64), int64(1<<53 + 1),
		uint(math.MaxUint), int(math.MinInt), json.Number("1"), named("x"), []string{"a"},
		map[string]any{}, struct{}{}, new(string), complex(1, 0), uintptr(1),
	}
	keys := []string{"a", "b", "", "\xff", "*", "constructor", "__proto__"}

	rng := rand.New(rand.NewSource(1))
	randomMap := func() map[string]any {
		switch rng.Intn(10) {
		case 0:
			return nil
		case 1:
			return map[string]any{}
		}
		m := map[string]any{}
		for n := 1 + rng.Intn(3); n > 0; n-- {
			m[keys[rng.Intn(len(keys))]] = odd[rng.Intn(len(odd))]
		}
		return m
	}

	call := func(name string, fn func()) {
		defer func() {
			if p := recover(); p != nil {
				t.Fatalf("%s panicked: %v", name, p)
			}
		}()
		fn()
	}

	optionSets := []Options{
		{},
		{Gex: true, Interval: true},
		{GexKeys: []string{"a", "\xff"}, IntervalKeys: []string{"a", "*"}, Order: []string{"b", "*"}},
		{Order: []string{""}},
		{GexKeys: []string{"a", "a"}},
	}

	var none *Router[string]
	var zero Router[string]
	routers := []*Router[string]{none, &zero}
	for _, opts := range optionSets {
		call("NewWith", func() {
			r, err := NewWith[string](opts)
			if err == nil {
				routers = append(routers, r)
			}
		})
	}
	call("New", func() { routers = append(routers, New[string]()) })

	for round := 0; round < 4000; round++ {
		r := routers[rng.Intn(len(routers))]
		m := randomMap()
		call("Add", func() { _ = r.Add(m, "D") })
		call("Find", func() { r.Find(m) })
		call("FindExact", func() { r.FindExact(m) })
		call("Collect", func() { r.Collect(m) })
		call("CollectExact", func() { r.CollectExact(m) })
		call("Matches", func() { r.Matches(m) })
		call("Get", func() { _, _, _ = r.Get(m) })
		call("List", func() { _, _ = r.List(m) })
		call("ListExact", func() { _, _ = r.ListExact(m) })
		call("String", func() { _ = r.String() })
		call("MarshalJSON", func() { _, _ = r.MarshalJSON() })
		if rng.Intn(4) == 0 {
			call("Remove", func() { _, _ = r.Remove(m) })
		}
		if rng.Intn(50) == 0 {
			text := []string{"", "null", "[", "[null]", "{}", `[{"pattern":{"a":"[1,"},"data":"x"}]`, `[{"pattern":{"ÿ":"*"},"data":"y"}]`,
				`[{"pattern":{"a":1e400},"data":"x"}]`, `[{"pattern":{"a":-0},"data":"x"}]`, `[{"pattern":{"a":[]},"data":"x"}]`,
				`[{"pattern":{"a":true,"b":1.5},"data":"x"}]`, `[{"pattern":{"a":{}},"data":"x"}]`}
			call("UnmarshalJSON", func() { _ = r.UnmarshalJSON([]byte(text[rng.Intn(len(text))])) })
		}
	}

	// Data that cannot be written as JSON, and a router of any type.
	call("MarshalJSON of a func", func() {
		f := New[func()]()
		_ = f.Add(map[string]any{"a": "1"}, nil)
		_, _ = json.Marshal(f)
		_ = f.String()
	})
	call("UnmarshalJSON of a func", func() {
		_ = New[func()]().UnmarshalJSON([]byte(`[{"pattern":{},"data":1}]`))
	})
}

// panicky is data whose own methods panic.
type panicky string

func (panicky) String() string                { panic("String panics") }
func (panicky) MarshalJSON() ([]byte, error)  { panic("MarshalJSON panics") }
func (*panicky) UnmarshalJSON(b []byte) error { panic("UnmarshalJSON panics") }

// A panic in the caller's own code is the caller's: one in the MarshalJSON
// or UnmarshalJSON of the data comes through, and the router is as it was.
// String writes one in the String method of the data, as fmt.Sprint does.
func TestCallersPanic(t *testing.T) {
	r := New[panicky]()
	mustAdd(t, r, map[string]any{"a": 1}, "A")
	mustAdd(t, r, map[string]any{"a": 1, "b": 2}, "AB")
	before := shape(r.top)
	entries, _ := r.List(nil)

	caught := func(name string, fn func()) (got any) {
		t.Helper()
		defer func() { got = recover() }()
		fn()
		t.Errorf("%s did not panic", name)
		return nil
	}
	unchanged := func(name string) {
		t.Helper()
		if got := shape(r.top); got != before {
			t.Errorf("after %s panicked, the tree is\n%s\nnot\n%s", name, got, before)
		}
		if got, _ := r.List(nil); !reflect.DeepEqual(got, entries) {
			t.Errorf("after %s panicked, List gives %v, not %v", name, got, entries)
		}
	}

	if got := caught("MarshalJSON", func() { _, _ = r.MarshalJSON() }); got != "MarshalJSON panics" {
		t.Errorf("MarshalJSON panicked with %v", got)
	}
	unchanged("MarshalJSON")

	if got := caught("json.Marshal", func() { _, _ = json.Marshal(r) }); got != "MarshalJSON panics" {
		t.Errorf("json.Marshal panicked with %v", got)
	}
	unchanged("json.Marshal")

	text := []byte(`[{"pattern":{"c":3},"data":"C"}]`)
	if got := caught("UnmarshalJSON", func() { _ = r.UnmarshalJSON(text) }); got != "UnmarshalJSON panics" {
		t.Errorf("UnmarshalJSON panicked with %v", got)
	}
	unchanged("UnmarshalJSON")

	if got := caught("json.Unmarshal", func() { _ = json.Unmarshal(text, r) }); got != "UnmarshalJSON panics" {
		t.Errorf("json.Unmarshal panicked with %v", got)
	}
	unchanged("json.Unmarshal")

	if got := r.String(); !strings.Contains(got, "a=1 -> <%!v(PANIC=String method: String panics)>") {
		t.Errorf("String gave %q", got)
	}
	unchanged("String")
}
