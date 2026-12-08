/* Copyright (c) 2013-2022 Richard Rodger, MIT License */

// TODO: expose walk as method for general purpose

import {
  Matcher,
  MatchValue,
  GexMatcher,
  IntervalMatcher,
  codecmp,
  mvcmp,
} from './lib/matchers'

// A value of a pattern: a string, a number or a boolean. A value keeps
// its type: the number 1 is not the string "1", and true is not "true".
// A number is finite: NaN and the infinities are not values.
type PatrunValue = string | number | boolean

// A pattern, and the partial pattern that list takes: a map of keys to
// values.
type PatrunPattern = { [key: string]: PatrunValue }

// What an object of type P must be to be given as a pattern: each of its
// members a value. So an object typed by an interface is a pattern, as
// one written as a literal is, and an array, or an object with an array or
// another object for a value, is not. A member that is written with no
// value, undefined or null, is not a value, and a symbol is not a key. An
// optional member may be left out. The keys are remapped to themselves so
// that an array is mapped as an object, and is not a pattern.
type PatrunPatternOf<P> = {
  [K in keyof P as K]: K extends symbol
    ? never
    : P[K] extends PatrunValue
      ? P[K]
      : PatrunValue
}

// What find is asked about: a map. Its pairs are its own keys that have a
// string, a number or a boolean for a value, and any other value, NaN and
// the infinities among them, is no value.
type PatrunQuery = { [key: string]: any }

// The earlier name of PatrunQuery, kept so that code that names it still
// compiles.
/** @deprecated Use `PatrunQuery`. */
type PatrunSubject = PatrunQuery

// The options of a router. An option whose value is undefined or null is
// not given.
interface PatrunOptions {
  // Match values that have a * or a ? in them as globs: at every key, or
  // at the keys named.
  gex?: boolean | readonly string[] | null

  // Match values such as >10 or [10,20] as intervals of numbers: at every
  // key, or at the keys named.
  interval?: boolean | readonly string[] | null

  // The keys that come first in the router's key order, in the order
  // given. Every other key comes after them, in alphabetical order.
  order?: readonly string[] | null
}

// One of the patterns that list and matches give: the pattern as it is
// stored, each value in its type, with its data.
interface PatrunEntry<Data = unknown> {
  pattern: { [key: string]: PatrunValue }
  data: Data
}

// A router. Data is what a pattern holds.
interface PatrunRouter<Data = unknown> {
  // Store data at a pattern. The data must be given: remove clears a
  // pattern.
  add<P extends object & PatrunPatternOf<P>>(pattern: P, data: Data & {}): this

  // The data of the most specific pattern that matches the query, or
  // null.
  find(query: PatrunQuery): Data | null

  // The data of the most specific pattern that matches the query and
  // has every key of it, or null.
  findExact(query: PatrunQuery): Data | null

  // The data of every pattern that matches the query, in the order of
  // list, whatever their number of pairs.
  collect(query: PatrunQuery): Data[]

  // The data of every pattern that matches the query and has every key
  // of it, in the order of find.
  collectExact(query: PatrunQuery): Data[]

  // Every pattern that matches the query, with its data, the most
  // specific first: the first is the one that find gives.
  matches(query: PatrunQuery): PatrunEntry<Data>[]

  // The data held at exactly this pattern, as it was added, or null.
  get<P extends object & PatrunPatternOf<P>>(pattern: P): Data | null

  // Clear a pattern: true if it held data, and false if it held none.
  remove<P extends object & PatrunPatternOf<P>>(pattern: P): boolean

  // The patterns that hold data and have every pair of a partial pattern,
  // or with none, all of them.
  list<P extends object & PatrunPatternOf<P>>(
    part?: P | null,
  ): PatrunEntry<Data>[]

  // The patterns that hold data and have exactly the keys of a partial
  // pattern, and every pair of it.
  listExact<P extends object & PatrunPatternOf<P>>(
    part?: P | null,
  ): PatrunEntry<Data>[]

  // The patterns and their data as text, one to a line, in the order of
  // list. A formatter gives the text of each pattern's data.
  toString(formatter?: (data: Data) => string): string

  // The tree of the patterns as text.
  toTree(formatter?: (data: Data) => string): string

  // What list gives, so that JSON.stringify writes the patterns and
  // their data.
  toJSON(): PatrunEntry<Data>[]
}

// Makes a router, called with or without new.
interface PatrunMaker {
  <Data = unknown>(options?: PatrunOptions | null): PatrunRouter<Data>
  new <Data = unknown>(options?: PatrunOptions | null): PatrunRouter<Data>
}

const hasOwn = Object.prototype.hasOwnProperty
const isShown = Object.prototype.propertyIsEnumerable
const objText = Object.prototype.toString
const protoOf = Object.getPrototypeOf
const objproto: any = Object.prototype
const funcproto: any = Function.prototype

// The member that Node's util.inspect, and so console.log, calls.
const INSPECT = Symbol.for('nodejs.util.inspect.custom')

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

// What a value of a pattern is, for the message of an error: a number
// that is not finite by its name, as it is a number and still no value.
function valkind(val: any): string {
  return 'number' === typeof val ? String(val) : kind(val, 'an object')
}

// A value given where an earlier version took a flag, as an error names
// it: true as itself, and any other value by its kind.
function flagtext(val: any): string {
  return true === val ? 'true' : kind(val, 'an object')
}

// Whether a map has an enumerable key that is a symbol.
function symbolkey(map: any): boolean {
  var syms = Object.getOwnPropertySymbols(map)
  for (var i = 0; i < syms.length; i++) {
    if (isShown.call(map, syms[i])) return true
  }
  return false
}

// The pairs of a map that is to be a pattern, as add stores them and
// remove, get and list look for them: its keys in the router's key order,
// and each value in its type. The keys are its own enumerable ones.
//
// A value is a string, a number or a boolean, as value reads it. What
// cannot be a pattern is refused: a value that is not a map, a map with
// the empty string or a symbol as a key, which are not keys, and a key
// whose value is any other kind of value, undefined, null, NaN and the
// infinities among them.
//
// `what` names the method, for the message of the error. With no key
// order, the keys are left in the order of the map, as a listing asks for
// them one at a time and need not sort them.
type Pairs = { keys: string[]; fixes: PatrunValue[] }

function pairsof(
  pattern: any,
  what: string,
  keycmp: ((a: string, b: string) => number) | null,
): Pairs {
  if (!ismap(pattern)) {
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
    throw new TypeError(
      'patrun: ' +
        what +
        ': the pattern must not have the empty string as a key',
    )
  }

  if (symbolkey(pattern)) {
    throw new TypeError(
      'patrun: ' + what + ': the keys of a pattern must be strings, not a symbol',
    )
  }

  var keys: string[] = []
  var vals = strmap()

  for (var i = 0; i < names.length; i++) {
    var val = pattern[names[i]]
    var fix = value(val)

    if (void 0 === fix) {
      throw new TypeError(
        'patrun: ' +
          what +
          ': the value of the key ' +
          JSON.stringify(names[i]) +
          ' must be a string, a number or a boolean, not ' +
          valkind(val),
      )
    }

    keys.push(names[i])
    vals[names[i]] = fix
  }

  if (null !== keycmp) keys.sort(keycmp)

  return { keys: keys, fixes: keys.map((key) => vals[key]) }
}

// The options of a router: nothing, null or undefined, which give none,
// or a map of them. The customiser that a function used to give is no
// option. A map has no other options than these, and each that has the
// value undefined or null is not given.
const OPTIONS = ['gex', 'interval', 'order']

function optionsof(options: any): any {
  var given = strmap()

  if (null == options) return given

  if ('function' === typeof options) {
    throw new TypeError(
      'patrun: the customiser was removed in version 10, so the options' +
        ' must be a map of gex, interval and order, not a function',
    )
  }

  if (!ismap(options)) {
    throw new TypeError(
      'patrun: the options must be a map (an object literal, or an object' +
        ' with no prototype), not ' +
        kind(options, 'an object with a prototype of its own'),
    )
  }

  if (symbolkey(options)) {
    throw new TypeError(
      'patrun: the options are gex, interval and order, not a symbol',
    )
  }

  var names = Object.keys(options)

  for (var i = 0; i < names.length; i++) {
    if (-1 === OPTIONS.indexOf(names[i])) {
      throw new TypeError(
        'patrun: the options are gex, interval and order, not ' +
          JSON.stringify(names[i]),
      )
    }

    var val = options[names[i]]
    if (null != val) given[names[i]] = val
  }

  return given
}

// The keys that an option names, each with its place in the array. The
// option is an array that names each key once, and a key is a string that
// is not empty. Any other is refused, as it can only be a mistake. It is
// read here once, so a change to the array afterwards changes nothing.
function keyplaces(option: string, keys: any): any {
  if (!Array.isArray(keys)) {
    throw new TypeError(
      'patrun: the ' +
        option +
        ' option must be ' +
        ('order' === option ? 'an array of keys' : 'a boolean or an array of keys') +
        ', not ' +
        kind(keys, 'an object'),
    )
  }

  // The place of each key that is named. It has no prototype, so a key
  // such as constructor has a place only if it is named.
  var place = strmap()

  for (var i = 0; i < keys.length; i++) {
    var key = keys[i]

    if ('string' !== typeof key || '' === key) {
      throw new TypeError(
        'patrun: the ' +
          option +
          ' option must name keys, which are strings that' +
          ' are not empty, not ' +
          ('' === key ? 'the empty string' : kind(key, 'an object')),
      )
    }

    if (void 0 !== place[key]) {
      throw new TypeError(
        'patrun: the ' +
          option +
          ' option names the key ' +
          JSON.stringify(key) +
          ' twice',
      )
    }

    place[key] = i
  }

  return place
}

// The keys that a matcher's option gives it: true for every key, a map of
// the keys named, or null for none, which leaves the router without the
// matcher.
function matcherkeys(option: string, val: any): any {
  if (void 0 === val || false === val) return null
  if (true === val) return true

  var place = keyplaces(option, val)
  return 0 === val.length ? null : place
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
function keyorder(first: any): (a: string, b: string) => number {
  if (void 0 === first) return codecmp

  var place = keyplaces('order', first)

  if (0 === first.length) return codecmp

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

// A member of a value that comes from outside the router, such as a
// matcher's `ask`: its own, or one that it inherits, but never one from
// Object.prototype or Function.prototype, which other code may have added
// to.
function member(obj: any, key: string): any {
  for (
    var o = obj;
    null != o && objproto !== o && funcproto !== o;
    o = protoOf(o)
  ) {
    if (hasOwn.call(o, key)) return obj[key]
  }
}

// A value, as a pattern holds it and a query's value is matched by: a
// string, a finite number or a boolean, in its own type. Values of two
// types are never the same, so the number 1 is not the string "1". -0 is
// the number 0, and is held as 0. Any other value, such as null, NaN, an
// infinity, an object or an array, is no value: in a query it matches
// nothing, not even the star, and the query has no pair for that key.
function value(val: any): PatrunValue | undefined {
  var type = typeof val
  return 'string' === type || 'boolean' === type
    ? val
    : 'number' === type && val - val === 0
      ? val + 0
      : void 0
}

// How many pairs a query has: its own keys with a value that can match.
// An exact find must match them all.
function paircount(query: any): number {
  var keys = Object.getOwnPropertyNames(query)
  var count = 0
  for (var i = 0; i < keys.length; i++) {
    if (void 0 !== value(query[keys[i]])) count++
  }
  return count
}

// The order in which list gives the values of a key: by type, the numbers
// first, in numeric order, then false and true, then the strings, by code
// point, and the star last, as it ranks. A string of digits is a string.
function typerank(val: PatrunValue): number {
  return 'number' === typeof val
    ? 0
    : false === val
      ? 1
      : true === val
        ? 2
        : STAR === val
          ? 4
          : 3
}

function valcmp(a: PatrunValue, b: PatrunValue): number {
  var ca = typerank(a)
  var cb = typerank(b)
  return ca !== cb
    ? ca - cb
    : 0 === ca
      ? (a as number) - (b as number)
      : 3 === ca
        ? codecmp(a as string, b as string)
        : 0
}

// How toString and toTree write an exact value, so that its type shows:
// a number as String writes it, a boolean as true or false, and a string
// as its text, in double quotes if the bare text would read as a number
// or a boolean, or begins with a double quote. A text reads as a number
// when it is exactly what some finite number is written as. So what is
// written with a double quote first is always a string in quotes, whose
// text is what lies between the first character and the last, and
// nothing is escaped.
function show(val: PatrunValue): string {
  if ('string' !== typeof val) return String(val)
  if ('true' === val || 'false' === val || '"' === val[0]) {
    return '"' + val + '"'
  }
  var n = Number(val)
  return '' !== val && isFinite(n) && String(n) === val ? '"' + val + '"' : val
}

// Define a member. defineProperty reads its descriptor's members through
// the descriptor's prototype as well, so the descriptor has none.
function define(obj: any, key: string | symbol, val: any, shown: boolean) {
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
function plain(pairs: any[]): any {
  var obj = {}
  for (var i = 0; i < pairs.length; i += 2) {
    define(obj, pairs[i], pairs[i + 1], true)
  }
  return obj
}

// The text of a pattern's data, when no formatter is given. It never
// throws: data that has no text of its own, such as an object with no
// prototype, is written as Object.prototype.toString writes it, and if
// even that throws, by its type.
function datatext(d: any): string {
  try {
    return 'function' === typeof d
      ? '<' + d.name + '>'
      : 'symbol' === typeof d
        ? '<' + String(d) + '>'
        : '<' + d + '>'
  } catch (e) {
    try {
      return '<' + objText.call(d) + '>'
    } catch (e2) {
      return '<' + typeof d + '>'
    }
  }
}

// Whether any pattern from a node on has as many pairs as a listing still
// asks for, going by the reach that add noted on the node: the most pairs
// that a pattern has from there on, along the skip trail too. A node with
// no key has no pairs after it.
function reaches(node: any, missing: number): boolean {
  return 0 === missing || missing <= node.m
}

// The exact values of a node's key in the order of listing, the star
// among them and last. With pairs still asked for, a value is left out
// before the sort if no pattern that has it can have as many.
function ranked(keymap: any, missing: number): PatrunValue[] {
  var vals: PatrunValue[] = Object.keys(keymap.v)
  var typed: Map<PatrunValue, any> | undefined = keymap.w

  if (void 0 !== typed) {
    typed.forEach((_node, val) => {
      vals.push(val)
    })
  }

  if (0 < missing) {
    vals = vals.filter((val) => reaches(valof(keymap, val), missing))
  }

  return vals.sort(valcmp)
}

// The exact values of a node's key are held by type. A string's node is
// in v, a map with no prototype keyed by the string itself, which the
// star is too. A number's or a boolean's node is in w, a Map keyed by the
// value, which holds -0 as 0; a node has no w until it has such a value.
// So a string of digits and the number it reads as are never one value.
function valof(keymap: any, val: PatrunValue): any {
  return 'string' === typeof val
    ? keymap.v[val]
    : void 0 === keymap.w
      ? void 0
      : keymap.w.get(val)
}

function valset(keymap: any, val: PatrunValue, node: any) {
  if ('string' === typeof val) {
    keymap.v[val] = node
  } else {
    ;(keymap.w || (keymap.w = new Map())).set(val, node)
  }
}

function valdel(keymap: any, val: PatrunValue) {
  if ('string' === typeof val) {
    delete keymap.v[val]
  } else if (void 0 !== keymap.w) {
    keymap.w.delete(val)
    // Set, and not deleted, as for the other members of a node.
    if (0 === keymap.w.size) keymap.w = void 0
  }
}

// Note on a node that one of its branches reaches another number of pairs
// than it did. A branch is the node of an exact value or of the star, the
// node of a matcher's value, or the skip trail. It reaches as many pairs
// as the longest pattern through it has from the node on: one more than
// its own node reaches, or for the skip trail as many. A branch that is
// new reached none before, and one that is gone reaches none.
//
// The node keeps a count of its branches by how far each reaches. Its
// reach, m, is the furthest that any of them reaches, and n is how many
// reach that far. The others are counted in c, which holds a reach and
// then the number of branches that have it, the nearer reaches first. So
// remove sets the reach of a node from the counts, and not from the values
// of its key, which have no limit.
//
// There is a count only for a reach that some branch has, so the counts
// take no more room than the node has branches, however many pairs a
// pattern has. A node has no c unless its branches differ in their reach,
// so that two trees that hold the same patterns are the same.
function branch(node: any, from: number, to: number) {
  if (from === to) return

  var most: number = node.m || 0
  var top: number = node.n || 0
  var others: number[] | undefined = node.c
  var at: number

  // The branch is no longer counted where it reached.
  if (0 < from) {
    if (from === most) {
      top--
    } else if (others) {
      at = others.length - 2
      while (0 <= at && from !== others[at]) at -= 2

      if (0 <= at && 0 === --others[at + 1]) others.splice(at, 2)
    }
  }

  // It is counted where it now reaches.
  if (0 < to) {
    if (to === most) {
      top++
    } else if (most < to) {
      // It reaches further than any other: the reach that the node had
      // is now one of the others, and the furthest of them.
      if (0 < top) {
        if (!others) others = []
        others.push(most, top)
      }

      most = to
      top = 1
    } else {
      if (!others) others = []

      at = others.length
      while (0 < at && to < others[at - 2]) at -= 2

      if (0 < at && to === others[at - 2]) {
        others[at - 1]++
      } else {
        others.splice(at, 0, to, 1)
      }
    }
  }

  // No branch reaches as far as the node did, so the furthest of the
  // others is its reach, or with no branch left it reaches nothing.
  if (0 === top) {
    if (others && 0 < others.length) {
      top = others.pop() as number
      most = others.pop() as number
    } else {
      most = 0
    }
  }

  if (others && 0 === others.length) others = void 0

  node.m = most
  node.n = top
  if (others !== node.c) node.c = others
}

// Whether a node with a key still has a value of it: an exact value, the
// star, or a matcher's value. Its branches are counted, and the skip trail
// is one of them, so the values of the key are not gone through.
function hasvalues(node: any): boolean {
  var top: number = node.n || 0

  // Two branches or more, of which the skip trail is at most one.
  if (1 < top || void 0 !== node.c) return true

  return 1 === top && !node.s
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
  vals: PatrunValue[]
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

// The steps of a path down the tree, as remove records them: along the
// skip trail, to an exact value or the star, or to a matcher's value.
const SKIP = 0
const VALUE = 1
const MATCH = 2

// What a search gives: the data of the most specific match, the data of
// every match, or every match with its pattern.
const ONE = 0
const ALL = 1
const ENTRIES = 2

// Every router that make has made, so that instanceof can tell one.
const routers = new WeakSet<object>()

function make(options?: any) {
  var given = optionsof(options)

  // The router itself is an ordinary object, as callers hold it. Every
  // member that it is used by is its own.
  var self: any = {}
  var top: any = newnode()

  // The matchers, each with the keys it works on: true for every key, or
  // a map of the keys named.
  var matchers: { matcher: Matcher; keys: any }[] = []

  var gexkeys = matcherkeys('gex', given.gex)
  if (null !== gexkeys) {
    matchers.push({ matcher: new GexMatcher(), keys: gexkeys })
  }

  var intervalkeys = matcherkeys('interval', given.interval)
  if (null !== intervalkeys) {
    matchers.push({ matcher: new IntervalMatcher(), keys: intervalkeys })
  }

  // The key order, which is fixed for the life of the router.
  var keycmp = keyorder(given.order)

  // Whether the last call of valnode or matchnode made the node it gave.
  var made = false

  // The node for a value of a keymap's key, made if need be. The star's
  // node is also noted on the keymap itself, as find looks for it at every
  // key it matches.
  function valnode(keymap: any, fix: PatrunValue) {
    var node = valof(keymap, fix)
    made = !node
    if (made) valset(keymap, fix, (node = newnode()))

    if (STAR === fix && void 0 === keymap.a) {
      keymap.a = node
    }
    return node
  }

  // The matcher's value for a pattern's value, if a matcher that works on
  // the key takes it: a glob with gex on, or an interval. The star is not
  // a matcher's value.
  function matchvalue(key: string, fix: PatrunValue): MatchValue | undefined {
    if (STAR === fix) return undefined

    for (var mi = 0; mi < matchers.length; mi++) {
      var at = matchers[mi]
      if (true !== at.keys && void 0 === at.keys[key]) continue

      var mv = at.matcher.make(key, fix)
      if (mv) return mv
    }

    return undefined
  }

  // The matcher's value for a pattern's value that is only asked for, by
  // remove, get and list. It is told from the values that the tree holds
  // by their `same`, and nothing is matched with it, so a matcher may give
  // it without the work that a value that can match takes.
  //
  // A matcher has an `ask` only if its class gives it one. A matcher is an
  // ordinary object, so one without would inherit a member of that name
  // that other code has added to Object.prototype, and it is looked for
  // through member.
  function askvalue(key: string, fix: PatrunValue): MatchValue | undefined {
    if (STAR === fix) return undefined

    for (var mi = 0; mi < matchers.length; mi++) {
      var at = matchers[mi]
      if (true !== at.keys && void 0 === at.keys[key]) continue

      var ask = member(at.matcher, 'ask')
      var mv =
        'function' === typeof ask
          ? ask.call(at.matcher, key, fix)
          : at.matcher.make(key, fix)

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

    made = !held.keymap
    return held.keymap || (held.keymap = newnode())
  }

  // The node of a pattern, from its pairs, if the tree has one: where add
  // puts its data. Nothing is made. At each of the pattern's keys, the keys
  // of the tree that come before it, which the pattern does not have, are
  // passed over along the skip path.
  //
  // With a path, each step on the way is put on it as three items: the
  // node that the step leaves, the kind of step, and the value or the
  // matcher's value that it takes.
  function locate(keys: string[], fixes: PatrunValue[], path?: any[]): any {
    var keymap: any = top

    for (var i = 0; i < keys.length; i++) {
      var key = keys[i]

      while (keymap && keymap.v && keycmp(keymap.k, key) < 0) {
        if (path) path.push(keymap, SKIP, null)
        keymap = keymap.s
      }

      if (!keymap || !keymap.v || key !== keymap.k) return void 0

      var mv = askvalue(key, fixes[i])

      if (mv) {
        var ga = keymap.g && keymap.g[key]
        var same = ga && ga.find((gmv: MatchValue) => gmv.same(mv))
        if (path) path.push(keymap, MATCH, same)
        keymap = same && same.keymap
      } else {
        if (path) path.push(keymap, VALUE, fixes[i])
        keymap = valof(keymap, fixes[i])
      }

      if (!keymap) return void 0
    }

    return keymap
  }

  self.add = function (pattern: any, data: any) {
    var pairs = pairsof(pattern, 'add', keycmp)
    var keys = pairs.keys
    var fixes = pairs.fixes

    // A pattern is cleared by remove, and not by an add with no data.
    if (null == data) {
      throw new TypeError(
        'patrun: add: the data must be given (use remove to clear a' +
          ' pattern), not ' +
          kind(data, 'an object'),
      )
    }

    // The matcher's value of each pair that has one, made before the tree
    // is changed, so that an add that fails leaves the router as it was.
    var mvs: (MatchValue | undefined)[] | null = null

    if (0 < matchers.length) {
      mvs = []
      for (var mi = 0; mi < keys.length; mi++) {
        mvs.push(matchvalue(keys[mi], fixes[mi]))
      }
    }

    var keymap: any = top

    // Partial matches return next wider match - see partial-match test.
    // Traverse the key path (keys are ordered), insert preserves order.
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i]
      var fix = fixes[i]

      let mv = mvs ? mvs[i] : void 0

      // This pattern has this many pairs still to match from here. Each
      // node on its way notes that the branch the pattern takes reaches
      // at least as many: find uses a node's reach to leave branches that
      // cannot do better than the match it has.
      var pairsleft = keys.length - i

      // An existing key: the node is laid out for it already.
      if (keymap.v && key == keymap.k) {
        // Nothing to lay out.
      }

      // End of key path reached, so this is a new key, ordered last. A
      // node that has no key yet has no name for one: no key is empty.
      else if (!keymap.k) {
        keymap.k = key
        keymap.v = strmap()
      }

      // Insert key orders before next existing key in path, so insert
      else if (keycmp(key, keymap.k) < 0) {
        var moved = newnode()
        moved.k = keymap.k
        moved.v = keymap.v

        if (void 0 !== keymap.w) {
          moved.w = keymap.w
          keymap.w = void 0
        }

        if (keymap.s) {
          moved.s = keymap.s
        }
        // The member is set, and not deleted: the engine keeps an object
        // that members are deleted from as a hash table, which find reads
        // more slowly.
        if (keymap.g) {
          moved.g = keymap.g
          keymap.g = void 0
        }

        // The keys moved along the skip path keep their own reach, the
        // counts it is worked out from, and the note of their star.
        var reached = keymap.m
        moved.m = reached
        moved.n = keymap.n
        if (void 0 !== keymap.c) moved.c = keymap.c

        if (void 0 !== keymap.a) {
          moved.a = keymap.a
          keymap.a = void 0
        }

        keymap.s = moved
        keymap.k = key
        keymap.v = strmap()

        // The node starts again with one branch, the skip path.
        keymap.m = 0
        keymap.n = 0
        if (void 0 !== keymap.c) keymap.c = void 0
        branch(keymap, 0, reached)
      }

      // Follow skip path: the patterns that do not have this key
      else {
        var skip = keymap.s
        var far = skip ? skip.m : 0

        if (!skip) skip = keymap.s = newnode()

        branch(keymap, far, far < pairsleft ? pairsleft : far)
        keymap = skip

        // NOTE: current key is still not inserted
        i--
        continue
      }

      var next = mv ? matchnode(keymap, key, mv) : valnode(keymap, fix)
      var had = made ? 0 : 1 + (next.m || 0)

      branch(keymap, had, had < pairsleft ? pairsleft : had)
      keymap = next
    }

    keymap.d = data

    return self
  }

  // Search the tree for the patterns that match a query: the most
  // specific, which find gives; with ALL, the data of every one, which
  // collect gives; and with ENTRIES, every one with its pattern, for
  // matches. The methods call this, and never each other, so that a
  // caller who replaces one of them changes no other.
  //
  // The most specific pattern that matches the query is the one with the
  // most key/value pairs. Of patterns with equally many pairs, the first
  // pair at which two differ decides, by its key in the router's key
  // order, which is alphabetical unless the order option names keys to
  // come first. At the same key an exact value comes first, then the
  // matchers' values in their own order, a glob before an interval and the
  // narrower of two globs or two intervals first, then the star.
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
  // With exact, a pattern must also have every pair of the query. Every
  // match is in the order of the search, and with exact, every pattern
  // that matches exactly: they have the same keys, and differ in where
  // they have a matcher's value or the star.
  function search(query: any, exact: boolean, mode: number): any {
    if (!ismap(query)) return ONE === mode ? null : []

    var querylen = exact ? paircount(query) : 0

    // The data of every match, for collect, or the entries and their
    // number of pairs, for matches. Like the list of untried alternatives
    // below, it is made only when there is something to put in it: most
    // finds need neither, and making the two took a tenth of the time of a
    // find.
    var collection: any[] | null = ONE === mode ? null : []

    // For matches, the pairs on the way to the node just reached, laid end
    // to end. A pair is put on it at the place of its depth, so it serves
    // every path that the search goes down.
    var pairs: any[] | null = ENTRIES === mode ? [] : null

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
    var fix: PatrunValue = '' // the value of the pattern that node was reached by

    while (true) {
      if (node) {
        if (void 0 !== node.d) {
          if (null !== collection) {
            if (!exact || depth === querylen) {
              if (null !== pairs) {
                pairs.length = 2 * depth
                collection.push(
                  { pattern: plain(pairs), data: node.d },
                  depth,
                )
              } else {
                collection.push(node.d)
              }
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
        var qv = value(query[key])

        // The query has a pair for this key: a value that can match, at
        // a key of its own.
        if (void 0 !== qv && hasOwn.call(query, key)) {
          var ga = keymap.g && keymap.g[key]
          var galen = ga ? ga.length : 0

          // The alternatives for a key, in ranking order: the exact value,
          // then the matchers' values, which add keeps in their order, then
          // the star, which takes any value. Each sees the value in its
          // type. The star's own text is no exact value.
          if (0 === alt) {
            node =
              'string' === typeof qv
                ? STAR === qv
                  ? void 0
                  : keymap.v[qv]
                : void 0 === keymap.w
                  ? void 0
                  : keymap.w.get(qv)
            fix = qv
            alt = 1
          }

          while (!node && alt <= galen) {
            if (ga[alt - 1].match(qv)) {
              node = ga[alt - 1].keymap
              fix = ga[alt - 1].fix
            }
            alt++
          }

          var any = keymap.a

          if (!node && alt === galen + 1) {
            node = any
            fix = STAR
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
        if (null !== pairs) {
          pairs.length = 2 * depth
          pairs.push(key, fix)
        }
        depth++
        continue
      }

      // Dead end: go back to the latest untried alternative.
      if (null === pending || 0 === pending.length) break

      depth = pending.pop()
      alt = pending.pop()
      keymap = pending.pop()
    }

    if (ONE === mode) return null == best ? null : best.d

    if (ALL === mode) return collection

    return entriesof(collection as any[])
  }

  // The data of the most specific pattern that matches the query. The
  // earlier find took two flags after the query, for exact and for
  // collect, and read each as a boolean would be read: any value but
  // false, 0, the empty string, null, undefined and NaN set it. Such a
  // value is refused, so that a call written for the flags fails rather
  // than gives another answer. So find cannot be given to map as it is,
  // which passes it a number and an array after each query.
  self.find = function (query: any, exact: any, collect: any) {
    if (exact || collect) {
      throw new TypeError(
        'patrun: find: the exact and collect flags were removed in version' +
          ' 10 (use findExact, collect or collectExact, and give find to' +
          ' map as (query) => router.find(query)), not ' +
          flagtext(exact || collect),
      )
    }

    return search(query, false, ONE)
  }

  // The data of the most specific pattern that matches the query and has
  // every key of it.
  self.findExact = function (query: any) {
    return search(query, true, ONE)
  }

  // The data of every pattern that matches the query, in the order of
  // list, whatever their number of pairs.
  self.collect = function (query: any) {
    return search(query, false, ALL)
  }

  // The data of every pattern that matches the query and has every key
  // of it, in the order of find.
  self.collectExact = function (query: any) {
    return search(query, true, ALL)
  }

  // Every pattern that matches the query, with its data: the entries of
  // collect, the most specific first. That is the order by which find
  // chooses: more pairs first, and of patterns with as many, the order of
  // collect, which a stable sort keeps. So the first is the one that find
  // gives.
  self.matches = function (query: any) {
    return search(query, false, ENTRIES)
  }

  // The entries of a search for matches, from the entry and number of
  // pairs of each match, laid end to end in the order of the search.
  function entriesof(found: any[]): any[] {
    var order: number[] = []
    for (var i = 0; i < found.length; i += 2) order.push(i)
    order.sort((a, b) => found[b + 1] - found[a + 1])
    return order.map((at) => found[at])
  }

  // Clear a pattern: true if it held data, and false if it held none. The
  // pattern's own node is looked for, as add would reach it, so a pattern
  // that was never added changes nothing.
  //
  // The tree is then left as if the pattern had never been added: every
  // node on the way that now holds no data and leads to none is taken out,
  // and each node above notes how far the branch that led to it now
  // reaches. That takes as long as the pattern has pairs, however many
  // exact values its keys have. A matcher's value is looked for among
  // those of its key one at a time, as get looks for it.
  self.remove = function (pattern: any) {
    var pairs = pairsof(pattern, 'remove', keycmp)
    var path: any[] = []
    var node = locate(pairs.keys, pairs.fixes, path)

    if (!node || void 0 === node.d) return false

    // How far each node on the way reached through the step from it,
    // before the pattern was cleared.
    var steps = path.length / 3
    var was: number[] = []

    for (var si = 0; si < steps; si++) {
      var to = si + 1 < steps ? path[3 * (si + 1)] : node
      was.push(SKIP === path[3 * si + 1] ? to.m : 1 + (to.m || 0))
    }

    delete node.d

    var child = node
    var changed = false

    for (var i = steps - 1; -1 < i; i--) {
      var parent = path[3 * i]
      var step = path[3 * i + 1]
      var ref = path[3 * i + 2]

      if (changed) settle(child)

      var gone = void 0 === child.d && void 0 === child.k

      if (gone) {
        if (SKIP === step) {
          delete parent.s
        } else if (VALUE === step) {
          valdel(parent, ref)
          if (STAR === ref) parent.a = void 0
        } else {
          var ga = parent.g[parent.k]
          ga.splice(ga.indexOf(ref), 1)
          if (0 === ga.length) parent.g = void 0
        }
      }

      var now = gone ? 0 : SKIP === step ? child.m : 1 + (child.m || 0)

      branch(parent, was[i], now)

      changed = gone
      child = parent
    }

    if (changed) settle(top)

    return true
  }

  // A node whose key has no value left is as if that key had never been
  // added to it: it takes the keys of its skip trail, which add moved
  // there when the key was put before them, or, with none, has no key.
  function settle(node: any) {
    if (void 0 === node.k || hasvalues(node)) return

    var skip = node.s

    if (skip) {
      node.k = skip.k
      node.v = skip.v
      if (void 0 !== skip.w || void 0 !== node.w) node.w = skip.w

      if (skip.g) node.g = skip.g
      else delete node.g

      if (skip.s) node.s = skip.s
      else delete node.s

      if (void 0 !== skip.a || void 0 !== node.a) node.a = skip.a

      node.m = skip.m
      node.n = skip.n
      if (void 0 !== skip.c || void 0 !== node.c) node.c = skip.c
    } else {
      delete node.k
      delete node.v
      delete node.g
      if (void 0 !== node.w) node.w = void 0
      delete node.s
      // These are set, and not deleted, as the engine keeps an object
      // that members are deleted from as a hash table, which find reads
      // more slowly.
      if (void 0 !== node.a) node.a = void 0
      if (void 0 !== node.c) node.c = void 0
      node.m = void 0
      node.n = void 0
    }
  }

  // The data held at exactly this pattern, or null if the pattern holds
  // none. The pattern's own node is looked for, as add would reach it: a
  // value is had exactly, a glob and the star as themselves and not as
  // tests of other values, and an interval by any of its spellings. What
  // cannot be a pattern is refused, as add refuses it.
  //
  // An exact value is looked up, however many values its key has. The
  // keys that come before each of the pattern's own are passed over along
  // the skip trail, as find passes over them, and a matcher's value is
  // looked for among those of its key one at a time.
  self.get = function (pattern: any) {
    var pairs = pairsof(pattern, 'get', keycmp)
    var node = locate(pairs.keys, pairs.fixes)

    return node && void 0 !== node.d ? node.d : null
  }

  // The patterns that hold data and have every pair of a partial pattern,
  // or with none, null or undefined, all of them. The earlier list took a
  // flag after the partial pattern, for what listExact gives. A value
  // that set it is refused, as find refuses its flags.
  self.list = function (part: any, exact: any) {
    if (exact) {
      throw new TypeError(
        'patrun: list: the exact flag was removed in version 10 (use' +
          ' listExact, and give list to map as (part) => router.list(part))' +
          ', not ' +
          flagtext(exact),
      )
    }

    return listing(part, false, 'list', null)
  }

  // The patterns that hold data and have exactly the keys of a partial
  // pattern, and every pair of it. With none, it is the empty pattern.
  self.listExact = function (part: any) {
    return listing(part, true, 'listExact', null)
  }

  // The patterns that hold data and have every pair of a partial pattern,
  // as entries or, with a formatter, as the lines of toString. The values
  // of a key come in ranking order: the exact values, in the order of
  // valcmp, then the matchers' values, the globs and then the intervals,
  // each in their own order, and then the star.
  //
  // A value of the partial pattern is had exactly, or is the star, which
  // asks only that a pattern has the key. It is never a test of other
  // values: x* asks for the glob x* itself, and not for values that x*
  // would take. An interval is asked for by any of its spellings. The
  // partial pattern is refused where a pattern would be.
  //
  // With exact, only the patterns that have no other keys than the
  // partial pattern's are listed.
  function listing(part: any, exact: boolean, what: string, dstr: any) {
    // The values asked for, by key, and how many there are.
    var asked = strmap()
    var count = 0

    if (null != part) {
      var partpairs = pairsof(part, what, null)
      count = partpairs.keys.length

      for (var ni = 0; ni < count; ni++) {
        asked[partpairs.keys[ni]] = partpairs.fixes[ni]
      }
    }

    var acc: any[] = []

    // The empty pattern has no pairs, so it has every pair of a partial
    // pattern only when that has none. With exact it is then the only
    // pattern listed: one that has every pair asked for has no other.
    if (0 === count) {
      if (void 0 !== top.d) {
        acc.push(
          dstr
            ? ' -> ' + dstr(top.d)
            : {
                pattern: {},
                data: top.d,
              },
        )
      }

      if (exact) return acc
    }

    // The pairs on the way to the node that is being listed, laid end to
    // end. One list serves the whole listing: a pair is put on it for the
    // patterns that have it, after the pairs that they have before it. For
    // the lines of toString, the text of each pair is kept alongside: k=v
    // for an exact value or the star, and k~v for a matcher's value.
    var pairs: any[] = []
    var shown: string[] = []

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
    var vals: PatrunValue[] = NONE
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
      // The value that is gone into next, the node that it leads to, and
      // whether it is a matcher's value.
      var val: PatrunValue = ''
      var next: any = void 0
      var matched = false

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
            vals = ranked(keymap, after)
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
            next = valof(keymap, want)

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
          next = valof(keymap, val)
        }
      }

      while (void 0 === next && gi < mvs.length) {
        var mv = mvs[gi++]

        if (null === wantmv || mv.same(wantmv)) {
          val = mv.fix
          next = mv.keymap
          matched = true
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

      if (dstr) {
        shown.length = depth
        // A matcher's value is a string, and is written as it is.
        shown.push(keymap.k + (matched ? '~' + val : '=' + show(val)))
      }

      if (0 === after && void 0 !== next.d) {
        acc.push(
          dstr
            ? shown.join(', ') + ' -> ' + dstr(next.d)
            : {
                pattern: plain(pairs),
                data: next.d,
              },
        )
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

  // The patterns and their data as text, one line for each pattern, in
  // the order of list. A pair is written k=v, with the value as show
  // writes it, so that its type shows, or k~v for a matcher's value, which
  // is written as it is. A formatter gives the text of the data; with
  // none, it is written between angle brackets. The earlier toString took a flag for
  // what toTree gives: true in the formatter's place, or after it any
  // value that set it. Each is refused, as find refuses its flags.
  self.toString = function (formatter: any, tree: any) {
    if (true === formatter || tree) {
      throw new TypeError(
        'patrun: toString: the tree flag was removed in version 10 (use' +
          ' toTree), not ' +
          flagtext(true === formatter ? formatter : tree),
      )
    }

    return lines(formatter)
  }

  function lines(formatter: any): string {
    var dstr = 'function' === typeof formatter ? formatter : datatext
    return listing(null, false, 'toString', dstr).join('\n')
  }

  // The tree of the patterns as text: each key, its values under it, and
  // the skip trail as |, with the data of each node that holds some.
  self.toTree = function (formatter: any) {
    var dstr = 'function' === typeof formatter ? formatter : datatext

    function indent(o: any, d: any) {
      for (var i = 0; i < d; i++) {
        o.push(' ')
      }
    }

    function walk(n: any, o: any, d: any) {
      if (void 0 !== n.d) {
        o.push(' ' + dstr(n.d))
      }

      if (n.k) {
        o.push('\n')
        indent(o, d)
        o.push(n.k + ':')
      }

      if (n.v || n.s || n.g) {
        d++
      }

      // In ranking order: exact values, in the order of list, then
      // matchers, then the star.
      function exact(p: PatrunValue) {
        o.push('\n')
        indent(o, d)
        o.push(show(p) + ' ->')

        walk(valof(n, p), o, d + 1)
      }

      if (n.v) {
        var pa = ranked(n, 0)

        for (var pi = 0; pi < pa.length; pi++) {
          if (STAR !== pa[pi]) exact(pa[pi])
        }
      }

      if (n.g) {
        var ka = Object.keys(n.g).sort()

        for (var pi = 0; pi < ka.length; pi++) {
          var mvs = n.g[ka[pi]]

          for (var mvi = 0; mvi < mvs.length; mvi++) {
            var mv = mvs[mvi]

            o.push('\n')
            indent(o, d)
            o.push(mv.fix + ' ~>')

            walk(mv.keymap, o, d + 1)
          }
        }
      }

      if (n.v && n.v[STAR]) {
        exact(STAR)
      }

      if (n.s) {
        o.push('\n')
        indent(o, d)
        o.push('|')

        walk(n.s, o, d + 1)
      }
    }

    var o: any = []
    walk(top, o, 0)
    return o.join('')
  }

  // What list gives. JSON.stringify calls this with a key, which is not
  // read, and writes the entries: a router is made again by adding each
  // entry's pattern and data.
  self.toJSON = function () {
    return listing(null, false, 'list', null)
  }

  // What console.log shows, as Node's util.inspect calls it: the text of
  // toString.
  define(
    self,
    INSPECT,
    function () {
      return lines(null)
    },
    false,
  )

  routers.add(self)

  return self
}

// A router is an instance of make, and of Patrun, which is make: it was
// made by it. A router is an ordinary object, so this is how instanceof
// tells one.
;(function () {
  var desc = strmap()
  desc.value = function (val: any) {
    return routers.has(val)
  }
  Object.defineProperty(make, Symbol.hasInstance, desc)
})()

// The module is the function that makes a router. It is also its own
// default member, so that a default import finds it however the importing
// code was compiled, and its member Patrun, which is the same function.
if ('undefined' !== typeof module) {
  module.exports = make
  module.exports.default = make
  module.exports.Patrun = make
}

// The function as callers see it.
const TypedMake: PatrunMaker = make as any

export default TypedMake

export { TypedMake as Patrun }

export type {
  PatrunRouter,
  PatrunMaker,
  PatrunOptions,
  PatrunPattern,
  PatrunPatternOf,
  PatrunQuery,
  PatrunSubject,
  PatrunValue,
  PatrunEntry,
}
