# Contributing

A false alarm or a missed case is the most useful thing you can send. A few lines
of code that show it are enough; you do not need a fix.

## Report something

Open an issue with the matching form. Cut the example down to something you
wrote for the report. Do not paste private code, keys or connection strings:
issues here are public.

## Change something

```bash
git clone https://github.com/wojnarowicz-dev/looks-clean.git
cd looks-clean
npm ci
npm test
```

Node 18 or newer. CI runs the same command on Node 18, 20 and 22, on Ubuntu and
Windows.

`npm test` exits `2` on a clone, with one layer skipped: `known-answers` needs private checkouts. That is expected. Exit `1` means something failed. A false alarm goes into `test/fixtures/clean/`, which must report nothing.

1. Write the test first and run it on the old code. It has to fail there.
2. Change the code until it passes, and run the whole suite.
3. Keep one subject per pull request, on its own branch, and say in it what was
   wrong and how you checked.

A change that silences a false alarm also needs a test showing that a real case
next to it is still reported.

## Verifying your change

```bash
npm ci --ignore-scripts && npm test
```

That is the same pair CI runs. Exit `2` on a public clone is expected: one
layer cannot reach private checkouts. Exit `1` means something failed.

## Before a larger change

Open an issue first. A new rule or language is worth discussing before you spend
an evening on it.

By contributing you agree that your work is released under the [MIT license](LICENSE).
