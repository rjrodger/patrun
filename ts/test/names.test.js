/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */
'use strict'

// The names that this port shares with the definition and the Go port:
// findExact, collect, collectExact, matches and listExact are methods, as
// they are there. The flags of find that they replaced are refused, and the
// earlier spelling findexact is gone. An entry of list names its pattern
// `pattern`.

const { describe, it } = require('node:test')
const assert = require('node:assert')

var Patrun = require('..')

// A small generator, so that a failure can be run again.
function rand(seed) {
  var state = seed >>> 0
  return function (n) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state % n
  }
}

const KEYS = ['a', 'b', 'c', 'd']
const VALUES = ['0', '1', '2', '*']

function randompairs(below, most, values) {
  var pairs = {}
  var count = below(most + 1)
  for (var i = 0; i < count; i++) {
    pairs[KEYS[below(KEYS.length)]] = values[below(values.length)]
  }
  return pairs
}

describe('names', function () {
  it('methods-answer-as-the-flags-of-find', async () => {
    var pm = Patrun()
      .add({}, 'ROOT')
      .add({ a: 1 }, 'A')
      .add({ a: 1, b: 1 }, 'AB')
      .add({ a: '*', b: 1 }, 'SB')

    assert.equal(pm.findExact({ a: 1, b: 1 }), 'AB')
    assert.equal(pm.findExact({ a: 1, b: 1, c: 1 }), null)
    assert.deepEqual(pm.collect({ a: 1, b: 1 }), ['ROOT', 'A', 'AB', 'SB'])
    assert.deepEqual(pm.collectExact({ a: 1, b: 1 }), ['AB', 'SB'])
    assert.deepEqual(pm.collect({ z: 1 }), ['ROOT'])
    assert.deepEqual(pm.collectExact({ z: 1 }), [])

    // The earlier spelling is gone, and the flags are refused, with a
    // message that names the methods that replace them.
    assert.equal(pm.findexact, void 0)
    var flags = /patrun: find: .*findExact, collect or collectExact/
    assert.throws(() => pm.find({ a: 1, b: 1 }, true), TypeError)
    assert.throws(() => pm.find({ a: 1, b: 1 }, true), flags)
    assert.throws(() => pm.find({ a: 1, b: 1 }, false, true), flags)
    assert.throws(() => pm.find({ a: 1, b: 1 }, true, true), flags)
    assert.throws(() => pm.find({ a: 1, b: 1 }, void 0, true), flags)
    assert.throws(() => pm.find({ a: 1, b: 1 }, null, true), flags)

    // Every value that set a flag is refused, so find is given to map
    // inside a function, as map passes more than the query.
    var queries = [{ a: 1, b: 1 }, { a: 1 }, { z: 1 }]
    assert.throws(() => queries.map(pm.find), flags)
    assert.throws(() => pm.find({ a: 1, b: 1 }, 1), flags)
    assert.throws(() => pm.find({ a: 1, b: 1 }, 0, 'x'), flags)
    assert.deepEqual(
      queries.map((query) => pm.find(query)),
      ['AB', 'A', 'ROOT'],
    )
    assert.equal(pm.find({ a: 1, b: 1 }, false), 'AB')
    assert.equal(pm.find({ a: 1, b: 1 }, 0, ''), 'AB')
  })

  it('methods-and-flags-agree-on-random-routers', async () => {
    var asked = 0
    for (var seed = 1; seed <= 200; seed++) {
      var below = rand(seed)
      var pm = Patrun({
        gex: 0 === seed % 3,
        interval: 0 === seed % 5,
        order: 0 === seed % 2 ? ['c', 'a'] : void 0,
      })
      var patterns = 1 + below(12)
      for (var pi = 0; pi < patterns; pi++) {
        pm.add(randompairs(below, 3, VALUES), 'P' + pi)
      }

      for (var qi = 0; qi < 40; qi++) {
        var query = randompairs(below, 4, ['0', '1', '2'])
        var where = ' seed ' + seed + ' ' + JSON.stringify(query)

        // The matches, with their patterns, are the matches of collect,
        // and the first is the find.
        var found = pm.matches(query)
        assert.deepStrictEqual(
          found.map((entry) => entry.data).sort(),
          pm.collect(query).slice().sort(),
          'matches' + where,
        )
        assert.strictEqual(
          pm.find(query),
          0 < found.length ? found[0].data : null,
          'find' + where,
        )

        // What ties the three together: the first of an exact collect is
        // the exact find, and every exact match is among the matches.
        var exact = pm.collectExact(query)
        var all = pm.collect(query)
        assert.strictEqual(
          pm.findExact(query),
          0 < exact.length ? exact[0] : null,
          'first' + where,
        )
        for (var ei = 0; ei < exact.length; ei++) {
          assert.ok(all.includes(exact[ei]), 'among' + where)
        }
        asked++
      }
    }
    assert.equal(asked, 8000)
  })

  it('a-customizer-is-refused', async () => {
    // The customizer, whose function find called in place of giving the
    // data, was removed: a function is no option.
    assert.throws(
      () =>
        Patrun(function (pattern, data) {
          return function (query, held) {
            return held.toUpperCase()
          }
        }),
      /patrun: the customiser was removed in version 10/,
    )
  })

  it('methods-with-what-is-no-query', async () => {
    var pm = Patrun().add({}, 'ROOT').add({ a: 1 }, 'A')

    var none = [void 0, null, 'a:1', 1, true, [], [1], new Map(), new Date(0)]
    for (var ni = 0; ni < none.length; ni++) {
      assert.equal(pm.findExact(none[ni]), null)
      assert.deepEqual(pm.collect(none[ni]), [])
      assert.deepEqual(pm.collectExact(none[ni]), [])
    }
  })

  it('methods-are-the-routers-own', async () => {
    // Each is a member of the router itself, as find is, so one router's
    // can be replaced without touching another's.
    var pm = Patrun()
    var names = [
      'add',
      'find',
      'findExact',
      'collect',
      'collectExact',
      'matches',
      'get',
      'remove',
      'list',
      'listExact',
      'toString',
      'toTree',
      'toJSON',
    ]
    for (var i = 0; i < names.length; i++) {
      assert.equal(typeof pm[names[i]], 'function', names[i])
      assert.ok(
        Object.prototype.hasOwnProperty.call(pm, names[i]),
        names[i],
      )
    }

    // And nothing else: the members of the earlier API are gone.
    assert.deepStrictEqual(Object.keys(pm).sort(), names.slice().sort())
  })

  it('an-entry-names-its-pattern', async () => {
    // Each entry of list has its pattern as `pattern` and its data. It
    // has no other member: the pattern was `match` before, and the
    // customizer's function was `find`.
    var pm = Patrun().add({ a: 1 }, 'A').add({ a: 1, b: '*' }, 'AB').add({}, 'R')
    var entries = pm.list()

    assert.deepStrictEqual(entries, [
      { pattern: {}, data: 'R' },
      { pattern: { a: '1' }, data: 'A' },
      { pattern: { a: '1', b: '*' }, data: 'AB' },
    ])

    for (var i = 0; i < entries.length; i++) {
      assert.deepStrictEqual(Object.keys(entries[i]), ['pattern', 'data'])
      assert.equal('match' in entries[i], false)

      // A pattern that list gives is one that get can be asked for, and
      // that makes the same router again.
      assert.equal(pm.get(entries[i].pattern), entries[i].data)
    }

    var copy = Patrun()
    entries.forEach((entry) => copy.add(entry.pattern, entry.data))
    assert.deepStrictEqual(copy.toJSON(), pm.toJSON())
    assert.equal(copy.toTree(), pm.toTree())

    // So do the entries of matches.
    var found = pm.matches({ a: 1, b: 2 })
    assert.deepStrictEqual(found, [
      { pattern: { a: '1', b: '*' }, data: 'AB' },
      { pattern: { a: '1' }, data: 'A' },
      { pattern: {}, data: 'R' },
    ])
    for (var fi = 0; fi < found.length; fi++) {
      assert.deepStrictEqual(Object.keys(found[fi]), ['pattern', 'data'])
    }
  })
})
