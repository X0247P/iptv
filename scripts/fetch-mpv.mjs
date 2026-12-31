// Lädt den offiziellen mpv-Build und prüft ihn gegen die hier festgeschriebene SHA-256.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = 'v0.42.0';
const FILE = `mpv-${VERSION}-x86_64-pc-windows-msvc.zip`;
const SHA256 = '8dd69cbab079086765fa5d873c09513b2834b85d146c1301718a757e8c0595ef';
const URL_ = `https://github.com/mpv-player/mpv/releases/download/${VERSION}/${FILE}`;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'vendor', 'mpv');

if (existsSync(path.join(target, 'mpv.exe'))) {
  console.log('mpv ist schon da:', target);
  process.exit(0);
}

console.log('Lade', URL_);
const res = await fetch(URL_);
if (!res.ok) throw new Error(`Download fehlgeschlagen: HTTP ${res.status}`);
const data = Buffer.from(await res.arrayBuffer());
const hash = createHash('sha256').update(data).digest('hex');
if (hash !== SHA256) throw new Error(`Prüfsumme passt nicht.\n erwartet ${SHA256}\n erhalten ${hash}`);
console.log('Prüfsumme stimmt.');

mkdirSync(target, { recursive: true });
const zip = path.join(root, 'vendor', FILE);
writeFileSync(zip, data);
execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', target]);
rmSync(zip);
console.log('Entpackt nach', target);
