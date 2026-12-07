/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */
'use strict'

// How the values of the matchers rank for one key: the narrower of two
// globs, or of two intervals, comes first, every glob comes before every
// interval, and nothing depends on the order of adding. Shared cases for
// both ports are in data/rank.tsv; these go through every small glob and
// interval, and need JavaScript.

const { describe, it } = require('node:test')
const assert = require('node:assert')

var Patrun = require('..')
var Matchers = require('../dist/lib/matchers')
var { Gex } = require('gex')

var gm = new Matchers.GexMatcher()
var im = new Matchers.IntervalMatcher()

// Every word of up to max letters.
function words(alphabet, max) {
  var out = ['']
  var level = ['']
  for (var n = 1; n <= max; n++) {
    var next = []
    level.forEach(function (w) {
      alphabet.forEach(function (c) {
        next.push(w + c)
      })
    })
    out = out.concat(next)
    level = next
  }
  return out
}

// Small intervals of every form, over three numbers.
function intervals() {
  var nums = [0, 1, 2]
  var ops = ['=', '<', '<=', '>', '>=']
  var texts = new Set()
  nums.forEach(function (a) {
    ops.forEach((o) => texts.add(o + a))
    nums.forEach(function (b) {
      texts.add('[' + a + ',' + b + ']')
      texts.add('(' + a + ',' + b + ')')
      texts.add('[' + a + ',' + b + ')')
      texts.add('(' + a + ',' + b + ']')
      texts.add(a + '..' + b)
      ops.forEach(function (o) {
        ops.forEach(function (q) {
          texts.add(o + a + '&' + q + b)
          texts.add(o + a + '||' + q + b)
        })
      })
    })
  })
  return Array.from(texts)
}

// Numbers at, between and beyond the ends that the intervals have.
var probes = [
  -1e6, -1, -0.5, 0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 1e6,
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

describe('rank', function () {
  it('glob-counts', async () => {
    // What places a glob: its fixed characters, its ?s and its *s. ** is a
    // star itself and *? a question mark itself, read from the left.
    var counts = (glob) => Matchers.globrank(glob).map(Math.abs)

    assert.deepStrictEqual(counts('abc'), [3, 0, 0])
    assert.deepStrictEqual(counts('a*'), [1, 0, 1])
    assert.deepStrictEqual(counts('a?'), [1, 1, 0])
    assert.deepStrictEqual(counts('*a*'), [1, 0, 2])
    assert.deepStrictEqual(counts('a?c*'), [2, 1, 1])
    assert.deepStrictEqual(counts('**'), [1, 0, 0])
    assert.deepStrictEqual(counts('*?'), [1, 0, 0])
    assert.deepStrictEqual(counts('***'), [1, 0, 1])
    assert.deepStrictEqual(counts('**?'), [1, 1, 0])
    assert.deepStrictEqual(counts('*?*'), [1, 0, 1])
    assert.deepStrictEqual(counts('?*?'), [1, 1, 0])
    assert.deepStrictEqual(counts('****'), [2, 0, 0])
    assert.deepStrictEqual(counts('?'), [0, 1, 0])

    // A character outside the Basic Multilingual Plane is one character.
    assert.deepStrictEqual(counts('\u{1F600}*'), [1, 0, 1])
    assert.deepStrictEqual(counts('é�?'), [2, 1, 0])

    // The counts are what gex does: a glob takes no value shorter than
    // its fixed characters and ?s together.
    words(['a', 'b', '*', '?'], 4)
      .filter((glob) => /[*?]/.test(glob))
      .forEach(function (glob) {
        var count = counts(glob)
        var shortest = words(['a', 'b', '*', '?'], 4).find(
          (val) => null != Gex(glob).on(val),
        )
        assert.equal(shortest.length, count[0] + count[1], glob)
      })
  })

  it('narrower-glob-first', async () => {
    // Every glob of up to four characters over a, b, * and ?, against
    // every value of up to six. Where one glob takes only values that the
    // other takes too, it comes first.
    var alphabet = ['a', 'b', '*', '?']
    var values = words(alphabet, 6)
    var globs = words(alphabet, 4)
      .filter((glob) => /[*?]/.test(glob) && '*' !== glob)
      .map(function (glob) {
        var re = Gex(glob).re()
        return {
          glob: glob,
          mv: gm.make('k', glob),
          takes: values.map((val) => (re.test(val) ? '1' : '0')).join(''),
        }
      })

    assert.equal(globs.length, 309)

    var nested = 0

    for (var i = 0; i < globs.length; i++) {
      for (var j = i + 1; j < globs.length; j++) {
        var a = globs[i]
        var b = globs[j]

        // Any two come one way or the other.
        var ab = Matchers.mvcmp(a.mv, b.mv)
        var ba = Matchers.mvcmp(b.mv, a.mv)
        assert.ok(
          0 !== ab && Math.sign(ab) === -Math.sign(ba),
          a.glob + ' ' + b.glob,
        )

        var ainb = true
        var bina = true
        for (var k = 0; k < values.length && (ainb || bina); k++) {
          if ('1' === a.takes[k] && '0' === b.takes[k]) ainb = false
          if ('1' === b.takes[k] && '0' === a.takes[k]) bina = false
        }

        // No two of these globs take the same values.
        assert.ok(!(ainb && bina), a.glob + ' ' + b.glob)

        if (ainb || bina) {
          nested++
          assert.ok(
            ainb ? ab < 0 : ba < 0,
            (ainb ? a.glob : b.glob) + ' is inside ' + (ainb ? b.glob : a.glob),
          )
        }
      }
    }

    assert.equal(nested, 4958)
  })

  it('narrower-interval-first', async () => {
    // Every small interval. Where one takes only numbers that the other
    // takes too, it comes first.
    var items = []
    intervals().forEach(function (text) {
      var mv = im.make('k', text)
      if (!mv) return

      var takes = probes.map((n) => mv.match(String(n)))

      // The pieces say what the interval takes.
      var pieces = Matchers.intervalpieces(mv.meta)
      probes.forEach(function (n, at) {
        var inside = pieces.some(
          (p) =>
            (p[0] < n || (p[0] === n && p[2])) &&
            (n < p[1] || (p[1] === n && p[3])),
        )
        assert.equal(inside, takes[at], text + ' at ' + n)
      })

      items.push({ text: text, mv: mv, takes: takes })
    })

    assert.equal(items.length, 510)

    var nested = 0
    var samenumbers = 0
    var samepattern = 0

    for (var i = 0; i < items.length; i++) {
      for (var j = i + 1; j < items.length; j++) {
        var a = items[i]
        var b = items[j]

        // Any two come one way or the other, unless they are one pattern:
        // the same tests on the same numbers, however written.
        var ab = Matchers.mvcmp(a.mv, b.mv)
        var ba = Matchers.mvcmp(b.mv, a.mv)
        var same = a.mv.same(b.mv)
        assert.equal(0 === ab, same, a.text + ' ' + b.text)
        assert.equal(Math.sign(ab), -Math.sign(ba), a.text + ' ' + b.text)

        var ainb = a.takes.every((t, k) => !t || b.takes[k])
        var bina = b.takes.every((t, k) => !t || a.takes[k])

        if (ainb && bina) {
          samenumbers++
          if (same) samepattern++
          continue
        }

        // An interval that takes no number never matches, so where it
        // comes makes no difference.
        if (!a.takes.includes(true) || !b.takes.includes(true)) continue

        if (ainb || bina) {
          nested++
          assert.ok(
            ainb ? ab < 0 : ba < 0,
            (ainb ? a.text : b.text) + ' is inside ' + (ainb ? b.text : a.text),
          )
        }
      }
    }

    assert.equal(nested, 44671)

    // Intervals that take the same numbers are one pattern only when they
    // have the same tests: [1,1] and >=1&<=1 are, and =1 is another.
    assert.equal(samenumbers, 7705)
    assert.equal(samepattern, 462)
    assert.ok(im.make('k', '[1,1]').same(im.make('k', '>=1&<=1')))
    assert.ok(!im.make('k', '[1,1]').same(im.make('k', '=1')))
  })

  it('kinds-in-order', async () => {
    // Every glob comes before every interval, whatever each takes.
    var globs = ['a*', '?', '1*', '*.*', '??'].map((g) => gm.make('k', g))
    var ivs = ['=1', '[0,1]', '>5', '<0||>9', '<5||>1'].map((i) =>
      im.make('k', i),
    )

    globs.forEach(function (glob) {
      ivs.forEach(function (iv) {
        assert.ok(Matchers.mvcmp(glob, iv) < 0, glob.fix + ' ' + iv.fix)
        assert.ok(0 < Matchers.mvcmp(iv, glob), iv.fix + ' ' + glob.fix)
      })
    })

    // The kinds of interval: two ends, one way for ever, a gap, every
    // number. The lists are in order already.
    for (var i = 1; i < ivs.length; i++) {
      assert.ok(Matchers.mvcmp(ivs[i - 1], ivs[i]) < 0, ivs[i].fix)
    }

    // What places each: its kind, and what measures it within its kind.
    var place = (text) => Matchers.intervalplace(im.make('k', text).meta)
    var at = (kind, lo, hi, way, start, ends) => ({
      kind,
      lo,
      hi,
      way,
      start,
      ends,
    })

    assert.deepStrictEqual(place('[10,20]'), at(0, 10, 20, 0, 0, 2))
    assert.deepStrictEqual(place('(10,20)'), at(0, 10, 20, 0, 0, 0))
    assert.deepStrictEqual(place('=15'), at(0, 0, 0, 0, 0, 1))
    assert.deepStrictEqual(place('=1||=2'), at(0, 0, 0, 0, 0, 2))
    assert.deepStrictEqual(place('>10'), at(1, 0, 0, 0, -10, 0))
    assert.deepStrictEqual(place('>=10'), at(1, 0, 0, 0, -10, 1))
    assert.deepStrictEqual(place('<10'), at(1, 0, 0, 1, 10, 0))
    assert.deepStrictEqual(place('<10||>20'), at(2, 10, 20, 0, 0, 0))
    assert.deepStrictEqual(place('<=10||>20'), at(2, 10, 20, 0, 0, 1))
    assert.deepStrictEqual(place('<10||>5'), at(3, 0, 0, 0, 0, 0))
    assert.deepStrictEqual(place('<10||>=10'), at(3, 0, 0, 0, 0, 0))

    // No number at all: >20&<10.
    assert.deepStrictEqual(place('>20&<10'), at(0, 0, 0, 0, 0, 0))
  })

  it('lengths-that-round-the-same', async () => {
    // The length of an interval is one end less the other, and that is
    // not always a number that can be held. The lengths of [0,1] and
    // [1e-17,1] round to the same number, and those of intervals with very
    // large ends round to infinity. The narrower still comes first: such
    // lengths are compared exactly.
    function collected(texts, probe) {
      var out = []
      ;[texts, texts.slice().reverse()].forEach(function (order) {
        var pm = Patrun({ interval: true })
        order.forEach((text) => pm.add({ x: text }, text))
        out.push(pm.collect({ x: probe }))
      })
      assert.deepStrictEqual(out[0], out[1])
      return out[0]
    }

    assert.deepStrictEqual(collected(['[0,1]', '[1e-17,1]'], '0.5'), [
      '[1e-17,1]',
      '[0,1]',
    ])

    // ... though it takes more of its ends.
    assert.deepStrictEqual(collected(['(0,1]', '[1e-17,1]'], '0.5'), [
      '[1e-17,1]',
      '(0,1]',
    ])

    // Lengths too large to hold.
    assert.deepStrictEqual(
      collected(['[-1.5e308,1.5e308]', '[-1e308,1e308]'], '0'),
      ['[-1e308,1e308]', '[-1.5e308,1.5e308]'],
    )

    // With a gap, the longer gap is the narrower set.
    assert.deepStrictEqual(collected(['<-1e17||>1', '<-1e17||>2'], '5'), [
      '<-1e17||>2',
      '<-1e17||>1',
    ])

    // Lengths that are the same exactly still fall to the ends taken.
    assert.deepStrictEqual(
      collected(['[1e17,2e17]', '(1e17,2e17)'], '1.5e17'),
      ['(1e17,2e17)', '[1e17,2e17]'],
    )

    // Every interval of these forms over numbers that are far apart, very
    // close together, very large and very small. Where one takes only
    // numbers that the other takes too, it comes first. Which is inside
    // which is worked out from their ends, with no sums at all.
    var numbers = [
      '-1.5e308',
      '-1e308',
      '-1e17',
      '-1',
      '-1e-17',
      '-5e-324',
      '0',
      '5e-324',
      '1e-300',
      '1e-17',
      '0.1',
      '0.3',
      '1',
      '1.0000000000000002',
      '2',
      '1e17',
      '100000000000000016',
      '1e308',
      '1.5e308',
    ]
    var texts = []
    numbers.forEach(function (a, ai) {
      texts.push('>' + a, '>=' + a, '<' + a, '<=' + a, '=' + a)
      numbers.slice(ai + 1).forEach(function (b) {
        texts.push(
          '[' + a + ',' + b + ']',
          '(' + a + ',' + b + ')',
          '[' + a + ',' + b + ')',
        )
        texts.push(
          '(' + a + ',' + b + ']',
          '<' + a + '||>' + b,
          '<=' + a + '||>=' + b,
        )
      })
    })

    // Whether every number of one set of pieces is in another.
    function inside(as, bs) {
      return as.every((a) =>
        bs.some(
          (b) =>
            (b[0] < a[0] || (b[0] === a[0] && (b[2] || !a[2]))) &&
            (a[1] < b[1] || (a[1] === b[1] && (b[3] || !a[3]))),
        ),
      )
    }

    var items = texts.map(function (text) {
      var mv = im.make('k', text)
      assert.ok(mv, text)
      return { text: text, mv: mv, pieces: Matchers.intervalpieces(mv.meta) }
    })

    assert.equal(items.length, 1121)

    var nested = 0

    for (var i = 0; i < items.length; i++) {
      for (var j = i + 1; j < items.length; j++) {
        var a = items[i]
        var b = items[j]
        var ab = Matchers.mvcmp(a.mv, b.mv)
        var ba = Matchers.mvcmp(b.mv, a.mv)

        assert.ok(
          0 !== ab && Math.sign(ab) === -Math.sign(ba),
          a.text + ' ' + b.text,
        )

        var ainb = inside(a.pieces, b.pieces)
        var bina = inside(b.pieces, a.pieces)

        if (ainb !== bina) {
          nested++
          if (!(ainb ? ab < 0 : ba < 0)) {
            assert.fail(
              (ainb ? a.text : b.text) +
                ' is inside ' +
                (ainb ? b.text : a.text),
            )
          }
        }
      }
    }

    assert.equal(nested, 218500)

    // The order is one order: over a sample, whatever comes before a
    // second that comes before a third comes before the third.
    var sample = items.filter((item, at) => 0 === at % 9)
    sample.forEach(function (x) {
      sample.forEach(function (y) {
        sample.forEach(function (z) {
          if (
            Matchers.mvcmp(x.mv, y.mv) < 0 &&
            Matchers.mvcmp(y.mv, z.mv) < 0
          ) {
            assert.ok(
              Matchers.mvcmp(x.mv, z.mv) < 0,
              [x.text, y.text, z.text].join(' '),
            )
          }
        })
      })
    })
  })

  it('any-order-of-adding', async () => {
    // The tree, and so every answer, depends on the patterns and not on
    // the order in which they were added.
    // No two of these are one pattern. Two spellings of one interval
    // would be, and then the later add holds the data: see spellings.
    var values = [
      'a*',
      'ab*',
      '*a',
      '*a*',
      'a?',
      '??',
      '?',
      'a*b',
      '**',
      '*?',
      'ab',
      'a',
      '*',
      '=1',
      '[1,1]',
      '>0',
      '>=0',
      '<5',
      '[0,2]',
      '(0,2)',
      '0..3',
      '<0||>1',
      '<1||>0',
      '1',
      '1.5',
      '>1e0',
      '1*',
      '?.5',
    ]
    var queries = [
      'a',
      'ab',
      'abc',
      'ba',
      'b',
      '1',
      '1.5',
      '2',
      '0',
      '-1',
      '*',
      '?',
      '',
      '10',
      '2.5',
    ]

    function answers(pm) {
      var out = [pm.toString(), pm.toTree(), pm.toJSON()]
      out.push(pm.list().map((found) => [found.pattern, found.data]))
      queries.forEach(function (val) {
        out.push(pm.find({ a: val }), pm.findExact({ a: val }))
        out.push(
          pm.collect({ a: val }),
          pm.collect({ a: val, b: 1 }),
        )
        out.push(pm.collectExact({ a: val, b: 1 }))
      })
      return out
    }

    ;[{ gex: true }, { interval: true }, { gex: true, interval: true }].forEach(
      function (opts) {
        var first

        for (var run = 0; run < 12; run++) {
          var pm = Patrun(opts)

          shuffled(values).forEach(function (val) {
            pm.add({ a: val }, 'A:' + val)
            pm.add({ a: val, b: 1 }, 'AB:' + val)
          })

          // Removing and adding again changes nothing either.
          shuffled(values)
            .slice(0, 6)
            .forEach(function (val) {
              pm.remove({ a: val })
              pm.add({ a: val }, 'A:' + val)
            })

          var got = answers(pm)
          first = first || got
          assert.deepStrictEqual(got, first)
        }

        // The matchers' values of the key are listed in order.
        var one = Patrun(opts)
        shuffled(values).forEach((val) => one.add({ a: val }, val))
        var ga = one
          .list()
          .map(
            (found) =>
              ('*' !== found.pattern.a &&
                ((opts.gex && gm.make('a', found.pattern.a)) ||
                  (opts.interval && im.make('a', found.pattern.a)))) ||
              null,
          )
          .filter((mv) => null !== mv)
        assert.ok(3 < ga.length)
        for (var i = 1; i < ga.length; i++) {
          assert.ok(Matchers.mvcmp(ga[i - 1], ga[i]) < 0, ga[i].fix)
        }
      },
    )
  })

  it('find-takes-the-first-in-order', async () => {
    // Over random sets of globs and intervals for one key: find gives the
    // first, in the order of the values, of those that take the query's
    // value, and collect gives them all in that order.
    var pool = [
      'a*',
      'ab*',
      '*a',
      '*b',
      '*a*',
      'a?',
      '??',
      '?',
      'a*b',
      '?b',
      '1*',
      '*1',
      '1?',
      '=1',
      '=10',
      '[1,1]',
      '>0',
      '>=1',
      '<5',
      '[0,2]',
      '(0,2)',
      '[1,20]',
      '<0||>1',
      '>5',
      '[10,10]',
      '10..12',
    ]
    var queries = [
      'a',
      'ab',
      'abb',
      'ba',
      'b',
      '1',
      '10',
      '11',
      '2',
      '0',
      '-1',
      'x1',
      '1.5',
    ]

    for (var run = 0; run < 200; run++) {
      var pm = Patrun({ gex: true, interval: true })
      var chosen = shuffled(pool).slice(0, 2 + below(10))

      chosen.forEach((val) => pm.add({ k: val }, val))

      var mvs = chosen
        .map((val) => gm.make('k', val) || im.make('k', val))
        .sort(Matchers.mvcmp)

      queries.forEach(function (val) {
        var want = mvs.filter((mv) => mv.match(val)).map((mv) => mv.fix)

        assert.deepStrictEqual(pm.collect({ k: val }), want, val)
        assert.equal(pm.find({ k: val }), 0 < want.length ? want[0] : null, val)
      })
    }
  })

  it('list-with-matchers', async () => {
    // list gives every pattern that holds data, those with a glob or an
    // interval among them. Before, it left them out.
    var pm = Patrun({ gex: true, interval: true })
    pm.add({ a: '*' }, 'STAR')
      .add({ a: '>5' }, 'OVER')
      .add({ a: 'x*', b: 1 }, 'GLOB-B')
      .add({ a: 'x' }, 'X')
      .add({ a: 'x*' }, 'GLOB')
      .add({ a: '[1,5]' }, 'RANGE')
      .add({ a: 10 }, 'TEN')
      .add({ b: 1 }, 'B')

    var listed = (part, exact) =>
      (exact ? pm.listExact(part) : pm.list(part)).map((found) => [
        found.pattern,
        found.data,
      ])

    // For one key: the exact values, whole numbers first, then the globs,
    // then the intervals, then the star.
    assert.deepStrictEqual(listed(), [
      [{ a: '10' }, 'TEN'],
      [{ a: 'x' }, 'X'],
      [{ a: 'x*' }, 'GLOB'],
      [{ a: 'x*', b: '1' }, 'GLOB-B'],
      [{ a: '[1,5]' }, 'RANGE'],
      [{ a: '>5' }, 'OVER'],
      [{ a: '*' }, 'STAR'],
      [{ b: '1' }, 'B'],
    ])

    // A value of the partial pattern asks for that glob or interval
    // itself. It is never a test of other values.
    assert.deepStrictEqual(listed({ a: 'x*' }), [
      [{ a: 'x*' }, 'GLOB'],
      [{ a: 'x*', b: '1' }, 'GLOB-B'],
    ])
    assert.deepStrictEqual(listed({ a: 'x*' }, true), [[{ a: 'x*' }, 'GLOB']])
    assert.deepStrictEqual(listed({ a: 'x' }), [[{ a: 'x' }, 'X']])
    assert.deepStrictEqual(listed({ a: 'xy' }), [])
    assert.deepStrictEqual(listed({ a: '?' }), [])
    assert.deepStrictEqual(listed({ a: '>5' }), [[{ a: '>5' }, 'OVER']])
    assert.deepStrictEqual(listed({ a: '>6' }), [])
    assert.deepStrictEqual(listed({ a: 7 }), [])

    // An interval is asked for by any of its spellings.
    assert.deepStrictEqual(listed({ a: '1..5' }), [[{ a: '[1,5]' }, 'RANGE']])
    assert.deepStrictEqual(listed({ a: '>=1&<=5' }), [
      [{ a: '[1,5]' }, 'RANGE'],
    ])
    assert.deepStrictEqual(listed({ a: '[1,5)' }), [])

    // The star asks only that a pattern has the key.
    assert.deepStrictEqual(
      listed({ a: '*' }).map((entry) => entry[1]),
      ['TEN', 'X', 'GLOB', 'GLOB-B', 'RANGE', 'OVER', 'STAR'],
    )
    assert.deepStrictEqual(
      listed({ a: '*' }, true).map((entry) => entry[1]),
      ['TEN', 'X', 'GLOB', 'RANGE', 'OVER', 'STAR'],
    )
    assert.deepStrictEqual(listed({ a: '*', b: 1 }), [
      [{ a: 'x*', b: '1' }, 'GLOB-B'],
    ])

    // A pattern left holding nothing is not listed, and what it leads to
    // still is.
    pm.remove({ a: 'x*' })
    assert.deepStrictEqual(listed({ a: 'x*' }), [
      [{ a: 'x*', b: '1' }, 'GLOB-B'],
    ])

    // What list gives can be added to another router, which then lists
    // the same.
    var copy = Patrun({ gex: true, interval: true })
    pm.list().forEach((found) => copy.add(found.pattern, found.data))
    assert.deepStrictEqual(
      copy.list().map((found) => [found.pattern, found.data]),
      listed(),
    )
    assert.equal(copy.toString(), pm.toString())

    // With no matcher on, the same texts are exact values.
    var plain = Patrun()
    plain
      .add({ a: 'x*' }, 'TEXT')
      .add({ a: '>5' }, 'MORE-TEXT')
      .add({ a: 'x' }, 'X')
    assert.deepStrictEqual(
      plain.list().map((found) => found.data),
      ['MORE-TEXT', 'X', 'TEXT'],
    )
    assert.equal(plain.find({ a: 'xy' }), null)
    assert.equal(plain.find({ a: 'x*' }), 'TEXT')
  })

  it('spellings', async () => {
    // One interval written in two ways is one pattern. It holds the data
    // of the latest add, and is shown as it was last written.
    var pm = Patrun({ interval: true })
    pm.add({ n: '[0,1]' }, 'FIRST')
    assert.equal(pm.toString(), 'n~[0,1] -> <FIRST>')

    pm.add({ n: '>=0&<=1' }, 'SECOND')
    assert.equal(pm.find({ n: 0.5 }), 'SECOND')
    assert.equal(pm.toString(), 'n~>=0&<=1 -> <SECOND>')
    assert.deepStrictEqual(pm.list(), [
      { pattern: { n: '>=0&<=1' }, data: 'SECOND' },
    ])
    assert.equal(pm.toTree(), '\nn:\n >=0&<=1 ~> <SECOND>')

    // It is removed by any of its spellings, and is then gone.
    assert.equal(pm.remove({ n: '0..1' }), true)
    assert.equal(pm.remove({ n: '[0,1]' }), false)
    assert.equal(pm.find({ n: 0.5 }), null)
    assert.deepStrictEqual(pm.list(), [])
    assert.equal(pm.toTree(), Patrun({ interval: true }).toTree())

    // Its place does not depend on how it is written. These have the same
    // length, 10, and the same ends taken, so they come by their numbers,
    // [0,10] first, whichever spelling each has.
    ;[
      ['[0,10]', '[5,15]'],
      ['0..10', '5..15'],
      ['>=0&<=10', '[5,15]'],
      ['<=10&>=0', '>=5,<=15'],
      ['[ 0 , 1e1 ]', '[5.0,15.0]'],
    ].forEach(function (pair) {
      ;[pair, pair.slice().reverse()].forEach(function (order) {
        var two = Patrun({ interval: true })
        order.forEach((text) => two.add({ n: text }, text))
        assert.deepStrictEqual(
          two.collect({ n: 7 }),
          pair,
          pair.join(' '),
        )
      })
    })

    // Globs are known by their text alone.
    var pg = Patrun({ gex: true })
    pg.add({ a: 'a*' }, 'ONE')
      .add({ a: 'a*' }, 'TWO')
      .add({ a: 'a**' }, 'STAR-ITSELF')
    assert.deepStrictEqual(
      pg.list().map((found) => [found.pattern.a, found.data]),
      [
        ['a**', 'STAR-ITSELF'],
        ['a*', 'TWO'],
      ],
    )
  })
})
