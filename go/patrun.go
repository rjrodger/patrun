// Package patrun is a pattern router on map[string]string properties.
//
// A pattern is a set of key-value pairs that holds data. A pattern matches
// a query if every key of the pattern is in the query with the same value.
// A pattern value of "*" takes any value: the query need only have the key.
// When several patterns match, the most specific, the one with the most
// pairs, wins. Of patterns with equally many pairs, the first pair at which
// two differ decides: by its key in the key order, or, at the same key, an
// exact value before a glob, a glob before an interval, and those before
// "*". Options.Order names keys that come before the others in the key
// order.
//
// A pattern is a map that is not nil, and none of its keys is the empty
// string. Add, Get, Remove, List and ListExact return an error, which
// errors.Is tells as ErrNilPattern or ErrEmptyKey, for anything else, and
// then change nothing. A query may be any map: nothing matches a nil query,
// and a key that is the empty string is one that no pattern has. No
// function or method of the package panics.
//
// The zero value of a Router is an empty router with no options, ready to
// use. A Router has no lock. Find, FindExact, Collect, CollectExact,
// Matches, Get, List, ListExact, String and MarshalJSON only read it, on a
// zero value too, so any number of goroutines may call them at once. Add,
// Remove and UnmarshalJSON change it, and must not run at the same time as
// any other call: add the patterns first and then share the router, or
// guard it with a sync.RWMutex.
package patrun

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"unicode/utf8"

	gex "github.com/rjrodger/gex/go"
)

// Version is the version of the module.
const Version = "0.4.0"

// The errors that the methods return, each wrapped with the name of the
// method. Test for them with errors.Is.
var (
	// ErrNilPattern is returned for a pattern that is nil.
	ErrNilPattern = errors.New("the pattern must be a map, not nil")

	// ErrEmptyKey is returned for a pattern, or a part of one, with the
	// empty string as a key.
	ErrEmptyKey = errors.New("the pattern must not have the empty string as a key")

	// ErrNilRouter is returned by a method that changes a router when it is
	// called on a nil *Router.
	ErrNilRouter = errors.New("the router must not be nil")

	// ErrEmptyOptionKey is returned by NewWith when Order, GexKeys or
	// IntervalKeys names the empty string.
	ErrEmptyOptionKey = errors.New("an option must not name the empty string, which is not a key")

	// ErrRepeatedOptionKey is returned by NewWith when Order, GexKeys or
	// IntervalKeys names a key twice.
	ErrRepeatedOptionKey = errors.New("an option must not name a key twice")

	// ErrNoData is returned by UnmarshalJSON for an entry that has no data
	// member.
	ErrNoData = errors.New("an entry must have data")
)

// star is the pattern value that takes any value: a query matches it if it
// has the key, whatever the value, and does not if it lacks the key. It is
// stored in the tree as a value like any other, and is never a matcher's,
// so it means the same with or without matchers.
const star = "*"

// Options configures a router made by NewWith.
type Options struct {
	// Gex turns on globs at every key, unless GexKeys names keys. A value
	// with a * or a ? in it, other than "*" alone, is then a glob: * takes
	// any run of characters and ? any one, and ** and *? are a * and a ?
	// themselves.
	Gex bool

	// GexKeys, if not empty, turns on globs at these keys only, whatever
	// Gex is. At any other key a value such as x* is an exact value.
	GexKeys []string

	// Interval turns on intervals at every key, unless IntervalKeys names
	// keys. A value such as >10, [1,5] or <0||>9 is then an interval, which
	// takes a query's value that is a decimal number inside it.
	Interval bool

	// IntervalKeys, if not empty, turns on intervals at these keys only,
	// whatever Interval is. At any other key a value such as [1,2] is an
	// exact value.
	IntervalKeys []string

	// Order names the keys that come first in the router's key order, in
	// the order given. Every other key comes after them, in the order of
	// strings. With none, the key order is the order of strings.
	//
	// This is the order in which a pattern's keys are laid out in the tree,
	// so it is the order in which the pairs of two patterns are compared:
	// for Find, for Collect and for List.
	Order []string
}

// Entry is a pattern with the data it holds, as List and Matches give it,
// and as a router is written to JSON. Its pattern is a fresh map, which the
// router does not hold.
type Entry[T any] struct {
	Pattern map[string]string `json:"pattern"`
	Data    T                 `json:"data"`
}

// Router is a pattern router: the patterns, and the data of type T that
// each holds. The zero value is an empty router with no options.
//
// Data is held by value: what a method returns is a copy, and changing it
// changes nothing in the router, unless T is a type that shares what it
// refers to, such as a pointer, a slice or a map.
type Router[T any] struct {
	top *keymap[T]

	gex      keysOn
	interval keysOn

	// The place of each key that Options.Order names, or nil with none.
	place map[string]int
}

// keysOn says at which keys a matcher works: every key, or those named.
type keysOn struct {
	all  bool
	keys map[string]int
}

func (o keysOn) at(key string) bool {
	_, named := o.keys[key]
	return o.all || named
}

// keymap is a node of the tree.
type keymap[T any] struct {
	k   string                // the key of the values below, "" if none
	v   map[string]*keymap[T] // value -> sub-tree (exact values and the star)
	s   *keymap[T]            // skip path (patterns without this key)
	g   []mvNode[T]           // matchers' values for the key, in ranking order
	d   T                     // the data of the pattern that ends here
	has bool                  // whether d is data

	// The star's node, v["*"], if this key has it. find looks for it at
	// every key it matches.
	a *keymap[T]

	// The most pairs that any pattern can still match from this point of
	// the tree on, along the skip path too. find uses this to leave
	// branches that cannot do better than the match it has.
	m int
}

// mvNode is a matcher's value of a key and the node it leads to.
type mvNode[T any] struct {
	mv   matchValue
	node *keymap[T]
}

// matchValue is a glob or an interval in a pattern.
type matchValue interface {
	// match reports whether a query's value is taken.
	match(val string) bool

	// same reports whether two values are one pattern value.
	same(other matchValue) bool

	// fix is the value as it is written in the pattern.
	fix() string
}

// New returns an empty router with no options. It is the same as new(Router[T]).
func New[T any]() *Router[T] {
	return &Router[T]{}
}

// NewWith returns an empty router with the given options. The slices of
// the options are copied: a change to them afterwards changes nothing.
//
// It returns an error, which errors.Is tells as ErrEmptyOptionKey or
// ErrRepeatedOptionKey, if Order, GexKeys or IntervalKeys names the empty
// string, which is not a key, or names a key twice.
func NewWith[T any](opts Options) (*Router[T], error) {
	r := &Router[T]{}

	gexKeys, err := keySet("GexKeys", opts.GexKeys)
	if err != nil {
		return nil, err
	}
	intervalKeys, err := keySet("IntervalKeys", opts.IntervalKeys)
	if err != nil {
		return nil, err
	}
	order, err := keySet("Order", opts.Order)
	if err != nil {
		return nil, err
	}

	r.gex = keysOn{all: opts.Gex && gexKeys == nil, keys: gexKeys}
	r.interval = keysOn{all: opts.Interval && intervalKeys == nil, keys: intervalKeys}
	r.place = order

	return r, nil
}

// keySet gives the place of each key that an option names, or nil if it
// names none.
func keySet(option string, keys []string) (map[string]int, error) {
	if len(keys) == 0 {
		return nil, nil
	}
	set := make(map[string]int, len(keys))
	for i, key := range keys {
		if key == "" {
			return nil, fmt.Errorf("patrun: NewWith: %s names the empty string: %w", option, ErrEmptyOptionKey)
		}
		if _, named := set[key]; named {
			return nil, fmt.Errorf("patrun: NewWith: %s names %q twice: %w", option, key, ErrRepeatedOptionKey)
		}
		set[key] = i
	}
	return set, nil
}

// keyLess reports whether key a comes before key b in the router's key
// order: the keys that Options.Order names first, in its order, and then
// every other key in the order of strings.
func (r *Router[T]) keyLess(a, b string) bool {
	if r.place != nil {
		pa, namedA := r.place[a]
		pb, namedB := r.place[b]
		if namedA || namedB {
			return namedA && (!namedB || pa < pb)
		}
	}
	return a < b
}

// checkPattern returns an error unless pattern can be one: a map that is
// not nil, with no key that is the empty string.
func checkPattern(method string, pattern map[string]string) error {
	if pattern == nil {
		return fmt.Errorf("patrun: %s: %w", method, ErrNilPattern)
	}
	return checkKeys(method, pattern)
}

// checkKeys returns an error if a pattern, or a part of one, has the empty
// string as a key.
func checkKeys(method string, pattern map[string]string) error {
	if _, has := pattern[""]; has {
		return fmt.Errorf("patrun: %s: %w", method, ErrEmptyKey)
	}
	return nil
}

// sortedKeys returns the keys of a pattern in the router's key order.
func (r *Router[T]) sortedKeys(pattern map[string]string) []string {
	keys := make([]string, 0, len(pattern))
	for k := range pattern {
		keys = append(keys, k)
	}
	if r.place == nil {
		sort.Strings(keys)
	} else {
		sort.Slice(keys, func(i, j int) bool { return r.keyLess(keys[i], keys[j]) })
	}
	return keys
}

// matchValue returns the matcher's value for a pattern's value, if a
// matcher works at the key and takes the value: a glob, then an interval.
// The star is not a matcher's value.
func (r *Router[T]) matchValue(key, fix string) matchValue {
	if fix == star {
		return nil
	}
	if r.gex.at(key) {
		if v, ok := makeGlob(fix); ok {
			return v
		}
	}
	if r.interval.at(key) {
		if v, ok := makeInterval(fix); ok {
			return v
		}
	}
	return nil
}

// askValue returns the matcher's value for a pattern's value that is only
// asked for, by Get, Remove and List. It is told from the values that the
// tree holds by their same, and nothing is matched with it, so a glob is
// not compiled.
func (r *Router[T]) askValue(key, fix string) matchValue {
	if fix == star {
		return nil
	}
	if r.gex.at(key) && isGlob(fix) {
		return &gexMatchValue{text: fix}
	}
	if r.interval.at(key) {
		if v, ok := makeInterval(fix); ok {
			return v
		}
	}
	return nil
}

// step is one step down the tree to a pattern's node: along the skip path,
// or to the node of a value of a key, exact or a matcher's.
type step[T any] struct {
	from *keymap[T]
	skip bool
	val  string // the exact value, when mv is -1
	mv   int    // the index of the matcher's value in from.g, or -1
}

// locate returns the node of a pattern, if the tree has one: where Add puts
// its data. It makes nothing. At each of the pattern's keys, the keys of
// the tree that come before it, which the pattern lacks, are passed over
// along the skip path. With steps, it notes the way down.
func (r *Router[T]) locate(pattern map[string]string, steps *[]step[T]) *keymap[T] {
	km := r.top
	if km == nil {
		return nil
	}

	note := func(s step[T]) {
		if steps != nil {
			*steps = append(*steps, s)
		}
	}

	for _, key := range r.sortedKeys(pattern) {
		for km != nil && km.v != nil && r.keyLess(km.k, key) {
			note(step[T]{from: km, skip: true, mv: -1})
			km = km.s
		}

		if km == nil || km.v == nil || km.k != key {
			return nil
		}

		fix := pattern[key]
		from := km
		km = nil

		// A glob too large to compile is held as an exact value, so a
		// value that is asked for as a glob may be either.
		if mv := r.askValue(key, fix); mv != nil {
			for i, held := range from.g {
				if held.mv.same(mv) {
					note(step[T]{from: from, mv: i})
					km = held.node
					break
				}
			}
		}
		if km == nil {
			if node := from.v[fix]; node != nil {
				note(step[T]{from: from, val: fix, mv: -1})
				km = node
			}
		}

		if km == nil {
			return nil
		}
	}

	return km
}

// Add puts data at a pattern, in place of any it held.
//
// It returns an error, which errors.Is tells as ErrNilRouter, if the
// router is nil, whatever the pattern. Otherwise it returns one that
// errors.Is tells as ErrNilPattern or ErrEmptyKey if the pattern is nil or
// has the empty string as a key. The router is then left as it was.
func (r *Router[T]) Add(pattern map[string]string, data T) error {
	if r == nil {
		return fmt.Errorf("patrun: Add: %w", ErrNilRouter)
	}
	if err := checkPattern("Add", pattern); err != nil {
		return err
	}
	if r.top == nil {
		r.top = &keymap[T]{}
	}

	keys := r.sortedKeys(pattern)

	km := r.top

	for i := 0; i < len(keys); {
		key := keys[i]
		fix := pattern[key]

		mv := r.matchValue(key, fix)

		// This pattern has this many pairs still to match from here.
		reached := km.m
		if km.m < len(keys)-i {
			km.m = len(keys) - i
		}

		if km.v != nil && key == km.k {
			// Existing key matches
			if mv != nil {
				km = km.addMV(mv)
			} else {
				km = km.value(fix)
			}
			i++
		} else if km.v == nil {
			// End of key path, new key.
			km.k = key
			km.v = make(map[string]*keymap[T])

			if mv != nil {
				km = km.addMV(mv)
			} else {
				km = km.value(fix)
			}
			i++
		} else if r.keyLess(key, km.k) {
			// Insert before the existing key. The keys moved along the skip
			// path keep their own reach, their matchers' values and their
			// star.
			km.s = &keymap[T]{
				k: km.k,
				v: km.v,
				g: km.g,
				a: km.a,
				s: km.s,
				m: reached,
			}
			km.a = nil
			km.g = nil

			km.k = key
			km.v = make(map[string]*keymap[T])

			if mv != nil {
				km = km.addMV(mv)
			} else {
				km = km.value(fix)
			}
			i++
		} else {
			// Follow skip path. The key is not yet placed.
			if km.s == nil {
				km.s = &keymap[T]{}
			}
			km = km.s
		}
	}

	km.d = data
	km.has = true

	return nil
}

// value returns the node for a value of this node's key, made if need be,
// and notes the star's.
func (km *keymap[T]) value(fix string) *keymap[T] {
	node := km.v[fix]
	if node == nil {
		node = &keymap[T]{}
		km.v[fix] = node
	}
	if fix == star {
		km.a = node
	}
	return node
}

// addMV returns the node for a matcher's value of a node's key, made if
// need be. The values of one key are kept in ranking order, which is the
// order in which find tries them: every glob before every interval, and of
// two globs, or two intervals, the narrower first. So each new value goes to
// its place, wherever it comes in the order of adding.
//
// An interval can be written in more than one way, and is the same pattern
// however it is written. It is kept as it was last written.
func (km *keymap[T]) addMV(mv matchValue) *keymap[T] {
	for _, held := range km.g {
		if held.mv.same(mv) {
			if iv, ok := held.mv.(*intervalMatchValue); ok {
				iv.text = mv.fix()
			}
			return held.node
		}
	}

	at := 0
	for at < len(km.g) && mvLess(km.g[at].mv, mv) {
		at++
	}
	node := &keymap[T]{}
	km.g = append(km.g, mvNode[T]{})
	copy(km.g[at+1:], km.g[at:])
	km.g[at] = mvNode[T]{mv: mv, node: node}
	return node
}

// mvLess reports whether one matcher's value comes before another for the
// same key. Of two that match a query's value the one that comes first
// wins, and the order is fixed by the values alone, so no answer depends on
// the order of adding. Every glob comes before every interval.
func mvLess(a, b matchValue) bool {
	ia, aiv := a.(*intervalMatchValue)
	ib, biv := b.(*intervalMatchValue)

	if aiv != biv {
		return biv
	}

	// Two intervals that the numbers they take do not tell apart come in an
	// order of their tests and numbers, and not of their text, as one
	// interval can be written in more than one way.
	if aiv {
		if c := placeCompare(ia.place, ib.place); c != 0 {
			return c < 0
		}
		return metaCompare(ia.meta, ib.meta) < 0
	}

	ga, aok := a.(*gexMatchValue)
	gb, bok := b.(*gexMatchValue)
	if aok && bok {
		ra, rb := globRank(ga.text), globRank(gb.text)
		for i := range ra {
			if ra[i] != rb[i] {
				return ra[i] < rb[i]
			}
		}
	}

	// Two globs alike in every count come in the order of their text.
	return a.fix() < b.fix()
}

// globRank gives what places a glob: how many of its characters are fixed,
// and how many ?s and *s it has, as gex reads it. A * is any run of
// characters and a ? any one character. First every ** is a star itself,
// and then every *? a question mark itself, which are fixed characters like
// any other.
//
// The glob with more fixed characters comes first, then the one with more
// ?s, then the one with fewer *s. So ab* comes before a*, a? before a*, and
// a* before *a*.
func globRank(fix string) [3]int {
	fixed, ones, runs := 0, 0, 0

	// A character that is neither a star nor a question mark stands for each
	// star or question mark that is written to be itself.
	parts := strings.ReplaceAll(strings.ReplaceAll(fix, "**", "x"), "*?", "x")

	for _, part := range parts {
		switch part {
		case '*':
			runs++
		case '?':
			ones++
		default:
			fixed++
		}
	}

	return [3]int{-fixed, -ones, runs}
}

// Find returns the data of the most specific pattern that matches the
// query, and true, or the zero value of T and false if none matches.
// Nothing matches a nil query, not even the empty pattern.
func (r *Router[T]) Find(query map[string]string) (T, bool) {
	if best := r.search(query, false, nil, nil); best != nil {
		return best.d, true
	}
	var zero T
	return zero, false
}

// FindExact is Find of the patterns that have every key of the query.
func (r *Router[T]) FindExact(query map[string]string) (T, bool) {
	if best := r.search(query, true, nil, nil); best != nil {
		return best.d, true
	}
	var zero T
	return zero, false
}

// Collect returns the data of every pattern that matches the query, or nil
// if none does. The patterns come in the order of List, whatever their
// number of pairs.
func (r *Router[T]) Collect(query map[string]string) []T {
	var all []T
	r.search(query, false, func(km *keymap[T], _ []pair) {
		all = append(all, km.d)
	}, nil)
	return all
}

// CollectExact returns the data of every pattern that matches the query and
// has every key of it, in the order of Find, or nil if there is none. Such
// patterns have the same keys, and differ in where they have a matcher's
// value or the star.
func (r *Router[T]) CollectExact(query map[string]string) []T {
	var all []T
	r.search(query, true, func(km *keymap[T], _ []pair) {
		all = append(all, km.d)
	}, nil)
	return all
}

// Matches returns an entry for every pattern that matches the query, or nil
// if none does: the patterns whose data Collect gives, most specific first,
// so that the data of the first is what Find gives. Patterns with more
// pairs come first, and of those with as many pairs, the one that Collect
// gives first.
func (r *Router[T]) Matches(query map[string]string) []Entry[T] {
	var all []Entry[T]
	var path []pair
	r.search(query, false, func(km *keymap[T], pairs []pair) {
		all = append(all, Entry[T]{Pattern: patternOf(pairs), Data: km.d})
	}, &path)
	sort.SliceStable(all, func(i, j int) bool {
		return len(all[i].Pattern) > len(all[j].Pattern)
	})
	return all
}

// pair is one pair of a pattern as the tree holds it: a key and a value,
// and whether the value is a matcher's.
type pair struct {
	key, val string
	matcher  bool
}

// patternOf returns the pattern of the pairs on the way to a node.
func patternOf(pairs []pair) map[string]string {
	pattern := make(map[string]string, len(pairs))
	for _, p := range pairs {
		pattern[p.key] = p.val
	}
	return pattern
}

// An alternative not yet tried: where to resume, and the depth of the path.
type pending[T any] struct {
	km    *keymap[T]
	alt   int
	depth int
}

// search walks the patterns that hold data and match the query. With
// exact, a pattern must also have every key of the query.
//
// With visit, it gives visit every such pattern's node, in the order of
// Collect, and returns nil. With path also, it notes the pairs on the way
// to each node in it, and gives them to visit. Without visit, it returns
// the node of the most specific pattern, or nil if none matches: the one
// with the most pairs, and of patterns with equally many pairs, the first
// that it comes to. The first pair at which two differ decides, by its key
// in the router's key order. At the same key an exact value comes first,
// then the matchers' values in their own order, a glob before an interval
// and the narrower of two globs or two intervals first, then the star.
//
// Each step down the tree matches one more pair, so the depth of a node is
// the number of pairs in its pattern. The search is depth first, in ranking
// order. Every branch that the query matches is a candidate, not only the
// first.
func (r *Router[T]) search(query map[string]string, exact bool, visit func(*keymap[T], []pair), path *[]pair) *keymap[T] {
	if query == nil || r == nil || r.top == nil {
		return nil
	}

	querylen := len(query)

	// The most specific match so far. A branch is followed only while it
	// could match more than beat pairs, going by the reach that Add noted
	// on its nodes: more than the best match so far has or, for an exact
	// find, all of the query's. A visit follows every branch.
	var best *keymap[T]
	beat := -1
	if exact {
		beat = querylen - 1
	}

	var km *keymap[T]
	alt := 0   // next alternative at km: the exact value, matchers, the star
	depth := 0 // pairs matched on the current path
	var todo []pending[T]
	node := r.top // the node just reached; the root matches any query

	for {
		if node != nil {
			if node.has {
				if visit != nil {
					if !exact || depth == querylen {
						if path != nil {
							visit(node, (*path)[:depth])
						} else {
							visit(node, nil)
						}
					}
				} else if (exact && depth == querylen) || (!exact && beat < depth) {
					best = node
					beat = depth

					if exact {
						break
					}
				}
			}

			km = node
			alt = 0
			node = nil
		}

		// Follow the keys at this point, in order, to the next that matches,
		// unless nothing from here on could beat the best match.
		for km != nil && km.v != nil && depth+km.m > beat {
			key := km.k

			if val, has := query[key]; has {
				ga := km.g
				var chosen pair

				// The alternatives for a key, in ranking order: the exact
				// value, then the matchers' values, which Add keeps in their
				// order, then the star, which takes any value. The star's
				// own text is no exact value.
				if alt == 0 {
					if val != star {
						node = km.v[val]
						chosen = pair{key, val, false}
					}
					alt = 1
				}

				for node == nil && alt <= len(ga) {
					if ga[alt-1].mv.match(val) {
						node = ga[alt-1].node
						chosen = pair{key, ga[alt-1].mv.fix(), true}
					}
					alt++
				}

				starNode := km.a

				if node == nil && alt == len(ga)+1 {
					node = starNode
					chosen = pair{key, star, false}
					alt++
				}

				if node != nil {
					if path != nil {
						*path = append((*path)[:depth], chosen)
					}

					// Still to try from here: the other matchers for this key,
					// the star, and then the patterns that do not have this
					// key (the skip trail).
					if alt <= len(ga) || (alt == len(ga)+1 && starNode != nil) {
						todo = append(todo, pending[T]{km, alt, depth})
					} else if km.s != nil && !exact {
						todo = append(todo, pending[T]{km.s, 0, depth})
					}
					break
				}

				// The query has this key, but nothing here matches its value,
				// so an exact match is impossible. Otherwise follow the skip
				// trail.
				if exact {
					break
				}
			}

			km = km.s
			alt = 0
		}

		if node != nil {
			depth++
			continue
		}

		// Dead end: go back to the latest untried alternative.
		if len(todo) == 0 {
			break
		}

		last := todo[len(todo)-1]
		todo = todo[:len(todo)-1]
		km, alt, depth = last.km, last.alt, last.depth
	}

	return best
}

// Remove clears the data of a pattern. It returns true if the pattern held
// data, and false if it held none. It looks for the pattern's own node, as
// Add would reach it, as Get does, so a pattern that was never added
// changes nothing.
//
// The nodes of the tree that then hold no data and lead to none are taken
// out of it, so that the router is as if the pattern had never been added,
// but for one thing: an interval that a longer pattern shares keeps the
// spelling it was last added with, as Add keeps it.
//
// It returns an error, as Add does, if the pattern is nil or has the empty
// string as a key, and then changes nothing.
func (r *Router[T]) Remove(pattern map[string]string) (bool, error) {
	if err := checkPattern("Remove", pattern); err != nil {
		return false, err
	}
	if r == nil {
		return false, nil
	}

	var steps []step[T]
	km := r.locate(pattern, &steps)
	if km == nil || !km.has {
		return false, nil
	}

	var zero T
	km.d = zero
	km.has = false

	prune(steps, km)
	return true, nil
}

// prune takes out of the tree the nodes on the way to a node whose data was
// cleared that now hold no data and lead to none, from the node up, and
// sets the reach of those that are left.
//
// A node that has no values of its key left takes the place of the node
// along its skip path, so that the keys of the tree are as Add would have
// laid them out for the patterns that are left. Its own data stays.
func prune[T any](steps []step[T], km *keymap[T]) {
	node := km
	changed := tidy(node)

	for i := len(steps) - 1; i >= 0; i-- {
		st := steps[i]
		from := st.from

		if node.empty() {
			changed = true
			switch {
			case st.skip:
				from.s = nil
			case st.mv >= 0:
				from.g = append(from.g[:st.mv], from.g[st.mv+1:]...)
				if len(from.g) == 0 {
					from.g = nil
				}
			default:
				delete(from.v, st.val)
				if st.val == star {
					from.a = nil
				}
			}
		}

		if tidy(from) {
			changed = true
		}

		// Nothing below has changed what this node holds or reaches, so
		// nothing above it changes either.
		if !changed {
			return
		}
		changed = false
		node = from
	}
}

// empty reports whether a node holds no data and leads to none.
func (km *keymap[T]) empty() bool {
	return !km.has && km.v == nil && km.s == nil
}

// tidyKey makes a node that has no values of its key left the node along
// its skip path, or a node with no key. It reports whether the node
// changed.
func (km *keymap[T]) tidyKey() bool {
	if km.v == nil || len(km.v) > 0 || len(km.g) > 0 {
		return false
	}
	if s := km.s; s != nil {
		km.k, km.v, km.g, km.a, km.s, km.m = s.k, s.v, s.g, s.a, s.s, s.m
	} else {
		km.k, km.v, km.g, km.a = "", nil, nil, nil
	}
	return true
}

// tidy is tidyKey, and then sets the reach of the node from its values and
// its skip path. It reports whether the node changed.
func tidy[T any](km *keymap[T]) bool {
	changed := km.tidyKey()

	m := 0
	if km.s != nil {
		m = km.s.m
	}
	for _, node := range km.v {
		if m < node.m+1 {
			m = node.m + 1
		}
	}
	for _, held := range km.g {
		if m < held.node.m+1 {
			m = held.node.m + 1
		}
	}
	if km.m != m {
		km.m = m
		changed = true
	}
	return changed
}

// Get returns the data held at exactly a pattern, and true, or the zero
// value of T and false if the pattern holds none. It looks for the
// pattern's own node, as Add would reach it: a value is had exactly, a glob
// and the star as themselves and not as tests of other values, and an
// interval by any of its spellings.
//
// It returns an error, as Add does, if the pattern is nil or has the empty
// string as a key.
func (r *Router[T]) Get(pattern map[string]string) (T, bool, error) {
	var zero T
	if err := checkPattern("Get", pattern); err != nil {
		return zero, false, err
	}
	if r == nil {
		return zero, false, nil
	}
	if km := r.locate(pattern, nil); km != nil && km.has {
		return km.d, true, nil
	}
	return zero, false, nil
}

// List returns the patterns that hold data and have every pair of a part,
// a partial pattern, with their data. A nil or empty part lists every
// pattern. The values of a key come in ranking order: the exact values,
// whole numbers first in numeric order and then the others as text, then
// the matchers' values, the globs and then the intervals, each in their own
// order, and then the star.
//
// A value of the part is had exactly, or is "*", which asks only that a
// pattern has the key. It is never a test of other values: x* asks for the
// glob x* itself, and not for values that x* would take. An interval is
// asked for by any of its spellings.
//
// It returns an error, as Add does, if the part has the empty string as a
// key.
func (r *Router[T]) List(part map[string]string) ([]Entry[T], error) {
	return r.listEntries("List", part, false)
}

// ListExact is List of the patterns that have exactly the keys of the part
// and no other. An empty or nil part lists the empty pattern, if it holds
// data.
func (r *Router[T]) ListExact(part map[string]string) ([]Entry[T], error) {
	return r.listEntries("ListExact", part, true)
}

func (r *Router[T]) listEntries(method string, part map[string]string, exact bool) ([]Entry[T], error) {
	if err := checkKeys(method, part); err != nil {
		return nil, err
	}
	var acc []Entry[T]
	r.list(part, exact, func(pairs []pair, km *keymap[T]) {
		acc = append(acc, Entry[T]{Pattern: patternOf(pairs), Data: km.d})
	})
	return acc, nil
}

// list gives emit each pattern that List or ListExact lists, in order, with
// the pairs on the way to its node. The slice of pairs is only good for
// the call.
func (r *Router[T]) list(part map[string]string, exact bool, emit func([]pair, *keymap[T])) {
	if r == nil || r.top == nil {
		return
	}

	// The empty pattern has no pairs, so it has every pair of a partial
	// pattern only when that has none. With exact it is then the only one.
	if len(part) == 0 {
		if r.top.has {
			emit(nil, r.top)
		}
		if exact {
			return
		}
	}

	l := lister[T]{r: r, part: part, exact: exact, emit: emit}
	l.descend(r.top, len(part))
}

// lister is one listing.
type lister[T any] struct {
	r     *Router[T]
	part  map[string]string
	exact bool
	emit  func([]pair, *keymap[T])

	// The pairs on the way to the node that is being listed. One slice
	// serves the whole listing: a pair is put on it for the patterns that
	// have it, and taken off after them.
	path []pair

	// A value of the part that a matcher takes, as the matcher's value, by
	// key, or nil if none takes it. It is made when a key that has
	// matchers' values is first come to, as most listings need none.
	asked map[string]matchValue
}

// askedValue returns the matcher's value for the part's value of a key.
func (l *lister[T]) askedValue(key, fix string) matchValue {
	mv, made := l.asked[key]
	if !made {
		mv = l.r.askValue(key, fix)
		if l.asked == nil {
			l.asked = make(map[string]matchValue)
		}
		l.asked[key] = mv
	}
	return mv
}

// value lists the patterns that have a value of a key. missing is how many
// of the part's pairs are still to come after this one.
func (l *lister[T]) value(p pair, next *keymap[T], missing int) {
	// No pattern from the node on has as many pairs as the part still asks
	// for, going by the reach that Add noted on the node: the most pairs
	// that a pattern has from there on, along the skip path too.
	if next == nil || next.m < missing {
		return
	}

	l.path = append(l.path, p)

	if missing == 0 && next.has {
		l.emit(l.path, next)
	}

	// With exact, a pattern that has every pair asked for has no other.
	if !(l.exact && missing == 0) {
		l.descend(next, missing)
	}

	l.path = l.path[:len(l.path)-1]
}

// every lists the patterns that have any value of a node's key, in ranking
// order: the exact values, which are sorted for this, then the matchers'
// values, as the tree keeps them, then the star. A value is left out before
// the sort if no pattern that has it can have the pairs still asked for.
func (l *lister[T]) every(km *keymap[T], missing int) {
	key := km.k
	for _, val := range listedValues(km.v, missing) {
		if val != star {
			l.value(pair{key, val, false}, km.v[val], missing)
		}
	}

	for _, held := range km.g {
		l.value(pair{key, held.mv.fix(), true}, held.node, missing)
	}

	if node := km.v[star]; node != nil {
		l.value(pair{key, star, false}, node, missing)
	}
}

// descend lists the patterns from a node on: those that have a value of
// its key, and then, along the skip path, those that do not, a key at a
// time. The path is as long as the tree has keys, so it is followed in a
// loop. The depth of the calls is the number of pairs of a pattern.
func (l *lister[T]) descend(km *keymap[T], missing int) {
	for ; km != nil && km.v != nil; km = km.s {
		// No pattern from here on, along the path either, has as many
		// pairs as the part still asks for.
		if km.m < missing {
			return
		}

		key := km.k
		want, has := l.part[key]

		switch {
		// A key that the part lacks may have any value, unless the
		// patterns are to have no other keys.
		case !has:
			if !l.exact {
				l.every(km, missing)
			}

		// A star in the part asks only that a pattern has the key.
		case want == star:
			l.every(km, missing-1)

		// One value is asked for. It is looked up, and nothing is sorted:
		// an exact value of the key, or the matcher's value that is the
		// same as it.
		default:
			l.value(pair{key, want, false}, km.v[want], missing-1)

			if len(km.g) > 0 {
				if mv := l.askedValue(key, want); mv != nil {
					for _, held := range km.g {
						if held.mv.same(mv) {
							l.value(pair{key, held.mv.fix(), true}, held.node, missing-1)
						}
					}
				}
			}
		}
	}
}

// isWhole reports whether a value is a whole number: written in digits,
// with no leading zero.
func isWhole(val string) bool {
	if val == "" || (val[0] == '0' && len(val) > 1) {
		return false
	}
	for i := 0; i < len(val); i++ {
		if val[i] < '0' || '9' < val[i] {
			return false
		}
	}
	return true
}

// listedValues returns the values of a key in the order in which List gives
// them: whole numbers first, in numeric order, then the other values as
// text, and the star last, as it ranks. Of two whole numbers the shorter is
// the smaller, and two of one length compare as text.
//
// A value is left out, before the sort, if no pattern that has it can have
// missing more pairs, going by the reach of its node.
func listedValues[T any](v map[string]*keymap[T], missing int) []string {
	class := func(val string) int {
		if val == star {
			return 2
		}
		if isWhole(val) {
			return 0
		}
		return 1
	}

	vals := make([]string, 0, len(v))
	for val, node := range v {
		if missing <= node.m {
			vals = append(vals, val)
		}
	}
	sort.Slice(vals, func(i, j int) bool {
		a, b := vals[i], vals[j]
		ca, cb := class(a), class(b)
		if ca != cb {
			return ca < cb
		}
		if ca == 0 && len(a) != len(b) {
			return len(a) < len(b)
		}
		return a < b
	})
	return vals
}

// String returns one line for each pattern that holds data, in the order of
// List: its pairs in the key order, joined by ", ", then " -> " and its
// data in angle brackets, as fmt.Sprint writes it. A pair is written
// key=value, or key~value where the value is a glob or an interval.
func (r *Router[T]) String() string {
	var b strings.Builder
	r.list(nil, false, func(pairs []pair, km *keymap[T]) {
		if b.Len() > 0 {
			b.WriteByte('\n')
		}
		for i, p := range pairs {
			if i > 0 {
				b.WriteString(", ")
			}
			b.WriteString(p.key)
			if p.matcher {
				b.WriteByte('~')
			} else {
				b.WriteByte('=')
			}
			b.WriteString(p.val)
		}
		b.WriteString(" -> <")
		b.WriteString(fmt.Sprint(km.d))
		b.WriteByte('>')
	})
	return b.String()
}

// MarshalJSON writes the router as a JSON array of its entries, in the
// order of List: {"pattern":{...},"data":...} for each. The options are
// not written.
func (r *Router[T]) MarshalJSON() ([]byte, error) {
	entries := []Entry[T]{}
	r.list(nil, false, func(pairs []pair, km *keymap[T]) {
		entries = append(entries, Entry[T]{Pattern: patternOf(pairs), Data: km.d})
	})
	return json.Marshal(entries)
}

// UnmarshalJSON replaces the patterns of the router with the entries of a
// JSON array, as MarshalJSON writes them, added in order. The router keeps
// its options. The JSON null changes nothing.
//
// It returns an error if the text is not such an array, if an entry's
// pattern is null or missing or has the empty string as a key (ErrNilPattern
// and ErrEmptyKey), if an entry has no data member (ErrNoData), or if the
// router is nil (ErrNilRouter). The router is then left as it was.
func (r *Router[T]) UnmarshalJSON(data []byte) error {
	if r == nil {
		return fmt.Errorf("patrun: UnmarshalJSON: %w", ErrNilRouter)
	}
	if bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
		return nil
	}

	var raw []map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return fmt.Errorf("patrun: UnmarshalJSON: %w", err)
	}

	next := &Router[T]{gex: r.gex, interval: r.interval, place: r.place}

	for i, entry := range raw {
		var pattern map[string]string
		if text, has := entry["pattern"]; has {
			if err := json.Unmarshal(text, &pattern); err != nil {
				return fmt.Errorf("patrun: UnmarshalJSON: entry %d: %w", i, err)
			}
		}
		if err := checkPattern(fmt.Sprintf("UnmarshalJSON: entry %d", i), pattern); err != nil {
			return err
		}
		text, has := entry["data"]
		if !has {
			return fmt.Errorf("patrun: UnmarshalJSON: entry %d: %w", i, ErrNoData)
		}
		var value T
		if err := json.Unmarshal(text, &value); err != nil {
			return fmt.Errorf("patrun: UnmarshalJSON: entry %d: %w", i, err)
		}
		if err := next.Add(pattern, value); err != nil {
			return err
		}
	}

	r.top = next.top
	return nil
}

// makeGlob returns the glob that a value is, if it is one.
func makeGlob(fix string) (*gexMatchValue, bool) {
	if !isGlob(fix) {
		return nil, false
	}
	g, ok := compileGlob(fix)
	if !ok {
		return nil, false
	}
	return &gexMatchValue{text: fix, g: g}, true
}

// compileGlob compiles a glob. gex panics for a glob whose regexp is too
// large to compile, and such a value is an exact value instead.
func compileGlob(fix string) (g *gex.Gexer, ok bool) {
	defer func() {
		if recover() != nil {
			g, ok = nil, false
		}
	}()
	return gex.New(fix), true
}

// isGlob reports whether a value is written as a glob. A lone star is not a
// glob: it is patrun's own value for any value. A glob is compiled to a
// regexp, which must be valid UTF-8, so a value that is not is an exact
// value rather than a glob.
func isGlob(fix string) bool {
	return fix != star && strings.ContainsAny(fix, "*?") && utf8.ValidString(fix)
}

// gexMatchValue is a glob. One that is only asked for, by Get, Remove and
// List, is not compiled, and has no g.
type gexMatchValue struct {
	text string
	g    *gex.Gexer
}

func (v *gexMatchValue) match(val string) bool {
	return v.g != nil && v.g.Match(val)
}

// same reports whether two globs are one: a glob is the same as another
// when its text is.
func (v *gexMatchValue) same(other matchValue) bool {
	o, ok := other.(*gexMatchValue)
	return ok && o.text == v.text
}

func (v *gexMatchValue) fix() string { return v.text }
