/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */
'use strict'

// What the package gives to each way of loading it.

const { describe, it } = require('node:test')
const assert = require('node:assert')

const path = require('node:path')
const { pathToFileURL } = require('node:url')

const patrun = require('..')

describe('module', function () {
  it('require', function () {
    // The module is the function that makes a matcher.
    assert.equal(typeof patrun, 'function')
    assert.equal(patrun().add({ a: 1 }, 'A').find({ a: 1 }), 'A')

    // Patrun makes one too, called or with new.
    const { Patrun, Gex } = patrun
    assert.equal(Patrun().add({ a: 1 }, 'A').find({ a: 1 }), 'A')
    assert.equal(new Patrun().add({ a: 1 }, 'A').find({ a: 1 }), 'A')
    assert.equal(new patrun().add({ a: 1 }, 'A').find({ a: 1 }), 'A')

    // The glob library that the gex option uses.
    assert.equal(Gex('a*').on('ab'), 'ab')
    assert.equal(Gex('a*').on('ba'), null)
  })

  it('default', function () {
    // A default import compiled without interop reads the member named
    // default, and one compiled with it takes the module itself, as it
    // is not marked as an ES module.
    assert.equal(patrun.default, patrun)
    assert.equal(patrun.__esModule, void 0)
  })

  it('import', async function () {
    const main = require.resolve('..')
    const ns = await import(pathToFileURL(path.resolve(main)).href)

    assert.equal(ns.default, patrun)
    assert.equal(ns.Patrun, patrun.Patrun)
    assert.equal(ns.Gex, patrun.Gex)
    assert.equal(ns.default().add({ a: 1 }, 'A').find({ a: 1 }), 'A')
  })
})
