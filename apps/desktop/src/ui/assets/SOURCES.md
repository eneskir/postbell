# Image sources

The SVGs in this folder are taken from the "90 Kütüphane" page of the Figma file "Postbell" with `tools/figma/export.js` and written by `npm run figma-import`; they are not edited by hand. The "Notice" section of this file goes into `THIRD_PARTY_NOTICES.md`.

`nav/tick.svg` (2026-11-13) was first taken directly from the pack (`doodle icons/SVG/interface/tick.svg`); since 2026-11-14 it also comes from `icon/nav/tick` in Figma.

`nav/copy.svg`, `nav/help.svg` and `nav/settings.svg` (2026-12-22) are taken directly from the pack (`copy.svg`, `question.svg` and `setting-2.svg` in `doodle icons/SVG/interface/`), scaled and centered to 16x16. `nav/brand-settings.svg` is the sliders icon that `nav/settings.svg` held before. Before the next `npm run figma-import`, add `icon/nav/copy`, `icon/nav/help` and `icon/nav/brand-settings` to Figma and put the gear in `icon/nav/settings`, or the import removes or undoes them.

`pages/` (2026-12-26): the photos of the sample pages in a brand's settings, made smaller for that preview. They are not in Figma.

## Notice

- `nav/` and `brand/`: adapted from the hand-drawn Doodle Icons pack (a cut margin was added to the stickers). License: CC0 1.0 (public domain). The pack's page: "Free icons for commercial and personal use under CC0 license - no attribution required." The pack's zip file has no license file (936 entries, counted on 2026-11-11); the license was read from the pack's own page (2026-11-11).
- `empty/`: from the Highlights library (Outdraw Design, highlights.design). License: CC0 1.0. The library's page: "The library is in the public domain under the CC0 License." Additional requests on the page: the library is not resold as one's own product, and it is not used in projects related to violence, crime or animal products. Postbell complies with both. The license was read from the page on 2026-11-11.
- `logo/`: the Postbell logo, the project's own drawing.
- `pages/`: photos on the sample pages, made smaller; a page may crop them.
  - Public domain or CC0 1.0, as each museum's own record says: `photo-night`, `photo-horses` and `photo-rain` by Alfred Stieglitz (Art Institute of Chicago, 66258, 66312, 66889); `book-jackal` (Art Institute of Chicago, 78159); `book-bear`, `book-frog` and `book-boar` (Cleveland Museum of Art, 1994.203, 1976.5, 1980.16).
  - `poster-maracaibo`: Wilfredo Rodríguez, CC0 1.0. https://commons.wikimedia.org/wiki/File:General_Rafael_Urdaneta_Bridge_view_from_the_lake_to_Cabimas_side.jpg
  - `poster-rotterdam`: Robert Hertel, CC BY 2.0 (https://creativecommons.org/licenses/by/2.0/). https://commons.wikimedia.org/wiki/File:De_Groene_Verbinding.png
  - `poster-stockholm`: Julian Herzog, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), cropped. https://commons.wikimedia.org/wiki/File:Vasabron_Vasa_bridge_Stockholm_2016_01.jpg
  - `poster-lisbon`: William Warby, cropped by Bruce1ee, CC BY 2.0 (https://creativecommons.org/licenses/by/2.0/). https://commons.wikimedia.org/wiki/File:Vasco_da_Gama_Bridge_B%26W_(crop2).jpg
