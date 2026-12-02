package patrun

import (
	"encoding/json"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// intervalRE parses interval expressions like ">10", ">=10&<20", "[10,20]", "<10||>20"
var intervalRE = regexp.MustCompile(
	`^\s*` +
		`(=*[<>(\[]?=*)?` + // 1: operator
		`\s*` +
		`([-+0-9a-fA-FeEoOxX]+(?:\.([0-9a-fA-FeEoOxX]+))?)` + // 2,3: number
		`([)\]]?)` + // 4: optional close bracket
		`(` + // 5: start optional second term
		`\s*(,|&+|\|+|\.\.)` + // 6: join
		`\s*` +
		`(=*[<>]?=*)` + // 7: operator
		`\s*` +
		`([-+.0-9a-fA-FeEoOxX]+)` + // 8: number
		`\s*` +
		`([)\]]?)` + // 9: close bracket
		`)?` + // end optional second term
		`\s*$`,
)

// The tests that an interval can make of a number, by the names that the
// TypeScript port gives them. "nil" is the test of a side that is not
// there, and "err" of an operator that is not one. Neither is true of any
// number.
func opFunc(name string, n float64) func(float64) bool {
	switch name {
	case "gt":
		return func(x float64) bool { return x > n }
	case "gte":
		return func(x float64) bool { return x >= n }
	case "lt":
		return func(x float64) bool { return x < n }
	case "lte":
		return func(x float64) bool { return x <= n }
	case "eq":
		return func(x float64) bool { return x == n }
	}
	return func(float64) bool { return false }
}

// normop normalises operator strings: "=<" -> "<=", "(" -> ">", "[" -> ">=", etc.
func normop(op string) string {
	if op == "" {
		return ""
	}
	// Extract bracket or comparison operator
	bracket := ""
	hasEq := strings.Contains(op, "=")

	for _, c := range op {
		switch c {
		case '<', '>', '(', ')', '[', ']':
			bracket = string(c)
		}
	}

	result := bracket
	if hasEq {
		result += "="
	}
	return result
}

// opName gives the name of the test that an operator asks for, or "err" if
// it is not an operator.
func opName(os string) string {
	switch os {
	case "=":
		return "eq"
	case "<", ")":
		return "lt"
	case "<=", "]", "]=":
		return "lte"
	case ">", "(":
		return "gt"
	case ">=", "[", "[=":
		return "gte"
	}
	return "err"
}

// IntervalMatcher handles numeric interval/range patterns.
type IntervalMatcher struct{}

type intervalMatchValue struct {
	fix    string
	check  func(float64) bool
	meta   intervalMeta
	keymap *keymap
}

type intervalMeta struct {
	jo     string
	o0, o1 string
	n0, n1 float64
}

// MarshalJSON writes an interval's tests and numbers as the TypeScript
// port's toJSON does. JSON has no infinity and no NaN, so a number that is
// one of them is written as null.
func (m intervalMeta) MarshalJSON() ([]byte, error) {
	number := func(n float64) any {
		if math.IsNaN(n) || math.IsInf(n, 0) {
			return nil
		}
		return n
	}
	return json.Marshal(struct {
		Jo string `json:"jo"`
		O0 string `json:"o0"`
		N0 any    `json:"n0"`
		O1 string `json:"o1"`
		N1 any    `json:"n1"`
	}{m.jo, m.o0, number(m.n0), m.o1, number(m.n1)})
}

func (m *IntervalMatcher) Make(key, fix string) (MatchValue, bool) {
	if !strings.ContainsAny(fix, "=<>.[()\\]") {
		return nil, false
	}

	match := intervalRE.FindStringSubmatch(fix)
	if match == nil {
		return nil, false
	}

	os0 := normop(match[1])
	if os0 == "" {
		os0 = normop(match[4])
	}
	os1 := normop(match[7])
	if os1 == "" {
		os1 = normop(match[9])
	}

	n0, err0 := strconv.ParseFloat(match[2], 64)
	if err0 != nil {
		return nil, false
	}

	n1 := math.NaN()
	if match[8] != "" {
		var err1 error
		n1, err1 = strconv.ParseFloat(match[8], 64)
		if err1 != nil {
			return nil, false
		}
	}

	jos := match[6]

	// The two sides are joined by "or", unless the join says "and".
	jo := "or"
	if jos != "" && (jos[0] == '&' || jos[0] == ',') {
		jo = "and"
	}

	o0 := opName(os0)

	// A range, 10..20, is from the first number to the second, both
	// included unless an operator says otherwise.
	if jos == ".." {
		jo = "and"
		if o0 == "err" {
			o0 = "gte"
		}
		if os1 == "" {
			os1 = "<="
		}
	}

	// With no second term, the second side is not there.
	o1 := "nil"
	if os1 != "" || match[8] != "" {
		o1 = opName(os1)
	}

	// Two tests of one number, one of them for equality, are one test.
	if !math.IsNaN(n1) && n0 == n1 {
		if os0 == "=" && os1 != "" {
			n1 = math.NaN()
			o1 = "nil"
			switch {
			case strings.Contains(os1, "<"):
				o0 = "lte"
			case strings.Contains(os1, ">"):
				o0 = "gte"
			case strings.Contains(os1, "="):
				// Two tests for equality with one number are one such
				// test, however they were joined: left joined by "and"
				// to a side that is not there, it could never be true.
				o0 = "eq"
				jo = "or"
			default:
				o0 = "err"
			}
		} else if os1 == "=" && os0 != "" {
			n1 = math.NaN()
			o1 = "nil"
			switch {
			case strings.Contains(os0, "<"):
				o0 = "lte"
			case strings.Contains(os0, ">"):
				o0 = "gte"
			default:
				o0 = "err"
			}
		}
	}

	// An interval with one side reaches to infinity on the other.
	if o1 == "nil" {
		switch o0 {
		case "lt", "lte":
			o1, n1 = o0, n0
			o0, n0 = "gte", math.Inf(-1)
			jo = "and"
		case "gt", "gte":
			o1, n1 = "lte", math.Inf(1)
			jo = "and"
		}
	}

	// The lower bound is always first.
	if !math.IsNaN(n1) && n1 < n0 {
		if jos != ".." {
			o0, o1 = o1, o0
		}
		n0, n1 = n1, n0
	}

	// A value that gives no working interval is not an interval, and is left
	// to be an exact value: one with a term that has no test, as 1.0 has
	// none. Otherwise it would be an interval that no value can match.
	if o0 == "err" || o1 == "err" {
		return nil, false
	}

	test0 := opFunc(o0, n0)
	test1 := opFunc(o1, n1)
	check := func(x float64) bool { return test0(x) && test1(x) }
	if jo == "or" {
		check = func(x float64) bool { return test0(x) || test1(x) }
	}

	// The tests and the join are part of what an interval is, with its
	// numbers: [10,20] and <10||>20 have the same numbers.
	return &intervalMatchValue{
		fix:   fix,
		check: check,
		meta:  intervalMeta{jo: jo, o0: o0, o1: o1, n0: n0, n1: n1},
	}, true
}

func (v *intervalMatchValue) Match(val string) bool {
	n, err := strconv.ParseFloat(val, 64)
	if err != nil {
		return false
	}
	return v.check(n)
}

func (v *intervalMatchValue) Same(other MatchValue) bool {
	if other == nil {
		return false
	}
	o, ok := other.(*intervalMatchValue)
	if !ok {
		return false
	}
	return sameNumber(v.meta.n0, o.meta.n0) &&
		sameNumber(v.meta.n1, o.meta.n1) &&
		v.meta.o0 == o.meta.o0 &&
		v.meta.o1 == o.meta.o1 &&
		v.meta.jo == o.meta.jo
}

// sameNumber reports whether two of an interval's numbers are the same. A
// side that has no number, as the second of =10, has NaN for one, and NaN
// is the same as NaN here, though not equal to it. Otherwise an interval
// such as =10 would never be the same as itself, and adding it twice would
// keep both.
func sameNumber(a, b float64) bool {
	return a == b || (math.IsNaN(a) && math.IsNaN(b))
}

func (v *intervalMatchValue) Kind() string        { return "interval" }
func (v *intervalMatchValue) Fix() string         { return v.fix }
func (v *intervalMatchValue) Keymap() *keymap      { return v.keymap }
func (v *intervalMatchValue) SetKeymap(km *keymap) { v.keymap = km }
