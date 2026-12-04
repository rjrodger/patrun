package patrun

import (
	"reflect"
	"testing"
)

// Router and Entry are the names that the TypeScript port and the
// definition in spec/ give a Patrun and a ListEntry. Each is an alias, so
// a value of one is a value of the other, with nothing to convert.
func TestNames(t *testing.T) {
	var r *Router = New()
	var p *Patrun = r
	data := "A"
	p.Add(map[string]string{"a": "1"}, &data)

	var entries []Entry = r.List(nil)
	var listed []ListEntry = entries
	if len(listed) != 1 || listed[0].Data != "A" || listed[0].Pattern["a"] != "1" {
		t.Fatalf("expected the one pattern, got %v", listed)
	}

	// One type, by either name.
	var router interface{} = r
	if _, ok := router.(*Patrun); !ok {
		t.Errorf("a *Router is not a *Patrun")
	}
	var list interface{} = entries
	if _, ok := list.([]ListEntry); !ok {
		t.Errorf("a []Entry is not a []ListEntry")
	}

	// An entry names its pattern Pattern, by either name of its type.
	made := Entry{Pattern: map[string]string{"a": "1"}, Data: "A"}
	if !reflect.DeepEqual(listed[0], ListEntry(made)) {
		t.Errorf("expected %v, got %v", made, listed[0])
	}
	if res, ok := r.Get(listed[0].Pattern); !ok || *res != "A" {
		t.Errorf("the pattern that List gives holds no data for Get")
	}

	// A function that takes one takes the other.
	count := func(r *Router) int { return len(r.List(nil)) }
	if got := count(New(Options{Gex: true})); got != 0 {
		t.Errorf("an empty router lists %d", got)
	}
	first := func(es []Entry) Entry { return es[0] }
	if e := first(p.List(map[string]string{"a": "1"})); e.Data != "A" {
		t.Errorf("expected A, got %q", e.Data)
	}
}
