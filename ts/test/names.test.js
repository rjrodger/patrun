/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */
'use strict'

// The names that this port shares with the definition and the Go port:
// findExact, collect and collectExact are methods, as they are there. The
// flags of find that they name, and the earlier spelling findexact, still
// answer the same. An entry of list names its pattern `pattern`.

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

    // The earlier spelling, and the flags, are still there.
    assert.equal(pm.findexact({ a: 1, b: 1 }), 'AB')
    assert.equal(pm.find({ a: 1, b: 1 }, true), 'AB')
    assert.deepEqual(pm.find({ a: 1, b: 1 }, false, true), [
      'ROOT',
      'A',
      'AB',
      'SB',
    ])
    assert.deepEqual(pm.find({ a: 1, b: 1 }, true, true), ['AB', 'SB'])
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

        assert.strictEqual(
          pm.findExact(query),
          pm.find(query, true),
          'findExact' + where,
        )
        assert.strictEqual(
          pm.findexact(query),
          pm.findExact(query),
          'findexact' + where,
        )
        assert.deepStrictEqual(
          pm.collect(query),
          pm.find(query, false, true),
          'collect' + where,
        )
        assert.deepStrictEqual(
          pm.collectExact(query),
          pm.find(query, true, true),
          'collectExact' + where,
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

  it('methods-with-a-customizer', async () => {
    // find answers what the customizer's function gives, and so does
    // findExact. A collect gives the data as it was added, as it does by
    // the flag.
    var pm = Patrun(function (pattern, data) {
      return function (query, held) {
        return held.toUpperCase()
      }
    })
      .add({ a: 1 }, 'a')
      .add({ a: 1, b: 2 }, 'ab')

    assert.equal(pm.find({ a: 1, b: 2 }), 'AB')
    assert.equal(pm.findExact({ a: 1, b: 2 }), 'AB')
    assert.equal(pm.findExact({ a: 1, b: 2 }), pm.find({ a: 1, b: 2 }, true))
    assert.deepEqual(pm.collect({ a: 1, b: 2 }), ['a', 'ab'])
    assert.deepEqual(
      pm.collect({ a: 1, b: 2 }),
      pm.find({ a: 1, b: 2 }, false, true),
    )
    assert.deepEqual(pm.collectExact({ a: 1, b: 2 }), ['ab'])
    assert.deepEqual(
      pm.collectExact({ a: 1, b: 2 }),
      pm.find({ a: 1, b: 2 }, true, true),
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
    var names = ['find', 'findExact', 'findexact', 'collect', 'collectExact']
    for (var i = 0; i < names.length; i++) {
      assert.equal(typeof pm[names[i]], 'function', names[i])
      assert.ok(
        Object.prototype.hasOwnProperty.call(pm, names[i]),
        names[i],
      )
    }
  })

  it('an-entry-names-its-pattern', async () => {
    // Each entry of list has its pattern as `pattern`, its data, and the
    // customizer's function, if there is one. It has no other member:
    // the pattern was `match` before.
    var pm = Patrun().add({ a: 1 }, 'A').add({ a: 1, b: '*' }, 'AB').add({}, 'R')
    var entries = pm.list()

    assert.deepStrictEqual(entries, [
      { pattern: {}, data: 'R', find: void 0 },
      { pattern: { a: '1' }, data: 'A', find: void 0 },
      { pattern: { a: '1', b: '*' }, data: 'AB', find: void 0 },
    ])

    for (var i = 0; i < entries.length; i++) {
      assert.deepStrictEqual(Object.keys(entries[i]), ['pattern', 'data', 'find'])
      assert.equal('match' in entries[i], false)

      // A pattern that list gives is one that get can be asked for, and
      // that makes the same router again.
      assert.equal(pm.get(entries[i].pattern), entries[i].data)
    }

    var copy = Patrun()
    entries.forEach((entry) => copy.add(entry.pattern, entry.data))
    assert.equal(copy.toJSON(), pm.toJSON())

    // With a customizer, the entry has the function that find calls.
    var custom = Patrun(function () {
      return function (query, data) {
        return data + '!'
      }
    }).add({ a: 1 }, 'A')
    var entry = custom.list()[0]
    assert.deepStrictEqual(Object.keys(entry), ['pattern', 'data', 'find'])
    assert.deepStrictEqual(entry.pattern, { a: '1' })
    assert.equal(entry.find({ a: 1 }, entry.data), 'A!')
  })
})
