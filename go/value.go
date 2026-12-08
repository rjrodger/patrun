package patrun

import (
	"fmt"
	"math"
	"strconv"
	"strings"
)

// The kinds of value, in the order in which List gives the values of a key:
// numbers, then false, then true, then strings.
const (
	kindNumber = iota
	kindFalse
	kindTrue
	kindString
)

// value is a value of a pattern or a query as the router holds it: a
// number, a boolean or a string. Two values are one when they are equal as
// Go values, so a value is a key of a map. A number is finite, and zero is
// held as 0 and never as -0, so that 0 and -0 are one value.
type value struct {
	kind int8
	n    float64
	s    string
}

// starValue is the star as a value.
var starValue = value{kind: kindString, s: star}

// stringValue is a string as a value.
func stringValue(s string) value {
	return value{kind: kindString, s: s}
}

// numberValue is a number as a value. It must be finite.
func numberValue(n float64) value {
	if n == 0 {
		// -0 is 0.
		n = 0
	}
	return value{kind: kindNumber, n: n}
}

// isStar reports whether a value is the star, the string "*".
func (v value) isStar() bool {
	return v.kind == kindString && v.s == star
}

// any returns a value as a pattern gives it back: a string, a float64 or a
// bool.
func (v value) any() any {
	switch v.kind {
	case kindNumber:
		return v.n
	case kindFalse:
		return false
	case kindTrue:
		return true
	}
	return v.s
}

// compare orders two values as List gives them: numbers first, ascending,
// then false, then true, then strings in the order of their bytes, which
// for UTF-8 is the order of their code points.
func (v value) compare(o value) int {
	if v.kind != o.kind {
		return int(v.kind) - int(o.kind)
	}
	switch v.kind {
	case kindNumber:
		switch {
		case v.n < o.n:
			return -1
		case o.n < v.n:
			return 1
		}
		return 0
	case kindString:
		switch {
		case v.s < o.s:
			return -1
		case o.s < v.s:
			return 1
		}
	}
	return 0
}

// text writes a value so that its type shows: a number as JavaScript's
// String writes it, a boolean as true or false, and a string as its text,
// in double quotes if the text alone would read as a number or a boolean,
// or begins with a double quote. So whatever is written with a double
// quote first is a string, whose text lies between the first character and
// the last. Nothing is escaped.
func (v value) text() string {
	switch v.kind {
	case kindNumber:
		return formatNumber(v.n)
	case kindFalse:
		return "false"
	case kindTrue:
		return "true"
	}
	if needsQuotes(v.s) {
		return `"` + v.s + `"`
	}
	return v.s
}

// needsQuotes reports whether a string is written in double quotes: its
// text begins with a double quote, is that of a boolean, or is exactly
// what some finite number is written as.
func needsQuotes(s string) bool {
	if strings.HasPrefix(s, `"`) || s == "true" || s == "false" {
		return true
	}
	n, err := strconv.ParseFloat(s, 64)
	if err != nil || math.IsInf(n, 0) || math.IsNaN(n) {
		return false
	}
	return formatNumber(n) == s
}

// formatNumber writes a finite number as JavaScript's String writes it, as
// encoding/json writes a float64: in fixed notation, or in exponent
// notation below 1e-6 and from 1e21 on, with the fewest digits that read
// back as the number. Zero, and -0, is 0.
func formatNumber(n float64) string {
	if n == 0 {
		return "0"
	}
	format := byte('f')
	if abs := math.Abs(n); abs < 1e-6 || abs >= 1e21 {
		format = 'e'
	}
	b := strconv.AppendFloat(make([]byte, 0, 24), n, format, -1, 64)
	if format == 'e' {
		// An exponent of one digit is written so, as 1e-7 and not 1e-07.
		if k := len(b); k >= 4 && b[k-4] == 'e' && b[k-3] == '-' && b[k-2] == '0' {
			b[k-2] = b[k-1]
			b = b[:k-1]
		}
	}
	return string(b)
}

// valueOf returns the value that a Go value is, if it is one: a string, a
// bool, or a number of one of Go's built-in number types other than the
// complex ones and uintptr. A number is held as a float64, and is no value
// if it is NaN or infinite, or is an integer that a float64 cannot hold
// exactly. A value of any other type, a named type among them, is no value.
func valueOf(x any) (value, bool) {
	switch x := x.(type) {
	case string:
		return stringValue(x), true
	case bool:
		if x {
			return value{kind: kindTrue}, true
		}
		return value{kind: kindFalse}, true
	case float64:
		return floatValue(x)
	case float32:
		return floatValue(float64(x))
	case int:
		return int64Value(int64(x))
	case int8:
		return numberValue(float64(x)), true
	case int16:
		return numberValue(float64(x)), true
	case int32:
		return numberValue(float64(x)), true
	case int64:
		return int64Value(x)
	case uint:
		return uint64Value(uint64(x))
	case uint8:
		return numberValue(float64(x)), true
	case uint16:
		return numberValue(float64(x)), true
	case uint32:
		return numberValue(float64(x)), true
	case uint64:
		return uint64Value(x)
	}
	return value{}, false
}

func floatValue(n float64) (value, bool) {
	if math.IsNaN(n) || math.IsInf(n, 0) {
		return value{}, false
	}
	return numberValue(n), true
}

// int64Value is the value of an integer, if a float64 holds it exactly. A
// float64 of 2^63 or more is no int64, and converting it back would
// overflow, so it is told apart first.
func int64Value(n int64) (value, bool) {
	f := float64(n)
	if f >= 0x1p63 || int64(f) != n {
		return value{}, false
	}
	return numberValue(f), true
}

// uint64Value is int64Value for an unsigned integer.
func uint64Value(n uint64) (value, bool) {
	f := float64(n)
	if f >= 0x1p64 || uint64(f) != n {
		return value{}, false
	}
	return numberValue(f), true
}

// describe says what a Go value that is no value is, for an error.
func describe(x any) string {
	switch x := x.(type) {
	case nil:
		return "nil"
	case float64:
		return describeFloat(x, "float64")
	case float32:
		return describeFloat(float64(x), "float32")
	case int, int64, uint, uint64:
		return fmt.Sprintf("the %T %v, which a float64 cannot hold exactly", x, x)
	}
	return fmt.Sprintf("a value of type %T", x)
}

func describeFloat(n float64, typ string) string {
	switch {
	case math.IsNaN(n):
		return "the " + typ + " NaN"
	case math.IsInf(n, 1):
		return "the " + typ + " +Inf"
	}
	return "the " + typ + " -Inf"
}

// valueError is the error for a pattern, or a part of one, that has a value
// that is no value. errors.Is tells it as ErrValue.
type valueError struct {
	method, key, what string
}

func (e *valueError) Error() string {
	return fmt.Sprintf("patrun: %s: the value of the key %q must be a string, a number or a boolean, not %s", e.method, e.key, e.what)
}

func (e *valueError) Unwrap() error { return ErrValue }
