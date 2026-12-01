"use strict";
/* Copyright (c) 2013-2022 Richard Rodger, MIT License */
Object.defineProperty(exports, "__esModule", { value: true });
exports.Gex = void 0;
exports.Patrun = Patrun;
// TODO: matchers should accept string[] of key names - only operate on these keys
// TODO: expose walk as method for general purpose
const gex_1 = require("gex");
Object.defineProperty(exports, "Gex", { enumerable: true, get: function () { return gex_1.Gex; } });
const matchers_1 = require("./lib/matchers");
// True of the keys that Object.keys lists.
const enumerable = Object.prototype.propertyIsEnumerable;
const hasOwn = Object.prototype.hasOwnProperty;
const objproto = Object.prototype;
// The pattern value that takes any value: a subject matches it if it has a
// value for the key, whatever the value, and does not if it has none. It
// is stored in the tree as a value like any other, and is never a
// matcher's, so it means the same with or without gex.
const STAR = '*';
// A map keyed by the values or keys of patterns, with no prototype. Every
// string is then an ordinary key, __proto__ and constructor among them: a
// lookup never finds an inherited member, and a store never reaches
// Object.prototype or any other object outside the matcher.
function strmap() {
    return Object.create(null);
}
// The subject's value for a key. Inherited values count, as on an instance
// of a class, but not those of Object.prototype itself: every plain object
// inherits constructor, toString, __proto__ and the like, and they are no
// part of the subject unless it sets them.
function prop(subject, key) {
    var val = subject[key];
    if (void 0 !== val &&
        key in objproto &&
        !hasOwn.call(subject, key) &&
        val === Reflect.get(objproto, key, subject)) {
        return void 0;
    }
    return val;
}
// The text that a subject's value is matched by. Only a string, a number or
// a boolean can match, a number or boolean as the string it converts to.
// Any other value, such as null, an object or an array, matches nothing,
// not even the glob *.
function text(val) {
    var type = typeof val;
    return 'string' === type
        ? val
        : 'number' === type || 'boolean' === type
            ? String(val)
            : void 0;
}
// The string that add stores for a pattern's value, so that remove finds
// what add stored. null and undefined are no value, and a value that cannot
// convert matches nothing.
function fixtext(val) {
    if (null == val)
        return void 0;
    try {
        return String(val);
    }
    catch (e) {
        return void 0;
    }
}
// The values of a key, with the star after the exact values, as it ranks.
function starlast(vals) {
    var si = vals.indexOf(STAR);
    if (-1 < si) {
        vals.splice(si, 1);
        vals.push(STAR);
    }
    return vals;
}
// A glob for the values that a partial pattern accepts for a key: a string
// or an array of them. A value that cannot be read as text accepts none.
function glob(spec) {
    try {
        return (0, gex_1.Gex)(spec);
    }
    catch (e) {
        return (0, gex_1.Gex)([]);
    }
}
// Define rather than assign, so that a key named __proto__ is an ordinary
// property of the object.
function define(obj, key, val) {
    Object.defineProperty(obj, key, {
        value: val,
        enumerable: true,
        writable: true,
        configurable: true,
    });
}
function Patrun(custom) {
    custom = custom || {};
    var self = {};
    var top = {};
    let matchers = [];
    if (custom.gex) {
        matchers.push(new matchers_1.GexMatcher());
    }
    if (custom.interval) {
        matchers.push(new matchers_1.IntervalMatcher());
    }
    // Provide internal search order structure
    self.top = function () {
        return top;
    };
    // Note on a node the most pairs that any pattern can still match from
    // that point of the tree on. find uses this to leave branches that cannot
    // do better than the match it has. The property is not enumerable, so the
    // tree reads the same through top and toJSON.
    function reach(keymap, pairs) {
        if (void 0 === keymap.m) {
            Object.defineProperty(keymap, 'm', { value: pairs, writable: true });
        }
        else if (keymap.m < pairs) {
            keymap.m = pairs;
        }
    }
    // The node for a value of a keymap's key, made if need be. The star's
    // node is also noted on the keymap itself, as find looks for it at every
    // key it matches. Like the reach, the note is not enumerable, so the
    // tree reads the same through top and toJSON.
    function valnode(keymap, fix) {
        var node = keymap.v[fix] || (keymap.v[fix] = {});
        if (STAR === fix && void 0 === keymap.a) {
            Object.defineProperty(keymap, 'a', { value: node, writable: true });
        }
        return node;
    }
    self.add = function (pat, data) {
        pat = { ...pat };
        var customizer = 'function' === typeof custom ? custom.call(self, pat, data) : null;
        var keys = Object.keys(pat)
            .filter((key) => null != pat[key])
            .sort();
        keys.forEach(function (key) {
            pat[key] = String(pat[key]);
        });
        var keymap = top;
        var valmap;
        // Partial matches return next wider match - see partial-match test.
        // Traverse the key path (keys are ordered), insert preserves order.
        for (var i = 0; i < keys.length; i++) {
            // console.log('L', i, keys.length)
            var key = keys[i];
            var fix = pat[key];
            // The star is not a matcher's value.
            let mv = STAR === fix
                ? undefined
                : matchers.reduce((m, t) => m || t.make(key, fix), undefined);
            // if (mv) mv.val$ = fix
            // This pattern has this many pairs still to match from here.
            var reached = keymap.m;
            reach(keymap, keys.length - i);
            valmap = keymap.v;
            // console.log('S0',key,fix,keymap,valmap)
            // An existing key
            if (valmap && key == keymap.k) {
                // console.log('S1-a')
                // add_mv(keymap, key, mv)
                if (mv) {
                    var g = (keymap.g = keymap.g || strmap());
                    var ga = (g[key] = g[key] || []);
                    mv = (ga.find((gmv) => gmv.same(mv)) ||
                        (ga.push(mv), mv));
                    keymap = mv.keymap || (mv.keymap = {});
                }
                else {
                    keymap = valnode(keymap, fix);
                }
            }
            // End of key path reached, so this is a new key, ordered last
            else if (!keymap.k) {
                keymap.k = key;
                keymap.v = strmap();
                if (mv) {
                    var g = (keymap.g = keymap.g || strmap());
                    var ga = (g[key] = g[key] || []);
                    mv = (ga.find((gmv) => gmv.same(mv)) ||
                        (ga.push(mv), mv));
                    keymap = mv.keymap || (mv.keymap = {});
                }
                else {
                    keymap = valnode(keymap, fix);
                }
            }
            // Insert key orders before next existing key in path, so insert
            else if (key < keymap.k) {
                // console.log('S1-c', key, keymap.k)
                var s = keymap.s;
                var g = keymap.g;
                keymap.s = {
                    k: keymap.k,
                    // sk: keymap.sk,
                    v: keymap.v,
                };
                if (s) {
                    keymap.s.s = s;
                }
                if (g) {
                    keymap.s.g = g;
                }
                // The keys moved along the skip path keep their own reach, and
                // the note of their star.
                reach(keymap.s, reached);
                if (void 0 !== keymap.a) {
                    Object.defineProperty(keymap.s, 'a', {
                        value: keymap.a,
                        writable: true,
                    });
                    keymap.a = void 0;
                }
                if (keymap.g) {
                    keymap.g = strmap();
                }
                keymap.k = key;
                keymap.v = strmap();
                if (mv) {
                    var g = (keymap.g = keymap.g || strmap());
                    var ga = (g[key] = g[key] || []);
                    mv = (ga.find((gmv) => gmv.same(mv)) ||
                        (ga.push(mv), mv));
                    keymap = mv.keymap || (mv.keymap = {});
                }
                else {
                    keymap = valnode(keymap, fix);
                }
            }
            // Follow skip path: the patterns that do not have this key
            else {
                keymap = keymap.s || (keymap.s = {});
                // NOTE: current key is still not inserted
                i--;
            }
        }
        if (void 0 !== data && keymap) {
            keymap.d = data;
            if (customizer) {
                keymap.f =
                    'function' === typeof customizer ? customizer : customizer.find;
                keymap.r =
                    'function' === typeof customizer.remove ? customizer.remove : void 0;
            }
        }
        return self;
    };
    self.findexact = function (pat) {
        return self.find(pat, true);
    };
    // Find the data of the most specific pattern that matches the subject:
    // the one with the most key/value pairs. Patterns with equally many pairs
    // are ranked by their keys in alphabetical order, then by an exact value
    // over a matcher, then by the order in which the matchers were added,
    // then by a matcher over the star. Only a string, number or boolean in
    // the subject can match a pair, the star's included.
    //
    // Each step down the tree matches one more pair, so the depth of a node is
    // the number of pairs in its pattern. The search is depth first, in ranking
    // order, and keeps the first of the deepest nodes that hold data. Every
    // branch that the subject matches is a candidate, not only the first.
    self.find = function (pat, exact, collect) {
        if (null == pat)
            return null;
        if (exact && collect)
            return trail(pat);
        var patlen = exact ? Object.keys(pat).length : 0;
        var collection = [];
        // The most specific match so far. A branch is followed only while it
        // could match more than `beat` pairs, going by the reach that add noted
        // on its nodes: more than the best match so far has or, for an exact
        // find, all of the subject's. Collect follows every branch.
        var best = null;
        var beat = exact ? patlen - 1 : -1;
        var keymap = null;
        var alt = 0; // next alternative at keymap: the exact value, matchers, the star
        var depth = 0; // pairs matched on the current path
        var pending = []; // untried alternatives: keymap, alt, depth
        var node = top; // the node just reached; the root matches any subject
        while (true) {
            if (node) {
                if (void 0 !== node.d) {
                    if (collect) {
                        collection.push(node.d);
                    }
                    else if (null != node.d && (exact ? depth === patlen : beat < depth)) {
                        best = node;
                        beat = depth;
                        if (exact)
                            break;
                    }
                }
                keymap = node;
                alt = 0;
                node = null;
            }
            // Follow the keys at this point, in order, to the next that matches,
            // unless nothing from here on could beat the best match.
            while (keymap && keymap.v && !(depth + keymap.m <= beat)) {
                var key = keymap.k;
                var val = prop(pat, key);
                if (void 0 !== val) {
                    var txt = text(val);
                    if (void 0 !== txt) {
                        var ga = keymap.g && keymap.g[key];
                        var galen = ga ? ga.length : 0;
                        // The alternatives for a key, in ranking order: the exact value
                        // (by prop lookup), then the matchers, such as gex, in the order
                        // they were added, then the star, which takes any value. All
                        // see the value as text. The star's own text is no exact value.
                        if (0 === alt) {
                            node = STAR === txt ? void 0 : keymap.v[txt];
                            alt = 1;
                        }
                        while (!node && alt <= galen) {
                            if (ga[alt - 1].match(txt)) {
                                node = ga[alt - 1].keymap;
                            }
                            alt++;
                        }
                        var any = keymap.a;
                        if (!node && alt === galen + 1) {
                            node = any;
                            alt++;
                        }
                        if (node) {
                            // Still to try from here: the other matchers for this key,
                            // the star, and then the patterns that do not have this key
                            // (the skip trail).
                            if (alt <= galen || (alt === galen + 1 && any)) {
                                pending.push(keymap, alt, depth);
                            }
                            else if (keymap.s && !exact) {
                                pending.push(keymap.s, 0, depth);
                            }
                            break;
                        }
                    }
                    // The subject has a value for this key, but nothing here matches
                    // it. An exact find fails if the key is one that it must match.
                    // Otherwise follow the skip trail.
                    if (exact && enumerable.call(pat, key))
                        break;
                }
                keymap = keymap.s;
                alt = 0;
            }
            if (node) {
                depth++;
                continue;
            }
            // Dead end: go back to the latest untried alternative.
            if (0 === pending.length)
                break;
            depth = pending.pop();
            alt = pending.pop();
            keymap = pending.pop();
        }
        if (collect)
            return collection;
        var data = null == best ? null : best.d;
        if (null != best && best.f) {
            data = best.f.call(self, pat, data);
        }
        return data;
    };
    // The data along the first trail through the tree that the subject
    // matches, widest first. At each key only the first that matches is
    // taken, of the exact value, the matchers and the star, and patterns
    // without that key are tried only if the trail ends without data. This is
    // find with both exact and collect.
    function trail(pat) {
        var keymap = top;
        var data = void 0 === top.d ? null : top.d;
        var skips = [];
        var collection = [];
        if (void 0 !== top.d) {
            collection.push(top.d);
        }
        do {
            var key = keymap.k;
            if (keymap.v) {
                var txt = text(prop(pat, key));
                var nextkeymap = void 0 === txt || STAR === txt ? void 0 : keymap.v[txt];
                if (!nextkeymap && void 0 !== txt && keymap.g && keymap.g[key]) {
                    var ga = keymap.g[key];
                    for (var gi = 0; gi < ga.length; gi++) {
                        if (ga[gi].match(txt)) {
                            nextkeymap = ga[gi].keymap;
                            break;
                        }
                    }
                }
                if (!nextkeymap && void 0 !== txt) {
                    nextkeymap = keymap.a;
                }
                if (nextkeymap) {
                    if (keymap.s) {
                        skips.push(keymap.s);
                    }
                    data = void 0 === nextkeymap.d ? null : nextkeymap.d;
                    if (void 0 !== nextkeymap.d) {
                        collection.push(nextkeymap.d);
                    }
                    keymap = nextkeymap;
                }
                // no match found for this value, follow skip trail
                else {
                    keymap = keymap.s;
                }
            }
            else {
                keymap = null;
            }
            if (null == keymap && 0 < skips.length && null == data) {
                keymap = skips.pop();
            }
        } while (keymap);
        return collection;
    }
    self.remove = function (pat) {
        var keymap = top;
        var data = null;
        var key;
        var path = [];
        do {
            key = keymap.k;
            // console.log('keymap v g', keymap.v, keymap.g)
            if (keymap.v || keymap.g) {
                var txt = fixtext(prop(pat, key));
                if (keymap.v) {
                    var nextkeymap = void 0 === txt ? void 0 : keymap.v[txt];
                    if (nextkeymap) {
                        path.push({ km: keymap, v: txt });
                    }
                }
                if (null == nextkeymap && keymap.g) {
                    let mvs = keymap.g[key] || [];
                    for (let mvi = 0; mvi < mvs.length; mvi++) {
                        // TODO: should parse!
                        if (mvs[mvi].fix === txt) {
                            path.push({ km: keymap, v: txt, mv: mvs[mvi] });
                            nextkeymap = mvs[mvi].keymap;
                            break;
                        }
                    }
                }
                if (nextkeymap) {
                    data = nextkeymap.d;
                    keymap = nextkeymap;
                }
                else {
                    keymap = keymap.s;
                }
            }
            else {
                keymap = null;
            }
        } while (keymap);
        if (void 0 !== data) {
            var part = path[path.length - 1];
            if (part && part.km && part.km.v) {
                var point = part.km.v[part.v] || (part.mv && part.mv.keymap);
                if (point && (!point.r || point.r(pat, point.d))) {
                    delete point.d;
                }
            }
        }
    };
    // values can be verbatim, glob, or array of globs
    self.list = function (pat, exact) {
        pat = pat || {};
        function descend(keymap, match, missing, acc) {
            if (keymap.v) {
                var key = keymap.k;
                var want = prop(pat, key);
                var gexval = glob(null == want ? (exact ? null : '*') : want);
                var itermatch = { ...match };
                var itermissing = { ...missing };
                var nextkeymap;
                var vals = starlast(Object.keys(keymap.v));
                for (var vi = 0; vi < vals.length; vi++) {
                    var val = vals[vi];
                    // A star in the partial pattern is a glob for any value, so it
                    // asks only that a pattern has the key.
                    if (val === want || (!exact && null == want) || gexval.on(val)) {
                        var valitermatch = { ...itermatch };
                        define(valitermatch, key, val);
                        var valitermissing = { ...itermissing };
                        delete valitermissing[key];
                        nextkeymap = keymap.v[val];
                        if (0 === Object.keys(valitermissing).length &&
                            nextkeymap &&
                            nextkeymap.d) {
                            acc.push({
                                match: valitermatch,
                                data: nextkeymap.d,
                                find: nextkeymap.f,
                            });
                        }
                        if (nextkeymap && null != nextkeymap.v) {
                            descend(nextkeymap, { ...valitermatch }, { ...valitermissing }, acc);
                        }
                    }
                }
                nextkeymap = keymap.s;
                if (nextkeymap) {
                    descend(nextkeymap, { ...itermatch }, { ...itermissing }, acc);
                }
            }
        }
        var acc = [];
        if (top.d) {
            acc.push({
                match: {},
                data: top.d,
                find: top.f,
            });
        }
        descend(top, {}, { ...pat }, acc);
        return acc;
    };
    self.toString = function (first, second) {
        var tree = true === first ? true : !!second;
        var dstr = 'function' === typeof first
            ? first
            : function (d) {
                return 'function' === typeof d ? '<' + d.name + '>' : '<' + d + '>';
            };
        function indent(o, d) {
            for (var i = 0; i < d; i++) {
                o.push(' ');
            }
        }
        var str = [];
        function walk(n, o, d, vs) {
            var vsc;
            if (void 0 !== n.d) {
                o.push(' ' + dstr(n.d));
                str.push(vs.join(', ') + ' -> ' + dstr(n.d));
            }
            if (n.k) {
                o.push('\n');
                indent(o, d);
                o.push(n.k + ':');
            }
            if (n.v || n.s || n.g) {
                d++;
            }
            // In ranking order: exact values, then matchers, then the star.
            function value(p) {
                o.push('\n');
                indent(o, d);
                o.push(p + ' ->');
                vsc = vs.slice();
                vsc.push(n.k + '=' + p);
                walk(n.v[p], o, d + 1, vsc);
            }
            if (n.v) {
                // d++
                var pa = Object.keys(n.v).sort();
                for (var pi = 0; pi < pa.length; pi++) {
                    if (STAR !== pa[pi])
                        value(pa[pi]);
                }
            }
            if (n.g) {
                var pa = Object.keys(n.g).sort();
                for (var pi = 0; pi < pa.length; pi++) {
                    var mvs = n.g[pa[pi]];
                    for (var mvi = 0; mvi < mvs.length; mvi++) {
                        var mv = mvs[mvi];
                        o.push('\n');
                        indent(o, d);
                        o.push(mv.fix + ' ~>');
                        vsc = vs.slice();
                        vsc.push(n.k + '~' + mv.fix);
                        walk(mv.keymap, o, d + 1, vsc);
                    }
                }
            }
            if (n.v && n.v[STAR]) {
                value(STAR);
            }
            if (n.s) {
                o.push('\n');
                indent(o, d);
                o.push('|');
                vsc = vs.slice();
                walk(n.s, o, d + 1, vsc);
            }
        }
        var o = [];
        walk(top, o, 0, []);
        return tree ? o.join('') : str.join('\n');
    };
    self.inspect = self.toString;
    self.toJSON = function (indent) {
        return JSON.stringify(top, function (_key, val) {
            if ('function' === typeof val)
                return '[Function]';
            return val;
        }, indent);
    };
    return self;
}
function make(custom) {
    return new Patrun(custom);
}
if ('undefined' !== typeof module) {
    module.exports = make;
    module.exports.Patrun = Patrun;
    module.exports.Gex = gex_1.Gex;
}
exports.default = make;
//# sourceMappingURL=patrun.js.map