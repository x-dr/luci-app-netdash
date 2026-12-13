import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RES_DIR = path.join(ROOT, 'htdocs', 'luci-static', 'resources');
const cache = new Map();

export function loadLuciModule(modName) {
	if (cache.has(modName))
		return cache.get(modName);

	const relPath = modName.replace(/\./g, '/') + '.js';
	const fullPath = path.join(RES_DIR, relPath);
	const src = fs.readFileSync(fullPath, 'utf8');

	const argNames = ['baseclass'];
	const argVals = [{ extend: (obj) => obj }];

	const reqRegex = /['"]require\s+([A-Za-z0-9_.-]+)(?:\s+as\s+([A-Za-z0-9_$]+))?['"]\s*;/g;
	let m;
	while ((m = reqRegex.exec(src)) !== null) {
		const dep = m[1];
		const alias = m[2] || dep.split('.').pop();
		if (dep === 'baseclass')
			continue;
		argNames.push(alias);
		argVals.push(loadLuciModule(dep));
	}

	const fn = new Function(...argNames, src);
	const exported = fn(...argVals);
	cache.set(modName, exported);
	return exported;
}
