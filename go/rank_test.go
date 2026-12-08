package patrun

import (
	"encoding/json"
	"fmt"
	"math"
	"math/rand"
	"sort"
	"strings"
	"testing"

	gex "github.com/rjrodger/gex/go"
)

// How the values of the matchers rank for one key: the narrower of two
// globs, or of two intervals, comes first, every glob comes before every
// interval, and nothing depends on the order of adding. Shared cases for
// both ports are in data/rank.tsv; these go through every small glob and
// interval.

// words returns every word of up to max letters.
func words(alphabet []string, max int) []string {
	out := []string{""}
	level := []string{""}
	for n := 1; n <= max; n++ {
		var next []string
		for _, w := range level {
			for _, c := range alphabet {
				next = append(next, w+c)
			}
		}
		out = append(out, next...)
		level = next
	}
	return out
}

// smallIntervals returns small intervals of every form, over three numbers.
func smallIntervals() []string {
	nums := []string{"0", "1", "2"}
	ops := []string{"=", "<", "<=", ">", ">="}
	seen := map[string]bool{}
	var out []string
	add := func(text string) {
		if !seen[text] {
			seen[text] = true
			out = append(out, text)
		}
	}
	for _, a := range nums {
		for _, o := range ops {
			add(o + a)
		}
		for _, b := range nums {
			add("[" + a + "," + b + "]")
			add("(" + a + "," + b + ")")
			add("[" + a + "," + b + ")")
			add("(" + a + "," + b + "]")
			add(a + ".." + b)
			for _, o := range ops {
				for _, q := range ops {
					add(o + a + "&" + q + b)
					add(o + a + "||" + q + b)
				}
			}
		}
	}
	return out
}

// Numbers at, between and beyond the ends that the intervals have.
var probes = []string{"-1000000", "-1", "-0.5", "0", "0.25", "0.5", "0.75", "1", "1.25", "1.5", "1.75", "2", "2.5", "3", "1000000"}

func TestGlobCounts(t *testing.T) {
	// What places a glob: its fixed characters, its ?s and its *s. ** is a
	// star itself and *? a question mark itself, read from the left.
	cases := []struct {
		glob              string
		fixed, ones, runs int
	}{
		{"abc", 3, 0, 0},
		{"a*", 1, 0, 1},
		{"a?", 1, 1, 0},
		{"*a*", 1, 0, 2},
		{"a?c*", 2, 1, 1},
		{"**", 1, 0, 0},
		{"*?", 1, 0, 0},
		{"***", 1, 0, 1},
		{"**?", 1, 1, 0},
		{"*?*", 1, 0, 1},
		{"?*?", 1, 1, 0},
		{"****", 2, 0, 0},
		{"?", 0, 1, 0},
		// A character of more than one byte is one character.
		{"\U0001F600*", 1, 0, 1},
		{"é�?", 2, 1, 0},
	}
	for _, c := range cases {
		got := globRank(c.glob)
		if -got[0] != c.fixed || -got[1] != c.ones || got[2] != c.runs {
			t.Errorf("globRank(%q): expected %v fixed, %v ?s, %v *s, got %v", c.glob, c.fixed, c.ones, c.runs, got)
		}
	}

	// The counts are what gex does: a glob takes no value shorter than its
	// fixed characters and ?s together.
	all := words([]string{"a", "b", "*", "?"}, 4)
	for _, glob := range all {
		if !strings.ContainsAny(glob, "*?") {
			continue
		}
		g := gex.New(glob)
		for _, val := range all {
			if g.Match(val) {
				rank := globRank(glob)
				if len(val) != -rank[0]-rank[1] {
					t.Errorf("%q: the shortest value it takes is %q, but it counts %v", glob, val, rank)
				}
				break
			}
		}
	}
}

func TestNarrowerGlobFirst(t *testing.T) {
	// Every glob of up to four characters over a, b, * and ?, against every
	// value of up to six. Where one glob takes only values that the other
	// takes too, it comes first.
	alphabet := []string{"a", "b", "*", "?"}
	values := words(alphabet, 6)

	type item struct {
		glob  string
		mv    matchValue
		takes []bool
	}
	var globs []item
	for _, glob := range words(alphabet, 4) {
		if !strings.ContainsAny(glob, "*?") || glob == "*" {
			continue
		}
		mv, ok := makeGlob(glob)
		if !ok {
			t.Fatalf("%q is not a glob", glob)
		}
		takes := make([]bool, len(values))
		for i, val := range values {
			takes[i] = mv.match(stringValue(val))
		}
		globs = append(globs, item{glob, mv, takes})
	}

	if len(globs) != 309 {
		t.Fatalf("expected 309 globs, got %d", len(globs))
	}

	nested := 0
	for i := range globs {
		for j := i + 1; j < len(globs); j++ {
			a, b := globs[i], globs[j]

			// Any two come one way or the other.
			ab, ba := mvLess(a.mv, b.mv), mvLess(b.mv, a.mv)
			if ab == ba {
				t.Fatalf("%q and %q do not come one way or the other", a.glob, b.glob)
			}

			ainb, bina := true, true
			for k := range values {
				if a.takes[k] && !b.takes[k] {
					ainb = false
				}
				if b.takes[k] && !a.takes[k] {
					bina = false
				}
			}

			// No two of these globs take the same values.
			if ainb && bina {
				t.Fatalf("%q and %q take the same values", a.glob, b.glob)
			}

			if ainb || bina {
				nested++
				if (ainb && !ab) || (bina && !ba) {
					t.Errorf("of %q and %q the broader comes first", a.glob, b.glob)
				}
			}
		}
	}

	if nested != 4958 {
		t.Errorf("expected 4958 pairs with one glob inside the other, got %d", nested)
	}
}

func TestNarrowerIntervalFirst(t *testing.T) {
	// Every small interval. Where one takes only numbers that the other
	// takes too, it comes first.
	type item struct {
		text  string
		mv    *intervalMatchValue
		takes []bool
		some  bool
	}
	var items []item
	for _, text := range smallIntervals() {
		mv, ok := makeInterval(text)
		if !ok {
			continue
		}

		takes := make([]bool, len(probes))
		some := false
		pieces := intervalPieces(mv.meta)
		for i, probe := range probes {
			n, _ := decimal(probe)
			takes[i] = mv.match(numberValue(n))
			some = some || takes[i]

			// The pieces say what the interval takes, and a string of
			// digits is never taken.
			if mv.match(stringValue(probe)) {
				t.Errorf("%s takes the string %q", text, probe)
			}
			inside := false
			for _, p := range pieces {
				if (p.lo < n || (p.lo == n && p.loin)) && (n < p.hi || (p.hi == n && p.hiin)) {
					inside = true
				}
			}
			if inside != takes[i] {
				t.Errorf("%s at %s: its pieces %v say %v, and it takes it: %v", text, probe, pieces, inside, takes[i])
			}
		}
		items = append(items, item{text, mv, takes, some})
	}

	if len(items) != 510 {
		t.Fatalf("expected 510 intervals, got %d", len(items))
	}

	nested, sameNumbers, samePattern := 0, 0, 0
	for i := range items {
		for j := i + 1; j < len(items); j++ {
			a, b := items[i], items[j]

			// Any two come one way or the other, unless they are one
			// pattern: the same tests on the same numbers, however written.
			ab, ba := mvLess(a.mv, b.mv), mvLess(b.mv, a.mv)
			same := a.mv.same(b.mv)
			if (ab == ba) != same || (ab && ba) {
				t.Fatalf("%s and %s: before %v, after %v, the same pattern %v", a.text, b.text, ab, ba, same)
			}

			ainb, bina := true, true
			for k := range probes {
				if a.takes[k] && !b.takes[k] {
					ainb = false
				}
				if b.takes[k] && !a.takes[k] {
					bina = false
				}
			}

			if ainb && bina {
				sameNumbers++
				if same {
					samePattern++
				}
				continue
			}

			// An interval that takes no number never matches, so where it
			// comes makes no difference.
			if !a.some || !b.some {
				continue
			}

			if ainb || bina {
				nested++
				if (ainb && !ab) || (bina && !ba) {
					t.Errorf("of %s and %s the broader comes first", a.text, b.text)
				}
			}
		}
	}

	// The TypeScript port's test finds the same three numbers.
	if nested != 44671 || sameNumbers != 7705 || samePattern != 462 {
		t.Errorf("expected 44671 pairs with one inside the other, 7705 with the same numbers and 462 of those one pattern, got %d, %d and %d",
			nested, sameNumbers, samePattern)
	}
}

func TestMatcherKindsInOrder(t *testing.T) {
	// Every glob comes before every interval, whatever each takes. The
	// intervals are listed in order: two ends, one way for ever, a gap,
	// every number.
	var globs, ivs []matchValue
	for _, text := range []string{"a*", "?", "1*", "*.*", "??"} {
		mv, _ := makeGlob(text)
		globs = append(globs, mv)
	}
	for _, text := range []string{"=1", "[0,1]", ">5", "<0||>9", "<5||>1"} {
		mv, _ := makeInterval(text)
		ivs = append(ivs, mv)
	}
	for _, glob := range globs {
		for _, iv := range ivs {
			if !mvLess(glob, iv) || mvLess(iv, glob) {
				t.Errorf("the glob %s does not come before the interval %s", glob.fix(), iv.fix())
			}
		}
	}
	for i := 1; i < len(ivs); i++ {
		if !mvLess(ivs[i-1], ivs[i]) {
			t.Errorf("%s does not come before %s", ivs[i-1].fix(), ivs[i].fix())
		}
	}

	// What places each: its kind, and what measures it within its kind, as
	// the TypeScript port gives them.
	places := []struct {
		text string
		want intervalPlace
	}{
		{"[10,20]", intervalPlace{kind: 0, lo: 10, hi: 20, ends: 2}},
		{"(10,20)", intervalPlace{kind: 0, lo: 10, hi: 20, ends: 0}},
		{"=15", intervalPlace{kind: 0, ends: 1}},
		{"=1||=2", intervalPlace{kind: 0, ends: 2}},
		{">10", intervalPlace{kind: 1, way: 0, start: -10, ends: 0}},
		{">=10", intervalPlace{kind: 1, way: 0, start: -10, ends: 1}},
		{"<10", intervalPlace{kind: 1, way: 1, start: 10, ends: 0}},
		{"<10||>20", intervalPlace{kind: 2, lo: 10, hi: 20, ends: 0}},
		{"<=10||>20", intervalPlace{kind: 2, lo: 10, hi: 20, ends: 1}},
		{"<10||>5", intervalPlace{kind: 3}},
		{"<10||>=10", intervalPlace{kind: 3}},
		// No number at all.
		{">20&<10", intervalPlace{kind: 0}},
	}
	for _, c := range places {
		mv, ok := makeInterval(c.text)
		if !ok {
			t.Fatalf("%s is not an interval", c.text)
		}
		if got := placeOf(mv.meta); got != c.want {
			t.Errorf("placeOf(%s): expected %+v, got %+v", c.text, c.want, got)
		}
	}
}

// The length of an interval is one end less the other, and that is not
// always a number that a float64 can hold. The lengths of [0,1] and
// [1e-17,1] round to the same number, and those of intervals with very large
// ends round to infinity. The narrower still comes first: such lengths are
// compared exactly.
func TestIntervalLengthsThatRoundTheSame(t *testing.T) {
	cases := []struct {
		broad, narrow string
		probe         float64
	}{
		{"[0,1]", "[1e-17,1]", 0.5},
		// ... though it takes more of its ends.
		{"(0,1]", "[1e-17,1]", 0.5},
		// Lengths too large to hold.
		{"[-1.5e308,1.5e308]", "[-1e308,1e308]", 0},
		// With a gap, the longer gap is the narrower set.
		{"<-1e17||>1", "<-1e17||>2", 5},
		// Lengths that are the same exactly still fall to the ends taken.
		{"[1e17,2e17]", "(1e17,2e17)", 1.5e17},
	}
	for _, c := range cases {
		for _, order := range [][2]string{{c.broad, c.narrow}, {c.narrow, c.broad}} {
			pm := newWith(t, Options{Interval: true})
			mustAdd(t, pm, map[string]any{"x": order[0]}, order[0])
			mustAdd(t, pm, map[string]any{"x": order[1]}, order[1])
			got := strings.Join(pm.Collect(map[string]any{"x": c.probe}), " then ")
			if got != c.narrow+" then "+c.broad {
				t.Errorf("added %s and %s: expected %s then %s, got %s", order[0], order[1], c.narrow, c.broad, got)
			}
		}
	}

	// Every interval of these forms over numbers that are far apart, very
	// close together, very large and very small. Where one takes only
	// numbers that the other takes too, it comes first. Which is inside
	// which is worked out from their ends, with no sums at all.
	numbers := []string{
		"-1.5e308", "-1e308", "-1e17", "-1", "-1e-17", "-5e-324", "0", "5e-324",
		"1e-300", "1e-17", "0.1", "0.3", "1", "1.0000000000000002", "2", "1e17",
		"100000000000000016", "1e308", "1.5e308",
	}
	var texts []string
	for ai, a := range numbers {
		texts = append(texts, ">"+a, ">="+a, "<"+a, "<="+a, "="+a)
		for _, b := range numbers[ai+1:] {
			texts = append(texts, "["+a+","+b+"]", "("+a+","+b+")", "["+a+","+b+")",
				"("+a+","+b+"]", "<"+a+"||>"+b, "<="+a+"||>="+b)
		}
	}

	// Whether every number of one set of pieces is in another.
	inside := func(as, bs []piece) bool {
		for _, a := range as {
			found := false
			for _, b := range bs {
				if (b.lo < a.lo || (b.lo == a.lo && (b.loin || !a.loin))) &&
					(a.hi < b.hi || (a.hi == b.hi && (b.hiin || !a.hiin))) {
					found = true
				}
			}
			if !found {
				return false
			}
		}
		return true
	}

	type item struct {
		text   string
		mv     *intervalMatchValue
		pieces []piece
	}
	var items []item
	for _, text := range texts {
		mv, ok := makeInterval(text)
		if !ok {
			t.Fatalf("%s is not an interval", text)
		}
		items = append(items, item{text, mv, intervalPieces(mv.meta)})
	}

	nested := 0
	for i := range items {
		for j := i + 1; j < len(items); j++ {
			a, b := items[i], items[j]
			ab, ba := mvLess(a.mv, b.mv), mvLess(b.mv, a.mv)
			if ab == ba {
				t.Fatalf("%s and %s do not come one way or the other", a.text, b.text)
			}

			ainb, bina := inside(a.pieces, b.pieces), inside(b.pieces, a.pieces)
			if ainb != bina {
				nested++
				if (ainb && !ab) || (bina && !ba) {
					t.Fatalf("of %s and %s the broader comes first", a.text, b.text)
				}
			}
		}
	}

	// The TypeScript port's test finds the same two numbers.
	if len(items) != 1121 || nested != 218500 {
		t.Errorf("expected 1121 intervals and 218500 pairs with one inside the other, got %d and %d", len(items), nested)
	}
}

func TestMatchersAnyOrderOfAdding(t *testing.T) {
	// No two of these are one pattern. Two spellings of one interval would
	// be, and then the later add holds the data.
	values := []string{
		"a*", "ab*", "*a", "*a*", "a?", "??", "?", "a*b", "**", "*?", "ab",
		"a", "*", "=1", "[1,1]", ">0", ">=0", "<5", "[0,2]", "(0,2)", "0..3",
		"<0||>1", "<1||>0", "1", "1.5", ">1e0", "1*", "?.5",
	}
	queries := []any{"a", "ab", "abc", "ba", "b", "1", "1.5", "2", "0", "-1", "*", "?", "", "10", "2.5",
		1, 1.5, 2, 0, -1, 10, 2.5, true}

	answers := func(pm *Router[string]) string {
		var b strings.Builder
		text, _ := json.Marshal(pm)
		b.WriteString(pm.String() + "\n" + string(text) + "\n" + shape(pm.top) + "\n")
		for _, e := range mustList(t, pm, nil) {
			fmt.Fprintf(&b, "%#v,%#v=%s;", e.Pattern["a"], e.Pattern["b"], e.Data)
		}
		for _, val := range queries {
			b.WriteString(found(pm, map[string]any{"a": val}))
			b.WriteString("|" + datas(pm.Matches(map[string]any{"a": val, "b": "1"})))
			b.WriteString("|" + strings.Join(pm.Collect(map[string]any{"a": val}), ",") +
				"|" + strings.Join(pm.Collect(map[string]any{"a": val, "b": "1"}), ",") +
				"|" + strings.Join(pm.CollectExact(map[string]any{"a": val, "b": "1"}), ",") + "\n")
		}
		return b.String()
	}

	rng := rand.New(rand.NewSource(20261202))

	for _, opts := range []Options{{Gex: true}, {Interval: true}, {Gex: true, Interval: true}} {
		var first string

		for run := 0; run < 12; run++ {
			pm := newWith(t, opts)
			for _, i := range rng.Perm(len(values)) {
				mustAdd(t, pm, map[string]any{"a": values[i]}, "A:"+values[i])
				mustAdd(t, pm, map[string]any{"a": values[i], "b": "1"}, "AB:"+values[i])
			}

			// Removing and adding again changes nothing either.
			for _, i := range rng.Perm(len(values))[:6] {
				if !mustRemove(t, pm, map[string]any{"a": values[i]}) {
					t.Errorf("Remove(a=%s) expected true", values[i])
				}
				mustAdd(t, pm, map[string]any{"a": values[i]}, "A:"+values[i])
			}

			got := answers(pm)
			if run == 0 {
				first = got
			} else if got != first {
				t.Errorf("%+v: another order of adding gave other answers:\n%s\nexpected\n%s", opts, got, first)
			}

			// The matchers' values of the key are in order.
			ga := pm.top.g
			if !sort.SliceIsSorted(ga, func(i, j int) bool { return mvLess(ga[i].mv, ga[j].mv) }) {
				t.Errorf("%+v: the matchers' values are not in order", opts)
			}
		}
	}
}

func TestListWithMatchers(t *testing.T) {
	// List gives every pattern that holds data, those with a glob or an
	// interval among them. Before, it left them out.
	pm := newWith(t, Options{Gex: true, Interval: true})
	mustAdd(t, pm, map[string]any{"a": "*"}, "STAR")
	mustAdd(t, pm, map[string]any{"a": ">5"}, "OVER")
	mustAdd(t, pm, map[string]any{"a": "x*", "b": "1"}, "GLOB-B")
	mustAdd(t, pm, map[string]any{"a": "x"}, "X")
	mustAdd(t, pm, map[string]any{"a": "x*"}, "GLOB")
	mustAdd(t, pm, map[string]any{"a": "[1,5]"}, "RANGE")
	mustAdd(t, pm, map[string]any{"a": "10"}, "TEXT10")
	mustAdd(t, pm, map[string]any{"a": 10}, "TEN")
	mustAdd(t, pm, map[string]any{"b": "1"}, "B")

	listed := func(part map[string]any) string {
		var out []string
		for _, e := range mustList(t, pm, part) {
			entry := fmt.Sprintf("%s:a=%v", e.Data, e.Pattern["a"])
			if b, has := e.Pattern["b"]; has {
				entry += fmt.Sprintf(",b=%v", b)
			}
			out = append(out, entry)
		}
		return strings.Join(out, " ")
	}

	cases := []struct {
		part map[string]any
		want string
	}{
		// For one key: the exact values, numbers first and then strings,
		// then the globs, then the intervals, then the star.
		{nil, "TEN:a=10 TEXT10:a=10 X:a=x GLOB:a=x* GLOB-B:a=x*,b=1 RANGE:a=[1,5] OVER:a=>5 STAR:a=* B:a=<nil>,b=1"},

		// A value of the partial pattern asks for that glob or interval
		// itself. It is never a test of other values.
		{map[string]any{"a": "x*"}, "GLOB:a=x* GLOB-B:a=x*,b=1"},
		{map[string]any{"a": "x"}, "X:a=x"},
		{map[string]any{"a": "xy"}, ""},
		{map[string]any{"a": "?"}, ""},
		{map[string]any{"a": ">5"}, "OVER:a=>5"},
		{map[string]any{"a": ">6"}, ""},
		{map[string]any{"a": "7"}, ""},
		{map[string]any{"a": 7}, ""},

		// A value is asked for in its type.
		{map[string]any{"a": 10}, "TEN:a=10"},
		{map[string]any{"a": int8(10)}, "TEN:a=10"},
		{map[string]any{"a": "10"}, "TEXT10:a=10"},

		// An interval is asked for by any of its spellings.
		{map[string]any{"a": "1..5"}, "RANGE:a=[1,5]"},
		{map[string]any{"a": ">=1&<=5"}, "RANGE:a=[1,5]"},
		{map[string]any{"a": "[1,5)"}, ""},

		// The star asks only that a pattern has the key.
		{map[string]any{"a": "*"}, "TEN:a=10 TEXT10:a=10 X:a=x GLOB:a=x* GLOB-B:a=x*,b=1 RANGE:a=[1,5] OVER:a=>5 STAR:a=*"},
		{map[string]any{"a": "*", "b": "1"}, "GLOB-B:a=x*,b=1"},
	}
	for _, c := range cases {
		if got := listed(c.part); got != c.want {
			t.Errorf("List(%v) expected %q, got %q", c.part, c.want, got)
		}
	}

	// A pattern left holding nothing is not listed, and what it leads to
	// still is.
	mustRemove(t, pm, map[string]any{"a": "x*"})
	if got := listed(map[string]any{"a": "x*"}); got != "GLOB-B:a=x*,b=1" {
		t.Errorf("List after Remove expected the longer pattern alone, got %q", got)
	}

	// What List gives can be added to another router, which then lists
	// the same.
	other := newWith(t, Options{Gex: true, Interval: true})
	for _, e := range mustList(t, pm, nil) {
		mustAdd(t, other, e.Pattern, e.Data)
	}
	if other.String() != pm.String() {
		t.Errorf("a router made from List expected\n%s\ngot\n%s", pm.String(), other.String())
	}

	// With no matcher on, the same texts are exact values.
	plain := New[string]()
	mustAdd(t, plain, map[string]any{"a": "x*"}, "TEXT")
	mustAdd(t, plain, map[string]any{"a": ">5"}, "MORE-TEXT")
	mustAdd(t, plain, map[string]any{"a": "x"}, "X")
	if got := datas(mustList(t, plain, nil)); got != "MORE-TEXT,X,TEXT" {
		t.Errorf("List with no matcher expected MORE-TEXT,X,TEXT, got %q", got)
	}
}

func TestIntervalSpellings(t *testing.T) {
	// One interval written in two ways is one pattern. It holds the data
	// of the latest add, and is shown as it was last written.
	pm := newWith(t, Options{Interval: true})
	mustAdd(t, pm, map[string]any{"n": "[0,1]"}, "FIRST")
	if got := pm.String(); got != "n~[0,1] -> <FIRST>" {
		t.Errorf("expected the interval as written, got %q", got)
	}

	mustAdd(t, pm, map[string]any{"n": ">=0&<=1"}, "SECOND")
	if got := pm.String(); got != "n~>=0&<=1 -> <SECOND>" {
		t.Errorf("expected the interval as last written, got %q", got)
	}
	if len(pm.top.g) != 1 {
		t.Errorf("expected one interval, got %d", len(pm.top.g))
	}

	// Removing it by another spelling finds it, and with a longer pattern
	// still there, the interval stays as it was written.
	mustAdd(t, pm, map[string]any{"n": ">=0&<=1", "z": 1}, "LONGER")
	if !mustRemove(t, pm, map[string]any{"n": "0..1"}) {
		t.Errorf("Remove by another spelling expected true")
	}
	if _, ok := pm.Find(map[string]any{"n": 0.5}); ok {
		t.Errorf("the interval still holds data after Remove")
	}
	if got := pm.top.g[0].mv.fix(); got != ">=0&<=1" {
		t.Errorf("Remove changed the spelling to %q", got)
	}

	// Its place does not depend on how it is written. These have the same
	// length, 10, and the same ends taken, so they come by their numbers,
	// [0,10] first, whichever spelling each has.
	for _, pair := range [][2]string{
		{"[0,10]", "[5,15]"},
		{"0..10", "5..15"},
		{">=0&<=10", "[5,15]"},
		{"<=10&>=0", ">=5,<=15"},
		{"[ 0 , 1e1 ]", "[5.0,15.0]"},
	} {
		for _, order := range [][2]string{{pair[0], pair[1]}, {pair[1], pair[0]}} {
			two := newWith(t, Options{Interval: true})
			mustAdd(t, two, map[string]any{"n": order[0]}, order[0])
			mustAdd(t, two, map[string]any{"n": order[1]}, order[1])
			if got := strings.Join(two.Collect(map[string]any{"n": 7}), " then "); got != pair[0]+" then "+pair[1] {
				t.Errorf("expected %s then %s, got %s", pair[0], pair[1], got)
			}
		}
	}
}

func TestDecimal(t *testing.T) {
	// A number is the whole of a text that is a decimal number.
	numbers := map[string]float64{
		"50": 50, "+50": 50, "-50": -50, "50.": 50, ".5e2": 50, "5e1": 50, "5E+1": 50,
		"050": 50, "007": 7, "50.000": 50, "1e21": 1e21, "0": 0, "-0": 0, "1e-999": 0,
		"1.7976931348623157e308": math.MaxFloat64, "0.1": 0.1, "2.5E0": 2.5,
	}
	for text, want := range numbers {
		if got, ok := decimal(text); !ok || got != want {
			t.Errorf("decimal(%q) expected %v, got %v, %v", text, want, got, ok)
		}
	}

	// Nothing else is one, though strconv.ParseFloat takes some of these.
	for _, text := range []string{
		"50; drop table x", " 50", "50 ", "5e1x", "50px", "0x200", "0x1p6", "1_000",
		"Infinity", "+Infinity", "-Infinity", "inf", "Inf", "NaN", "nan", "", ".", "+", "-",
		"e5", "5,0", "1e999", "-1e999", "5 0", "٥٠", "5e", "5e+", "--50", "0b110010", "1.2.3",
	} {
		if got, ok := decimal(text); ok {
			t.Errorf("decimal(%q) expected no number, got %v", text, got)
		}
	}
}
