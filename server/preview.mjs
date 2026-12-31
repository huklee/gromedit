// What a messenger shows for the link of a film: its title, trip, length and picture. The page itself is the same file for every film.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { OUT, WEB } from './config.mjs';
import { file } from './projects.mjs';
import { read, there } from './util.mjs';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt()};`);
export async function preview(id, site) {
  const [html, p, all, pic] = await Promise.all([fs.readFile(path.join(WEB, 'editor.html'), 'utf8'), read(file(id)), read(path.join(OUT, 'index.json')).catch(() => []), there(path.join(OUT, `${id}.jpg`))]);
  const d = all.find(d => d.id === id), sec = Math.round(d?.seconds || 0), text = [p.trip, sec && `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`].filter(Boolean).join(' · ');
  const tags = { 'og:site_name': 'gromedit', 'og:type': 'website', 'og:title': p.name, 'og:description': text, ...(pic && { 'og:image': `${site}/data/samples/${id}.jpg?v=${d?.version || 0}`, 'og:image:width': 960, 'og:image:height': 540, 'og:image:alt': p.name }) }; // no og:url: some apps would open it and lose the place in the film
  return html.replace('<title>gromedit</title>', () => `<title>${esc(`${id} ${p.name}`)}</title>\n<meta name="description" content="${esc(text)}">\n<meta name="twitter:card" content="${pic ? 'summary_large_image' : 'summary'}">\n${Object.entries(tags).map(([k, v]) => `<meta property="${k}" content="${esc(v)}">`).join('\n')}`);
}
