// Builds both extensions into dist/. Usage: node build/build.mjs <uBOL-home clone> <version>
import { build } from 'esbuild';
import fs from 'node:fs'; import path from 'node:path';
const [, , ubol, version = '1.0.0'] = process.argv;
const root = path.resolve(import.meta.dirname, '..'), src = path.join(ubol, 'chromium');
const LISTS = ['ublock-filters', 'easylist', 'easyprivacy', 'pgl', 'ublock-badware', 'urlhaus-full',
  'annoyances-cookies', 'annoyances-overlays', 'kor-1'];
const dist = path.join(root, 'dist'); fs.rmSync(dist, { recursive: true, force: true });
const ad = path.join(dist, 'adios-ad-blocker'), dr = path.join(dist, 'drops-helper');
fs.cpSync(path.join(root, 'adblock'), ad, { recursive: true });
fs.cpSync(path.join(root, 'drops'), dr, { recursive: true });
for (const d of [ad, dr]) fs.copyFileSync(path.join(root, 'shared/update.js'), path.join(d, 'update.js'));

const cp = (rel, must = false) => {
  const from = path.join(src, rel);
  if (!fs.existsSync(from)) { if (must) throw new Error(`Missing from filter source: ${rel}`); return false; }
  fs.mkdirSync(path.dirname(path.join(ad, rel)), { recursive: true });
  fs.cpSync(from, path.join(ad, rel), { recursive: true }); return true;
};
for (const f of ['css-api', 'isolated-api', 'css-specific', 'css-generic', 'css-procedural-api', 'prevent-popup', 'prevent-popup-target'])
  cp(`js/scripting/${f}.js`, true);
for (const w of ['main', 'isolated']) for (const p of ['begin', 'end']) cp(`rulesets/scripting/scriptlet/${w}/scriptlet-${p}.js`, true);
cp('web_accessible_resources', true);

const consent = path.join(root, 'node_modules/@duckduckgo/autoconsent');
await build({ entryPoints: [path.join(root, 'adblock/consent.src.js')], outfile: path.join(ad, 'consent.js'), bundle: true, format: 'esm', target: 'chrome128', logLevel: 'warning' });
fs.rmSync(path.join(ad, 'consent.src.js')); fs.mkdirSync(path.join(ad, 'consent'));
fs.copyFileSync(path.join(consent, 'dist/addon-mv3/content.bundle.js'), path.join(ad, 'consent/content.js'));
fs.copyFileSync(path.join(consent, 'rules/compact-rules.json'), path.join(ad, 'consent/rules.json'));
fs.copyFileSync(path.join(consent, 'LICENSE'), path.join(ad, 'consent/LICENSE'));

const read = f => JSON.parse(fs.readFileSync(path.join(src, 'rulesets', f)));
const generic = new Map(read('generic-details.json')), info = read('ruleset-details.json');
const engine = [];
for (const id of LISTS) {
  cp(`rulesets/main/${id}.json`, true);
  const e = { id, regex: cp(`rulesets/regex/${id}.json`) };
  e.generic = cp(`rulesets/scripting/generic/${id}.js`);
  e.specific = cp(`rulesets/scripting/specific/${id}.js`) && cp(`rulesets/scripting/specific/${id}.json`);
  e.popup = cp(`rulesets/scripting/popup/${id}.js`);
  e.main = cp(`rulesets/scripting/scriptlet/main/${id}.js`);
  e.isolated = cp(`rulesets/scripting/scriptlet/isolated/${id}.js`);
  const g = generic.get(id) || {}; e.unhide = g.unhide || []; e.hide = g.hide || [];
  engine.push(e);
}
fs.writeFileSync(path.join(ad, 'rulesets/engine.json'), JSON.stringify(engine));
const total = LISTS.reduce((n, id) => n + (info.find(i => i.id === id)?.filters.accepted || 0), 0);
fs.writeFileSync(path.join(ad, 'rulesets/info.json'), JSON.stringify({ total, built: new Date().toISOString().slice(0, 10) }));
fs.copyFileSync(path.join(ubol, 'LICENSE'), path.join(ad, 'LICENSE'));

const am = JSON.parse(fs.readFileSync(path.join(ad, 'manifest.json')));
am.version = version;
const on = new Set(['ublock-filters', 'easylist', 'easyprivacy', 'pgl', 'ublock-badware', 'urlhaus-full']);
am.declarative_net_request = { rule_resources: LISTS.map(id => ({ id, enabled: on.has(id), path: `rulesets/main/${id}.json` })) };
am.web_accessible_resources = [{ resources: ['web_accessible_resources/*'], matches: ['<all_urls>'], use_dynamic_url: true }];
fs.writeFileSync(path.join(ad, 'manifest.json'), JSON.stringify(am, null, 2));
const dm = JSON.parse(fs.readFileSync(path.join(dr, 'manifest.json'))); dm.version = version;
fs.writeFileSync(path.join(dr, 'manifest.json'), JSON.stringify(dm, null, 2));
console.log(`Built ${version} with ${total} filters`);
