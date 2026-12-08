package patrun

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/rand"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"sync"
	"testing"

	gex "github.com/rjrodger/gex/go"
)

// newWith makes a router with options that NewWith must take.
func newWith(t testing.TB, opts Options) *Router[string] {
	t.Helper()
	r, err := NewWith[string](opts)
	if err != nil {
		t.Fatalf("NewWith(%+v): %v", opts, err)
	}
	return r
}

// mustAdd adds a pattern that Add must take.
func mustAdd[T any](t testing.TB, r *Router[T], pattern map[string]any, data T) {
	t.Helper()
	if err := r.Add(pattern, data); err != nil {
		t.Fatalf("Add(%v): %v", pattern, err)
	}
}

// mustRemove removes a pattern that Remove must take, and gives its result.
func mustRemove[T any](t testing.TB, r *Router[T], pattern map[string]any) bool {
	t.Helper()
	removed, err := r.Remove(pattern)
	if err != nil {
		t.Fatalf("Remove(%v): %v", pattern, err)
	}
	return removed
}

// mustList lists a part that List must take.
func mustList[T any](t testing.TB, r *Router[T], part map[string]any) []Entry[T] {
	t.Helper()
	entries, err := r.List(part)
	if err != nil {
		t.Fatalf("List(%v): %v", part, err)
	}
	return entries
}

// mustGet gets a pattern that Get must take, as text, or "<none>".
func mustGet(t testing.TB, r *Router[string], pattern map[string]any) string {
	t.Helper()
	data, ok, err := r.Get(pattern)
	if err != nil {
		t.Fatalf("Get(%v): %v", pattern, err)
	}
	if !ok {
		if data != "" {
			t.Errorf("Get(%v) held nothing but gave %q", pattern, data)
		}
		return "<none>"
	}
	return data
}

// found gives what Find gives, or "null".
func found(r *Router[string], query map[string]any) string {
	if data, ok := r.Find(query); ok {
		return data
	}
	return "null"
}

// datas gives the data of entries, joined by commas.
func datas(entries []Entry[string]) string {
	out := make([]string, 0, len(entries))
	for _, e := range entries {
		out = append(out, e.Data)
	}
	return strings.Join(out, ",")
}

// A row of a file in test/data: its operation, its other columns, and its
// line.
type tsvRow struct {
	op   string
	cols []string
	line int
}

// col returns a column after the operation, counting the pattern as 1, or
// "" if the row has no such column.
func (r tsvRow) col(n int) string {
	if n-1 < len(r.cols) {
		return r.cols[n-1]
	}
	return ""
}

func parseTSV(path string) ([]tsvRow, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	var rows []tsvRow
	scanner := bufio.NewScanner(f)
	scanner.Buffer(nil, 1<<24)
	lineNum := 0

	for scanner.Scan() {
		lineNum++
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		parts := strings.Split(line, "\t")
		rows = append(rows, tsvRow{op: parts[0], cols: parts[1:], line: lineNum})
	}

	return rows, scanner.Err()
}

// rowOptions reads the options of a clear row: gex and interval each true,
// false or an array of key names, and order an array of key names.
func rowOptions(text string) (Options, error) {
	var opts Options
	if text == "" {
		return opts, nil
	}

	var raw map[string]json.RawMessage
	if err := json.Unmarshal([]byte(text), &raw); err != nil {
		return opts, fmt.Errorf("the options %s are not a JSON object: %v", text, err)
	}

	matcher := func(name string, on *bool, keys *[]string) error {
		val, has := raw[name]
		if !has {
			return nil
		}
		delete(raw, name)
		if json.Unmarshal(val, on) == nil {
			return nil
		}
		if err := json.Unmarshal(val, keys); err != nil || *keys == nil {
			return fmt.Errorf("the option %s is %s, which is neither a boolean nor an array of key names", name, val)
		}
		return nil
	}
	if err := matcher("gex", &opts.Gex, &opts.GexKeys); err != nil {
		return opts, err
	}
	if err := matcher("interval", &opts.Interval, &opts.IntervalKeys); err != nil {
		return opts, err
	}
	if val, has := raw["order"]; has {
		delete(raw, "order")
		if err := json.Unmarshal(val, &opts.Order); err != nil {
			return opts, fmt.Errorf("the option order is %s, which is not an array of key names", val)
		}
	}
	for name := range raw {
		return opts, fmt.Errorf("the option %s is not known", name)
	}
	return opts, nil
}

// patternError reports whether err is the error for a pattern that Add
// cannot take.
func patternError(err error) bool {
	return errors.Is(err, ErrNilPattern) || errors.Is(err, ErrEmptyKey) || errors.Is(err, ErrValue)
}

type wantEntry struct {
	Pattern map[string]any `json:"pattern"`
	Data    string         `json:"data"`
}

// asJSON writes a value as JSON, for the message of a failed row.
func asJSON(v any) string {
	text, err := json.Marshal(v)
	if err != nil {
		return fmt.Sprintf("%v", v)
	}
	return string(text)
}

// rowValues reports whether each value of a row's pattern, query or part
// is a JSON string, number or boolean, read as a string, a float64 or a
// bool.
func rowValues(pat map[string]any) bool {
	for _, v := range pat {
		switch v.(type) {
		case string, float64, bool:
		default:
			return false
		}
	}
	return true
}

// runRows runs the rows of a file, each section from a clear row on with a
// new router, and gives fail each row that does not hold.
//
// A row has at most four columns: the operation; the pattern, query or
// part as JSON; for add and refuse the data, and for every other operation
// the expected answer, which for remove may be left out; and, on a clear
// row alone, the options.
func runRows(rows []tsvRow, fail func(line int, format string, args ...any)) {
	r := New[string]()

	for _, row := range rows {
		bad := func(format string, args ...any) { fail(row.line, row.op+": "+format, args...) }

		// A value is read in its type: a JSON string as a string, a number
		// as a float64 and a boolean as a bool. Only a refuse row may have
		// a value of another kind, such as null, an array or an object.
		var pat map[string]any
		if text := row.col(1); text != "" {
			if err := json.Unmarshal([]byte(text), &pat); err != nil || pat == nil {
				bad("the pattern %s is not a JSON object: %v", text, err)
				continue
			}
			if row.op != "refuse" && !rowValues(pat) {
				bad("the pattern %s has a value that is not a string, a number or a boolean", text)
				continue
			}
		} else {
			pat = map[string]any{}
		}

		if len(row.cols) > 3 || (row.op != "clear" && row.col(3) != "") {
			bad("only a clear row has a fourth column, and no row a fifth")
			continue
		}

		switch row.op {
		case "clear":
			opts, err := rowOptions(row.col(3))
			if err != nil {
				bad("%v", err)
				continue
			}
			next, err := NewWith[string](opts)
			if err != nil {
				bad("NewWith(%+v): %v", opts, err)
				continue
			}
			r = next

		case "add":
			if len(row.cols) < 2 || row.col(2) == "null" {
				bad("an add row must have data, and not null: use remove")
				continue
			}
			if err := r.Add(pat, row.col(2)); err != nil {
				bad("Add(%v): %v", pat, err)
			}

		// An add that must be refused, leaving the router as it was.
		case "refuse":
			before := r.String()
			if err := r.Add(pat, row.col(2)); !patternError(err) {
				bad("Add(%v) should be refused, got %v", pat, err)
			} else if after := r.String(); after != before {
				bad("a refused add changed the router from %q to %q", before, after)
			}

		case "remove":
			text := row.col(2)
			if text != "" && text != "true" && text != "false" {
				bad("the result %q is neither true nor false", text)
				continue
			}
			removed, err := r.Remove(pat)
			if err != nil {
				bad("Remove(%v): %v", pat, err)
			} else if text != "" && fmt.Sprint(removed) != text {
				bad("Remove(%v) expected %s, got %v", pat, text, removed)
			}

		case "find", "findexact", "get":
			want := row.col(2)
			var data string
			var ok bool
			switch row.op {
			case "find":
				data, ok = r.Find(pat)
			case "findexact":
				data, ok = r.FindExact(pat)
			default:
				var err error
				data, ok, err = r.Get(pat)
				// A pattern that Get refuses is in no shared row: the
				// tests of each port say what it does with one.
				if err != nil {
					bad("Get(%v) expected %q, got the error %v", pat, want, err)
					continue
				}
			}
			got := "null"
			if ok {
				got = data
			}
			if got != want {
				bad("%v expected %q, got %q", pat, want, got)
			}

		case "collect", "collectexact":
			text := row.col(2)
			var want []string
			if err := json.Unmarshal([]byte(text), &want); err != nil {
				bad("the expected %s is not a JSON array of strings: %v", text, err)
				continue
			}
			got := r.Collect(pat)
			if row.op == "collectexact" {
				got = r.CollectExact(pat)
			}
			if len(got) != len(want) || (len(want) > 0 && !reflect.DeepEqual(got, want)) {
				bad("%v expected %q, got %q", pat, want, got)
			}

		case "list", "listexact", "matches":
			text := row.col(2)
			var want []wantEntry
			if err := json.Unmarshal([]byte(text), &want); err != nil {
				bad("the expected %s is not a JSON array of entries: %v", text, err)
				continue
			}
			var got []Entry[string]
			var err error
			switch row.op {
			case "list":
				got, err = r.List(pat)
			case "listexact":
				got, err = r.ListExact(pat)
			default:
				got = r.Matches(pat)
			}
			// A part that List refuses is in no shared row either.
			if err != nil {
				bad("%v expected %v, got the error %v", pat, want, err)
				continue
			}
			same := len(got) == len(want)
			for i := 0; same && i < len(want); i++ {
				same = got[i].Data == want[i].Data && rowValues(want[i].Pattern) &&
					mapsEqual(got[i].Pattern, want[i].Pattern)
			}
			if !same {
				// As JSON, so that the type of each value shows: 1 is not "1".
				bad("%s expected %s, got %s", asJSON(pat), asJSON(want), asJSON(got))
			}

		case "string":
			text := row.col(2)
			var want []string
			if err := json.Unmarshal([]byte(text), &want); err != nil {
				bad("the expected %s is not a JSON array of strings: %v", text, err)
				continue
			}
			var got []string
			if s := r.String(); s != "" {
				got = strings.Split(s, "\n")
			}
			if len(got) != len(want) || (len(want) > 0 && !reflect.DeepEqual(got, want)) {
				bad("expected %q, got %q", want, got)
			}

		default:
			bad("the operation is not known")
		}
	}
}

// mapsEqual reports whether two patterns have the same keys, each with a
// value of the same Go type and equal: the float64 1 is not the string
// "1".
func mapsEqual(a, b map[string]any) bool {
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

// runTSVDir runs every .tsv file in a directory, as a subtest each.
func runTSVDir(t *testing.T, dir string) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("Failed to read data dir: %v", err)
	}

	var files []string
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".tsv") {
			files = append(files, e.Name())
		}
	}
	sort.Strings(files)
	if len(files) == 0 {
		t.Fatalf("no .tsv files in %s", dir)
	}

	for _, file := range files {
		t.Run(strings.TrimSuffix(file, ".tsv"), func(t *testing.T) {
			rows, err := parseTSV(filepath.Join(dir, file))
			if err != nil {
				t.Fatalf("Failed to parse %s: %v", file, err)
			}
			runRows(rows, func(line int, format string, args ...any) {
				t.Errorf("L%d: "+format, append([]any{line}, args...)...)
			})
		})
	}
}

// The rows that both ports run. PATRUN_TSV_DIR names another directory of
// rows to run in their place.
func TestTSV(t *testing.T) {
	dir := os.Getenv("PATRUN_TSV_DIR")
	if dir == "" {
		dir = "../test/data"
	}
	runTSVDir(t, dir)
}

// The harness runs every operation of the rows, in each form, and fails on
// a row that does not hold, on an operation it does not know, and on an
// add with no data.
func TestTSVHarness(t *testing.T) {
	good := strings.Join([]string{
		"# the operations, as rows of their own",
		"add\t{\"a\":1}\tA1",
		"add\t{\"a\":1,\"b\":2}\tAB",
		"add\t{\"a\":9}\tA9",
		"add\t{\"a\":10}\tA10",
		"add\t{\"a\":\"1\"}\tS1",
		"add\t{\"a\":true}\tT",
		"add\t{}\tROOT",
		"find\t{\"a\":1,\"b\":2}\tAB",
		"find\t{\"a\":1.0,\"b\":\"2\"}\tA1",
		"find\t{\"a\":\"1\",\"b\":2}\tS1",
		"find\t{\"a\":true}\tT",
		"find\t{\"a\":\"true\"}\tROOT",
		"find\t{\"z\":1}\tROOT",
		"findexact\t{\"a\":1,\"c\":3}\tnull",
		"get\t{\"a\":1}\tA1",
		"get\t{\"a\":\"1\"}\tS1",
		"collect\t{\"a\":1,\"b\":2}\t[\"ROOT\",\"A1\",\"AB\"]",
		"collectexact\t{\"a\":1}\t[\"A1\"]",
		"list\t{\"b\":\"*\"}\t[{\"pattern\":{\"a\":1,\"b\":2},\"data\":\"AB\"}]",
		"listexact\t{\"a\":\"*\"}\t[{\"pattern\":{\"a\":1},\"data\":\"A1\"},{\"pattern\":{\"a\":9},\"data\":\"A9\"},{\"pattern\":{\"a\":10},\"data\":\"A10\"},{\"pattern\":{\"a\":true},\"data\":\"T\"},{\"pattern\":{\"a\":\"1\"},\"data\":\"S1\"}]",
		"listexact\t{}\t[{\"pattern\":{},\"data\":\"ROOT\"}]",
		"matches\t{\"a\":1,\"b\":2}\t[{\"pattern\":{\"a\":1,\"b\":2},\"data\":\"AB\"},{\"pattern\":{\"a\":1},\"data\":\"A1\"},{\"pattern\":{},\"data\":\"ROOT\"}]",
		"matches\t{\"z\":1}\t[{\"pattern\":{},\"data\":\"ROOT\"}]",
		"string\t{}\t[\" -> <ROOT>\",\"a=1 -> <A1>\",\"a=1, b=2 -> <AB>\",\"a=9 -> <A9>\",\"a=10 -> <A10>\",\"a=true -> <T>\",\"a=\\\"1\\\" -> <S1>\"]",
		"remove\t{\"a\":9}\ttrue",
		"remove\t{\"a\":9}\tfalse",
		"remove\t{\"a\":10}",
		"remove\t{\"a\":10}\t",
		"remove\t{\"a\":\"1\"}\ttrue",
		"remove\t{\"a\":true}\ttrue",
		"refuse\t{\"\":\"1\"}\tE",
		"refuse\t{\"a\":null}\tE",
		"refuse\t{\"a\":[1]}\tE",
		"refuse\t{\"a\":{}}\tE",
		"clear\t{}\t\t{\"gex\":[\"a\"],\"interval\":[\"n\"]}",
		"add\t{\"a\":\"x*\"}\tGLOB",
		"add\t{\"b\":\"x*\"}\tTEXT",
		"add\t{\"n\":\"[1,2]\"}\tRANGE",
		"add\t{\"m\":\"[1,2]\"}\tBRACKETS",
		"find\t{\"a\":\"xy\"}\tGLOB",
		"find\t{\"b\":\"xy\"}\tnull",
		"find\t{\"b\":\"x*\"}\tTEXT",
		"find\t{\"n\":1.5}\tRANGE",
		"find\t{\"n\":\"1.5\"}\tnull",
		"find\t{\"m\":1.5}\tnull",
		"string\t{}\t[\"a~x* -> <GLOB>\",\"b=x* -> <TEXT>\",\"m=[1,2] -> <BRACKETS>\",\"n~[1,2] -> <RANGE>\"]",
		"clear\t{}\t\t{\"gex\":true,\"interval\":false,\"order\":[\"b\"]}",
		"add\t{\"a\":\"x*\"}\tA",
		"add\t{\"b\":\"y\"}\tB",
		"matches\t{\"a\":\"xx\",\"b\":\"y\"}\t[{\"pattern\":{\"b\":\"y\"},\"data\":\"B\"},{\"pattern\":{\"a\":\"x*\"},\"data\":\"A\"}]",
		"clear",
		"string\t{}\t[]",
		"",
	}, "\n")

	// Each of these fails, on its last line alone.
	bad := []string{
		"add\t{\"a\":\"1\"}",
		"add\t{\"a\":\"1\"}\tnull",
		"nosuch\t{}",
		"find\t{\"a\":null}\tnull",
		"find\t[1]\tnull",
		"add\t{\"a\":[1]}\tA",
		"add\t{\"a\":1}\tA1\nfind\t{\"a\":\"1\"}\tA1",
		"add\t{\"a\":\"1\"}\tA1\nfind\t{\"a\":1}\tA1",
		"add\t{\"a\":1}\tA1\nlist\t{}\t[{\"pattern\":{\"a\":\"1\"},\"data\":\"A1\"}]",
		"add\t{\"a\":\"1\"}\tA1\nlist\t{}\t[{\"pattern\":{\"a\":1},\"data\":\"A1\"}]",
		"add\t{\"a\":1}\tA1\nlist\t{}\t[{\"pattern\":{\"a\":[1]},\"data\":\"A1\"}]",
		"add\t{\"a\":1}\tA1\nstring\t{}\t[\"a=\\\"1\\\" -> <A1>\"]",
		"add\t{\"a\":\"1\"}\tA1\nfind\t{\"a\":\"1\"}\tB",
		"find\t{\"a\":\"1\"}\tnull\textra",
		"get\t{\"\":\"1\"}\tA",
		"get\t{\"\":\"1\"}\tnull",
		"collect\t{}\t[\"A\"]",
		"collect\t{}\t[]\t[]",
		"collect\t{}\tnot json",
		"list\t{}\t[{\"pattern\":{\"a\":\"1\"},\"data\":\"A\"}]",
		"list\t{\"\":\"1\"}\t[{\"pattern\":{\"a\":\"1\"},\"data\":\"A\"}]",
		"list\t{\"\":\"1\"}\t[]",
		"listexact\t{\"\":\"1\"}\t[]",
		"listexact\t{}\t[{\"pattern\":{},\"data\":\"A\"}]",
		"matches\t{}\t[{\"pattern\":{},\"data\":\"A\"}]",
		"string\t{}\t[\"x\"]",
		"add\t{\"a\":\"1\"}\tA\nremove\t{\"a\":\"1\"}\tfalse",
		"remove\t{\"a\":\"1\"}\ttrue",
		"remove\t{\"a\":\"1\"}\tyes",
		"remove\t{\"a\":\"1\"}\t\ttrue",
		"refuse\t{\"a\":\"1\"}\tA",
		"refuse\t{\"a\":1}\tA",
		"clear\t{}\t\t{\"gex\":\"yes\"}",
		"clear\t{}\t\t{\"customiser\":true}",
		"clear\t{}\t\t{\"order\":[\"a\",\"a\"]}",
		"clear\t{}\t\t{\"gex\":true}\t{\"gex\":true}",
	}

	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "good.tsv"), []byte(good), 0o600); err != nil {
		t.Fatal(err)
	}
	rows, err := parseTSV(filepath.Join(dir, "good.tsv"))
	if err != nil {
		t.Fatal(err)
	}
	runRows(rows, func(line int, format string, args ...any) {
		t.Errorf("good.tsv L%d: "+format, append([]any{line}, args...)...)
	})

	for i, text := range bad {
		name := filepath.Join(dir, fmt.Sprintf("bad%d.tsv", i))
		if err := os.WriteFile(name, []byte(text+"\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		rows, err := parseTSV(name)
		if err != nil {
			t.Fatal(err)
		}
		var failed []int
		runRows(rows, func(line int, format string, args ...any) { failed = append(failed, line) })
		last := strings.Count(text, "\n") + 1
		if len(failed) != 1 || failed[0] != last {
			t.Errorf("%q: expected the harness to fail on line %d alone, got %v", text, last, failed)
		}
	}
}

// refPattern is a pattern as the reference search of TestMostSpecificReference
// sees it.
type refPattern struct {
	name string
	pat  map[string]any
	keys []string
}

func patternName(pat map[string]any) string {
	keys := make([]string, 0, len(pat))
	for k := range pat {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, len(keys))
	for i, k := range keys {
		val, _ := valueOf(pat[k])
		parts[i] = k + "=" + val.text()
	}
	return strings.Join(parts, ",")
}

// TestMostSpecificReference compares Find, FindExact, Collect and Matches
// with a search of every pattern, over many small random sets of patterns.
func TestMostSpecificReference(t *testing.T) {
	rnd := rand.New(rand.NewSource(20261127))
	names := []string{"a", "b", "c", "d", "e"}

	randomMap := func(max int, vals []any) map[string]any {
		m := map[string]any{}
		for n := rnd.Intn(max + 1); n > 0; n-- {
			m[names[rnd.Intn(len(names))]] = vals[rnd.Intn(len(vals))]
		}
		return m
	}

	for _, useGex := range []bool{false, true} {
		// How a pattern's value matches, in ranking order: 0 exactly, 1 as
		// a glob, 2 as the star, which is the same with or without gex.
		// Only a string is a glob or the star.
		kind := func(fix any) int {
			text, isString := fix.(string)
			if isString && text == "*" {
				return 2
			}
			if isString && useGex && strings.ContainsAny(text, "*?") {
				return 1
			}
			return 0
		}
		// A query's value that is not a value is as if the key were not
		// there. A glob takes strings alone, and an exact value the same
		// value, of the same type.
		matches := func(fix, val any, has bool) bool {
			v, ok := valueOf(val)
			if !has || !ok {
				return false
			}
			switch kind(fix) {
			case 2:
				return true
			case 1:
				text, isString := val.(string)
				return isString && gex.New(fix.(string)).Match(text)
			}
			f, _ := valueOf(fix)
			return f == v
		}

		vals := []any{"1", "2", "*", 1, 2.0, true, "true"}
		if useGex {
			vals = []any{"1", "2", "*", "1*", "?", "*1", "1?", "?*", "*1*", "**", "*?", 1, true, 10}
		}

		// Two globs for a key rank the narrower first, whatever the order of
		// adding: more fixed characters, then more ?s, then fewer *s, then
		// the earlier text. ** is a star itself and *? a question mark
		// itself, which are fixed characters.
		globLess := func(xv, yv any) bool {
			x, y := xv.(string), yv.(string)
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
			pr := newWith(t, Options{Gex: useGex})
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

				mustAdd(t, pr, pat, name)
				pats = append(pats, rp)
			}

			for q := 0; q < 6; q++ {
				// now and then a value that is the star's own text
				query := randomMap(5, []any{"1", "2", "1", "2", "1", "2", "*",
					1, 1.0, int8(2), true, false, "true", 10, nil, math.NaN(), []string{"1"}})
				querylen := 0
				for _, v := range query {
					if _, ok := valueOf(v); ok {
						querylen++
					}
				}

				var hits []refPattern
				for _, rp := range pats {
					ok := true
					for _, k := range rp.keys {
						val, has := query[k]
						ok = ok && matches(rp.pat[k], val, has)
					}
					if ok {
						hits = append(hits, rp)
					}
				}

				sort.SliceStable(hits, func(i, j int) bool {
					x, y := hits[i], hits[j]
					if len(x.keys) != len(y.keys) {
						return len(x.keys) > len(y.keys)
					}
					for n, k := range x.keys {
						if k != y.keys[n] {
							return k < y.keys[n]
						}
						if patternName(map[string]any{k: x.pat[k]}) == patternName(map[string]any{k: y.pat[k]}) {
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
				if len(hits) > 0 {
					want = hits[0].name
				}
				if got := found(pr, query); got != want {
					t.Fatalf("find: expected %q, got %q: %s", want, got, where)
				}

				// Matches gives the patterns in the order of the reference.
				var ordered []string
				for _, rp := range hits {
					ordered = append(ordered, rp.name)
				}
				var matched []string
				for _, e := range pr.Matches(query) {
					if patternName(e.Pattern) != e.Data {
						t.Fatalf("matches: the pattern %v holds %q: %s", e.Pattern, e.Data, where)
					}
					matched = append(matched, e.Data)
				}
				if strings.Join(matched, ";") != strings.Join(ordered, ";") {
					t.Fatalf("matches: expected %v, got %v: %s", ordered, matched, where)
				}

				want = "null"
				for _, rp := range hits {
					if len(rp.keys) == querylen {
						want = rp.name
						break
					}
				}
				got := "null"
				if res, ok := pr.FindExact(query); ok {
					got = res
				}
				if got != want {
					t.Fatalf("findexact: expected %q, got %q: %s", want, got, where)
				}

				all := append([]string{}, ordered...)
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
	pr := newWith(t, Options{Gex: true})
	bad := "\xff*"
	mustAdd(t, pr, map[string]any{"a": bad}, "BAD")

	if r := found(pr, map[string]any{"a": bad}); r != "BAD" {
		t.Errorf("Find(a=%q) expected BAD, got %v", bad, r)
	}
	if r := found(pr, map[string]any{"a": "\xffx"}); r != "null" {
		t.Errorf("Find(a=%q) expected no match, got %q", "\xffx", r)
	}
	if l := mustList(t, pr, nil); len(l) != 1 || l[0].Data != "BAD" {
		t.Errorf("List() expected the pattern, got %v", l)
	}
	if got := mustGet(t, pr, map[string]any{"a": bad}); got != "BAD" {
		t.Errorf("Get(a=%q) expected BAD, got %q", bad, got)
	}
}

// A glob whose regexp is too large to compile is an exact value, and
// adding it does not panic. Get, List and Remove still find it. The
// regexp takes seconds to refuse, so -short leaves this out.
func TestGexTooLarge(t *testing.T) {
	if testing.Short() {
		t.Skip("compiling a glob of two million characters takes seconds")
	}
	huge := strings.Repeat("*a", 1000000)

	pr := newWith(t, Options{Gex: true})
	mustAdd(t, pr, map[string]any{"a": huge}, "HUGE")
	if pr.top.g != nil {
		t.Fatalf("the regexp package compiled the huge glob, so this test tests nothing")
	}
	mustAdd(t, pr, map[string]any{"a": "x*"}, "GLOB")

	if got := found(pr, map[string]any{"a": huge}); got != "HUGE" {
		t.Errorf("Find of the huge glob's own text expected HUGE, got %q", got)
	}
	if got := found(pr, map[string]any{"a": "xy"}); got != "GLOB" {
		t.Errorf("Find(a=xy) expected GLOB, got %q", got)
	}
	if got := mustGet(t, pr, map[string]any{"a": huge}); got != "HUGE" {
		t.Errorf("Get of the huge glob expected HUGE, got %q", got)
	}
	if got := datas(mustList(t, pr, map[string]any{"a": huge})); got != "HUGE" {
		t.Errorf("List of the huge glob expected HUGE, got %q", got)
	}
	if !mustRemove(t, pr, map[string]any{"a": huge}) {
		t.Errorf("Remove of the huge glob expected true")
	}
	if got := datas(mustList(t, pr, nil)); got != "GLOB" {
		t.Errorf("List after Remove expected GLOB, got %q", got)
	}
}

// The star is stored as a value, with or without gex, which makes no
// matcher for it, and it reads after the exact values, as it ranks.
func TestStar(t *testing.T) {
	if mv, ok := makeGlob("*"); ok || mv != nil {
		t.Errorf("makeGlob made a glob of the star")
	}
	if _, ok := makeGlob("**"); !ok {
		t.Errorf("makeGlob made no glob of **")
	}

	for _, opts := range []Options{{}, {Gex: true}, {Interval: true}} {
		pm := newWith(t, opts)
		mustAdd(t, pm, map[string]any{"c": "*"}, "CS")
		mustAdd(t, pm, map[string]any{"a": "*"}, "AS")
		mustAdd(t, pm, map[string]any{"a": "1"}, "A1")
		mustAdd(t, pm, map[string]any{"a": "*", "c": "*"}, "ASCS")
		mustAdd(t, pm, map[string]any{"b": "*"}, "BS")

		if pm.top.g != nil {
			t.Errorf("%+v: a matcher was made for the star", opts)
		}

		want := "a=\"1\" -> <A1>\na=* -> <AS>\na=*, c=* -> <ASCS>\nb=* -> <BS>\nc=* -> <CS>"
		if got := pm.String(); got != want {
			t.Errorf("%+v: String() expected %q, got %q", opts, want, got)
		}

		finds := []struct {
			query map[string]any
			want  string
		}{
			{map[string]any{"a": "1"}, "A1"},
			{map[string]any{"a": "2"}, "AS"},
			{map[string]any{"a": 1}, "AS"},
			{map[string]any{"a": 2.5}, "AS"},
			{map[string]any{"a": true}, "AS"},
			{map[string]any{"a": false}, "AS"},
			{map[string]any{"a": nil}, "null"},
			{map[string]any{"a": math.NaN()}, "null"},
			{map[string]any{"a": []string{"1"}}, "null"},
			{map[string]any{"a": nil, "b": 0}, "BS"},
			{map[string]any{"a": ""}, "AS"},
			{map[string]any{"a": "*"}, "AS"},
			{map[string]any{"b": "2"}, "BS"},
			{map[string]any{"c": "2"}, "CS"},
			{map[string]any{"a": "2", "b": "2"}, "AS"},
			{map[string]any{"b": "2", "c": "2"}, "BS"},
			{map[string]any{"a": "2", "c": "2"}, "ASCS"},
			{map[string]any{"a": "1", "c": "2"}, "ASCS"},
			{map[string]any{"d": "2"}, "null"},
			{map[string]any{}, "null"},
		}
		for _, f := range finds {
			if got := found(pm, f.query); got != f.want {
				t.Errorf("%+v: Find(%v) expected %q, got %q", opts, f.query, f.want, got)
			}
		}

		got := strings.Join(pm.Collect(map[string]any{"a": "1", "b": "2", "c": "2"}), ",")
		if got != "A1,AS,ASCS,BS,CS" {
			t.Errorf("%+v: Collect expected A1,AS,ASCS,BS,CS, got %s", opts, got)
		}

		if got := datas(mustList(t, pm, map[string]any{"a": "*"})); got != "A1,AS,ASCS" {
			t.Errorf("%+v: List(a=*) expected A1,AS,ASCS, got %v", opts, got)
		}
	}
}

// A pattern is a map that is not nil, with no key that is the empty
// string. Add, Get and Remove refuse anything else with an error, and
// leave the router as it was. A query may be any map: nothing matches a
// nil one, and a key that is the empty string is one that no pattern has.
func TestPatternsAreMaps(t *testing.T) {
	for _, opts := range []Options{{}, {Gex: true}, {Interval: true}} {
		pm := newWith(t, opts)
		mustAdd(t, pm, map[string]any{}, "ROOT")
		mustAdd(t, pm, map[string]any{"a": "1"}, "A")
		before := pm.String()

		refused := []struct {
			name string
			fn   func() error
			is   error
			want string
		}{
			{"Add(nil)", func() error { return pm.Add(nil, "X") }, ErrNilPattern,
				"patrun: Add: the pattern must be a map, not nil"},
			{"Remove(nil)", func() error { _, err := pm.Remove(nil); return err }, ErrNilPattern,
				"patrun: Remove: the pattern must be a map, not nil"},
			{"Get(nil)", func() error { _, _, err := pm.Get(nil); return err }, ErrNilPattern,
				"patrun: Get: the pattern must be a map, not nil"},
			{"Add(empty key)", func() error { return pm.Add(map[string]any{"": "1"}, "X") }, ErrEmptyKey,
				"patrun: Add: the pattern must not have the empty string as a key"},
			{"Add(empty key, a)", func() error { return pm.Add(map[string]any{"": "1", "a": "1"}, "X") }, ErrEmptyKey,
				"patrun: Add: the pattern must not have the empty string as a key"},
			{"Add(empty key, empty value)", func() error { return pm.Add(map[string]any{"": ""}, "X") }, ErrEmptyKey,
				"patrun: Add: the pattern must not have the empty string as a key"},
			{"Remove(empty key)", func() error { _, err := pm.Remove(map[string]any{"": "1", "a": "1"}); return err }, ErrEmptyKey,
				"patrun: Remove: the pattern must not have the empty string as a key"},
			{"Get(empty key)", func() error { _, _, err := pm.Get(map[string]any{"": "1"}); return err }, ErrEmptyKey,
				"patrun: Get: the pattern must not have the empty string as a key"},
			{"List(empty key)", func() error { _, err := pm.List(map[string]any{"": "1"}); return err }, ErrEmptyKey,
				"patrun: List: the pattern must not have the empty string as a key"},
			{"List(empty key, a)", func() error { _, err := pm.List(map[string]any{"": "*", "a": "1"}); return err }, ErrEmptyKey,
				"patrun: List: the pattern must not have the empty string as a key"},
			{"ListExact(empty key)", func() error { _, err := pm.ListExact(map[string]any{"": "1"}); return err }, ErrEmptyKey,
				"patrun: ListExact: the pattern must not have the empty string as a key"},
			{"Add(empty key, nil)", func() error { return pm.Add(map[string]any{"": nil}, "X") }, ErrEmptyKey,
				"patrun: Add: the pattern must not have the empty string as a key"},
			{"Add(nil value)", func() error { return pm.Add(map[string]any{"a": nil}, "X") }, ErrValue,
				`patrun: Add: the value of the key "a" must be a string, a number or a boolean, not nil`},
			{"Add(two values that are not)", func() error { return pm.Add(map[string]any{"b": nil, "a": math.NaN(), "c": 1}, "X") }, ErrValue,
				`patrun: Add: the value of the key "a" must be a string, a number or a boolean, not the float64 NaN`},
			{"Remove(+Inf)", func() error { _, err := pm.Remove(map[string]any{"a": math.Inf(1)}); return err }, ErrValue,
				`patrun: Remove: the value of the key "a" must be a string, a number or a boolean, not the float64 +Inf`},
			{"Get(-Inf)", func() error { _, _, err := pm.Get(map[string]any{"a": float32(math.Inf(-1))}); return err }, ErrValue,
				`patrun: Get: the value of the key "a" must be a string, a number or a boolean, not the float32 -Inf`},
			{"List(slice)", func() error { _, err := pm.List(map[string]any{"a": []string{"1"}}); return err }, ErrValue,
				`patrun: List: the value of the key "a" must be a string, a number or a boolean, not a value of type []string`},
			{"ListExact(int64)", func() error { _, err := pm.ListExact(map[string]any{"a": int64(1<<53 + 1)}); return err }, ErrValue,
				`patrun: ListExact: the value of the key "a" must be a string, a number or a boolean, not the int64 9007199254740993, which a float64 cannot hold exactly`},
		}
		for _, r := range refused {
			err := r.fn()
			if err == nil || err.Error() != r.want || !errors.Is(err, r.is) {
				t.Errorf("%+v: %s expected the error %q, got %v", opts, r.name, r.want, err)
			}
		}
		if after := pm.String(); after != before {
			t.Errorf("%+v: a refused pattern changed the router from %q to %q", opts, before, after)
		}

		// Nothing matches a nil query, not even the empty pattern.
		if res, ok := pm.Find(nil); ok || res != "" {
			t.Errorf("%+v: Find(nil) expected no match", opts)
		}
		if res, ok := pm.FindExact(nil); ok || res != "" {
			t.Errorf("%+v: FindExact(nil) expected no match", opts)
		}
		if got := pm.Collect(nil); len(got) != 0 {
			t.Errorf("%+v: Collect(nil) expected nothing, got %v", opts, got)
		}
		if got := pm.Matches(nil); len(got) != 0 {
			t.Errorf("%+v: Matches(nil) expected nothing, got %v", opts, got)
		}
		if got := found(pm, map[string]any{}); got != "ROOT" {
			t.Errorf("%+v: Find({}) expected ROOT", opts)
		}

		// List takes nil for no part.
		if got := mustList(t, pm, nil); len(got) != 2 {
			t.Errorf("%+v: List(nil) expected both patterns, got %v", opts, got)
		}

		// A query's empty key is passed over by Find, and is a key that no
		// pattern has, so FindExact finds nothing.
		if got := found(pm, map[string]any{"": "x", "a": "1"}); got != "A" {
			t.Errorf("%+v: Find(empty key, a=1) expected A", opts)
		}
		if res, ok := pm.FindExact(map[string]any{"": "x", "a": "1"}); ok || res != "" {
			t.Errorf("%+v: FindExact(empty key, a=1) expected no match", opts)
		}
		if got := strings.Join(pm.Collect(map[string]any{"": "x", "a": "1"}), ","); got != "ROOT,A" {
			t.Errorf("%+v: Collect(empty key, a=1) expected ROOT,A, got %s", opts, got)
		}
	}

	// The pattern that was lost before: with a key that is the empty string,
	// it was found until another pattern was added.
	pm := New[string]()
	if err := pm.Add(map[string]any{"": "1"}, "EMPTY"); !errors.Is(err, ErrEmptyKey) {
		t.Errorf("Add of a pattern with an empty key should be refused, got %v", err)
	}
	mustAdd(t, pm, map[string]any{"a": "1"}, "A")
	if got := pm.String(); got != `a="1" -> <A>` {
		t.Errorf("String() expected only a=1, got %q", got)
	}

	// The empty string is still a value.
	mustAdd(t, pm, map[string]any{"a": ""}, "A-EMPTY")
	if got := found(pm, map[string]any{"a": ""}); got != "A-EMPTY" {
		t.Errorf("Find(a=\"\") expected A-EMPTY")
	}
}

// shape writes out every node of the tree, the ones that hold no data too,
// with the reach of each and its count of branches by reach, so that two trees can be compared for what was
// made in them. A nil node is an empty one.
func shape[T any](km *keymap[T]) string {
	return shapeWith(km, false)
}

// shapeWith is shape, with each interval written as its tests and numbers,
// and not as it was last spelled, if bySense.
func shapeWith[T any](km *keymap[T], bySense bool) string {
	if km == nil {
		km = &keymap[T]{}
	}
	var b strings.Builder
	shapeOf(&b, km, bySense)
	return b.String()
}

func shapeOf[T any](b *strings.Builder, km *keymap[T], bySense bool) {
	b.WriteString("{")
	if km.has {
		fmt.Fprintf(b, "d=%v;", km.d)
	}
	if km.v != nil {
		b.WriteString("k=" + km.k + ";")
		vals := make([]value, 0, km.valueCount())
		km.values(func(val value, _ *keymap[T]) { vals = append(vals, val) })
		sort.Slice(vals, func(i, j int) bool { return vals[i].compare(vals[j]) < 0 })
		for _, val := range vals {
			b.WriteString("v[" + val.text() + "]=")
			shapeOf(b, km.get(val), bySense)
			b.WriteString(";")
		}
		for _, held := range km.g {
			text := held.mv.fix()
			if iv, ok := held.mv.(*intervalMatchValue); ok && bySense {
				text = fmt.Sprintf("%+v", iv.meta)
			}
			b.WriteString("g[" + text + "]=")
			shapeOf(b, held.node, bySense)
			b.WriteString(";")
		}
		if (km.a != nil) != (km.v[star] != nil) || (km.a != nil && km.a != km.v[star]) {
			b.WriteString("BAD STAR;")
		}
	} else if km.k != "" || km.g != nil || km.a != nil {
		b.WriteString("BAD KEY;")
	}
	if km.s != nil {
		b.WriteString("s=")
		shapeOf(b, km.s, bySense)
		b.WriteString(";")
	}
	fmt.Fprintf(b, "m=%d;n=%d", km.m, km.n)
	if km.c != nil {
		fmt.Fprintf(b, ";c=%v", *km.c)
	}
	b.WriteString("}")
}

// Remove looks for the pattern's own node, so a pattern that was never
// added changes nothing, makes nothing in the tree, and gives false.
func TestRemoveWhatWasNeverAdded(t *testing.T) {
	for _, opts := range []Options{{}, {Gex: true}, {Interval: true}} {
		pm := newWith(t, opts)
		mustAdd(t, pm, map[string]any{"b": "2"}, "B")
		mustAdd(t, pm, map[string]any{"b": "2", "d": "4"}, "BD")
		mustAdd(t, pm, map[string]any{"b": "*", "c": "3"}, "BSC")
		before := shape(pm.top)

		never := []map[string]any{
			{},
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
			if mustRemove(t, pm, pat) {
				t.Errorf("%+v: Remove(%v) gave true for a pattern that holds nothing", opts, pat)
			}
			if after := shape(pm.top); after != before {
				t.Errorf("%+v: Remove(%v) changed the tree from %s to %s", opts, pat, before, after)
			}
		}

		// Remove clears the pattern it is given, and no other.
		if !mustRemove(t, pm, map[string]any{"b": "2"}) {
			t.Errorf("%+v: Remove(b=2) expected true", opts)
		}
		if mustRemove(t, pm, map[string]any{"b": "2"}) {
			t.Errorf("%+v: Remove(b=2) a second time expected false", opts)
		}
		if got := found(pm, map[string]any{"b": "2"}); got != "null" {
			t.Errorf("%+v: Find(b=2) after Remove(b=2) expected null, got %s", opts, got)
		}
		if got := found(pm, map[string]any{"b": "2", "d": "4"}); got != "BD" {
			t.Errorf("%+v: Find(b=2,d=4) expected BD, got %s", opts, got)
		}
		if got := found(pm, map[string]any{"b": "9", "c": "3"}); got != "BSC" {
			t.Errorf("%+v: Find(b=9,c=3) expected BSC, got %s", opts, got)
		}

		// The empty string is data, and the empty pattern can be removed.
		mustAdd(t, pm, map[string]any{}, "")
		if res, ok := pm.Find(map[string]any{"z": "1"}); !ok || res != "" {
			t.Errorf("%+v: Find(z=1) expected the empty pattern's empty data", opts)
		}
		if l := mustList(t, pm, nil); len(l) != 3 || l[0].Data != "" || len(l[0].Pattern) != 0 {
			t.Errorf("%+v: List(nil) expected the empty pattern first, got %v", opts, l)
		}
		if !mustRemove(t, pm, map[string]any{}) {
			t.Errorf("%+v: Remove({}) expected true", opts)
		}
		if _, ok := pm.Find(map[string]any{"z": "1"}); ok {
			t.Errorf("%+v: Find(z=1) expected no match once the empty pattern is removed", opts)
		}
	}

	// A matcher's value is removed as the value it is.
	pm := newWith(t, Options{Gex: true, Interval: true})
	mustAdd(t, pm, map[string]any{"a": "x*"}, "GLOB")
	mustAdd(t, pm, map[string]any{"a": "x1"}, "EXACT")
	mustAdd(t, pm, map[string]any{"a": "*"}, "STAR")
	mustAdd(t, pm, map[string]any{"n": ">10"}, "OVER")

	for _, c := range []struct {
		remove  map[string]any
		removed bool
		query   map[string]any
		want    string
	}{
		{map[string]any{"a": "x?"}, false, map[string]any{"a": "x2"}, "GLOB"},
		{map[string]any{"a": "x*"}, true, map[string]any{"a": "x2"}, "STAR"},
		{map[string]any{"a": "*"}, true, map[string]any{"a": "x2"}, "null"},
		{map[string]any{"a": "x2"}, false, map[string]any{"a": "x1"}, "EXACT"},
		{map[string]any{"n": ">11"}, false, map[string]any{"n": 20}, "OVER"},
		{map[string]any{"n": 11}, false, map[string]any{"n": 20}, "OVER"},
		{map[string]any{"n": "> 10"}, true, map[string]any{"n": 20}, "null"},
	} {
		if got := mustRemove(t, pm, c.remove); got != c.removed {
			t.Errorf("Remove(%v) expected %v, got %v", c.remove, c.removed, got)
		}
		if got := found(pm, c.query); got != c.want {
			t.Errorf("after Remove(%v), Find(%v) expected %s, got %s", c.remove, c.query, c.want, got)
		}
	}
}

// CollectExact gives the data of every pattern that matches the query and
// has every key of it, in the order of Find: the exact value, then the
// matchers' values in their order, then the star.
func TestCollectExact(t *testing.T) {
	pm := newWith(t, Options{Gex: true})
	mustAdd(t, pm, map[string]any{}, "ROOT")
	mustAdd(t, pm, map[string]any{"a": "*"}, "STAR")
	mustAdd(t, pm, map[string]any{"a": "1*"}, "GLOB-1")
	mustAdd(t, pm, map[string]any{"a": "12"}, "EXACT")
	mustAdd(t, pm, map[string]any{"a": "*2"}, "GLOB-2")
	mustAdd(t, pm, map[string]any{"a": "12", "b": "1"}, "LONGER")

	cases := []struct {
		query map[string]any
		want  string
	}{
		// The two globs are alike in every count, so they come in the
		// order of their text, *2 before 1*, and not as they were added.
		{map[string]any{"a": "12"}, "EXACT,GLOB-2,GLOB-1,STAR"},
		{map[string]any{"a": "13"}, "GLOB-1,STAR"},
		{map[string]any{"a": "x"}, "STAR"},
		{map[string]any{"a": "12", "b": "1"}, "LONGER"},
		{map[string]any{"a": "12", "b": "2"}, ""},
		{map[string]any{"b": "1"}, ""},
		{map[string]any{}, "ROOT"},
		{nil, ""},
	}
	for _, c := range cases {
		all := pm.CollectExact(c.query)
		if got := strings.Join(all, ","); got != c.want {
			t.Errorf("CollectExact(%v) expected %q, got %q", c.query, c.want, got)
		}

		// Its first is what FindExact gives.
		res, ok := pm.FindExact(c.query)
		if ok != (len(all) > 0) || (ok && res != all[0]) {
			t.Errorf("FindExact(%v) disagrees with CollectExact %v", c.query, all)
		}
	}
}

// An interval is the same as itself, so adding one twice replaces its data,
// and Remove finds it. Before, an interval with one number, such as =12,
// was never the same as itself: its second number is NaN, which is not
// equal to NaN. Adding it twice kept both, and Find gave the first.
func TestIntervalAddedTwice(t *testing.T) {
	for _, interval := range []string{"=12", "==12", "<12", ">=12", "[1,3]", "10..20"} {
		a, _ := makeInterval(interval)
		b, _ := makeInterval(interval)
		if a == nil || b == nil || !a.same(b) {
			t.Errorf("%s: an interval should be the same as itself", interval)
		}

		pm := newWith(t, Options{Interval: true})
		mustAdd(t, pm, map[string]any{"a": interval}, "FIRST")
		mustAdd(t, pm, map[string]any{"a": interval, "b": 1}, "LONGER")
		mustAdd(t, pm, map[string]any{"a": interval}, "SECOND")

		want := "a~" + interval + " -> <SECOND>\na~" + interval + ", b=1 -> <LONGER>"
		if got := pm.String(); got != want {
			t.Errorf("%s: String() expected %q, got %q", interval, want, got)
		}

		if !mustRemove(t, pm, map[string]any{"a": interval}) {
			t.Errorf("%s: Remove expected true", interval)
		}
		want = "a~" + interval + ", b=1 -> <LONGER>"
		if got := pm.String(); got != want {
			t.Errorf("%s: String() after Remove expected %q, got %q", interval, want, got)
		}
	}

	twelve, _ := makeInterval("=12")
	thirteen, _ := makeInterval("=13")
	if twelve.same(thirteen) {
		t.Errorf("=12 and =13 should not be the same")
	}
}

// MarshalJSON writes the entries of List, as the npm package's toJSON
// gives them. The text depends on the patterns alone.
func TestMarshalJSON(t *testing.T) {
	text := func(r *Router[string]) string {
		t.Helper()
		b, err := json.Marshal(r)
		if err != nil {
			t.Fatalf("json.Marshal: %v", err)
		}
		return string(b)
	}

	if got := text(New[string]()); got != `[]` {
		t.Errorf("an empty router expected [], got %s", got)
	}
	var zero Router[string]
	if got := text(&zero); got != `[]` {
		t.Errorf("a zero router expected [], got %s", got)
	}

	plain := New[string]()
	mustAdd(t, plain, map[string]any{}, "ROOT")
	mustAdd(t, plain, map[string]any{"a": "1"}, "A")
	mustAdd(t, plain, map[string]any{"a": "1", "b": "2"}, "AB")
	mustAdd(t, plain, map[string]any{"b": "2"}, "B")
	mustAdd(t, plain, map[string]any{"a": "*"}, "AS")
	mustAdd(t, plain, map[string]any{"c": `"q"`}, "Q")
	mustAdd(t, plain, map[string]any{"a": 1, "d": true}, "NUM")
	mustAdd(t, plain, map[string]any{"a": -0.0}, "ZERO")
	mustAdd(t, plain, map[string]any{"a": 1e21}, "BIG")
	mustAdd(t, plain, map[string]any{"a": 1e-7}, "SMALL")
	want := `[{"pattern":{},"data":"ROOT"},{"pattern":{"a":0},"data":"ZERO"},` +
		`{"pattern":{"a":1e-7},"data":"SMALL"},{"pattern":{"a":1,"d":true},"data":"NUM"},` +
		`{"pattern":{"a":1e+21},"data":"BIG"},{"pattern":{"a":"1"},"data":"A"},` +
		`{"pattern":{"a":"1","b":"2"},"data":"AB"},{"pattern":{"a":"*"},"data":"AS"},` +
		`{"pattern":{"b":"2"},"data":"B"},{"pattern":{"c":"\"q\""},"data":"Q"}]`
	if got := text(plain); got != want {
		t.Errorf("plain: expected\n%s\ngot\n%s", want, got)
	}

	// In a struct, the router is written once, as its entries.
	if b, err := json.Marshal(struct {
		R *Router[string] `json:"r"`
	}{plain}); err != nil || string(b) != `{"r":`+want+`}` {
		t.Errorf("in a struct expected {\"r\":%s}, got %s, %v", want, b, err)
	}

	// A key's matcher values are in ranking order, the narrower first: one
	// number, then an interval with two ends, then one that goes on for
	// ever. They were added in another order. encoding/json writes > as
	// \u003e, which JSON reads as >.
	both := newWith(t, Options{Gex: true, Interval: true})
	mustAdd(t, both, map[string]any{"a": "x*"}, "GLOB")
	mustAdd(t, both, map[string]any{"a": "x1"}, "EXACT")
	mustAdd(t, both, map[string]any{"a": "*"}, "STAR")
	mustAdd(t, both, map[string]any{"n": ">10"}, "OVER")
	mustAdd(t, both, map[string]any{"n": "=12", "z": 1}, "TWELVE")
	mustAdd(t, both, map[string]any{"n": "[1,3]"}, "IN")
	want = `[{"pattern":{"a":"x1"},"data":"EXACT"},{"pattern":{"a":"x*"},"data":"GLOB"},` +
		`{"pattern":{"a":"*"},"data":"STAR"},{"pattern":{"n":"=12","z":1},"data":"TWELVE"},` +
		`{"pattern":{"n":"[1,3]"},"data":"IN"},{"pattern":{"n":"\u003e10"},"data":"OVER"}]`
	if got := text(both); got != want {
		t.Errorf("matchers: expected\n%s\ngot\n%s", want, got)
	}

	// A key's values are written in the order of List: the numbers
	// ascending, then false and true, then the strings as text, a string of
	// digits among them, then the star, whatever the order of adding.
	wantText := `[{"pattern":{"a":-1},"data":"-1"},{"pattern":{"a":9},"data":"9"},` +
		`{"pattern":{"a":10},"data":"10"},{"pattern":{"a":100},"data":"100"},` +
		`{"pattern":{"a":false},"data":"false"},{"pattern":{"a":true},"data":"true"},` +
		`{"pattern":{"a":"-1"},"data":"\"-1\""},{"pattern":{"a":"10"},"data":"\"10\""},` +
		`{"pattern":{"a":"9"},"data":"\"9\""},` +
		`{"pattern":{"a":"b"},"data":"\"b\""},{"pattern":{"a":"x"},"data":"\"x\""},{"pattern":{"a":"*"},"data":"\"*\""}]`
	for _, order := range [][]any{
		{"x", "*", 10, "10", 9, "9", "b", true, 100, -1, false, "-1"},
		{"-1", false, -1, 100, "b", true, "9", 9, "10", 10, "*", "x"},
	} {
		ordered := New[string]()
		for _, val := range order {
			mustAdd(t, ordered, map[string]any{"a": val}, fmt.Sprintf("%#v", val))
		}
		if got := text(ordered); got != wantText {
			t.Errorf("after adding %v expected\n%s\ngot\n%s", order, wantText, got)
		}
	}

	// Data that cannot be written is an error, not a panic.
	ch := New[chan int]()
	mustAdd(t, ch, map[string]any{"a": "1"}, make(chan int))
	if _, err := json.Marshal(ch); err == nil {
		t.Errorf("json.Marshal of a channel expected an error")
	}
}

// What json.Marshal writes, json.Unmarshal reads back into a router with
// the same options, which then gives the same answers.
func TestJSONRoundTrip(t *testing.T) {
	keys := []string{"a", "b", "c", "srv"}
	vals := []any{"x", "y", "1", "2", "10", "*", "x*", "?y", ">1", "[1,5]", "", "é", "\"", "<b>",
		1, 2.5, int64(10), -0.0, 1e21, 1e-7, true, false, "true"}
	optsets := []Options{
		{},
		{Gex: true},
		{Interval: true},
		{Gex: true, Interval: true, Order: []string{"srv"}},
		{GexKeys: []string{"a"}, IntervalKeys: []string{"b", "c"}},
	}
	queries := []map[string]any{{}, {"a": "x"}, {"a": "xy", "b": "2"}, {"a": "1", "b": "y", "c": "10"}, {"srv": "x", "a": "*"},
		{"a": 1, "b": 2.5, "c": 10}, {"a": true, "b": 0}, {"a": false, "c": 1e21}}

	rng := rand.New(rand.NewSource(11))
	for round := 0; round < 300; round++ {
		opts := optsets[rng.Intn(len(optsets))]
		r := newWith(t, opts)
		for i, n := 0, rng.Intn(12); i < n; i++ {
			pat := map[string]any{}
			for j, pairs := 0, rng.Intn(4); j < pairs; j++ {
				pat[keys[rng.Intn(len(keys))]] = vals[rng.Intn(len(vals))]
			}
			mustAdd(t, r, pat, fmt.Sprintf("D%d", i))
		}

		b, err := json.Marshal(r)
		if err != nil {
			t.Fatalf("json.Marshal: %v", err)
		}

		back := newWith(t, opts)
		mustAdd(t, back, map[string]any{"old": "1"}, "REPLACED")
		if err := json.Unmarshal(b, back); err != nil {
			t.Fatalf("json.Unmarshal(%s): %v", b, err)
		}
		if back.String() != r.String() {
			t.Fatalf("%+v: the router read back is\n%s\nnot\n%s", opts, back.String(), r.String())
		}
		if shape(back.top) != shape(r.top) {
			t.Fatalf("%+v: the tree read back differs:\n%s\n%s", opts, shape(back.top), shape(r.top))
		}
		for _, q := range queries {
			if !reflect.DeepEqual(back.Matches(q), r.Matches(q)) {
				t.Fatalf("%+v: Matches(%v) differs after a round trip", opts, q)
			}
		}
		again, _ := json.Marshal(back)
		if string(again) != string(b) {
			t.Fatalf("written again: %s, not %s", again, b)
		}
	}

	// Into a zero value, and with data of another type.
	type point struct {
		X, Y int
	}
	r := New[point]()
	mustAdd(t, r, map[string]any{"a": 1}, point{1, 2})
	mustAdd(t, r, map[string]any{}, point{})
	b, err := json.Marshal(r)
	if err != nil || string(b) != `[{"pattern":{},"data":{"X":0,"Y":0}},{"pattern":{"a":1},"data":{"X":1,"Y":2}}]` {
		t.Fatalf("json.Marshal of points gave %s, %v", b, err)
	}
	var zero Router[point]
	if err := json.Unmarshal(b, &zero); err != nil {
		t.Fatalf("json.Unmarshal into a zero router: %v", err)
	}
	if p, ok := zero.Find(map[string]any{"a": 1}); !ok || p != (point{1, 2}) {
		t.Errorf("the zero router read back gave %v, %v", p, ok)
	}

	// The router in a struct, by value.
	var holder struct {
		R Router[string] `json:"r"`
	}
	if err := json.Unmarshal([]byte(`{"r":[{"pattern":{"a":"1"},"data":"A"}]}`), &holder); err != nil {
		t.Fatalf("json.Unmarshal into a struct: %v", err)
	}
	if got := found(&holder.R, map[string]any{"a": "1"}); got != "A" {
		t.Errorf("the router in a struct expected A, got %s", got)
	}
}

// UnmarshalJSON keeps the router's options, and changes nothing when it
// returns an error.
func TestUnmarshalJSON(t *testing.T) {
	r := newWith(t, Options{Gex: true, Order: []string{"b"}})
	mustAdd(t, r, map[string]any{"z": "1"}, "Z")
	before := shape(r.top)

	refused := []struct {
		text string
		is   error
	}{
		{`{}`, nil},
		{`[{"pattern":{"a":"1"},"data":"A"}`, nil},
		{`[{"pattern":{"a":[1]},"data":"A"}]`, ErrValue},
		{`[{"pattern":{"a":{}},"data":"A"}]`, ErrValue},
		{`[{"pattern":{"a":1e400},"data":"A"}]`, ErrValue},
		{`[{"pattern":{"a":null},"data":"A"}]`, ErrValue},
		{`[{"pattern":{"a":"1","b":null},"data":"A"}]`, ErrValue},
		{`[{"pattern":{"a":"1"},"data":"A"},{"pattern":{"c":null,"b":null},"data":"B"}]`, ErrValue},
		{`[{"pattern":{"a":"1"},"data":1}]`, nil},
		{`["x"]`, nil},
		{`[{"pattern":{"a":"1"},"data":"A"},{"pattern":null,"data":"B"}]`, ErrNilPattern},
		{`[{"pattern":{"a":"1"},"data":"A"},{"data":"B"}]`, ErrNilPattern},
		{`[null]`, ErrNilPattern},
		{`[{"pattern":{"":"1"},"data":"A"}]`, ErrEmptyKey},
		{`[{"pattern":{"a":"1"}}]`, ErrNoData},
		{``, nil},
	}
	for _, c := range refused {
		err := r.UnmarshalJSON([]byte(c.text))
		if err == nil || !strings.HasPrefix(err.Error(), "patrun: UnmarshalJSON: ") {
			t.Errorf("UnmarshalJSON(%s) expected an error, got %v", c.text, err)
		}
		if c.is != nil && !errors.Is(err, c.is) {
			t.Errorf("UnmarshalJSON(%s) expected %v, got %v", c.text, c.is, err)
		}
		if after := shape(r.top); after != before {
			t.Errorf("UnmarshalJSON(%s) changed the router from %s to %s", c.text, before, after)
		}
	}

	if err := r.UnmarshalJSON([]byte(" null ")); err != nil || shape(r.top) != before {
		t.Errorf("UnmarshalJSON(null) expected no change, got %v", err)
	}

	// A null is not the empty string, which a pattern can have as a value.
	// The error names the key, and of two the first in the order of their
	// text, whichever the map gives first.
	for i := 0; i < 20; i++ {
		err := r.UnmarshalJSON([]byte(`[{"pattern":{"a":"1"},"data":"A"},{"pattern":{"c":null,"b":null},"data":"B"}]`))
		want := `patrun: UnmarshalJSON: entry 1: the value of the key "b" must be a string, a number or a boolean, not null`
		if err == nil || err.Error() != want {
			t.Fatalf("UnmarshalJSON with null values expected %q, got %v", want, err)
		}
	}
	empty := New[string]()
	if err := empty.UnmarshalJSON([]byte(`[{"pattern":{"a":""},"data":"E"}]`)); err != nil {
		t.Fatalf("UnmarshalJSON with the empty string as a value: %v", err)
	}
	if got := found(empty, map[string]any{"a": ""}); got != "E" {
		t.Errorf("Find(a=) expected E, got %s", got)
	}

	// The options stay: x* is a glob, and b comes first.
	text := `[{"pattern":{"a":"x*"},"data":"GLOB"},{"pattern":{"a":"1"},"data":"A"},{"pattern":{"b":"1"},"data":"B"}]`
	if err := r.UnmarshalJSON([]byte(text)); err != nil {
		t.Fatalf("UnmarshalJSON: %v", err)
	}
	if got := found(r, map[string]any{"a": "xy"}); got != "GLOB" {
		t.Errorf("Find(a=xy) expected GLOB, got %s", got)
	}
	if got := found(r, map[string]any{"a": "1", "b": "1"}); got != "B" {
		t.Errorf("Find(a=1,b=1) expected B, by the key order, got %s", got)
	}
	if got := found(r, map[string]any{"z": "1"}); got != "null" {
		t.Errorf("the patterns before were not replaced: Find(z=1) gave %s", got)
	}

	// An empty array leaves an empty router.
	if err := r.UnmarshalJSON([]byte(`[]`)); err != nil || r.String() != "" {
		t.Errorf("UnmarshalJSON([]) expected an empty router, got %q, %v", r.String(), err)
	}

	// JSON null data is the zero value of T.
	p := New[*int]()
	if err := p.UnmarshalJSON([]byte(`[{"pattern":{"a":"1"},"data":null}]`)); err != nil {
		t.Fatalf("UnmarshalJSON with null data: %v", err)
	}
	if d, ok := p.Find(map[string]any{"a": "1"}); !ok || d != nil {
		t.Errorf("null data expected a nil pointer that is held, got %v, %v", d, ok)
	}

	var nilRouter *Router[string]
	if err := nilRouter.UnmarshalJSON([]byte(`[]`)); !errors.Is(err, ErrNilRouter) {
		t.Errorf("UnmarshalJSON on a nil router expected ErrNilRouter, got %v", err)
	}
}

// The same patterns, added in another order, make the same tree: over
// random sets of patterns with exact values, globs, intervals and stars,
// with and without a key order.
func TestTreeAnyOrderOfAdding(t *testing.T) {
	keys := []string{"a", "b", "c", "srv", "role", "cmd"}
	vals := []any{
		"x", "y", "xy", "z", "1", "2", "9", "10", "*", "x*", "?y", "x?", "*y*",
		">1", "[1,5]", "<=2", "1.0", "=2", "(0,10)",
		1, 2.0, int16(9), uint32(10), -0.0, 1.5, true, false,
	}
	optsets := []Options{
		{},
		{Gex: true},
		{Interval: true},
		{Gex: true, Interval: true},
		{Gex: true, Interval: true, Order: []string{"srv", "role"}},
		{Order: []string{"cmd"}},
		{GexKeys: []string{"a", "srv"}, IntervalKeys: []string{"b", "srv"}},
	}

	type added struct {
		pat  map[string]any
		data string
	}

	rng := rand.New(rand.NewSource(7))
	build := func(opts Options, adds []added) string {
		p := newWith(t, opts)
		for _, a := range adds {
			mustAdd(t, p, a.pat, a.data)
		}
		b, err := json.Marshal(p)
		if err != nil {
			t.Fatalf("json.Marshal: %v", err)
		}
		return shape(p.top) + "\n" + string(b) + "\n" + p.String()
	}

	for round := 0; round < 2000; round++ {
		opts := optsets[rng.Intn(len(optsets))]

		// Each pattern once, so that the last to be added does not count.
		seen := map[string]bool{}
		var adds []added
		for i, n := 0, 1+rng.Intn(16); i < n; i++ {
			pat := map[string]any{}
			for j, pairs := 0, rng.Intn(4); j < pairs; j++ {
				pat[keys[rng.Intn(len(keys))]] = vals[rng.Intn(len(vals))]
			}
			if name := patternName(pat); !seen[name] {
				seen[name] = true
				adds = append(adds, added{pat, fmt.Sprintf("D%d", i)})
			}
		}

		want := build(opts, adds)

		for again := 0; again < 2; again++ {
			other := append([]added(nil), adds...)
			rng.Shuffle(len(other), func(i, j int) { other[i], other[j] = other[j], other[i] })
			if got := build(opts, other); got != want {
				t.Fatalf("round %d, options %+v: the tree depends on the order of adding\n%s\n%s", round, opts, want, got)
			}
		}
	}
}

// A router that is no longer changed may be read by any number of
// goroutines at once, and so may a zero one. Run with -race, this fails if
// a read writes anything.
func TestReadsAtOnce(t *testing.T) {
	pm := newWith(t, Options{Gex: true, Interval: true})
	mustAdd(t, pm, map[string]any{}, "ROOT")
	mustAdd(t, pm, map[string]any{"a": "1"}, "A")
	mustAdd(t, pm, map[string]any{"a": "1", "b": "2"}, "AB")
	mustAdd(t, pm, map[string]any{"b": "*"}, "BS")
	mustAdd(t, pm, map[string]any{"a": "x*"}, "GLOB")
	mustAdd(t, pm, map[string]any{"n": ">10"}, "OVER")
	mustAdd(t, pm, map[string]any{"n": "[1,3]", "b": "2"}, "IN-B")

	var zero Router[string]

	queries := []map[string]any{
		{},
		{"a": "1"},
		{"a": "1", "b": "2"},
		{"a": "xyz"},
		{"b": "9"},
		{"n": 11},
		{"n": 2, "b": "2"},
		{"n": "2", "b": "2"},
		{"a": 1, "b": true},
		{"z": "1"},
		nil,
	}

	read := func(pm *Router[string]) string {
		var b strings.Builder
		for _, q := range queries {
			b.WriteString(found(pm, q) + "|")
			if res, ok := pm.FindExact(q); ok {
				b.WriteString(res)
			}
			b.WriteString("|" + strings.Join(pm.Collect(q), ",") + "|" + strings.Join(pm.CollectExact(q), ",") + "|")
			b.WriteString(datas(pm.Matches(q)) + ";")
		}
		for _, part := range []map[string]any{nil, {"b": "*"}, {"a": "x*"}, {"n": ">=1&<=3", "b": "*"}} {
			list, _ := pm.List(part)
			exact, _ := pm.ListExact(part)
			b.WriteString(datas(list) + "/" + datas(exact) + ";")
		}
		for _, q := range queries {
			if res, ok, _ := pm.Get(q); ok {
				b.WriteString(res)
			}
			b.WriteString("/")
		}
		if res, ok, _ := pm.Get(map[string]any{"n": ">=1&<=3", "b": "2"}); ok {
			b.WriteString(res)
		}
		b.WriteString(pm.String())
		text, _ := json.Marshal(pm)
		b.Write(text)
		return b.String()
	}

	want, wantZero := read(pm), read(&zero)

	var wg sync.WaitGroup
	for g := 0; g < 16; g++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 200; i++ {
				if got := read(pm); got != want {
					t.Errorf("a read at the same time as others gave %q, expected %q", got, want)
					return
				}
				if got := read(&zero); got != wantZero {
					t.Errorf("a read of a zero router at the same time as others gave %q, expected %q", got, wantZero)
					return
				}
			}
		}()
	}
	wg.Wait()

	if zero.top != nil {
		t.Errorf("reading a zero router wrote to it")
	}
}

// Options.Order names the keys that come first in a router's key order.
// Shared cases for both ports are in data/order.tsv, and the rows
// that the definition generates are in data/spec.tsv.
func TestKeyOrder(t *testing.T) {
	both := map[string]any{"cmd": "list", "srv": "user"}

	// Two patterns with one pair each match the query. With no order the
	// order of strings decides, and cmd comes before srv.
	for name, opts := range map[string]Options{
		"none":  {},
		"nil":   {Order: nil},
		"empty": {Order: []string{}},
		"gex":   {Gex: true, Order: []string{}},
	} {
		pm := newWith(t, opts)
		mustAdd(t, pm, map[string]any{"cmd": "list"}, "CMD")
		mustAdd(t, pm, map[string]any{"srv": "user"}, "SRV")
		if got := found(pm, both); got != "CMD" {
			t.Errorf("no order (%s): expected CMD, got %q", name, got)
		}
		if pm.top.k != "cmd" {
			t.Errorf("no order (%s): expected cmd as the first key of the tree, got %q", name, pm.top.k)
		}
	}

	first := newWith(t, Options{Order: []string{"srv"}})
	mustAdd(t, first, map[string]any{"cmd": "list"}, "CMD")
	mustAdd(t, first, map[string]any{"srv": "user"}, "SRV")
	if got := found(first, both); got != "SRV" {
		t.Errorf("order srv: expected SRV, got %q", got)
	}
	if got := strings.Join(first.Collect(both), ","); got != "SRV,CMD" {
		t.Errorf("order srv: Collect expected SRV,CMD, got %q", got)
	}

	// More pairs still come first, whatever their keys.
	mustAdd(t, first, map[string]any{"a": "1", "cmd": "list"}, "A-CMD")
	if got := found(first, map[string]any{"a": "1", "cmd": "list", "srv": "user"}); got != "A-CMD" {
		t.Errorf("order srv: expected the pattern with more pairs, A-CMD, got %q", got)
	}

	// And the narrower of two patterns, whatever the order says of its keys.
	narrow := newWith(t, Options{Order: []string{"z"}})
	mustAdd(t, narrow, map[string]any{"z": "1"}, "Z")
	mustAdd(t, narrow, map[string]any{"a": "1", "z": "1"}, "A-Z")
	mustAdd(t, narrow, map[string]any{"a": "1"}, "A")
	if got := found(narrow, map[string]any{"a": "1", "z": "1"}); got != "A-Z" {
		t.Errorf("order z: expected the narrower pattern, A-Z, got %q", got)
	}

	// The order is the one the router was made with. Changing the slice
	// afterwards changes nothing.
	order := []string{"srv"}
	kept := newWith(t, Options{Order: order})
	mustAdd(t, kept, map[string]any{"cmd": "list"}, "CMD")
	order[0] = "cmd"
	mustAdd(t, kept, map[string]any{"srv": "user"}, "SRV")
	if got := found(kept, both); got != "SRV" {
		t.Errorf("a change to the slice changed the order: expected SRV, got %q", got)
	}

	// The order is the order in which the keys of a pattern are laid out in
	// the tree, so everything that shows the tree shows it.
	tree := newWith(t, Options{Order: []string{"srv", "role"}})
	mustAdd(t, tree, map[string]any{"cmd": "list"}, "CMD")
	mustAdd(t, tree, map[string]any{"srv": "user"}, "SRV")
	mustAdd(t, tree, map[string]any{"cmd": "x", "srv": "user", "role": "r"}, "ALL")
	mustAdd(t, tree, map[string]any{"a": "1", "role": "r"}, "AR")

	if tree.top.k != "srv" || tree.top.s.k != "role" || tree.top.s.s.k != "cmd" {
		t.Errorf("order srv, role: expected the keys srv, role, cmd down the tree, got %q, %q, %q",
			tree.top.k, tree.top.s.k, tree.top.s.s.k)
	}
	user := tree.top.v["user"]
	if user.k != "role" || user.v["r"].k != "cmd" || !user.v["r"].v["x"].has || tree.top.s.v["r"].k != "a" {
		t.Errorf("order srv, role: the tree is laid out as %s", shape(tree.top))
	}

	wantString := strings.Join([]string{
		"srv=user -> <SRV>",
		"srv=user, role=r, cmd=x -> <ALL>",
		`role=r, a="1" -> <AR>`,
		"cmd=list -> <CMD>",
	}, "\n")
	if got := tree.String(); got != wantString {
		t.Errorf("order srv, role: String expected\n%s\ngot\n%s", wantString, got)
	}

	if got := datas(mustList(t, tree, nil)); got != "SRV,ALL,AR,CMD" {
		t.Errorf("order srv, role: List expected SRV,ALL,AR,CMD, got %q", got)
	}

	// The same with gex and intervals on. At one key, an exact value still
	// comes before a glob or an interval, and those before the star.
	matchers := newWith(t, Options{Gex: true, Interval: true, Order: []string{"srv", "n"}})
	mustAdd(t, matchers, map[string]any{"cmd": "li*"}, "CMD-GLOB")
	mustAdd(t, matchers, map[string]any{"srv": "us*"}, "SRV-GLOB")
	mustAdd(t, matchers, map[string]any{"n": ">10"}, "N-OVER")
	mustAdd(t, matchers, map[string]any{"srv": "user"}, "SRV")
	mustAdd(t, matchers, map[string]any{"srv": "*"}, "SRV-STAR")

	all := map[string]any{"cmd": "list", "n": 11, "srv": "user"}
	if got := strings.Join(matchers.Collect(all), ","); got != "SRV,SRV-GLOB,SRV-STAR,N-OVER,CMD-GLOB" {
		t.Errorf("order srv, n with matchers: Collect got %q", got)
	}
	for _, c := range []struct {
		query map[string]any
		want  string
	}{
		{all, "SRV"},
		{map[string]any{"cmd": "list", "n": 11, "srv": "usher"}, "SRV-GLOB"},
		{map[string]any{"cmd": "list", "n": 11, "srv": "x"}, "SRV-STAR"},
		{map[string]any{"cmd": "list", "n": 11}, "N-OVER"},
		{map[string]any{"cmd": "list", "n": "11"}, "CMD-GLOB"},
		{map[string]any{"cmd": "list", "n": 9}, "CMD-GLOB"},
	} {
		if got := found(matchers, c.query); got != c.want {
			t.Errorf("order srv, n with matchers: Find(%v) expected %s, got %q", c.query, c.want, got)
		}
	}

	// Remove finds a pattern by its keys, in the router's order.
	mustAdd(t, matchers, map[string]any{"cmd": "li*", "srv": "us*"}, "BOTH")
	if got := found(matchers, both); got != "BOTH" {
		t.Errorf("order srv, n with matchers: expected BOTH, got %q", got)
	}
	if !mustRemove(t, matchers, map[string]any{"srv": "us*", "cmd": "li*"}) {
		t.Errorf("order srv, n with matchers: Remove expected true")
	}
	if got := found(matchers, both); got != "SRV" {
		t.Errorf("order srv, n with matchers: after Remove expected SRV, got %q", got)
	}
}

// The tree depends on the patterns and the key order, and not on the
// order in which the patterns were added.
func TestKeyOrderAnyOrderOfAdding(t *testing.T) {
	patterns := []map[string]any{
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
			pm := newWith(t, Options{Order: order})
			for _, i := range rng.Perm(len(patterns)) {
				mustAdd(t, pm, patterns[i], fmt.Sprintf("P%d", i))
			}
			got := shape(pm.top) + "\n" + pm.String()
			if run == 0 {
				want = got
			} else if got != want {
				t.Errorf("order %v: another order of adding gave another tree:\n%s\nexpected\n%s", order, got, want)
			}
		}
	}
}

// A router with a key order is read by many goroutines at once, as
// any other is: the order is only read after NewWith.
func TestKeyOrderReadsAtOnce(t *testing.T) {
	pm := newWith(t, Options{Gex: true, Order: []string{"srv", "role"}})
	mustAdd(t, pm, map[string]any{"cmd": "list"}, "CMD")
	mustAdd(t, pm, map[string]any{"srv": "user"}, "SRV")
	mustAdd(t, pm, map[string]any{"role": "r", "a": "1"}, "AR")
	mustAdd(t, pm, map[string]any{"cmd": "l*", "srv": "*"}, "GLOB")

	queries := []map[string]any{
		{"cmd": "list", "srv": "user"},
		{"a": "1", "role": "r", "cmd": "list"},
		{"cmd": "list"},
		{},
	}

	read := func() string {
		var b strings.Builder
		for _, q := range queries {
			b.WriteString(found(pm, q) + "|" + strings.Join(pm.Collect(q), ",") + "|" + datas(pm.Matches(q)) + ";")
		}
		list, _ := pm.List(map[string]any{"srv": "*"})
		b.WriteString(datas(list))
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
