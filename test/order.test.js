/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */
'use strict'

// The order option: the keys that come first in a matcher's order of keys.
// Shared cases for both ports are in data/order.tsv, and the rows that the
// definition generates are in data/spec.tsv; these need JavaScript.

const { describe, it } = require('node:test')
const assert = require('node:assert')
const vm = require('node:vm')
const { spawnSync } = require('node:child_process')

var Patrun = require('..')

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

// The message of the TypeError that making a matcher throws.
function refusal(custom) {
  try {
    Patrun(custom)
  } catch (err) {
    assert.ok(err instanceof TypeError, 'a TypeError, not ' + err)
    return err.message
  }
  assert.fail('no error for ' + String(custom))
}

describe('order', function () {
  it('the-key-named-first-decides', async () => {
    // Two patterns with one pair each match the subject. With no order the
    // order of strings decides, and cmd comes before srv.
    var plain = Patrun()
    plain.add({ cmd: 'list' }, 'CMD').add({ srv: 'user' }, 'SRV')
    assert.equal(plain.find({ cmd: 'list', srv: 'user' }), 'CMD')

    var first = Patrun({ order: ['srv'] })
    first.add({ cmd: 'list' }, 'CMD').add({ srv: 'user' }, 'SRV')
    assert.equal(first.find({ cmd: 'list', srv: 'user' }), 'SRV')
    assert.deepStrictEqual(
      first.find({ cmd: 'list', srv: 'user' }, false, true),
      ['SRV', 'CMD'],
    )

    // More pairs still come first.
    first.add({ a: 1, cmd: 'list' }, 'A-CMD')
    assert.equal(first.find({ a: 1, cmd: 'list', srv: 'user' }), 'A-CMD')

    // And the narrower of two patterns, whatever the order says of its keys.
    var narrow = Patrun({ order: ['z'] })
    narrow.add({ z: 1 }, 'Z').add({ a: 1, z: 1 }, 'A-Z').add({ a: 1 }, 'A')
    assert.equal(narrow.find({ a: 1, z: 1 }), 'A-Z')
    assert.equal(narrow.find({ a: 1 }), 'A')
  })

  it('no-order', async () => {
    // No order, and an order that names no key, are the order of strings.
    var customs = [
      void 0,
      null,
      {},
      { order: void 0 },
      { order: null },
      { order: [] },
      { gex: true, order: [] },
    ]

    customs.forEach(function (custom) {
      var pm = Patrun(custom)
      pm.add({ cmd: 'list' }, 'CMD').add({ srv: 'user' }, 'SRV')
      assert.equal(pm.find({ cmd: 'list', srv: 'user' }), 'CMD')
      assert.equal(pm.top().k, 'cmd')
    })
  })

  it('order-refused', async () => {
    // The order is an array.
    var notarrays = [
      ['srv', 'a string'],
      [0, 'a number'],
      [1, 'a number'],
      [true, 'a boolean'],
      [false, 'a boolean'],
      [{}, 'an object'],
      [{ 0: 'srv', length: 1 }, 'an object'],
      [new Set(['srv']), 'an object'],
      [new Map(), 'an object'],
      [function () {}, 'a function'],
      [Symbol('srv'), 'a symbol'],
    ]
    notarrays.forEach(function (entry) {
      assert.equal(
        refusal({ order: entry[0] }),
        'patrun: the order option must be an array of keys, not ' + entry[1],
      )
    })

    // It names keys.
    var notkeys = [
      [[1], 'a number'],
      [['a', 1], 'a number'],
      [[true], 'a boolean'],
      [[null], 'null'],
      [[void 0], 'undefined'],
      [[['srv']], 'an array'],
      [[{}], 'an object'],
      [[function () {}], 'a function'],
      [[Symbol('srv')], 'a symbol'],
      [[''], 'the empty string'],
      [['a', ''], 'the empty string'],
      [new Array(2), 'undefined'],
      // A String object is not a string.
      [[new String('srv')], 'an object'],
    ]
    notkeys.forEach(function (entry) {
      assert.equal(
        refusal({ order: entry[0] }),
        'patrun: the order option must name keys, which are strings that' +
          ' are not empty, not ' +
          entry[1],
      )
    })

    // It names each key once.
    assert.equal(
      refusal({ order: ['a', 'a'] }),
      'patrun: the order option names the key "a" twice',
    )
    assert.equal(
      refusal({ order: ['srv', 'role', 'srv'] }),
      'patrun: the order option names the key "srv" twice',
    )
    assert.equal(
      refusal({ order: ['__proto__', '__proto__'] }),
      'patrun: the order option names the key "__proto__" twice',
    )
    assert.equal(
      refusal({ order: ['a"b', 'a"b'] }),
      'patrun: the order option names the key "a\\"b" twice',
    )

    // Keys that differ are not the same key, however alike.
    Patrun({ order: ['a', 'A', ' a', 'a ', '1', '01', 'é', 'é'] })
  })

  it('order-is-read-once', async () => {
    // The order is the one the matcher was made with. Changing the array
    // afterwards changes nothing.
    var order = ['srv']
    var pm = Patrun({ order: order })
    pm.add({ cmd: 'list' }, 'CMD')

    order[0] = 'cmd'
    order.push('a')
    order.length = 0

    pm.add({ srv: 'user' }, 'SRV').add({ a: 1 }, 'A')
    assert.equal(pm.find({ a: 1, cmd: 'list', srv: 'user' }), 'SRV')
    assert.deepStrictEqual(
      pm.find({ a: 1, cmd: 'list', srv: 'user' }, false, true),
      ['SRV', 'A', 'CMD'],
    )

    // Nor does changing the options.
    var custom = { order: ['srv'] }
    var pm1 = Patrun(custom)
    custom.order = ['cmd']
    pm1.add({ cmd: 'list' }, 'CMD').add({ srv: 'user' }, 'SRV')
    assert.equal(pm1.find({ cmd: 'list', srv: 'user' }), 'SRV')

    // The option and each key are read once, when the matcher is made.
    var reads = { order: 0, keys: 0 }
    var named = ['srv', 'role']
    var counted = new Proxy(named, {
      get: function (target, name) {
        if ('0' === name || '1' === name) reads.keys++
        return target[name]
      },
    })
    var pm2 = Patrun({
      get order() {
        reads.order++
        return counted
      },
    })
    pm2
      .add({ cmd: 'list' }, 'CMD')
      .add({ role: 'r' }, 'ROLE')
      .add({ srv: 'user' }, 'SRV')
    pm2.find({ cmd: 'list', role: 'r', srv: 'user' })
    pm2.remove({ cmd: 'list' })
    pm2.list()
    assert.deepStrictEqual(reads, { order: 1, keys: 2 })
    assert.equal(pm2.find({ cmd: 'list', role: 'r', srv: 'user' }), 'SRV')
  })

  it('order-from-another-realm', async () => {
    // An array made in another realm is an array.
    var order = vm.runInNewContext('["srv", "role"]')
    assert.ok(!(order instanceof Array))

    var pm = Patrun({ order: order })
    pm.add({ cmd: 'list' }, 'CMD')
      .add({ role: 'r' }, 'ROLE')
      .add({ srv: 'user' }, 'SRV')
    assert.deepStrictEqual(
      pm.find({ cmd: 'list', role: 'r', srv: 'user' }, false, true),
      ['SRV', 'ROLE', 'CMD'],
    )

    // And so is one of a class that extends Array.
    class Keys extends Array {}
    var keys = Keys.from(['srv'])
    var pm1 = Patrun({ order: keys })
    pm1.add({ cmd: 'list' }, 'CMD').add({ srv: 'user' }, 'SRV')
    assert.equal(pm1.find({ cmd: 'list', srv: 'user' }), 'SRV')
  })

  it('order-and-the-tree', async () => {
    // The order is the order in which the keys of a pattern are laid out
    // in the tree, so everything that shows the tree shows it.
    var pm = Patrun({ order: ['srv', 'role'] })
    pm.add({ cmd: 'list' }, 'CMD')
      .add({ srv: 'user' }, 'SRV')
      .add({ cmd: 'x', srv: 'user', role: 'r' }, 'ALL')
      .add({ a: 1, role: 'r' }, 'AR')

    assert.equal(pm.top().k, 'srv')
    assert.equal(pm.top().s.k, 'role')
    assert.equal(pm.top().s.s.k, 'cmd')

    assert.equal(
      pm.toString(),
      [
        'srv=user -> <SRV>',
        'srv=user, role=r, cmd=x -> <ALL>',
        'role=r, a=1 -> <AR>',
        'cmd=list -> <CMD>',
      ].join('\n'),
    )

    assert.deepStrictEqual(JSON.parse(pm.toJSON()), {
      k: 'srv',
      v: {
        user: {
          d: 'SRV',
          k: 'role',
          v: { r: { k: 'cmd', v: { x: { d: 'ALL' } } } },
        },
      },
      s: {
        k: 'role',
        v: { r: { k: 'a', v: { 1: { d: 'AR' } } } },
        s: { k: 'cmd', v: { list: { d: 'CMD' } } },
      },
    })

    // list gives the patterns in that order, each with its keys in it.
    assert.deepStrictEqual(
      pm.list().map(function (found) {
        return [Object.keys(found.match), found.data]
      }),
      [
        [['srv'], 'SRV'],
        [['srv', 'role', 'cmd'], 'ALL'],
        [['role', 'a'], 'AR'],
        [['cmd'], 'CMD'],
      ],
    )

    // The same patterns with no order.
    var plain = Patrun()
    plain
      .add({ cmd: 'list' }, 'CMD')
      .add({ srv: 'user' }, 'SRV')
      .add({ cmd: 'x', srv: 'user', role: 'r' }, 'ALL')
      .add({ a: 1, role: 'r' }, 'AR')
    assert.equal(
      plain.toString(),
      [
        'a=1, role=r -> <AR>',
        'cmd=list -> <CMD>',
        'cmd=x, role=r, srv=user -> <ALL>',
        'srv=user -> <SRV>',
      ].join('\n'),
    )
  })

  it('every-order-of-adding', async () => {
    // The tree depends on the patterns and the order of keys, and not on
    // the order in which the patterns were added, or their keys written.
    var patterns = [
      [{ srv: 'user' }, 'P0'],
      [{ cmd: 'list' }, 'P1'],
      [{ cmd: 'list', srv: 'user' }, 'P2'],
      [{ srv: 'user', cmd: '*' }, 'P3'],
      [{ srv: '*', cmd: 'list' }, 'P4'],
      [{ role: 'r', a: 1 }, 'P5'],
      [{ a: 1, srv: 'user', role: 'r' }, 'P6'],
      [{}, 'P7'],
      [{ z: 1, role: '*', srv: 'user' }, 'P8'],
    ]

    var seed = 20261202
    function below(n) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      return (seed >>> 8) % n
    }
    function shuffled(list) {
      var out = list.slice()
      for (var i = out.length - 1; 0 < i; i--) {
        var j = below(i + 1)
        var swap = out[i]
        out[i] = out[j]
        out[j] = swap
      }
      return out
    }

    var orders = [[], ['srv'], ['role', 'srv'], ['z', 'cmd', 'a']]

    orders.forEach(function (order) {
      var trees = []
      for (var run = 0; run < 20; run++) {
        var pm = Patrun({ order: order })
        shuffled(patterns).forEach(function (entry) {
          // The keys of the pattern, written in another order.
          var pat = {}
          shuffled(Object.keys(entry[0])).forEach(function (key) {
            pat[key] = entry[0][key]
          })
          pm.add(pat, entry[1])
        })
        trees.push([
          JSON.parse(pm.toJSON()),
          pm.toString(),
          pm.toString(true),
          pm.list(),
        ])
      }
      trees.forEach(function (tree) {
        assert.deepStrictEqual(tree, trees[0])
      })
    })
  })

  it('order-with-matchers', async () => {
    // The order of keys is the same with gex and intervals on. At one key,
    // an exact value still comes before a glob or an interval, and those
    // before the star.
    var pm = Patrun({ gex: true, interval: true, order: ['srv', 'n'] })
    pm.add({ cmd: 'li*' }, 'CMD-GLOB')
      .add({ srv: 'us*' }, 'SRV-GLOB')
      .add({ n: '>10' }, 'N-OVER')
      .add({ srv: 'user' }, 'SRV')
      .add({ srv: '*' }, 'SRV-STAR')

    assert.deepStrictEqual(
      pm.find({ cmd: 'list', n: 11, srv: 'user' }, false, true),
      ['SRV', 'SRV-GLOB', 'SRV-STAR', 'N-OVER', 'CMD-GLOB'],
    )
    assert.equal(pm.find({ cmd: 'list', n: 11, srv: 'user' }), 'SRV')
    assert.equal(pm.find({ cmd: 'list', n: 11, srv: 'usher' }), 'SRV-GLOB')
    assert.equal(pm.find({ cmd: 'list', n: 11, srv: 'x' }), 'SRV-STAR')
    assert.equal(pm.find({ cmd: 'list', n: 11 }), 'N-OVER')
    assert.equal(pm.find({ cmd: 'list', n: 9 }), 'CMD-GLOB')

    // With no order: cmd, then n, then srv.
    var plain = Patrun({ gex: true, interval: true })
    plain
      .add({ cmd: 'li*' }, 'CMD-GLOB')
      .add({ srv: 'us*' }, 'SRV-GLOB')
      .add({ n: '>10' }, 'N-OVER')
      .add({ srv: 'user' }, 'SRV')
      .add({ srv: '*' }, 'SRV-STAR')
    assert.deepStrictEqual(
      plain.find({ cmd: 'list', n: 11, srv: 'user' }, false, true),
      ['CMD-GLOB', 'N-OVER', 'SRV', 'SRV-GLOB', 'SRV-STAR'],
    )

    // Removing a pattern with a matcher finds it by its keys in any order.
    pm.add({ cmd: 'li*', srv: 'us*' }, 'BOTH')
    assert.equal(pm.find({ cmd: 'list', srv: 'user' }), 'BOTH')
    pm.remove({ srv: 'us*', cmd: 'li*' })
    assert.equal(pm.find({ cmd: 'list', srv: 'user' }), 'SRV')
  })

  it('order-with-customizer', async () => {
    // A customizer that is a function can have the options as members.
    function custom(pat, data) {
      return function (subject, found) {
        return '<' + found + '>'
      }
    }
    custom.order = ['srv']

    var pm = Patrun(custom)
    pm.add({ cmd: 'list' }, 'CMD').add({ srv: 'user' }, 'SRV')
    assert.equal(pm.find({ cmd: 'list', srv: 'user' }), '<SRV>')

    // A customizer may change the pattern it is given. The keys it adds
    // take their places in the matcher's order.
    function tagging(pat) {
      pat.srv = 'user'
    }
    tagging.order = ['srv']

    var pm1 = Patrun(tagging)
    pm1.add({ cmd: 'list' }, 'CMD').add({ a: 1 }, 'A')
    assert.equal(pm1.top().k, 'srv')
    assert.deepStrictEqual(
      pm1.list().map(function (found) {
        return Object.keys(found.match)
      }),
      [
        ['srv', 'a'],
        ['srv', 'cmd'],
      ],
    )
    assert.equal(pm1.find({ a: 1, cmd: 'list', srv: 'user' }), 'A')
    assert.equal(pm1.find({ a: 1, cmd: 'list' }), null)

    // A customizer can refuse to remove a pattern, whatever the order.
    function keeping() {
      return {
        remove: function () {
          return false
        },
      }
    }
    keeping.order = ['srv']
    var pm2 = Patrun(keeping)
    pm2.add({ cmd: 'list', srv: 'user' }, 'KEPT')
    pm2.remove({ srv: 'user', cmd: 'list' })
    assert.equal(pm2.find({ cmd: 'list', srv: 'user' }), 'KEPT')
  })

  it('order-and-object-prototype', async () => {
    // The order is a member of the options, and never one that other code
    // added to Object.prototype. Keys that are named have their places in
    // a map with no prototype, so the names of members of Object.prototype
    // are keys like any other, named or not.
    var answers = isolated(`
      function run(custom) {
        var pm = Patrun(custom)
        pm.add({ cmd: 'list' }, 'CMD').add({ srv: 'user' }, 'SRV')
          .add({ constructor: 'c' }, 'C').add({ toString: 't' }, 'T')
          .add({ __proto__: null, ['__proto__']: 'p' }, 'P')
        var subject = { cmd: 'list', srv: 'user', constructor: 'c', toString: 't' }
        Object.defineProperty(subject, '__proto__', { value: 'p', enumerable: true })
        return [pm.top().k, pm.find(subject), pm.find(subject, false, true)]
      }
      var customs = [
        void 0, {}, { gex: true },
        { order: ['srv'] },
        { order: ['toString', '__proto__'] },
        { order: ['hasOwnProperty', 'srv'] },
      ]
      var clean = customs.map(run)
      Object.prototype.order = ['srv']
      Object.prototype.srv = 0
      Object.prototype.cmd = 1
      Object.prototype[0] = 'cmd'
      Object.prototype.length = 1
      var polluted = customs.map(run)
      return [clean, polluted]
    `)

    assert.deepStrictEqual(answers[1], answers[0])
    assert.deepStrictEqual(answers[0], [
      ['__proto__', 'P', ['P', 'CMD', 'C', 'SRV', 'T']],
      ['__proto__', 'P', ['P', 'CMD', 'C', 'SRV', 'T']],
      ['__proto__', 'P', ['P', 'CMD', 'C', 'SRV', 'T']],
      ['srv', 'SRV', ['SRV', 'P', 'CMD', 'C', 'T']],
      ['toString', 'T', ['T', 'P', 'CMD', 'C', 'SRV']],
      ['srv', 'SRV', ['SRV', 'P', 'CMD', 'C', 'T']],
    ])
  })

  it('order-against-a-model', async () => {
    // A matcher with an order answers as a plain model of the rule does:
    // more pairs first, then the keys in the matcher's order, then an
    // exact value before the star. Keys and orders are drawn at random,
    // among them keys outside the Basic Multilingual Plane, which sort by
    // code point, and names of members of Object.prototype.
    var seed = 20261202
    function below(n) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      return (seed >>> 8) % n
    }
    function pick(list) {
      return list[below(list.length)]
    }
    function some(list, n) {
      var out = []
      for (var i = 0; i < n; i++) {
        var item = pick(list)
        if (!out.includes(item)) out.push(item)
      }
      return out
    }

    var keys = [
      'a',
      'b',
      'srv',
      'cmd',
      'constructor',
      '__proto__',
      'é',
      '\u{1F600}',
      '�',
      'Z',
      '10',
      '9',
    ]
    var values = ['1', '2', 'x']

    // By code point, as the matcher orders keys that are not named.
    function codecmp(a, b) {
      var ca = Array.from(a)
      var cb = Array.from(b)
      for (var i = 0; i < ca.length && i < cb.length; i++) {
        var d = ca[i].codePointAt(0) - cb[i].codePointAt(0)
        if (0 !== d) return d
      }
      return ca.length - cb.length
    }

    function model(order) {
      function keycmp(a, b) {
        var pa = order.indexOf(a)
        var pb = order.indexOf(b)
        if (-1 !== pa || -1 !== pb) {
          return -1 === pa ? 1 : -1 === pb ? -1 : pa - pb
        }
        return codecmp(a, b)
      }
      // The pairs of a pattern in the order of its keys.
      function pairs(pat) {
        return Object.keys(pat)
          .sort(keycmp)
          .map(function (key) {
            return [key, pat[key]]
          })
      }
      // Pair by pair: the key, then exact before the star. A pattern
      // whose pairs begin another's comes first.
      function rankcmp(p, q) {
        for (var i = 0; i < p.length && i < q.length; i++) {
          var d = keycmp(p[i][0], q[i][0])
          if (0 !== d) return d
          d = ('*' === p[i][1] ? 1 : 0) - ('*' === q[i][1] ? 1 : 0)
          if (0 !== d) return d
          // Two patterns that match one subject have the same exact value.
        }
        return p.length - q.length
      }
      function matches(p, subject) {
        return p.every(function (pair) {
          return (
            Object.prototype.hasOwnProperty.call(subject, pair[0]) &&
            ('*' === pair[1] || pair[1] === subject[pair[0]])
          )
        })
      }
      return {
        collect: function (entries, subject) {
          return entries
            .map(function (entry) {
              return [pairs(entry[0]), entry[1]]
            })
            .filter(function (entry) {
              return matches(entry[0], subject)
            })
            .sort(function (a, b) {
              return rankcmp(a[0], b[0])
            })
        },
        find: function (entries, subject) {
          var found = this.collect(entries, subject).sort(function (a, b) {
            return b[0].length - a[0].length || rankcmp(a[0], b[0])
          })
          return 0 < found.length ? found[0][1] : null
        },
      }
    }

    var checked = 0
    var decided = 0

    for (var run = 0; run < 300; run++) {
      var base = Object.create(null)
      some(keys, 3 + below(5)).forEach(function (key) {
        base[key] = pick(values)
      })
      var basekeys = Object.keys(base)

      // The order names some of the keys that the patterns have, and at
      // times a key that none has.
      var order = some(basekeys, below(4)).concat(some(keys, below(2)))
      order = order.filter(function (key, i) {
        return i === order.indexOf(key)
      })

      // Most patterns of a run have as many pairs, so that the order of
      // their keys is what decides between them.
      var width = 1 + below(3)
      var count = 3 + below(8)

      var entries = []
      var seen = new Set()
      for (var n = 0; n < count; n++) {
        var pat = Object.create(null)
        some(basekeys, 0 === below(4) ? 1 + below(3) : width).forEach(
          function (key) {
            pat[key] = 0 === below(3) ? '*' : base[key]
          },
        )
        var id = JSON.stringify(
          Object.keys(pat)
            .sort()
            .map(function (key) {
              return [key, pat[key]]
            }),
        )
        if (!seen.has(id)) {
          seen.add(id)
          entries.push([pat, 'P' + entries.length])
        }
      }

      var pm = Patrun({ order: order })
      var plain = Patrun()
      entries.forEach(function (entry) {
        pm.add(entry[0], entry[1])
        plain.add(entry[0], entry[1])
      })

      var rule = model(order)

      for (var s = 0; s < 6; s++) {
        // The base, which every pattern matches, at times without some
        // of its pairs or with another value.
        var whole = 0 === below(2)
        var subject = Object.create(null)
        basekeys.forEach(function (key) {
          if (whole || 0 !== below(4)) {
            subject[key] = !whole && 0 === below(6) ? pick(values) : base[key]
          }
        })

        var want = rule.find(entries, subject)
        assert.equal(pm.find(subject), want)
        assert.deepStrictEqual(
          pm.find(subject, false, true),
          rule.collect(entries, subject).map(function (entry) {
            return entry[1]
          }),
        )
        checked++
        if (plain.find(subject) !== want) decided++
      }
    }

    // The order decided a good share of the answers.
    assert.equal(checked, 1800)
    assert.ok(250 < decided, 'the order decided ' + decided + ' answers')
  })
})
