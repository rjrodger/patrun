/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */
'use strict'

// What was left undefined, and is now ruled on: which data is no data,
// which values a pattern may have, find with both exact and collect, what
// list is asked with and the order it answers in, and that remove clears
// the pattern it is given. Shared cases for both ports are in
// data/remove.tsv, data/list.tsv and data/collectexact.tsv; these need
// JavaScript.

const { describe, it } = require('node:test')
const assert = require('node:assert')

var Patrun = require('..')

var data = (list) => list.map((x) => x.data)

describe('rulings', function () {
  it('no-data', async () => {
    // null and undefined are no data. An add with either leaves the pattern
    // holding nothing, as remove does.
    ;[null, void 0].forEach(function (nothing) {
      var pm = Patrun()
      pm.add({}, 'ROOT')
      pm.add({ a: 1 }, 'A')
      pm.add({ a: 1, b: 2 }, 'AB')

      assert.equal(pm.add({ a: 1 }, nothing), pm)
      assert.equal(pm.find({ a: 1 }), 'ROOT')
      assert.equal(pm.findexact({ a: 1 }), null)
      assert.equal(pm.find({ a: 1, b: 2 }), 'AB')
      assert.deepStrictEqual(pm.find({ a: 1, b: 2 }, false, true), [
        'ROOT',
        'AB',
      ])
      assert.deepStrictEqual(data(pm.list()), ['ROOT', 'AB'])
      assert.equal(pm.toString(), ' -> <ROOT>\na=1, b=2 -> <AB>')

      pm.add({}, nothing)
      assert.equal(pm.find({ a: 1 }), null)
      assert.equal(pm.find({}), null)
      assert.deepStrictEqual(data(pm.list()), ['AB'])

      // It can be added again.
      pm.add({ a: 1 }, 'A2')
      assert.equal(pm.find({ a: 1 }), 'A2')
    })

    // Data left out is undefined.
    var left = Patrun().add({ a: 1 }, 'A')
    left.add({ a: 1 })
    assert.equal(left.find({ a: 1 }), null)

    // Every other value is data, to find, collect and list alike.
    var values = [0, -0, false, '', NaN, 0n, [], {}, 'x', 1, true]
    values.forEach(function (value) {
      var pm = Patrun()
      pm.add({ a: 1 }, value)
      pm.add({}, value)

      assert.ok(Object.is(pm.find({ a: 1 }), value), String(value))
      assert.ok(Object.is(pm.findexact({ a: 1 }), value), String(value))
      assert.ok(Object.is(pm.find({ z: 1 }), value), String(value))
      assert.equal(pm.find({ a: 1 }, false, true).length, 2, String(value))
      assert.equal(pm.find({ a: 1 }, true, true).length, 1, String(value))

      var listed = pm.list()
      assert.equal(listed.length, 2, String(value))
      assert.ok(Object.is(listed[0].data, value), String(value))
      assert.ok(Object.is(listed[1].data, value), String(value))
      assert.deepStrictEqual(listed[0].match, {})
      assert.deepStrictEqual(listed[1].match, { a: '1' })
    })
  })

  it('no-data-makes-nothing', async () => {
    // Leaving a pattern with nothing that was never added makes nothing in
    // the tree for it, wherever its keys and values would go.
    ;[void 0, { gex: true }, { interval: true }].forEach(function (opts) {
      var pm = Patrun(opts)
      pm.add({ b: 2 }, 'B')
      pm.add({ b: 2, d: 4 }, 'BD')
      pm.add({ b: '*', c: 3 }, 'BSC')
      var before = pm.toJSON()

      ;[
        { a: 1 },
        { b: 3 },
        { c: 3 },
        { e: 5 },
        { b: 2, c: 3 },
        { b: 2, d: 5 },
        { b: 2, d: 4, e: 5 },
        { a: 1, b: 2 },
        { b: '*' },
        { b: '*', c: 4 },
        { b: 'x*' },
        { b: '>10' },
        { d: 4 },
      ].forEach(function (pattern) {
        pm.add(pattern, null)
        assert.equal(pm.toJSON(), before, JSON.stringify(pattern))
        pm.add(pattern)
        assert.equal(pm.toJSON(), before, JSON.stringify(pattern))
        pm.remove(pattern)
        assert.equal(pm.toJSON(), before, JSON.stringify(pattern))
      })

      assert.equal(pm.find({ b: 2 }), 'B')
      assert.equal(pm.find({ b: 2, d: 4 }), 'BD')
      assert.equal(pm.find({ b: 9, c: 3 }), 'BSC')
    })

    // A customizer still rewrites the pattern, so the same pattern is left
    // with nothing as was given data.
    var foo = Patrun(function (pat) {
      pat.foo = true
    })
    foo.add({ a: 1 }, 'A')
    assert.equal(foo.find({ a: 1, foo: true }), 'A')
    foo.add({ a: 1 }, null)
    assert.equal(foo.find({ a: 1, foo: true }), null)
  })

  it('pattern-values', async () => {
    // A pattern's value is a string, a number or a boolean, as a subject's
    // must be to match. A number or a boolean is stored as its text.
    var pm = Patrun()
    pm.add({ s: 'x', n: 1, b: true, f: 1.5, z: 0, e: '' }, 'OK')
    assert.equal(pm.toString(), 'b=true, e=, f=1.5, n=1, s=x, z=0 -> <OK>')
    assert.equal(
      pm.find({ s: 'x', n: '1', b: 'true', f: '1.5', z: 0, e: '' }),
      'OK',
    )

    // null and undefined are no value, and the key is left out.
    var dropped = Patrun()
    dropped.add({ a: 1, b: null, c: void 0 }, 'A')
    assert.equal(dropped.toString(), 'a=1 -> <A>')
    dropped.remove({ a: 1, b: void 0, c: null })
    assert.equal(dropped.find({ a: 1 }), null)

    // Anything else is refused, by add and by remove, and nothing changes.
    var before = pm.toJSON()
    var refused = [
      [['x', 'y'], 'an array'],
      [['*'], 'an array'],
      [[], 'an array'],
      [{}, 'an object'],
      [{ x: 1 }, 'an object'],
      [Object.create(null), 'an object'],
      [new Date(0), 'an object'],
      [new String('x'), 'an object'],
      [function f() {}, 'a function'],
      [Symbol('s'), 'a symbol'],
      [10n, 'a bigint'],
    ]

    refused.forEach(function (entry) {
      ;['add', 'remove'].forEach(function (op) {
        assert.throws(
          () => pm[op]({ a: 1, k: entry[0] }, 'X'),
          {
            name: 'TypeError',
            message:
              'patrun: ' +
              op +
              ': the value of the key "k" must be a string, a number or a' +
              ' boolean, not ' +
              entry[1],
          },
          op + ' ' + entry[1],
        )
      })
    })
    assert.equal(pm.toJSON(), before)

    // Before, such a value was stored as its text.
    assert.throws(() => Patrun().add({ a: ['x', 'y'] }, 'X'), TypeError)
    assert.throws(() => Patrun().add({ a: {} }, 'X'), TypeError)

    // A refused pattern does not reach the customizer, and a customizer
    // cannot give a pattern such a value.
    var calls = 0
    var counts = Patrun(function () {
      calls++
    })
    assert.throws(() => counts.add({ a: [] }, 'X'), TypeError)
    assert.equal(calls, 0)

    var gives = Patrun(function (pat) {
      pat.b = ['x']
    })
    assert.throws(() => gives.add({ a: 1 }, 'X'), {
      name: 'TypeError',
      message:
        'patrun: add: the value of the key "b" must be a string, a number' +
        ' or a boolean, not an array',
    })
    assert.equal(gives.toJSON(), '{}')
  })

  it('exact-collect', async () => {
    // find with both exact and collect gives the data of every pattern that
    // matches the subject and has every key of it, in the order of find.
    var pm = Patrun()
    pm.add({}, 'ROOT')
    pm.add({ a: 1 }, 'A')
    pm.add({ a: 1, b: 2 }, 'AB')
    pm.add({ b: 2 }, 'B')
    pm.add({ a: '*' }, 'AS')

    assert.deepStrictEqual(pm.find({ a: 1, b: 2 }, true, true), ['AB'])
    assert.deepStrictEqual(pm.find({ a: 1 }, true, true), ['A', 'AS'])
    assert.deepStrictEqual(pm.find({ a: 7 }, true, true), ['AS'])
    assert.deepStrictEqual(pm.find({}, true, true), ['ROOT'])
    assert.deepStrictEqual(pm.find({ a: 1, b: 2, c: 3 }, true, true), [])

    // Before, it gave the data along one trail through the tree.
    assert.deepStrictEqual(pm.find({ a: 1, b: 2 }, false, true), [
      'ROOT',
      'A',
      'AB',
      'AS',
      'B',
    ])

    // Its first is what findexact gives.
    ;[{ a: 1, b: 2 }, { a: 1 }, { a: 7 }, {}, { b: 2 }, { c: 3 }].forEach(
      function (subject) {
        var all = pm.find(subject, true, true)
        assert.equal(
          pm.findexact(subject),
          0 < all.length ? all[0] : null,
          JSON.stringify(subject),
        )
      },
    )

    // A key of the subject with no value is no pair of it.
    assert.deepStrictEqual(pm.find({ a: 1, b: void 0 }, true, true), [
      'A',
      'AS',
    ])
    assert.deepStrictEqual(pm.find({ a: 1, b: {} }, true, true), ['A', 'AS'])

    // Nothing matches what is not a map.
    assert.deepStrictEqual(pm.find(null, true, true), [])
    assert.deepStrictEqual(pm.find('abc', true, true), [])

    // With matchers: the exact value, then the matchers' values in their
    // own order, then the star. The two globs here are alike in every
    // count, so they come in the order of their text, *2 before 1*, and
    // not in the order they were added.
    var pg = Patrun({ gex: true })
    pg.add({ a: '*' }, 'STAR')
    pg.add({ a: '1*' }, 'GLOB-1')
    pg.add({ a: 12 }, 'EXACT')
    pg.add({ a: '*2' }, 'GLOB-2')
    pg.add({ a: 12, b: 1 }, 'LONGER')
    assert.deepStrictEqual(pg.find({ a: 12 }, true, true), [
      'EXACT',
      'GLOB-2',
      'GLOB-1',
      'STAR',
    ])
    assert.deepStrictEqual(pg.find({ a: 13 }, true, true), ['GLOB-1', 'STAR'])
    assert.equal(pg.findexact({ a: 13 }), 'GLOB-1')
  })

  it('list-partial-values', async () => {
    // A value of the partial pattern is had exactly, or is the star, which
    // asks only that a pattern has the key. It is no glob, with gex off or
    // on, and an array is a value that no pattern has.
    ;[void 0, { gex: true }].forEach(function (opts) {
      var pm = Patrun(opts)
      pm.add({ a: 1 }, 'A1')
      pm.add({ a: 'x1' }, 'AX1')
      pm.add({ a: 'x2', b: true }, 'AX2B')
      pm.add({ b: true }, 'B')

      assert.deepStrictEqual(data(pm.list({ a: 'x1' })), ['AX1'])
      assert.deepStrictEqual(data(pm.list({ a: 'x*' })), [])
      assert.deepStrictEqual(data(pm.list({ a: 'x?' })), [])
      assert.deepStrictEqual(data(pm.list({ a: ['1', 'x1'] })), [])
      assert.deepStrictEqual(data(pm.list({ a: {} })), [])
      assert.deepStrictEqual(data(pm.list({ a: () => 1 })), [])
      assert.deepStrictEqual(data(pm.list({ a: '*' })), ['A1', 'AX1', 'AX2B'])
      assert.deepStrictEqual(data(pm.list({ a: '*', b: '*' })), ['AX2B'])

      // A number or a boolean is asked for as its text.
      assert.deepStrictEqual(data(pm.list({ a: 1 })), ['A1'])
      assert.deepStrictEqual(data(pm.list({ b: true })), ['AX2B', 'B'])

      // A key with no value is left out, as add leaves it out.
      assert.deepStrictEqual(data(pm.list({ a: void 0 })), [
        'A1',
        'AX1',
        'AX2B',
        'B',
      ])
      assert.deepStrictEqual(data(pm.list({ a: null, b: true })), ['AX2B', 'B'])
    })

    // Without gex a value such as x* is an exact value, and can be asked
    // for. Before, it was read as a glob, and listed a:x1 as well.
    var pm = Patrun()
    pm.add({ a: 'x1' }, 'AX1')
    pm.add({ a: 'x*' }, 'AXSTAR')
    assert.deepStrictEqual(data(pm.list({ a: 'x*' })), ['AXSTAR'])
  })

  it('list-empty-pattern', async () => {
    // The empty pattern has no pairs, so only a partial pattern with none
    // lists it. Before, every partial pattern did.
    var pm = Patrun()
    pm.add({}, 'ROOT')
    pm.add({ a: 1 }, 'A')
    pm.add({ a: 1, b: 2 }, 'AB')

    assert.deepStrictEqual(data(pm.list()), ['ROOT', 'A', 'AB'])
    assert.deepStrictEqual(data(pm.list({})), ['ROOT', 'A', 'AB'])
    assert.deepStrictEqual(data(pm.list({ a: void 0 })), ['ROOT', 'A', 'AB'])
    assert.deepStrictEqual(data(pm.list({ a: 1 })), ['A', 'AB'])
    assert.deepStrictEqual(data(pm.list({ a: '*' })), ['A', 'AB'])
    assert.deepStrictEqual(data(pm.list({ b: 2 })), ['AB'])
    assert.deepStrictEqual(data(pm.list({ c: 3 })), [])

    // With exact, only the patterns with no other keys than those asked
    // for.
    assert.deepStrictEqual(data(pm.list({}, true)), ['ROOT'])
    assert.deepStrictEqual(data(pm.list(null, true)), ['ROOT'])
    assert.deepStrictEqual(data(pm.list({ a: 1 }, true)), ['A'])
    assert.deepStrictEqual(data(pm.list({ a: '*' }, true)), ['A'])
    assert.deepStrictEqual(data(pm.list({ a: 1, b: '*' }, true)), ['AB'])
    assert.deepStrictEqual(data(pm.list({ b: 2 }, true)), [])
  })

  it('list-order', async () => {
    // The values of a key: whole numbers first, in numeric order, then the
    // other values as text, then the star. A whole number is written in
    // digits with no leading zero, however long.
    var values = [
      'y',
      '10',
      '*',
      'x',
      '9',
      '100',
      '07',
      '-1',
      '0',
      '1.5',
      '',
      '4294967296',
      '99999999999999999999',
      '100000000000000000000',
      '1e3',
      ' 1',
      'Z',
    ]
    var ordered = [
      '0',
      '9',
      '10',
      '100',
      '4294967296',
      '99999999999999999999',
      '100000000000000000000',
      '',
      ' 1',
      '-1',
      '07',
      '1.5',
      '1e3',
      'Z',
      'x',
      'y',
      '*',
    ]

    var seed = 20261202
    var random = () =>
      (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648

    // The order never depends on the order of adding.
    for (var round = 0; round < 30; round++) {
      var order = values.slice()
      for (var i = order.length - 1; 0 < i; i--) {
        var j = Math.floor(random() * (i + 1))
        var swap = order[i]
        order[i] = order[j]
        order[j] = swap
      }

      var pm = Patrun()
      order.forEach((value) => pm.add({ k: value }, value))

      assert.deepStrictEqual(data(pm.list()), ordered)
      assert.deepStrictEqual(data(pm.list({ k: '*' })), ordered)
    }

    // Each key's values are in that order, and a pattern comes before
    // those that add pairs to it.
    var nested = Patrun()
    nested.add({ a: 2, b: 10 }, 'A2-B10')
    nested.add({ a: 10 }, 'A10')
    nested.add({ a: 2, b: 9 }, 'A2-B9')
    nested.add({ b: 3 }, 'B3')
    nested.add({ a: 2 }, 'A2')
    nested.add({}, 'ROOT')
    assert.deepStrictEqual(data(nested.list()), [
      'ROOT',
      'A2',
      'A2-B9',
      'A2-B10',
      'A10',
      'B3',
    ])
  })

  it('remove-the-pattern-given', async () => {
    // The empty pattern can be removed.
    var root = Patrun().add({}, 'ROOT').add({ a: 1 }, 'A')
    assert.equal(root.remove({}), void 0)
    assert.equal(root.find({}), null)
    assert.equal(root.find({ a: 1 }), 'A')

    // Removing a pattern that was never added changes nothing. Before, it
    // could clear a shorter pattern.
    var pm = Patrun().add({ a: 1 }, 'A').add({ a: 1, b: 2 }, 'AB')
    var before = pm.toJSON()
    ;[
      { a: 1, c: 3 },
      { a: 1, b: 2, c: 3 },
      { a: 1, b: 3 },
      { a: 2 },
      { b: 2 },
      { a: '*' },
      {},
    ].forEach(function (pattern) {
      pm.remove(pattern)
      assert.equal(pm.toJSON(), before, JSON.stringify(pattern))
    })
    assert.equal(pm.find({ a: 1 }), 'A')
    assert.equal(pm.find({ a: 1, b: 2 }), 'AB')

    // A pattern is removed by its own pairs, whatever their types and
    // order.
    pm.remove({ b: '2', a: '1' })
    assert.equal(pm.find({ a: 1, b: 2 }), 'A')
    pm.remove({ a: 1 })
    assert.equal(pm.find({ a: 1, b: 2 }), null)

    // A matcher's value is removed as the value it is.
    var matchers = Patrun({ gex: true, interval: true })
    matchers.add({ a: 'x*' }, 'GLOB')
    matchers.add({ a: 'x1' }, 'EXACT')
    matchers.add({ a: '*' }, 'STAR')
    matchers.add({ n: '>10' }, 'OVER')
    matchers.add({ n: '<=10' }, 'UNDER')

    matchers.remove({ a: 'x?' })
    assert.equal(matchers.find({ a: 'x2' }), 'GLOB')
    matchers.remove({ a: 'x*' })
    assert.equal(matchers.find({ a: 'x2' }), 'STAR')
    assert.equal(matchers.find({ a: 'x1' }), 'EXACT')
    matchers.remove({ a: '*' })
    assert.equal(matchers.find({ a: 'x2' }), null)
    assert.equal(matchers.find({ a: 'x1' }), 'EXACT')

    matchers.remove({ n: '>11' })
    assert.equal(matchers.find({ n: 20 }), 'OVER')
    matchers.remove({ n: '>10' })
    assert.equal(matchers.find({ n: 20 }), null)
    assert.equal(matchers.find({ n: 5 }), 'UNDER')
  })

  it('remove-and-customizers', async () => {
    // A customizer's remove function still decides whether the data goes.
    var many = Patrun(function (pat, data) {
      var items = this.find(pat, true) || []
      items.push(data)

      return {
        find: function (args, data) {
          return 0 < items.length ? items : null
        },
        remove: function (args, data) {
          items.pop()
          return 0 === items.length
        },
      }
    })

    many.add({ a: 1 }, 'A')
    many.add({ a: 1 }, 'B')
    many.add({ b: 1 }, 'C')
    assert.deepStrictEqual(many.find({ a: 1 }), ['A', 'B'])

    // A pattern that was never added reaches no remove function.
    many.remove({ a: 1, c: 1 })
    assert.deepStrictEqual(many.find({ a: 1 }), ['A', 'B'])

    many.remove({ a: 1 })
    assert.deepStrictEqual(many.find({ a: 1 }), ['A'])
    many.remove({ a: 1 })
    assert.equal(many.find({ a: 1 }), null)
    assert.deepStrictEqual(many.find({ b: 1 }), ['C'])
  })
  it('interval-added-twice', async () => {
    // An interval is the same as itself, so adding one twice replaces its
    // data, and remove finds it. Before, an interval with one number, such
    // as =12, was never the same as itself: its second number is NaN, which
    // is not equal to NaN. Adding it twice kept both, and find gave the
    // first.
    var Matchers = require('../dist/lib/matchers')
    var im = new Matchers.IntervalMatcher()

    ;['=12', '==12', '<12', '>=12', '[1,3]', '10..20', '<=0||>11'].forEach(
      function (interval) {
        assert.equal(
          im.make('k', interval).same(im.make('k', interval)),
          true,
          interval,
        )

        var pm = Patrun({ interval: true })
        pm.add({ a: interval }, 'FIRST')
        pm.add({ a: interval, b: 1 }, 'LONGER')
        pm.add({ a: interval }, 'SECOND')

        assert.equal(
          pm.toString(),
          'a~' + interval + ' -> <SECOND>\na~' + interval + ', b=1 -> <LONGER>',
          interval,
        )

        pm.remove({ a: interval })
        assert.equal(
          pm.toString(),
          'a~' + interval + ', b=1 -> <LONGER>',
          interval,
        )
      },
    )

    assert.equal(im.make('k', '=12').same(im.make('k', '=13')), false)
    assert.equal(im.make('k', '=12').same(im.make('k', '>=12')), false)
    assert.equal(im.make('k', '=12').same(im.make('k', ' = 12 ')), true)
    assert.equal(im.make('k', '=0').same(im.make('k', '=-0')), true)

    var pm = Patrun({ interval: true })
    pm.add({ a: '=12' }, 'FIRST').add({ a: '=12' }, 'SECOND')
    assert.equal(pm.find({ a: 12 }), 'SECOND')
    assert.deepStrictEqual(pm.find({ a: 12 }, false, true), ['SECOND'])
  })
  it('tojson-text', async () => {
    // The text of toJSON depends on the patterns alone. Before, a key's
    // values, and the members of a node, were written in the order they
    // were made, so the same patterns added in another order gave other
    // text for the same tree.
    var entries = [
      [{}, 'ROOT'],
      [{ a: 'x' }, 'X'],
      [{ a: '*' }, 'STAR'],
      [{ a: 10 }, 'TEN'],
      [{ a: 9 }, 'NINE'],
      [{ a: 'x', b: 1 }, 'XB'],
      [{ b: 2 }, 'B'],
      [JSON.parse('{"a":"__proto__"}'), 'PROTO'],
      [JSON.parse('{"__proto__":"y"}'), 'KEY'],
      [{ a: 'constructor' }, 'CONSTRUCTOR'],
      [{ a: 'x*' }, 'GLOB'],
      [{ a: '>5' }, 'OVER'],
      [{ a: '[1,2]' }, 'RANGE'],
    ]

    ;[
      void 0,
      { gex: true },
      { interval: true },
      { gex: true, interval: true },
    ].forEach(function (opts) {
      var texts = []

      ;[
        entries,
        entries.slice().reverse(),
        entries.slice(5).concat(entries.slice(0, 5)),
      ].forEach(function (order) {
        var pm = Patrun(opts)
        order.forEach((entry) => pm.add(entry[0], entry[1]))

        // Leaving a pattern with no data and adding it again changes
        // nothing either.
        pm.remove({ a: 'x' })
        pm.add({ a: 'x' }, 'X')

        texts.push(pm.toJSON(), pm.toJSON(2))
      })

      assert.equal(texts[2], texts[0])
      assert.equal(texts[4], texts[0])
      assert.equal(texts[3], texts[1])
      assert.equal(texts[5], texts[1])

      // It is the tree: every value is there, also one named __proto__.
      var tree = JSON.parse(texts[0])
      assert.equal(tree.d, 'ROOT')
      assert.equal(tree.k, '__proto__')
      assert.deepStrictEqual(Object.keys(tree), ['k', 'v', 's', 'd'])
      assert.ok(Object.prototype.hasOwnProperty.call(tree.s.v, '__proto__'))
      assert.equal(
        Object.getOwnPropertyDescriptor(tree.s.v, '__proto__').value.d,
        'PROTO',
      )
    })

    // A key's values are written in the order of list: whole numbers,
    // then the others as text, then the star.
    var plain = Patrun()
    ;['x', '*', 10, 9, 'b', '100', '-1'].forEach((val) =>
      plain.add({ a: val }, val),
    )
    assert.equal(
      plain.toJSON(),
      '{"k":"a","v":{"9":{"d":9},"10":{"d":10},"100":{"d":"100"},' +
        '"-1":{"d":"-1"},"b":{"d":"b"},"x":{"d":"x"},"*":{"d":"*"}}}',
    )
    assert.deepStrictEqual(
      Object.keys(JSON.parse(plain.toJSON()).v),
      plain.list().map((found) => found.match.a),
    )

    // A customizer's functions are written as before.
    var custom = Patrun(function () {
      return { find: (subject, data) => data, remove: () => true }
    })
    custom.add({ a: 1 }, 'A')
    assert.equal(
      custom.toJSON(),
      '{"k":"a","v":{"1":{"d":"A","f":"[Function]","r":"[Function]"}}}',
    )
  })

  it('tojson-any-order', async () => {
    // Over random sets of patterns, with exact values, globs, intervals
    // and stars, and with and without a key order: the same patterns
    // added in another order give the same text.
    var seed = 987
    function rnd(n) {
      seed = (seed + 0x6d2b79f5) | 0
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) % n
    }

    function shuffle(list) {
      list = list.slice()
      for (var i = list.length - 1; 0 < i; i--) {
        var j = rnd(i + 1)
        var held = list[i]
        list[i] = list[j]
        list[j] = held
      }
      return list
    }

    var keys = ['a', 'b', 'c', 'srv', 'role', 'cmd', 'toString', '__proto__']
    var vals = ['x', 'y', 'xy', 'z', '1', '2', '9', '10', '*', 'x*', '?y']
      .concat(['x?', '*y*', '>1', '[1,5]', '<=2', '1.0', '=2', '(0,10)'])
      .concat(['constructor', '__proto__'])
    var optsets = [
      {},
      { gex: true },
      { interval: true },
      { gex: true, interval: true },
      { gex: true, interval: true, order: ['srv', 'role'] },
      { order: ['cmd'] },
    ]

    function build(opts, adds) {
      var pm = Patrun(opts)
      adds.forEach((entry) => pm.add(entry[0], entry[1]))
      return pm
    }

    for (var round = 0; round < 1000; round++) {
      var opts = optsets[rnd(optsets.length)]

      // Each pattern once, so that the last to be added does not count.
      var seen = Object.create(null)
      var adds = []
      for (var i = 0, n = 1 + rnd(16); i < n; i++) {
        var pat = Object.create(null)
        for (var j = 0, pairs = rnd(4); j < pairs; j++) {
          pat[keys[rnd(keys.length)]] = vals[rnd(vals.length)]
        }

        var name = JSON.stringify(
          Object.keys(pat)
            .sort()
            .map((key) => [key, pat[key]]),
        )
        if (!seen[name]) {
          seen[name] = true
          adds.push([pat, 'D' + i])
        }
      }

      var want = build(opts, adds).toJSON()
      assert.equal(build(opts, shuffle(adds)).toJSON(), want)
      assert.equal(
        JSON.stringify(JSON.parse(build(opts, shuffle(adds)).toJSON(1))),
        want,
      )
    }
  })

  it('tojson-in-stringify', async () => {
    // JSON.stringify calls the toJSON of a matcher that it comes to, with
    // the key that the matcher is the value of. A key is not an indent.
    // Before, the text of a matcher inside another value was indented with
    // its key: with the letter r for { r: matcher }.
    var pm = Patrun({ gex: true })
      .add({ a: 1 }, 'A')
      .add({ a: 1, b: 2 }, 'AB')
      .add({ a: 'x*' }, 'G')
    var text = pm.toJSON()

    assert.equal(JSON.stringify(pm), JSON.stringify(text))
    assert.equal(JSON.stringify({ r: pm }), JSON.stringify({ r: text }))
    assert.equal(JSON.stringify([pm, pm]), JSON.stringify([text, text]))
    assert.equal(
      JSON.stringify({ deep: { er: [pm] } }, null, 2),
      JSON.stringify({ deep: { er: [text] } }, null, 2),
    )
    assert.equal(
      JSON.stringify({ 'not blank': pm, 0: pm }, null, '\t'),
      JSON.stringify({ 'not blank': text, 0: text }, null, '\t'),
    )

    // What is written for the matcher is its text, which is the tree.
    assert.deepStrictEqual(
      JSON.parse(JSON.parse(JSON.stringify({ r: pm })).r),
      JSON.parse(text),
    )

    // An indent is a number, or a string of spaces and tabs.
    var two = pm.toJSON(2)
    assert.ok(two.startsWith('{\n  "k": "a",\n'))
    assert.equal(pm.toJSON('  '), two)
    assert.ok(pm.toJSON('\t').startsWith('{\n\t"k": "a",\n'))
    assert.deepStrictEqual(JSON.parse(two), JSON.parse(text))
    assert.deepStrictEqual(JSON.parse(pm.toJSON('\t')), JSON.parse(text))

    // With no indent, or an empty one, the text has none.
    assert.equal(pm.toJSON(''), text)
    assert.equal(pm.toJSON(0), text)
    assert.equal(pm.toJSON(null), text)

    // A string that is not blank is not an indent.
    ;['r', '--', '0', 'a b', ' x ', '__proto__'].forEach(function (key) {
      assert.equal(pm.toJSON(key), text)
    })
  })

  it('interval-or-exact', async () => {
    // A value that gives no working interval is an exact value. Before,
    // a value with a dot and no operator, such as 1.0, became an interval
    // that no value could match, and its pattern could never be found.
    var pm = Patrun({ interval: true })
    pm.add({ v: '1.0' }, 'ONE-POINT-ZERO')
    pm.add({ v: 'a.b' }, 'AB')
    pm.add({ v: '1.5,2.5' }, 'PAIR')
    pm.add({ v: '>abc' }, 'NOT-A-NUMBER')
    pm.add({ v: '>10' }, 'OVER')
    pm.add({ v: '10..20' }, 'RANGE')

    assert.equal(pm.find({ v: '1.0' }), 'ONE-POINT-ZERO')
    assert.equal(pm.find({ v: 'a.b' }), 'AB')
    assert.equal(pm.find({ v: '1.5,2.5' }), 'PAIR')
    assert.equal(pm.find({ v: '>abc' }), 'NOT-A-NUMBER')
    assert.equal(pm.find({ v: 1 }), null)
    assert.equal(pm.find({ v: 30 }), 'OVER')
    assert.equal(pm.find({ v: 10 }), 'RANGE')

    // 15 is in both intervals, and the narrower of them comes first: the
    // one with two ends before the one that goes on for ever. Before, the
    // one added first did, which was OVER.
    assert.equal(pm.find({ v: 15 }), 'RANGE')

    assert.equal(
      pm.toString(),
      [
        'v=1.0 -> <ONE-POINT-ZERO>',
        'v=1.5,2.5 -> <PAIR>',
        'v=>abc -> <NOT-A-NUMBER>',
        'v=a.b -> <AB>',
        'v~10..20 -> <RANGE>',
        'v~>10 -> <OVER>',
      ].join('\n'),
    )

    // As exact values they are listed, and removed.
    assert.deepStrictEqual(data(pm.list({ v: '1.0' })), ['ONE-POINT-ZERO'])
    pm.remove({ v: '1.0' })
    assert.equal(pm.find({ v: '1.0' }), null)
  })
})
