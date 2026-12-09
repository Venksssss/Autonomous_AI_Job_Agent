// Copies non-TypeScript assets (prompt templates) next to the compiled output.
const fs = require('node:fs');
const path = require('node:path');

const src = path.join(__dirname, '..', 'src', 'prompts');
const dest = path.join(__dirname, '..', 'dist', 'prompts');
fs.mkdirSync(dest, { recursive: true });
for (const file of fs.readdirSync(src)) {
  if (file.endsWith('.txt')) fs.copyFileSync(path.join(src, file), path.join(dest, file));
}
