Do not modify README.md by default. Put project specific instructions in AGENTS.md.

## Publishing userscripts

Place each `.user.js` file in `public/userscripts/` and add its `name`,
`description`, and `file` to `public/userscripts/metadata.json`. Set both
`@updateURL` and `@downloadURL` in the script header to its published URL under
`https://s.0x1e31.net/userscripts/`. For an update, keep the filename, `@name`,
and `@namespace` stable and increase `@version`.

