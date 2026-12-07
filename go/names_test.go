package patrun

import (
	"encoding/json"
	"reflect"
	"testing"
)

// Router and Entry are the names that the npm package and the definition
// in spec/ give a router and an entry: PatrunRouter and PatrunEntry, and
// Router and Entry. The aliases Patrun and ListEntry are gone. An entry
// names its pattern Pattern and its data Data, in Go and in JSON.
func TestNames(t *testing.T) {
	var r *Router[string] = New[string]()
	mustAdd(t, r, map[string]string{"a": "1"}, "A")

	var entries []Entry[string] = mustList(t, r, nil)
	if len(entries) != 1 || entries[0].Data != "A" || entries[0].Pattern["a"] != "1" {
		t.Fatalf("expected the one pattern, got %v", entries)
	}

	made := Entry[string]{Pattern: map[string]string{"a": "1"}, Data: "A"}
	if !reflect.DeepEqual(entries[0], made) {
		t.Errorf("expected %v, got %v", made, entries[0])
	}
	if got := mustGet(t, r, entries[0].Pattern); got != "A" {
		t.Errorf("the pattern that List gives holds no data for Get, got %q", got)
	}

	b, err := json.Marshal(made)
	if err != nil || string(b) != `{"pattern":{"a":"1"},"data":"A"}` {
		t.Errorf("an entry as JSON expected {\"pattern\":{\"a\":\"1\"},\"data\":\"A\"}, got %s, %v", b, err)
	}

	// The pattern of an entry is the caller's: a change to it changes
	// nothing in the router.
	entries[0].Pattern["a"] = "2"
	if got := mustGet(t, r, map[string]string{"a": "1"}); got != "A" {
		t.Errorf("a change to a listed pattern changed the router: Get(a=1) gave %q", got)
	}
	if got := datas(mustList(t, r, map[string]string{"a": "1"})); got != "A" {
		t.Errorf("a change to a listed pattern changed the router: List gave %q", got)
	}
	matched := r.Matches(map[string]string{"a": "1"})
	matched[0].Pattern["b"] = "x"
	if got := r.Matches(map[string]string{"a": "1"}); len(got[0].Pattern) != 1 {
		t.Errorf("a change to a matched pattern changed the router: %v", got)
	}
}
