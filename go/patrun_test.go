package patrun

import (
	"bufio"
	"encoding/json"
	"fmt"
	"math/rand"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"

	gex "github.com/rjrodger/gex/go"
)

type tsvOp struct {
	op    string
	pat   map[string]string
	data  string
	extra string
	line  int
}

type tsvSection struct {
	opts Options
	ops  []tsvOp
}

func parseTSV(filepath string) ([]tsvOp, error) {
	f, err := os.Open(filepath)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	var ops []tsvOp
	scanner := bufio.NewScanner(f)
	lineNum := 0

	for scanner.Scan() {
		lineNum++
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}

		parts := strings.Split(line, "\t")
		op := parts[0]

		patStr := "{}"
		if len(parts) > 1 {
			patStr = parts[1]
		}

		data := ""
		if len(parts) > 2 {
			data = parts[2]
		}

		extra := ""
		if len(parts) > 3 {
			extra = parts[3]
		}

		var pat map[string]string
		if err := json.Unmarshal([]byte(patStr), &pat); err != nil {
			pat = map[string]string{}
		}

		ops = append(ops, tsvOp{
			op:    op,
			pat:   pat,
			data:  data,
			extra: extra,
			line:  lineNum,
		})
	}

	return ops, scanner.Err()
}

func groupSections(ops []tsvOp) []tsvSection {
	var sections []tsvSection
	current := tsvSection{}

	for _, op := range ops {
		if op.op == "clear" {
			if len(current.ops) > 0 {
				sections = append(sections, current)
			}
			var opts Options
			if op.extra != "" {
				var raw struct {
					Gex      bool     `json:"gex"`
					Interval bool     `json:"interval"`
					Order    []string `json:"order"`
				}
				if err := json.Unmarshal([]byte(op.extra), &raw); err == nil {
					opts.Gex = raw.Gex
					opts.Interval = raw.Interval
					opts.Order = raw.Order
				}
			}
			current = tsvSection{opts: opts}
		} else {
			current.ops = append(current.ops, op)
		}
	}

	if len(current.ops) > 0 {
		sections = append(sections, current)
	}

	return sections
}

func hasAssertions(ops []tsvOp) bool {
	for _, op := range ops {
		switch op.op {
		case "find", "findexact", "collect", "collectexact", "list", "get":
			return true
		}
	}
	return false
}

func runTSVFile(t *testing.T, fpath string) {
	ops, err := parseTSV(fpath)
	if err != nil {
		t.Fatalf("Failed to parse %s: %v", fpath, err)
	}

	sections := groupSections(ops)

	for si, section := range sections {
		if !hasAssertions(section.ops) {
			continue
		}

		t.Run(fmt.Sprintf("section_%d", si+1), func(t *testing.T) {
			pr := New(section.opts)

			for _, op := range section.ops {
				switch op.op {
				case "add":
					var data *string
					if op.data == "null" {
						data = nil
					} else {
						d := op.data
						data = &d
					}
					pr.Add(op.pat, data)

				case "refuse":
					// An add that must be refused, leaving the matcher as it was.
					d := op.data
					if !panics(func() { pr.Add(op.pat, &d) }) {
						t.Errorf("L%d: add(%v) should be refused", op.line, op.pat)
					}

				case "find":
					result, found := pr.Find(op.pat)
					if op.data == "null" {
						if found && result != nil {
							t.Errorf("L%d: find(%v) expected null, got %q",
								op.line, op.pat, *result)
						}
					} else {
						if !found || result == nil {
							t.Errorf("L%d: find(%v) expected %q, got null",
								op.line, op.pat, op.data)
						} else if *result != op.data {
							t.Errorf("L%d: find(%v) expected %q, got %q",
								op.line, op.pat, op.data, *result)
						}
					}

				case "findexact":
					result, found := pr.FindExact(op.pat)
					if op.data == "null" {
						if found && result != nil {
							t.Errorf("L%d: findexact(%v) expected null, got %q",
								op.line, op.pat, *result)
						}
					} else {
						if !found || result == nil {
							t.Errorf("L%d: findexact(%v) expected %q, got null",
								op.line, op.pat, op.data)
						} else if *result != op.data {
							t.Errorf("L%d: findexact(%v) expected %q, got %q",
								op.line, op.pat, op.data, *result)
						}
					}

				case "remove":
					pr.Remove(op.pat)

				// The data held at exactly the pattern.
				case "get":
					result, found := pr.Get(op.pat)
					if op.data == "null" {
						if found || result != nil {
							t.Errorf("L%d: get(%v) expected null, got %q",
								op.line, op.pat, *result)
						}
					} else {
						if !found || result == nil {
							t.Errorf("L%d: get(%v) expected %q, got null",
								op.line, op.pat, op.data)
						} else if *result != op.data {
							t.Errorf("L%d: get(%v) expected %q, got %q",
								op.line, op.pat, op.data, *result)
						}
					}

				case "collect", "collectexact":
					result := pr.Collect(op.pat)
					if op.op == "collectexact" {
						result = pr.CollectExact(op.pat)
					}
					var expected []string
					if err := json.Unmarshal([]byte(op.data), &expected); err != nil {
						expected = []string{}
					}

					if len(result) == 0 && len(expected) == 0 {
						// Both empty, ok
					} else if len(result) != len(expected) {
						t.Errorf("L%d: %s(%v) expected %v, got %v",
							op.line, op.op, op.pat, expected, result)
					} else {
						for i := range expected {
							if result[i] != expected[i] {
								t.Errorf("L%d: %s(%v) expected %v, got %v",
									op.line, op.op, op.pat, expected, result)
								break
							}
						}
					}

				case "list":
					result := pr.List(op.pat)

					type listExpected struct {
						Match map[string]string `json:"match"`
						Data  string            `json:"data"`
					}
					var expected []listExpected
					if err := json.Unmarshal([]byte(op.data), &expected); err != nil {
						expected = []listExpected{}
					}

					if len(result) != len(expected) {
						t.Errorf("L%d: list(%v) expected %d entries, got %d\n  expected: %v\n  got: %v",
							op.line, op.pat, len(expected), len(result), expected, result)
					} else {
						for i := range expected {
							if result[i].Data != expected[i].Data {
								t.Errorf("L%d: list(%v)[%d].data expected %q, got %q",
									op.line, op.pat, i, expected[i].Data, result[i].Data)
							}
							// Compare match maps
							if !mapsEqual(result[i].Match, expected[i].Match) {
								t.Errorf("L%d: list(%v)[%d].match expected %v, got %v",
									op.line, op.pat, i, expected[i].Match, result[i].Match)
							}
						}
					}
				}
			}
		})
	}
}

// panics reports whether fn panics.
func panics(fn func()) (did bool) {
	defer func() {
		if recover() != nil {
			did = true
		}
	}()
	fn()
	return false
}

func mapsEqual(a, b map[string]string) bool {
	if len(a) != len(b) {
		return false
	}
	for k, v := range a {
		if bv, ok := b[k]; !ok || bv != v {
			return false
		}
	}
	return true
}

func TestTSV(t *testing.T) {
	dataDir := "../test/data"

	entries, err := os.ReadDir(dataDir)
	if err != nil {
		t.Fatalf("Failed to read data dir: %v", err)
	}

	// Sort for deterministic order
	var files []string
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".tsv") {
			files = append(files, e.Name())
		}
	}
	sort.Strings(files)

	for _, file := range files {
		t.Run(strings.TrimSuffix(file, ".tsv"), func(t *testing.T) {
			runTSVFile(t, filepath.Join(dataDir, file))
		})
	}
}

// refPattern is a pattern as the reference search of TestMostSpecificReference
// sees it.
type refPattern struct {
	name string
	pat  map[string]string
	keys []string
}

func patternName(pat map[string]string) string {
	keys := make([]string, 0, len(pat))
	for k := range pat {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, len(keys))
	for i, k := range keys {
		parts[i] = k + "=" + pat[k]
	}
	return strings.Join(parts, ",")
}

// TestMostSpecificReference compares Find, FindExact and Collect with a
// search of every pattern, over many small random sets of patterns.
func TestMostSpecificReference(t *testing.T) {
	rnd := rand.New(rand.NewSource(20261127))
	names := []string{"a", "b", "c", "d", "e"}

	randomMap := func(max int, vals []string) map[string]string {
		m := map[string]string{}
		for n := rnd.Intn(max + 1); n > 0; n-- {
			m[names[rnd.Intn(len(names))]] = vals[rnd.Intn(len(vals))]
		}
		return m
	}

	for _, useGex := range []bool{false, true} {
		// How a pattern's value matches, in ranking order: 0 exactly, 1 as
		// a glob, 2 as the star, which is the same with or without gex.
		kind := func(fix string) int {
			if fix == "*" {
				return 2
			}
			if useGex && strings.ContainsAny(fix, "*?") {
				return 1
			}
			return 0
		}
		matches := func(fix string, val string, has bool) bool {
			if !has {
				return false
			}
			switch kind(fix) {
			case 2:
				return true
			case 1:
				return gex.New(fix).Match(val)
			}
			return fix == val
		}

		vals := []string{"1", "2", "*"}
		if useGex {
			vals = []string{"1", "2", "*", "1*", "?", "*1", "1?", "?*", "*1*", "**", "*?"}
		}

		// Two globs for a key rank the narrower first, whatever the order of
		// adding: more fixed characters, then more ?s, then fewer *s, then
		// the earlier text. ** is a star itself and *? a question mark
		// itself, which are fixed characters.
		globLess := func(x, y string) bool {
			count := func(glob string) [3]int {
				parts := strings.ReplaceAll(strings.ReplaceAll(glob, "**", "x"), "*?", "x")
				runs := strings.Count(parts, "*")
				ones := strings.Count(parts, "?")
				return [3]int{-(len(parts) - runs - ones), -ones, runs}
			}
			cx, cy := count(x), count(y)
			for i := range cx {
				if cx[i] != cy[i] {
					return cx[i] < cy[i]
				}
			}
			return x < y
		}

		for round := 0; round < 1500; round++ {
			pr := New(Options{Gex: useGex})
			var pats []refPattern

		adding:
			for n := 1 + rnd.Intn(6); n > 0; n-- {
				pat := randomMap(3, vals)
				name := patternName(pat)
				for _, rp := range pats {
					if rp.name == name {
						continue adding
					}
				}

				rp := refPattern{name: name, pat: pat}
				for k := range pat {
					rp.keys = append(rp.keys, k)
				}
				sort.Strings(rp.keys)

				data := name
				pr.Add(pat, &data)
				pats = append(pats, rp)
			}

			for q := 0; q < 6; q++ {
				// now and then a value that is the star's own text
				query := randomMap(5, []string{"1", "2", "1", "2", "1", "2", "*"})

				var found []refPattern
				for _, rp := range pats {
					ok := true
					for _, k := range rp.keys {
						val, has := query[k]
						ok = ok && matches(rp.pat[k], val, has)
					}
					if ok {
						found = append(found, rp)
					}
				}

				sort.SliceStable(found, func(i, j int) bool {
					x, y := found[i], found[j]
					if len(x.keys) != len(y.keys) {
						return len(x.keys) > len(y.keys)
					}
					for n, k := range x.keys {
						if k != y.keys[n] {
							return k < y.keys[n]
						}
						if x.pat[k] == y.pat[k] {
							continue
						}
						if kind(x.pat[k]) != kind(y.pat[k]) {
							return kind(x.pat[k]) < kind(y.pat[k])
						}
						// Both are globs here, and not the same glob.
						return globLess(x.pat[k], y.pat[k])
					}
					return false
				})

				where := fmt.Sprintf("%v in %s", query, pr.String())

				want := "null"
				if len(found) > 0 {
					want = found[0].name
				}
				got := "null"
				if res, ok := pr.Find(query); ok {
					got = *res
				}
				if got != want {
					t.Fatalf("find: expected %q, got %q: %s", want, got, where)
				}

				want = "null"
				for _, rp := range found {
					if len(rp.keys) == len(query) {
						want = rp.name
						break
					}
				}
				got = "null"
				if res, ok := pr.FindExact(query); ok {
					got = *res
				}
				if got != want {
					t.Fatalf("findexact: expected %q, got %q: %s", want, got, where)
				}

				var all []string
				for _, rp := range found {
					all = append(all, rp.name)
				}
				sort.Strings(all)
				collected := append([]string{}, pr.Collect(query)...)
				sort.Strings(collected)
				if strings.Join(collected, ";") != strings.Join(all, ";") {
					t.Fatalf("collect: expected %v, got %v: %s", all, collected, where)
				}
			}
		}
	}
}

// A glob that is not valid UTF-8 cannot be compiled to a regexp, so it is
// an exact value, and adding it does not panic.
func TestGexInvalidUTF8(t *testing.T) {
	pr := New(Options{Gex: true})
	bad := "\xff*"
	data := "BAD"
	pr.Add(map[string]string{"a": bad}, &data)

	if r, ok := pr.Find(map[string]string{"a": bad}); !ok || *r != "BAD" {
		t.Errorf("Find(a=%q) expected BAD, got %v", bad, r)
	}
	if r, ok := pr.Find(map[string]string{"a": "\xffx"}); ok {
		t.Errorf("Find(a=%q) expected no match, got %q", "\xffx", *r)
	}
	if l := pr.List(nil); len(l) != 1 || l[0].Data != "BAD" {
		t.Errorf("List() expected the pattern, got %v", l)
	}
}

// The star is stored as a value, with or without gex, which makes no
// matcher for it, and it reads after the exact values, as it ranks.
func TestStar(t *testing.T) {
	sp := func(v string) *string { return &v }

	if mv, ok := (&GexMatcher{}).Make("a", "*"); ok || mv != nil {
		t.Errorf("GexMatcher made a matcher for the star")
	}
	if _, ok := (&GexMatcher{}).Make("a", "**"); !ok {
		t.Errorf("GexMatcher made no matcher for **")
	}

	for _, opts := range []Options{{}, {Gex: true}, {Interval: true}} {
		pm := New(opts)
		pm.Add(map[string]string{"c": "*"}, sp("CS"))
		pm.Add(map[string]string{"a": "*"}, sp("AS"))
		pm.Add(map[string]string{"a": "1"}, sp("A1"))
		pm.Add(map[string]string{"a": "*", "c": "*"}, sp("ASCS"))
		pm.Add(map[string]string{"b": "*"}, sp("BS"))

		if pm.top.g != nil {
			t.Errorf("%+v: a matcher was made for the star", opts)
		}

		want := "a=1 -> <A1>\na=* -> <AS>\na=*, c=* -> <ASCS>\nb=* -> <BS>\nc=* -> <CS>"
		if got := pm.String(); got != want {
			t.Errorf("%+v: String() expected %q, got %q", opts, want, got)
		}

		finds := []struct {
			query map[string]string
			want  string
		}{
			{map[string]string{"a": "1"}, "A1"},
			{map[string]string{"a": "2"}, "AS"},
			{map[string]string{"a": ""}, "AS"},
			{map[string]string{"a": "*"}, "AS"},
			{map[string]string{"b": "2"}, "BS"},
			{map[string]string{"c": "2"}, "CS"},
			{map[string]string{"a": "2", "b": "2"}, "AS"},
			{map[string]string{"b": "2", "c": "2"}, "BS"},
			{map[string]string{"a": "2", "c": "2"}, "ASCS"},
			{map[string]string{"a": "1", "c": "2"}, "ASCS"},
			{map[string]string{"d": "2"}, "null"},
			{map[string]string{}, "null"},
		}
		for _, f := range finds {
			got := "null"
			if res, ok := pm.Find(f.query); ok {
				got = *res
			}
			if got != f.want {
				t.Errorf("%+v: Find(%v) expected %q, got %q", opts, f.query, f.want, got)
			}
		}

		got := strings.Join(pm.Collect(map[string]string{"a": "1", "b": "2", "c": "2"}), ",")
		if got != "A1,AS,ASCS,BS,CS" {
			t.Errorf("%+v: Collect expected A1,AS,ASCS,BS,CS, got %s", opts, got)
		}

		var listed []string
		for _, e := range pm.List(map[string]string{"a": "*"}) {
			listed = append(listed, e.Data)
		}
		if strings.Join(listed, ",") != "A1,AS,ASCS" {
			t.Errorf("%+v: List(a=*) expected A1,AS,ASCS, got %v", opts, listed)
		}
	}
}

// A pattern is a map that is not nil, with no key that is the empty
// string. Add and Remove refuse anything else, and leave the matcher as it
// was. A query may be any map: nothing matches a nil one, and a key that is
// the empty string is one that no pattern has.
func TestPatternsAreMaps(t *testing.T) {
	sp := func(v string) *string { return &v }

	message := func(fn func()) (msg string) {
		defer func() {
			if r := recover(); r != nil {
				msg = fmt.Sprint(r)
			}
		}()
		fn()
		return ""
	}

	for _, opts := range []Options{{}, {Gex: true}, {Interval: true}} {
		pm := New(opts)
		pm.Add(map[string]string{}, sp("ROOT"))
		pm.Add(map[string]string{"a": "1"}, sp("A"))
		before := pm.String()

		refused := []struct {
			name string
			fn   func()
			want string
		}{
			{"Add(nil)", func() { pm.Add(nil, sp("X")) }, "patrun: Add: the pattern must be a map, not nil"},
			{"Add(nil, nil)", func() { pm.Add(nil, nil) }, "patrun: Add: the pattern must be a map, not nil"},
			{"Remove(nil)", func() { pm.Remove(nil) }, "patrun: Remove: the pattern must be a map, not nil"},
			{"Add(empty key)", func() { pm.Add(map[string]string{"": "1"}, sp("X")) },
				"patrun: Add: the pattern must not have the empty string as a key"},
			{"Add(empty key, a)", func() { pm.Add(map[string]string{"": "1", "a": "1"}, sp("X")) },
				"patrun: Add: the pattern must not have the empty string as a key"},
			{"Add(empty key, empty value)", func() { pm.Add(map[string]string{"": ""}, sp("X")) },
				"patrun: Add: the pattern must not have the empty string as a key"},
			{"Remove(empty key)", func() { pm.Remove(map[string]string{"": "1", "a": "1"}) },
				"patrun: Remove: the pattern must not have the empty string as a key"},
		}
		for _, r := range refused {
			if got := message(r.fn); got != r.want {
				t.Errorf("%+v: %s expected the panic %q, got %q", opts, r.name, r.want, got)
			}
		}
		if after := pm.String(); after != before {
			t.Errorf("%+v: a refused pattern changed the matcher from %q to %q", opts, before, after)
		}

		// Nothing matches a nil query, not even the empty pattern.
		if res, ok := pm.Find(nil); ok || res != nil {
			t.Errorf("%+v: Find(nil) expected no match", opts)
		}
		if res, ok := pm.FindExact(nil); ok || res != nil {
			t.Errorf("%+v: FindExact(nil) expected no match", opts)
		}
		if got := pm.Collect(nil); len(got) != 0 {
			t.Errorf("%+v: Collect(nil) expected nothing, got %v", opts, got)
		}
		if res, ok := pm.Find(map[string]string{}); !ok || *res != "ROOT" {
			t.Errorf("%+v: Find({}) expected ROOT", opts)
		}

		// List takes nil for no filter, and lists nothing for a filter that
		// no pattern can contain.
		if got := pm.List(nil); len(got) != 2 {
			t.Errorf("%+v: List(nil) expected both patterns, got %v", opts, got)
		}
		if got := pm.List(map[string]string{"": "1"}); len(got) != 0 {
			t.Errorf("%+v: List(empty key) expected nothing, got %v", opts, got)
		}
		if got := pm.List(map[string]string{"": "*", "a": "1"}); len(got) != 0 {
			t.Errorf("%+v: List(empty key, a) expected nothing, got %v", opts, got)
		}

		// A query's empty key is passed over by Find, and is a key that no
		// pattern has, so FindExact finds nothing.
		if res, ok := pm.Find(map[string]string{"": "x", "a": "1"}); !ok || *res != "A" {
			t.Errorf("%+v: Find(empty key, a=1) expected A", opts)
		}
		if res, ok := pm.FindExact(map[string]string{"": "x", "a": "1"}); ok || res != nil {
			t.Errorf("%+v: FindExact(empty key, a=1) expected no match", opts)
		}
		if got := strings.Join(pm.Collect(map[string]string{"": "x", "a": "1"}), ","); got != "ROOT,A" {
			t.Errorf("%+v: Collect(empty key, a=1) expected ROOT,A, got %s", opts, got)
		}
	}

	// The pattern that was lost before: with a key that is the empty string,
	// it was found until another pattern was added.
	pm := New()
	if !panics(func() { pm.Add(map[string]string{"": "1"}, sp("EMPTY")) }) {
		t.Errorf("Add of a pattern with an empty key should panic")
	}
	pm.Add(map[string]string{"a": "1"}, sp("A"))
	if got := pm.String(); got != "a=1 -> <A>" {
		t.Errorf("String() expected only a=1, got %q", got)
	}

	// The empty string is still a value.
	pm.Add(map[string]string{"a": ""}, sp("A-EMPTY"))
	if res, ok := pm.Find(map[string]string{"a": ""}); !ok || *res != "A-EMPTY" {
		t.Errorf("Find(a=\"\") expected A-EMPTY")
	}
}

// shape writes out every node of the tree, the ones that hold no data too,
// so that two trees can be compared for what was made in them.
func shape(km *keymap) string {
	if km == nil {
		return "-"
	}
	var b strings.Builder
	b.WriteString("{")
	if km.d != nil {
		b.WriteString("d=" + *km.d + ";")
	}
	if km.v != nil {
		b.WriteString("k=" + km.k + ";")
		vals := make([]string, 0, len(km.v))
		for val := range km.v {
			vals = append(vals, val)
		}
		sort.Strings(vals)
		for _, val := range vals {
			b.WriteString("v[" + val + "]=" + shape(km.v[val]) + ";")
		}
		gkeys := make([]string, 0, len(km.g))
		for gk := range km.g {
			gkeys = append(gkeys, gk)
		}
		sort.Strings(gkeys)
		for _, gk := range gkeys {
			for _, mv := range km.g[gk] {
				b.WriteString("g[" + mv.Fix() + "]=" + shape(mv.Keymap()) + ";")
			}
		}
	}
	if km.s != nil {
		b.WriteString("s=" + shape(km.s) + ";")
	}
	b.WriteString(fmt.Sprintf("m=%d}", km.m))
	return b.String()
}

// Nil data is no data: an Add with it leaves the pattern holding nothing,
// as Remove does. Both look for the pattern's own node, so a pattern that
// was never added changes nothing and makes nothing in the tree.
func TestNoDataAndRemove(t *testing.T) {
	sp := func(v string) *string { return &v }
	find := func(pm *Patrun, q map[string]string) string {
		if res, ok := pm.Find(q); ok {
			return *res
		}
		return "null"
	}

	for _, opts := range []Options{{}, {Gex: true}, {Interval: true}} {
		pm := New(opts)
		pm.Add(map[string]string{"b": "2"}, sp("B"))
		pm.Add(map[string]string{"b": "2", "d": "4"}, sp("BD"))
		pm.Add(map[string]string{"b": "*", "c": "3"}, sp("BSC"))
		before := shape(pm.top)

		never := []map[string]string{
			{"a": "1"},
			{"b": "3"},
			{"c": "3"},
			{"e": "5"},
			{"b": "2", "c": "3"},
			{"b": "2", "d": "5"},
			{"b": "2", "d": "4", "e": "5"},
			{"a": "1", "b": "2"},
			{"b": "*"},
			{"b": "*", "c": "4"},
			{"b": "x*"},
			{"b": ">10"},
			{"b": ""},
			{"d": "4"},
		}
		for _, pat := range never {
			pm.Add(pat, nil)
			if after := shape(pm.top); after != before {
				t.Errorf("%+v: Add(%v, nil) changed the tree from %s to %s", opts, pat, before, after)
			}
			pm.Remove(pat)
			if after := shape(pm.top); after != before {
				t.Errorf("%+v: Remove(%v) changed the tree from %s to %s", opts, pat, before, after)
			}
		}

		// Add with nil data clears the pattern it is given, and no other.
		pm.Add(map[string]string{"b": "2"}, nil)
		if got := find(pm, map[string]string{"b": "2"}); got != "null" {
			t.Errorf("%+v: Find(b=2) after Add(b=2, nil) expected null, got %s", opts, got)
		}
		if got := find(pm, map[string]string{"b": "2", "d": "4"}); got != "BD" {
			t.Errorf("%+v: Find(b=2,d=4) expected BD, got %s", opts, got)
		}
		if got := find(pm, map[string]string{"b": "9", "c": "3"}); got != "BSC" {
			t.Errorf("%+v: Find(b=9,c=3) expected BSC, got %s", opts, got)
		}

		// The empty string is data, and the empty pattern can be removed.
		pm.Add(map[string]string{}, sp(""))
		if res, ok := pm.Find(map[string]string{"z": "1"}); !ok || *res != "" {
			t.Errorf("%+v: Find(z=1) expected the empty pattern's empty data", opts)
		}
		if l := pm.List(nil); len(l) != 3 || l[0].Data != "" || len(l[0].Match) != 0 {
			t.Errorf("%+v: List(nil) expected the empty pattern first, got %v", opts, l)
		}
		pm.Remove(map[string]string{})
		if _, ok := pm.Find(map[string]string{"z": "1"}); ok {
			t.Errorf("%+v: Find(z=1) expected no match once the empty pattern is removed", opts)
		}
	}

	// A matcher's value is removed as the value it is.
	pm := New(Options{Gex: true, Interval: true})
	pm.Add(map[string]string{"a": "x*"}, sp("GLOB"))
	pm.Add(map[string]string{"a": "x1"}, sp("EXACT"))
	pm.Add(map[string]string{"a": "*"}, sp("STAR"))
	pm.Add(map[string]string{"n": ">10"}, sp("OVER"))

	pm.Remove(map[string]string{"a": "x?"})
	if got := find(pm, map[string]string{"a": "x2"}); got != "GLOB" {
		t.Errorf("Find(a=x2) expected GLOB, got %s", got)
	}
	pm.Remove(map[string]string{"a": "x*"})
	if got := find(pm, map[string]string{"a": "x2"}); got != "STAR" {
		t.Errorf("Find(a=x2) expected STAR once the glob is removed, got %s", got)
	}
	pm.Remove(map[string]string{"a": "*"})
	if got := find(pm, map[string]string{"a": "x2"}); got != "null" {
		t.Errorf("Find(a=x2) expected null once the star is removed, got %s", got)
	}
	if got := find(pm, map[string]string{"a": "x1"}); got != "EXACT" {
		t.Errorf("Find(a=x1) expected EXACT, got %s", got)
	}
	pm.Remove(map[string]string{"n": ">11"})
	if got := find(pm, map[string]string{"n": "20"}); got != "OVER" {
		t.Errorf("Find(n=20) expected OVER, got %s", got)
	}
	pm.Remove(map[string]string{"n": ">10"})
	if got := find(pm, map[string]string{"n": "20"}); got != "null" {
		t.Errorf("Find(n=20) expected null once the interval is removed, got %s", got)
	}
}

// CollectExact gives the data of every pattern that matches the query and
// has every key of it, in the order of Find: the exact value, then the
// matchers' values in the order they were added, then the star.
func TestCollectExact(t *testing.T) {
	sp := func(v string) *string { return &v }

	pm := New(Options{Gex: true})
	pm.Add(map[string]string{}, sp("ROOT"))
	pm.Add(map[string]string{"a": "*"}, sp("STAR"))
	pm.Add(map[string]string{"a": "1*"}, sp("GLOB-1"))
	pm.Add(map[string]string{"a": "12"}, sp("EXACT"))
	pm.Add(map[string]string{"a": "*2"}, sp("GLOB-2"))
	pm.Add(map[string]string{"a": "12", "b": "1"}, sp("LONGER"))

	cases := []struct {
		query map[string]string
		want  string
	}{
		// The two globs are alike in every count, so they come in the
		// order of their text, *2 before 1*, and not as they were added.
		{map[string]string{"a": "12"}, "EXACT,GLOB-2,GLOB-1,STAR"},
		{map[string]string{"a": "13"}, "GLOB-1,STAR"},
		{map[string]string{"a": "x"}, "STAR"},
		{map[string]string{"a": "12", "b": "1"}, "LONGER"},
		{map[string]string{"a": "12", "b": "2"}, ""},
		{map[string]string{"b": "1"}, ""},
		{map[string]string{}, "ROOT"},
		{nil, ""},
	}
	for _, c := range cases {
		all := pm.CollectExact(c.query)
		if got := strings.Join(all, ","); got != c.want {
			t.Errorf("CollectExact(%v) expected %q, got %q", c.query, c.want, got)
		}

		// Its first is what FindExact gives.
		res, ok := pm.FindExact(c.query)
		if ok != (len(all) > 0) || (ok && *res != all[0]) {
			t.Errorf("FindExact(%v) disagrees with CollectExact %v", c.query, all)
		}
	}
}

// An interval is the same as itself, so adding one twice replaces its data,
// and Remove finds it. Before, an interval with one number, such as =12,
// was never the same as itself: its second number is NaN, which is not
// equal to NaN. Adding it twice kept both, and Find gave the first.
func TestIntervalAddedTwice(t *testing.T) {
	sp := func(v string) *string { return &v }

	for _, interval := range []string{"=12", "==12", "<12", ">=12", "[1,3]", "10..20"} {
		a, _ := (&IntervalMatcher{}).Make("k", interval)
		b, _ := (&IntervalMatcher{}).Make("k", interval)
		if a == nil || b == nil || !a.Same(b) {
			t.Errorf("%s: an interval should be the same as itself", interval)
		}

		pm := New(Options{Interval: true})
		pm.Add(map[string]string{"a": interval}, sp("FIRST"))
		pm.Add(map[string]string{"a": interval, "b": "1"}, sp("LONGER"))
		pm.Add(map[string]string{"a": interval}, sp("SECOND"))

		want := "a~" + interval + " -> <SECOND>\na~" + interval + ", b=1 -> <LONGER>"
		if got := pm.String(); got != want {
			t.Errorf("%s: String() expected %q, got %q", interval, want, got)
		}

		pm.Remove(map[string]string{"a": interval})
		want = "a~" + interval + ", b=1 -> <LONGER>"
		if got := pm.String(); got != want {
			t.Errorf("%s: String() after Remove expected %q, got %q", interval, want, got)
		}
	}

	twelve, _ := (&IntervalMatcher{}).Make("k", "=12")
	thirteen, _ := (&IntervalMatcher{}).Make("k", "=13")
	if twelve.Same(thirteen) {
		t.Errorf("=12 and =13 should not be the same")
	}
}

// ToJSON writes the tree as the TypeScript port's toJSON does, so that the
// two can be compared. The expected trees are TypeScript's for the same
// patterns, less the two functions of each matcher's value, which Go has
// not got to write.
func TestToJSON(t *testing.T) {
	sp := func(v string) *string { return &v }

	same := func(name, got, want string) {
		var g, w any
		if err := json.Unmarshal([]byte(got), &g); err != nil {
			t.Errorf("%s: ToJSON gave what is not JSON: %v in %s", name, err, got)
			return
		}
		if err := json.Unmarshal([]byte(want), &w); err != nil {
			t.Fatalf("%s: the expected tree is not JSON: %v", name, err)
		}
		gb, _ := json.Marshal(g)
		wb, _ := json.Marshal(w)
		if string(gb) != string(wb) {
			t.Errorf("%s: ToJSON expected\n%s\ngot\n%s", name, wb, gb)
		}
	}

	same("empty", New().ToJSON(), `{}`)

	plain := New()
	plain.Add(map[string]string{}, sp("ROOT"))
	plain.Add(map[string]string{"a": "1"}, sp("A"))
	plain.Add(map[string]string{"a": "1", "b": "2"}, sp("AB"))
	plain.Add(map[string]string{"b": "2"}, sp("B"))
	plain.Add(map[string]string{"a": "*"}, sp("AS"))
	plain.Add(map[string]string{"c": `"q"`}, sp("Q"))
	same("plain", plain.ToJSON(),
		`{"d":"ROOT","k":"a","v":{"1":{"d":"A","k":"b","v":{"2":{"d":"AB"}}},"*":{"d":"AS"}},`+
			`"s":{"k":"b","v":{"2":{"d":"B"}},"s":{"k":"c","v":{"\"q\"":{"d":"Q"}}}}}`)

	both := New(Options{Gex: true, Interval: true})
	both.Add(map[string]string{"a": "x*"}, sp("GLOB"))
	both.Add(map[string]string{"a": "x1"}, sp("EXACT"))
	both.Add(map[string]string{"a": "*"}, sp("STAR"))
	both.Add(map[string]string{"n": ">10"}, sp("OVER"))
	both.Add(map[string]string{"n": "=12", "z": "1"}, sp("TWELVE"))
	both.Add(map[string]string{"n": "[1,3]"}, sp("IN"))
	same("matchers", both.ToJSON(),
		`{"k":"a","v":{"x1":{"d":"EXACT"},"*":{"d":"STAR"}},`+
			`"g":{"a":[{"kind":"gex","fix":"x*","meta":{},"keymap":{"d":"GLOB"}}]},`+
			// A key's matcher values are in ranking order, the narrower
			// first: one number, then an interval with two ends, then one
			// that goes on for ever. They were added in another order.
			`"s":{"k":"n","v":{},"g":{"n":[`+
			`{"kind":"interval","fix":"=12","meta":{"jo":"or","o0":"eq","n0":12,"o1":"nil","n1":null},"keymap":{"k":"z","v":{"1":{"d":"TWELVE"}}}},`+
			`{"kind":"interval","fix":"[1,3]","meta":{"jo":"and","o0":"gte","n0":1,"o1":"lte","n1":3},"keymap":{"d":"IN"}},`+
			`{"kind":"interval","fix":">10","meta":{"jo":"and","o0":"gt","n0":10,"o1":"lte","n1":null},"keymap":{"d":"OVER"}}]}}}`)

	// The text depends on the patterns alone. A key's values are written in
	// the order of List: whole numbers, then the others as text, then the
	// star. The TypeScript port writes the same text for these.
	wantText := `{"k":"a","v":{"9":{"d":"9"},"10":{"d":"10"},"100":{"d":"100"},` +
		`"-1":{"d":"-1"},"b":{"d":"b"},"x":{"d":"x"},"*":{"d":"*"}}}`
	for _, order := range [][]string{
		{"x", "*", "10", "9", "b", "100", "-1"},
		{"-1", "100", "b", "9", "10", "*", "x"},
	} {
		ordered := New()
		for _, val := range order {
			ordered.Add(map[string]string{"a": val}, sp(val))
		}
		if got := ordered.ToJSON(); got != wantText {
			t.Errorf("ToJSON after adding %v expected\n%s\ngot\n%s", order, wantText, got)
		}
	}

	// A pattern that is removed leaves its nodes, with no data.
	plain.Remove(map[string]string{"a": "1", "b": "2"})
	if got := plain.ToJSON(); strings.Contains(got, `"AB"`) || !strings.Contains(got, `"k":"b","v":{"2":{}}`) {
		t.Errorf("ToJSON after Remove expected the node without its data, got %s", got)
	}
}

// The same patterns, added in another order, give the same text: over
// random sets of patterns with exact values, globs, intervals and stars,
// with and without a key order.
func TestToJSONAnyOrderOfAdding(t *testing.T) {
	keys := []string{"a", "b", "c", "srv", "role", "cmd"}
	vals := []string{
		"x", "y", "xy", "z", "1", "2", "9", "10", "*", "x*", "?y", "x?", "*y*",
		">1", "[1,5]", "<=2", "1.0", "=2", "(0,10)",
	}
	optsets := []Options{
		{},
		{Gex: true},
		{Interval: true},
		{Gex: true, Interval: true},
		{Gex: true, Interval: true, Order: []string{"srv", "role"}},
		{Order: []string{"cmd"}},
	}

	type added struct {
		pat  map[string]string
		data string
	}

	rng := rand.New(rand.NewSource(7))
	build := func(opts Options, adds []added) string {
		p := New(opts)
		for _, a := range adds {
			data := a.data
			p.Add(a.pat, &data)
		}
		return p.ToJSON()
	}

	matchers := 0
	for round := 0; round < 2000; round++ {
		opts := optsets[rng.Intn(len(optsets))]

		// Each pattern once, so that the last to be added does not count.
		seen := map[string]bool{}
		var adds []added
		for i, n := 0, 1+rng.Intn(16); i < n; i++ {
			pat := map[string]string{}
			for j, pairs := 0, rng.Intn(4); j < pairs; j++ {
				pat[keys[rng.Intn(len(keys))]] = vals[rng.Intn(len(vals))]
			}
			var id []string
			for k, v := range pat {
				id = append(id, k+"="+v)
			}
			sort.Strings(id)
			if name := strings.Join(id, ","); !seen[name] {
				seen[name] = true
				adds = append(adds, added{pat, fmt.Sprintf("D%d", i)})
			}
		}

		want := build(opts, adds)
		if !json.Valid([]byte(want)) {
			t.Fatalf("round %d: ToJSON gave what is not JSON: %s", round, want)
		}

		for again := 0; again < 2; again++ {
			other := append([]added(nil), adds...)
			rng.Shuffle(len(other), func(i, j int) { other[i], other[j] = other[j], other[i] })
			if got := build(opts, other); got != want {
				t.Fatalf("round %d, options %+v: the text depends on the order of adding\n%s\n%s", round, opts, want, got)
			}
		}
		matchers++
	}

	if matchers != 2000 {
		t.Fatalf("expected 2000 matchers, got %d", matchers)
	}
}

// A matcher that is no longer changed may be read by any number of
// goroutines at once. Run with -race, this fails if a read writes anything.
func TestReadsAtOnce(t *testing.T) {
	sp := func(v string) *string { return &v }

	pm := New(Options{Gex: true, Interval: true})
	pm.Add(map[string]string{}, sp("ROOT"))
	pm.Add(map[string]string{"a": "1"}, sp("A"))
	pm.Add(map[string]string{"a": "1", "b": "2"}, sp("AB"))
	pm.Add(map[string]string{"b": "*"}, sp("BS"))
	pm.Add(map[string]string{"a": "x*"}, sp("GLOB"))
	pm.Add(map[string]string{"n": ">10"}, sp("OVER"))
	pm.Add(map[string]string{"n": "[1,3]", "b": "2"}, sp("IN-B"))

	queries := []map[string]string{
		{},
		{"a": "1"},
		{"a": "1", "b": "2"},
		{"a": "xyz"},
		{"b": "9"},
		{"n": "11"},
		{"n": "2", "b": "2"},
		{"z": "1"},
		nil,
	}

	read := func() string {
		var b strings.Builder
		for _, q := range queries {
			if res, ok := pm.Find(q); ok {
				b.WriteString(*res)
			}
			b.WriteString("|")
			if res, ok := pm.FindExact(q); ok {
				b.WriteString(*res)
			}
			b.WriteString("|" + strings.Join(pm.Collect(q), ",") + "|" + strings.Join(pm.CollectExact(q), ",") + ";")
		}
		for _, e := range pm.List(map[string]string{"b": "*"}) {
			b.WriteString(e.Data + ",")
		}
		for _, e := range pm.List(map[string]string{"a": "x*"}) {
			b.WriteString(e.Data + ",")
		}
		for _, q := range queries {
			if res, ok := pm.Get(q); ok {
				b.WriteString(*res)
			}
			b.WriteString("/")
		}
		if res, ok := pm.Get(map[string]string{"n": ">=1&<=3", "b": "2"}); ok {
			b.WriteString(*res)
		}
		b.WriteString(pm.String())
		b.WriteString(pm.ToJSON())
		return b.String()
	}

	want := read()

	var wg sync.WaitGroup
	for g := 0; g < 16; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 200; i++ {
				if got := read(); got != want {
					t.Errorf("a read at the same time as others gave %q, expected %q", got, want)
					return
				}
			}
		}()
	}
	wg.Wait()
}

// panicMessage returns what fn panics with, as text, or "" if it does not.
func panicMessage(fn func()) (msg string) {
	defer func() {
		if r := recover(); r != nil {
			msg = fmt.Sprint(r)
		}
	}()
	fn()
	return ""
}

// Options.Order names the keys that come first in a matcher's order of
// keys. Shared cases for both ports are in data/order.tsv, and the rows
// that the definition generates are in data/spec.tsv.
func TestKeyOrder(t *testing.T) {
	sp := func(v string) *string { return &v }

	found := func(pm *Patrun, query map[string]string) string {
		if res, ok := pm.Find(query); ok {
			return *res
		}
		return ""
	}

	both := map[string]string{"cmd": "list", "srv": "user"}

	// Two patterns with one pair each match the query. With no order the
	// order of strings decides, and cmd comes before srv.
	for name, opts := range map[string]Options{
		"none":  {},
		"nil":   {Order: nil},
		"empty": {Order: []string{}},
		"gex":   {Gex: true, Order: []string{}},
	} {
		pm := New(opts)
		pm.Add(map[string]string{"cmd": "list"}, sp("CMD"))
		pm.Add(map[string]string{"srv": "user"}, sp("SRV"))
		if got := found(pm, both); got != "CMD" {
			t.Errorf("no order (%s): expected CMD, got %q", name, got)
		}
		if pm.top.k != "cmd" {
			t.Errorf("no order (%s): expected cmd as the first key of the tree, got %q", name, pm.top.k)
		}
	}

	first := New(Options{Order: []string{"srv"}})
	first.Add(map[string]string{"cmd": "list"}, sp("CMD"))
	first.Add(map[string]string{"srv": "user"}, sp("SRV"))
	if got := found(first, both); got != "SRV" {
		t.Errorf("order srv: expected SRV, got %q", got)
	}
	if got := strings.Join(first.Collect(both), ","); got != "SRV,CMD" {
		t.Errorf("order srv: Collect expected SRV,CMD, got %q", got)
	}

	// More pairs still come first, whatever their keys.
	first.Add(map[string]string{"a": "1", "cmd": "list"}, sp("A-CMD"))
	if got := found(first, map[string]string{"a": "1", "cmd": "list", "srv": "user"}); got != "A-CMD" {
		t.Errorf("order srv: expected the pattern with more pairs, A-CMD, got %q", got)
	}

	// And the narrower of two patterns, whatever the order says of its keys.
	narrow := New(Options{Order: []string{"z"}})
	narrow.Add(map[string]string{"z": "1"}, sp("Z"))
	narrow.Add(map[string]string{"a": "1", "z": "1"}, sp("A-Z"))
	narrow.Add(map[string]string{"a": "1"}, sp("A"))
	if got := found(narrow, map[string]string{"a": "1", "z": "1"}); got != "A-Z" {
		t.Errorf("order z: expected the narrower pattern, A-Z, got %q", got)
	}

	// New panics for an order that cannot be meant.
	refused := []struct {
		order []string
		want  string
	}{
		{[]string{""}, "patrun: New: Order must not name the empty string, which is not a key"},
		{[]string{"a", ""}, "patrun: New: Order must not name the empty string, which is not a key"},
		{[]string{"a", "a"}, `patrun: New: Order names the key "a" twice`},
		{[]string{"srv", "role", "srv"}, `patrun: New: Order names the key "srv" twice`},
		{[]string{`a"b`, `a"b`}, `patrun: New: Order names the key "a\"b" twice`},
	}
	for _, c := range refused {
		if got := panicMessage(func() { New(Options{Order: c.order}) }); got != c.want {
			t.Errorf("New with Order %q: expected the panic %q, got %q", c.order, c.want, got)
		}
	}

	// Keys that differ are not the same key, however alike.
	if got := panicMessage(func() {
		New(Options{Order: []string{"a", "A", " a", "a ", "1", "01", "\u00e9", "e\u0301"}})
	}); got != "" {
		t.Errorf("New with keys that differ panicked: %s", got)
	}

	// The order is the one the matcher was made with. Changing the slice
	// afterwards changes nothing.
	order := []string{"srv"}
	kept := New(Options{Order: order})
	kept.Add(map[string]string{"cmd": "list"}, sp("CMD"))
	order[0] = "cmd"
	kept.Add(map[string]string{"srv": "user"}, sp("SRV"))
	if got := found(kept, both); got != "SRV" {
		t.Errorf("a change to the slice changed the order: expected SRV, got %q", got)
	}

	// The order is the order in which the keys of a pattern are laid out in
	// the tree, so everything that shows the tree shows it.
	tree := New(Options{Order: []string{"srv", "role"}})
	tree.Add(map[string]string{"cmd": "list"}, sp("CMD"))
	tree.Add(map[string]string{"srv": "user"}, sp("SRV"))
	tree.Add(map[string]string{"cmd": "x", "srv": "user", "role": "r"}, sp("ALL"))
	tree.Add(map[string]string{"a": "1", "role": "r"}, sp("AR"))

	if tree.top.k != "srv" || tree.top.s.k != "role" || tree.top.s.s.k != "cmd" {
		t.Errorf("order srv, role: expected the keys srv, role, cmd down the tree, got %q, %q, %q",
			tree.top.k, tree.top.s.k, tree.top.s.s.k)
	}

	wantString := strings.Join([]string{
		"srv=user -> <SRV>",
		"srv=user, role=r, cmd=x -> <ALL>",
		"role=r, a=1 -> <AR>",
		"cmd=list -> <CMD>",
	}, "\n")
	if got := tree.String(); got != wantString {
		t.Errorf("order srv, role: String expected\n%s\ngot\n%s", wantString, got)
	}

	wantJSON := `{"k":"srv","v":{"user":{"d":"SRV","k":"role","v":{"r":{"k":"cmd","v":{"x":{"d":"ALL"}}}}}},` +
		`"s":{"k":"role","v":{"r":{"k":"a","v":{"1":{"d":"AR"}}}},"s":{"k":"cmd","v":{"list":{"d":"CMD"}}}}}`
	var gotTree, wantTree any
	if err := json.Unmarshal([]byte(tree.ToJSON()), &gotTree); err != nil {
		t.Fatalf("ToJSON gave what is not JSON: %v", err)
	}
	if err := json.Unmarshal([]byte(wantJSON), &wantTree); err != nil {
		t.Fatalf("the expected tree is not JSON: %v", err)
	}
	gb, _ := json.Marshal(gotTree)
	wb, _ := json.Marshal(wantTree)
	if string(gb) != string(wb) {
		t.Errorf("order srv, role: ToJSON expected\n%s\ngot\n%s", wb, gb)
	}

	var listed []string
	for _, e := range tree.List(nil) {
		listed = append(listed, e.Data)
	}
	if got := strings.Join(listed, ","); got != "SRV,ALL,AR,CMD" {
		t.Errorf("order srv, role: List expected SRV,ALL,AR,CMD, got %q", got)
	}

	// The same with gex and intervals on. At one key, an exact value still
	// comes before a glob or an interval, and those before the star.
	matchers := New(Options{Gex: true, Interval: true, Order: []string{"srv", "n"}})
	matchers.Add(map[string]string{"cmd": "li*"}, sp("CMD-GLOB"))
	matchers.Add(map[string]string{"srv": "us*"}, sp("SRV-GLOB"))
	matchers.Add(map[string]string{"n": ">10"}, sp("N-OVER"))
	matchers.Add(map[string]string{"srv": "user"}, sp("SRV"))
	matchers.Add(map[string]string{"srv": "*"}, sp("SRV-STAR"))

	all := map[string]string{"cmd": "list", "n": "11", "srv": "user"}
	if got := strings.Join(matchers.Collect(all), ","); got != "SRV,SRV-GLOB,SRV-STAR,N-OVER,CMD-GLOB" {
		t.Errorf("order srv, n with matchers: Collect got %q", got)
	}
	for _, c := range []struct {
		query map[string]string
		want  string
	}{
		{all, "SRV"},
		{map[string]string{"cmd": "list", "n": "11", "srv": "usher"}, "SRV-GLOB"},
		{map[string]string{"cmd": "list", "n": "11", "srv": "x"}, "SRV-STAR"},
		{map[string]string{"cmd": "list", "n": "11"}, "N-OVER"},
		{map[string]string{"cmd": "list", "n": "9"}, "CMD-GLOB"},
	} {
		if got := found(matchers, c.query); got != c.want {
			t.Errorf("order srv, n with matchers: Find(%v) expected %s, got %q", c.query, c.want, got)
		}
	}

	// Remove finds a pattern by its keys, in the matcher's order.
	matchers.Add(map[string]string{"cmd": "li*", "srv": "us*"}, sp("BOTH"))
	if got := found(matchers, both); got != "BOTH" {
		t.Errorf("order srv, n with matchers: expected BOTH, got %q", got)
	}
	matchers.Remove(map[string]string{"srv": "us*", "cmd": "li*"})
	if got := found(matchers, both); got != "SRV" {
		t.Errorf("order srv, n with matchers: after Remove expected SRV, got %q", got)
	}
}

// The tree depends on the patterns and the order of keys, and not on the
// order in which the patterns were added.
func TestKeyOrderAnyOrderOfAdding(t *testing.T) {
	sp := func(v string) *string { return &v }

	patterns := []map[string]string{
		{"srv": "user"},
		{"cmd": "list"},
		{"cmd": "list", "srv": "user"},
		{"srv": "user", "cmd": "*"},
		{"srv": "*", "cmd": "list"},
		{"role": "r", "a": "1"},
		{"a": "1", "srv": "user", "role": "r"},
		{},
		{"z": "1", "role": "*", "srv": "user"},
	}

	rng := rand.New(rand.NewSource(20261202))

	for _, order := range [][]string{nil, {"srv"}, {"role", "srv"}, {"z", "cmd", "a"}} {
		var want string
		for run := 0; run < 20; run++ {
			pm := New(Options{Order: order})
			for _, i := range rng.Perm(len(patterns)) {
				pm.Add(patterns[i], sp(fmt.Sprintf("P%d", i)))
			}
			got := pm.ToJSON() + "\n" + pm.String()
			if run == 0 {
				want = got
			} else if got != want {
				t.Errorf("order %v: another order of adding gave another tree:\n%s\nexpected\n%s", order, got, want)
			}
		}
	}
}

// A matcher with an order of keys is read by many goroutines at once, as
// any other is: the order is only read after New.
func TestKeyOrderReadsAtOnce(t *testing.T) {
	sp := func(v string) *string { return &v }

	pm := New(Options{Gex: true, Order: []string{"srv", "role"}})
	pm.Add(map[string]string{"cmd": "list"}, sp("CMD"))
	pm.Add(map[string]string{"srv": "user"}, sp("SRV"))
	pm.Add(map[string]string{"role": "r", "a": "1"}, sp("AR"))
	pm.Add(map[string]string{"cmd": "l*", "srv": "*"}, sp("GLOB"))

	queries := []map[string]string{
		{"cmd": "list", "srv": "user"},
		{"a": "1", "role": "r", "cmd": "list"},
		{"cmd": "list"},
		{},
	}

	read := func() string {
		var b strings.Builder
		for _, q := range queries {
			if res, ok := pm.Find(q); ok {
				b.WriteString(*res)
			}
			b.WriteString("|" + strings.Join(pm.Collect(q), ",") + ";")
		}
		for _, e := range pm.List(map[string]string{"srv": "*"}) {
			b.WriteString(e.Data + ",")
		}
		b.WriteString(pm.String())
		return b.String()
	}

	want := read()

	var wg sync.WaitGroup
	for g := 0; g < 8; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 200; i++ {
				if got := read(); got != want {
					t.Errorf("a read at the same time as others gave %q, expected %q", got, want)
					return
				}
			}
		}()
	}
	wg.Wait()
}
