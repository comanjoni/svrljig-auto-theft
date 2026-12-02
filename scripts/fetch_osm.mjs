// Download the OpenStreetMap data the bake reads, from the Overpass API:
//   node scripts/fetch_osm.mjs   → data/raw.json, data/rail.json, data/leisure.json
// Names are converted to Latin (scripts/latin.mjs) and contact details (phone, e-mail) are dropped, since the game
// does not use them. Then run `node scripts/bake.mjs`.
import fs from 'node:fs';
import { latin } from './latin.mjs';

const ENDPOINT = 'https://overpass-api.de/api/interpreter';
const TOWN = '43.404,22.104,43.426,22.141'; // south,west,north,east around central Svrljig
const RAIL = '43.398,22.053,43.439,22.126'; // the railway along the valley, a few km either side of town
const QUERIES = {
  raw: `[out:json][timeout:120];
(
  way["building"](${TOWN});
  way["highway"~"^(primary|secondary|tertiary|unclassified|residential|service|track|footway|path|steps|living_street)$"](${TOWN});
  way["landuse"~"^(forest|grass)$"](${TOWN});
  way["natural"="wood"](${TOWN});
  way["leisure"~"^(park|pitch|sports_centre)$"](${TOWN});
  way["waterway"~"^(river|stream|ditch|dam)$"](${TOWN});
);
out geom;`,
  rail: `[out:json][timeout:120];
(
  way["railway"="rail"](${RAIL});
  node["railway"~"^(level_crossing|crossing|station|halt)$"](${RAIL});
);
out geom;`,
  leisure: `[out:json][timeout:120];
way["leisure"~"^(swimming_pool|pitch|sports_centre|stadium)$"](${TOWN});
out geom;`,
};
const DROP = /^(phone|email|fax|contact:(phone|email|fax|mobile))$/;

for (const [name, q] of Object.entries(QUERIES)) {
  let res;
  for (let attempt = 1; ; attempt++) { // the public Overpass server is often busy: retry a few times
    res = await fetch(ENDPOINT, { method: 'POST', headers: { 'User-Agent': 'svrljig-auto-theft (github.com/comanjoni/svrljig-auto-theft)' }, body: new URLSearchParams({ data: q }) });
    if (res.ok) break;
    if (attempt === 4) throw new Error(`${name}: Overpass ${res.status}`);
    console.log(`${name}: Overpass ${res.status}, retrying in ${30 * attempt} s`);
    await new Promise(r => setTimeout(r, 30000 * attempt));
  }
  const json = JSON.parse(latin(await res.text()));
  for (const e of json.elements) if (e.tags) for (const k of Object.keys(e.tags)) if (DROP.test(k)) delete e.tags[k];
  fs.writeFileSync(new URL(`../data/${name}.json`, import.meta.url), JSON.stringify(json));
  console.log(`data/${name}.json: ${json.elements.length} elements`);
}
