/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */

// Compile-only checks of the types that callers see. Nothing here is run:
// npm run test-types compiles it, and a line marked @ts-expect-error must
// fail to compile.

import make, { Patrun, Gex } from '../..'
import type {
  PatrunRouter,
  PatrunMaker,
  PatrunOptions,
  PatrunEntry,
  PatrunPattern,
  PatrunQuery,
  PatrunSubject,
  PatrunValue,
  PatrunCustomizer,
  PatrunFind,
  PatrunRemove,
} from '../..'

// With no options, called or made with new.
const plain: PatrunRouter = make()
const made: PatrunRouter = new Patrun()
const called: PatrunRouter = Patrun({ gex: true })
void made
void called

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

// @ts-expect-error the order is a list of keys
make({ order: 'srv' })
// @ts-expect-error a key is a string
make({ order: [1] })
// @ts-expect-error gex is on or off
make({ gex: 'yes' })
// @ts-expect-error there is no such option
make({ glob: true })

// Patterns have strings, numbers and booleans for values, and add can be
// chained.
const chained: PatrunRouter = plain
  .add({ a: 1 }, 'A')
  .add({ a: 'x', b: true }, 'AB')
  .add({ a: 1, c: null, d: undefined }, 'AC')
  .add({}, 'ROOT')
  .add({ a: 2 }, null)
  .add({ a: 3 })
void chained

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
plain.list(alias, true)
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
numbers.add({ a: 1 }, 1)
// @ts-expect-error the data is a number
numbers.add({ a: 2 }, 'two')

const found: number | null = numbers.find({ a: 1 })
const exact: number | null = numbers.find({ a: 1 }, true)
const same: number | null = numbers.findexact({ a: 1 })
const all: number[] = numbers.find({ a: 1 }, false, true)
const allexact: number[] = numbers.find({ a: 1 }, true, true)
const one: number | null = numbers.find({ a: 1 }, false, false)
const collecting: boolean = 0 < all.length
const either: number | null | number[] = numbers.find(
  { a: 1 },
  false,
  collecting,
)
// @ts-expect-error with collect, find answers a list
const notone: number | null = numbers.find({ a: 1 }, false, true)
// @ts-expect-error with a collect that is not known, find may answer a list
const notknown: number | null = numbers.find({ a: 1 }, false, collecting)

// The methods that name what the flags of find ask for.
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
void exact
void same
void all
void allexact
void one
void either
void notone
void notknown

// A query is any map.
numbers.find({ a: 1, b: { c: [1, 2] }, d: null })
numbers.findexact({ a: 1, b: { c: [1, 2] }, d: null })
// @ts-expect-error a query is a map
numbers.find('a:1')
// @ts-expect-error a query is a map
numbers.findexact(1)
// @ts-expect-error find is asked about a query
numbers.find()

numbers.remove({ a: 1 })
// @ts-expect-error remove takes a pattern
numbers.remove()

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

// list gives each pattern with its values as strings, and its data.
const entries: PatrunEntry<number>[] = numbers.list()
const part: PatrunPattern = { a: 1, b: '*' }
numbers.list(part)
numbers.list(part, true)
numbers.list(null)
const key: string = entries[0].pattern.a
const data: number = entries[0].data
void key
void data

// @ts-expect-error an entry's pattern is its pattern: it was match
entries[0].match

// What shows the tree.
const text: string = numbers.toString()
const formatted: string = numbers.toString((n: number) => 'n' + n)
const tree: string = numbers.toString(true)
const formattedtree: string = numbers.toString((n: number) => 'n' + n, true)
const inspected: string = numbers.inspect()
const json: string = numbers.toJSON()
const indented: string = numbers.toJSON(2)
const top: any = numbers.top()
void text
void formatted
void tree
void formattedtree
void inspected
void json
void indented
void top

// A customizer may change the pattern, and may give a function whose
// result find answers.
const tagging = make<string>(function (pattern, data) {
  pattern.tag = 'x'
  // add may be given no data, and the customizer is called all the same.
  const length: number = null == data ? 0 : data.length
  void length
})
tagging.add({ a: 1 }, 'A')

make<string>(function (pattern, data) {
  void pattern
  // @ts-expect-error the data may be null or undefined
  const length: number = data.length
  void length
})

const shouting = make<string, { shout: string }>(function (pattern, data) {
  void pattern
  void data
  return function (query, held) {
    const self: PatrunRouter<string, { shout: string }> = this
    void self
    void query
    return { shout: held.toUpperCase() }
  }
})
shouting.add({ a: 1 }, 'a')
const shout: { shout: string } | null = shouting.find({ a: 1 })
const quiet: string[] = shouting.find({ a: 1 }, false, true)
// findExact answers as find does, and a collect gives the data as it was
// added.
const shoutexact: { shout: string } | null = shouting.findExact({ a: 1 })
const quietall: string[] = shouting.collect({ a: 1 })
const quietexact: string[] = shouting.collectExact({ a: 1 })
// @ts-expect-error a collect gives the data, not what the function answers
const loud: { shout: string }[] = shouting.collect({ a: 1 })
void shoutexact
void quietall
void quietexact
void shout
void quiet

// get gives the data as it was added, and not what a customizer's find
// function would answer.
const added: string | null = shouting.get({ a: 1 })
void added
// @ts-expect-error the data is a string
const shouted: { shout: string } | null = shouting.get({ a: 1 })
void shouted

const keeping = make<string[]>(function () {
  return {
    find: (query, held) => held,
    remove: (pattern, held) => 0 === held.length,
  }
})
keeping.add({ a: 1 }, ['x'])

// A customizer may have the options as its own members.
const custom: PatrunCustomizer<string> = Object.assign(function () {}, {
  gex: true,
  order: ['srv'],
})
make(custom)

// The types by name.
const maker: PatrunMaker = Patrun
const value: PatrunValue = 1
const query: PatrunQuery = { a: [1] }
// The earlier name of PatrunQuery is the same type.
const earlier: PatrunSubject = query
const later: PatrunQuery = earlier
void later
const finder: PatrunFind<string, number> = function (asked, held) {
  void asked
  return held.length
}
const remover: PatrunRemove<string> = (removed, held) => '' === held
const counting = maker<string, number>(() => ({
  find: finder,
  remove: remover,
}))
const count: number | null = counting.add({ a: value }, 'x').find(query)
void count

// A router of no stated kind of data holds anything.
const anything = make()
anything.add({ a: 1 }, 1).add({ a: 2 }, 'two').add({ a: 3 }, { three: 3 })
const whatever: { three: number } = anything.find({ a: 3 })
void whatever

// The tree is there to be read.
const root = numbers.top()
const firstkey: string = root.k
void firstkey

// Gex is the glob library, as before.
const glob: boolean = null != Gex('a*').on('ab')
void glob
void ordered
