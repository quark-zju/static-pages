Run these commands here with Node.js 24 or later.

    npm ci
    node check.cjs --complete
    node build.cjs
    node test-reader.cjs

The reader uses the English sources in ../../public/books/algorithmica/content/english, parallel Markdown under zh and notes in errata.md. Keep source line numbers in the notes synchronized with upstream. Commit regenerated index.html, hpc and math assets with reader changes.
