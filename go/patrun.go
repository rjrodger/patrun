// Package patrun provides a fast pattern matcher on map[string]string properties.
//
// Patterns are sets of key-value pairs. A pattern matches a query if all
// keys in the pattern are present in the query with the same values.
// A pattern value of "*" takes any value: the query need only have the key.
// When multiple patterns match, the most specific (most keys matched) wins.
// Of patterns that match equally many keys, the first pair at which two
// differ decides: by its key in alphabetical order, or, at the same key, an
// exact value before "*". Options.Order names keys that come before the
// others in that key order.
//
// A pattern is a map that is not nil, and none of its keys is the empty
// string. Add and Remove panic if given anything else. A query may be any
// map: nothing matches a nil query, and a key that is the empty string is
// one that no pattern has.
//
// A Patrun has no lock. Find, FindExact, Collect, CollectExact, Get, List,
// String and ToJSON only read it, so any number of goroutines may call
// them at once. Add and Remove change it, and must not run at the same
// time as any other call: add the patterns first and then share the
// router, or guard it with a sync.RWMutex.
package patrun

import (
	"bytes"
	"encoding/json"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	gex "github.com/rjrodger/gex/go"
)

const Version = "0.4.0"

// star is the pattern value that takes any value: a query matches it if it
// has the key, whatever the value, and does not if it lacks the key. It is
// stored in the tree as a value like any other, and is never a matcher's,
// so it means the same with or without the gex matcher.
const star = "*"

// Matcher produces MatchValues for pattern values that it recognises.
type Matcher interface {
	Make(key, fix string) (MatchValue, bool)
}

// asker is a Matcher that can give the value that Make would give for a
// pattern's value that is only asked for, by Remove, Get and List. Such a
// value is told from the values that the matcher has made by their Same,
// and nothing is matched with it, so a matcher whose values are the same
// when their text is can give it without the work of making one that can
// match.
type asker interface {
	ask(key, fix string) (MatchValue, bool)
}

// MatchValue represents a non-literal match (gex glob, interval, etc.).
type MatchValue interface {
	Match(val string) bool
	Same(other MatchValue) bool
	Kind() string
	Fix() string
	Keymap() *keymap
	SetKeymap(km *keymap)
}

// Options configures a Patrun instance.
type Options struct {
	Gex      bool
	Interval bool

	// Order names the keys that come first in the router's key order, in
	// the order given. Every other key comes after them, in the order of
	// strings. With none, the key order is the order of strings.
	//
	// This is the order in which a pattern's keys are laid out in the tree,
	// so it is the order in which the pairs of two patterns are compared:
	// for Find, for Collect and for List. Each key is named once, and none
	// is the empty string, or New panics.
	Order []string
}

// ListEntry is one result from List: a pattern with the data it holds.
type ListEntry struct {
	Pattern map[string]string
	Data    string
}

// Entry is ListEntry, by the name that the TypeScript port and the
// definition in spec/ give it: PatrunEntry and Entry.
type Entry = ListEntry

// keymap is the internal tree node.
type keymap struct {
	k string                  // current key name
	v map[string]*keymap      // value -> sub-tree (exact matches)
	s *keymap                 // skip path (patterns without this key)
	g map[string][]MatchValue // gex/interval matchers per key
	d *string                 // data stored here (nil = no data)

	// The star's node, v["*"], if this key has it. find looks for it at
	// every key it matches.
	a *keymap

	// The most pairs that any pattern can still match from this point of
	// the tree on. find uses this to leave branches that cannot do better
	// than the match it has.
	m int
}

// Patrun is the router: the patterns, and the data that each holds.
type Patrun struct {
	top      *keymap
	matchers []Matcher

	// The place of each key that Options.Order names, or nil with none.
	place map[string]int
}

// Router is Patrun, by the name that the TypeScript port and the
// definition in spec/ give it: PatrunRouter and Router.
type Router = Patrun

// New creates a new Patrun instance with the given options.
//
// It panics if Options.Order names the empty string, which is not a key, or
// names a key twice. A key order is written in the program, so one that
// cannot be meant is a mistake in it, as a pattern that Add cannot take is.
// The order is copied: a change to the slice afterwards changes nothing.
func New(opts ...Options) *Patrun {
	var o Options
	if len(opts) > 0 {
		o = opts[0]
	}

	p := &Patrun{
		top: &keymap{},
	}

	if o.Gex {
		p.matchers = append(p.matchers, &GexMatcher{})
	}
	if o.Interval {
		p.matchers = append(p.matchers, &IntervalMatcher{})
	}

	if len(o.Order) > 0 {
		p.place = make(map[string]int, len(o.Order))
		for i, key := range o.Order {
			if key == "" {
				panic("patrun: New: Order must not name the empty string, which is not a key")
			}
			if _, named := p.place[key]; named {
				panic("patrun: New: Order names the key " + strconv.Quote(key) + " twice")
			}
			p.place[key] = i
		}
	}

	return p
}

// keyLess reports whether key a comes before key b in the router's key
// order: the keys that Options.Order names first, in its order, and then
// every other key in the order of strings.
func (p *Patrun) keyLess(a, b string) bool {
	if p.place != nil {
		pa, namedA := p.place[a]
		pb, namedB := p.place[b]
		if namedA || namedB {
			return namedA && (!namedB || pa < pb)
		}
	}
	return a < b
}

// Top returns the internal top-level keymap (for inspection).
func (p *Patrun) Top() *keymap {
	return p.top
}

// mustPattern panics unless pattern can be one: a map that is not nil,
// with no key that is the empty string.
func mustPattern(op string, pattern map[string]string) {
	if pattern == nil {
		panic("patrun: " + op + ": the pattern must be a map, not nil")
	}
	if _, has := pattern[""]; has {
		panic("patrun: " + op + ": the pattern must not have the empty string as a key")
	}
}

// sortedKeys returns the keys of a pattern in the router's key order.
func (p *Patrun) sortedKeys(pattern map[string]string) []string {
	keys := make([]string, 0, len(pattern))
	for k := range pattern {
		keys = append(keys, k)
	}
	if p.place == nil {
		sort.Strings(keys)
	} else {
		sort.Slice(keys, func(i, j int) bool { return p.keyLess(keys[i], keys[j]) })
	}
	return keys
}

// matchValue returns the matcher's value for a pattern's value, if a
// matcher takes it: a glob with Gex on, or an interval. The star is not a
// matcher's value.
func (p *Patrun) matchValue(key, fix string) MatchValue {
	if fix != star {
		for _, m := range p.matchers {
			if v, ok := m.Make(key, fix); ok {
				return v
			}
		}
	}
	return nil
}

// askValue returns the matcher's value for a pattern's value that is only
// asked for. It is told from the values that the tree holds by their Same,
// and nothing is matched with it.
func (p *Patrun) askValue(key, fix string) MatchValue {
	if fix != star {
		for _, m := range p.matchers {
			if a, ok := m.(asker); ok {
				if v, ok := a.ask(key, fix); ok {
					return v
				}
			} else if v, ok := m.Make(key, fix); ok {
				return v
			}
		}
	}
	return nil
}

// locate returns the node of a pattern, if the tree has one: where Add puts
// its data. It makes nothing. At each of the pattern's keys, the keys of
// the tree that come before it, which the pattern lacks, are passed over
// along the skip path.
func (p *Patrun) locate(pattern map[string]string) *keymap {
	km := p.top

	for _, key := range p.sortedKeys(pattern) {
		for km != nil && km.v != nil && p.keyLess(km.k, key) {
			km = km.s
		}

		if km == nil || km.v == nil || km.k != key {
			return nil
		}

		fix := pattern[key]

		if mv := p.askValue(key, fix); mv != nil {
			var node *keymap
			for _, existing := range km.g[key] {
				if existing.Same(mv) {
					node = existing.Keymap()
					break
				}
			}
			km = node
		} else {
			km = km.v[fix]
		}

		if km == nil {
			return nil
		}
	}

	return km
}

// Add inserts a pattern with associated data. With nil data it leaves the
// pattern holding nothing, as Remove does, and makes nothing in the tree
// for it.
//
// It panics if the pattern is nil or has the empty string as a key, as
// http.ServeMux.Handle does for a pattern that it cannot take. The router
// is then left as it was.
func (p *Patrun) Add(pattern map[string]string, data *string) *Patrun {
	mustPattern("Add", pattern)

	if data == nil {
		if km := p.locate(pattern); km != nil {
			km.d = nil
		}
		return p
	}

	keys := p.sortedKeys(pattern)

	km := p.top

	for i := 0; i < len(keys); {
		key := keys[i]
		fix := pattern[key]

		mv := p.matchValue(key, fix)

		// This pattern has this many pairs still to match from here.
		reached := km.m
		if km.m < len(keys)-i {
			km.m = len(keys) - i
		}

		if km.v != nil && key == km.k {
			// Existing key matches
			if mv != nil {
				km = p.addMV(km, key, mv)
			} else {
				km = km.value(fix)
			}
			i++
		} else if km.k == "" {
			// End of key path, new key. A node with no key yet has an empty
			// name for one: no key is the empty string.
			km.k = key
			km.v = make(map[string]*keymap)

			if mv != nil {
				km = p.addMV(km, key, mv)
			} else {
				km = km.value(fix)
			}
			i++
		} else if p.keyLess(key, km.k) {
			// Insert before existing key
			oldS := km.s
			oldG := km.g

			// The keys moved along the skip path keep their own reach, and
			// their star.
			km.s = &keymap{
				k: km.k,
				v: km.v,
				a: km.a,
				m: reached,
			}
			km.a = nil

			if oldS != nil {
				km.s.s = oldS
			}
			if oldG != nil {
				km.s.g = oldG
			}

			if km.g != nil {
				km.g = nil
			}

			km.k = key
			km.v = make(map[string]*keymap)

			if mv != nil {
				km = p.addMV(km, key, mv)
			} else {
				km = km.value(fix)
			}
			i++
		} else {
			// Follow skip path
			if km.s == nil {
				km.s = &keymap{}
			}
			km = km.s
			// Don't increment i - key not yet inserted
		}
	}

	km.d = data

	return p
}

// value returns the node for a value of this node's key, made if need be,
// and notes the star's.
func (km *keymap) value(fix string) *keymap {
	node := km.v[fix]
	if node == nil {
		node = &keymap{}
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
func (p *Patrun) addMV(km *keymap, key string, mv MatchValue) *keymap {
	if km.g == nil {
		km.g = make(map[string][]MatchValue)
	}
	ga := km.g[key]

	for _, existing := range ga {
		if existing.Same(mv) {
			if iv, ok := existing.(*intervalMatchValue); ok {
				iv.fix = mv.Fix()
			}
			return existing.Keymap()
		}
	}

	at := 0
	for at < len(ga) && mvLess(ga[at], mv) {
		at++
	}
	ga = append(ga, nil)
	copy(ga[at+1:], ga[at:])
	ga[at] = mv
	km.g[key] = ga

	newKM := &keymap{}
	mv.SetKeymap(newKM)
	return newKM
}

// mvLess reports whether one matcher's value comes before another for the
// same key. Of two that match a query's value the one that comes first
// wins, and the order is fixed by the values alone, so no answer depends on
// the order of adding. Every glob comes before every interval.
func mvLess(a, b MatchValue) bool {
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
		for i := range ga.rank {
			if ga.rank[i] != gb.rank[i] {
				return ga.rank[i] < gb.rank[i]
			}
		}
	}

	// Two globs alike in every count come in the order of their text.
	return a.Fix() < b.Fix()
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
func globRank(fix string) []float64 {
	fixed, ones, runs := 0.0, 0.0, 0.0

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

	return []float64{-fixed, -ones, runs}
}

// Find looks up a pattern. Returns the data string and whether it was found.
// Nothing matches a nil query, not even the empty pattern.
func (p *Patrun) Find(query map[string]string) (*string, bool) {
	result, _ := p.find(query, false, false)
	if result == nil {
		return nil, false
	}
	return result, true
}

// FindExact looks up a pattern with exact matching (all keys must match).
func (p *Patrun) FindExact(query map[string]string) (*string, bool) {
	result, _ := p.find(query, true, false)
	if result == nil {
		return nil, false
	}
	return result, true
}

// Collect returns the data of every pattern that matches the query, in the
// order of List, whatever their number of pairs.
func (p *Patrun) Collect(query map[string]string) []string {
	_, collection := p.find(query, false, true)
	return collection
}

// CollectExact returns the data of every pattern that matches the query and
// has every key of it, in the order of Find. Such patterns have the same
// keys, and differ in where they have a matcher's value or the star.
func (p *Patrun) CollectExact(query map[string]string) []string {
	_, collection := p.find(query, true, true)
	return collection
}

// An alternative not yet tried: where to resume, and the depth of the path.
type pending struct {
	km    *keymap
	alt   int
	depth int
}

// find returns the data of the most specific pattern that matches the query:
// the one with the most key/value pairs. Of patterns with equally many
// pairs, the first pair at which two differ decides, by its key in the
// router's key order, which is alphabetical unless Options.Order names keys
// to come first. At the same key an exact value comes first, then the
// matchers' values in their own order, a glob before an interval and the
// narrower of two globs or two intervals first, then the star.
//
// Each step down the tree matches one more pair, so the depth of a node is
// the number of pairs in its pattern. The search is depth first, in ranking
// order, and keeps the first of the deepest nodes that hold data. Every
// branch that the query matches is a candidate, not only the first.
func (p *Patrun) find(query map[string]string, exact bool, collect bool) (*string, []string) {
	if query == nil {
		return nil, nil
	}

	querylen := len(query)
	var collection []string

	// The most specific match so far. A branch is followed only while it
	// could match more than beat pairs, going by the reach that Add noted
	// on its nodes: more than the best match so far has or, for an exact
	// find, all of the query's. Collect follows every branch.
	var best *keymap
	beat := -1
	if exact {
		beat = querylen - 1
	}

	var km *keymap
	alt := 0   // next alternative at km: the exact value, matchers, the star
	depth := 0 // pairs matched on the current path
	var todo []pending
	node := p.top // the node just reached; the root matches any query

	for {
		if node != nil {
			if node.d != nil {
				if collect {
					if !exact || depth == querylen {
						collection = append(collection, *node.d)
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
				var ga []MatchValue
				if km.g != nil {
					ga = km.g[key]
				}

				// The alternatives for a key, in ranking order: the exact
				// value, then the matchers' values, which Add keeps in their
				// order, then the star, which takes any value. The star's
				// own text is no exact value.
				if alt == 0 {
					if val != star {
						node = km.v[val]
					}
					alt = 1
				}

				for node == nil && alt <= len(ga) {
					if ga[alt-1].Match(val) {
						node = ga[alt-1].Keymap()
					}
					alt++
				}

				any := km.a

				if node == nil && alt == len(ga)+1 {
					node = any
					alt++
				}

				if node != nil {
					// Still to try from here: the other matchers for this key,
					// the star, and then the patterns that do not have this
					// key (the skip trail).
					if alt <= len(ga) || (alt == len(ga)+1 && any != nil) {
						todo = append(todo, pending{km, alt, depth})
					} else if km.s != nil && !exact {
						todo = append(todo, pending{km.s, 0, depth})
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

	var data *string
	if best != nil {
		data = best.d
	}

	if collect {
		return nil, collection
	}
	return data, nil
}

// Remove leaves a pattern holding nothing. It looks for the pattern's own
// node, as Add would reach it, so a pattern that was never added changes
// nothing. Like Add, it panics if the pattern is nil or has the empty string
// as a key.
func (p *Patrun) Remove(pattern map[string]string) {
	mustPattern("Remove", pattern)

	if km := p.locate(pattern); km != nil {
		km.d = nil
	}
}

// Get returns the data held at exactly a pattern, and whether the pattern
// holds any. It looks for the pattern's own node, as Add would reach it: a
// value is had exactly, a glob and the star as themselves and not as tests
// of other values, and an interval by any of its spellings.
//
// What cannot be a pattern holds nothing: for nil, and for a map with the
// empty string as a key, it returns nil and false, and does not panic.
func (p *Patrun) Get(pattern map[string]string) (*string, bool) {
	if pattern == nil {
		return nil, false
	}
	if _, has := pattern[""]; has {
		return nil, false
	}

	if km := p.locate(pattern); km != nil && km.d != nil {
		return km.d, true
	}
	return nil, false
}

// List returns the patterns that hold data and have every pair of a partial
// pattern. The values of a key come in ranking order: the exact values, in
// the order of listedValues, then the matchers' values, the globs and then
// the intervals, each in their own order, and then the star.
//
// A value of the partial pattern is had exactly, or is "*", which asks only
// that a pattern has the key. It is never a test of other values: x* asks
// for the glob x* itself, and not for values that x* would take. An interval
// is asked for by any of its spellings. An empty or nil partial pattern
// returns all. One with the empty string as a key returns none: no pattern
// has such a pair.
func (p *Patrun) List(part map[string]string) []ListEntry {
	if part == nil {
		part = map[string]string{}
	}

	var acc []ListEntry

	if _, has := part[""]; has {
		return acc
	}

	// The empty pattern has no pairs, so it has every pair of a partial
	// pattern only when that has none.
	if len(part) == 0 && p.top.d != nil {
		acc = append(acc, ListEntry{
			Pattern: map[string]string{},
			Data:    *p.top.d,
		})
	}

	l := lister{p: p, part: part, acc: acc}
	l.descend(p.top, len(part))
	return l.acc
}

// lister is one listing.
type lister struct {
	p    *Patrun
	part map[string]string
	acc  []ListEntry

	// The pairs on the way to the node that is being listed, laid end to
	// end. One slice serves the whole listing: a pair is put on it for the
	// patterns that have it, and taken off after them.
	path []string

	// A value of the partial pattern that a matcher takes, as the matcher's
	// value, by key, or nil if none takes it. It is made when a key that has
	// matchers' values is first come to, as most listings need none.
	asked map[string]MatchValue
}

// askedValue returns the matcher's value for the partial pattern's value of
// a key.
func (l *lister) askedValue(key, fix string) MatchValue {
	mv, made := l.asked[key]
	if !made {
		mv = l.p.askValue(key, fix)
		if l.asked == nil {
			l.asked = make(map[string]MatchValue)
		}
		l.asked[key] = mv
	}
	return mv
}

// value lists the patterns that have a value of a key. missing is how many
// of the partial pattern's pairs are still to come after this one.
func (l *lister) value(key, val string, next *keymap, missing int) {
	// No pattern from the node on has as many pairs as the partial pattern
	// still asks for, going by the reach that Add noted on the node: the most
	// pairs that a pattern has from there on, along the skip path too.
	if next == nil || next.m < missing {
		return
	}

	l.path = append(l.path, key, val)

	if missing == 0 && next.d != nil {
		pattern := make(map[string]string, len(l.path)/2)
		for i := 0; i < len(l.path); i += 2 {
			pattern[l.path[i]] = l.path[i+1]
		}
		l.acc = append(l.acc, ListEntry{Pattern: pattern, Data: *next.d})
	}

	l.descend(next, missing)

	l.path = l.path[:len(l.path)-2]
}

// every lists the patterns that have any value of a node's key, in ranking
// order: the exact values, which are sorted for this, then the matchers'
// values, as the tree keeps them, then the star. A value is left out before
// the sort if no pattern that has it can have the pairs still asked for.
func (l *lister) every(km *keymap, key string, missing int) {
	for _, val := range listedValues(km.v, missing) {
		if val != star {
			l.value(key, val, km.v[val], missing)
		}
	}

	for _, mv := range km.g[key] {
		l.value(key, mv.Fix(), mv.Keymap(), missing)
	}

	if node := km.v[star]; node != nil {
		l.value(key, star, node, missing)
	}
}

// descend lists the patterns from a node on: those that have a value of
// its key, and then, along the skip path, those that do not, a key at a
// time. The path is as long as the tree has keys, so it is followed in a
// loop. The depth of the calls is the number of pairs of a pattern.
func (l *lister) descend(km *keymap, missing int) {
	for ; km != nil && km.v != nil; km = km.s {
		// No pattern from here on, along the path either, has as many
		// pairs as the partial pattern still asks for.
		if km.m < missing {
			return
		}

		key := km.k
		want, has := l.part[key]

		switch {
		// A key that the partial pattern lacks may have any value.
		case !has:
			l.every(km, key, missing)

		// A star in the partial pattern asks only that a pattern has the key.
		case want == star:
			l.every(km, key, missing-1)

		// One value is asked for. It is looked up, and nothing is sorted:
		// an exact value of the key, or the matcher's value that is the
		// same as it.
		default:
			l.value(key, want, km.v[want], missing-1)

			if ga := km.g[key]; len(ga) > 0 {
				if mv := l.askedValue(key, want); mv != nil {
					for _, held := range ga {
						if held.Same(mv) {
							l.value(key, held.Fix(), held.Keymap(), missing-1)
						}
					}
				}
			}
		}
	}
}

// sortedValues returns the exact values of a key in order, and then the
// star if the key has it.
func sortedValues(v map[string]*keymap) []string {
	vals := make([]string, 0, len(v))
	for val := range v {
		if val != star {
			vals = append(vals, val)
		}
	}
	sort.Strings(vals)
	if _, ok := v[star]; ok {
		vals = append(vals, star)
	}
	return vals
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
// With missing above zero, a value is left out, before the sort, if no
// pattern that has it can have that many more pairs, going by the reach of
// its node.
func listedValues(v map[string]*keymap, missing int) []string {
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

// String returns a human-readable representation.
func (p *Patrun) String() string {
	var str []string
	p.walk(p.top, nil, &str)
	return strings.Join(str, "\n")
}

func (p *Patrun) walk(n *keymap, vs []string, str *[]string) {
	if n.d != nil {
		*str = append(*str, strings.Join(vs, ", ")+" -> <"+*n.d+">")
	}

	// In ranking order: exact values, then matchers, then the star.
	value := func(val string) {
		vsc := make([]string, len(vs))
		copy(vsc, vs)
		vsc = append(vsc, n.k+"="+val)
		p.walk(n.v[val], vsc, str)
	}

	if n.v != nil {
		for _, val := range sortedValues(n.v) {
			if val != star {
				value(val)
			}
		}
	}

	if n.g != nil {
		gkeys := make([]string, 0, len(n.g))
		for k := range n.g {
			gkeys = append(gkeys, k)
		}
		sort.Strings(gkeys)

		for _, gk := range gkeys {
			for _, mv := range n.g[gk] {
				vsc := make([]string, len(vs))
				copy(vsc, vs)
				vsc = append(vsc, n.k+"~"+mv.Fix())
				if mv.Keymap() != nil {
					p.walk(mv.Keymap(), vsc, str)
				}
			}
		}
	}

	if n.v != nil && n.v[star] != nil {
		value(star)
	}

	if n.s != nil {
		vsc := make([]string, len(vs))
		copy(vsc, vs)
		p.walk(n.s, vsc, str)
	}
}

// ToJSON returns the internal tree as JSON, with the names that the
// TypeScript port's toJSON gives: for each node k, its key, v, the node of
// each of the key's values, g, the matchers' values for the key, s, the
// skip path, and d, its data. They are written in that order, and the
// values of a key in the order in which List gives them, so the text
// depends on the patterns alone. A matcher's value is written as its kind,
// its fix, which is the pattern's text, its meta and its keymap, the node
// it leads to.
func (p *Patrun) ToJSON() string {
	b, err := json.Marshal(p.top)
	if err != nil {
		return "{}"
	}
	return string(b)
}

// MarshalJSON writes a node as ToJSON describes. The fields of a node are
// not exported, so encoding/json would write none of them by itself.
func (km *keymap) MarshalJSON() ([]byte, error) {
	var b bytes.Buffer
	b.WriteByte('{')

	fields := 0
	field := func(name string, val any) error {
		raw, err := json.Marshal(val)
		if err != nil {
			return err
		}
		if fields > 0 {
			b.WriteByte(',')
		}
		fields++
		b.WriteString(`"` + name + `":`)
		b.Write(raw)
		return nil
	}

	if km.v != nil {
		if err := field("k", km.k); err != nil {
			return nil, err
		}

		// The values of the key, in the order in which List gives them, as
		// the TypeScript port writes them.
		var v bytes.Buffer
		v.WriteByte('{')
		for i, val := range listedValues(km.v, 0) {
			name, err := json.Marshal(val)
			if err != nil {
				return nil, err
			}
			node, err := json.Marshal(km.v[val])
			if err != nil {
				return nil, err
			}
			if i > 0 {
				v.WriteByte(',')
			}
			v.Write(name)
			v.WriteByte(':')
			v.Write(node)
		}
		v.WriteByte('}')
		if err := field("v", json.RawMessage(v.Bytes())); err != nil {
			return nil, err
		}
		if len(km.g) > 0 {
			g := make(map[string][]matchValueJSON, len(km.g))
			for key, mvs := range km.g {
				for _, mv := range mvs {
					g[key] = append(g[key], matchValueJSON{mv})
				}
			}
			if err := field("g", g); err != nil {
				return nil, err
			}
		}
	}
	if km.s != nil {
		if err := field("s", km.s); err != nil {
			return nil, err
		}
	}
	if km.d != nil {
		if err := field("d", *km.d); err != nil {
			return nil, err
		}
	}

	b.WriteByte('}')
	return b.Bytes(), nil
}

// matchValueJSON writes a matcher's value for ToJSON.
type matchValueJSON struct {
	mv MatchValue
}

func (j matchValueJSON) MarshalJSON() ([]byte, error) {
	meta := json.RawMessage("{}")
	if iv, ok := j.mv.(*intervalMatchValue); ok {
		raw, err := json.Marshal(iv.meta)
		if err != nil {
			return nil, err
		}
		meta = raw
	}

	out := struct {
		Kind   string          `json:"kind"`
		Fix    string          `json:"fix"`
		Meta   json.RawMessage `json:"meta"`
		Keymap *keymap         `json:"keymap,omitempty"`
	}{j.mv.Kind(), j.mv.Fix(), meta, j.mv.Keymap()}

	return json.Marshal(out)
}

// GexMatcher handles glob-expression patterns using the gex library.
type GexMatcher struct{}

type gexMatchValue struct {
	fix    string
	g      *gex.Gexer
	rank   []float64
	keymap *keymap
}

func (m *GexMatcher) Make(key, fix string) (MatchValue, bool) {
	if isGlob(fix) {
		g := gex.New(fix)
		return &gexMatchValue{fix: fix, g: g, rank: globRank(fix)}, true
	}
	return nil, false
}

// isGlob reports whether the gex matcher takes a value. A lone star is not
// a glob: it is patrun's own value for any value. A glob is compiled to a
// regexp, which must be valid UTF-8, so a value that is not is an exact
// value rather than a glob. Otherwise adding it would panic.
func isGlob(fix string) bool {
	return fix != star && strings.ContainsAny(fix, "*?") && utf8.ValidString(fix)
}

// ask gives a glob that is only asked for. A glob is the same as another
// when its text is, so it is not compiled.
func (m *GexMatcher) ask(key, fix string) (MatchValue, bool) {
	if isGlob(fix) {
		return gexAsked(fix), true
	}
	return nil, false
}

// gexAsked is a glob that is asked for, by its text.
type gexAsked string

func (v gexAsked) Match(val string) bool { return gex.New(string(v)).Match(val) }
func (v gexAsked) Same(other MatchValue) bool {
	return other != nil && other.Kind() == "gex" && other.Fix() == string(v)
}
func (v gexAsked) Kind() string      { return "gex" }
func (v gexAsked) Fix() string       { return string(v) }
func (v gexAsked) Keymap() *keymap   { return nil }
func (v gexAsked) SetKeymap(*keymap) {}

func (v *gexMatchValue) Match(val string) bool {
	return v.g.Match(val)
}

func (v *gexMatchValue) Same(other MatchValue) bool {
	if other == nil {
		return false
	}
	return other.Kind() == "gex" && other.Fix() == v.fix
}

func (v *gexMatchValue) Kind() string         { return "gex" }
func (v *gexMatchValue) Fix() string          { return v.fix }
func (v *gexMatchValue) Keymap() *keymap      { return v.keymap }
func (v *gexMatchValue) SetKeymap(km *keymap) { v.keymap = km }
