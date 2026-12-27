// Collects the app's screens into www/. Look and icons come from the website's public/ folder, so both stay alike.
// API_URL overrides the address of the API, for trying the app against a local one.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const here = (p) => new URL(p, import.meta.url);
const pkg = JSON.parse(readFileSync(here('package.json')));
const he = JSON.parse(readFileSync(here('src/i18n/he.json')));
const en = JSON.parse(readFileSync(here('src/i18n/en.json')));
const missing = [...Object.keys(he).filter((k) => !(k in en)), ...Object.keys(en).filter((k) => !(k in he))];
if (missing.length) throw new Error(`Texts missing in one language: ${missing.join(', ')}`);

rmSync(here('www'), { recursive: true, force: true });
mkdirSync(here('www'));
cpSync(here('src'), here('www'), { recursive: true });
cpSync(here('../public/fonts'), here('www/fonts'), { recursive: true });
for (const f of ['icon.svg', 'icons.svg']) cpSync(here(`../public/${f}`), here(`www/${f}`));
writeFileSync(here('www/style.css'), readFileSync(here('../public/style.css'), 'utf8').replaceAll("url('/fonts/", "url('fonts/"));
writeFileSync(here('www/config.js'), readFileSync(here('src/config.js'), 'utf8').replace('__API__', process.env.API_URL || pkg.apiUrl).replace('__VERSION__', pkg.version));

const { SAMPLE_RECIPES } = createRequire(import.meta.url)('../sample-recipes.js');
const english = JSON.parse(readFileSync(here('src/i18n/samples.en.json')));
writeFileSync(here('www/samples.json'), JSON.stringify(SAMPLE_RECIPES.map(({ slug, group, ...text }) => {
  if (!english[slug]) throw new Error(`Sample recipe without English text: ${slug}`);
  const [name, ingredients, instructions] = english[slug];
  return { slug, group, he: text, en: { name, ingredients, instructions, description: group === 'breakfast' ? english.breakfast : english.meal } };
})));
