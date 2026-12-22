# Image sources

The SVGs in this folder are taken from the "90 Kütüphane" page of the Figma file "Postbell" with `tools/figma/export.js` and written by `npm run figma-import`; they are not edited by hand. The "Notice" section of this file goes into `THIRD_PARTY_NOTICES.md`.

`nav/tick.svg` (2026-11-13) was first taken directly from the pack (`doodle icons/SVG/interface/tick.svg`); since 2026-11-14 it also comes from `icon/nav/tick` in Figma.

`nav/copy.svg`, `nav/help.svg` and `nav/settings.svg` (2026-12-22) are taken directly from the pack (`copy.svg`, `question.svg` and `setting-2.svg` in `doodle icons/SVG/interface/`), scaled and centered to 16x16. `nav/brand-settings.svg` is the sliders icon that `nav/settings.svg` held before. Before the next `npm run figma-import`, add `icon/nav/copy`, `icon/nav/help` and `icon/nav/brand-settings` to Figma and put the gear in `icon/nav/settings`, or the import removes or undoes them.

## Notice

- `nav/` and `brand/`: adapted from the hand-drawn Doodle Icons pack (a cut margin was added to the stickers). License: CC0 1.0 (public domain). The pack's page: "Free icons for commercial and personal use under CC0 license - no attribution required." The pack's zip file has no license file (936 entries, counted on 2026-11-11); the license was read from the pack's own page (2026-11-11).
- `empty/`: from the Highlights library (Outdraw Design, highlights.design). License: CC0 1.0. The library's page: "The library is in the public domain under the CC0 License." Additional requests on the page: the library is not resold as one's own product, and it is not used in projects related to violence, crime or animal products. Postbell complies with both. The license was read from the page on 2026-11-11.
- `logo/`: the Postbell logo, the project's own drawing.
