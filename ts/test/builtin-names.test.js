/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */
'use strict'

// Keys and values that name members of Object.prototype, and query values
// of other types than string. Shared cases for both ports are in
// test/data/builtin-names.tsv; these need JavaScript.

const { describe, it } = require('node:test')
const assert = require('node:assert')
const { spawnSync } = require('node:child_process')

var Patrun = require('..')
var { Gex } = require('gex')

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

// The own properties of Object.prototype, of Object, and of each function on
// Object.prototype, as JSON.
var SNAPSHOT = `
  function snapshot() {
    var objs = { 'Object': Object, 'Object.prototype': Object.prototype }
    Object.getOwnPropertyNames(Object.prototype).forEach(function (n) {
      var d = Object.getOwnPropertyDescriptor(Object.prototype, n)
      if ('function' === typeof d.value) objs['Object.prototype.' + n] = d.value
    })
    var out = {}
    Object.keys(objs).forEach(function (k) {
      out[k] = Object.getOwnPropertyNames(objs[k]).sort().join(',')
    })
    return out
  }
`

describe('builtin-names', function () {
  it('add-leaves-builtins-alone', async () => {
    var res = isolated(
      SNAPSHOT +
        `
      var before = snapshot()
      var pm = Patrun({ gex: true, interval: true })
      var names = ['__proto__', 'constructor', 'prototype', 'toString',
        'valueOf', 'hasOwnProperty', '__defineGetter__', 'isPrototypeOf']
      pm.add({ a: '1' }, 'A')
      names.forEach(function (n, i) {
        pm.add({ a: n }, 'V' + i)
        pm.add({ a: n, b: '2' }, 'VB' + i)
        pm.add({ a: '1', b: n, c: n }, 'VBC' + i)
        var p = {}
        Object.defineProperty(p, n, { value: 'x*', enumerable: true })
        pm.add(p, 'K' + i)
        var q = { z: '1' }
        Object.defineProperty(q, n, { value: n, enumerable: true })
        pm.add(q, 'KZ' + i)
      })
      var other = Patrun()
      other.add({ x: '1' }, 'X')
      return {
        changed: JSON.stringify(snapshot()) !== JSON.stringify(before),
        plain: Object.keys({}).concat(
          ['d', 'k', 'v', 's', 'g', 'm', 'f', 'r'].filter(function (f) {
            return f in {}
          }),
        ),
        found: names.map(function (n) {
          return pm.find({ a: n })
        }),
        foundb: names.map(function (n) {
          return pm.find({ a: n, b: '2' })
        }),
        other: [other.find({ x: '1' }), other.find({ x: '2' }), other.find({})],
        others: names.map(function (n) {
          return other.find({ x: n })
        }),
      }
    `,
    )

    assert.equal(res.changed, false)
    assert.deepStrictEqual(res.plain, [])
    assert.deepStrictEqual(res.found, [
      'V0',
      'V1',
      'V2',
      'V3',
      'V4',
      'V5',
      'V6',
      'V7',
    ])
    assert.deepStrictEqual(res.foundb, [
      'VB0',
      'VB1',
      'VB2',
      'VB3',
      'VB4',
      'VB5',
      'VB6',
      'VB7',
    ])
    assert.deepStrictEqual(res.other, ['X', null, null])
    assert.deepStrictEqual(res.others, Array(8).fill(null))
  })

  it('values-are-not-shared-between-routers', async () => {
    var res = isolated(`
      var one = Patrun()
      one.add({ a: '1' }, 'ONE')
      one.add({ a: 'constructor' }, 'C')
      one.add({ a: 'toString', b: '1' }, 'T')
      var two = Patrun()
      two.add({ b: '1' }, 'TWO')
      two.add({ b: '2' }, 'TWO')
      return [
        two.find({ b: 'constructor' }),
        two.find({ b: 'toString' }),
        one.find({ a: 'constructor' }),
        one.find({ a: 'toString', b: '1' }),
      ]
    `)
    assert.deepStrictEqual(res, [null, null, 'C', 'T'])
  })

  it('list-and-json', async () => {
    var pm = Patrun()
    pm.add({ a: '__proto__' }, 'P')
    pm.add({ a: 'constructor' }, 'C')
    pm.add(JSON.parse('{"__proto__":"1","b":"2"}'), 'PB')

    // The key __proto__ sorts before a, so its pattern comes first.
    var list = pm.list()
    assert.deepStrictEqual(
      list.map((x) => [x.pattern, x.data]),
      [
        [JSON.parse('{"__proto__":"1","b":"2"}'), 'PB'],
        [{ a: '__proto__' }, 'P'],
        [{ a: 'constructor' }, 'C'],
      ],
    )

    // A match is a plain object, with __proto__ as an ordinary key.
    var match = list[0].pattern
    assert.equal(Object.getPrototypeOf(match), Object.prototype)
    assert.deepStrictEqual(Object.keys(match), ['__proto__', 'b'])

    assert.deepStrictEqual(
      pm.list(JSON.parse('{"__proto__":"1"}')).map((x) => x.data),
      ['PB'],
    )

    // The JSON of the router is its entries, and makes it again.
    var json = JSON.parse(JSON.stringify(pm))
    assert.deepStrictEqual(json, JSON.parse(JSON.stringify(list)))
    assert.deepStrictEqual(Object.keys(json[0].pattern), ['__proto__', 'b'])
    var copy = Patrun()
    json.forEach((entry) => copy.add(entry.pattern, entry.data))
    assert.deepStrictEqual(copy.list(), list)
    assert.equal(copy.toTree(), pm.toTree())

    // The tree's text shows every value.
    var tree = pm.toTree()
    assert.ok(tree.includes('__proto__ -> <P>'))
    assert.ok(tree.includes('constructor -> <C>'))
    assert.ok(pm.toString().includes('a=__proto__ -> <P>'))
  })

  it('query-keys-from-object-prototype', async () => {
    // A query has constructor, toString and so on only if it sets them,
    // as a key a pattern names must be set for a glob to match it.
    var pm = Patrun({ gex: true })
    pm.add({ toString: '*' }, 'T')
    pm.add({ constructor: '*', x: '1' }, 'CX')
    pm.add({ x: '1' }, 'X')

    assert.equal(pm.find({}), null)
    assert.equal(pm.find({ x: '1' }), 'X')
    assert.equal(pm.find({ toString: 'y' }), 'T')
    assert.equal(pm.find({ constructor: 'y', x: '1' }), 'CX')
    assert.equal(pm.findExact({ x: '1' }), 'X')
    assert.deepStrictEqual(pm.collect({ x: '1' }), ['X'])
    assert.deepStrictEqual(pm.collectExact({ x: '1' }), ['X'])

    // Nothing that an object inherits counts. An object that inherits
    // from anything but Object.prototype is not a map, and is no query.
    assert.equal(pm.find(Object.create({ toString: 'y' })), null)
    function Msg() {}
    Msg.prototype.toString = 'msg'
    assert.equal(pm.find(new Msg()), null)

    // A map with no prototype has no such members to begin with.
    var bare = Object.create(null)
    assert.equal(pm.find(bare), null)
    bare.toString = 'y'
    assert.equal(pm.find(bare), 'T')
  })

  it('query-keys-from-polluted-prototype', async () => {
    // If other code adds a key to Object.prototype, plain queries do not
    // gain it as a value.
    var res = isolated(`
      var pm = Patrun()
      pm.add({ zz: '1' }, 'Z')
      pm.add({ a: '1' }, 'A')
      Object.prototype.zz = '1'
      return [
        pm.find({}),
        pm.find({ a: '1' }),
        pm.find({ a: '1', zz: '1' }),
        pm.findExact({ a: '1' }),
        pm.collect({ a: '1' }),
        pm.list({ zz: '1' }).map(function (x) { return x.data }),
      ]
    `)
    assert.deepStrictEqual(res, [null, 'A', 'A', 'A', ['A'], ['Z']])
  })

  it('query-values-without-text', async () => {
    // A value that cannot become a string matches nothing, and nothing
    // throws.
    var untextable = [
      JSON.parse('{"toString":1}'),
      Object.create(null),
      Symbol('s'),
      {
        toString() {
          throw new Error('no')
        },
      },
    ]

    ;[{}, { gex: true }, { interval: true }].forEach(function (opts) {
      var pm = Patrun(opts)
      pm.add({ a: '1' }, 'A')
      pm.add({ a: '1*' }, 'AG')
      pm.add({ a: '<10' }, 'AI')
      pm.add({ b: '2' }, 'B')

      untextable.forEach(function (bad) {
        var what = JSON.stringify(opts) + ' ' + String(typeof bad)
        assert.equal(pm.find({ a: bad }), null, what)
        assert.equal(pm.find({ a: bad, b: '2' }), 'B', what)
        assert.equal(pm.findExact({ a: bad }), null, what)
        assert.deepStrictEqual(pm.collect({ a: bad }), [], what)
        assert.deepStrictEqual(pm.collectExact({ a: bad }), [], what)
        // As a pattern's value it is refused, and as a partial pattern's
        // too.
        assert.throws(() => pm.remove({ a: bad }), TypeError, what)
        assert.throws(() => pm.add({ a: bad }, 'X'), TypeError, what)
        assert.throws(() => pm.get({ a: bad }), TypeError, what)
        assert.throws(() => pm.list({ a: bad }), TypeError, what)
        assert.throws(() => pm.list({ a: [bad] }), TypeError, what)
        assert.throws(() => pm.listExact({ a: bad }), TypeError, what)
        assert.deepStrictEqual(pm.matches({ a: bad }), [], what)
      })

      assert.equal(pm.find({ a: '1' }), 'A')
    })
  })

  it('query-value-types', async () => {
    // Only a string, a finite number or a boolean can match, each in its
    // own type: a glob takes strings, an interval numbers, and the star any
    // of them. Any other value matches nothing, not even the glob *.
    // Before, any object or array matched any glob, and an array matched
    // the exact value it joins to.
    var pm = Patrun({ gex: true })
    pm.add({ role: 'file', path: '/public/*' }, 'PUBLIC')
    pm.add({ role: 'any', v: '*' }, 'ANY')
    pm.add({ role: 'num', n: '1?' }, 'NUM')
    pm.add({ role: 'flag', f: true }, 'FLAG')
    pm.add({ role: 'flag', f: 'true' }, 'FLAG-TEXT')
    pm.add({ cmd: 'sum' }, 'SUM')
    pm.add({ cmd: 'a,b' }, 'AB')
    pm.add({ cmd: 'null' }, 'NULL')

    var pi = Patrun({ interval: true })
    pi.add({ n: '<10' }, 'SMALL')

    assert.equal(pm.find({ role: 'file', path: '/public/a' }), 'PUBLIC')
    assert.equal(pm.find({ role: 'file', path: '/private/a' }), null)
    assert.equal(pm.find({ role: 'any', v: 'x' }), 'ANY')
    assert.equal(pm.find({ role: 'any', v: '' }), 'ANY')
    assert.equal(pm.find({ role: 'any', v: 0 }), 'ANY')
    assert.equal(pm.find({ role: 'any', v: false }), 'ANY')
    assert.equal(pm.find({ role: 'num', n: '12' }), 'NUM')
    assert.equal(pm.find({ role: 'num', n: 12 }), null)
    assert.equal(pm.find({ role: 'num', n: '123' }), null)
    assert.equal(pm.find({ role: 'flag', f: true }), 'FLAG')
    assert.equal(pm.find({ role: 'flag', f: 'true' }), 'FLAG-TEXT')
    assert.equal(pm.find({ cmd: 'sum' }), 'SUM')
    assert.equal(pi.find({ n: 5 }), 'SMALL')
    assert.equal(pi.find({ n: -0 }), 'SMALL')
    assert.equal(pi.find({ n: '5' }), null)
    assert.equal(pi.find({ n: true }), null)

    var others = [
      null,
      {},
      [],
      ['sum'],
      ['a', 'b'],
      ['/public/a'],
      ['/public/a', '/private/b'],
      { '/public/a': 1 },
      () => {},
      Symbol('s'),
      BigInt(5),
      NaN,
      Infinity,
      -Infinity,
      new Date(0),
      new String('/public/a'),
      new Number(5),
      JSON.parse('{"toString":1}'),
      Object.create(null),
    ]

    others.forEach(function (v, i) {
      var what = 'value ' + i
      assert.equal(pm.find({ role: 'file', path: v }), null, what)
      assert.equal(pm.find({ role: 'any', v }), null, what)
      assert.equal(pm.findExact({ role: 'any', v }), null, what)
      assert.deepStrictEqual(pm.collect({ role: 'any', v }), [], what)
      assert.deepStrictEqual(pm.collectExact({ role: 'any', v }), [], what)
      assert.equal(pm.find({ cmd: v }), null, what)
      assert.equal(pi.find({ n: v }), null, what)
    })
  })

  it('builtin-names-reference', async () => {
    // Compare with a search of every pattern, over many small random sets
    // whose keys and values name members of Object.prototype, and check
    // that Object.prototype is left as it was.
    var seed = 20261201
    function rnd() {
      seed = (seed + 0x6d2b79f5) | 0
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    function pick(list) {
      return list[Math.floor(rnd() * list.length)]
    }
    function define(o, k, v) {
      Object.defineProperty(o, k, {
        value: v,
        enumerable: true,
        writable: true,
        configurable: true,
      })
    }
    var names = ['a', '__proto__', 'constructor', 'toString', 'valueOf']
    function obj(max, vals) {
      var o = {}
      for (var n = Math.floor(rnd() * (max + 1)); 0 < n; n--) {
        define(o, pick(names), pick(vals))
      }
      return o
    }
    function id(o) {
      return Object.keys(o)
        .sort()
        .map((k) => k + '=' + o[k])
        .join(',')
    }
    var own = (o, k) =>
      Object.prototype.hasOwnProperty.call(o, k) ? o[k] : void 0

    var protoNames = Object.getOwnPropertyNames(Object.prototype).sort()

    ;[false, true].forEach(function (gex) {
      // How a pattern's value matches, in ranking order: 0 exactly, 1 as a
      // glob, 2 as the star, which is the same with or without gex.
      var kind = (fix) => ('*' === fix ? 2 : gex && /[*?]/.test(fix) ? 1 : 0)
      var isglob = (fix) => 1 === kind(fix)
      var matches = (fix, val) =>
        void 0 !== val &&
        (2 === kind(fix) ||
          (isglob(fix) ? null != Gex(fix).on(val) : fix === val))

      var vals = ['1', '__proto__', 'constructor', 'toString', '*']
      if (gex) vals = vals.concat(['_*', 'c*', '?'])

      for (var round = 0; round < 1500; round++) {
        var pm = Patrun(gex ? { gex: true } : {})
        var pats = []
        var globs = {}

        for (var n = 1 + Math.floor(rnd() * 6); 0 < n; n--) {
          var pat = obj(3, vals)
          var name = id(pat)
          if (pats.find((p) => p.name === name)) continue

          var rank = {}
          var path = ''
          Object.keys(pat)
            .sort()
            .forEach(function (k) {
              if (isglob(pat[k])) {
                var at = path + '|' + k
                var list = (globs[at] = globs[at] || [])
                if (!list.includes(pat[k])) list.push(pat[k])
                rank[k] = list.indexOf(pat[k])
              }
              path += ',' + k + '=' + pat[k]
            })

          pm.add(pat, name)
          pats.push({ name, pat, rank, keys: Object.keys(pat).sort() })
        }

        for (var q = 0; q < 6; q++) {
          var query = obj(4, ['1', '__proto__', 'constructor', 'toString'])

          var found = pats
            .filter((p) =>
              p.keys.every((k) => matches(p.pat[k], own(query, k))),
            )
            .sort(function (x, y) {
              if (x.keys.length !== y.keys.length) {
                return y.keys.length - x.keys.length
              }
              for (var i = 0; i < x.keys.length; i++) {
                var k = x.keys[i]
                if (k !== y.keys[i]) return k < y.keys[i] ? -1 : 1
                if (x.pat[k] === y.pat[k]) continue
                if (kind(x.pat[k]) !== kind(y.pat[k])) {
                  return kind(x.pat[k]) - kind(y.pat[k])
                }
                return x.rank[k] - y.rank[k]
              }
              return 0
            })

          var where = ' of ' + id(query) + ' in ' + JSON.stringify(pm.list())

          assert.equal(
            pm.find(query),
            found.length ? found[0].name : null,
            'find' + where,
          )

          var exact = found.find(
            (p) => p.keys.length === Object.keys(query).length,
          )
          assert.equal(
            pm.findExact(query),
            exact ? exact.name : null,
            'findexact' + where,
          )

          assert.deepStrictEqual(
            pm.collect(query).sort(),
            found.map((p) => p.name).sort(),
            'collect' + where,
          )
        }
      }
    })

    assert.deepStrictEqual(
      Object.getOwnPropertyNames(Object.prototype).sort(),
      protoNames,
    )
  })
})
