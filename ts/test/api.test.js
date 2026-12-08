/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */
'use strict'

// The API of version 10: what is refused, what remove answers and leaves,
// matches and its law, listExact, the text of toString and toTree, toJSON,
// what console.log shows, instanceof, the keys a matcher works on, the
// options, and that the methods do not go through one another. Shared
// cases for both ports are in test/data; these need JavaScript.

const { describe, it } = require('node:test')
const assert = require('node:assert')
const util = require('node:util')

var Patrun = require('..')

// A small generator, so that a failure can be run again.
function rand(seed) {
  var state = seed >>> 0
  return function (n) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return (state >>> 8) % n
  }
}

var KEYS = ['a', 'b', 'c', 'd']
// A value of each type: a number and the string of its digits are two
// values, and a glob takes the strings while an interval takes the numbers.
var VALUES = ['1', '2', '10', '*', 'x*', 'x?', '1*', '>5', '<3', '[1,8]', '=2', 'xy', 1, 2, 10, true]
var QUERY_VALUES = ['1', '2', '10', '7', 'x', 'xy', 'xyz', 1, 2, 10, 4, 7, 0, -1, true, false]
var OPTIONS = [
  {},
  { gex: true },
  { interval: true },
  { gex: true, interval: true },
  { gex: ['a', 'c'] },
  { interval: ['b'], gex: true, order: ['d', 'b'] },
  { order: ['c'] },
  { gex: ['b'], interval: ['a', 'b'], order: ['b'] },
]

function randompattern(below, most, values) {
  var pattern = {}
  for (var n = below(most + 1); 0 < n; n--) {
    pattern[KEYS[below(KEYS.length)]] = values[below(values.length)]
  }
  return pattern
}

var datas = (list) => list.map((entry) => entry.data)

describe('api', function () {
  describe('refusals', function () {
    it('add-requires-data', async () => {
      var pm = Patrun().add({ a: 1 }, 'A')
      var before = pm.toTree()
      ;[
        [() => pm.add({ a: 1 }), 'undefined'],
        [() => pm.add({ a: 1 }, void 0), 'undefined'],
        [() => pm.add({ a: 1 }, null), 'null'],
        [() => pm.add({ b: 1 }, null), 'null'],
      ].forEach(function (entry) {
        assert.throws(entry[0], {
          name: 'TypeError',
          message:
            'patrun: add: the data must be given (use remove to clear a' +
            ' pattern), not ' +
            entry[1],
        })
      })
      assert.equal(pm.toTree(), before)
      assert.equal(pm.find({ a: 1 }), 'A')
    })

    it('a-key-with-no-value', async () => {
      var pm = Patrun().add({ a: 1 }, 'A')
      ;['add', 'get', 'remove', 'list', 'listExact'].forEach(function (op) {
        ;[
          [{ a: 1, b: void 0 }, 'undefined'],
          [{ a: 1, b: null }, 'null'],
        ].forEach(function (entry) {
          var args = 'add' === op ? [entry[0], 'X'] : [entry[0]]
          assert.throws(() => pm[op](...args), {
            name: 'TypeError',
            message:
              'patrun: ' +
              op +
              ': the value of the key "b" must be a string, a number or a' +
              ' boolean, not ' +
              entry[1],
          })
        })
      })

      // A query is never refused: such a key is no pair of it.
      assert.equal(pm.find({ a: 1, b: void 0 }), 'A')
      assert.equal(pm.findExact({ a: 1, b: null }), 'A')
      assert.deepStrictEqual(pm.collect({ a: 1, b: null }), ['A'])
      assert.deepStrictEqual(pm.collectExact({ a: 1, b: void 0 }), ['A'])
      assert.deepStrictEqual(datas(pm.matches({ a: 1, b: [1] })), ['A'])
      assert.deepStrictEqual(pm.matches('a=1'), [])
      assert.deepStrictEqual(pm.matches(null), [])
    })

    it('list-and-listexact-with-no-part', async () => {
      var pm = Patrun().add({}, 'R').add({ a: 1 }, 'A')
      ;[[], [void 0], [null]].forEach(function (args) {
        assert.deepStrictEqual(datas(pm.list(...args)), ['R', 'A'])
        assert.deepStrictEqual(datas(pm.listExact(...args)), ['R'])
      })
      assert.deepStrictEqual(datas(pm.listExact({})), ['R'])
    })

    it('removed-flags', async () => {
      var pm = Patrun().add({ a: 1 }, 'A').add({ a: 1, b: 2 }, 'AB')

      var find = (got) => ({
        name: 'TypeError',
        message:
          'patrun: find: the exact and collect flags were removed in version' +
          ' 10 (use findExact, collect or collectExact, and give find to' +
          ' map as (query) => router.find(query)), not ' +
          got,
      })
      assert.throws(() => pm.find({ a: 1 }, true), find('true'))
      assert.throws(() => pm.find({ a: 1 }, false, true), find('true'))
      assert.throws(() => pm.find({ a: 1 }, true, true), find('true'))
      assert.throws(() => pm.find({ a: 1 }, void 0, true), find('true'))

      var list = (got) => ({
        name: 'TypeError',
        message:
          'patrun: list: the exact flag was removed in version 10 (use' +
          ' listExact, and give list to map as (part) => router.list(part))' +
          ', not ' +
          got,
      })
      assert.throws(() => pm.list({ a: 1 }, true), list('true'))
      assert.throws(() => pm.list(null, true), list('true'))

      var tree = (got) => ({
        name: 'TypeError',
        message:
          'patrun: toString: the tree flag was removed in version 10 (use' +
          ' toTree), not ' +
          got,
      })
      assert.throws(() => pm.toString(true), tree('true'))
      assert.throws(() => pm.toString((d) => d, true), tree('true'))
      assert.throws(() => pm.toString(true, false), tree('true'))

      // The earlier methods read a flag as a condition reads a value, so
      // every value that set one is refused, and is named by its kind.
      assert.throws(() => pm.find({ a: 1 }, 1), find('a number'))
      assert.throws(() => pm.find({ a: 1 }, 0, 1), find('a number'))
      assert.throws(() => pm.find({ a: 1 }, 'x'), find('a string'))
      assert.throws(() => pm.find({ a: 1 }, 'x', true), find('a string'))
      assert.throws(() => pm.find({ a: 1 }, {}), find('an object'))
      assert.throws(() => pm.find({ a: 1 }, null, []), find('an array'))
      assert.throws(() => pm.find({ a: 1 }, () => 0), find('a function'))
      assert.throws(() => pm.find({ a: 1 }, Infinity), find('a number'))
      assert.throws(() => pm.list({ a: 1 }, 1), list('a number'))
      assert.throws(() => pm.list({ a: 1 }, 'exact'), list('a string'))
      assert.throws(() => pm.list(null, {}), list('an object'))
      assert.throws(() => pm.toString(null, 1), tree('a number'))
      assert.throws(() => pm.toString((d) => d, 'tree'), tree('a string'))
      assert.throws(() => pm.toString(void 0, {}), tree('an object'))

      // A value that set no flag is passed over, as it was.
      var lines = 'a=1 -> <A>\na=1, b=2 -> <AB>'
      assert.equal(pm.find({ a: 1 }, false, false), 'A')
      assert.equal(pm.find({ a: 1 }, 0, ''), 'A')
      assert.equal(pm.find({ a: 1 }, null, void 0), 'A')
      assert.equal(pm.find({ a: 1 }, NaN, null), 'A')
      assert.deepStrictEqual(datas(pm.list({ a: 1 }, false)), ['A', 'AB'])
      assert.deepStrictEqual(datas(pm.list({ a: 1 }, 0)), ['A', 'AB'])
      assert.deepStrictEqual(datas(pm.list({ a: 1 }, null)), ['A', 'AB'])
      assert.equal(pm.toString(false), lines)
      assert.equal(pm.toString(null, false), lines)
      assert.equal(pm.toString(void 0, 0), lines)
      assert.equal(pm.toString(1), lines)

      // So find and list cannot be given to map as they are: map passes
      // each the place of the element and the array. The methods that
      // never took a flag can be.
      var queries = [{ a: 1, b: 2 }, { a: 1 }, { a: 2 }]
      assert.throws(() => queries.map(pm.find), find('an array'))
      assert.throws(() => queries.forEach(pm.find), find('an array'))
      assert.throws(() => Array.from(queries, pm.find), find('a number'))
      assert.deepStrictEqual(
        queries.map((query) => pm.find(query)),
        ['AB', 'A', null],
      )
      assert.throws(() => [{ a: 1 }, { a: 1 }].map(pm.list), list('a number'))
      assert.deepStrictEqual(
        [{ a: 1 }, { a: 1 }].map((part) => datas(pm.list(part))),
        [
          ['A', 'AB'],
          ['A', 'AB'],
        ],
      )
      assert.deepStrictEqual(queries.map(pm.findExact), ['AB', 'A', null])
      assert.deepStrictEqual(queries.map(pm.collect), [['A', 'AB'], ['A'], []])
      assert.deepStrictEqual(
        queries.map(pm.collectExact),
        [['AB'], ['A'], []],
      )
      assert.deepStrictEqual(
        queries.map(pm.matches).map(datas),
        [['AB', 'A'], ['A'], []],
      )
      assert.deepStrictEqual(queries.map(pm.get), ['AB', 'A', null])
      assert.deepStrictEqual(
        [{ a: 1 }, { a: 1 }].map(pm.listExact).map(datas),
        [['A'], ['A']],
      )

      // The members that were removed are gone.
      ;['findexact', 'inspect', 'top'].forEach(function (name) {
        assert.equal(pm[name], void 0, name)
      })
    })
  })

  describe('options', function () {
    it('options-are-checked', async () => {
      var refused = (options) => {
        try {
          Patrun(options)
        } catch (e) {
          assert.equal(e.name, 'TypeError')
          return e.message
        }
        return 'not refused'
      }

      // A customiser is a function, and was removed.
      assert.equal(
        refused(function () {}),
        'patrun: the customiser was removed in version 10, so the options' +
          ' must be a map of gex, interval and order, not a function',
      )

      // The options are a map.
      ;[
        ['gex', 'a string'],
        [1, 'a number'],
        [true, 'a boolean'],
        [[], 'an array'],
        [new Map(), 'an object with a prototype of its own'],
      ].forEach(function (entry) {
        assert.equal(
          refused(entry[0]),
          'patrun: the options must be a map (an object literal, or an' +
            ' object with no prototype), not ' +
            entry[1],
        )
      })

      // An option that is not known is named.
      assert.equal(
        refused({ gexx: true }),
        'patrun: the options are gex, interval and order, not "gexx"',
      )
      assert.equal(
        refused({ gex: true, find: () => 1 }),
        'patrun: the options are gex, interval and order, not "find"',
      )
      assert.equal(
        refused({ [Symbol('gex')]: true }),
        'patrun: the options are gex, interval and order, not a symbol',
      )

      // gex and interval are a boolean, or an array of keys.
      ;['gex', 'interval'].forEach(function (name) {
        ;[
          ['yes', 'a string'],
          [1, 'a number'],
          [{}, 'an object'],
          [() => 1, 'a function'],
        ].forEach(function (entry) {
          assert.equal(
            refused({ [name]: entry[0] }),
            'patrun: the ' +
              name +
              ' option must be a boolean or an array of keys, not ' +
              entry[1],
          )
        })
        assert.equal(
          refused({ [name]: ['a', ''] }),
          'patrun: the ' +
            name +
            ' option must name keys, which are strings that are not empty,' +
            ' not the empty string',
        )
        assert.equal(
          refused({ [name]: [1] }),
          'patrun: the ' +
            name +
            ' option must name keys, which are strings that are not empty,' +
            ' not a number',
        )
        assert.equal(
          refused({ [name]: ['a', 'b', 'a'] }),
          'patrun: the ' + name + ' option names the key "a" twice',
        )
      })

      // order is as it was.
      assert.equal(
        refused({ order: 'srv' }),
        'patrun: the order option must be an array of keys, not a string',
      )
    })

    it('undefined-and-null-are-not-given', async () => {
      // An option whose value is undefined or null is not given, as callers
      // build options by spreading, or pass a variable that may be unset.
      var order = void 0
      var glob = (pm) => pm.add({ a: 'x*' }, 'G').find({ a: 'xy' })

      assert.equal(glob(Patrun({ gex: true, order: void 0 })), 'G')
      assert.equal(glob(Patrun({ gex: true, order })), 'G')
      assert.equal(glob(Patrun({ gex: true, order: null })), 'G')
      assert.equal(glob(Patrun({ gex: void 0 })), null)
      assert.equal(glob(Patrun({ gex: null, interval: null })), null)
      assert.equal(glob(Patrun({ ...{ gex: true }, ...{ interval: void 0 } })), 'G')
      assert.equal(glob(Patrun({ order: null })), null)
      assert.equal(glob(Patrun(void 0)), null)
      assert.equal(glob(Patrun(null)), null)

      // And they mean the defaults: the order of strings, and no matcher.
      var ordered = Patrun({ order: void 0, gex: null })
      ordered.add({ srv: 'user' }, 'SRV').add({ cmd: 'list' }, 'CMD')
      assert.equal(ordered.find({ cmd: 'list', srv: 'user' }), 'CMD')
      assert.equal(
        ordered.toTree(),
        Patrun().add({ srv: 'user' }, 'SRV').add({ cmd: 'list' }, 'CMD').toTree(),
      )
    })

    it('named-keys', async () => {
      // A matcher given keys works on those keys alone. At any other key,
      // its values are exact, in a pattern and in what is asked for.
      var pm = Patrun({ gex: ['path'], interval: ['size'] })
      pm.add({ path: '/public/*' }, 'PUBLIC')
        .add({ name: 'a*' }, 'NAME-TEXT')
        .add({ size: '>100' }, 'BIG')
        .add({ name: '>100' }, 'NAME-MORE')

      assert.equal(pm.find({ path: '/public/x' }), 'PUBLIC')
      assert.equal(pm.find({ name: 'ab' }), null)
      assert.equal(pm.find({ name: 'a*' }), 'NAME-TEXT')
      assert.equal(pm.find({ size: 200 }), 'BIG')
      assert.equal(pm.find({ name: 200 }), null)
      assert.equal(pm.find({ name: '>100' }), 'NAME-MORE')

      // An interval is asked for by any of its spellings at its keys, and
      // by its text at any other.
      assert.equal(pm.get({ size: '> 100' }), 'BIG')
      assert.equal(pm.get({ name: '> 100' }), null)
      assert.deepStrictEqual(datas(pm.list({ size: '(100,' })), [])
      assert.deepStrictEqual(datas(pm.list({ size: '>100' })), ['BIG'])
      assert.deepStrictEqual(datas(pm.listExact({ name: 'a*' })), ['NAME-TEXT'])
      assert.equal(pm.remove({ name: '> 100' }), false)
      assert.equal(pm.remove({ size: '> 100' }), true)

      assert.equal(
        pm.toString(),
        ['name=>100 -> <NAME-MORE>', 'name=a* -> <NAME-TEXT>', 'path~/public/* -> <PUBLIC>'].join('\n'),
      )

      // The array is read once.
      var keys = ['a']
      var later = Patrun({ gex: keys })
      keys.push('b')
      later.add({ b: 'x*' }, 'B')
      assert.equal(later.find({ b: 'xy' }), null)

      // An empty array is no key.
      assert.equal(Patrun({ gex: [] }).add({ a: 'x*' }, 'A').find({ a: 'xy' }), null)
      assert.equal(Patrun({ interval: [] }).add({ a: '>1' }, 'A').find({ a: 2 }), null)

      // The star is the star at every key.
      var star = Patrun({ gex: ['a'] }).add({ b: '*' }, 'B')
      assert.equal(star.find({ b: 'anything' }), 'B')
    })
  })

  describe('remove', function () {
    it('answers-and-prunes', async () => {
      var pm = Patrun({ gex: true, interval: true })
      var never = Patrun({ gex: true, interval: true })
      var empty = pm.toTree()

      ;[
        [{ a: 1 }, 'A'],
        [{ b: 1, c: 2 }, 'BC'],
        [{ a: 'x*' }, 'GLOB'],
        [{ a: '>5', b: '*' }, 'OVER'],
      ].forEach(function (entry) {
        never.add(entry[0], entry[1])
        pm.add(entry[0], entry[1])
      })

      ;[
        { a: 1, b: 2, c: 3 },
        { a: '*', d: 'x?' },
        { b: '[1,2]' },
        { aa: 1 },
        { '0': 1 },
        {},
      ].forEach(function (pattern) {
        var before = pm.toTree()
        pm.add(pattern, 'X')
        assert.notEqual(pm.toTree(), before)
        assert.equal(pm.remove(pattern), true, JSON.stringify(pattern))
        assert.equal(pm.toTree(), never.toTree(), JSON.stringify(pattern))
        assert.equal(pm.remove(pattern), false, JSON.stringify(pattern))
      })

      // Every pattern removed, in another order than added: the router is
      // as it was made.
      assert.equal(pm.remove({ a: '>5', b: '*' }), true)
      assert.equal(pm.remove({ a: 1 }), true)
      assert.equal(pm.remove({ c: 2, b: 1 }), true)
      assert.equal(pm.remove({ a: 'x*' }), true)
      assert.equal(pm.toTree(), empty)
      assert.equal(pm.toString(), '')
      assert.deepStrictEqual(pm.list(), [])
    })

    it('prunes-on-random-routers', async () => {
      // Over random routers, with globs, intervals, the star and key
      // orders, and patterns that share their paths: after patterns are
      // removed, the tree is that of a router that never had them, and
      // every answer is the same.
      var cases = 0
      for (var seed = 1; seed <= 400; seed++) {
        var below = rand(seed)
        var opts = OPTIONS[seed % OPTIONS.length]
        var pm = Patrun(opts)
        var held = new Map()
        var id = (pattern) =>
          JSON.stringify(
            Object.keys(pattern)
              .sort()
              .map((key) => [key, pattern[key]]),
          )

        for (var step = 0; step < 40; step++) {
          var pattern = randompattern(below, 3, VALUES)
          if (0 < below(3)) {
            pm.add(pattern, 'D' + step)
            held.set(id(pattern), [pattern, 'D' + step])
          } else {
            var was = pm.get(pattern)
            assert.equal(pm.remove(pattern), null !== was)
            assert.equal(pm.get(pattern), null)
            held.delete(id(pattern))
          }

          var never = Patrun(opts)
          pm.list().forEach((entry) => never.add(entry.pattern, entry.data))
          var where = ' seed ' + seed + ' step ' + step

          assert.equal(pm.toTree(), never.toTree(), 'tree' + where)
          assert.equal(pm.toString(), never.toString(), 'string' + where)

          var query = randompattern(below, 4, QUERY_VALUES)
          assert.deepStrictEqual(pm.matches(query), never.matches(query), 'matches' + where)
          assert.strictEqual(pm.find(query), never.find(query), 'find' + where)
          assert.strictEqual(pm.findExact(query), never.findExact(query), 'findExact' + where)
          cases++
        }
      }
      assert.equal(cases, 16000)
    })

    it('add-and-remove-cycles-leave-nothing', async () => {
      // The tree does not grow with add and remove: after each cycle it is
      // empty again.
      var pm = Patrun({ gex: true })
      for (var i = 0; i < 20000; i++) {
        var pattern = { k: 'v' + i, ['j' + (i % 7)]: 'x' + (i % 3) + '*' }
        pm.add(pattern, i)
        assert.equal(pm.remove(pattern), true)
      }
      assert.equal(pm.toTree(), '')
      assert.deepStrictEqual(pm.list(), [])
    })
  })

  describe('remove-cost', function () {
    // A remove takes as long as the pattern has pairs, however many exact
    // values its keys have: a node sets its reach from a count of its
    // branches, and not from the values of its key. Each bound here is
    // some twenty times what the removes take, and a remove that went
    // through the values of the key once would take some twenty times
    // the bound.
    var WIDE = 20000
    var BOUND = 3000

    function wide() {
      var pm = Patrun()
      for (var i = 0; i < WIDE; i++) {
        pm.add({ a: 'v' + i }, i)
      }
      return pm
    }

    function timed(work) {
      var start = process.hrtime.bigint()
      work()
      return Number(process.hrtime.bigint() - start) / 1e6
    }

    it('emptying-a-key-of-many-values', async () => {
      var pm = wide()

      var took = timed(() => {
        for (var i = 0; i < WIDE; i++) {
          assert.equal(pm.remove({ a: 'v' + i }), true)
        }
      })

      assert.equal(pm.list().length, 0)
      assert.equal(pm.toTree(), Patrun().toTree())
      assert.ok(took < BOUND, WIDE + ' removes took ' + took + ' ms')
    })

    it('the-one-pattern-that-reaches-furthest', async () => {
      // Each remove takes out the only branch that reaches two pairs, so
      // the key's reach falls back to one, which every other value has.
      var pm = wide()
      var before = pm.toTree()

      var took = timed(() => {
        for (var i = 0; i < 5000; i++) {
          pm.add({ a: 'v7', b: 'x' }, 'LONG')
          assert.equal(pm.find({ a: 'v7', b: 'x' }), 'LONG')
          assert.equal(pm.remove({ a: 'v7', b: 'x' }), true)
        }
      })

      assert.equal(pm.find({ a: 'v7', b: 'x' }), 7)
      assert.equal(pm.toTree(), before)
      assert.ok(took < BOUND, '5000 adds and removes took ' + took + ' ms')
    })
  })

  describe('long-patterns', function () {
    it('a-pattern-of-very-many-pairs', async () => {
      // What a node keeps of how far its branches reach takes no more
      // room than it has branches. Kept as one count for each number of
      // pairs up to its reach, the counts of this one pattern would be
      // five thousand million. No method but toTree goes a level deeper
      // for each pair, so none runs out of stack.
      var pairs = 100000
      var long = {}
      for (var i = 0; i < pairs; i++) {
        long['k' + i] = 'v'
      }

      var start = process.hrtime.bigint()

      var pm = Patrun().add({ k0: 'v' }, 'SHORT').add(long, 'LONG')

      assert.equal(pm.find(long), 'LONG')
      assert.equal(pm.findExact(long), 'LONG')
      assert.equal(pm.find({ k0: 'v', k1: 'x' }), 'SHORT')
      assert.equal(pm.get(long), 'LONG')
      assert.deepStrictEqual(pm.collect(long), ['SHORT', 'LONG'])
      assert.deepStrictEqual(pm.collectExact(long), ['LONG'])
      assert.deepStrictEqual(
        pm.matches(long).map((entry) => entry.data),
        ['LONG', 'SHORT'],
      )
      assert.deepStrictEqual(
        pm.list().map((entry) => Object.keys(entry.pattern).length),
        [1, pairs],
      )
      assert.equal(pm.listExact(long).length, 1)
      assert.equal(pm.toString().split('\n').length, 2)
      assert.equal(JSON.parse(JSON.stringify(pm)).length, 2)

      assert.equal(pm.remove(long), true)
      assert.equal(pm.remove(long), false)
      assert.equal(pm.toTree(), Patrun().add({ k0: 'v' }, 'SHORT').toTree())

      var took = Number(process.hrtime.bigint() - start) / 1e6
      assert.ok(took < 20000, 'a pattern of ' + pairs + ' pairs took ' + took + ' ms')
    })
  })

  describe('matches', function () {
    it('the-law-on-random-routers', async () => {
      // matches has the data of collect, ordered by number of pairs, most
      // first, and of patterns with as many pairs as collect orders them.
      // Its first entry is what find gives.
      var asked = 0
      var found = 0
      for (var seed = 1; seed <= 300; seed++) {
        var below = rand(seed)
        var opts = OPTIONS[seed % OPTIONS.length]
        var pm = Patrun(opts)

        for (var pi = 0; pi < 1 + below(20); pi++) {
          pm.add(randompattern(below, 3, VALUES), 'P' + pi)
        }

        for (var qi = 0; qi < 30; qi++) {
          var query = randompattern(below, 4, QUERY_VALUES)
          var where = ' seed ' + seed + ' ' + JSON.stringify(query)
          var entries = pm.matches(query)
          var collected = pm.collect(query)
          var data = datas(entries)

          assert.deepStrictEqual(data.slice().sort(), collected.slice().sort(), 'data' + where)
          assert.strictEqual(pm.find(query), 0 < entries.length ? entries[0].data : null, 'find' + where)

          for (var ei = 1; ei < entries.length; ei++) {
            var more = Object.keys(entries[ei - 1].pattern).length
            var less = Object.keys(entries[ei].pattern).length
            assert.ok(less <= more, 'pairs' + where)
            if (less === more) {
              assert.ok(
                collected.indexOf(entries[ei - 1].data) < collected.indexOf(entries[ei].data),
                'order' + where,
              )
            }
          }

          // Each entry is a pattern that holds its data.
          entries.forEach(function (entry) {
            assert.strictEqual(pm.get(entry.pattern), entry.data, 'get' + where)
          })

          asked++
          if (0 < entries.length) found++
        }
      }
      assert.equal(asked, 9000)
      assert.ok(found > 4000)
    })

    it('entries-are-fresh', async () => {
      var pm = Patrun({ gex: true }).add({ a: 1, b: 'x*' }, 'AB').add({}, 'R')
      var entries = pm.matches({ a: 1, b: 'xy' })
      assert.deepStrictEqual(entries, [
        { pattern: { a: 1, b: 'x*' }, data: 'AB' },
        { pattern: {}, data: 'R' },
      ])
      entries[0].pattern.a = 2
      entries[0].data = 'CHANGED'
      assert.deepStrictEqual(pm.matches({ a: 1, b: 'xy' })[0], {
        pattern: { a: 1, b: 'x*' },
        data: 'AB',
      })
      assert.notEqual(pm.matches({}), pm.matches({}))
    })
  })

  describe('text', function () {
    it('tostring-in-the-order-of-list', async () => {
      var pm = Patrun({ gex: true })
      ;['x', '*', 10, 9, 'b', 100, -1, 'x*', '?'].forEach((val) =>
        pm.add({ a: val }, String(val)),
      )
      pm.add({ a: 9, b: 10 }, '9-10').add({ a: 9, b: 9 }, '9-9')

      var lines = pm.toString().split('\n')
      assert.deepStrictEqual(
        lines,
        pm.list().map(
          (entry) =>
            Object.keys(entry.pattern)
              .map(
                (key) =>
                  key +
                  ('a' === key && /[*?]/.test(entry.pattern[key]) && '*' !== entry.pattern[key]
                    ? '~'
                    : '=') +
                  entry.pattern[key],
              )
              .join(', ') +
            ' -> <' +
            entry.data +
            '>',
        ),
      )
      assert.equal(lines[0], 'a=-1 -> <-1>')
      assert.equal(lines[1], 'a=9 -> <9>')
      assert.equal(lines[2], 'a=9, b=9 -> <9-9>')
      assert.equal(lines[3], 'a=9, b=10 -> <9-10>')
      assert.equal(lines[4], 'a=10 -> <10>')
      assert.equal(lines[lines.length - 1], 'a=* -> <*>')
    })

    it('the-default-formatter-never-throws', async () => {
      var bare = Object.create(null)
      var throwing = {
        toString() {
          throw new Error('no')
        },
      }
      var both = {
        toString() {
          throw new Error('no')
        },
        get [Symbol.toStringTag]() {
          throw new Error('no tag')
        },
      }
      var named = function named() {}
      var cases = [
        [bare, '<[object Object]>'],
        [Symbol('s'), '<Symbol(s)>'],
        [throwing, '<[object Object]>'],
        [both, '<object>'],
        [named, '<named>'],
        [{ n: 1 }, '<[object Object]>'],
        [[1, 2], '<1,2>'],
        [0, '<0>'],
        [false, '<false>'],
        ['', '<>'],
        [10n, '<10>'],
      ]

      cases.forEach(function (entry) {
        var pm = Patrun().add({ a: 1 }, entry[0])
        assert.equal(pm.toString(), 'a=1 -> ' + entry[1], String(entry[1]))
        assert.equal(pm.toTree(), '\na:\n 1 -> ' + entry[1], String(entry[1]))
        assert.equal(String(pm), 'a=1 -> ' + entry[1])
        assert.equal(`${pm}`, 'a=1 -> ' + entry[1])
        assert.equal(util.inspect(pm), 'a=1 -> ' + entry[1])
      })

      // A formatter of the caller's is called as it is.
      var pm = Patrun().add({ a: 1 }, bare)
      assert.equal(pm.toString(() => 'B'), 'a=1 -> B')
      assert.equal(pm.toTree(() => 'B'), '\na:\n 1 -> B')
    })

    it('totree-is-the-tree', async () => {
      var pm = Patrun({ gex: true })
        .add({}, 'R')
        .add({ a: 1 }, 'A')
        .add({ a: 'x*', b: 2 }, 'XB')
        .add({ b: '*' }, 'BS')
      assert.equal(
        pm.toTree(),
        [
          ' <R>',
          'a:',
          ' 1 -> <A>',
          ' x* ~>',
          '  b:',
          '   2 -> <XB>',
          ' |',
          '  b:',
          '   * -> <BS>',
        ].join('\n'),
      )
      assert.equal(
        pm.toTree((d) => d.toLowerCase()).split('\n')[2],
        ' 1 -> a',
      )
    })

    it('console-log-shows-the-patterns', async () => {
      var pm = Patrun().add({ a: 1 }, 'A').add({}, 'R')
      var inspect = Symbol.for('nodejs.util.inspect.custom')
      assert.equal(typeof pm[inspect], 'function')
      assert.equal(pm[inspect](), pm.toString())
      assert.equal(util.inspect(pm), ' -> <R>\na=1 -> <A>')
      assert.equal(util.format('%o', pm), ' -> <R>\na=1 -> <A>')

      // It is no own key that lists or spreads.
      assert.equal(Object.keys(pm).includes(inspect), false)
      assert.equal(inspect in { ...pm }, false)

      // Replacing toString does not change it.
      pm.toString = () => 'OTHER'
      assert.equal(util.inspect(pm), ' -> <R>\na=1 -> <A>')
    })
  })

  describe('json', function () {
    it('tojson-is-a-value', async () => {
      var pm = Patrun({ interval: true })
        .add({ a: 1 }, 'A')
        .add({ a: 1, b: '>2' }, { n: 1 })
        .add({}, [1, 2])
      var entries = pm.toJSON()
      assert.ok(Array.isArray(entries))
      assert.deepStrictEqual(entries, pm.list())

      // Written once, as entries, wherever the router is.
      var text = JSON.stringify({ r: pm, list: [pm] })
      var read = JSON.parse(text)
      assert.deepStrictEqual(read.r, JSON.parse(JSON.stringify(entries)))
      assert.deepStrictEqual(read.list[0], read.r)

      // And made again from them, with the same options.
      var again = Patrun({ interval: true })
      for (const e of read.r) again.add(e.pattern, e.data)
      assert.equal(again.toTree(), pm.toTree())
      assert.equal(JSON.stringify(again), JSON.stringify(pm))
      assert.equal(again.find({ a: 1, b: 3 }).n, 1)
    })
  })

  describe('the-router', function () {
    it('instanceof', async () => {
      var Made = Patrun.Patrun
      assert.equal(Made, Patrun)
      assert.equal(Patrun.default, Patrun)

      var routers = [Patrun(), new Patrun(), Made({ gex: true }), new Made()]
      routers.forEach(function (router) {
        assert.equal(router instanceof Patrun, true)
        assert.equal(router instanceof Made, true)
      })

      ;[{}, [], null, void 0, 1, 'x', Object.create(null), { ...Patrun() }].forEach(
        function (other) {
          assert.equal(other instanceof Patrun, false)
        },
      )

      // A router is an ordinary object.
      assert.equal(Object.getPrototypeOf(Patrun()), Object.prototype)
    })

    it('methods-taken-off-the-router', async () => {
      var pm = Patrun().add({ a: 1 }, 'A')
      var { find, findExact, collect, collectExact, matches, get, list, listExact, toString, toTree, toJSON, add, remove } = pm

      assert.equal(add({ b: 2 }, 'B'), pm)
      assert.equal(find({ a: 1 }), 'A')
      assert.equal(findExact({ b: 2 }), 'B')
      assert.deepStrictEqual(collect({ a: 1, b: 2 }), ['A', 'B'])
      assert.deepStrictEqual(collectExact({ a: 1 }), ['A'])
      assert.deepStrictEqual(datas(matches({ a: 1 })), ['A'])
      assert.equal(get({ a: 1 }), 'A')
      assert.deepStrictEqual(datas(list()), ['A', 'B'])
      assert.deepStrictEqual(datas(listExact({ a: '*' })), ['A'])
      assert.equal(toString(), 'a=1 -> <A>\nb=2 -> <B>')
      assert.equal(toTree(), pm.toTree())
      assert.deepStrictEqual(toJSON(), pm.list())
      assert.equal(remove({ a: 1 }), true)
      assert.equal(find({ a: 1 }), null)
    })

    it('replacing-a-method-changes-no-other', async () => {
      var pm = Patrun()
        .add({}, 'R')
        .add({ a: 1 }, 'A')
        .add({ a: 1, b: 2 }, 'AB')
      var query = { a: 1, b: 2 }
      var before = {
        findExact: pm.findExact(query),
        collect: pm.collect(query),
        collectExact: pm.collectExact(query),
        matches: pm.matches(query),
        get: pm.get(query),
        list: pm.list(),
        listExact: pm.listExact({ a: 1 }),
        toString: pm.toString(),
        toTree: pm.toTree(),
        toJSON: pm.toJSON(),
      }

      // Before, findExact, collect and collectExact called the router's
      // own find, so replacing it changed them.
      pm.find = () => 'REPLACED'
      pm.list = () => ['REPLACED']
      pm.toString = () => 'REPLACED'

      assert.equal(pm.findExact(query), before.findExact)
      assert.deepStrictEqual(pm.collect(query), before.collect)
      assert.deepStrictEqual(pm.collectExact(query), before.collectExact)
      assert.deepStrictEqual(pm.matches(query), before.matches)
      assert.equal(pm.get(query), before.get)
      assert.deepStrictEqual(pm.listExact({ a: 1 }), before.listExact)
      assert.equal(pm.toTree(), before.toTree)
      assert.deepStrictEqual(pm.toJSON(), before.toJSON)
      assert.equal(util.inspect(pm), before.toString)
      assert.equal(pm.remove({ a: 1 }), true)
      assert.equal(pm.findExact({ a: 1 }), null)
    })
  })
})
