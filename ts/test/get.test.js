/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */
'use strict'

// get: the data held at exactly a pattern. And what list costs: it looks
// one value up, follows the skip trail in a loop, and compiles nothing.
// Shared cases for both ports are in test/data/get.tsv, and the rows that the
// definition generates are in test/data/spec.tsv; these need JavaScript.

const { describe, it } = require('node:test')
const assert = require('node:assert')

var Patrun = require('..')

describe('get', function () {
  it('exactly-the-pattern', async () => {
    var pm = Patrun()
      .add({}, 'ROOT')
      .add({ a: 1 }, 'A')
      .add({ a: 1, b: 2 }, 'AB')
      .add({ b: 2 }, 'B')
      .add({ c: true, d: 1.5 }, 'CD')

    assert.equal(pm.get({}), 'ROOT')
    assert.equal(pm.get({ a: 1 }), 'A')
    assert.equal(pm.get({ a: 1, b: 2 }), 'AB')
    assert.equal(pm.get({ b: 2, a: 1 }), 'AB')
    assert.equal(pm.get({ b: 2 }), 'B')

    // A value keeps its type: a number or a boolean is not the text it
    // converts to. Numbers are equal as numbers.
    assert.equal(pm.get({ a: '1' }), null)
    assert.equal(pm.get({ c: 'true', d: '1.5' }), null)
    assert.equal(pm.get({ c: true, d: '1.5' }), null)
    assert.equal(pm.get({ c: true, d: 1.5 }), 'CD')
    assert.equal(pm.get({ c: true, d: 15e-1 }), 'CD')
    assert.equal(pm.get({ a: 1.0 }), 'A')

    // NaN and the infinities are no values, and are refused.
    assert.throws(() => pm.get({ a: NaN }), /the key "a" .* not NaN/)
    assert.throws(() => pm.get({ a: Infinity }), /the key "a" .* not Infinity/)
    assert.throws(() => pm.get({ a: -Infinity }), /the key "a" .* not -Infinity/)

    // A key with no value is refused, as add refuses it. It was left out
    // before.
    assert.throws(() => pm.get({ a: 1, b: null }), TypeError)
    assert.throws(() => pm.get({ a: 1, b: void 0 }), TypeError)
    assert.throws(() => pm.get({ a: null }), /the key "a" .* not null/)

    // Not a pattern with fewer pairs, more pairs, or another value, which
    // find would settle for.
    assert.equal(pm.find({ a: 1, z: 9 }), 'A')
    assert.equal(pm.get({ a: 1, z: 9 }), null)
    assert.equal(pm.get({ a: 2 }), null)
    assert.equal(pm.get({ b: 2, c: true }), null)
    assert.equal(pm.get({ c: true }), null)
    assert.equal(pm.get({ z: 1 }), null)

    // An empty router holds nothing, not even at the empty pattern.
    assert.equal(Patrun().get({}), null)
    assert.equal(Patrun().get({ a: 1 }), null)
  })

  it('star-and-glob-as-themselves', async () => {
    var pm = Patrun({ gex: true })
      .add({ a: '*' }, 'STAR')
      .add({ a: 'x*' }, 'GLOB')
      .add({ a: 'x?' }, 'ONE')
      .add({ a: 'x**' }, 'ESCAPED')
      .add({ a: 'xy' }, 'XY')

    // find answers for a query, and get for a pattern.
    assert.equal(pm.find({ a: 'xy' }), 'XY')
    assert.equal(pm.find({ a: 'xz' }), 'ONE')
    assert.equal(pm.find({ a: 'x*' }), 'ESCAPED')

    assert.equal(pm.get({ a: 'xy' }), 'XY')
    assert.equal(pm.get({ a: 'xz' }), null)
    assert.equal(pm.get({ a: '*' }), 'STAR')
    assert.equal(pm.get({ a: 'x*' }), 'GLOB')
    assert.equal(pm.get({ a: 'x?' }), 'ONE')
    assert.equal(pm.get({ a: 'x**' }), 'ESCAPED')
    assert.equal(pm.get({ a: 'y*' }), null)
    assert.equal(pm.get({ a: '**' }), null)

    // Without gex, a value with a * in it is an exact value, and the star
    // alone is still the star.
    var plain = Patrun().add({ a: '*' }, 'STAR').add({ a: 'x*' }, 'TEXT')
    assert.equal(plain.get({ a: '*' }), 'STAR')
    assert.equal(plain.get({ a: 'x*' }), 'TEXT')
    assert.equal(plain.get({ a: 'xy' }), null)
  })

  it('an-interval-by-any-spelling', async () => {
    var pm = Patrun({ interval: true })
      .add({ n: '[1,5]' }, 'ONE-TO-FIVE')
      .add({ n: '>10' }, 'OVER-TEN')
      .add({ n: 3 }, 'THREE')

    assert.equal(pm.get({ n: '[1,5]' }), 'ONE-TO-FIVE')
    assert.equal(pm.get({ n: '>=1&<=5' }), 'ONE-TO-FIVE')
    assert.equal(pm.get({ n: '1..5' }), 'ONE-TO-FIVE')
    assert.equal(pm.get({ n: '> 10' }), 'OVER-TEN')
    assert.equal(pm.get({ n: 3 }), 'THREE')

    // A number that the interval takes is not the interval, and the
    // string of a number is not the number.
    assert.equal(pm.get({ n: 2 }), null)
    assert.equal(pm.get({ n: '3' }), null)
    assert.equal(pm.get({ n: '[1,6]' }), null)
    assert.equal(pm.get({ n: '>=10' }), null)
  })

  it('the-data-as-it-was-added', async () => {
    // Every value but null and undefined is data.
    var data = Patrun()
    var obj = { x: 1 }
    data
      .add({ a: 0 }, 0)
      .add({ a: 1 }, false)
      .add({ a: 2 }, '')
      .add({ a: 3 }, obj)

    assert.strictEqual(data.get({ a: 0 }), 0)
    assert.strictEqual(data.get({ a: 1 }), false)
    assert.strictEqual(data.get({ a: 2 }), '')
    assert.strictEqual(data.get({ a: 3 }), obj)

    // A pattern that was removed holds nothing. The patterns that add
    // pairs to it still do. An add with no data is refused, and changes
    // nothing.
    var gone = Patrun()
      .add({ a: 1 }, 'A')
      .add({ a: 1, b: 2 }, 'AB')
      .add({ c: 1 }, 'C')
    gone.remove({ a: 1 })
    assert.throws(() => gone.add({ c: 1 }, null), /use remove/)

    assert.strictEqual(gone.get({ a: 1 }), null)
    assert.strictEqual(gone.get({ c: 1 }), 'C')
    assert.equal(gone.get({ a: 1, b: 2 }), 'AB')
  })

  it('what-is-no-pattern-is-refused', async () => {
    var pm = Patrun({ gex: true }).add({}, 'ROOT').add({ a: 1 }, 'A')

    function Made() {
      this.a = 1
    }

    ;[
      null,
      void 0,
      'a',
      1,
      true,
      ['a'],
      function () {},
      new Made(),
      { '': 1 },
      { a: 1, '': 1 },
      { a: ['1'] },
      { a: { b: 1 } },
      { a: 1, b: function () {} },
      { a: Symbol('a') },
      { a: 1n },
      { a: null },
      { a: 1, b: void 0 },
      { [Symbol('s')]: 1 },
    ].forEach(function (not) {
      // get refuses what add and remove refuse, with an error that names
      // it. It gave null before.
      assert.throws(() => pm.get(not), /^TypeError: patrun: get: /)
      assert.throws(() => pm.remove(not), /^TypeError: patrun: remove: /)
      assert.throws(() => pm.add(not, 'X'), /^TypeError: patrun: add: /)
    })

    assert.deepStrictEqual(
      pm.list().map((entry) => entry.data),
      ['ROOT', 'A'],
    )
  })

  it('names-that-objects-inherit', async () => {
    var pm = Patrun({ gex: true })
    var proto = JSON.parse('{"__proto__":"x"}')
    var value = JSON.parse('{"a":"__proto__"}')

    pm.add(proto, 'PROTO-KEY')
      .add(value, 'PROTO-VALUE')
      .add({ constructor: 'toString' }, 'NAMES')

    assert.equal(pm.get(proto), 'PROTO-KEY')
    assert.equal(pm.get(value), 'PROTO-VALUE')
    assert.equal(pm.get({ constructor: 'toString' }), 'NAMES')

    // An object has these members only by inheriting them.
    assert.equal(pm.get({}), null)
    assert.equal(pm.get({ a: 'constructor' }), null)
    assert.equal(pm.get({ toString: 'x' }), null)
    assert.equal(Object.keys(Object.prototype).length, 0)
  })

  it('with-a-key-order', async () => {
    var pm = Patrun({ order: ['srv'], gex: true })
      .add({ cmd: 'list', srv: 'user' }, 'BOTH')
      .add({ srv: 'user' }, 'SRV')
      .add({ cmd: 'l*' }, 'CMD')

    assert.equal(pm.get({ srv: 'user', cmd: 'list' }), 'BOTH')
    assert.equal(pm.get({ cmd: 'list', srv: 'user' }), 'BOTH')
    assert.equal(pm.get({ srv: 'user' }), 'SRV')
    assert.equal(pm.get({ cmd: 'l*' }), 'CMD')
    assert.equal(pm.get({ cmd: 'list' }), null)
  })

  it('agrees-with-an-exact-listing', async () => {
    // For a pattern with no star, list with exact gives that pattern alone.
    var pm = Patrun({ gex: true, interval: true })
    var pats = [
      {},
      { a: 1 },
      { a: 2 },
      { a: 'x*' },
      { a: '*' },
      { a: 1, b: '[1,5]' },
      { a: 1, b: 2 },
      { b: 2 },
      { b: '*', c: 'y?' },
    ]

    pats.forEach((pat, i) => pm.add(pat, 'D' + i))
    pm.remove({ a: 2 })

    pats
      .concat([{ a: 3 }, { c: 1 }, { a: 1, c: 1 }, { a: 'x' }, { b: 3 }])
      .forEach(function (pat) {
        var stars = Object.keys(pat).filter((key) => '*' === pat[key])
        var listed = pm
          .listExact(pat)
          .filter((entry) => stars.every((key) => '*' === entry.pattern[key]))

        assert.ok(listed.length <= 1)
        assert.strictEqual(
          pm.get(pat),
          listed.length ? listed[0].data : null,
          JSON.stringify(pat),
        )
      })
  })
})

describe('list-cost', function () {
  // The length of the longest array that is sorted while fn runs.
  function sorted(fn) {
    var sort = Array.prototype.sort
    var longest = 0

    Array.prototype.sort = function () {
      if (longest < this.length) longest = this.length
      return sort.apply(this, arguments)
    }

    try {
      fn()
    } finally {
      Array.prototype.sort = sort
    }

    return longest
  }

  // How many times the keys of an object are taken while fn runs: once
  // for the partial pattern, and once for each node that a listing goes
  // through every value of.
  function keyed(fn) {
    var keys = Object.keys
    var count = 0

    Object.keys = function (obj) {
      count++
      return keys(obj)
    }

    try {
      fn()
    } finally {
      Object.keys = keys
    }

    return count
  }

  it('one-value-is-looked-up', async () => {
    // Five kinds, each with a hundred topics.
    var pm = Patrun({ gex: true, interval: true })

    for (var i = 0; i < 500; i++) {
      pm.add({ topic: 't' + i, kind: 'k' + (i % 5) }, 'T' + i)
    }
    pm.add({ topic: 't*', kind: 'k1' }, 'GLOB')
    pm.add({ topic: '*', kind: 'k1' }, 'STAR')
    pm.add({ topic: '[1,5]', kind: 'k1' }, 'INTERVAL')

    // The values of a key are sorted only to list more than one of them.
    // A value that is asked for is looked up: an exact value, a glob, and
    // an interval by another spelling.
    var listed
    assert.equal(
      sorted(() => (listed = pm.list({ topic: 't250', kind: 'k0' }))),
      0,
    )
    assert.deepStrictEqual(listed, [
      { pattern: { kind: 'k0', topic: 't250' }, data: 'T250' },
    ])

    assert.equal(
      sorted(() => (listed = pm.listExact({ topic: 't*', kind: 'k1' }))),
      0,
    )
    assert.deepStrictEqual(
      listed.map((entry) => entry.data),
      ['GLOB'],
    )

    assert.equal(
      sorted(() => (listed = pm.list({ topic: '1..5', kind: 'k1' }))),
      0,
    )
    assert.deepStrictEqual(
      listed.map((entry) => entry.data),
      ['INTERVAL'],
    )

    // A key that is not asked for has every value listed, in order: here
    // the five kinds, and not the hundred topics of each.
    assert.equal(
      sorted(() => (listed = pm.list({ topic: 't7' }))),
      5,
    )
    assert.deepStrictEqual(
      listed.map((entry) => entry.data),
      ['T7'],
    )

    assert.equal(
      sorted(() => (listed = pm.list({ topic: 'none' }))),
      5,
    )
    assert.deepStrictEqual(listed, [])

    // So has a key that is asked for with the star.
    assert.equal(
      sorted(() => (listed = pm.list({ topic: '*', kind: 'k1' }))),
      101,
    )
    assert.equal(listed.length, 103)
    assert.deepStrictEqual(
      listed.slice(-3).map((entry) => entry.data),
      ['GLOB', 'INTERVAL', 'STAR'],
    )

    // get sorts the keys of its pattern, and no values.
    assert.equal(
      sorted(() => pm.get({ topic: 't250', kind: 'k0' })),
      2,
    )
  })

  it('as-many-keys-as-there-are', async () => {
    // Patterns that share no key lie along one skip trail. Added last key
    // first, each goes to the head of it at once.
    var pm = Patrun()
    var count = 20000
    var name = (i) => 'k' + String(i).padStart(5, '0')

    for (var i = count - 1; 0 <= i; i--) {
      pm.add({ [name(i)]: 1 }, i)
    }

    assert.deepStrictEqual(pm.list({ [name(count - 1)]: 1 }), [
      { pattern: { [name(count - 1)]: 1 }, data: count - 1 },
    ])
    assert.equal(pm.listExact({ [name(count - 1)]: 1 }).length, 1)
    assert.equal(pm.list({ [name(7)]: '*' }).length, 1)
    assert.equal(pm.list({ nokey: 1 }).length, 0)
    assert.equal(pm.list().length, count)
    assert.equal(pm.listExact({}).length, 0)

    assert.equal(pm.get({ [name(count - 1)]: 1 }), count - 1)
    assert.equal(pm.find({ [name(count - 1)]: 1 }), count - 1)

    pm.remove({ [name(count - 1)]: 1 })
    assert.equal(pm.get({ [name(count - 1)]: 1 }), null)
    assert.equal(pm.list().length, count - 1)
  })

  it('as-many-pairs-as-there-are', async () => {
    // The pairs of a pattern lie one after another down the tree. A
    // listing keeps its own stack in place of calling itself, so a
    // pattern may have more pairs than the call stack has room for.
    var pm = Patrun({ gex: true })
    var count = 20000
    var name = (i) => 'k' + String(i).padStart(5, '0')
    var long = {}
    var shorter = {}

    for (var i = 0; i < count; i++) {
      long[name(i)] = 'v'
      if (i < count - 1) shorter[name(i)] = 'v'
    }

    pm.add(long, 'LONG')
    pm.add(shorter, 'SHORTER')
    pm.add({ [name(0)]: 'v' }, 'ONE')
    pm.add({ [name(0)]: 'v*', [name(count - 1)]: '*' }, 'GLOB')

    var data = (list) => list.map((entry) => entry.data)

    assert.deepStrictEqual(data(pm.list()), ['ONE', 'SHORTER', 'LONG', 'GLOB'])
    assert.deepStrictEqual(data(pm.list(long)), ['LONG'])
    assert.deepStrictEqual(data(pm.listExact(long)), ['LONG'])
    assert.deepStrictEqual(data(pm.list(shorter)), ['SHORTER', 'LONG'])
    assert.deepStrictEqual(data(pm.listExact(shorter)), ['SHORTER'])
    assert.deepStrictEqual(data(pm.list({ [name(count - 1)]: 'v' })), ['LONG'])
    assert.deepStrictEqual(data(pm.list({ [name(count - 1)]: '*' })), [
      'LONG',
      'GLOB',
    ])
    assert.deepStrictEqual(data(pm.list({ [name(count - 2)]: '*' })), [
      'SHORTER',
      'LONG',
    ])
    assert.deepStrictEqual(data(pm.listExact({ [name(0)]: 'v' })), ['ONE'])
    assert.deepStrictEqual(data(pm.listExact({ [name(1)]: 'v' })), [])

    // Each pattern is listed with every pair it has, in key order.
    var listed = pm.list(long)[0].pattern
    assert.equal(Object.keys(listed).length, count)
    assert.equal(Object.keys(listed)[count - 1], name(count - 1))
    assert.deepStrictEqual(listed, long)

    assert.equal(pm.get(long), 'LONG')
    assert.equal(pm.get(shorter), 'SHORTER')
    assert.equal(pm.find(long), 'LONG')
    assert.equal(pm.find(shorter), 'SHORTER')

    pm.remove(long)
    assert.equal(pm.get(long), null)
    assert.deepStrictEqual(data(pm.list()), ['ONE', 'SHORTER', 'GLOB'])
    assert.deepStrictEqual(data(pm.list(long)), [])
  })

  it('a-glob-asked-for-is-not-compiled', async () => {
    var pm = Patrun({ gex: true }).add({ a: 'x*' }, 'GLOB').add({ b: 1 }, 'B')
    var long = 'x'.repeat(130000) + '*'

    // No glob of this length can be held, as add cannot compile it.
    assert.throws(() => Patrun({ gex: true }).add({ a: long }, 'LONG'))

    assert.deepStrictEqual(pm.list({ a: long }), [])
    assert.deepStrictEqual(pm.listExact({ a: long }), [])
    assert.strictEqual(pm.get({ a: long }), null)
    assert.strictEqual(pm.remove({ a: long }), false)

    // A query's value is text to the globs that are held.
    assert.equal(pm.find({ a: long }), 'GLOB')
    assert.equal(pm.list().length, 2)
  })

  it('shallow-branches-are-left', async () => {
    // A branch whose patterns have too few pairs for those asked for is
    // not entered. The answers are those of a full walk.
    var pm = Patrun({ gex: true })

    for (var i = 0; i < 50; i++) {
      pm.add({ a: 'a' + i }, 'A' + i)
      pm.add({ a: 'a' + i, b: 'b' + (i % 3) }, 'AB' + i)
    }
    pm.add({ a: 'a7', b: 'b1', c: 'c1' }, 'ABC')
    pm.add({ b: 'b1', c: 'c1' }, 'BC')
    pm.add({ c: 'c1', d: '*' }, 'CD')

    var data = (list) => list.map((entry) => entry.data)

    assert.deepStrictEqual(data(pm.list({ b: 'b1', c: 'c1' })), ['ABC', 'BC'])
    assert.deepStrictEqual(data(pm.listExact({ b: 'b1', c: 'c1' })), ['BC'])
    assert.deepStrictEqual(data(pm.list({ c: 'c1' })), ['ABC', 'BC', 'CD'])
    assert.deepStrictEqual(data(pm.list({ c: 'c1', d: '*' })), ['CD'])
    assert.deepStrictEqual(data(pm.list({ a: 'a7', b: '*', c: '*' })), ['ABC'])
    assert.deepStrictEqual(
      data(pm.list({ a: '*', b: '*', c: '*', d: '*' })),
      [],
    )

    // No node is gone through when no pattern has as many pairs as are
    // asked for, and a value is not gone into when the patterns that have
    // it have too few for the pairs still asked for.
    assert.equal(
      keyed(() => pm.list({ a: '*', b: '*', c: '*', d: '*' })),
      1,
    )
    assert.equal(
      keyed(() => pm.list({ a: 'a5', b: '*', c: '*' })),
      1,
    )

    // Of the values of a key that is not asked for, only those that can
    // have the pairs still asked for are sorted: here a7 alone, of 50.
    assert.equal(
      sorted(() => pm.list({ b: 'b1', c: 'c1' })),
      1,
    )

    // With exact, a key that is not asked for is passed over.
    assert.equal(
      keyed(() => pm.listExact({ b: 'b1', c: 'c1' })),
      1,
    )

    // A pattern left holding nothing is passed over, and the patterns that
    // add pairs to it are still listed.
    pm.remove({ b: 'b1', c: 'c1' })
    assert.deepStrictEqual(data(pm.list({ b: 'b1', c: 'c1' })), ['ABC'])
    assert.deepStrictEqual(data(pm.listExact({ b: 'b1', c: 'c1' })), [])
  })
})
