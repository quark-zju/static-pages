Do not modify README.md by default. Put project specific instructions in AGENTS.md.

## Subproject tests

Do not modify the repository-wide GitHub Actions workflow for subproject work.
Keep subproject tests in a dedicated subdirectory and run them locally. For
the cube pattern transformer, run `node --test *.test.mjs` from
`tests/cube-pattern-transformer/` with Node.js 22 or later.

## Publishing userscripts

Place each `.user.js` file in `public/userscripts/` and add its `name`,
`description`, and `file` to `public/userscripts/metadata.json`. Set both
`@updateURL` and `@downloadURL` in the script header to its published URL under
`https://s.0x1e31.net/userscripts/`. For an update, keep the filename, `@name`,
and `@namespace` stable and increase `@version`.

