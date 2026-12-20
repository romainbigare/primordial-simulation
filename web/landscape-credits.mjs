// Build the attribution page separately. No credit data has to be loaded with the map.
import { readFileSync } from 'node:fs';
import './textures/bake/credits.mjs';

const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
function link(url, label) {
  if (!url.startsWith('https://')) throw new Error('Expected an HTTPS credit link');
  return `<a href="${escape(url)}" rel="noreferrer">${escape(label)}</a>`;
}

function credit(record) {
  const changes = [...new Set(record.uses.map(u => u.modifications))].join(' ');
  return `<li><b>${link(record.source, record.title)}</b> · ${escape(record.credit)}
    <small>${link(record.license_url, record.license)} · ${escape(changes)}</small></li>`;
}

export function landscapeCredits() {
  const { sources } = JSON.parse(readFileSync('textures/bake/credits.json', 'utf8'));
  const sections = ['CC-BY-4.0', 'CC0-1.0'].map(license => {
    const rows = Object.entries(sources).filter(([key, value]) => !key.startsWith('project:') && value.license === license)
      .map(([, value]) => value).sort((a, b) => a.title.localeCompare(b.title, 'en'));
    return `<h2>${escape(license)}</h2><ul>${rows.map(credit).join('\n')}</ul>`;
  });
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Landscape credits · Emergent World</title>
<style>
body{font:16px/1.55 system-ui,sans-serif;max-width:46rem;margin:3rem auto;padding:0 1rem;color:#213125;background:#f9f8f2}
h1,h2{font-family:Georgia,serif;line-height:1.2}h2{margin-top:2em}
ul{list-style:none;padding:0}li{border-top:1px solid #d3d7c9;padding:1em 0;overflow-wrap:anywhere}
small{display:block;color:#4e5d53;margin-top:.35em}a{color:#146155;text-underline-offset:.18em}
</style><main><p>Emergent World</p><h1>Landscape credits</h1>
<p>These artists contributed the photographs and models used in the landscape.
Select a work to see its source or follow the licence link for its terms.</p><p><a href="SOURCES.txt">All texture sources and credits, including animals</a></p>
${sections.join('\n')}</main></html>`;
}
