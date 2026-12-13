# Build tools (not served)

The site is plain HTML. These files only matter when you change the 3D scenes or the
Tailwind classes used by the inner pages.

- `scene3d.src.js` is the source of `js/scene3d.js` (the 3D hero scenes). Rebuild with:
  `npm i three esbuild && npx esbuild tools/scene3d.src.js --bundle --minify --format=esm --target=es2020 --outfile=js/scene3d.js`
- `tailwind.config.js` builds `css/tw.css` from the classes used in the inner pages:
  `npx tailwindcss@3 -c tools/tailwind.config.js -i tools/tw.in.css -o css/tw.css --minify`
- `inline-icons.js` turns `<i data-lucide="name">` into inline SVGs (needs `npm i lucide`).
