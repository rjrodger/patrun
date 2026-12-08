---
title: The definition
description: The Lean 4 definition of what a router answers, the proofs that the answers are unique, and how it keeps the two ports in step.
order: 4
---
patrun has two ports, and both must give the same answer to the same query. Tests can show that they agree on the cases someone wrote down. A definition says what the answer is for every case.

## What it defines

The repository's `spec/` directory holds a definition of what a router answers, written in Lean 4, for patterns whose values are exact values or the star. A value there is a string, a number, or a boolean, and it keeps its type, as it does in both ports. That is all that Seneca, the main user of patrun, asks of it. Globs and intervals are outside it for now, on every key and on the keys an option names, and so are a router's text and its JSON.

It says what each answer is, as relations over the table of patterns that hold data, and not how to compute it: which patterns match a query, the order of [How a match is chosen](/reference/matching.html), and what `find`, `findExact`, `collect`, `collectExact`, `matches`, `list`, `listExact`, and `get` give. It also says what `remove` answers: whether the pattern held data.

The definition has only maps of values, so it says nothing of a key with no value, or of anything that is not a map. Pairs with the empty string as a key make no pattern, and the definition answers nothing for them. Both ports refuse such a pattern, in `add`, `get`, `remove`, `list`, and `listExact`, and each port's own tests cover the refusal.

## What it proves

The definition comes with proofs, checked by Lean:

- the order of the matches is strict and total on the patterns that match a query;
- the order puts the narrower of two patterns first;
- `find`, `findExact`, and `matches` each have one answer;
- the first entry of `matches` holds what `find` answers, and `find` answers nothing when `matches` answers no entry;
- `matches` gives the same data as `collect`, in the order of `find`;
- a model that computes the answers, from a list of patterns, gives the answer the definition gives for every operation, `remove` included;
- after `add`, `get` gives what was added, and after `remove`, it gives nothing.

## How it keeps the ports in step

The model is run as an oracle. It checks the rows of test cases that the JavaScript and Go ports share, `matches` and the answer of `remove` among them, and writes more rows for them to run. It skips the rows of a router that has intervals turned on or holds a glob, and the rows of a router's text. A port that answers otherwise fails its own tests, so the definition, not either port, decides what is right.

The `spec/README.md` file in the repository describes the definition in full, and says what lies outside it.
