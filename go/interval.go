package patrun

import (
	"encoding/json"
	"math"
	"math/big"
	"regexp"
	"sort"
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

// decimalRE is a decimal number, and the whole of the text: an optional
// sign, digits with an optional fraction, and an optional exponent.
var decimalRE = regexp.MustCompile(`^[-+]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][-+]?[0-9]+)?$`)

// decimal reads a number as the interval matcher reads one, in a query's
// value and in a pattern alike: the whole text is a decimal number. There
// are no spaces and nothing after it, and Infinity, NaN, hexadecimal and
// underscores are not numbers, though strconv.ParseFloat takes some of
// them. The TypeScript port reads the same texts as the same numbers.
func decimal(text string) (float64, bool) {
	if !decimalRE.MatchString(text) {
		return 0, false
	}

	// ParseFloat reports a number too large to hold, which is not a number
	// here, and one too small, which is zero.
	n, _ := strconv.ParseFloat(text, 64)
	if math.IsInf(n, 0) || math.IsNaN(n) {
		return 0, false
	}
	return n, true
}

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
	place  intervalPlace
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

	// A number in a pattern is read as a query's value is. One that is not
	// a decimal number leaves the value no interval.
	n0, ok0 := decimal(match[2])
	if !ok0 {
		return nil, false
	}

	n1 := math.NaN()
	if match[8] != "" {
		var ok1 bool
		n1, ok1 = decimal(match[8])
		if !ok1 {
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
	meta := intervalMeta{jo: jo, o0: o0, o1: o1, n0: n0, n1: n1}
	return &intervalMatchValue{
		fix:   fix,
		check: check,
		meta:  meta,
		place: placeOf(meta),
	}, true
}

// Match reports whether a query's value is a number that the interval
// takes. It is a number only if the whole of it is one.
func (v *intervalMatchValue) Match(val string) bool {
	n, ok := decimal(val)
	if !ok {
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

func (v *intervalMatchValue) Kind() string         { return "interval" }
func (v *intervalMatchValue) Fix() string          { return v.fix }
func (v *intervalMatchValue) Keymap() *keymap      { return v.keymap }
func (v *intervalMatchValue) SetKeymap(km *keymap) { v.keymap = km }

// The numbers that an interval takes, as pieces in ascending order that
// neither overlap nor touch: the two ends of each, and for each end whether
// the end itself is taken. One number alone is a piece whose ends are the
// same.
type piece struct {
	lo, hi     float64
	loin, hiin bool
}

func side(op string, n float64) []piece {
	switch op {
	case "gt":
		return []piece{{n, math.Inf(1), false, false}}
	case "gte":
		return []piece{{n, math.Inf(1), true, false}}
	case "lt":
		return []piece{{math.Inf(-1), n, false, false}}
	case "lte":
		return []piece{{math.Inf(-1), n, false, true}}
	case "eq":
		return []piece{{n, n, true, true}}
	}
	return nil
}

// meet returns the numbers in both of two pieces, if there are any.
func meet(p, q piece) (piece, bool) {
	lo, hi := p.lo, p.hi
	if lo < q.lo {
		lo = q.lo
	}
	if q.hi < hi {
		hi = q.hi
	}
	loin := (p.lo != lo || p.loin) && (q.lo != lo || q.loin)
	hiin := (p.hi != hi || p.hiin) && (q.hi != hi || q.hiin)
	if hi < lo || (lo == hi && !(loin && hiin)) {
		return piece{}, false
	}
	return piece{lo, hi, loin, hiin}, true
}

// joinPieces returns pieces in ascending order, with those that overlap or
// touch made one.
func joinPieces(pieces []piece) []piece {
	sorted := append([]piece(nil), pieces...)
	sort.SliceStable(sorted, func(i, j int) bool {
		if sorted[i].lo != sorted[j].lo {
			return sorted[i].lo < sorted[j].lo
		}
		return sorted[i].loin && !sorted[j].loin
	})

	var out []piece
	for _, p := range sorted {
		if len(out) > 0 {
			last := &out[len(out)-1]
			if p.lo < last.hi || (p.lo == last.hi && (p.loin || last.hiin)) {
				if last.hi < p.hi || (p.hi == last.hi && p.hiin) {
					last.hi = p.hi
					last.hiin = p.hiin
				}
				continue
			}
		}
		out = append(out, p)
	}
	return out
}

func intervalPieces(meta intervalMeta) []piece {
	a := side(meta.o0, meta.n0)
	b := side(meta.o1, meta.n1)

	if meta.jo == "or" {
		return joinPieces(append(a, b...))
	}

	var out []piece
	for _, p := range a {
		for _, q := range b {
			if m, ok := meet(p, q); ok {
				out = append(out, m)
			}
		}
	}
	return joinPieces(out)
}

// intervalPlace is what places an interval, from the numbers it takes. First
// by kind: a set with two ends, one number alone among them; then a set that
// goes on for ever one way, such as >10; then one that goes on for ever both
// ways and leaves a gap, such as <10||>20; and last every number.
//
// With two ends, the shorter comes first. One way for ever, a set that goes
// up comes before one that goes down, and then the one that starts further
// along: >20 before >10, and <10 before <20. With a gap, the longer gap
// comes first. Then, in each kind, the set with fewer of its ends taken:
// (10,20), then [10,20), then [10,20].
type intervalPlace struct {
	// 0 two ends, 1 one way for ever, 2 a gap, 3 every number.
	kind int

	// With two ends, the ends of the set, or 0 and 0 if it is no longer
	// than a number or two. With a gap, the ends of the gap.
	lo, hi float64

	// One way for ever: 0 for up and 1 for down, and where the set starts,
	// as a number that is smaller the further along it is.
	way   int
	start float64

	// How many of its ends the set takes. One number alone has one end.
	ends int
}

func placeOf(meta intervalMeta) intervalPlace {
	pieces := intervalPieces(meta)

	place := intervalPlace{kind: 3}
	up, down := false, false
	var span *piece

	for i := range pieces {
		p := &pieces[i]
		if math.IsInf(p.hi, 1) {
			up = true
		}
		if math.IsInf(p.lo, -1) {
			down = true
		}
		if p.lo == p.hi {
			place.ends++
			continue
		}
		if p.loin {
			place.ends++
		}
		if p.hiin {
			place.ends++
		}
		// At most one piece of a set with two ends is longer than a
		// single number.
		if span == nil {
			span = p
		}
	}

	switch {
	case !up && !down:
		place.kind = 0
		if span != nil {
			place.lo, place.hi = span.lo, span.hi
		}
	case up != down:
		place.kind = 1
		if up {
			place.start = -pieces[len(pieces)-1].lo
		} else {
			place.way = 1
			place.start = pieces[0].hi
		}
	case len(pieces) > 1:
		place.kind = 2
		place.lo, place.hi = pieces[0].hi, pieces[1].lo
	default:
		place.ends = 0
	}

	return place
}

func placeCompare(a, b intervalPlace) int {
	if a.kind != b.kind {
		return a.kind - b.kind
	}

	c := 0
	switch a.kind {
	case 0:
		c = spanCompare(a.lo, a.hi, b.lo, b.hi)
	case 1:
		if c = a.way - b.way; c == 0 {
			c = numCompare(a.start, b.start)
		}
	case 2:
		c = spanCompare(b.lo, b.hi, a.lo, a.hi)
	}
	if c != 0 {
		return c
	}

	return a.ends - b.ends
}

// spanCompare says which of two stretches of numbers is the shorter,
// exactly. The length of a stretch is hi less lo, and that sum may not be a
// number that a float64 can hold: two lengths that differ can round to the
// same number, as those of [0,1] and [1e-17,1] do, and a long one can round
// to infinity. A longer length never rounds to less than a shorter one, so
// lengths that round apart are apart that way. Lengths that round the same
// are compared again with enough digits to be exact.
func spanCompare(alo, ahi, blo, bhi float64) int {
	alen, blen := ahi-alo, bhi-blo

	if alen < blen {
		return -1
	}
	if blen < alen {
		return 1
	}
	if alo == blo && ahi == bhi {
		return 0
	}

	// Every float64 is a whole number of steps of 2 to the power of -1074,
	// and none is as large as 2 to the power of 1024, so 2200 binary
	// digits hold any sum of four of them exactly.
	exact := func(n float64) *big.Float {
		return new(big.Float).SetPrec(2200).SetFloat64(n)
	}
	diff := exact(ahi)
	diff.Sub(diff, exact(alo))
	diff.Sub(diff, exact(bhi))
	diff.Add(diff, exact(blo))
	return diff.Sign()
}

// A fixed order of two intervals that the numbers they take do not tell
// apart: their numbers, the lower first, and then their tests.
var opOrder = map[string]int{"gt": 0, "gte": 1, "eq": 2, "lte": 3, "lt": 4, "nil": 5}

// numLess orders two of an interval's numbers. A side that is not there has
// NaN for its number, and comes last.
func numCompare(a, b float64) int {
	switch {
	case a < b:
		return -1
	case b < a:
		return 1
	case a == b:
		return 0
	}
	an, bn := 0, 0
	if math.IsNaN(a) {
		an = 1
	}
	if math.IsNaN(b) {
		bn = 1
	}
	return an - bn
}

func metaCompare(a, b intervalMeta) int {
	if c := numCompare(a.n0, b.n0); c != 0 {
		return c
	}
	if c := numCompare(a.n1, b.n1); c != 0 {
		return c
	}
	if c := opOrder[a.o0] - opOrder[b.o0]; c != 0 {
		return c
	}
	if c := opOrder[a.o1] - opOrder[b.o1]; c != 0 {
		return c
	}
	ja, jb := 1, 1
	if a.jo == "and" {
		ja = 0
	}
	if b.jo == "and" {
		jb = 0
	}
	return ja - jb
}
