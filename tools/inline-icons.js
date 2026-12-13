// Replace <i data-lucide="name" class="..."></i> with inline Lucide SVGs.
const fs = require('fs'); const lucide = require('lucide');
const toPascal = s => s.replace(/(^|-)([a-z0-9])/g, (_, __, c) => c.toUpperCase());
const attrs = o => Object.entries(o).map(([k, v]) => `${k}="${String(v).replace(/"/g, '&quot;')}"`).join(' ');
let missing = new Set();
for (const f of process.argv.slice(2)) {
  let h = fs.readFileSync(f, 'utf8');
  h = h.replace(/<i\s+([^>]*?)data-lucide="([a-z0-9-]+)"([^>]*)><\/i>/g, (m, pre, name, post) => {
    const node = lucide.icons[toPascal(name)];
    if (!node) { missing.add(name); return m; }
    const rest = (pre + post).trim();
    const cls = (rest.match(/class="([^"]*)"/) || [, ''])[1];
    const id = (rest.match(/id="([^"]*)"/) || [, ''])[1];
    const children = node.map(([tag, a]) => `<${tag} ${attrs(a)}/>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-${name}${cls ? ' ' + cls : ''}"${id ? ` id="${id}"` : ''} aria-hidden="true">${children}</svg>`;
  });
  fs.writeFileSync(f, h);
}
if (missing.size) console.log('missing:', [...missing].join(','));
