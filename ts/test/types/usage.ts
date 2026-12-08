/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */

// Compile-only checks of the types that callers see. Nothing here is run:
// npm run test-types compiles it, and a line marked @ts-expect-error must
// fail to compile.

import make, { Patrun } from '../..'
import type {
  PatrunRouter,
  PatrunMaker,
  PatrunOptions,
  PatrunEntry,
  PatrunPattern,
  PatrunQuery,
  PatrunSubject,
  PatrunValue,
} from '../..'

// The glob library is not given: it is used inside.
// @ts-expect-error Gex is not exported
import { Gex } from '../..'
void Gex

// With no options, called or made with new.
const plain: PatrunRouter = make()
const made: PatrunRouter = new Patrun()
const called: PatrunRouter = Patrun({ gex: true })
const ismade: boolean = made instanceof Patrun && called instanceof make
void ismade

// The options.
const options: PatrunOptions = {
  gex: true,
  interval: true,
  order: ['srv', 'role'],
}
const ordered = make(options)
const fixed = ['srv'] as const
make({ order: fixed })
make(null)
make(undefined)

// A matcher may be given the keys it works on.
make({ gex: ['path'], interval: ['n', 'size'] })
make({ gex: fixed })
make({ gex: [] })

// An option that is undefined or null is not given.
make({ gex: undefined, interval: null, order: undefined })
const order: string[] | undefined = undefined
make({ gex: true, order })

// @ts-expect-error the order is a list of keys
make({ order: 'srv' })
// @ts-expect-error a key is a string
make({ order: [1] })
// @ts-expect-error gex is on or off, or a list of keys
make({ gex: 'yes' })
// @ts-expect-error a key that gex works on is a string
make({ gex: [1] })
// @ts-expect-error interval is on or off, or a list of keys
make({ interval: 1 })
// @ts-expect-error there is no such option
make({ glob: true })
// @ts-expect-error the customiser was removed: a function is no option
make(function () {})
// @ts-expect-error the options are a map
make('gex')

// Patterns have strings, numbers and booleans for values, and add can be
// chained.
const chained: PatrunRouter = plain
  .add({ a: 1 }, 'A')
  .add({ a: 'x', b: true }, 'AB')
  .add({}, 'ROOT')
void chained

// @ts-expect-error the data must be given: remove clears a pattern
plain.add({ a: 3 })
// @ts-expect-error the data is not null
plain.add({ a: 2 }, null)
// @ts-expect-error the data is not undefined
plain.add({ a: 2 }, undefined)
// @ts-expect-error a key has a value: it is not null
plain.add({ a: 1, c: null }, 'AC')
// @ts-expect-error a key has a value: it is not undefined
plain.add({ a: 1, d: undefined }, 'AD')
// @ts-expect-error a key is not a symbol
plain.add({ [Symbol('s')]: 1 }, 'S')
// @ts-expect-error a value is not an array
plain.add({ a: ['x'] }, 'A')
// @ts-expect-error a value is not an object
plain.add({ a: { b: 1 } }, 'A')
// @ts-expect-error a pattern is a map
plain.add('a:1', 'A')
// @ts-expect-error a pattern is not null
plain.add(null, 'A')
// @ts-expect-error a pattern is not an array
plain.add(['a', 1], 'A')
// @ts-expect-error a pattern is not a Map
plain.add(new Map([['a', 1]]), 'A')

// A pattern may be typed by an interface, an alias or a record, with
// members that may be missing, as well as written as a literal.
interface Route {
  role: string
  cmd?: string
  n: number
}
type Alias = { role: string; on: boolean }
const route: Route = { role: 'math', n: 1 }
const alias: Alias = { role: 'math', on: true }
const record: Record<string, string> = { role: 'math' }
const pattern: PatrunPattern = { role: 'math', n: 1 }
const fixedroute: Readonly<Route> = route
const loose: any = { role: 'math' }
plain.add(route, 'A').add(alias, 'A').add(record, 'A').add(pattern, 'A')
plain
  .add(fixedroute, 'A')
  .add(loose, 'A')
  .add({ ...route, cmd: 'x' }, 'A')
plain.remove(route)
plain.get(route)
plain.get(record)
plain.list(route)
plain.listExact(alias)
plain.find(route)

// One whose members are not all values is not a pattern.
interface Dated {
  role: string
  when: Date
}
const dated: Dated = { role: 'math', when: new Date() }
// @ts-expect-error a value is not a Date
plain.add(dated, 'A')
// @ts-expect-error a value is not a Date
plain.remove(dated)
// @ts-expect-error a value is not a Date
plain.get(dated)
// @ts-expect-error a value is not a Date
plain.list(dated)
// @ts-expect-error a value is not a Date
plain.listExact(dated)

class Doer {
  role = 'math'
  go() {
    return 1
  }
}
// @ts-expect-error an object with methods is not a pattern
plain.add(new Doer(), 'A')

// A router of one kind of data.
const numbers = make<number>()
numbers.add({ a: 1 }, 1).add({ a: 0 }, 0)
// @ts-expect-error the data is a number
numbers.add({ a: 2 }, 'two')
// @ts-expect-error the data is not null
numbers.add({ a: 2 }, null)

const found: number | null = numbers.find({ a: 1 })
// @ts-expect-error there may be none
const sure: number = numbers.find({ a: 1 })
void sure

// The flags of find were removed: findExact, collect and collectExact
// name what they asked for.
// @ts-expect-error find takes no exact flag
numbers.find({ a: 1 }, true)
// @ts-expect-error find takes no collect flag
numbers.find({ a: 1 }, false, true)
// @ts-expect-error findexact was the earlier spelling of findExact
numbers.findexact({ a: 1 })

// find is given to map inside a function: map passes more than a query,
// and find refuses a value where its flags were.
const each: (number | null)[] = [{ a: 1 }, { a: 2 }].map((query) =>
  numbers.find(query),
)
void each

const exactly: number | null = numbers.findExact({ a: 1 })
const collected: number[] = numbers.collect({ a: 1 })
const collectedexact: number[] = numbers.collectExact({ a: 1 })
// @ts-expect-error collect answers a list
const notlist: number | null = numbers.collect({ a: 1 })
// @ts-expect-error collectExact answers a list
const notexactlist: number | null = numbers.collectExact({ a: 1 })
// @ts-expect-error findExact answers one, or null
const notonly: number[] = numbers.findExact({ a: 1 })
// @ts-expect-error a query is a map
numbers.findExact('a:1')
// @ts-expect-error a query is a map
numbers.collect(1)
// @ts-expect-error collectExact is asked about a query
numbers.collectExact()
void exactly
void collected
void collectedexact
void found

// matches gives every pattern that matches, with its data, the most
// specific first.
const matched: PatrunEntry<number>[] = numbers.matches({ a: 1 })
const first: number = matched[0].data
const firstpattern: { [key: string]: PatrunValue } = matched[0].pattern
// @ts-expect-error an entry's values keep their types: not every one is a string
const firststrings: { [key: string]: string } = matched[0].pattern
void firststrings
// @ts-expect-error matches gives entries, not data
const matcheddata: number[] = numbers.matches({ a: 1 })
// @ts-expect-error matches is asked about a query
numbers.matches()
void first
void firstpattern
void matcheddata

// A query is any map.
numbers.find({ a: 1, b: { c: [1, 2] }, d: null })
numbers.findExact({ a: 1, b: { c: [1, 2] }, d: null })
numbers.matches({ a: 1, b: undefined })
// @ts-expect-error a query is a map
numbers.find('a:1')
// @ts-expect-error find is asked about a query
numbers.find()

// remove answers whether the pattern held data.
const removed: boolean = numbers.remove({ a: 1 })
void removed
// @ts-expect-error remove takes a pattern
numbers.remove()
// @ts-expect-error a key has a value
numbers.remove({ a: null })

// get gives the data held at exactly a pattern, or null.
const held: number | null = numbers.get({ a: 1, b: '*' })
void held
// @ts-expect-error there may be none
const never: number = numbers.get({ a: 1 })
void never
// @ts-expect-error get takes a pattern
numbers.get()
// @ts-expect-error a pattern is not a string
numbers.get('a:1')
// @ts-expect-error a value is not an array
numbers.get({ a: ['x'] })

// What compiles is not in every case what a function takes when it runs.
// To the types a query is any object, so an array or an instance of a
// class compiles, and matches nothing. An instance of a class with no
// methods compiles as a pattern, and add throws a TypeError for it.
class Fields {
  role = 'math'
}
numbers.find([1, 2])
numbers.find(new Fields())
numbers.add(new Fields(), 1)
// @ts-expect-error a partial pattern is not a string
numbers.list('a:1')
// @ts-expect-error a partial pattern is not an array
numbers.list(['a'])

// list gives each pattern with each value in its type, and its data.
const entries: PatrunEntry<number>[] = numbers.list()
const part: PatrunPattern = { a: 1, b: '*' }
numbers.list(part)
numbers.list(null)
numbers.list(undefined)
const key: string | number | boolean = entries[0].pattern.a
// @ts-expect-error a value of a pattern may be a number or a boolean
const keytext: string = entries[0].pattern.a
const data: number = entries[0].data
void key
void keytext
void data

// listExact is what list with exact was.
const exactentries: PatrunEntry<number>[] = numbers.listExact(part)
numbers.listExact()
numbers.listExact(null)
void exactentries
// @ts-expect-error list takes no exact flag: listExact is its name
numbers.list(part, true)

// @ts-expect-error an entry's pattern is its pattern: it was match
entries[0].match
// @ts-expect-error an entry has no find: the customiser was removed
entries[0].find

// What shows the patterns, and the tree.
const text: string = numbers.toString()
const formatted: string = numbers.toString((n: number) => 'n' + n)
const tree: string = numbers.toTree()
const formattedtree: string = numbers.toTree((n: number) => 'n' + n)
void text
void formatted
void tree
void formattedtree
// @ts-expect-error the tree is toTree
numbers.toString(true)
// @ts-expect-error the tree is toTree
numbers.toString((n: number) => 'n' + n, true)
// @ts-expect-error a formatter is given the data
numbers.toString((n: string) => n)
// @ts-expect-error inspect was removed: console.log shows the router
numbers.inspect()
// @ts-expect-error top was removed: the tree is not handed out
numbers.top()

// toJSON gives the entries, as list does.
const json: PatrunEntry<number>[] = numbers.toJSON()
const again = make<number>()
for (const entry of json) again.add(entry.pattern, entry.data)
// @ts-expect-error toJSON gives the entries, not text
const jsontext: string = numbers.toJSON()
void jsontext

// The types by name.
const maker: PatrunMaker = Patrun
const sameMaker: PatrunMaker = make
const value: PatrunValue = 1
const values: PatrunValue[] = ['x', 1, 1.5, true, false]
const anyvalue: string | number | boolean = values[0]
void anyvalue
// @ts-expect-error a value is not null
const novalue: PatrunValue = null
void novalue
// @ts-expect-error a value is not a bigint
const bigvalue: PatrunValue = BigInt(1)
void bigvalue
// @ts-expect-error a value is not an array
const listvalue: PatrunValue = [1]
void listvalue
// A pattern's values are of the three types, and a query's of any.
const typed: PatrunPattern = { s: 'x', n: 1, b: true }
// @ts-expect-error a value of a pattern is not undefined
const untyped: PatrunPattern = { u: undefined }
void typed
void untyped
const query: PatrunQuery = { a: [1] }
// The earlier name of PatrunQuery is the same type.
const earlier: PatrunSubject = query
const later: PatrunQuery = earlier
void later
void sameMaker
const count: number | null = maker<number>().add({ a: value }, 1).find(query)
void count

// A router of no stated kind of data holds anything, and what it gives
// is unknown until it is looked at.
const anything = make()
anything.add({ a: 1 }, 1).add({ a: 2 }, 'two').add({ a: 3 }, { three: 3 })
const whatever: unknown = anything.find({ a: 3 })
// @ts-expect-error the data is unknown, not any
const three: { three: number } = anything.find({ a: 3 })
// @ts-expect-error the data is never null, even when unknown
anything.add({ a: 4 }, null)
void whatever
void three

// The types that were removed.
// @ts-expect-error the customiser was removed
import type { PatrunCustomizer } from '../..'
// @ts-expect-error the customiser's find was removed
import type { PatrunFind } from '../..'
// @ts-expect-error the customiser's remove was removed
import type { PatrunRemove } from '../..'
// @ts-expect-error a router has one type parameter: there is no Found
type Two = PatrunRouter<string, number>

void ordered
