package patrun

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"testing"
)

// Each of Go's number types is a value, held as a float64: an int, an
// int8 and a float32 that are equal as numbers are one value.
func TestNumberTypes(t *testing.T) {
	ones := []any{
		1.0, float32(1), int(1), int8(1), int16(1), int32(1), int64(1),
		uint(1), uint8(1), uint16(1), uint32(1), uint64(1),
	}
	for _, added := range ones {
		r := New[string]()
		mustAdd(t, r, map[string]any{"a": added}, "ONE")
		for _, asked := range ones {
			if got := found(r, map[string]any{"a": asked}); got != "ONE" {
				t.Errorf("added %T 1, Find(%T 1) gave %s", added, asked, got)
			}
			if got := mustGet(t, r, map[string]any{"a": asked}); got != "ONE" {
				t.Errorf("added %T 1, Get(%T 1) gave %s", added, asked, got)
			}
		}
		entries := mustList(t, r, nil)
		if len(entries) != 1 || entries[0].Pattern["a"] != 1.0 {
			t.Errorf("added %T 1, List gave %#v", added, entries)
		}
		if got := r.String(); got != "a=1 -> <ONE>" {
			t.Errorf("added %T 1, String gave %q", added, got)
		}
	}

	// The number in each type is one pattern, which holds the data of the
	// last add.
	r := New[string]()
	for _, one := range ones {
		mustAdd(t, r, map[string]any{"a": one}, fmt.Sprintf("%T", one))
	}
	if got := r.String(); got != "a=1 -> <uint64>" {
		t.Errorf("one number in every type gave %q", got)
	}

	// The ends of each type are values where a float64 holds them.
	ends := []struct {
		val  any
		want float64
	}{
		{int8(math.MinInt8), -128},
		{int16(math.MaxInt16), 32767},
		{int32(math.MinInt32), -2147483648},
		{uint32(math.MaxUint32), 4294967295},
		{int64(math.MinInt64), -0x1p63},
		{int64(1 << 53), 0x1p53},
		{int64(-1 << 53), -0x1p53},
		{uint64(1 << 63), 0x1p63},
		{float32(0.1), float64(float32(0.1))},
		{math.MaxFloat64, math.MaxFloat64},
		{-math.SmallestNonzeroFloat64, -math.SmallestNonzeroFloat64},
	}
	for _, c := range ends {
		r := New[string]()
		mustAdd(t, r, map[string]any{"a": c.val}, "END")
		if got := mustList(t, r, nil); len(got) != 1 || got[0].Pattern["a"] != c.want {
			t.Errorf("%T %v: List gave %v, not %v", c.val, c.val, got, c.want)
		}
		if got := found(r, map[string]any{"a": c.want}); got != "END" {
			t.Errorf("%T %v: Find(%v) gave %s", c.val, c.val, c.want, got)
		}
	}
}

// An integer that a float64 cannot hold exactly is not a value, nor are
// NaN and the infinities: Add, Get, Remove, List and ListExact refuse them,
// and in a query the key is as if it were not there. Two integers never
// become one value.
func TestNotNumbers(t *testing.T) {
	not := []struct {
		val  any
		what string
	}{
		{int64(1<<53 + 1), "the int64 9007199254740993, which a float64 cannot hold exactly"},
		{int64(-1<<53 - 1), "the int64 -9007199254740993, which a float64 cannot hold exactly"},
		{int64(math.MaxInt64), "the int64 9223372036854775807, which a float64 cannot hold exactly"},
		{int64(math.MaxInt64 - 1), "the int64 9223372036854775806, which a float64 cannot hold exactly"},
		{int(math.MaxInt64), "the int 9223372036854775807, which a float64 cannot hold exactly"},
		{uint64(math.MaxUint64), "the uint64 18446744073709551615, which a float64 cannot hold exactly"},
		{uint64(1<<63 + 1), "the uint64 9223372036854775809, which a float64 cannot hold exactly"},
		{uint(math.MaxUint64), "the uint 18446744073709551615, which a float64 cannot hold exactly"},
		{math.NaN(), "the float64 NaN"},
		{math.Inf(1), "the float64 +Inf"},
		{math.Inf(-1), "the float64 -Inf"},
		{float32(math.NaN()), "the float32 NaN"},
		{float32(math.Inf(1)), "the float32 +Inf"},
	}

	r := New[string]()
	mustAdd(t, r, map[string]any{}, "ROOT")
	mustAdd(t, r, map[string]any{"a": 0x1p53}, "TWO53")
	mustAdd(t, r, map[string]any{"a": "*"}, "STAR")
	before := r.String()

	for _, c := range not {
		want := `the value of the key "a" must be a string, a number or a boolean, not ` + c.what
		pat := map[string]any{"a": c.val, "b": "x"}
		errs := map[string]error{"Add": r.Add(pat, "X")}
		_, errs["Remove"] = r.Remove(pat)
		_, _, errs["Get"] = r.Get(pat)
		_, errs["List"] = r.List(pat)
		_, errs["ListExact"] = r.ListExact(pat)
		for method, err := range errs {
			if !errors.Is(err, ErrValue) || err.Error() != "patrun: "+method+": "+want {
				t.Errorf("%s(%T %v) expected %q, got %v", method, c.val, c.val, want, err)
			}
		}

		// In a query, as if the key were not there.
		query := map[string]any{"a": c.val}
		if got := found(r, query); got != "ROOT" {
			t.Errorf("Find(%T %v) expected ROOT, got %s", c.val, c.val, got)
		}
		if got, ok := r.FindExact(query); !ok || got != "ROOT" {
			t.Errorf("FindExact(%T %v) expected ROOT, got %s, %v", c.val, c.val, got, ok)
		}
		if got := strings.Join(r.Collect(query), ","); got != "ROOT" {
			t.Errorf("Collect(%T %v) expected ROOT, got %s", c.val, c.val, got)
		}
		if got := strings.Join(r.CollectExact(query), ","); got != "ROOT" {
			t.Errorf("CollectExact(%T %v) expected ROOT, got %s", c.val, c.val, got)
		}
		if got := datas(r.Matches(query)); got != "ROOT" {
			t.Errorf("Matches(%T %v) expected ROOT, got %s", c.val, c.val, got)
		}
	}
	if after := r.String(); after != before {
		t.Errorf("a refused value changed the router from %q to %q", before, after)
	}

	// 2^53 + 1 is not taken as 2^53, which a float64 would round it to.
	if got := found(r, map[string]any{"a": int64(1 << 53)}); got != "TWO53" {
		t.Errorf("Find(2^53) expected TWO53, got %s", got)
	}
	if got := found(r, map[string]any{"a": uint64(1<<53 + 1)}); got != "ROOT" {
		t.Errorf("Find(2^53 + 1) expected ROOT, got %s", got)
	}
}

// 0 and -0 are one value, held and given back as 0.
func TestNegativeZero(t *testing.T) {
	negZero := math.Copysign(0, -1)
	r := New[string]()
	mustAdd(t, r, map[string]any{"a": negZero}, "NEG")
	if got := found(r, map[string]any{"a": 0}); got != "NEG" {
		t.Errorf("Find(0) expected NEG, got %s", got)
	}
	mustAdd(t, r, map[string]any{"a": 0}, "ZERO")
	if got := found(r, map[string]any{"a": negZero}); got != "ZERO" {
		t.Errorf("Find(-0) expected ZERO, got %s", got)
	}
	entries := mustList(t, r, nil)
	if len(entries) != 1 {
		t.Fatalf("0 and -0 are not one pattern: %v", entries)
	}
	if z := entries[0].Pattern["a"].(float64); z != 0 || math.Signbit(z) {
		t.Errorf("List gave %v, not 0", z)
	}
	r = New[string]()
	mustAdd(t, r, map[string]any{"a": float32(negZero)}, "NEG")
	if got := r.String(); got != "a=0 -> <NEG>" {
		t.Errorf("String gave %q", got)
	}
	if b, _ := json.Marshal(r); string(b) != `[{"pattern":{"a":0},"data":"NEG"}]` {
		t.Errorf("json.Marshal gave %s", b)
	}
	if !mustRemove(t, r, map[string]any{"a": 0}) {
		t.Errorf("Remove(0) of -0 expected true")
	}
	// The string "-0" is a string.
	mustAdd(t, r, map[string]any{"a": "-0"}, "TEXT")
	if got := found(r, map[string]any{"a": 0}); got != "null" {
		t.Errorf("Find(0) expected nothing, got %s", got)
	}
}

// A value of any other type is not a value: nil, a named type, json.Number,
// a pointer, a slice, a map, a struct.
func TestOtherTypes(t *testing.T) {
	type name string
	type count int
	s := "x"
	others := []struct {
		val  any
		what string
	}{
		{nil, "nil"},
		{name("x"), "a value of type patrun.name"},
		{count(1), "a value of type patrun.count"},
		{json.Number("1"), "a value of type json.Number"},
		{&s, "a value of type *string"},
		{[]string{"x"}, "a value of type []string"},
		{[]any{}, "a value of type []interface {}"},
		{map[string]any{}, "a value of type map[string]interface {}"},
		{struct{}{}, "a value of type struct {}"},
		{complex(1, 0), "a value of type complex128"},
		{uintptr(1), "a value of type uintptr"},
		{[]byte("x"), "a value of type []uint8"},
		{'x', ""}, // a rune is an int32, a number
	}
	for _, c := range others {
		r := New[string]()
		err := r.Add(map[string]any{"a": c.val}, "X")
		if c.what == "" {
			if err != nil {
				t.Errorf("Add(%T) refused: %v", c.val, err)
			}
			continue
		}
		want := `patrun: Add: the value of the key "a" must be a string, a number or a boolean, not ` + c.what
		if !errors.Is(err, ErrValue) || err.Error() != want {
			t.Errorf("Add(%T) expected %q, got %v", c.val, want, err)
		}
		mustAdd(t, r, map[string]any{"a": "*"}, "STAR")
		mustAdd(t, r, map[string]any{"a": "x"}, "X")
		mustAdd(t, r, map[string]any{"a": 1}, "ONE")
		mustAdd(t, r, map[string]any{}, "ROOT")
		if got := found(r, map[string]any{"a": c.val}); got != "ROOT" {
			t.Errorf("Find(%T) expected ROOT, as if the key were not there, got %s", c.val, got)
		}
	}
}

// A value keeps its type: the number 1 is not the string "1", and true is
// not the string "true". The star takes a value of every type.
func TestValuesKeepTheirType(t *testing.T) {
	r := New[string]()
	mustAdd(t, r, map[string]any{"a": 1}, "NUM")
	mustAdd(t, r, map[string]any{"a": "1"}, "TEXT")
	mustAdd(t, r, map[string]any{"a": true}, "TRUE")
	mustAdd(t, r, map[string]any{"a": "true"}, "TEXT-TRUE")
	mustAdd(t, r, map[string]any{"a": false}, "FALSE")
	mustAdd(t, r, map[string]any{"b": "*"}, "STAR")

	for _, c := range []struct {
		query map[string]any
		want  string
	}{
		{map[string]any{"a": 1}, "NUM"},
		{map[string]any{"a": 1.0}, "NUM"},
		{map[string]any{"a": "1"}, "TEXT"},
		{map[string]any{"a": "1.0"}, "null"},
		{map[string]any{"a": true}, "TRUE"},
		{map[string]any{"a": "true"}, "TEXT-TRUE"},
		{map[string]any{"a": false}, "FALSE"},
		{map[string]any{"a": 0}, "null"},
		{map[string]any{"a": ""}, "null"},
		{map[string]any{"b": 1}, "STAR"},
		{map[string]any{"b": false}, "STAR"},
		{map[string]any{"b": ""}, "STAR"},
		{map[string]any{"b": nil}, "null"},
	} {
		if got := found(r, c.query); got != c.want {
			t.Errorf("Find(%#v) expected %s, got %s", c.query, c.want, got)
		}
	}

	// A pattern comes back with a string, a float64 or a bool.
	for _, e := range mustList(t, r, nil) {
		for _, v := range e.Pattern {
			switch v.(type) {
			case string, float64, bool:
			default:
				t.Errorf("List gave the %T %v", v, v)
			}
		}
	}
	if got := datas(mustList(t, r, map[string]any{"a": "*"})); got != "NUM,FALSE,TRUE,TEXT,TEXT-TRUE" {
		t.Errorf("List(a=*) gave %s", got)
	}

	// Only a string is a glob or an interval.
	m := newWith(t, Options{Gex: true, Interval: true})
	mustAdd(t, m, map[string]any{"g": "1*"}, "GLOB")
	mustAdd(t, m, map[string]any{"g": "t*"}, "GLOB-T")
	mustAdd(t, m, map[string]any{"n": ">5"}, "OVER")
	for _, c := range []struct {
		query map[string]any
		want  string
	}{
		{map[string]any{"g": "10"}, "GLOB"},
		{map[string]any{"g": 10}, "null"},
		{map[string]any{"g": "true"}, "GLOB-T"},
		{map[string]any{"g": true}, "null"},
		{map[string]any{"n": 7}, "OVER"},
		{map[string]any{"n": int8(7)}, "OVER"},
		{map[string]any{"n": "7"}, "null"},
		{map[string]any{"n": true}, "null"},
		{map[string]any{"n": 5}, "null"},
	} {
		if got := found(m, c.query); got != c.want {
			t.Errorf("Find(%#v) with matchers expected %s, got %s", c.query, c.want, got)
		}
	}
}

// String writes a number as JavaScript's String writes it, and quotes a
// string that would read as a number or a boolean, or that begins with a
// double quote. Nothing is escaped.
func TestValueText(t *testing.T) {
	for _, c := range []struct {
		val  any
		want string
	}{
		{1, "1"},
		{-3, "-3"},
		{1.5, "1.5"},
		{0.1, "0.1"},
		{1e21, "1e+21"},
		{1e20, "100000000000000000000"},
		{123456789012345680000.0, "123456789012345680000"},
		{1e-6, "0.000001"},
		{1e-7, "1e-7"},
		{1.5e-7, "1.5e-7"},
		{-1e-7, "-1e-7"},
		{1.5e300, "1.5e+300"},
		{math.MaxFloat64, "1.7976931348623157e+308"},
		{5e-324, "5e-324"},
		{int64(1 << 53), "9007199254740992"},
		{math.Copysign(0, -1), "0"},
		{float32(0.1), "0.10000000149011612"},
		{true, "true"},
		{false, "false"},
		{"x", "x"},
		{"", ""},
		{"*", "*"},
		{"1", `"1"`},
		{"-3", `"-3"`},
		{"1.5", `"1.5"`},
		{"1e+21", `"1e+21"`},
		{"1e-7", `"1e-7"`},
		{"true", `"true"`},
		{"false", `"false"`},
		{"1.0", "1.0"},
		{"01", "01"},
		{"-0", "-0"},
		{"0", `"0"`},
		{"+1", "+1"},
		{"1e21", "1e21"},
		{"1E+21", "1E+21"},
		{".5", ".5"},
		{"0.5", `"0.5"`},
		{" 1", " 1"},
		{"0x10", "0x10"},
		{"NaN", "NaN"},
		{"Infinity", "Infinity"},
		{"True", "True"},
		{"null", "null"},
		{`"1"`, `""1""`},
		{`"`, `"""`},
		{`""`, `""""`},
		{`"x`, `""x"`},
		{`"true"`, `""true""`},
		{`x"y`, `x"y`},
		{`x"`, `x"`},
		{` "1"`, ` "1"`},
	} {
		r := New[string]()
		mustAdd(t, r, map[string]any{"a": c.val}, "D")
		if got, want := r.String(), "a="+c.want+" -> <D>"; got != want {
			t.Errorf("%T %v: String gave %q, not %q", c.val, c.val, got, want)
		}
	}

	// What is written with a double quote first is a string, whose text
	// lies between the first character and the last.
	for _, text := range []string{`"`, `""`, `"1"`, "1", "true", `"x`, `a"`, "0.5", `"""`} {
		got := stringValue(text).text()
		if strings.HasPrefix(got, `"`) && got[1:len(got)-1] != text {
			t.Errorf("%q is written %s, which reads back as %q", text, got, got[1:len(got)-1])
		}
		if !strings.HasPrefix(got, `"`) && got != text {
			t.Errorf("%q is written bare as %s", text, got)
		}
	}

	// A glob or an interval is written as its text, whatever it begins with.
	m := newWith(t, Options{Gex: true, Interval: true})
	mustAdd(t, m, map[string]any{"a": `"*`}, "GLOB")
	mustAdd(t, m, map[string]any{"b": `"x`}, "TEXT")
	if got := m.String(); got != "a~\"* -> <GLOB>\nb=\"\"x\" -> <TEXT>" {
		t.Errorf("String with matchers gave %q", got)
	}
}

// Typed values go to JSON and back in their types.
func TestJSONTypes(t *testing.T) {
	r := newWith(t, Options{Gex: true, Interval: true})
	mustAdd(t, r, map[string]any{"a": 1}, "NUM")
	mustAdd(t, r, map[string]any{"a": "1"}, "TEXT")
	mustAdd(t, r, map[string]any{"a": true}, "TRUE")
	mustAdd(t, r, map[string]any{"a": 1.5, "b": false}, "MORE")
	mustAdd(t, r, map[string]any{"n": ">5"}, "OVER")
	mustAdd(t, r, map[string]any{"g": "x*", "c": 1e21}, "GLOB")

	b, err := json.Marshal(r)
	if err != nil {
		t.Fatal(err)
	}
	want := `[{"pattern":{"a":1},"data":"NUM"},{"pattern":{"a":1.5,"b":false},"data":"MORE"},` +
		`{"pattern":{"a":true},"data":"TRUE"},{"pattern":{"a":"1"},"data":"TEXT"},` +
		`{"pattern":{"c":1e+21,"g":"x*"},"data":"GLOB"},{"pattern":{"n":"` + "\\u003e" + `5"},"data":"OVER"}]`
	if string(b) != want {
		t.Fatalf("json.Marshal gave\n%s\nnot\n%s", b, want)
	}

	back := newWith(t, Options{Gex: true, Interval: true})
	if err := json.Unmarshal(b, back); err != nil {
		t.Fatal(err)
	}
	if back.String() != r.String() {
		t.Errorf("read back:\n%s\nnot\n%s", back.String(), r.String())
	}
	for _, q := range []map[string]any{
		{"a": 1}, {"a": "1"}, {"a": true}, {"a": "true"}, {"a": 1.5, "b": false},
		{"a": 1.5, "b": "false"}, {"n": 7}, {"n": "7"}, {"g": "xy", "c": 1e21},
	} {
		if found(back, q) != found(r, q) {
			t.Errorf("Find(%v) read back gave %s, not %s", q, found(back, q), found(r, q))
		}
	}
	entries := mustList(t, back, nil)
	if entries[0].Pattern["a"] != 1.0 || entries[2].Pattern["a"] != true || entries[3].Pattern["a"] != "1" {
		t.Errorf("read back, List gave %v", entries)
	}

	// -0 reads as 0, and a number in exponent form as the number.
	n := New[string]()
	if err := json.Unmarshal([]byte(`[{"pattern":{"a":-0,"b":1E2},"data":"Z"}]`), n); err != nil {
		t.Fatal(err)
	}
	if got := n.String(); got != "a=0, b=100 -> <Z>" {
		t.Errorf("read -0 and 1E2 as %q", got)
	}

	// Any other JSON value is refused, and names the key.
	for _, c := range []struct{ text, want string }{
		{`{"a":null}`, `the value of the key "a" must be a string, a number or a boolean, not null`},
		{`{"a":[]}`, `the value of the key "a" must be a string, a number or a boolean, not an array`},
		{`{"a":{"b":1}}`, `the value of the key "a" must be a string, a number or a boolean, not an object`},
		{`{"a":1e400}`, `the value of the key "a" must be a string, a number or a boolean, not the number 1e400, which a float64 cannot hold`},
		{`{"b":[],"a":null}`, `the value of the key "a" must be a string, a number or a boolean, not null`},
	} {
		err := New[string]().UnmarshalJSON([]byte(`[{"pattern":` + c.text + `,"data":"X"}]`))
		if !errors.Is(err, ErrValue) || err.Error() != "patrun: UnmarshalJSON: entry 0: "+c.want {
			t.Errorf("UnmarshalJSON(%s) expected %q, got %v", c.text, c.want, err)
		}
	}
}
