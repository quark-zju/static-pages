Run these commands from tests/algorithmica with Node.js 24 or later.

    npm ci
    npm test

The test command checks all translations, regenerates the static reader, then tests the DOM and translation helper. Use npm run check for just the complete translation check, node check.cjs to list missing files during translation, or npm run build to regenerate only. No Hugo, Chrome, separate upstream checkout or NODE_PATH is needed.

The book lives in ../../public/books/algorithmica. Edit zh/*.md and its subdirectories in parallel with content/english. Keep source line numbers in errata.md synchronized with upstream. Commit regenerated index.html, hpc and math assets with reader changes.

For line-based translation or revision, export a JSON array from the relevant English or Chinese Markdown. Keep line and source intact. Add a translation field with the replacement Markdown line, including indentation, list markers, links or the title prefix. Omit unchanged records or leave translation unset. Apply to the same input and inspect the output before copying it into zh. Never redirect output over the input file.

    book=../../public/books/algorithmica
    input="$book/zh/hpc/architecture/isa.md"
    node prose.cjs "$input" > edits.json
    # Edit edits.json, then run
    node prose.cjs "$input" edits.json > preview.md
    diff -u "$input" preview.md

The helper handles title and Markdown inline blocks. Edit raw HTML, fenced text outlines and front matter other than title directly. The structural check compares the translated files with English sources after editing.
