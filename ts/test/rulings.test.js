/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */
'use strict'

// What was left undefined, and is now ruled on: which data is no data,
// which values a pattern may have, collectExact, what list is asked with
// and the order it answers in, that remove clears the pattern it is given
// and answers whether it held data, and what toJSON gives. Shared cases for both ports are in
// data/remove.tsv, data/list.tsv and data/collectexact.tsv; these need
// JavaScript.

const { describe, it } = require('node:test')
const assert = require('node:assert')

var Patrun = require('..')

var data = (list) => list.map((x) => x.data)

describe('rulings', function () {
  it('no-data', async () => {
    // null and undefined are no data. An add with either, or with none, is
    // refused, and changes nothing: remove clears a pattern. Before, such
    // an add left the pattern holding nothing.
    ;[null, void 0].forEach(function (nothing) {
      var pm = Patrun()
      pm.add({}, 'ROOT')
      pm.add({ a: 1 }, 'A')
      pm.add({ a: 1, b: 2 }, 'AB')
      var before = pm.toTree()

      assert.throws(() => pm.add({ a: 1 }, nothing), {
        name: 'TypeError',
        message:
          'patrun: add: the data must be given (use remove to clear a' +
          ' pattern), not ' +
          String(nothing),
      })
      assert.throws(() => pm.add({ z: 1 }, nothing), TypeError)
      assert.throws(() => pm.add({}, nothing), TypeError)
      assert.equal(pm.toTree(), before)
      assert.equal(pm.find({ a: 1 }), 'A')

      // remove does what the add did.
      assert.equal(pm.remove({ a: 1 }), true)
      assert.equal(pm.find({ a: 1 }), 'ROOT')
      assert.equal(pm.findExact({ a: 1 }), null)
      assert.equal(pm.find({ a: 1, b: 2 }), 'AB')
      assert.deepStrictEqual(pm.collect({ a: 1, b: 2 }), ['ROOT', 'AB'])
      assert.deepStrictEqual(data(pm.list()), ['ROOT', 'AB'])
      assert.equal(pm.toString(), ' -> <ROOT>\na=1, b=2 -> <AB>')

      assert.equal(pm.remove({}), true)
      assert.equal(pm.find({ a: 1 }), null)
      assert.equal(pm.find({}), null)
      assert.deepStrictEqual(data(pm.list()), ['AB'])

      // It can be added again.
      pm.add({ a: 1 }, 'A2')
      assert.equal(pm.find({ a: 1 }), 'A2')
    })

    // Data left out is undefined, and refused.
    var left = Patrun().add({ a: 1 }, 'A')
    assert.throws(() => left.add({ a: 1 }), /not undefined$/)
    assert.equal(left.find({ a: 1 }), 'A')

    // Every other value is data, to find, collect and list alike.
    var values = [0, -0, false, '', NaN, 0n, [], {}, 'x', 1, true]
    values.forEach(function (value) {
      var pm = Patrun()
      pm.add({ a: 1 }, value)
      pm.add({}, value)

      assert.ok(Object.is(pm.find({ a: 1 }), value), String(value))
      assert.ok(Object.is(pm.findExact({ a: 1 }), value), String(value))
      assert.ok(Object.is(pm.find({ z: 1 }), value), String(value))
      assert.equal(pm.collect({ a: 1 }).length, 2, String(value))
      assert.equal(pm.collectExact({ a: 1 }).length, 1, String(value))
      assert.ok(Object.is(pm.matches({ a: 1 })[0].data, value), String(value))

      var listed = pm.list()
      assert.equal(listed.length, 2, String(value))
      assert.ok(Object.is(listed[0].data, value), String(value))
      assert.ok(Object.is(listed[1].data, value), String(value))
      assert.deepStrictEqual(listed[0].pattern, {})
      assert.deepStrictEqual(listed[1].pattern, { a: 1 })

      // A falsy datum is still data that remove clears.
      assert.equal(pm.remove({ a: 1 }), true, String(value))
      assert.equal(pm.remove({ a: 1 }), false, String(value))
    })
  })

  it('removing-what-is-not-there-makes-nothing', async () => {
    // Removing a pattern that holds nothing, or was never added, makes
    // nothing in the tree for it, wherever its keys and values would go,
    // and answers false.
    ;[void 0, { gex: true }, { interval: true }].forEach(function (opts) {
      var pm = Patrun(opts)
      pm.add({ b: 2 }, 'B')
      pm.add({ b: 2, d: 4 }, 'BD')
      pm.add({ b: '*', c: 3 }, 'BSC')
      var before = pm.toTree()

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
        assert.throws(() => pm.add(pattern, null), TypeError)
        assert.equal(pm.toTree(), before, JSON.stringify(pattern))
        assert.throws(() => pm.add(pattern), TypeError)
        assert.equal(pm.toTree(), before, JSON.stringify(pattern))
        assert.equal(pm.remove(pattern), false, JSON.stringify(pattern))
        assert.equal(pm.toTree(), before, JSON.stringify(pattern))
      })

      assert.equal(pm.find({ b: 2 }), 'B')
      assert.equal(pm.find({ b: 2, d: 4 }), 'BD')
      assert.equal(pm.find({ b: 9, c: 3 }), 'BSC')
    })
  })

  it('pattern-values', async () => {
    // A pattern's value is a string, a finite number or a boolean, as a
    // query's must be to match, and keeps its type: a number or a boolean
    // is not its text. -0 is the number 0.
    var pm = Patrun()
    pm.add({ s: 'x', n: 1, b: true, f: 1.5, z: -0, e: '' }, 'OK')
    assert.equal(pm.toString(), 'b=true, e=, f=1.5, n=1, s=x, z=0 -> <OK>')
    assert.equal(pm.find({ s: 'x', n: 1, b: true, f: 1.5, z: 0, e: '' }), 'OK')
    assert.equal(pm.find({ s: 'x', n: 1.0, b: true, f: 15e-1, z: -0, e: '' }), 'OK')
    assert.equal(
      pm.find({ s: 'x', n: '1', b: 'true', f: '1.5', z: 0, e: '' }),
      null,
    )
    assert.equal(pm.find({ s: 'x', n: 1, b: 'true', f: 1.5, z: 0, e: '' }), null)
    assert.equal(pm.find({ s: 'x', n: 1, b: true, f: 1.5, z: '0', e: '' }), null)
    assert.ok(Object.is(pm.list()[0].pattern.z, 0))
    assert.deepStrictEqual(pm.list()[0].pattern, { b: true, e: '', f: 1.5, n: 1, s: 'x', z: 0 })

    // null and undefined are no value, and a key with either is refused.
    // Before, the key was left out.
    var dropped = Patrun()
    assert.throws(
      () => dropped.add({ a: 1, b: null, c: void 0 }, 'A'),
      /^TypeError: patrun: add: the value of the key "b" must be a string, a number or a boolean, not null$/,
    )
    dropped.add({ a: 1 }, 'A')
    assert.throws(
      () => dropped.remove({ a: 1, b: void 0 }),
      /^TypeError: patrun: remove: the value of the key "b" must be a string, a number or a boolean, not undefined$/,
    )
    assert.equal(dropped.find({ a: 1 }), 'A')
    assert.equal(dropped.toString(), 'a=1 -> <A>')

    // Anything else is refused, by add, remove, get, list and listExact,
    // and nothing changes.
    var before = pm.toTree()
    var refused = [
      [null, 'null'],
      [void 0, 'undefined'],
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
      [NaN, 'NaN'],
      [Infinity, 'Infinity'],
      [-Infinity, '-Infinity'],
    ]

    refused.forEach(function (entry) {
      ;['add', 'remove', 'get', 'list', 'listExact'].forEach(function (op) {
        var pattern = { a: 1, k: entry[0] }
        var args = 'add' === op ? [pattern, 'X'] : [pattern]
        assert.throws(
          () => pm[op](...args),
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
    assert.equal(pm.toTree(), before)

    // Before, such a value was stored as its text.
    assert.throws(() => Patrun().add({ a: ['x', 'y'] }, 'X'), TypeError)
    assert.throws(() => Patrun().add({ a: {} }, 'X'), TypeError)
  })

  it('exact-collect', async () => {
    // find with both exact and collect gives the data of every pattern that
    // matches the query and has every key of it, in the order of find.
    var pm = Patrun()
    pm.add({}, 'ROOT')
    pm.add({ a: 1 }, 'A')
    pm.add({ a: 1, b: 2 }, 'AB')
    pm.add({ b: 2 }, 'B')
    pm.add({ a: '*' }, 'AS')

    assert.deepStrictEqual(pm.collectExact({ a: 1, b: 2 }), ['AB'])
    assert.deepStrictEqual(pm.collectExact({ a: 1 }), ['A', 'AS'])
    assert.deepStrictEqual(pm.collectExact({ a: 7 }), ['AS'])
    assert.deepStrictEqual(pm.collectExact({}), ['ROOT'])
    assert.deepStrictEqual(pm.collectExact({ a: 1, b: 2, c: 3 }), [])

    // Before, it gave the data along one trail through the tree.
    assert.deepStrictEqual(pm.collect({ a: 1, b: 2 }), [
      'ROOT',
      'A',
      'AB',
      'AS',
      'B',
    ])

    // Its first is what findexact gives.
    ;[{ a: 1, b: 2 }, { a: 1 }, { a: 7 }, {}, { b: 2 }, { c: 3 }].forEach(
      function (query) {
        var all = pm.collectExact(query)
        assert.equal(
          pm.findExact(query),
          0 < all.length ? all[0] : null,
          JSON.stringify(query),
        )
      },
    )

    // A key of the query with no value is no pair of it.
    assert.deepStrictEqual(pm.collectExact({ a: 1, b: void 0 }), [
      'A',
      'AS',
    ])
    assert.deepStrictEqual(pm.collectExact({ a: 1, b: {} }), ['A', 'AS'])

    // Nothing matches what is not a map.
    assert.deepStrictEqual(pm.collectExact(null), [])
    assert.deepStrictEqual(pm.collectExact('abc'), [])

    // With matchers: the exact value, then the matchers' values in their
    // own order, then the star. The two globs here are alike in every
    // count, so they come in the order of their text, *2 before 1*, and
    // not in the order they were added. A glob takes strings only.
    var pg = Patrun({ gex: true })
    pg.add({ a: '*' }, 'STAR')
    pg.add({ a: '1*' }, 'GLOB-1')
    pg.add({ a: '12' }, 'EXACT')
    pg.add({ a: '*2' }, 'GLOB-2')
    pg.add({ a: '12', b: 1 }, 'LONGER')
    assert.deepStrictEqual(pg.collectExact({ a: '12' }), [
      'EXACT',
      'GLOB-2',
      'GLOB-1',
      'STAR',
    ])
    assert.deepStrictEqual(pg.collectExact({ a: '13' }), ['GLOB-1', 'STAR'])
    assert.equal(pg.findExact({ a: '13' }), 'GLOB-1')
    assert.deepStrictEqual(pg.collectExact({ a: 12 }), ['STAR'])
    assert.deepStrictEqual(pg.collectExact({ a: 13 }), ['STAR'])
  })

  it('list-partial-values', async () => {
    // A value of the partial pattern is had exactly, or is the star, which
    // asks only that a pattern has the key. It is no glob, with gex off or
    // on, and an array is refused, as add refuses it.
    ;[void 0, { gex: true }].forEach(function (opts) {
      var pm = Patrun(opts)
      pm.add({ a: 1 }, 'A1')
      pm.add({ a: 'x1' }, 'AX1')
      pm.add({ a: 'x2', b: true }, 'AX2B')
      pm.add({ b: true }, 'B')

      assert.deepStrictEqual(data(pm.list({ a: 'x1' })), ['AX1'])
      assert.deepStrictEqual(data(pm.list({ a: 'x*' })), [])
      assert.deepStrictEqual(data(pm.list({ a: 'x?' })), [])
      assert.throws(() => pm.list({ a: ['1', 'x1'] }), /not an array$/)
      assert.throws(() => pm.list({ a: {} }), /not an object$/)
      assert.throws(() => pm.list({ a: () => 1 }), /not a function$/)
      assert.deepStrictEqual(data(pm.list({ a: '*' })), ['A1', 'AX1', 'AX2B'])
      assert.deepStrictEqual(data(pm.list({ a: '*', b: '*' })), ['AX2B'])

      // A number or a boolean is asked for in its type.
      assert.deepStrictEqual(data(pm.list({ a: 1 })), ['A1'])
      assert.deepStrictEqual(data(pm.list({ b: true })), ['AX2B', 'B'])

      // A key with no value is refused, as add refuses it. It was left
      // out before.
      assert.throws(() => pm.list({ a: void 0 }), /not undefined$/)
      assert.throws(() => pm.list({ a: null, b: true }), /not null$/)
      assert.throws(() => pm.listExact({ a: null }), /not null$/)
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
    assert.deepStrictEqual(data(pm.list({ a: 1 })), ['A', 'AB'])
    assert.deepStrictEqual(data(pm.list({ a: '*' })), ['A', 'AB'])
    assert.deepStrictEqual(data(pm.list({ b: 2 })), ['AB'])
    assert.deepStrictEqual(data(pm.list({ c: 3 })), [])

    // With exact, only the patterns with no other keys than those asked
    // for.
    assert.deepStrictEqual(data(pm.listExact({})), ['ROOT'])
    assert.deepStrictEqual(data(pm.listExact()), ['ROOT'])
    assert.deepStrictEqual(data(pm.listExact({ a: 1 })), ['A'])
    assert.deepStrictEqual(data(pm.listExact({ a: '*' })), ['A'])
    assert.deepStrictEqual(data(pm.listExact({ a: 1, b: '*' })), ['AB'])
    assert.deepStrictEqual(data(pm.listExact({ b: 2 })), [])
  })

  it('list-order', async () => {
    // The values of a key by type: the numbers first, in numeric order,
    // then false and true, then the strings, by code point, then the star.
    // A string of digits is a string, so "10" comes before "9". Each is
    // given back in its type.
    var values = [
      'y',
      10,
      '*',
      'x',
      9,
      100,
      '07',
      -1,
      0,
      1.5,
      -0.5,
      '',
      4294967296,
      1e20,
      '99999999999999999999',
      '100000000000000000000',
      '1e3',
      ' 1',
      'Z',
      '10',
      '9',
      true,
      false,
      'true',
    ]
    var ordered = [
      -1,
      -0.5,
      0,
      1.5,
      9,
      10,
      100,
      4294967296,
      1e20,
      false,
      true,
      '',
      ' 1',
      '07',
      '10',
      '100000000000000000000',
      '1e3',
      '9',
      '99999999999999999999',
      'Z',
      'true',
      'x',
      'y',
      '*',
    ].map((value) => JSON.stringify(value))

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
      order.forEach((value) => pm.add({ k: value }, JSON.stringify(value)))

      assert.deepStrictEqual(data(pm.list()), ordered)
      assert.deepStrictEqual(data(pm.list({ k: '*' })), ordered)
      assert.deepStrictEqual(
        pm.list().map((entry) => JSON.stringify(entry.pattern.k)),
        ordered,
      )
    }

    // Each key's values are in that order, and a pattern comes before
    // those that begin with its pairs.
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
    assert.equal(root.remove({}), true)
    assert.equal(root.find({}), null)
    assert.equal(root.find({ a: 1 }), 'A')
    assert.equal(root.remove({}), false)

    // Removing a pattern that was never added changes nothing, and answers
    // false. Before, it could clear a shorter pattern.
    var pm = Patrun().add({ a: 1 }, 'A').add({ a: 1, b: 2 }, 'AB')
    var before = pm.toTree()
    ;[
      { a: 1, c: 3 },
      { a: 1, b: 2, c: 3 },
      { a: 1, b: 3 },
      { a: 2 },
      { b: 2 },
      { a: '*' },
      {},
    ].forEach(function (pattern) {
      assert.equal(pm.remove(pattern), false, JSON.stringify(pattern))
      assert.equal(pm.toTree(), before, JSON.stringify(pattern))
    })
    assert.equal(pm.find({ a: 1 }), 'A')
    assert.equal(pm.find({ a: 1, b: 2 }), 'AB')

    // A pattern is removed by its own pairs, in any order, and in their
    // types: the text of a number is not the number.
    assert.equal(pm.remove({ b: '2', a: '1' }), false)
    assert.equal(pm.remove({ b: 2, a: '1' }), false)
    assert.equal(pm.toTree(), before)
    assert.equal(pm.remove({ b: 2.0, a: 1 }), true)
    assert.equal(pm.find({ a: 1, b: 2 }), 'A')
    assert.equal(pm.remove({ a: 1 }), true)
    assert.equal(pm.find({ a: 1, b: 2 }), null)
    assert.equal(pm.toTree(), Patrun().toTree())

    // A matcher's value is removed as the value it is.
    var matchers = Patrun({ gex: true, interval: true })
    matchers.add({ a: 'x*' }, 'GLOB')
    matchers.add({ a: 'x1' }, 'EXACT')
    matchers.add({ a: '*' }, 'STAR')
    matchers.add({ n: '>10' }, 'OVER')
    matchers.add({ n: '<=10' }, 'UNDER')

    assert.equal(matchers.remove({ a: 'x?' }), false)
    assert.equal(matchers.find({ a: 'x2' }), 'GLOB')
    assert.equal(matchers.remove({ a: 'x*' }), true)
    assert.equal(matchers.find({ a: 'x2' }), 'STAR')
    assert.equal(matchers.find({ a: 'x1' }), 'EXACT')
    assert.equal(matchers.remove({ a: '*' }), true)
    assert.equal(matchers.find({ a: 'x2' }), null)
    assert.equal(matchers.find({ a: 'x1' }), 'EXACT')

    assert.equal(matchers.remove({ n: '>11' }), false)
    assert.equal(matchers.find({ n: 20 }), 'OVER')
    assert.equal(matchers.remove({ n: '>10' }), true)
    assert.equal(matchers.find({ n: 20 }), null)
    assert.equal(matchers.find({ n: 5 }), 'UNDER')

    assert.equal(
      matchers.toTree(),
      Patrun({ gex: true, interval: true })
        .add({ a: 'x1' }, 'EXACT')
        .add({ n: '<=10' }, 'UNDER')
        .toTree(),
    )
  })

  it('data-that-collects', async () => {
    // The customizer that kept several items at one pattern was removed.
    // The same is done with an array as the data, which get gives back.
    var many = Patrun()
    function push(pattern, item) {
      var items = many.get(pattern)
      if (null === items) many.add(pattern, (items = []))
      items.push(item)
    }
    function pop(pattern) {
      var items = many.get(pattern)
      if (null === items) return
      items.pop()
      if (0 === items.length) many.remove(pattern)
    }

    push({ a: 1 }, 'A')
    push({ a: 1 }, 'B')
    push({ b: 1 }, 'C')
    assert.deepStrictEqual(many.find({ a: 1 }), ['A', 'B'])

    pop({ a: 1, c: 1 })
    assert.deepStrictEqual(many.find({ a: 1 }), ['A', 'B'])

    pop({ a: 1 })
    assert.deepStrictEqual(many.find({ a: 1 }), ['A'])
    pop({ a: 1 })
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
    assert.deepStrictEqual(pm.collect({ a: 12 }), ['SECOND'])
  })
  it('tojson-and-tree-text', async () => {
    // The text of toTree, and the entries of toJSON, depend on the patterns
    // alone, and not on the order in which they were added.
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

        // Removing a pattern and adding it again changes nothing either.
        assert.equal(pm.remove({ a: 'x' }), true)
        pm.add({ a: 'x' }, 'X')

        texts.push(pm.toTree(), JSON.stringify(pm), pm.toString())
      })

      for (var ti = 3; ti < texts.length; ti++) {
        assert.equal(texts[ti], texts[ti % 3])
      }

      // Every value is there, also one named __proto__.
      var json = JSON.parse(texts[1])
      assert.deepStrictEqual(json[0], { pattern: {}, data: 'ROOT' })
      assert.deepStrictEqual(
        Object.keys(json[1].pattern),
        ['__proto__'],
      )
      assert.ok(texts[0].includes('\n__proto__:\n y -> <KEY>'))
      assert.ok(texts[0].includes('__proto__ -> <PROTO>'))
    })

    // The entries are in the order of list: the numbers, then the
    // booleans, then the strings, then the star. Each value is written in
    // its type.
    var plain = Patrun()
    ;['x', '*', 10, 9, 'b', '100', '-1', true, -1].forEach((val) =>
      plain.add({ a: val }, val),
    )
    assert.equal(
      JSON.stringify(plain),
      '[{"pattern":{"a":-1},"data":-1},{"pattern":{"a":9},"data":9},' +
        '{"pattern":{"a":10},"data":10},{"pattern":{"a":true},"data":true},' +
        '{"pattern":{"a":"-1"},"data":"-1"},{"pattern":{"a":"100"},"data":"100"},' +
        '{"pattern":{"a":"b"},"data":"b"},{"pattern":{"a":"x"},"data":"x"},' +
        '{"pattern":{"a":"*"},"data":"*"}]',
    )
    assert.deepStrictEqual(plain.toJSON(), plain.list())
  })

  it('tojson-any-order', async () => {
    // Over random sets of patterns, with exact values, globs, intervals
    // and stars, and with and without a key order: the same patterns
    // added in another order give the same text, and the entries of
    // toJSON make the same router again.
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
      .concat([1, 2, 10, 1.5, -0, true, false])
    var optsets = [
      {},
      { gex: true },
      { interval: true },
      { gex: true, interval: true },
      { gex: true, interval: true, order: ['srv', 'role'] },
      { order: ['cmd'] },
      { gex: ['a', 'srv'], interval: ['b', '__proto__'] },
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

      var one = build(opts, adds)
      var want = one.toTree()
      var json = JSON.stringify(one)
      var other = build(opts, shuffle(adds))
      assert.equal(other.toTree(), want)
      assert.equal(JSON.stringify(other), json)
      assert.equal(other.toString(), one.toString())

      var again = Patrun(opts)
      JSON.parse(json).forEach((entry) => again.add(entry.pattern, entry.data))
      assert.equal(again.toTree(), want)
      assert.equal(JSON.stringify(again), json)
    }
  })

  it('tojson-in-stringify', async () => {
    // JSON.stringify calls the toJSON of a router that it comes to, with
    // the key that the router is the value of. toJSON gives the entries,
    // whatever it is called with, so the router is written once as them.
    // Before, it gave the tree as text, which was then written as a
    // string.
    var pm = Patrun({ gex: true })
      .add({ a: 1 }, 'A')
      .add({ a: 1, b: 2 }, 'AB')
      .add({ a: 'x*' }, 'G')
    var entries = pm.list()

    assert.deepStrictEqual(pm.toJSON(), entries)
    assert.notEqual(pm.toJSON(), pm.toJSON())
    assert.equal(JSON.stringify(pm), JSON.stringify(entries))
    assert.equal(JSON.stringify({ r: pm }), JSON.stringify({ r: entries }))
    assert.equal(JSON.stringify([pm, pm]), JSON.stringify([entries, entries]))
    assert.equal(
      JSON.stringify({ deep: { er: [pm] } }, null, 2),
      JSON.stringify({ deep: { er: [entries] } }, null, 2),
    )
    assert.equal(
      JSON.stringify({ 'not blank': pm, 0: pm }, null, '\t'),
      JSON.stringify({ 'not blank': entries, 0: entries }, null, '\t'),
    )
    assert.deepStrictEqual(JSON.parse(JSON.stringify({ r: pm })).r, [
      { pattern: { a: 1 }, data: 'A' },
      { pattern: { a: 1, b: 2 }, data: 'AB' },
      { pattern: { a: 'x*' }, data: 'G' },
    ])

    // Its arguments are not read: an indent is not one, nor is a key.
    ;[2, '  ', '\t', '', 0, null, 'r', '__proto__'].forEach(function (arg) {
      assert.deepStrictEqual(pm.toJSON(arg), entries)
    })

    // A change to what it gives changes nothing in the router.
    var given = pm.toJSON()
    given[0].pattern.a = 9
    given[0].data = 'CHANGED'
    assert.deepStrictEqual(pm.list(), entries)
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
