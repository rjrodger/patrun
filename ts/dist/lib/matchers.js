"use strict";
/* Copyright (c) 2020 Richard Rodger, MIT License */
/* $lab:coverage:off$ */
var __classPrivateFieldGet = (this && this.__classPrivateFieldGet) || function (receiver, state, kind, f) {
    if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a getter");
    if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot read private member from an object whose class did not declare it");
    return kind === "m" ? f : kind === "a" ? f.call(receiver) : f ? f.value : state.get(receiver);
};
var _IntervalMatcher_and, _IntervalMatcher_or, _IntervalMatcher_nil, _IntervalMatcher_err, _IntervalMatcher_mgt, _IntervalMatcher_mgte, _IntervalMatcher_mlt, _IntervalMatcher_mlte, _IntervalMatcher_meq;
Object.defineProperty(exports, "__esModule", { value: true });
exports.IntervalMatcher = exports.GexMatcher = void 0;
exports.codecmp = codecmp;
exports.decimal = decimal;
exports.mvcmp = mvcmp;
exports.globrank = globrank;
exports.intervalpieces = intervalpieces;
exports.intervalplace = intervalplace;
const gex_1 = require("gex");
// A map with no prototype, so that reading a member it lacks never finds
// one that other code has added to Object.prototype.
function bare(members) {
    return Object.assign(Object.create(null), members);
}
// The prototype of every match value: empty and frozen, with no prototype
// of its own. A member that a match value lacks, as it lacks keymap until
// patrun sets it, is then never read from Object.prototype. An object made
// with Object.create(null) would do as well, but the engine keeps such an
// object as a hash table, which is slower to read.
const mvproto = Object.freeze(Object.create(null));
function matchvalue(members) {
    return Object.assign(Object.create(mvproto), members);
}
// The order of strings: by code point, as Go orders strings, and as the
// definition does. JavaScript's own order is by UTF-16 code unit, which
// puts a character above U+FFFF, written as two surrogates, before the
// characters from U+E000 to U+FFFF. So a surrogate comes after every code
// unit that is not one.
function codecmp(a, b) {
    var len = a.length < b.length ? a.length : b.length;
    for (var i = 0; i < len; i++) {
        var ca = a.charCodeAt(i);
        var cb = b.charCodeAt(i);
        if (ca !== cb) {
            var sa = 0xd800 <= ca && ca <= 0xdfff;
            var sb = 0xd800 <= cb && cb <= 0xdfff;
            return sa === sb ? ca - cb : sa ? 1 : -1;
        }
    }
    return a.length - b.length;
}
// A number, as the interval matcher reads one in a pattern: the whole
// text is a decimal number, with an optional sign, digits with an optional
// fraction, and an optional exponent. There are no spaces and nothing
// after it, and Infinity, NaN, hexadecimal and underscores are not
// numbers. The Go port reads the same texts as the same numbers. What is
// not a number here reads as NaN. A query's value is never read so: an
// interval takes numbers, and no string.
const DecimalRE = /^[-+]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][-+]?[0-9]+)?$/;
function decimal(text) {
    if ('string' !== typeof text || !DecimalRE.test(text))
        return NaN;
    // A number too large to hold is not one: it would read as infinity.
    let n = Number(text);
    return isFinite(n) ? n : NaN;
}
// The order of the matchers' values for one key. It is the order in which
// find tries them, so of two that match a query's value the one that
// comes first wins. Every glob comes before every interval. Two globs,
// and two intervals, come the narrower first: if every value that one
// takes the other takes too, the one comes first. The order is fixed by
// the values alone, so no answer depends on the order of adding.
//
// What places a value is worked out once, when it is first compared.
const globranks = new WeakMap();
const places = new WeakMap();
function globrankof(mv) {
    let rank = globranks.get(mv);
    if (void 0 === rank) {
        globranks.set(mv, rank = globrank(mv.fix));
    }
    return rank;
}
function placeof(mv) {
    let place = places.get(mv);
    if (void 0 === place) {
        places.set(mv, place = intervalplace(mv.meta));
    }
    return place;
}
function mvcmp(a, b) {
    let aiv = 'interval' === a.kind;
    let biv = 'interval' === b.kind;
    if (aiv !== biv)
        return aiv ? 1 : -1;
    // Two intervals that the numbers they take do not tell apart come in an
    // order of their tests and numbers, and not of their text, as one
    // interval can be written in more than one way.
    if (aiv) {
        return placecmp(placeof(a), placeof(b)) || metacmp(a.meta, b.meta);
    }
    let ra = globrankof(a);
    let rb = globrankof(b);
    for (let i = 0; i < ra.length; i++) {
        if (ra[i] !== rb[i])
            return ra[i] < rb[i] ? -1 : 1;
    }
    // Two globs alike in every count come in the order of their text.
    return codecmp('' + a.fix, '' + b.fix);
}
// What places a glob: how many of its characters are fixed, and how many
// ?s and *s it has, as gex reads it. A * is any run of characters and a ?
// any one character. First every ** is a star itself, and then every *? a
// question mark itself, which are fixed characters like any other.
//
// The glob with more fixed characters comes first, then the one with more
// ?s, then the one with fewer *s. So ab* comes before a*, a? before a*,
// and a* before *a*.
function globrank(fix) {
    let fixed = 0;
    let ones = 0;
    let runs = 0;
    // A character that is neither a star nor a question mark stands for
    // each star or question mark that is written to be itself.
    let parts = ('' + fix).replace(/\*\*/g, 'x').replace(/\*\?/g, 'x');
    for (let part of parts) {
        if ('*' === part)
            runs++;
        else if ('?' === part)
            ones++;
        else
            fixed++;
    }
    return [-fixed, -ones, runs];
}
function side(op, n) {
    return 'gt' === op ? [[n, Infinity, 0, 0]] :
        'gte' === op ? [[n, Infinity, 1, 0]] :
            'lt' === op ? [[-Infinity, n, 0, 0]] :
                'lte' === op ? [[-Infinity, n, 0, 1]] :
                    'eq' === op ? [[n, n, 1, 1]] :
                        [];
}
// The numbers in both of two pieces, if there are any.
function meet(p, q) {
    let lo = p[0] < q[0] ? q[0] : p[0];
    let hi = p[1] < q[1] ? p[1] : q[1];
    let loin = (p[0] === lo ? p[2] : 1) && (q[0] === lo ? q[2] : 1);
    let hiin = (p[1] === hi ? p[3] : 1) && (q[1] === hi ? q[3] : 1);
    if (hi < lo || (lo === hi && !(loin && hiin)))
        return undefined;
    return [lo, hi, loin, hiin];
}
// Pieces in ascending order, with those that overlap or touch made one.
function join(pieces) {
    let sorted = pieces.slice().sort((a, b) => a[0] < b[0] ? -1 : b[0] < a[0] ? 1 : b[2] - a[2]);
    let out = [];
    for (let p of sorted) {
        let last = out[out.length - 1];
        if (last && (p[0] < last[1] || (p[0] === last[1] && (p[2] || last[3])))) {
            if (last[1] < p[1] || (p[1] === last[1] && p[3])) {
                last[1] = p[1];
                last[3] = p[3];
            }
        }
        else {
            out.push([p[0], p[1], p[2], p[3]]);
        }
    }
    return out;
}
function intervalpieces(meta) {
    let a = side(meta.o0, meta.n0);
    let b = side(meta.o1, meta.n1);
    if ('or' === meta.jo)
        return join(a.concat(b));
    let out = [];
    for (let p of a) {
        for (let q of b) {
            let m = meet(p, q);
            if (m)
                out.push(m);
        }
    }
    return join(out);
}
function intervalplace(meta) {
    let pieces = intervalpieces(meta);
    let up = pieces.some(p => Infinity === p[1]);
    let down = pieces.some(p => -Infinity === p[0]);
    let place = {
        kind: 3,
        lo: 0,
        hi: 0,
        way: 0,
        start: 0,
        ends: pieces.reduce((n, p) => n + (p[0] === p[1] ? 1 : p[2] + p[3]), 0),
    };
    if (!up && !down) {
        // At most one piece is longer than a single number.
        let span = pieces.find(p => p[0] !== p[1]);
        place.kind = 0;
        place.lo = span ? span[0] : 0;
        place.hi = span ? span[1] : 0;
    }
    else if (up !== down) {
        let ray = pieces[up ? pieces.length - 1 : 0];
        place.kind = 1;
        place.way = up ? 0 : 1;
        place.start = up ? -ray[0] : ray[1];
    }
    else if (1 < pieces.length) {
        place.kind = 2;
        place.lo = pieces[0][1];
        place.hi = pieces[1][0];
    }
    else {
        place.ends = 0;
    }
    return place;
}
function placecmp(a, b) {
    return a.kind - b.kind ||
        (0 === a.kind ? spancmp(a.lo, a.hi, b.lo, b.hi) :
            1 === a.kind ? (a.way - b.way || numcmp(a.start, b.start)) :
                2 === a.kind ? spancmp(b.lo, b.hi, a.lo, a.hi) :
                    0) ||
        a.ends - b.ends;
}
// Which of two stretches of numbers is the shorter, exactly. The length of
// a stretch is hi less lo, and that sum may not be a number that can be
// held: two lengths that differ can round to the same number, as those of
// [0,1] and [1e-17,1] do, and a long one can round to infinity. A longer
// length never rounds to less than a shorter one, so lengths that round
// apart are apart that way. Lengths that round the same are compared
// again as whole numbers, which are exact.
function spancmp(alo, ahi, blo, bhi) {
    let alen = ahi - alo;
    let blen = bhi - blo;
    if (alen < blen)
        return -1;
    if (blen < alen)
        return 1;
    if (alo === blo && ahi === bhi)
        return 0;
    let diff = whole(ahi) - whole(alo) - whole(bhi) + whole(blo);
    return diff < 0 ? -1 : 0 < diff ? 1 : 0;
}
// A number as a whole number of the smallest steps that a number can be
// told apart by, which are 2 to the power of -1074. Every number that can
// be held is a whole number of them, so sums of these are exact. They are
// too large to be numbers themselves, and are held as BigInts.
const BigWhole = globalThis.BigInt;
const bits = new DataView(new ArrayBuffer(8));
function whole(n) {
    bits.setFloat64(0, n);
    let top = bits.getUint32(0);
    let power = (top >>> 20) & 0x7ff;
    let digits = BigWhole(top & 0xfffff) * BigWhole(4294967296) +
        BigWhole(bits.getUint32(4));
    // A number that is not among the very smallest has a leading 1 that is
    // not written among its digits.
    let size = 0 === power ? digits :
        (digits + BigWhole(4503599627370496)) * BigWhole(2) ** BigWhole(power - 1);
    return top >>> 31 ? -size : size;
}
// A fixed order of two intervals that the numbers they take do not tell
// apart: their numbers, the lower first, and then their tests.
const OPS = ['gt', 'gte', 'eq', 'lte', 'lt', 'nil'];
function numcmp(a, b) {
    // A side that is not there has NaN for its number, and comes last.
    return a < b ? -1 : b < a ? 1 : a === b ? 0 : (a !== a ? 1 : 0) - (b !== b ? 1 : 0);
}
function metacmp(a, b) {
    return numcmp(a.n0, b.n0) || numcmp(a.n1, b.n1) ||
        OPS.indexOf(a.o0) - OPS.indexOf(b.o0) ||
        OPS.indexOf(a.o1) - OPS.indexOf(b.o1) ||
        ('and' === a.jo ? 0 : 1) - ('and' === b.jo ? 0 : 1);
}
// A value that the gex matcher takes: text with a * or a ? in it, other
// than the star alone. A number or a boolean is never a glob.
function isglob(fix) {
    return 'string' === typeof fix && '*' !== fix && null != fix.match(/[*?]/);
}
function globvalue(fix, match) {
    return matchvalue({
        kind: 'gex',
        match,
        fix,
        meta: bare({}),
        same(mv) {
            return null != mv && mv.kind === this.kind && mv.fix === this.fix;
        }
    });
}
class GexMatcher {
    constructor() {
    }
    // A lone star is not a glob: it is patrun's own value for any value, and
    // patrun never hands it to a matcher. A glob takes strings only: a
    // number or a boolean never matches one.
    make(key, fix) {
        if (isglob(fix)) {
            let gex = (0, gex_1.Gex)(fix);
            return globvalue(fix, (val) => 'string' === typeof val && null != gex.on(val));
        }
        else
            return undefined;
    }
    // A glob is the same as another when its text is, so one that is only
    // asked for is not compiled. Compiling takes time, and a glob of some
    // hundred thousand characters cannot be compiled at all.
    ask(key, fix) {
        return isglob(fix) ?
            globvalue(fix, (val) => 'string' === typeof val && null != (0, gex_1.Gex)(fix).on(val)) : undefined;
    }
    // TODO: pretty primitive, just looks for '*'
    scan(mvs, opts) {
        let has_match_any = mvs.filter(mv => '*' === mv.fix).length > 0;
        return {
            complete: has_match_any,
            sound: has_match_any,
            gaps: [],
            overs: [],
            why: 'no-star'
        };
    }
}
exports.GexMatcher = GexMatcher;
// TODO: space joins with &
// TODO: recongnize 'and' 'or'
// TODO: integers: <1, >1&<2, >2 is complete
// TODO: any: * is -Inf>=&&<=+Inf \ intervals - ie. gaps
// TODO: non-Number types: special case
// NOTE: '/' == '\\'
const IntervalRE = new RegExp([
    '^/s*', // optional whitespace
    '(=*[<>/(/[]?=*)?' + // 1, lenient operator symbol
        '/s*' + // optional whitespace
        '([-+0-9a-fA-FeEoOxX]+(/.([0-9a-fA-FeEoOxX]+))?)' + // 2,3,4 number
        '([/)/]]?)' + // 5, optional interval operator symbol
        '(' + // 6, start optional second term
        '/s*(,|&+|/|+|/./.)' + // 7, join
        '/s*' + // optional whitespace
        '(=*[<>]?=*)' + // 8, lenient operator symbol
        '/s*' + // optional whitespace
        '([-+.0-9a-fA-FeEoOxX]+)' + // 9, number
        '/s*' + // optional whitespace
        '([/)/]]?)' + // 10, interval operator symbol
        ')?' + // end optional second term
        '/s*$', // optional whitespace
].join('').replace(/\//g, '\\'));
// Whether two of an interval's numbers are the same. A side that has no
// number, as the second of =10, has NaN for one, and NaN is the same as
// NaN here, though not equal to it. Otherwise an interval such as =10
// would never be the same as itself, and adding it twice would keep both.
function samenumber(a, b) {
    return a === b || (a !== a && b !== b);
}
class IntervalMatcher {
    constructor() {
        this.kind = 'interval';
        _IntervalMatcher_and.set(this, (lhs, rhs) => function and(x) {
            return lhs(x) && rhs(x);
        });
        _IntervalMatcher_or.set(this, (lhs, rhs) => function or(x) {
            return lhs(x) || rhs(x);
        });
        _IntervalMatcher_nil.set(this, (n) => function nil(x) { return false; });
        _IntervalMatcher_err.set(this, (n) => function err(x) { return false; });
        _IntervalMatcher_mgt.set(this, (n) => function gt(x) { return x > n; });
        _IntervalMatcher_mgte.set(this, (n) => function gte(x) { return x >= n; });
        _IntervalMatcher_mlt.set(this, (n) => function lt(x) { return x < n; });
        _IntervalMatcher_mlte.set(this, (n) => function lte(x) { return x <= n; });
        _IntervalMatcher_meq.set(this, (n) => function eq(x) { return x === n; });
    }
    make(key, fix) {
        if ('string' === typeof fix &&
            // At least one interval operator is required.
            // Exact numbers must be specified as '=X'
            fix.match(/[=<>.[()\]]/)) {
            let m = fix.match(IntervalRE);
            let meta;
            let match;
            if (null != m) {
                let os0 = IntervalMatcher.normop(m[1]) || IntervalMatcher.normop(m[5]);
                let os1 = IntervalMatcher.normop(m[8]) || IntervalMatcher.normop(m[10]);
                let o0 = '=' === os0 ? __classPrivateFieldGet(this, _IntervalMatcher_meq, "f") :
                    '<' === os0 ? __classPrivateFieldGet(this, _IntervalMatcher_mlt, "f") :
                        ')' === os0 ? __classPrivateFieldGet(this, _IntervalMatcher_mlt, "f") :
                            '<=' === os0 ? __classPrivateFieldGet(this, _IntervalMatcher_mlte, "f") :
                                ']' === os0 ? __classPrivateFieldGet(this, _IntervalMatcher_mlte, "f") :
                                    '>' === os0 ? __classPrivateFieldGet(this, _IntervalMatcher_mgt, "f") :
                                        '(' === os0 ? __classPrivateFieldGet(this, _IntervalMatcher_mgt, "f") :
                                            '>=' === os0 ? __classPrivateFieldGet(this, _IntervalMatcher_mgte, "f") :
                                                '[' === os0 ? __classPrivateFieldGet(this, _IntervalMatcher_mgte, "f") :
                                                    __classPrivateFieldGet(this, _IntervalMatcher_err, "f");
                // A number in a pattern is read as a query's value is. One that
                // is not a decimal number, such as 0x10, leaves the value no
                // interval, which is seen below.
                let n0 = decimal(m[2]);
                let n1 = null == m[9] ? NaN : decimal(m[9]);
                let jos = m[7];
                let jo = null == jos ? __classPrivateFieldGet(this, _IntervalMatcher_or, "f") :
                    '&' === jos.substring(0, 1) ? __classPrivateFieldGet(this, _IntervalMatcher_and, "f") :
                        ',' === jos.substring(0, 1) ? __classPrivateFieldGet(this, _IntervalMatcher_and, "f") :
                            __classPrivateFieldGet(this, _IntervalMatcher_or, "f");
                if ('..' === jos) {
                    jo = __classPrivateFieldGet(this, _IntervalMatcher_and, "f");
                    o0 = __classPrivateFieldGet(this, _IntervalMatcher_err, "f") === o0 ? __classPrivateFieldGet(this, _IntervalMatcher_mgte, "f") : o0;
                    os1 = '' === os1 ? '<=' : os1;
                }
                let o1 = null == os1 ? __classPrivateFieldGet(this, _IntervalMatcher_nil, "f") :
                    '=' === os1 ? __classPrivateFieldGet(this, _IntervalMatcher_meq, "f") :
                        '<' === os1 ? __classPrivateFieldGet(this, _IntervalMatcher_mlt, "f") :
                            ')' === os1 ? __classPrivateFieldGet(this, _IntervalMatcher_mlt, "f") :
                                '<=' === os1 ? __classPrivateFieldGet(this, _IntervalMatcher_mlte, "f") :
                                    ']' === os1 ? __classPrivateFieldGet(this, _IntervalMatcher_mlte, "f") :
                                        '>' === os1 ? __classPrivateFieldGet(this, _IntervalMatcher_mgt, "f") :
                                            '>=' === os1 ? __classPrivateFieldGet(this, _IntervalMatcher_mgte, "f") :
                                                __classPrivateFieldGet(this, _IntervalMatcher_err, "f");
                // merge ops if same number
                if (n0 === n1) {
                    if ('=' === os0 && null != os1) {
                        n1 = NaN;
                        o1 = __classPrivateFieldGet(this, _IntervalMatcher_nil, "f");
                        if (os1.includes('<')) {
                            o0 = __classPrivateFieldGet(this, _IntervalMatcher_mlte, "f");
                        }
                        else if (os1.includes('>')) {
                            o0 = __classPrivateFieldGet(this, _IntervalMatcher_mgte, "f");
                        }
                        else if (os1.includes('=')) {
                            // Two tests for equality with one number are one such
                            // test, however they were joined: left joined by "and" to
                            // a side that is not there, it could never be true.
                            o0 = __classPrivateFieldGet(this, _IntervalMatcher_meq, "f");
                            jo = __classPrivateFieldGet(this, _IntervalMatcher_or, "f");
                        }
                        else {
                            o0 = __classPrivateFieldGet(this, _IntervalMatcher_err, "f");
                        }
                    }
                    else if ('=' === os1 && null != os0) {
                        n1 = NaN;
                        o1 = __classPrivateFieldGet(this, _IntervalMatcher_nil, "f");
                        if (os0.includes('<')) {
                            o0 = __classPrivateFieldGet(this, _IntervalMatcher_mlte, "f");
                        }
                        else if (os0.includes('>')) {
                            o0 = __classPrivateFieldGet(this, _IntervalMatcher_mgte, "f");
                        }
                        else {
                            o0 = __classPrivateFieldGet(this, _IntervalMatcher_err, "f");
                        }
                    }
                }
                // console.log(jo(o0(n0), o1(n1)), o0(n0), o1(n1))
                // if one sided interval, add the other side out to infinity
                if (__classPrivateFieldGet(this, _IntervalMatcher_err, "f") !== o0) {
                    if (__classPrivateFieldGet(this, _IntervalMatcher_nil, "f") === o1) {
                        if (__classPrivateFieldGet(this, _IntervalMatcher_mlt, "f") === o0 || __classPrivateFieldGet(this, _IntervalMatcher_mlte, "f") === o0) {
                            o1 = o0;
                            n1 = n0;
                            o0 = __classPrivateFieldGet(this, _IntervalMatcher_mgte, "f");
                            n0 = Number.NEGATIVE_INFINITY;
                            jo = __classPrivateFieldGet(this, _IntervalMatcher_and, "f");
                        }
                        else if (__classPrivateFieldGet(this, _IntervalMatcher_mgt, "f") === o0 || __classPrivateFieldGet(this, _IntervalMatcher_mgte, "f") === o0) {
                            o1 = __classPrivateFieldGet(this, _IntervalMatcher_mlte, "f");
                            n1 = Number.POSITIVE_INFINITY;
                            jo = __classPrivateFieldGet(this, _IntervalMatcher_and, "f");
                        }
                        // else this.meq ok as is
                    }
                }
                // lower bound is always first so that interval sorting will work
                if (!isNaN(n1) && n1 < n0) {
                    let to = o1;
                    let tn = n1;
                    n1 = n0;
                    n0 = tn;
                    // sensible heuristic: 20..10 means >=10&<=20
                    if ('..' !== jos) {
                        o1 = o0;
                        o0 = to;
                    }
                }
                // A value that gives no working interval is not an interval, and
                // is left to be an exact value: one with a term that has no test,
                // as 1.0 has none, or with a number that is not one. Otherwise it
                // would be an interval that no value can match.
                if (__classPrivateFieldGet(this, _IntervalMatcher_err, "f") === o0 ||
                    __classPrivateFieldGet(this, _IntervalMatcher_err, "f") === o1 ||
                    isNaN(n0) ||
                    (__classPrivateFieldGet(this, _IntervalMatcher_nil, "f") !== o1 && isNaN(n1))) {
                    return undefined;
                }
                let o0f = o0(n0);
                let o1f = o1(n1);
                let check = jo(o0f, o1f);
                meta = bare({ jo: check.name, o0: o0f.name, n0, o1: o1f.name, n1 });
                // An interval takes numbers only, and finite ones: a string is
                // never one, not even a string of digits.
                match = (val) => 'number' === typeof val && isFinite(val) && check(val);
                return matchvalue({
                    kind: 'interval',
                    fix,
                    meta,
                    match,
                    // The same interval: the same tests on the same numbers.
                    same(mv) {
                        return null != mv &&
                            mv.kind === this.kind &&
                            mv.meta.jo === this.meta.jo &&
                            mv.meta.o0 === this.meta.o0 &&
                            samenumber(mv.meta.n0, this.meta.n0) &&
                            mv.meta.o1 === this.meta.o1 &&
                            samenumber(mv.meta.n1, this.meta.n1);
                    }
                });
            }
        }
    }
    scan(mvs, opts) {
        let scanres = {
            complete: false,
            sound: false,
            gaps: [],
            overs: [],
            lower: null,
            upper: null,
        };
        let bottom = Number.NEGATIVE_INFINITY;
        let top = Number.POSITIVE_INFINITY;
        let half_intervals = this.half_intervals(mvs);
        // console.log('H', half_intervals)
        half_intervals
            .reduce((c, h) => {
            // c: accumulated state
            // h: current half interval
            // console.log('\n\nRED')
            // console.dir(c, { depth: null })
            // console.dir(h, { depth: null })
            let heq = 'eq' === h.o;
            let hlt = 'lt' === h.o;
            let hlte = 'lte' === h.o;
            let hgt = 'gt' === h.o;
            let hgte = 'gte' === h.o;
            let hn = h.n;
            // NOTE: { == (or[or none
            if (null == c.lower) {
                let b = { n: bottom, o: 'gte' };
                c.lower = b;
                c.upper = h;
                if (!(bottom == hn && hgte)) {
                    if (hgt || hgte) {
                        // {-oo,hn}
                        c.gaps.push([b, { n: hn, o: hgt ? 'lte' : 'lt', m: 0 }]);
                    }
                    else if (heq) {
                        // {-oo,hn)
                        c.gaps.push([b, { n: hn, o: 'lte', m: 1 }]);
                    }
                }
            }
            else {
                let ueq = 'eq' === c.upper.o;
                let ult = 'lt' === c.upper.o;
                let ulte = 'lte' === c.upper.o;
                let un = c.upper.n;
                let u = c.upper;
                if (hn === un) {
                    // un)[hn} OR {un](hn
                    if ((ult && (hgte || heq)) ||
                        ((ulte || ueq) && hgt)) {
                        //c.upper = h
                    }
                    else if (ueq || ult || ulte) {
                        // {un,hn}
                        c.gaps.push([
                            { n: un, o: (ueq || ulte) ? 'gt' : 'gte', m: 2, d: { u, h } },
                            { n: hn, o: (heq || hgte) ? 'lt' : 'lte', m: 3 }
                        ]);
                    }
                    else {
                        // TODO overlaps
                        // console.log('OL-a', c, h)
                    }
                }
                else if (un < hn) {
                    if (hlt || hlte) {
                        // console.log('OL-b', c, h)
                        /*
                        // overlap matches boundaries of c.upper.n..h.n
                        c.overs.push([
                          { n: un, o: c.upper.o, m: 8 },
                          { n: hn, o: h.o, m: 9 }
                        ])
                        */
                        //c.upper = h
                    }
                    else if (ueq || ult || ulte) {
                        // {un,hn}
                        c.gaps.push([
                            { n: un, o: (ueq || ulte) ? 'gt' : 'gte', m: 4 },
                            { n: hn, o: (heq || hgte) ? 'lt' : 'lte', m: 5 }
                        ]);
                    }
                }
                // hn < un
                else {
                    // console.log('hn < un', hn, un)
                    c.overs.push([
                        { n: hn, o: (heq || hgte) ? 'gte' : 'gt', m: 10 },
                        { n: un, o: (ueq || ulte) ? 'lte' : 'lt', m: 11 },
                    ]);
                }
                c.upper = h;
            }
            return c;
        }, scanres);
        let last = 0 < half_intervals.length && half_intervals[half_intervals.length - 1];
        // {n,+oo]
        if (last && top !== last.n && last.o !== 'gt' && last.o !== 'gte') {
            scanres.gaps.push([
                { n: last.n, o: (last.o === 'eq' || last.o === 'lte') ? 'gt' : 'gte', m: 6 },
                { n: top, o: 'lte', m: 7 }
            ]);
        }
        scanres.complete = 0 === scanres.gaps.length;
        scanres.sound = 0 === scanres.overs.length;
        return scanres;
    }
    // NOTE: assumes n0<=n1
    half_intervals(mvs) {
        let half_intervals = [];
        for (let mv of mvs) {
            half_intervals.push([{ n: mv.meta.n0, o: mv.meta.o0 },
                { n: mv.meta.n1, o: mv.meta.o1 }]);
        }
        // canonical ordering of operations
        var os = ['lt', 'lte', 'eq', 'gte', 'gt'];
        var hi = half_intervals
            .map(hh => [
            (isNaN(hh[0].n) || null == hh[0].n) ? null : hh[0],
            (isNaN(hh[1].n) || null == hh[1].n) ? null : hh[1]
        ]
            .filter(h => null != h))
            // sorting on intervals, *not* half intervals
            .sort((a, b) => {
            // sort by first term numerically
            if (a[0].n < b[0].n) {
                return -1;
            }
            else if (b[0].n < a[0].n) {
                return 1;
            }
            else {
                // sort by first term operationally
                var a0i = os.indexOf(a[0].o);
                var b0i = os.indexOf(b[0].o);
                if (a0i < b0i) {
                    return -1;
                }
                else if (b0i < a0i) {
                    return 1;
                }
                else {
                    // sort by second term numerically
                    if (a[1].n < b[1].n) {
                        return -1;
                    }
                    else if (b[1].n < a[1].n) {
                        return 1;
                    }
                    else {
                        // sort by second term operationally
                        var a1i = os.indexOf(a[1].o);
                        var b1i = os.indexOf(b[1].o);
                        return a1i < b1i ? -1 : b1i < a1i ? 1 : 0;
                    }
                }
            }
        })
            .reduce((hv, hh) => hv.concat(...hh), []);
        // console.log(hi)
        return hi;
    }
}
exports.IntervalMatcher = IntervalMatcher;
_IntervalMatcher_and = new WeakMap(), _IntervalMatcher_or = new WeakMap(), _IntervalMatcher_nil = new WeakMap(), _IntervalMatcher_err = new WeakMap(), _IntervalMatcher_mgt = new WeakMap(), _IntervalMatcher_mgte = new WeakMap(), _IntervalMatcher_mlt = new WeakMap(), _IntervalMatcher_mlte = new WeakMap(), _IntervalMatcher_meq = new WeakMap();
// == sames as =, <= same as =<
IntervalMatcher.normop = (op) => {
    if (null == op)
        return null;
    // The symbol and then the equals sign, whichever of them the text has.
    let symbol = op.match(/[<>\(\)\[\]]/);
    return (symbol ? symbol[0] : '') + (op.includes('=') ? '=' : '');
};
//# sourceMappingURL=matchers.js.map