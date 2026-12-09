# Changes

What each release of the npm package changed. The Go module has its
own list in [go/CHANGELOG.md](https://github.com/rjrodger/patrun/blob/master/go/CHANGELOG.md).

## 11.0.0

A value keeps its type. The number `1` and the string `'1'` are two
values, and so are `true` and `'true'`: before, a number or a boolean
was stored and matched as its text. This breaks a caller that adds a
value of one type and asks with another, and a caller that reads the
patterns that `list` gives as strings. The Go module makes the same
change at the same time, as its 0.6.0.

### Changed: a value keeps its type

- `add`, `get`, `remove`, `list` and `listExact` hold each value of a
  pattern in its type, and `find`, `findExact`, `collect`,
  `collectExact` and `matches` match a query's value in its type. So
  `add({ a: 1 })` is not found by `find({ a: '1' })`, and
  `add({ a: 'true' })` is not found by `find({ a: true })`. Give the
  query the type that the pattern has: a value read from text, such as
  a header or a URL, is a string until the caller converts it.
- Numbers are equal as numbers: `1`, `1.0` and `1e0` are one value.
  `0` and `-0` are one value, and a pattern holds and gives it back as
  `0`.
- A glob takes strings only. The glob `1*` does not take the number
  `10`. Give the query a string where a glob is to match it.
- An interval takes numbers only. The interval `>5` does not take the
  string `'7'`, nor any string of digits. Give the query a number where
  an interval is to match it.
- A number or a boolean in a pattern is always an exact value, with
  `gex` or `interval` on or off. The star is the string `'*'` alone,
  and it takes a value of any type.
- `list`, `listExact`, `matches` and `toJSON` give each value of a
  pattern in its type: a number as a number, a boolean as a boolean.
  Before, every value came back as a string. Code that compares these
  values with strings compares them with values of their own type. A
  router made again from the entries of `toJSON`, after
  `JSON.stringify` and `JSON.parse`, holds the same values.
- JSON that 10.0.0 wrote holds every value as a string, so a router made
  from it holds strings, which a number or a boolean in a query does not
  find. Convert each value that was a number or a boolean as the
  entries are added again, or make the router from the program's own
  patterns and save it again.
- The `PatrunEntry` type has `{ [key: string]: PatrunValue }` for its
  pattern, where it had `{ [key: string]: string }`.

### Changed: the order of `list`

The values of one key come by type: the numbers first, in numeric
order, then `false` and `true`, then the strings, by code point. The
globs, the intervals and then the star come after them, as before. A
string of digits is a string, so `'10'` comes before `'2'`, and both
come after every number and boolean. Before, a string of digits came
first, in numeric order. `toString` and `toJSON` follow the order of
`list`, and `toTree` now lists the exact values of a key in that order
too.

### Changed: NaN and the infinities

`NaN`, `Infinity` and `-Infinity` are not values. In a pattern, `add`,
`get`, `remove`, `list` and `listExact` throw a `TypeError` for them,
as for `null`, and the message names the value: `... must be a string,
a number or a boolean, not NaN`. In a query, a key with one of them is
passed over, as a key with `null` is, so the star does not take it.
Before, `NaN` was the text `'NaN'`.

### Changed: how `toString` writes a value

`toString` and `toTree` write a value so that its type shows. A number
is written as `String` writes it, such as `1`, `1.5` or `1e+21`. A
boolean is written `true` or `false`. A string is written as its text,
in double quotes when the bare text would read as a number or a
boolean: `{ a: 1 }` is `a=1`, `{ a: '1' }` is `a="1"`, and
`{ a: 'true' }` is `a="true"`. A string such as `'1.0'` or `'01'`, which
no finite number is written as, keeps its bare text, and so do `'NaN'`
and `'Infinity'`. A string that begins with a double quote is written in
double quotes too, and nothing is escaped. So the three characters `"1"`
are written `a=""1""`, and a value written with a double quote first is
always a string. A glob or an interval, after the `~`, is written as it
is.

## 10.0.0

A breaking update of the API, made in the Go module at the same time,
as its 0.5.0. A mistake that was accepted in silence now throws a
`TypeError`. A call that had two meanings is now two methods. The
customiser and the router's tree are no longer given out. No answer of
`find` changes for a call that still works, with one exception: a
router that was given an array as `gex` or `interval`, as the notes on
the options say.

### Removed, and what replaces each

- **The customiser is removed.** `patrun(function (pattern, data) {...})`
  throws a `TypeError`. The `find` and `remove` functions that a
  customiser returned are gone with it, and a listed entry has no
  `find`. The types `PatrunCustomizer`,
  `PatrunFind` and `PatrunRemove` are removed, and so is the `Found`
  type parameter of `PatrunRouter`. To change what `find` gives, change
  the data it gives after the call. To hold many values at a pattern,
  add an array as the data, and change it with `get` and `add`.
- **The flags of `find` are removed.** `find(query, true)` is
  `findExact(query)`. `find(query, false, true)` is `collect(query)`.
  `find(query, true, true)` is `collectExact(query)`.
- `findexact` is removed. Its name is `findExact`.
- `list(part, true)` is removed. Its name is `listExact(part)`.
- `toString(true)` and `toString(formatter, true)` are removed. The tree
  text is `toTree()` and `toTree(formatter)`.
- `toJSON(indent)` and the tree as JSON are removed. `toJSON()` gives
  the entries, as `list()` does.
- `inspect()` is removed. `console.log(router)` shows the patterns.
- `top()` is removed. The tree is not given out. `list` gives every
  pattern with its data, and `toTree` shows the tree.
- `Gex` is no longer exported. The package still uses it for globs.
  Code that needs it requires the `gex` package.

### Refused now

Each refusal throws a `TypeError` and leaves the router as it was.

- `add` must be given data. `add(pattern)`, and data of `undefined` or
  `null`, throw, and the message says to use `remove`. Before, such an
  add cleared the pattern.
- A key of a pattern must have a value. In `add`, `get`, `remove`,
  `list` and `listExact`, a key whose value is `undefined` or `null`
  throws. Before, the key was left out of the pattern.
- A key of a pattern must be a string. A symbol key throws. Before, it
  was ignored.
- `get` and `list` throw for a pattern that `add` refuses, as `remove`
  does. Before, they answered `null` and `[]`. A pattern that is no
  map, a key that is the empty string, and a value that is not a
  string, a number, or a boolean are refused, as before.
- A removed flag throws, and the message names the method that replaces
  it. Version 9 read a flag as a condition reads a value, so every value
  that set one throws: any second or third argument of `find`, and any
  second argument of `list` or `toString`, that is not `false`, `0`,
  `''`, `null`, `undefined`, or `NaN`. `toString(true)` throws too.
- So `queries.map(router.find)` throws, since `map` passes an index and
  an array after each query. In version 9 it gave lists, as those set
  the flags. Write `queries.map((query) => router.find(query))`. The
  same holds for `list`. The methods that never took a flag can be
  given to `map` as they are.
- Every option is checked. An option that is not `gex`, `interval`, or
  `order` throws, and the message names it. `gex` and `interval` must
  be a boolean or an array of keys, and a key named twice throws. The
  options must be a map. A function throws, and the message says that
  the customiser was removed.

A query is never refused. `find`, `findExact`, `collect`,
`collectExact` and `matches` answer `null` or `[]` for a query that is
no map. A key of a query whose value `add` would refuse is passed over,
as before.

### Notes on the options

- An option whose value is `undefined` or `null` is not given, and the
  default applies. So `patrun({ gex: true, order: undefined })` is
  `patrun({ gex: true })`, and options built by spreading work as
  before.
- `patrun()`, `patrun(null)` and `patrun(undefined)` make a router with
  no options.
- An array as `gex` or `interval` names the keys that the matcher works
  on. Version 9 turned the matcher on at every key for any value that a
  condition reads as true, an array among them. So a router made with
  `{ gex: ['name'] }`, or with `{ gex: [] }`, gives other answers than
  it did. Pass `true` to keep the matcher at every key. A value that is
  neither a boolean nor an array, such as `1`, now throws.

### Added: methods and options

- `matches(query)` gives an entry `{ pattern, data }` for each pattern
  that matches the query, the most specific first. Its data is the data
  of `collect(query)`, in the order by which `find` chooses: more pairs
  first, and among patterns with as many pairs, the order of `collect`.
  Its first entry holds what `find(query)` gives.
- `remove(pattern)` answers `true` if the pattern held data, and `false`
  if it held none. It also takes out of the tree each node that is left
  with no data and leads to none. After a pattern is added and removed,
  the tree is that of a router that never had it, so memory does not
  grow with cycles of add and remove. One thing can stay: an interval
  that a pattern still in the router shares keeps the spelling it was
  last added with. The time a remove takes does not grow with the
  number of exact values that a key has.
- `listExact(part)` gives the patterns that have exactly the keys of
  `part`. `listExact()` and `listExact(null)` give the entry of the
  empty pattern, if it holds data.
- `toTree(formatter)` gives the text of the tree, which
  `toString(true)` gave.
- `gex` and `interval` take an array of keys. The matcher then works on
  those keys only. At any other key, a value such as `x*` or `[1,2]` is
  an exact value, in a pattern and in what `get`, `remove` and `list`
  are asked. `true` means every key, as before, and an empty array
  means no key. The star `*` means "has the key" at every key, with or
  without a matcher.
- `router instanceof Patrun` is `true`, and so is `router instanceof`
  the default export, which is the same function.
- `console.log(router)` shows what `toString()` gives. A router has a
  method under `Symbol.for('nodejs.util.inspect.custom')`, which is not
  an own key that `Object.keys` lists.

### Changed: what the methods give

- `toString(formatter)` gives the lines in the order of `list()`. It
  sorted the values as text, so `a=10` came before `a=9`. The format of
  a line is the same.
- The default formatter of `toString` and `toTree` never throws. Data
  with no text, such as a symbol or an object with no prototype, is
  written in a form that does not throw.
- `toJSON()` gives what `list()` gives, an array of
  `{ pattern, data }`. It gave text. So `JSON.stringify(router)` and
  `JSON.stringify({ r: router })` give the entries, encoded once. A
  router is made again from them with
  `for (const e of entries) router.add(e.pattern, e.data)`.
- `findExact`, `collect`, `collectExact` and the other methods do not
  call the router's `find`. Replacing `router.find` changes no other
  method.
- The data of a router whose type is not given is `unknown`, not `any`.
  Code that reads it must narrow it, or give the router a type, as in
  `patrun<string>()`.
- In the types, the data of `add` is required and is not `null` or
  `undefined`. A pattern's value is not `null` or `undefined`, and its
  keys are not symbols.

### Added

- `Matches`, which is how the definition in `spec/` states that a
  pattern matches a query, is decidable. Lean code that imports `Patrun`
  can prove an example of a match `by decide`.
- [`spec/README.md`](https://github.com/rjrodger/patrun/tree/master/spec)
  says how another Lean package requires the definition.

### Changed

- The definition is checked with Lean 4.36.0. It was checked with Lean
  4.24.1. No statement changes, and the rows that it writes into
  `test/data/` are the same.
- `make spec` fails on a warning, and so on a proof left as `sorry`.

### Changed: how the order of the matches is stated

- The pages, the comments of `find` and `collect`, and `spec/` now state
  the order as the package has it. Of two patterns with as many
  properties, the first property at which they differ decides. If its
  keys differ, the key order decides. If its key is the same, its value
  does: an exact value, then a glob, then an interval, then the star.
  They said that the keys decide first, and the values only between
  patterns with the same keys. That is wrong for `{ a: '*', b: 'x' }` and
  `{ a: 1, c: 'x' }`: `find({ a: 1, b: 'x', c: 'x' })` answers with the
  second, as `a` differs first.
- `collect` and `list` compare patterns the same way, and the number of
  properties does not decide: `{ a: 1, b: 2 }` comes before `{ b: 2 }`,
  as `a` comes before `b`. A pattern comes before one that has all its
  properties and more only when its properties begin the other's. The
  pages said that a pattern comes before those that add properties to
  it.
- No answer changes. Rows in `test/data/` pin both orders, with a key
  order, and with a glob or an interval where the patterns differ.

## 9.0.0

One set of names, shared with the Go module and the definition in
[`spec/`](https://github.com/rjrodger/patrun/tree/master/spec). One of
them breaks: an entry of `list` names its pattern `pattern`, where it
was `match`. That makes the release that carries it a major version.
Nothing else that a caller has changes, and no answer of `find` does.

### Changed: the entries of `list`

- An entry of `list` is `{ pattern, data, find }`, where it was
  `{ match, data, find }`. Only the name changes: the pattern is given
  as before, with its values as strings. The name is the one that every
  other part of the package gives a pattern. The Go module's entry takes
  it too, and so do the `list` rows in `test/data/`.
- **Code that reads `entry.match` breaks.** It now reads `undefined`,
  and in TypeScript it no longer compiles. Change it to `entry.pattern`.
  `match` is not kept as a second name. Seneca 3.38.0 reads it in two
  places, where it lists the patterns of its actions.

### Added

- `findExact(query)`, `collect(query)` and `collectExact(query)`, by the
  names that the Go module and `spec/` give them. Each answers as `find`
  does with its flags: `find(query, true)`, `find(query, false, true)`
  and `find(query, true, true)`. The flags still work, and so does
  `findexact`, the earlier spelling of `findExact`.

### Changed

- What `find` is asked about is called a **query**: in the README, in
  the types, and in `spec/`, where `Subject` is now `Query`. It was
  called a subject here, while the Go module's documents called it a
  query. The type is `PatrunQuery`, and the entries below say subject as
  they did when they were written.
- What `patrun()` makes is called a **router**, as its type,
  `PatrunRouter`, has called it. The README and `spec/` mostly called it
  a matcher, which is now only what reads a glob or an interval. The
  order of a router's keys is its **key order**, and what it builds is
  its **tree**. The entries below say matcher as they did when they were
  written.
- The definition in `spec/` takes the ports' names: `Val` is now
  `Value`, and `Got` is now `Get`. A pattern with its data is an
  `Entry`. No statement and no proof changes.
- The functions name a pattern `pattern`, where they said `pat`. What
  `list` is asked is named `part`, as `spec/` and the Go module name
  it. It was `pat` in the function and `partial` in the types. The
  documents still call it a partial pattern. No call changes.

- The package's source, tests and this list are in `ts/` in the
  repository, beside the Go module in `go/`. What npm installs is the
  same twelve files as before.
- The documentation is a site, https://rjrodger.github.io/patrun, which
  is the package's `homepage`, and every example on it is run against
  the package. The README is now a short page that links to it.

### Deprecated

- `PatrunSubject` is the earlier name of `PatrunQuery`. It stays as an
  alias, so code that names it still compiles.

## 8.1.0

A new method, `get`, and a `list` that looks up the exact values it is
asked for. No answer of 8.0.0 changes.

### Added

- `get(pattern)` gives the data held at exactly a pattern, or `null`.
  `find` answers for a subject, with the pattern that matches it best.
  `get` asks what one pattern itself holds: not a pattern with fewer
  pairs, which `find` would settle for, nor one with more, which `list`
  would give. A glob and the `*` are asked for as themselves, and an
  interval by any of its spellings. It goes down the tree by the
  pattern's own pairs, as `add` does. An exact value is looked up,
  however many values its key has: a pattern of exact values among
  10,000 is got in about a millionth of a second. Like `find`, it
  passes over the keys that come before each of the pattern's own, and
  it looks for a glob or an interval among those of its key one at a
  time. For what `add` would refuse, it answers `null`. See "Get the
  data of one pattern" in the README.
- [`spec/`](https://github.com/rjrodger/patrun/tree/master/spec)
  defines `get`, with proofs that it gives what was last added at a
  pattern, and that adding at one pattern leaves every other as it was.
  It writes rows for `get` that both ports run.

### Changed: what `list` costs

`list` gives the same patterns in the same order. These are measured on
Node 24.

- An exact value that is asked for is looked up. 8.0.0 sorted every
  value of the key and went through them all, so listing one pattern in
  a matcher with 10,000 values of one key took 1.5 ms. It takes under a
  millionth of a second, much as it does with 100 values. In a matcher
  of 2,200 patterns with a `role` and a `cmd`, `list({ role: 'r7' })`
  took 0.4 ms, and takes 0.05 ms. A glob or an interval that is asked
  for is still looked for among those of its key, one at a time.
- `list` works with any number of keys, and with a pattern of any
  number of pairs. 8.0.0 called itself once for each key that some
  pattern begins with, and for each pair of a pattern, and threw a
  `RangeError` with a few thousand of either. A listing is now one
  loop, which calls nothing to go down the tree or along it.
- A glob that is asked for is not compiled, by `list`, by `remove`, or
  by an `add` with no data. A glob is the same as another when its text
  is. With `gex` on, 8.0.0 threw a `RangeError` for a glob of 130,000
  characters. `list` now gives `[]` for it, and `remove` changes
  nothing, as no pattern can have such a glob.
- A branch of the tree whose patterns have too few pairs for those
  asked for is not gone into, and a listing keeps one list of the pairs
  on its way, where 8.0.0 copied it at every value. Listing every
  pattern of 10,000 takes about a tenth less time.

A key that is not asked for, or is asked for with `*`, still has each
of its values gone into, as its patterns may be anywhere under them.

## 8.0.0

`find` now answers by its documented rules in every case. A pattern
value of `*` needs no option, a matcher can be told which keys come
first, and the package has TypeScript types. What a matcher takes,
keeps and answers is written down for every input, and for exact
values and the `*` it is defined and proved in
[`spec/`](https://github.com/rjrodger/patrun/tree/master/spec).

Some answers of 7.3.0 broke its own rules, or depended on the order in
which patterns were added. Those answers are different now, which is
why this is a major version. The test suite of Seneca, the main user
of patrun, passes with it unchanged.

### Hardened

Upgrade if patterns or subjects in your application can come from
callers that you do not trust.

- Keys and values that name members of `Object.prototype`, such as
  `__proto__`, `constructor` and `toString`, are text like any other,
  and are kept inside the matcher. In 7.3.0 a pattern with such a value
  could be written onto objects that all code shares, one matcher could
  answer with the data of another, and a glob on such a key made `add`
  throw.
- A subject's pairs are its own keys that hold a string, a number or a
  boolean. 7.3.0 also read the keys that a subject inherits, and
  matched an array or an object as the text it converts to, so
  `{ a: ['x'] }` matched the pattern `a:x`.
- Only a map is a pattern or a subject. 7.3.0 matched a string or an
  array by its `length`, and took `add(null, data)` as the empty
  pattern, which matches every subject.
- Options are read from the options given, and nothing that the
  matcher keeps inherits from `Object.prototype`. In 7.3.0 a member
  that other code added to `Object.prototype` could turn an option on
  for every matcher, or be read as part of the tree.
- With `gex` on, matching a glob takes time in proportion to the length
  of the value, whatever the glob. This comes with gex 4.1.3.

### Changed: which pattern `find` picks

- The pattern with the most matching pairs always wins. 7.3.0 took the
  first key, in alphabetical order, whose value matched, so a short
  pattern on an early key hid a longer one on later keys. With
  `a:1 -> A` and `b:2,c:3 -> B`, the subject `a:1,b:2,c:3` gave `A`.
  It gives `B`.
- With `gex` or `interval` on, the narrower of two globs, or of two
  intervals, comes first: the one that takes only values that the
  other takes too. 7.3.0 took the one that was added first. Every glob
  comes before every interval, an exact value before both, and the `*`
  after them. The README gives the tests that decide it.
- With `gex` or `interval` on, every pattern that matches is
  considered. 7.3.0 followed only the first alternative for a key, so
  it could miss a glob pattern beside a pattern with the exact value,
  and answer `null`.
- `findexact` asks for a pattern that has every pair of the subject. A
  key of the subject with no value, such as `undefined`, is not a
  pair. In 7.3.0 it made `findexact` answer `null`.
- collect, `find(subject, false, true)`, gives the data of the
  patterns that match by a glob, an interval or the `*`, as well as by
  exact values. With `exact` too, it gives every pattern that matches
  and has every pair of the subject. 7.3.0 followed one trail through
  the tree.
- Keys are ordered by code point. 7.3.0 ordered them as JavaScript
  sorts strings, which differs only for characters outside the Basic
  Multilingual Plane.

### Changed: the `*`

- A pattern value of `*` takes any value, and asks only that the
  subject has a value for the key. It needs no option. In 7.3.0,
  without `gex`, it was the exact text `*`. To ask for that text
  itself, turn `gex` on and write `**`.
- With `gex` on it means the same, and is no longer a glob. It is
  tried after the exact value, the globs and the intervals of its key.
  In 7.3.0 it ranked among the globs by when it was added.
- `toString` shows it as `a=*`, where 7.3.0 with `gex` on showed
  `a~*`. `list` gives the patterns that have one, and `toJSON` shows
  it among the values of its key.

### Changed: what `add`, `remove` and `list` take

- `add` and `remove` throw a `TypeError`, and change nothing, for a
  pattern that is not a map, that has the empty string as a key, or
  that has a value other than a string, a number or a boolean. A key
  whose value is `null` or `undefined` is still left out. 7.3.0 stored
  an array or an object as its text, and lost a pattern with an empty
  key when another pattern was added. Give the text you mean as the
  value.
- `find`, `findexact` and collect match nothing for a subject that is
  not a map, and `list` lists nothing for a partial pattern that is
  not one.
- `null` and `undefined` are no data. `add(pattern, null)` leaves the
  pattern holding nothing, as `remove` does. Every other value is
  data: `list` now gives the patterns whose data is `0`, `false` or
  `''`, and collect gives no `null`.
- `remove` clears the pattern it is given. It can clear the empty
  pattern, and a pattern that was never added changes nothing. In
  7.3.0, `remove({ a: 1, b: 2 })` could clear `a:1`, and `remove({})`
  did nothing.
- A value of the partial pattern that `list` takes is had exactly, or
  is `*` for any value. 7.3.0 read it as a glob, so `list({ a: 'x*' })`
  gave the patterns with `a:x1` and `a:x2`. To list by a test of your
  own, filter what `list()` gives.
- `list` gives the patterns that have a glob or an interval, which
  7.3.0 left out. The values of a key come whole numbers first, in
  numeric order, then the other exact values as text, then the globs,
  then the intervals, then the `*`. The empty pattern is listed only
  when the partial pattern has no pairs.

### Changed: intervals

- A number is the whole of a value, written in decimal: an optional
  sign, digits with an optional fraction, and an optional exponent.
  7.3.0 read the number at the start of a value and ignored the rest,
  so `11abc` and `Infinity` matched `>10`, and it read hexadecimal in
  a pattern.
- A value that gives no working interval is an exact value. In 7.3.0,
  with `interval` on, a pattern value such as `1.0` or `>abc` could
  never be found.
- An interval added twice is one pattern, as is one written in two
  ways, and it is kept as it was last written. In 7.3.0, `=12` added
  twice was two patterns, and `find` gave the first. `=10&=10` is the
  test `=10`, where it matched nothing.

### Changed: `toJSON`

- The text is the same for the same patterns and data, in whatever
  order they were added. A node's members are written as `k`, `v`,
  `g`, `s`, `d`, the values of a key in the order of `list`, and a `g`
  with nothing in it is left out. In 7.3.0 the order of members and of
  values followed the order of adding.
- `JSON.stringify` calls `toJSON` itself for a matcher inside another
  value, with the matcher's key. A string that is not blank is no
  longer taken as the indent, so the matcher is written as its text
  with no indent, as a string. In 7.3.0, `JSON.stringify({ r: matcher })`
  gave text indented with the letter `r`. An indent given as a string
  is spaces and tabs.

### Added

- The `order` option names the keys that come first in the matcher's
  order of keys: `patrun({ order: ['srv'] })`. Of two patterns with as
  many pairs, the one that has `srv` is then preferred. Every other
  key comes after, in alphabetical order, and a pattern with more
  pairs still wins. See "Choose which keys come first" in the README.
- TypeScript types: `PatrunRouter<Data, Found>`, `PatrunOptions`,
  `PatrunPattern` and the rest. `patrun<number>()` makes a matcher
  whose `find` answers `number | null`. In 7.3.0 a matcher was `any`,
  so code that used one in a way the types do not allow will no longer
  compile. See "Use it from TypeScript" in the README.
- The module is its own `default` member, so a default import finds it
  when compiled without `esModuleInterop` too.
- [`spec/`](https://github.com/rjrodger/patrun/tree/master/spec): a
  definition in Lean 4 of what a matcher answers for exact values and
  the `*`, with proofs that `find` has one answer whatever the order
  of adding, and that the narrower of two patterns wins. It checks the
  rows in `test/data/` that both ports share, and writes more of them.

### Other

- A lookup of exact values takes about as long as in 7.3.0: within a
  tenth, measured on Node 24.
- `gex` is at 4.1.3, where 7.3.0 had 4.1.2.
- Issues closed: #30, #31, #32, #34, #40, #41, #43 to #49, and #52.
