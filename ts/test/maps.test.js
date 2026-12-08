/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */
'use strict'

// What may be a pattern or a query: only a map, never null, and no key of
// a pattern is the empty string. And what the router keeps for itself has
// no Object.prototype behind it. Shared cases for both ports are in
// test/data/keys.tsv; these need JavaScript.

const { describe, it } = require('node:test')
const assert = require('node:assert')
const vm = require('node:vm')
const { spawnSync } = require('node:child_process')

var Patrun = require('..')
var Matchers = require('../dist/lib/matchers')

// Run code in a fresh process, so that if it changes Object.prototype, no
// other test sees the change. The code returns a value as JSON.
function isolated(code) {
  var run = spawnSync(
    process.execPath,
    [
      '-e',
      'var Patrun = require(' +
        JSON.stringify(require.resolve('..')) +
        ');' +
        'process.stdout.write(JSON.stringify((function(){' +
        code +
        '})()))',
    ],
    { encoding: 'utf8', timeout: 20000 },
  )
  assert.equal(run.status, 0, 'isolated code failed: ' + run.stderr)
  return JSON.parse(run.stdout)
}

class Msg {
  constructor() {
    this.a = 1
  }
}

// Values that are not maps, each with the name that an error gives it.
var NOT_MAPS = [
  [null, 'null'],
  [void 0, 'undefined'],
  [0, 'a number'],
  [5, 'a number'],
  [NaN, 'a number'],
  ['', 'a string'],
  ['ab', 'a string'],
  [true, 'a boolean'],
  [false, 'a boolean'],
  [10n, 'a bigint'],
  [Symbol('s'), 'a symbol'],
  [function f() {}, 'a function'],
  [() => 1, 'a function'],
  [Msg, 'a function'],
  [[], 'an array'],
  [['x', 'y'], 'an array'],
  [new Msg(), 'an object with a prototype of its own'],
  [new Date(0), 'an object with a prototype of its own'],
  [new Map([['a', 1]]), 'an object with a prototype of its own'],
  [new Set(['a']), 'an object with a prototype of its own'],
  [/a/, 'an object with a prototype of its own'],
  [new String('ab'), 'an object with a prototype of its own'],
  [new Number(1), 'an object with a prototype of its own'],
  [new Error('a'), 'an object with a prototype of its own'],
  [Object.create({ a: 1 }), 'an object with a prototype of its own'],
  [Object.create(new Msg()), 'an object with a prototype of its own'],
]

function show(val) {
  return 'symbol' === typeof val || 'bigint' === typeof val
    ? String(val)
    : 'function' === typeof val
      ? 'function ' + val.name
      : Object.prototype.toString.call(val) + ' ' + JSON.stringify(val)
}

// True if a value has Object.prototype somewhere behind it.
function inherits(val) {
  for (var o = val; null != o; o = Object.getPrototypeOf(o)) {
    if (Object.prototype === o) return true
  }
  return false
}

describe('maps', function () {
  it('a-pattern-is-a-map', async () => {
    ;[void 0, { gex: true }, { interval: true }].forEach(function (opts) {
      var pm = Patrun(opts)
      pm.add({ a: 1 }, 'A')
      var before = pm.toTree()

      NOT_MAPS.forEach(function (entry) {
        var val = entry[0]
        var what = show(val)

        ;['add', 'remove', 'get'].forEach(function (op) {
          assert.throws(
            () => pm[op](val, 'X'),
            {
              name: 'TypeError',
              message:
                'patrun: ' +
                op +
                ': the pattern must be a map (an object literal, or an' +
                ' object with no prototype), not ' +
                entry[1],
            },
            op + ' ' + what,
          )
        })
      })

      // Nothing was added or removed.
      assert.equal(pm.toTree(), before)
      assert.equal(pm.find({}), null)
      assert.equal(pm.find({ a: 1 }), 'A')
    })

    // Before, null and some others added the empty pattern, which matches
    // every query.
    assert.throws(() => Patrun().add(null, 'X'), TypeError)
    assert.throws(() => Patrun().add(5, 'X'), TypeError)
    assert.throws(() => Patrun().add(new Map([['a', 1]]), 'X'), TypeError)
    assert.throws(() => Patrun().add(), TypeError)
    assert.throws(() => Patrun().remove(), TypeError)
    assert.throws(() => Patrun().get(), TypeError)
  })

  it('a-query-is-a-map', async () => {
    ;[void 0, { gex: true }, { interval: true }].forEach(function (opts) {
      var pm = Patrun(opts)
      pm.add({}, 'ROOT')
      pm.add({ a: 1 }, 'A')
      pm.add({ length: 3 }, 'LEN3')
      pm.add({ length: 2 }, 'LEN2')
      pm.add({ length: 0 }, 'LEN0')
      pm.add({ name: 'f' }, 'NAMED-F')
      pm.add({ name: 'Msg' }, 'NAMED-MSG')
      pm.add({ size: 1 }, 'SIZE1')
      pm.add({ message: 'a' }, 'MESSAGE')
      pm.add({ 0: 'x' }, 'ZERO-X')

      // Nothing matches a value that is not a map, not even the empty
      // pattern. Nothing throws.
      NOT_MAPS.forEach(function (entry) {
        var val = entry[0]
        var what = show(val)
        assert.equal(pm.find(val), null, what)
        assert.equal(pm.findExact(val), null, what)
        assert.equal(pm.findExact(val), null, what)
        assert.deepStrictEqual(pm.collect(val), [], what)
        assert.deepStrictEqual(pm.collectExact(val), [], what)
      })

      // A map matches by its own pairs.
      assert.equal(pm.find({}), 'ROOT')
      assert.equal(pm.find({ a: 1 }), 'A')
      assert.equal(pm.find({ length: 3 }), 'LEN3')
      assert.equal(pm.find({ name: 'f' }), 'NAMED-F')
      assert.deepStrictEqual(pm.collect({ a: 1, length: 3 }), [
        'ROOT',
        'A',
        'LEN3',
      ])
    })
  })

  it('maps', async () => {
    // An object literal, an object with no prototype, parsed JSON, and an
    // object literal of another realm are all maps, as patterns and as
    // queries.
    var bare = Object.create(null)
    bare.a = 1
    bare.b = 2

    var maps = [
      { a: 1, b: 2 },
      bare,
      JSON.parse('{"a":1,"b":2}'),
      Object.assign(Object.create(Object.prototype), { a: 1, b: 2 }),
      { ...bare },
      vm.runInNewContext('({ a: 1, b: 2 })'),
      vm.runInNewContext('Object.assign(Object.create(null), { a: 1, b: 2 })'),
      new Proxy({ a: 1, b: 2 }, {}),
    ]

    maps.forEach(function (pattern, pi) {
      var pm = Patrun()
      pm.add(pattern, 'AB')
      assert.equal(pm.toString(), 'a=1, b=2 -> <AB>', 'pattern ' + pi)

      maps.forEach(function (query, si) {
        var what = 'pattern ' + pi + ', query ' + si
        assert.equal(pm.find(query), 'AB', what)
        assert.equal(pm.findExact(query), 'AB', what)
        assert.deepStrictEqual(pm.collect(query), ['AB'], what)
        assert.deepStrictEqual(
          pm.list(query).map((x) => x.data),
          ['AB'],
          what,
        )
      })

      pm.remove(pattern)
      assert.equal(pm.find({ a: 1, b: 2 }), null, 'pattern ' + pi)
    })

    // The empty map is the empty pattern, and matches every map.
    var root = Patrun().add({}, 'ROOT')
    assert.equal(root.find({}), 'ROOT')
    assert.equal(root.find(Object.create(null)), 'ROOT')
    assert.equal(root.find(bare), 'ROOT')
    assert.equal(root.findExact({}), 'ROOT')
    assert.equal(root.findExact(Object.create(null)), 'ROOT')
  })

  it('list-partial-is-a-map', async () => {
    var pm = Patrun()
    pm.add({}, 'ROOT')
    pm.add({ a: 1 }, 'A')
    pm.add({ length: 2 }, 'LEN2')
    pm.add({ 0: 'x' }, 'ZERO-X')

    var all = ['ROOT', 'ZERO-X', 'A', 'LEN2']
    var data = (list) => list.map((x) => x.data)

    // With no partial pattern, every pattern is listed. null is the same
    // as none: it is the lack of a partial pattern, and not a pattern.
    assert.deepStrictEqual(data(pm.list()), all)
    assert.deepStrictEqual(data(pm.list(void 0)), all)
    assert.deepStrictEqual(data(pm.list(null)), all)
    assert.deepStrictEqual(data(pm.list({})), all)
    assert.deepStrictEqual(data(pm.list(Object.create(null))), all)

    // With none, listExact lists the empty pattern alone.
    assert.deepStrictEqual(data(pm.listExact()), ['ROOT'])
    assert.deepStrictEqual(data(pm.listExact(void 0)), ['ROOT'])
    assert.deepStrictEqual(data(pm.listExact(null)), ['ROOT'])
    assert.deepStrictEqual(data(pm.listExact({})), ['ROOT'])

    // A partial pattern that is not a map is refused, as a pattern is. It
    // listed nothing before.
    NOT_MAPS.forEach(function (entry) {
      var val = entry[0]
      if (null == val) return
      ;['list', 'listExact'].forEach(function (op) {
        assert.throws(
          () => pm[op](val),
          {
            name: 'TypeError',
            message:
              'patrun: ' +
              op +
              ': the pattern must be a map (an object literal, or an' +
              ' object with no prototype), not ' +
              entry[1],
          },
          op + ' ' + show(val),
        )
      })
    })
  })

  it('empty-key', async () => {
    ;[void 0, { gex: true }, { interval: true }].forEach(function (opts) {
      var pm = Patrun(opts)
      pm.add({}, 'ROOT')
      pm.add({ a: 1 }, 'A')
      var before = pm.toTree()

      var refused = {
        name: 'TypeError',
        message:
          /^patrun: (add|remove|get|list|listExact): the pattern must not have the empty string as a key$/,
      }

      // A pattern cannot have the empty string as a key, whatever its value.
      ;[
        { '': 1 },
        { '': '' },
        { '': '*' },
        { '': 1, a: 1 },
        { '': null },
        { '': void 0, a: 1 },
        JSON.parse('{"":"1"}'),
      ].forEach(function (pattern) {
        assert.throws(() => pm.add(pattern, 'X'), refused)
        assert.throws(() => pm.remove(pattern), refused)
        assert.throws(() => pm.get(pattern), refused)
        assert.throws(() => pm.list(pattern), refused)
        assert.throws(() => pm.listExact(pattern), refused)
      })
      assert.equal(pm.toTree(), before)

      // A query may have it. No pattern asks for it, so find passes over
      // it. No pattern has every key of such a query, so findexact finds
      // nothing.
      assert.equal(pm.find({ '': 1 }), 'ROOT')
      assert.equal(pm.find({ '': 1, a: 1 }), 'A')
      assert.equal(pm.findExact({ '': 1 }), null)
      assert.equal(pm.findExact({ '': 1, a: 1 }), null)
      assert.deepStrictEqual(pm.collect({ '': 1, a: 1 }), [
        'ROOT',
        'A',
      ])

      // Unless it has no value there.
      assert.equal(pm.findExact({ '': null, a: 1 }), 'A')
      assert.equal(pm.findExact({ '': void 0 }), 'ROOT')

      // And so may the query of matches.
      assert.deepStrictEqual(
        pm.matches({ '': 1, a: 1 }).map((entry) => entry.data),
        ['A', 'ROOT'],
      )
    })

    // The pattern that was lost before: it was found until a pattern with
    // another key was added.
    var lost = Patrun()
    assert.throws(() => lost.add({ '': 1 }, 'EMPTY'), TypeError)
    lost.add({ a: 1 }, 'A')
    assert.equal(lost.toString(), 'a=1 -> <A>')

    // The empty string is still a value.
    lost.add({ a: '' }, 'A-EMPTY')
    assert.equal(lost.find({ a: '' }), 'A-EMPTY')
  })

  it('symbol-key', async () => {
    // A symbol is not a key of a pattern. It was passed over before, so
    // that a pattern whose only key was a symbol was the empty pattern.
    var pm = Patrun().add({ a: 1 }, 'A')
    var before = pm.toTree()
    var sym = Symbol('s')

    ;[{ [sym]: 1 }, { a: 1, [sym]: 1 }, { [sym]: void 0 }].forEach(
      function (pattern) {
        ;['add', 'remove', 'get', 'list', 'listExact'].forEach(function (op) {
          var args = 'add' === op ? [pattern, 'X'] : [pattern]
          assert.throws(() => pm[op](...args), {
            name: 'TypeError',
            message:
              'patrun: ' + op + ': the keys of a pattern must be strings, not a symbol',
          })
        })
      },
    )
    assert.equal(pm.toTree(), before)

    // One that is not enumerable is not a key at all.
    var hidden = Object.defineProperty({ a: 1 }, sym, { value: 1 })
    assert.equal(pm.get(hidden), 'A')

    // A query may have one, which no pattern asks for.
    assert.equal(pm.find({ a: 1, [sym]: 1 }), 'A')
    assert.equal(pm.findExact({ a: 1, [sym]: 1 }), 'A')
    assert.deepStrictEqual(pm.collect({ [sym]: 1 }), [])
  })

  it('query-pairs', async () => {
    var pm = Patrun()
    pm.add({ a: 1 }, 'A')
    pm.add({ a: 1, b: 2 }, 'AB')

    // findexact needs every pair of the query to be matched, and a pair
    // is a key with a string, a number or a boolean. Before, it counted
    // every key that Object.keys lists.
    assert.equal(pm.findExact({ a: 1 }), 'A')
    assert.equal(pm.findExact({ a: 1, b: 2 }), 'AB')
    assert.equal(pm.findExact({ a: 1, b: 3 }), null)
    assert.equal(pm.findExact({ a: 1, c: 3 }), null)
    assert.equal(pm.findExact({ a: 1, b: void 0 }), 'A')
    assert.equal(pm.findExact({ a: 1, b: null }), 'A')
    assert.equal(pm.findExact({ a: 1, b: {} }), 'A')
    assert.equal(pm.findExact({ a: 1, b: [2] }), 'A')
    assert.equal(pm.findExact({ a: 1, b: () => 2 }), 'A')
    assert.equal(pm.findExact({ a: 1, c: null, d: {}, e: void 0 }), 'A')
    assert.equal(pm.findExact({ a: 1, [Symbol('s')]: 1 }), 'A')
    assert.equal(pm.find({ a: 1, b: {} }), 'A')

    // find and findexact see the same pairs: the query's own.
    var hidden = Object.defineProperty({ a: 1 }, 'b', { value: 2 })
    assert.equal(pm.find(hidden), 'AB')
    assert.equal(pm.findExact(hidden), 'AB')
    assert.deepStrictEqual(pm.collect(hidden), ['A', 'AB'])
    assert.deepStrictEqual(pm.collectExact(hidden), ['AB'])

    var hiddenmore = Object.defineProperty({ a: 1 }, 'c', { value: 3 })
    assert.equal(pm.find(hiddenmore), 'A')
    assert.equal(pm.findExact(hiddenmore), null)

    // A getter of its own is a pair.
    var got = {
      a: 1,
      get b() {
        return 2
      },
    }
    assert.equal(pm.find(got), 'AB')
    assert.equal(pm.findExact(got), 'AB')

    // A pattern's keys are the ones that Object.keys lists.
    var p2 = Patrun()
    p2.add(hidden, 'HIDDEN')
    assert.equal(p2.toString(), 'a=1 -> <HIDDEN>')
    p2.remove(Object.defineProperty({}, 'a', { value: 1 }))
    assert.equal(p2.find({ a: 1 }), 'HIDDEN')
    p2.remove({ a: 1 })
    assert.equal(p2.find({ a: 1 }), null)
  })

  it('key-order', async () => {
    // Keys are ordered by code point, as in Go and in the definition. A
    // character above U+FFFF is two code units in JavaScript, which sort
    // before the characters from U+E000 to U+FFFF.
    var low = '\uE000'
    var high = '\u{10000}'
    assert.ok(high < low)

    var orders = [
      [low, high],
      [high, low],
    ]
    var trees = orders.map(function (keys) {
      var pm = Patrun()
      keys.forEach((key) =>
        pm.add({ [key]: 1 }, key === low ? 'E000' : '10000'),
      )

      assert.equal(pm.find({ [low]: 1, [high]: 1 }), 'E000')
      assert.deepStrictEqual(pm.collect({ [low]: 1, [high]: 1 }), [
        'E000',
        '10000',
      ])
      assert.deepStrictEqual(
        pm.list().map((x) => x.data),
        ['E000', '10000'],
      )
      return pm.toTree()
    })
    assert.equal(trees[0], trees[1])

    // Every order of adding gives the same tree, for keys of every kind:
    // below the surrogates, above U+FFFF, and between the two. A lone
    // surrogate, which is no character, has a place too: by its code unit,
    // after every code unit that is not a surrogate.
    var keys = [
      'a',
      'Z',
      '\u00E9',
      '\uD7FF',
      '\uE000',
      '\uFF21',
      '\uFFFD',
      '\u{10000}',
      '\u{1F600}',
      '\u{10FFFF}',
      '\uD800',
      '\uDC00',
      'a\u{1F600}',
      'a\uFF21',
      'ab',
    ]
    var sorted = [
      'Z',
      'a',
      'ab',
      'a\uFF21',
      'a\u{1F600}',
      '\u00E9',
      '\uD7FF',
      '\uE000',
      '\uFF21',
      '\uFFFD',
      '\uD800',
      '\u{10000}',
      '\u{1F600}',
      '\u{10FFFF}',
      '\uDC00',
    ]

    var query = {}
    keys.forEach((key) => (query[key] = 1))

    var seed = 20261201
    var random = () =>
      (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648

    var first = null
    for (var round = 0; round < 40; round++) {
      var order = keys.slice()
      for (var i = order.length - 1; 0 < i; i--) {
        var j = Math.floor(random() * (i + 1))
        var swap = order[i]
        order[i] = order[j]
        order[j] = swap
      }

      var pm = Patrun()
      order.forEach((key) => pm.add({ [key]: 1 }, key))

      // collect gives the patterns in the order of their keys.
      assert.deepStrictEqual(pm.collect(query), sorted)
      assert.equal(pm.find(query), 'Z')

      first = first || pm.toTree()
      assert.equal(pm.toTree(), first)
    }
  })

  // The tree is no longer handed out, as top() was removed, so what the
  // router keeps is seen from outside: in the answers it gives when
  // Object.prototype has members, below, and in the match values that the
  // matchers make.
  it('nothing-kept-inherits-from-object-prototype', async () => {
    var pm = Patrun({ gex: true, interval: true })
    pm.add({}, 'ROOT')
    pm.add({ a: 1 }, 'A')
    pm.add({ a: 1, b: 2 }, 'AB')
    pm.add({ b: 2 }, 'B')
    pm.add({ a: '*' }, 'AS')
    pm.add({ a: 'x*', c: 3 }, 'AXC')
    pm.add({ c: '>10' }, 'C10')
    pm.add({ __proto__: null, constructor: 'c', toString: 't' }, 'CT')
    pm.add({ zzz: 1 }, 'Z')
    pm.add({ b: 1 }, 'B1')

    function clean(obj, what) {
      assert.equal(
        inherits(obj),
        false,
        what + ' inherits from Object.prototype',
      )
    }

    // The tree is not handed out.
    assert.equal(pm.top, void 0)

    // A match value on its own, before patrun gives it a keymap.
    ;[
      new Matchers.GexMatcher().make('k', 'a*'),
      new Matchers.IntervalMatcher().make('k', '>10'),
    ].forEach(function (mv) {
      clean(mv, 'a match value')
      clean(mv.meta, 'the meta of a match value')
      assert.equal(mv.keymap, void 0)
      assert.equal(mv.toString, void 0)
    })

    // What is handed to a caller is an ordinary object.
    assert.equal(inherits(pm), true)
    pm.list().forEach(function (entry) {
      assert.equal(Object.getPrototypeOf(entry), Object.prototype)
      assert.equal(Object.getPrototypeOf(entry.pattern), Object.prototype)
    })
    pm.matches({ a: 1, b: 2 }).forEach(function (entry) {
      assert.equal(Object.getPrototypeOf(entry), Object.prototype)
      assert.equal(Object.getPrototypeOf(entry.pattern), Object.prototype)
    })
    assert.equal(Array.isArray(pm.collect({ a: 1 })), true)
    assert.equal(Array.isArray(pm.toJSON()), true)
  })

  it('members-added-to-object-prototype', async () => {
    // Other code may add members to Object.prototype. The router's own
    // objects do not inherit from it, so it answers as it would without
    // them, whether they were added before or after its patterns.
    var work = `
      function build(custom) {
        var pm = Patrun(custom)
        pm.add({}, 'ROOT')
        pm.add({ a: 1 }, 'A')
        pm.add({ a: 1, b: 2 }, 'AB')
        pm.add({ b: 2 }, 'B')
        pm.add({ a: '*' }, 'AS')
        pm.add({ a: 'x*', c: 3 }, 'AXC')
        pm.add({ c: '>10' }, 'C10')
        pm.add({ d: 4, e: 5 }, 'DE')
        return pm
      }

      function answers(pm) {
        var queries = [
          {}, { a: 1 }, { a: 2 }, { a: 1, b: 2 }, { b: 2 }, { b: 3 },
          { a: 'xy', c: 3 }, { c: 11 }, { c: 3 }, { d: 4 }, { d: 4, e: 5 },
          { k: 1 }, { z: 1 }, { a: 1, b: 2, c: 11, d: 4, e: 5 },
        ]
        var out = queries.map(function (s) {
          return [pm.find(s), pm.findExact(s), pm.collect(s),
            pm.collectExact(s), pm.matches(s)]
        })
        out.push(pm.list().map(function (x) { return [x.pattern, x.data] }))
        out.push(pm.list({ a: 1 }).map(function (x) { return x.data }))
        out.push(pm.listExact({ a: '*' }).map(function (x) { return x.data }))
        out.push(pm.toString())
        out.push(pm.toTree())
        out.push(pm.toJSON())
        pm.remove({ a: 1, b: 2 })
        pm.remove({ d: 4, e: 5 })
        out.push(pm.find({ a: 1, b: 2 }), pm.find({ d: 4, e: 5 }))
        out.push(pm.toJSON())

        // A pattern that is asked for, by list, by get and by remove, its
        // glob or its interval among its values.
        var asked = [
          {}, { a: 1 }, { a: '*' }, { a: 'x*', c: 3 }, { a: 'x*' },
          { c: '>10' }, { c: '(10,' }, { c: 11 }, { b: 2 }, { z: 1 },
        ]
        out.push(asked.map(function (p) {
          return [pm.get(p), pm.list(p).map(function (x) { return x.data }),
            pm.listExact(p).map(function (x) { return x.data })]
        }))
        pm.remove({ c: '> 10' })
        pm.remove({ a: 'x*', c: 3 })
        out.push(pm.get({ c: '>10' }), pm.get({ a: 'x*', c: 3 }), pm.toJSON(),
          pm.toTree())
        return out
      }

      var customs = [
        void 0,
        {},
        { gex: true },
        { interval: true },
        { gex: true, interval: true },
        { gex: ['a'], interval: ['c'] },
      ]
    `

    var pollute = `
      var node = { d: 'POLLUTED' }
      var mv = { kind: 'gex', fix: 'x*', meta: {}, keymap: node,
        match: function () { return true }, same: function () { return true } }
      var members = {
        k: 'a', v: { 1: node, 2: node, '*': node }, s: node, g: { a: [mv] },
        w: { get: function () { return node }, size: 1 },
        d: 'POLLUTED', f: function () { return 'POLLUTED' },
        r: function () { return false }, m: 99, a: node,
        keymap: node, kind: 'gex', fix: 'x*', meta: {},
        match: function () { return true }, same: function () { return true },
        gex: true, interval: true, order: ['z', 'e'],
        find: function () { return 'POLLUTED' },
        remove: function () { return false },
        ask: function () { return mv }, make: function () { return mv },
        enumerable: true, configurable: true, writable: false,
        jo: 'or', o0: 'gte', n0: 0, o1: 'lte', n1: 100,
        z: 1, e: 5,
      }
      Object.keys(members).forEach(function (name) {
        Object.prototype[name] = members[name]
      })
    `

    var clean = isolated(
      work +
        `
      return customs.map(function (custom) { return answers(build(custom)) })
    `,
    )

    var before = isolated(
      work +
        pollute +
        `
      return customs.map(function (custom) { return answers(build(custom)) })
    `,
    )

    var after = isolated(
      work +
        `
      var built = customs.map(build)
      ${pollute}
      return built.map(answers)
    `,
    )

    assert.equal(clean.length, 6)
    assert.deepStrictEqual(before, clean)
    assert.deepStrictEqual(after, clean)

    // The answers are real ones.
    assert.deepStrictEqual(clean[0][3], [
      'AB',
      'AB',
      ['ROOT', 'A', 'AB', 'AS', 'B'],
      ['AB'],
      [
        { pattern: { a: 1, b: 2 }, data: 'AB' },
        { pattern: { a: 1 }, data: 'A' },
        { pattern: { a: '*' }, data: 'AS' },
        { pattern: { b: 2 }, data: 'B' },
        { pattern: {}, data: 'ROOT' },
      ],
    ])
    assert.deepStrictEqual(clean[2][6][0], 'AXC')
    assert.deepStrictEqual(clean[0][6][0], 'AS')
    assert.deepStrictEqual(clean[0][11], [
      'ROOT',
      null,
      ['ROOT'],
      [],
      [{ pattern: {}, data: 'ROOT' }],
    ])

    // The patterns asked for, with gex and interval on: the glob and the
    // interval are found as themselves, and are gone once removed, and
    // the tree is then that of a router that never had them.
    var asked = clean[4][clean[4].length - 5]
    assert.deepStrictEqual(asked[3], ['AXC', ['AXC'], ['AXC']])
    assert.deepStrictEqual(asked[4], [null, ['AXC'], []])
    assert.deepStrictEqual(asked[5], ['C10', ['C10'], ['C10']])
    assert.deepStrictEqual(asked[7], [null, [], []])
    assert.deepStrictEqual(clean[4].slice(-4, -2), [null, null])
    var never = Patrun({ gex: true, interval: true })
      .add({}, 'ROOT')
      .add({ a: 1 }, 'A')
      .add({ b: 2 }, 'B')
      .add({ a: '*' }, 'AS')
    assert.equal(clean[4][clean[4].length - 1], never.toTree())

    // With named keys, x* is a glob at a and >10 an interval at c.
    assert.deepStrictEqual(clean[5][6][0], 'AXC')
    assert.deepStrictEqual(clean[5][7][0], 'C10')

    // A list has nothing at an index past its end, and the router reads
    // nothing there: such a read finds a member of that name that
    // Object.prototype has been given.
    var indexes = `
      for (var index = 0; index < 20; index++) {
        Object.prototype[index] = true
      }
    `
    var noindexes = `
      for (var index = 0; index < 20; index++) {
        delete Object.prototype[index]
      }
    `
    assert.deepStrictEqual(
      isolated(
        work +
          indexes +
          `
      var out = customs.map(function (custom) {
        return answers(build(custom))
      })
      ${noindexes}
      return out
    `,
      ),
      clean,
    )
    assert.deepStrictEqual(
      isolated(
        work +
          `
      var built = customs.map(build)
      ${indexes}
      var out = built.map(answers)
      ${noindexes}
      return out
    `,
      ),
      clean,
    )

    // A member that is no function is not called as one.
    var plain = isolated(
      work +
        `
      return answers(build({ gex: true, interval: true }))
    `,
    )
    var truthy = isolated(
      work +
        `
      Object.prototype.ask = true
      Object.prototype.m = 0
      return answers(build({ gex: true, interval: true }))
    `,
    )
    assert.deepStrictEqual(truthy, plain)
  })

  it('options-are-members-of-the-options', async () => {
    var glob = (pm) => pm.add({ a: 'x*' }, 'AX').find({ a: 'xy' })

    assert.equal(glob(Patrun()), null)
    assert.equal(glob(Patrun({})), null)
    assert.equal(glob(Patrun({ gex: false })), null)
    assert.equal(glob(Patrun({ gex: true })), 'AX')
    assert.equal(
      glob(Patrun(Object.assign(Object.create(null), { gex: true }))),
      'AX',
    )
    assert.equal(glob(Patrun(null)), null)

    // Options are a map, as a pattern is. An object that inherits them,
    // or text, was read before, the one for its inherited members and the
    // other as none.
    assert.throws(() => Patrun(Object.create({ gex: true })), {
      name: 'TypeError',
      message:
        'patrun: the options must be a map (an object literal, or an object' +
        ' with no prototype), not an object with a prototype of its own',
    })
    assert.throws(() => Patrun('gex'), /not a string$/)

    // An option is not read from Object.prototype.
    var res = isolated(`
      Object.prototype.gex = true
      Object.prototype.interval = true
      Object.prototype.order = ['b']
      return [void 0, null, {}, { gex: false }].map(
        function (custom) {
          var pm = Patrun(custom)
          pm.add({ a: 'x*' }, 'AX')
          pm.add({ b: '>10' }, 'B10')
          return [pm.find({ a: 'xy' }), pm.find({ b: 11 }), pm.find({ a: 'x*' }),
            pm.find({ a: 'x*', b: '>10' })]
        })
    `)
    assert.deepStrictEqual(res, [
      [null, null, 'AX', 'AX'],
      [null, null, 'AX', 'AX'],
      [null, null, 'AX', 'AX'],
      [null, null, 'AX', 'AX'],
    ])
  })
})
