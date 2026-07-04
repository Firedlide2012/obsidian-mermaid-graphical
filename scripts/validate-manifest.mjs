import { readFileSync, existsSync } from 'node:fs';

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
const required = ['id', 'name', 'version', 'minAppVersion', 'description', 'author'];

for (const key of required) {
  if (!manifest[key] || typeof manifest[key] !== 'string') {
    throw new Error(`manifest.json missing required string field: ${key}`);
  }
}

for (const file of ['main.js', 'styles.css']) {
  if (!existsSync(file)) {
    throw new Error(`Required release file missing: ${file}`);
  }
}

console.log(`manifest.json OK: ${manifest.id} ${manifest.version}`);
