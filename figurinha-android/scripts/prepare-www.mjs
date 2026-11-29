// Copia o app web (pasta figurinha/) para www/, que vai dentro do APK, e liga o Capacitor.
import { cpSync, rmSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, '..', 'figurinha');
const www = join(root, 'www');

rmSync(www, { recursive: true, force: true });
cpSync(src, www, { recursive: true });
copyFileSync(join(root, 'node_modules', '@capacitor', 'core', 'dist', 'capacitor.js'), join(www, 'capacitor.js'));

const html = readFileSync(join(www, 'index.html'), 'utf8');
const tag = '<script type="module" src="app.js';
if (!html.includes(tag)) throw new Error('index.html: não achei o <script src="app.js">');
writeFileSync(join(www, 'index.html'), html.replace(tag, `<script src="capacitor.js"></script>\n  ${tag}`));
console.log('www pronto.');
