# Contributing

Thanks for helping. The game is a portrait of a real town, so most of the useful work is data: houses, shops and
places that look the way they really do.

## Where your data may come from

- **Yes:** what you know yourself, photos you took yourself, OpenStreetMap, and sources with an open licence
  that allows this use (say which in your pull request).
- **No:** Google Maps, Google Street View, Apple Maps, Yandex, Bing or any other map or street-level imagery
  whose terms forbid copying from it, and photos taken by someone else without their permission.

Data contributions are published under the Open Database License, like the rest of the map data (see NOTICE).
By opening a pull request you agree to that, and to MIT for code.

## Real people

Do not add real people by name or nickname without their consent, and never in an insulting way.

## What to change where

- **Houses** (storeys, facade colour, roof): open the game with `?editor`, walk up to a house, press **K**,
  then "Izvezi" (export) and merge the result into `data/overrides.json`.
- **Shops:** `data/shops.json`, keyed by OSM way id; copy an existing entry. Signs say what kind of shop it is
  ("Pekara", "Frizerski salon"), not the name of the business.
  The id of a building is shown in the house editor.
- **Streets, buildings, land use:** fix them in OpenStreetMap, then `node scripts/fetch_osm.mjs`.
- **Bridges, the pool and other hand-made features:** `data/custom.json`, then rebuild the terrain (README).

After a data change run `npm run bake` and check the result with `npm run dev`. Commit the regenerated
`public/svrljig.json` together with your change.

## Code

`npm ci && npm run build` must pass (CI runs it on every pull request). There are no tests yet; describe how you
checked your change in the game. Using an AI coding agent is fine and expected; you are still responsible for
what it writes.
