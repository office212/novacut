// Copies the Capacitor runtime used by the Android app into app/vendor (harmless in browsers).
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(join(root, 'app', 'vendor'), { recursive: true });
copyFileSync(join(root, 'node_modules/@capacitor/core/dist/capacitor.js'), join(root, 'app/vendor/capacitor.js'));
console.log('Copied app/vendor/capacitor.js');
