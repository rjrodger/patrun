/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */

// The example of "Use it from TypeScript" in the README, which must
// compile as it is written there. Nothing here is run.

import patrun from '../..'
import type { PatrunRouter } from '../..'

const tax: PatrunRouter<number> = patrun<number>({ order: ['country'] })

tax.add({ country: 'IE' }, 0.25).add({ country: 'IE', type: 'food' }, 0.048)

const rate: number | null = tax.find({ country: 'IE', type: 'food' })
const rates: number[] = tax.find({ country: 'IE' }, false, true)
void rate
void rates

// @ts-expect-error does not compile: the data is a number
tax.add({ country: 'IE' }, 'high')
// @ts-expect-error does not compile: a value is not an array
tax.add({ country: ['IE'] }, 0.25)

// A customizer whose function changes what find answers gives that as a
// second type: this matcher holds strings and finds lists of them.
const many = patrun<string, string[]>(function (pattern, data) {
  const items: string[] = this.find(pattern, true) || []
  if (null != data) {
    items.push(data)
  }

  return {
    find: () => items,
    remove: () => {
      items.pop()
      return 0 === items.length
    },
  }
})

many.add({ a: 1 }, 'A').add({ a: 1 }, 'B')
const found: string[] | null = many.find({ a: 1 })
void found
