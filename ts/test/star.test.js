/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */
'use strict'

// The star: a pattern value of '*' takes any value, but not no value.
// Shared cases for both ports are in data/star.tsv; these need JavaScript.

const { describe, it } = require('node:test')
const assert = require('node:assert')

var Patrun = require('..')

describe('star', function () {
  it('value-types', async () => {
    // A query has a value for a key when it has a string, a finite number
    // or a boolean there, of any of the three types. Anything else, NaN and
    // the infinities among it, is no value, to the star as well.
    ;[
      {},
      { gex: true },
      { interval: true },
      { gex: true, interval: true },
    ].forEach(function (opts) {
      var pm = Patrun(opts)
      pm.add({ a: '*' }, 'A')
      pm.add({ b: 1 }, 'B')

      var what = JSON.stringify(opts)

      ;['x', '', '*', '0', 'NaN', 0, -0, 1.5, -1, 1e308, true, false].forEach(function (v) {
        assert.equal(pm.find({ a: v }), 'A', what + ' ' + String(v))
        assert.equal(pm.findExact({ a: v }), 'A', what + ' ' + String(v))
        assert.equal(pm.find({ a: v, b: 2 }), 'A', what + ' ' + String(v))
      })
      ;[
        void 0,
        null,
        {},
        [],
        ['x'],
        { x: 1 },
        () => {},
        Symbol('s'),
        BigInt(1),
        NaN,
        Infinity,
        -Infinity,
        new Number(1),
        new Boolean(true),
        new Date(0),
        new String('x'),
        Object.create(null),
      ].forEach(function (v, i) {
        assert.equal(pm.find({ a: v }), null, what + ' value ' + i)
        assert.equal(pm.find({ a: v, b: 1 }), 'B', what + ' value ' + i)
        assert.deepStrictEqual(
          pm.collect({ a: v }),
          [],
          what + ' value ' + i,
        )
      })

      assert.equal(pm.find({}), null, what)
      assert.equal(pm.find({ c: 1 }), null, what)
    })
  })

  it('query-keys', async () => {
    var pm = Patrun()
    pm.add({ toString: '*' }, 'T')
    pm.add({ constructor: '*', x: 1 }, 'CX')
    pm.add({ x: 1 }, 'X')

    // What every object inherits from Object.prototype is no value.
    assert.equal(pm.find({}), null)
    assert.equal(pm.find({ x: 1 }), 'X')
    assert.equal(pm.find({ toString: 'y' }), 'T')
    assert.equal(pm.find({ constructor: 'y', x: 1 }), 'CX')

    // Nor is anything else that a query inherits: only a map is a
    // query, and only its own keys are its pairs.
    function Msg() {}
    Msg.prototype.toString = 'msg'
    assert.equal(pm.find(new Msg()), null)
    assert.equal(pm.find(Object.create({ toString: 1 })), null)

    // A key of its own that is not enumerable is a pair.
    assert.equal(
      pm.find(Object.defineProperty({}, 'toString', { value: 'y' })),
      'T',
    )

    // A proxy has the keys that it says are its own.
    var star = Patrun().add({ a: '*' }, 'A')
    assert.equal(
      star.find(new Proxy({}, { get: (t, k) => ('a' === k ? 1 : void 0) })),
      null,
    )
    assert.equal(star.find(new Proxy({ a: 1 }, {})), 'A')
  })

  it('pattern-values', async () => {
    // The star is the string '*' and nothing else.
    var pm = Patrun()
    pm.add({ a: '*' }, 'STAR')
    pm.add({ b: '**' }, 'TWO')
    pm.add({ c: ' *' }, 'SPACE')

    // An array is no value of a pattern, whatever it holds.
    assert.throws(() => pm.add({ d: ['*'] }, 'ARRAY'), TypeError)

    assert.equal(pm.find({ a: 'x' }), 'STAR')

    // Without gex these are exact values.
    assert.equal(pm.find({ b: 'x' }), null)
    assert.equal(pm.find({ b: '**' }), 'TWO')
    assert.equal(pm.find({ c: 'x' }), null)
    assert.equal(pm.find({ c: ' *' }), 'SPACE')

    assert.equal(pm.find({ d: 'x' }), null)

    // With gex, ** is its glob for the text of the star.
    var pg = Patrun({ gex: true })
    pg.add({ a: '**' }, 'LITERAL')
    pg.add({ a: '*' }, 'STAR')
    assert.equal(pg.find({ a: '*' }), 'LITERAL')
    assert.equal(pg.find({ a: 'x' }), 'STAR')
    assert.deepStrictEqual(pg.collect({ a: '*' }), [
      'LITERAL',
      'STAR',
    ])
  })

  it('tree', async () => {
    // The star is stored as a value, with or without gex, and gex does not
    // make a matcher for it.
    ;[{}, { gex: true }].forEach(function (opts) {
      var pm = Patrun(opts)
      pm.add({ a: '*' }, 'A')
      pm.add({ a: 1, b: '*' }, 'AB')

      // The tree shows a value with ->, and a matcher's with ~>.
      assert.equal(pm.toTree(), '\na:\n 1 ->\n  b:\n   * -> <AB>\n * -> <A>')
      assert.equal('' + pm, 'a=1, b=* -> <AB>\na=* -> <A>')
    })

    // A glob is still a matcher's.
    var pg = Patrun({ gex: true })
    pg.add({ a: '*' }, 'A')
    pg.add({ a: 'x*' }, 'AX')
    assert.equal(pg.toTree(), '\na:\n x* ~> <AX>\n * -> <A>')
    assert.equal('' + pg, 'a~x* -> <AX>\na=* -> <A>')
  })

  it('keys-added-in-any-order', async () => {
    // A star's node is noted on its key's node. When an earlier key is
    // added later, that key's node moves along the skip path, note and all.
    var orders = [
      ['c', 'b', 'a'],
      ['a', 'b', 'c'],
      ['b', 'a', 'c'],
      ['b', 'c', 'a'],
    ]

    orders.forEach(function (order) {
      ;[{}, { gex: true }].forEach(function (opts) {
        var pm = Patrun(opts)
        order.forEach(function (k) {
          pm.add({ [k]: '*' }, k.toUpperCase() + '*')
          pm.add({ [k]: 1 }, k.toUpperCase() + '1')
        })
        pm.add({ a: '*', c: '*' }, 'A*C*')

        var what = order.join('') + ' ' + JSON.stringify(opts)

        assert.equal(pm.find({ a: 1 }), 'A1', what)
        assert.equal(pm.find({ a: 2 }), 'A*', what)
        assert.equal(pm.find({ b: 1 }), 'B1', what)
        assert.equal(pm.find({ b: 2 }), 'B*', what)
        assert.equal(pm.find({ c: 1 }), 'C1', what)
        assert.equal(pm.find({ c: 2 }), 'C*', what)
        assert.equal(pm.find({ a: 2, b: 2 }), 'A*', what)
        assert.equal(pm.find({ b: 2, c: 2 }), 'B*', what)
        assert.equal(pm.find({ a: 2, c: 2 }), 'A*C*', what)
        assert.equal(pm.find({ a: 2, b: 2, c: 2 }), 'A*C*', what)
        assert.equal(pm.find({ d: 2 }), null, what)
        assert.deepStrictEqual(
          pm.collect({ a: 2, b: 2, c: 2 }),
          ['A*', 'A*C*', 'B*', 'C*'],
          what,
        )
        assert.equal(
          pm.toTree(),
          Patrun(opts)
            .add({ a: 1 }, 'A1')
            .add({ a: '*' }, 'A*')
            .add({ a: '*', c: '*' }, 'A*C*')
            .add({ b: 1 }, 'B1')
            .add({ b: '*' }, 'B*')
            .add({ c: 1 }, 'C1')
            .add({ c: '*' }, 'C*')
            .toTree(),
          what,
        )

        // Taking the stars out leaves the tree as if they had never been
        // added: the note of each star goes with it.
        ;['a', 'b', 'c'].forEach((k) => pm.remove({ [k]: '*' }))
        pm.remove({ a: '*', c: '*' })
        assert.equal(pm.find({ a: 2 }), null, what)
        assert.equal(pm.find({ a: 2, c: 2 }), null, what)
        assert.equal(
          pm.toTree(),
          Patrun(opts)
            .add({ a: 1 }, 'A1')
            .add({ b: 1 }, 'B1')
            .add({ c: 1 }, 'C1')
            .toTree(),
          what,
        )
      })
    })
  })

  it('list', async () => {
    var pm = Patrun()
    pm.add({ a: '*' }, 'AS')
    pm.add({ a: 2 }, 'A2')
    pm.add({ a: 1, b: 1 }, 'A1B1')
    pm.add({ b: 1 }, 'B1')

    var data = (list) => list.map((x) => x.data)

    // The star comes after the exact values, whenever it was added.
    assert.deepStrictEqual(data(pm.list()), ['A1B1', 'A2', 'AS', 'B1'])

    // A star in the partial pattern asks only that a pattern has the key.
    assert.deepStrictEqual(data(pm.list({ a: '*' })), ['A1B1', 'A2', 'AS'])
    assert.deepStrictEqual(data(pm.list({ b: '*' })), ['A1B1', 'B1'])
    assert.deepStrictEqual(data(pm.list({ a: '*', b: '*' })), ['A1B1'])

    // An exact value in the partial pattern does not list the star.
    assert.deepStrictEqual(data(pm.list({ a: 2 })), ['A2'])
    assert.deepStrictEqual(data(pm.list({ a: 3 })), [])

    assert.deepStrictEqual(pm.list({ a: '*' })[2].pattern, { a: '*' })
  })

  it('matches', async () => {
    // An exact value comes before the star, as find chooses.
    var pm = Patrun()
    pm.add({ a: 1 }, 'A1')
    pm.add({ a: '*' }, 'AS')

    assert.deepStrictEqual(pm.matches({ a: 1 }), [
      { pattern: { a: 1 }, data: 'A1' },
      { pattern: { a: '*' }, data: 'AS' },
    ])
    assert.deepStrictEqual(pm.matches({ a: 2 }), [
      { pattern: { a: '*' }, data: 'AS' },
    ])
    assert.deepStrictEqual(pm.matches({ a: '1' }), [
      { pattern: { a: '*' }, data: 'AS' },
    ])
    assert.deepStrictEqual(pm.matches({ b: 2 }), [])
  })
})
