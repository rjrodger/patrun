/* Copyright (c) 2013-2022 Richard Rodger, MIT License */

// TODO: matchers should accept string[] of key names - only operate on these keys

// TODO: expose walk as method for general purpose

import { Gex } from 'gex'

import {
  Matcher,
  MatchValue,
  GexMatcher,
  IntervalMatcher,
  codecmp,
  mvcmp,
} from './lib/matchers'

// A value of a pattern: a string, a number or a boolean. A number or a
// boolean is stored as the string it converts to. A key whose value is
// null or undefined is left out of the pattern.
type PatrunValue = string | number | boolean | null | undefined

// A pattern, and the partial pattern that list takes: a map of keys to
// values.
type PatrunPattern = { [key: string]: PatrunValue }

// What an object of type P must be to be given as a pattern: each of its
// members a value. So an object typed by an interface is a pattern, as
// one written as a literal is, and an array, or an object with an array or
// another object for a value, is not.
type PatrunPatternOf<P> = {
  [K in keyof P as Exclude<K, symbol>]?: PatrunValue
}

// What find is asked about: a map. Its pairs are its own keys that have a
// string, a number or a boolean for a value, and any other value is no
// value.
type PatrunQuery = { [key: string]: any }

// The earlier name of PatrunQuery, kept so that code that names it still
// compiles.
/** @deprecated Use `PatrunQuery`. */
type PatrunSubject = PatrunQuery

// The options of a router.
interface PatrunOptions {
  // Match values that have a * or a ? in them as globs.
  gex?: boolean

  // Match values such as >10 or [10,20] as intervals of numbers.
  interval?: boolean

  // The keys that come first in the router's key order, in the order
  // given. Every other key comes after them, in alphabetical order.
  order?: readonly string[]
}

// What a customizer may give for a pattern: a function that find calls
// with the query and the pattern's data, and whose result find answers,
// and a function that remove asks whether the data is to go.
type PatrunFind<Data = any, Found = Data> = (
  this: PatrunRouter<Data, Found>,
  query: PatrunQuery,
  data: Data,
) => Found

type PatrunRemove<Data = any> = (
  pattern: PatrunPattern,
  data: Data,
) => boolean | void

// A customizer: a function that add calls with each pattern, which it may
// change, and its data, which is null or undefined when add is given none.
// It may have the options as its own members.
type PatrunCustomizer<Data = any, Found = Data> = ((
  this: PatrunRouter<Data, Found>,
  pattern: { [key: string]: any },
  data: Data | null | undefined,
) =>
  | void
  | PatrunFind<Data, Found>
  | { find?: PatrunFind<Data, Found>; remove?: PatrunRemove<Data> }) &
  PatrunOptions

// One of the patterns that list gives: the pattern as it is stored, its
// values as strings, with its data and, if a customizer gave one, the
// function that find calls.
interface PatrunEntry<Data = any, Found = Data> {
  pattern: { [key: string]: string }
  data: Data
  find?: PatrunFind<Data, Found>
}

// A router. Data is what a pattern holds. Found is what find answers,
// which is the data unless a customizer's function answers otherwise.
interface PatrunRouter<Data = any, Found = Data> {
  // Store data at a pattern. With no data, null or undefined, the pattern
  // is left holding nothing.
  add<P extends object & PatrunPatternOf<P>>(
    pattern: P,
    data?: Data | null,
  ): this

  // The data of the most specific pattern that matches the query, or
  // null. With exact, the pattern must have every pair of the query.
  find(
    query: PatrunQuery,
    exact?: boolean | null,
    collect?: false | null,
  ): Found | null

  // With collect, the data of every pattern that matches.
  find(
    query: PatrunQuery,
    exact: boolean | null | undefined,
    collect: true,
  ): Data[]

  find(
    query: PatrunQuery,
    exact: boolean | null | undefined,
    collect: boolean,
  ): Found | null | Data[]

  // The data of the most specific pattern that matches the query and
  // has every key of it, or null: find with exact.
  findExact(query: PatrunQuery): Found | null

  // The earlier spelling of findExact, kept so that code that calls it
  // still runs.
  findexact(query: PatrunQuery): Found | null

  // The data of every pattern that matches the query, in the order of
  // list, whatever their number of pairs: find with collect.
  collect(query: PatrunQuery): Data[]

  // The data of every pattern that matches the query and has every key
  // of it, in the order of find: find with exact and collect.
  collectExact(query: PatrunQuery): Data[]

  // Leave a pattern holding nothing.
  remove<P extends object & PatrunPatternOf<P>>(pattern: P): void

  // The data held at exactly this pattern, as it was added, or null.
  get<P extends object & PatrunPatternOf<P>>(pattern: P): Data | null

  // The patterns that hold data and have every pair of a partial pattern,
  // or with none, all of them. With exact, only those that have no other
  // keys than the partial pattern's.
  list<P extends object & PatrunPatternOf<P>>(
    part?: P | null,
    exact?: boolean,
  ): PatrunEntry<Data, Found>[]

  // The patterns and their data as text, one to a line, or with tree as a
  // tree. A formatter gives the text of each pattern's data.
  toString(formatter?: (data: Data) => string, tree?: boolean): string
  toString(tree: boolean): string
  inspect(formatter?: (data: Data) => string, tree?: boolean): string
  inspect(tree: boolean): string

  // The tree as JSON text, which is the same for the same patterns in
  // whatever order they were added.
  toJSON(indent?: number | string): string

  // The root of the tree.
  top(): any
}

// Makes a router, called with or without new.
interface PatrunMaker {
  <Data = any, Found = Data>(
    custom?: PatrunOptions | PatrunCustomizer<Data, Found> | null,
  ): PatrunRouter<Data, Found>
  new <Data = any, Found = Data>(
    custom?: PatrunOptions | PatrunCustomizer<Data, Found> | null,
  ): PatrunRouter<Data, Found>
}

const hasOwn = Object.prototype.hasOwnProperty
const protoOf = Object.getPrototypeOf
const objproto: any = Object.prototype
const funcproto: any = Function.prototype

// The pattern value that takes any value: a query matches it if it has a
// value for the key, whatever the value, and does not if it has none. It
// is stored in the tree as a value like any other, and is never a
// matcher's, so it means the same with or without gex.
const STAR = '*'

// Nothing that the router keeps for itself inherits from Object.prototype,
// so no lookup inside it can find a member that other code has added there.

// A map keyed by the values or keys of patterns, with no prototype. Every
// string is then an ordinary key, __proto__ and constructor among them: a
// lookup never finds an inherited member, and a store never reaches
// Object.prototype or any other object outside the router.
function strmap(): any {
  return Object.create(null)
}

// The prototype of the tree's nodes: empty and frozen, with no prototype
// of its own. A node made with Object.create(null) would be as safe, but
// the engine keeps such an object as a hash table, and find, which reads
// several members of each node it visits, then takes twice as long.
const nodeproto = Object.freeze(Object.create(null))

function newnode(): any {
  return Object.create(nodeproto)
}

// A pattern or a query is a map: an object written as a literal, or one
// with no prototype. null is not a map, nor is an array, a function, a
// string, or an instance of a class. An object literal of another realm,
// whose prototype has none itself, is a map too.
//
// Only a map's own properties are its pairs, never what it inherits. A
// pattern's keys are the enumerable ones, those that Object.keys lists. A
// query is asked for one key at a time, and has a pair for a key that is
// its own, enumerable or not. Asking that costs find nothing, where asking
// whether the key is also enumerable makes find a fifth slower.
function ismap(val: any): boolean {
  if (null == val || 'object' !== typeof val) return false
  var proto = protoOf(val)
  return null === proto || objproto === proto || null === protoOf(proto)
}

// What a value is, for the message of an error. An object is named as
// the caller says, as it is refused for a different reason as a pattern
// than as a value of one.
function kind(val: any, object: string): string {
  return null === val
    ? 'null'
    : void 0 === val
      ? 'undefined'
      : Array.isArray(val)
        ? 'an array'
        : 'object' === typeof val
          ? object
          : 'a ' + typeof val
}

// The pairs of a map that is to be a pattern, as add stores them and
// remove looks for them: its keys that have a value, in the router's key
// order, and each value as a string. The keys are its own enumerable ones.
//
// A value is a string, a number or a boolean, a number or boolean as the
// string it converts to, which is all that a query's value can match.
// null and undefined are no value, and their keys are left out. What
// cannot be a pattern is refused: a value that is not a map, a map with the
// empty string as a key, which is not a key, and any other kind of value.
//
// `what` names the method, for the message of the error. With none, as
// for a pattern that is only asked about, nothing is refused: what cannot
// be a pattern has no pairs, and the answer is undefined.
type Pairs = { keys: string[]; fixes: string[] }

function pairsof(
  pattern: any,
  what: string,
  keycmp: (a: string, b: string) => number,
): Pairs
function pairsof(
  pattern: any,
  what: null,
  keycmp: (a: string, b: string) => number,
): Pairs | undefined
function pairsof(
  pattern: any,
  what: string | null,
  keycmp: (a: string, b: string) => number,
): Pairs | undefined {
  if (!ismap(pattern)) {
    if (null === what) return void 0

    throw new TypeError(
      'patrun: ' +
        what +
        ': the pattern must be a map (an object literal, or an object with' +
        ' no prototype), not ' +
        kind(pattern, 'an object with a prototype of its own'),
    )
  }

  var names = Object.keys(pattern)

  if (-1 < names.indexOf('')) {
    if (null === what) return void 0

    throw new TypeError(
      'patrun: ' +
        what +
        ': the pattern must not have the empty string as a key',
    )
  }

  var keys: string[] = []
  var vals = strmap()

  for (var i = 0; i < names.length; i++) {
    var val = pattern[names[i]]
    if (null == val) continue

    var txt = text(val)
    if (void 0 === txt) {
      if (null === what) return void 0

      throw new TypeError(
        'patrun: ' +
          what +
          ': the value of the key ' +
          JSON.stringify(names[i]) +
          ' must be a string, a number or a boolean, not ' +
          kind(val, 'an object'),
      )
    }

    keys.push(names[i])
    vals[names[i]] = txt
  }

  keys.sort(keycmp)

  return { keys: keys, fixes: keys.map((key) => vals[key]) }
}

// A router's key order, from its order option: the keys that the
// option names come first, in the order it gives them, and every other key
// after them, in the order of strings. With no option that is the order of
// strings alone.
//
// This is the order in which a pattern's keys are laid out in the tree, so
// it is the order in which the pairs of two patterns are compared: for
// find, for collect and for list. For find, a pattern with more pairs
// still comes first, whatever its keys.
//
// The option is an array that names each key once, and a key is a string
// that is not empty. Any other is refused, as it can only be a mistake. It
// is read here once, so a change to the array afterwards changes nothing.
function keyorder(first: any): (a: string, b: string) => number {
  if (null == first) return codecmp

  if (!Array.isArray(first)) {
    throw new TypeError(
      'patrun: the order option must be an array of keys, not ' +
        kind(first, 'an object'),
    )
  }

  // The place of each key that is named. It has no prototype, so a key
  // such as constructor has a place only if it is named.
  var place = strmap()
  var count = first.length

  for (var i = 0; i < count; i++) {
    var key = first[i]

    if ('string' !== typeof key || '' === key) {
      throw new TypeError(
        'patrun: the order option must name keys, which are strings that' +
          ' are not empty, not ' +
          ('' === key ? 'the empty string' : kind(key, 'an object')),
      )
    }

    if (void 0 !== place[key]) {
      throw new TypeError(
        'patrun: the order option names the key ' +
          JSON.stringify(key) +
          ' twice',
      )
    }

    place[key] = i
  }

  if (0 === count) return codecmp

  return function keycmp(a: string, b: string): number {
    var pa = place[a]
    var pb = place[b]
    return void 0 !== pa
      ? void 0 !== pb
        ? pa - pb
        : -1
      : void 0 !== pb
        ? 1
        : codecmp(a, b)
  }
}

// A member of a value that comes from outside the router, such as an
// option or the find of a customizer: its own, or one that it inherits, but
// never one from Object.prototype or Function.prototype, which other code
// may have added to.
function member(obj: any, key: string): any {
  for (
    var o = obj;
    null != o && objproto !== o && funcproto !== o;
    o = protoOf(o)
  ) {
    if (hasOwn.call(o, key)) return obj[key]
  }
}

// The text that a query's value is matched by. Only a string, a number or
// a boolean can match, a number or boolean as the string it converts to.
// Any other value, such as null, an object or an array, matches nothing,
// not even the star: the query has no pair for that key.
function text(val: any): string | undefined {
  var type = typeof val
  return 'string' === type
    ? val
    : 'number' === type || 'boolean' === type
      ? String(val)
      : void 0
}

// How many pairs a query has: its own keys with a value that can match.
// An exact find must match them all.
function paircount(query: any): number {
  var keys = Object.getOwnPropertyNames(query)
  var count = 0
  for (var i = 0; i < keys.length; i++) {
    if (void 0 !== text(query[keys[i]])) count++
  }
  return count
}

// The order in which list gives the values of a key: whole numbers first,
// in numeric order, then the other values as text, by code point, and the
// star last, as it ranks. A whole number is written in digits with no
// leading zero, so of two the shorter is the smaller, and two of one
// length compare as text.
const WHOLE = /^(0|[1-9][0-9]*)$/

// A string that can indent JSON text: nothing but the white space that
// JSON allows between its tokens.
const BLANK = /^[ \t\r\n]*$/

function valcmp(a: string, b: string): number {
  var ca = STAR === a ? 2 : WHOLE.test(a) ? 0 : 1
  var cb = STAR === b ? 2 : WHOLE.test(b) ? 0 : 1
  return ca !== cb
    ? ca - cb
    : 0 === ca && a.length !== b.length
      ? a.length - b.length
      : codecmp(a, b)
}

// Define a member. defineProperty reads its descriptor's members through
// the descriptor's prototype as well, so the descriptor has none.
function define(obj: any, key: string, val: any, shown: boolean) {
  var desc = strmap()
  desc.value = val
  desc.writable = true
  desc.enumerable = shown
  desc.configurable = shown
  Object.defineProperty(obj, key, desc)
}

// An ordinary object from pairs laid end to end, a key and then its value,
// for a caller to keep. Each pair is defined rather than assigned, so that a
// key named __proto__ is an ordinary property of the object.
function plain(pairs: string[]): any {
  var obj = {}
  for (var i = 0; i < pairs.length; i += 2) {
    define(obj, pairs[i], pairs[i + 1], true)
  }
  return obj
}

// Whether any pattern from a node on has as many pairs as a listing still
// asks for, going by the reach that add noted on the node: the most pairs
// that a pattern has from there on, along the skip trail too. A node with
// no key has no pairs after it.
function reaches(node: any, missing: number): boolean {
  return 0 === missing || missing <= node.m
}

// The exact values of a key in the order of listing, the star among them
// and last. With pairs still asked for, a value is left out before the
// sort if no pattern that has it can have as many.
function ranked(valmap: any, missing: number): string[] {
  var vals = Object.keys(valmap)

  if (0 < missing) {
    vals = vals.filter((val) => reaches(valmap[val], missing))
  }

  return vals.sort(valcmp)
}

// A node that a listing has left to go into one of the values of its key,
// with how far the listing was through those values. The listing comes
// back to it once the patterns that have that value are listed.
type Place = {
  // The node, which has a key and the values of it.
  keymap: any
  // How many of the pairs asked for the patterns from the node on are
  // still to have, and how many after a value of its key.
  missing: number
  after: number
  // The exact values of the key that are to be gone into, in order, and
  // how many of them have been.
  vals: string[]
  vi: number
  // The matchers' values likewise, and the one that they are to be the
  // same as, if only one value is asked for.
  mvs: MatchValue[]
  gi: number
  wantmv: MatchValue | null
  // Whether the star is still to be gone into.
  star: boolean
  // The node that was left before this one. For a place that is free to
  // be used again, the next that is.
  up: Place | null
}

// No values. It is shared, and never changed.
const NONE: any[] = []

function Patrun(custom?: any) {
  // The router itself is an ordinary object, as callers hold it. Every
  // member that it is used by is its own.
  var self: any = {}
  var top: any = newnode()

  let matchers: Matcher[] = []

  if (member(custom, 'gex')) {
    matchers.push(new GexMatcher())
  }

  if (member(custom, 'interval')) {
    matchers.push(new IntervalMatcher())
  }

  // The key order, which is fixed for the life of the router.
  var keycmp = keyorder(member(custom, 'order'))

  // Provide internal search order structure
  self.top = function () {
    return top
  }

  // Note on a node the most pairs that any pattern can still match from
  // that point of the tree on. find uses this to leave branches that cannot
  // do better than the match it has. The property is not enumerable, so the
  // tree reads the same through top and toJSON.
  function reach(keymap: any, pairs: number) {
    if (void 0 === keymap.m) {
      define(keymap, 'm', pairs, false)
    } else if (keymap.m < pairs) {
      keymap.m = pairs
    }
  }

  // The node for a value of a keymap's key, made if need be. The star's
  // node is also noted on the keymap itself, as find looks for it at every
  // key it matches. Like the reach, the note is not enumerable, so the
  // tree reads the same through top and toJSON.
  function valnode(keymap: any, fix: string) {
    var node = keymap.v[fix] || (keymap.v[fix] = newnode())
    if (STAR === fix && void 0 === keymap.a) {
      define(keymap, 'a', node, false)
    }
    return node
  }

  // The matcher's value for a pattern's value, if a matcher takes it: a
  // glob with gex on, or an interval. The star is not a matcher's value.
  function matchvalue(key: string, fix: string): MatchValue | undefined {
    return STAR === fix
      ? undefined
      : matchers.reduce<MatchValue | undefined>(
          (m, t) => m || t.make(key, fix),
          undefined,
        )
  }

  // The matcher's value for a pattern's value that is only asked for, by
  // remove, get and list. It is told from the values that the tree holds
  // by their `same`, and nothing is matched with it, so a matcher may give
  // it without the work that a value that can match takes.
  //
  // A matcher has an `ask` only if its class gives it one. A matcher is an
  // ordinary object, so one without would inherit a member of that name
  // that other code has added to Object.prototype, and it is looked for
  // as an option is.
  function askvalue(key: string, fix: string): MatchValue | undefined {
    if (STAR === fix) return undefined

    for (var mi = 0; mi < matchers.length; mi++) {
      var ask = member(matchers[mi], 'ask')
      var mv =
        'function' === typeof ask
          ? ask.call(matchers[mi], key, fix)
          : matchers[mi].make(key, fix)

      if (mv) return mv
    }

    return undefined
  }

  // The node for a matcher's value of a keymap's key, made if need be. The
  // values of one key are kept in ranking order, which is the order in
  // which find tries them: every glob before every interval, and of two
  // globs, or two intervals, the narrower first. So each new value goes to
  // its place, wherever it comes in the order of adding.
  //
  // An interval can be written in more than one way, and is the same
  // pattern however it is written. It is kept as it was last written.
  function matchnode(keymap: any, key: string, mv: MatchValue) {
    var g = keymap.g || (keymap.g = strmap())
    var ga = g[key] || (g[key] = [])
    var held = ga.find((gmv: MatchValue) => gmv.same(mv))

    if (held) {
      held.fix = mv.fix
    } else {
      var at = 0
      while (at < ga.length && mvcmp(ga[at], mv) < 0) {
        at++
      }
      ga.splice(at, 0, mv)
      held = mv
    }

    return held.keymap || (held.keymap = newnode())
  }

  // The node of a pattern, from its pairs, if the tree has one: where add
  // puts its data. Nothing is made. At each of the pattern's keys, the keys
  // of the tree that come before it, which the pattern does not have, are
  // passed over along the skip path.
  function locate(keys: string[], fixes: string[]): any {
    var keymap: any = top

    for (var i = 0; i < keys.length; i++) {
      var key = keys[i]

      while (keymap && keymap.v && keycmp(keymap.k, key) < 0) {
        keymap = keymap.s
      }

      if (!keymap || !keymap.v || key !== keymap.k) return void 0

      var mv = askvalue(key, fixes[i])

      if (mv) {
        var ga = keymap.g && keymap.g[key]
        var same = ga && ga.find((gmv: MatchValue) => gmv.same(mv))
        keymap = same && same.keymap
      } else {
        keymap = keymap.v[fixes[i]]
      }

      if (!keymap) return void 0
    }

    return keymap
  }

  self.add = function (pattern: any, data: any) {
    // What cannot be a pattern is refused before a customizer sees it.
    pairsof(pattern, 'add', keycmp)

    // An ordinary object, as a customizer may read it and change it.
    pattern = { ...pattern }

    var customizer =
      'function' === typeof custom ? custom.call(self, pattern, data) : null

    // The pairs to store, as the customizer left them.
    var pairs = pairsof(pattern, 'add', keycmp)
    var keys = pairs.keys
    var fixes = pairs.fixes

    // No data, which is null or undefined: the pattern is left holding
    // nothing, as by remove, and nothing is made in the tree for it.
    if (null == data) {
      var held = locate(keys, fixes)
      if (held) {
        delete held.d
      }
      return self
    }

    var keymap: any = top
    var valmap: any

    // Partial matches return next wider match - see partial-match test.
    // Traverse the key path (keys are ordered), insert preserves order.
    for (var i = 0; i < keys.length; i++) {
      // console.log('L', i, keys.length)

      var key = keys[i]
      var fix = fixes[i]

      let mv = matchvalue(key, fix)

      // This pattern has this many pairs still to match from here.
      var reached = keymap.m
      reach(keymap, keys.length - i)

      valmap = keymap.v

      // console.log('S0',key,fix,keymap,valmap)

      // An existing key
      if (valmap && key == keymap.k) {
        keymap = mv ? matchnode(keymap, key, mv) : valnode(keymap, fix)
      }

      // End of key path reached, so this is a new key, ordered last. A
      // node that has no key yet has no name for one: no key is empty.
      else if (!keymap.k) {
        keymap.k = key
        keymap.v = strmap()

        keymap = mv ? matchnode(keymap, key, mv) : valnode(keymap, fix)
      }

      // Insert key orders before next existing key in path, so insert
      else if (keycmp(key, keymap.k) < 0) {
        // console.log('S1-c', key, keymap.k)
        var s = keymap.s
        var g = keymap.g

        keymap.s = newnode()
        keymap.s.k = keymap.k
        keymap.s.v = keymap.v

        if (s) {
          keymap.s.s = s
        }
        if (g) {
          keymap.s.g = g
        }

        // The keys moved along the skip path keep their own reach, and
        // the note of their star.
        reach(keymap.s, reached)

        if (void 0 !== keymap.a) {
          define(keymap.s, 'a', keymap.a, false)
          keymap.a = void 0
        }

        if (keymap.g) {
          keymap.g = strmap()
        }

        keymap.k = key
        keymap.v = strmap()

        keymap = mv ? matchnode(keymap, key, mv) : valnode(keymap, fix)
      }

      // Follow skip path: the patterns that do not have this key
      else {
        keymap = keymap.s || (keymap.s = newnode())

        // NOTE: current key is still not inserted
        i--
      }
    }

    keymap.d = data

    if (customizer) {
      var remover = member(customizer, 'remove')
      keymap.f =
        'function' === typeof customizer
          ? customizer
          : member(customizer, 'find')
      keymap.r = 'function' === typeof remover ? remover : void 0
    }

    return self
  }

  // The data of the most specific pattern that matches the query and has
  // every key of it: find with exact.
  self.findExact = function (query: any) {
    return self.find(query, true)
  }

  // The earlier spelling of findExact.
  self.findexact = function (query: any) {
    return self.find(query, true)
  }

  // The data of every pattern that matches the query, in the order of
  // list, whatever their number of pairs: find with collect.
  self.collect = function (query: any) {
    return self.find(query, false, true)
  }

  // The data of every pattern that matches the query and has every key
  // of it, in the order of find: find with exact and collect.
  self.collectExact = function (query: any) {
    return self.find(query, true, true)
  }

  // Find the data of the most specific pattern that matches the query:
  // the one with the most key/value pairs. Of patterns with equally many
  // pairs, the first pair at which two differ decides, by its key in the
  // router's key order, which is alphabetical unless the order option names
  // keys to come first. At the same key an exact value comes first, then
  // the matchers' values in their own order, a glob before an interval and
  // the narrower of two globs or two intervals first, then the star.
  //
  // The query is a map, and its pairs are its own keys that have a
  // string, a number or a boolean for a value. Nothing matches a query
  // that is not a map, not even the empty pattern.
  //
  // Each step down the tree matches one more pair, so the depth of a node is
  // the number of pairs in its pattern. The search is depth first, in ranking
  // order, and keeps the first of the deepest nodes that hold data. Every
  // branch that the query matches is a candidate, not only the first.
  //
  // With exact, a pattern must also have every pair of the query. With
  // collect, the answer is the data of every pattern that matches, in the
  // order of the search, and with both, of every pattern that matches
  // exactly: they have the same keys, and differ in where they have a
  // matcher's value or the star.
  self.find = function (query: any, exact: any, collect: any) {
    if (!ismap(query)) return collect ? [] : null

    var querylen = exact ? paircount(query) : 0

    // The data of every match, for collect. Like the list of untried
    // alternatives below, it is made only when there is something to put
    // in it: most finds need neither, and making the two took a tenth of
    // the time of a find.
    var collection: any[] | null = collect ? [] : null

    // The most specific match so far. A branch is followed only while it
    // could match more than `beat` pairs, going by the reach that add noted
    // on its nodes: more than the best match so far has or, for an exact
    // find, all of the query's. Collect follows every such branch.
    var best: any = null
    var beat = exact ? querylen - 1 : -1

    var keymap: any = null
    var alt = 0 // next alternative at keymap: the exact value, matchers, the star
    var depth = 0 // pairs matched on the current path
    var pending: any[] | null = null // untried alternatives: keymap, alt, depth
    var node: any = top // the node just reached; the root matches any query

    while (true) {
      if (node) {
        if (void 0 !== node.d) {
          if (collect) {
            if (!exact || depth === querylen) {
              ;(collection as any[]).push(node.d)
            }
          } else if (exact ? depth === querylen : beat < depth) {
            best = node
            beat = depth

            if (exact) break
          }
        }

        keymap = node
        alt = 0
        node = null
      }

      // Follow the keys at this point, in order, to the next that matches,
      // unless nothing from here on could beat the best match.
      while (keymap && keymap.v && !(depth + keymap.m <= beat)) {
        var key = keymap.k
        var txt = text(query[key])

        // The query has a pair for this key: a value that can match, at
        // a key of its own.
        if (void 0 !== txt && hasOwn.call(query, key)) {
          var ga = keymap.g && keymap.g[key]
          var galen = ga ? ga.length : 0

          // The alternatives for a key, in ranking order: the exact value,
          // then the matchers' values, which add keeps in their order, then
          // the star, which takes any value. All see the value as text. The
          // star's own text is no exact value.
          if (0 === alt) {
            node = STAR === txt ? void 0 : keymap.v[txt]
            alt = 1
          }

          while (!node && alt <= galen) {
            if (ga[alt - 1].match(txt)) {
              node = ga[alt - 1].keymap
            }
            alt++
          }

          var any = keymap.a

          if (!node && alt === galen + 1) {
            node = any
            alt++
          }

          if (node) {
            // Still to try from here: the other matchers for this key,
            // the star, and then the patterns that do not have this key
            // (the skip trail).
            if (alt <= galen || (alt === galen + 1 && any)) {
              ;(pending || (pending = [])).push(keymap, alt, depth)
            } else if (keymap.s && !exact) {
              ;(pending || (pending = [])).push(keymap.s, 0, depth)
            }
            break
          }

          // Nothing here matches the query's pair. An exact find must
          // match every pair, and the patterns further along the skip
          // trail do not have this key, so it fails here.
          if (exact) break
        }

        keymap = keymap.s
        alt = 0
      }

      if (node) {
        depth++
        continue
      }

      // Dead end: go back to the latest untried alternative.
      if (null === pending || 0 === pending.length) break

      depth = pending.pop()
      alt = pending.pop()
      keymap = pending.pop()
    }

    if (collect) return collection

    var data = null == best ? null : best.d

    if (null != best && best.f) {
      data = best.f.call(self, query, data)
    }

    return data
  }

  // Leave a pattern holding nothing. The pattern's own node is looked for,
  // as add would reach it, so a pattern that was never added changes
  // nothing. A customizer's remove function may keep the data.
  self.remove = function (pattern: any) {
    var pairs = pairsof(pattern, 'remove', keycmp)
    var node = locate(pairs.keys, pairs.fixes)

    if (node && void 0 !== node.d && (!node.r || node.r(pattern, node.d))) {
      delete node.d
    }
  }

  // The data held at exactly this pattern, or null if the pattern holds
  // none. The pattern's own node is looked for, as add would reach it: a
  // value is had exactly, a glob and the star as themselves and not as
  // tests of other values, and an interval by any of its spellings.
  //
  // The data is given as it was added. A customizer's find function, which
  // answers for a query, is not called. What cannot be a pattern holds
  // nothing, so the answer for it is null, where add throws.
  //
  // An exact value is looked up, however many values its key has. The
  // keys that come before each of the pattern's own are passed over along
  // the skip trail, as find passes over them, and a matcher's value is
  // looked for among those of its key one at a time.
  self.get = function (pattern: any) {
    var pairs = pairsof(pattern, null, keycmp)
    var node = pairs && locate(pairs.keys, pairs.fixes)

    return node && void 0 !== node.d ? node.d : null
  }

  // The patterns that hold data and have every pair of a partial pattern.
  // The values of a key come in ranking order: the exact values, in the
  // order of valcmp, then the matchers' values, the globs and then the
  // intervals, each in their own order, and then the star.
  //
  // A value of the partial pattern is had exactly, or is the star, which
  // asks only that a pattern has the key. It is never a test of other
  // values: x* asks for the glob x* itself, and not for values that x*
  // would take. An interval is asked for by any of its spellings. The
  // partial pattern's keys are read as a pattern's are: one with no value,
  // null or undefined, is left out.
  //
  // With no partial pattern, every pattern is listed. One that is not a
  // map, or that has a pair no pattern can have, with the empty string for
  // its key or a value that is not a string, a number or a boolean, lists
  // nothing. With exact, only the patterns that have no other keys than
  // the partial pattern's are listed.
  self.list = function (part: any, exact: boolean) {
    // The values asked for, by key, and how many there are.
    var asked = strmap()
    var count = 0

    if (null != part) {
      if (!ismap(part)) return []

      var names = Object.keys(part)
      if (-1 < names.indexOf('')) return []

      for (var ni = 0; ni < names.length; ni++) {
        var askedval = part[names[ni]]
        if (null == askedval) continue

        var askedtxt = text(askedval)
        if (void 0 === askedtxt) return []

        asked[names[ni]] = askedtxt
        count++
      }
    }

    var acc: any[] = []

    // The empty pattern has no pairs, so it has every pair of a partial
    // pattern only when that has none. With exact it is then the only
    // pattern listed: one that has every pair asked for has no other.
    if (0 === count) {
      if (void 0 !== top.d) {
        acc.push({
          pattern: {},
          data: top.d,
          find: top.f,
        })
      }

      if (exact) return acc
    }

    // The pairs on the way to the node that is being listed, laid end to
    // end. One list serves the whole listing: a pair is put on it for the
    // patterns that have it, after the pairs that they have before it.
    var pairs: string[] = []

    // The values asked for that a matcher takes, by key, each as the
    // matcher's value, or null where no matcher takes the value. One is
    // made when a key that has matchers' values is first come to, as most
    // listings need none.
    var askedmv: any = null

    // The listing is one loop. It calls nothing to go down the tree or
    // along it, so a pattern may have more pairs, and the tree more keys,
    // than the call stack has room for.
    //
    // The node that is being listed: the patterns from it on have the
    // pairs on the way to it. `missing` is how many of the pairs asked
    // for they are still to have, and `after` how many after a value of
    // the node's key. The node is fresh when it has just been come to,
    // from a value or along the skip trail.
    var keymap: any = top
    var missing = count
    var after = 0
    var fresh = true

    // The values of the node's key that are still to be gone into, as a
    // Place holds them.
    var vals: string[] = NONE
    var vi = 0
    var mvs: MatchValue[] = NONE
    var gi = 0
    var wantmv: MatchValue | null = null
    var star = false

    // The nodes that were left to go into a value, the last first: one
    // for each pair on the way, so `depth` is the number of those pairs.
    // And the places that are free to be used again.
    var left: Place | null = null
    var depth = 0
    var free: Place | null = null

    for (;;) {
      // The value that is gone into next, and the node that it leads to.
      var val = ''
      var next: any = void 0

      if (fresh) {
        // The skip trail has ended, or no pattern from here on, along the
        // trail either, has as many pairs as are still asked for. The
        // listing goes back to the node that it left for this trail, and
        // on with the values of that node's key.
        if (!keymap || !keymap.v || !reaches(keymap, missing)) {
          if (null === left) break

          var back: Place = left
          keymap = back.keymap
          missing = back.missing
          after = back.after
          vals = back.vals
          vi = back.vi
          mvs = back.mvs
          gi = back.gi
          wantmv = back.wantmv
          star = back.star
          fresh = false

          left = back.up
          depth--
          back.up = free
          free = back
        }

        // A node is come to: which values of its key are to be gone into.
        else {
          var key = keymap.k
          var want = asked[key]

          // A key that is not asked for may have any value, unless the
          // patterns are to have no other keys: then it is passed over.
          if (exact && void 0 === want) {
            keymap = keymap.s
            continue
          }

          var ga = keymap.g && keymap.g[key]

          fresh = false
          after = void 0 === want ? missing : missing - 1
          vals = NONE
          vi = 0
          mvs = NONE
          gi = 0
          wantmv = null
          star = false

          // Every value of the key, when it is not asked for, or the star
          // is, which asks only that a pattern has the key. They come in
          // ranking order: the exact values, which are sorted for this,
          // then the matchers' values, as the tree keeps them, then the
          // star.
          if (void 0 === want || STAR === want) {
            vals = ranked(keymap.v, after)
            star = true

            if (ga) {
              mvs = ga
            }
          }

          // One value is asked for. It is looked up, and nothing is
          // sorted: an exact value of the key, which is gone into first
          // if the key has it, and each matcher's value that is the same
          // as it.
          else {
            val = want
            next = keymap.v[want]

            if (ga && 0 < ga.length) {
              if (null === askedmv) askedmv = strmap()

              var held = askedmv[key]

              if (void 0 === held) {
                held = askedmv[key] = askvalue(key, want) || null
              }

              if (null !== held) {
                wantmv = held
                mvs = ga
              }
            }
          }
        }
      }

      // The next of the values still to be gone into: an exact value, a
      // matcher's value, and last the star.
      while (void 0 === next && vi < vals.length) {
        val = vals[vi++]

        if (STAR !== val) {
          next = keymap.v[val]
        }
      }

      while (void 0 === next && gi < mvs.length) {
        var mv = mvs[gi++]

        if (null === wantmv || mv.same(wantmv)) {
          val = mv.fix
          next = mv.keymap
        }
      }

      if (void 0 === next && star) {
        star = false
        val = STAR
        next = keymap.v[STAR]
      }

      // The patterns that have a value of the key are listed. Those that
      // do not have the key come next, a key at a time along the skip
      // trail, which is as long as the tree has keys.
      if (void 0 === next) {
        keymap = keymap.s
        fresh = true
        continue
      }

      if (!reaches(next, after)) continue

      // The pairs before this one are those of the nodes that were left.
      pairs.length = 2 * depth
      pairs.push(keymap.k, val)

      if (0 === after && void 0 !== next.d) {
        acc.push({
          pattern: plain(pairs),
          data: next.d,
          find: next.f,
        })
      }

      // The patterns that have these pairs and more: this node is left,
      // and the value's node is gone into. A node with no key has no
      // pairs after it. With exact, a pattern that has every pair asked
      // for has no other.
      if (next.v && !(exact && 0 === after)) {
        var place: Place | null = free

        if (null === place) {
          place = {
            keymap: keymap,
            missing: missing,
            after: after,
            vals: vals,
            vi: vi,
            mvs: mvs,
            gi: gi,
            wantmv: wantmv,
            star: star,
            up: left,
          }
        } else {
          free = place.up
          place.keymap = keymap
          place.missing = missing
          place.after = after
          place.vals = vals
          place.vi = vi
          place.mvs = mvs
          place.gi = gi
          place.wantmv = wantmv
          place.star = star
          place.up = left
        }

        left = place
        depth++

        keymap = next
        missing = after
        fresh = true
      }
    }

    return acc
  }

  self.toString = function (first: any, second: any) {
    var tree = true === first ? true : !!second

    var dstr =
      'function' === typeof first
        ? first
        : function (d: any) {
            return 'function' === typeof d ? '<' + d.name + '>' : '<' + d + '>'
          }

    function indent(o: any, d: any) {
      for (var i = 0; i < d; i++) {
        o.push(' ')
      }
    }

    var str: any[] = []

    function walk(n: any, o: any, d: any, vs: any) {
      var vsc

      if (void 0 !== n.d) {
        o.push(' ' + dstr(n.d))

        str.push(vs.join(', ') + ' -> ' + dstr(n.d))
      }

      if (n.k) {
        o.push('\n')
        indent(o, d)
        o.push(n.k + ':')
      }

      if (n.v || n.s || n.g) {
        d++
      }

      // In ranking order: exact values, then matchers, then the star.
      function value(p: string) {
        o.push('\n')
        indent(o, d)
        o.push(p + ' ->')

        vsc = vs.slice()
        vsc.push(n.k + '=' + p)

        walk(n.v[p], o, d + 1, vsc)
      }

      if (n.v) {
        // d++
        var pa = Object.keys(n.v).sort()

        for (var pi = 0; pi < pa.length; pi++) {
          if (STAR !== pa[pi]) value(pa[pi])
        }
      }

      if (n.g) {
        var pa = Object.keys(n.g).sort()

        for (var pi = 0; pi < pa.length; pi++) {
          var mvs = n.g[pa[pi]]

          for (var mvi = 0; mvi < mvs.length; mvi++) {
            var mv = mvs[mvi]

            o.push('\n')
            indent(o, d)
            o.push(mv.fix + ' ~>')

            vsc = vs.slice()
            vsc.push(n.k + '~' + mv.fix)

            walk(mv.keymap, o, d + 1, vsc)
          }
        }
      }

      if (n.v && n.v[STAR]) {
        value(STAR)
      }

      if (n.s) {
        o.push('\n')
        indent(o, d)
        o.push('|')

        vsc = vs.slice()
        walk(n.s, o, d + 1, vsc)
      }
    }

    var o: any = []
    walk(top, o, 0, [])
    return tree ? o.join('') : str.join('\n')
  }

  self.inspect = self.toString

  // The tree as JSON text. The text depends on the patterns alone, and not
  // on the order in which they were added: the members of a node are
  // written in one order, k, v, g, s, d, f and r, and the values of a key
  // in the order in which list gives them.
  // The tree as JSON text, indented as JSON.stringify would with indent: a
  // number of spaces, or a string of spaces and tabs.
  //
  // JSON.stringify itself calls the toJSON of a router that it comes to,
  // with the key that the router is the value of: the name of a member,
  // the place in an array, or the empty string. A key is not an indent, so
  // a string that is not blank is not taken for one, and the text is then
  // written with none.
  self.toJSON = function (indent: any) {
    if ('string' === typeof indent && !BLANK.test(indent)) {
      indent = void 0
    }

    // A node as it is written. Its data is written as it is. Like the
    // tree, what is written is held in maps with no prototype, so that a
    // value such as __proto__ is a member like any other.
    function shown(node: any): any {
      var out: any = strmap()

      if (void 0 !== node.k) out.k = node.k

      if (node.v) {
        out.v = strmap()
        var vals = Object.keys(node.v).sort(valcmp)
        for (var vi = 0; vi < vals.length; vi++) {
          out.v[vals[vi]] = shown(node.v[vals[vi]])
        }
      }

      // A node can be left with a map for matchers' values that has none
      // in it, when a key was added before its own. That depends on the
      // order of adding, and is not written.
      var keys = node.g ? Object.keys(node.g).sort(codecmp) : []

      if (0 < keys.length) {
        out.g = strmap()
        for (var ki = 0; ki < keys.length; ki++) {
          out.g[keys[ki]] = node.g[keys[ki]].map(function (mv: any) {
            var members = Object.keys(mv)
            var value: any = strmap()
            for (var mi = 0; mi < members.length; mi++) {
              value[members[mi]] =
                'keymap' === members[mi] ? shown(mv.keymap) : mv[members[mi]]
            }
            return value
          })
        }
      }

      if (node.s) out.s = shown(node.s)

      if (void 0 !== node.d) out.d = node.d
      if (void 0 !== node.f) out.f = node.f
      if (void 0 !== node.r) out.r = node.r

      return out
    }

    return JSON.stringify(
      shown(top),
      function (_key: any, val: any) {
        if ('function' === typeof val) return '[Function]'
        return val
      },
      indent,
    )
  }

  return self
}

function make(custom?: any) {
  return new (Patrun as any)(custom)
}

// The module is the function that makes a router. It is also its own
// default member, so that a default import finds it however the importing
// code was compiled.
if ('undefined' !== typeof module) {
  module.exports = make
  module.exports.default = make
  module.exports.Patrun = Patrun
  module.exports.Gex = Gex
}

// The two functions as callers see them.
const TypedMake: PatrunMaker = make as any
const TypedPatrun: PatrunMaker = Patrun as any

export default TypedMake

export { TypedPatrun as Patrun, Gex }

export type {
  PatrunRouter,
  PatrunMaker,
  PatrunOptions,
  PatrunCustomizer,
  PatrunPattern,
  PatrunPatternOf,
  PatrunQuery,
  PatrunSubject,
  PatrunValue,
  PatrunEntry,
  PatrunFind,
  PatrunRemove,
}
