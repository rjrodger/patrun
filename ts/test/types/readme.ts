/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */

// The example of "Use it from TypeScript" in the README, which must
// compile as it is written there. Nothing here is run.

import patrun from '../..'
import type { PatrunRouter } from '../..'

const tax: PatrunRouter<number> = patrun<number>({ order: ['country'] })

tax.add({ country: 'IE' }, 0.25).add({ country: 'IE', type: 'food' }, 0.048)

const rate: number | null = tax.find({ country: 'IE', type: 'food' })
const rates: number[] = tax.collect({ country: 'IE' })
void rate
void rates

// @ts-expect-error does not compile: the data is a number
tax.add({ country: 'IE' }, 'high')
// @ts-expect-error does not compile: a value is not an array
tax.add({ country: ['IE'] }, 0.25)

// A pattern that holds several items holds an array of them. The
// customizer that did this before, with a second type for what find
// answered, was removed in version 10.
const many = patrun<string[]>()
const items: string[] = many.get({ a: 1 }) || []
if (0 === items.length) many.add({ a: 1 }, items)
items.push('A', 'B')
const found: string[] | null = many.find({ a: 1 })
const cleared: boolean = many.remove({ a: 1 })
void found
void cleared
