// Package patrun provides a fast pattern matcher on map[string]string properties.
//
// Patterns are sets of key-value pairs. A pattern matches a query if all
// keys in the pattern are present in the query with the same values.
// A pattern value of "*" takes any value: the query need only have the key.
// When multiple patterns match, the most specific (most keys matched) wins.
// Patterns that match equally many keys are ranked by their keys in
// alphabetical order, and then an exact value ranks before "*".
//
// A pattern is a map that is not nil, and none of its keys is the empty
// string. Add and Remove panic if given anything else. A query may be any
// map: nothing matches a nil query, and a key that is the empty string is
// one that no pattern has.
package patrun

import (
	"encoding/json"
	"sort"
	"strings"
	"unicode/utf8"

	gex "github.com/rjrodger/gex/go"
)

const Version = "0.1.1"

// star is the pattern value that takes any value: a query matches it if it
// has the key, whatever the value, and does not if it lacks the key. It is
// stored in the tree as a value like any other, and is never a matcher's,
// so it means the same with or without the gex matcher.
const star = "*"

// Matcher produces MatchValues for pattern values that it recognises.
type Matcher interface {
	Make(key, fix string) (MatchValue, bool)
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
}

// ListEntry is one result from List.
type ListEntry struct {
	Match map[string]string
	Data  string
}

// keymap is the internal trie node.
type keymap struct {
	k string            // current key name
	v map[string]*keymap // value -> sub-trie (exact matches)
	s *keymap            // skip path (patterns without this key)
	g map[string][]MatchValue // gex/interval matchers per key
	d *string           // data stored here (nil = no data)

	// The star's node, v["*"], if this key has it. find looks for it at
	// every key it matches.
	a *keymap

	// The most pairs that any pattern can still match from this point of
	// the tree on. find uses this to leave branches that cannot do better
	// than the match it has.
	m int
}

// Patrun is the main pattern matcher.
type Patrun struct {
	top      *keymap
	matchers []Matcher
}

// New creates a new Patrun instance with the given options.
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

	return p
}

// Top returns the internal top-level keymap (for inspection).
func (p *Patrun) Top() *keymap {
	return p.top
}

// mustPattern panics unless pat can be a pattern: a map that is not nil,
// with no key that is the empty string.
func mustPattern(op string, pat map[string]string) {
	if pat == nil {
		panic("patrun: " + op + ": the pattern must be a map, not nil")
	}
	if _, has := pat[""]; has {
		panic("patrun: " + op + ": the pattern must not have the empty string as a key")
	}
}

// Add inserts a pattern with associated data. It panics if the pattern is
// nil or has the empty string as a key, as http.ServeMux.Handle does for a
// pattern that it cannot take. The matcher is then left as it was.
func (p *Patrun) Add(pat map[string]string, data *string) *Patrun {
	mustPattern("Add", pat)

	keys := make([]string, 0, len(pat))
	for k, v := range pat {
		_ = v
		keys = append(keys, k)
	}
	sort.Strings(keys)

	km := p.top

	for i := 0; i < len(keys); {
		key := keys[i]
		fix := pat[key]

		// Try matchers. The star is not a matcher's value.
		var mv MatchValue
		if fix != star {
			for _, m := range p.matchers {
				if v, ok := m.Make(key, fix); ok {
					mv = v
					break
				}
			}
		}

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
		} else if key < km.k {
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

	if km != nil {
		km.d = data
	}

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

func (p *Patrun) addMV(km *keymap, key string, mv MatchValue) *keymap {
	if km.g == nil {
		km.g = make(map[string][]MatchValue)
	}
	ga := km.g[key]

	// Check if same matcher already exists
	for _, existing := range ga {
		if existing.Same(mv) {
			return existing.Keymap()
		}
	}

	km.g[key] = append(ga, mv)
	newKM := &keymap{}
	mv.SetKeymap(newKM)
	return newKM
}

// Find looks up a pattern. Returns the data string and whether it was found.
// Nothing matches a nil query, not even the empty pattern.
func (p *Patrun) Find(pat map[string]string) (*string, bool) {
	result, _ := p.find(pat, false, false)
	if result == nil {
		return nil, false
	}
	return result, true
}

// FindExact looks up a pattern with exact matching (all keys must match).
func (p *Patrun) FindExact(pat map[string]string) (*string, bool) {
	result, _ := p.find(pat, true, false)
	if result == nil {
		return nil, false
	}
	return result, true
}

// Collect returns all matching data from wider to narrower patterns.
func (p *Patrun) Collect(pat map[string]string) []string {
	_, collection := p.find(pat, false, true)
	return collection
}

// An alternative not yet tried: where to resume, and the depth of the path.
type pending struct {
	km    *keymap
	alt   int
	depth int
}

// find returns the data of the most specific pattern that matches the query:
// the one with the most key/value pairs. Patterns with equally many pairs
// are ranked by their keys in alphabetical order, then by an exact value
// over a matcher, then by the order in which the matchers were added, then
// by a matcher over the star.
//
// Each step down the tree matches one more pair, so the depth of a node is
// the number of pairs in its pattern. The search is depth first, in ranking
// order, and keeps the first of the deepest nodes that hold data. Every
// branch that the query matches is a candidate, not only the first.
func (p *Patrun) find(pat map[string]string, exact bool, collect bool) (*string, []string) {
	if pat == nil {
		return nil, nil
	}

	patlen := len(pat)
	var collection []string

	// The most specific match so far. A branch is followed only while it
	// could match more than beat pairs, going by the reach that Add noted
	// on its nodes: more than the best match so far has or, for an exact
	// find, all of the query's. Collect follows every branch.
	var best *keymap
	beat := -1
	if exact {
		beat = patlen - 1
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
					collection = append(collection, *node.d)
				} else if (exact && depth == patlen) || (!exact && beat < depth) {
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

			if val, has := pat[key]; has {
				var ga []MatchValue
				if km.g != nil {
					ga = km.g[key]
				}

				// The alternatives for a key, in ranking order: the exact
				// value, then the gex/interval matchers in the order they
				// were added, then the star, which takes any value. The
				// star's own text is no exact value.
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

// Remove deletes data associated with a pattern. Like Add, it panics if
// the pattern is nil or has the empty string as a key.
func (p *Patrun) Remove(pat map[string]string) {
	mustPattern("Remove", pat)

	km := p.top
	var data *string

	type pathEntry struct {
		km *keymap
		v  string
		mv MatchValue
	}

	var path []pathEntry

	for km != nil {
		key := km.k

		if km.v != nil || km.g != nil {
			var nextkm *keymap

			if km.v != nil {
				if nk, ok := km.v[pat[key]]; ok {
					path = append(path, pathEntry{km: km, v: pat[key]})
					nextkm = nk
				}
			}

			if nextkm == nil && km.g != nil {
				if mvs, ok := km.g[key]; ok {
					for _, mv := range mvs {
						if mv.Fix() == pat[key] {
							path = append(path, pathEntry{km: km, v: pat[key], mv: mv})
							nextkm = mv.Keymap()
							break
						}
					}
				}
			}

			if nextkm != nil {
				data = nextkm.d
				km = nextkm
			} else {
				km = km.s
			}
		} else {
			km = nil
		}
	}

	if data != nil && len(path) > 0 {
		part := path[len(path)-1]
		if part.km != nil && part.km.v != nil {
			var point *keymap
			if part.mv != nil {
				point = part.mv.Keymap()
			} else {
				point = part.km.v[part.v]
			}
			if point != nil {
				point.d = nil
			}
		}
	}
}

// List returns all patterns matching a filter. An empty/nil filter returns
// all. A filter with the empty string as a key returns none: no pattern has
// such a pair.
func (p *Patrun) List(pat map[string]string) []ListEntry {
	if pat == nil {
		pat = map[string]string{}
	}

	var acc []ListEntry

	if _, has := pat[""]; has {
		return acc
	}

	if p.top.d != nil {
		acc = append(acc, ListEntry{
			Match: map[string]string{},
			Data:  *p.top.d,
		})
	}

	p.listDescend(p.top, pat, make(map[string]string), copyMap(pat), &acc)
	return acc
}

func (p *Patrun) listDescend(km *keymap, pat map[string]string, match map[string]string, missing map[string]string, acc *[]ListEntry) {
	if km.v == nil {
		return
	}

	key := km.k

	// Sorted values for deterministic ordering, the star after the exact
	// values, as it ranks.
	vals := sortedValues(km.v)

	patVal, patHasKey := pat[key]

	for _, val := range vals {
		// Check if this value matches the filter. A star in the filter
		// takes any value, so it asks only that a pattern has the key.
		if val == patVal || !patHasKey || patVal == star {
			iterMatch := copyMap(match)
			iterMatch[key] = val

			iterMissing := copyMap(missing)
			delete(iterMissing, key)

			nextkm := km.v[val]

			if len(iterMissing) == 0 && nextkm != nil && nextkm.d != nil {
				*acc = append(*acc, ListEntry{
					Match: copyMap(iterMatch),
					Data:  *nextkm.d,
				})
			}

			if nextkm != nil && nextkm.v != nil {
				p.listDescend(nextkm, pat, iterMatch, iterMissing, acc)
			}
		}
	}

	// Follow skip path
	if km.s != nil {
		p.listDescend(km.s, pat, copyMap(match), copyMap(missing), acc)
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

func copyMap(m map[string]string) map[string]string {
	c := make(map[string]string, len(m))
	for k, v := range m {
		c[k] = v
	}
	return c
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

// ToJSON returns a JSON representation of the internal trie.
func (p *Patrun) ToJSON() string {
	b, _ := json.Marshal(p.top)
	return string(b)
}

// GexMatcher handles glob-expression patterns using the gex library.
type GexMatcher struct{}

type gexMatchValue struct {
	fix    string
	g      *gex.Gexer
	keymap *keymap
}

func (m *GexMatcher) Make(key, fix string) (MatchValue, bool) {
	// A lone star is not a glob: it is patrun's own value for any value.
	// A glob is compiled to a regexp, which must be valid UTF-8, so a value
	// that is not is an exact value rather than a glob. Otherwise adding it
	// would panic.
	if fix != star && strings.ContainsAny(fix, "*?") && utf8.ValidString(fix) {
		g := gex.New(fix)
		return &gexMatchValue{fix: fix, g: g}, true
	}
	return nil, false
}

func (v *gexMatchValue) Match(val string) bool {
	return v.g.Match(val)
}

func (v *gexMatchValue) Same(other MatchValue) bool {
	if other == nil {
		return false
	}
	return other.Kind() == "gex" && other.Fix() == v.fix
}

func (v *gexMatchValue) Kind() string       { return "gex" }
func (v *gexMatchValue) Fix() string        { return v.fix }
func (v *gexMatchValue) Keymap() *keymap     { return v.keymap }
func (v *gexMatchValue) SetKeymap(km *keymap) { v.keymap = km }
