// Baut die fertige Anwendung nach dist/IPTV-win32-x64/IPTV.exe
import { packager } from '@electron/packager';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mpv = path.join(root, 'vendor', 'mpv');
if (!existsSync(path.join(mpv, 'mpv.exe'))) throw new Error('mpv fehlt. Zuerst "npm run setup" ausführen.');

const [out] = await packager({
  dir: root,
  out: path.join(root, 'dist'),
  overwrite: true,
  platform: 'win32',
  arch: 'x64',
  name: 'IPTV',
  icon: path.join(root, 'build', 'icon.ico'),
  asar: true,
  extraResource: [mpv, path.join(root, 'LICENSE'), path.join(root, 'THIRD-PARTY.md')],
  // In die App gehören nur package.json, src und das Symbol. src/web ist der Teil für Android.
  ignore: (file) => Boolean(file) && (/^\/src\/web/.test(file) || !/^\/(package\.json$|src(\/|$)|build$|build\/icon\.ico$)/.test(file)),
  win32metadata: { FileDescription: 'IPTV', ProductName: 'IPTV' },
});
for (const extra of ['mpv.com', 'mpv-register.bat', 'mpv-unregister.bat']) {
  rmSync(path.join(out, 'resources', 'mpv', extra), { force: true });
}
console.log('Fertig:', path.join(out, 'IPTV.exe'));
