# Content package contract

Three schemas are the contract between the content pipeline and Postbell: `manifest.schema.json` (package version 1), `manifest-v2.schema.json` (package version 2) and `decision.schema.json` (Postbell's decision file). A fourth, `pages.schema.json`, describes a file of Postbell's own, which a pipeline can ignore. Both sides read these files in this repository and keep no version of their own. Postbell generates its types and validators from them: run `npm run contract` in `apps/desktop` to write `apps/desktop/src/core/*.gen.ts`; `npm run check` fails when one is stale.

## Package
- Each brand has an archive folder, set in Postbell, that Postbell reads in place. Postbell finds `manifest.json` files up to three folders below it; folders inside a package folder belong to that package. The pipeline lays it out as `<YYYY-MM-DD>/<content>/manifest.json`; Postbell uses the manifest's `brand`, `date` and `id`, not the folder names.
- In a brand's folder `id` is unique, and the share record's key is the brand and the `id`. Packages are read in the order of their folder paths: a later package with the same `id` gives `duplicate-id`, a manifest of another brand `brand-mismatch`, and Postbell skips it; a package that fails does not hold its `id`.
- File paths are relative to the manifest's folder, use `/` and never leave it; in version 2 no part of a path ends with `.`. The last part of a listed path is never `manifest.json` or a `postbell-*` name in any letter case, and two paths never differ only in letter case.
- JSON files are UTF-8 without a BOM and never repeat a key (Postbell would read the last); `manifest.json` is at most 1 MiB. Both sides read a file and close it at once; a writer whose rename fails retries for a few seconds.
- Every object is closed: a field the schema does not list fails with the rule `additionalProperties`.
- Lengths count Unicode code points. Patterns are ECMAScript regular expressions (`u` flag) and match the whole value. Ids and brand keys are ASCII lowercase letters and digits in groups joined by single hyphens. Hashes are lowercase hex.

## Who writes what
- Postbell's tool server for AI apps (`postbell --mcp`) is a pipeline too: it writes version 2 packages under `ai/<id>/` in a brand's folder, replaces or removes only those, and never writes a decision file. Being part of Postbell, it also writes `postbell-ai.json` (the post's brand and id) into each post folder it makes, and changes or removes only folders that hold one.
- The posts the designer writes in Postbell are version 2 packages too, under `posts/<id>/` with a `postbell-post.json` in each. Postbell edits and removes only posts written in it, these and the ones under `ai/`; a removed post goes to the Recycle Bin.
- The pipeline writes `manifest.json` and the package's files; Postbell never changes them. It writes the files first and the manifest last, through a temporary file and a rename, so Postbell never reads a manifest that lists a file not yet written; it may delete files no manifest lists, except `postbell-*` files. When it replaces a file, the file gets a new modification time (a copy never keeps the old one).
- Postbell writes `postbell-decision.json` next to a version 2 manifest, through a temporary file and a rename, and ignores one next to a version 1 manifest. Its temporary and set-aside files are also named `postbell-*`. The pipeline may read `postbell-*` files and never writes, renames or deletes one, except by withdrawing the whole package.
- When Postbell draws a post's pages, the pages are listed files like any other image. What they were made of stays beside the manifest, not listed in it: `postbell-pages.json` and the photos, `postbell-picture-<first 16 hex digits of the photo's sha256>.<ext>`, and the logo on them, `postbell-logo.<ext>`. Only Postbell writes, reads and removes these.
- To change a package, the pipeline writes a new `manifest.json` with the same `id` in the same folder. A change is a different byte in the manifest or in a file it lists, so the pipeline writes the same bytes for the same content (key order, spacing, image encoding) and keeps file and work ids and the order of replies for the same content, so that notes keep their target. Postbell keeps the last decision and shows the designer that the package changed since.
- To move a package to another day, the pipeline changes `date` and keeps the folder; a `day` the designer set still wins.
- To withdraw a package, the pipeline deletes its whole folder, decision file included.

## Fields (version 1)
- `schemaVersion`: 1. A schema change bumps the version; Postbell still reads older versions. A missing `schemaVersion` gives `invalid-shape`; a value Postbell does not read, also `"1"` as text, gives `unknown-version`.
- `id`: content id, at most 80 characters; never changes.
- `brand`: the brand key, at most 40 characters; matches the brand in Postbell.
- `date`: share day (the designer's calendar day). The package has no time: it comes from the brand's schedule.
- `language`: `en` or `tr`.
- `title`: the content name, shown in Postbell's lists.
- `approval`: `approved`, `pending`, `revision`. Postbell shows only approved packages; the others give `not-approved`.
- `files`: `id`, `kind` (`video`, `image`), `role` (`main`: the content's main video or image; `detail`: a close crop of the main image; `card`: a still image made for one platform), `path`, `width`, `height` (pixels), and `durationSec` for video.
- `entries`: one entry per platform: `platform` (`x`, `instagram-reels`, `instagram-post`, `tiktok`, `youtube-shorts`, `pinterest`), `file` (a file `id`), `text` (share text), `aiLabel` (whether the platform needs an AI label).
- `sources`: `title`, `url` (https), `license`; at least one source.
- `aiUsage`: `voice`, `visuals`, `text`: whether that part was made with AI.

Rules the schema cannot express live in Postbell's parser (`apps/desktop/src/core/manifest.ts`), rule name in brackets: every string is well-formed Unicode, so a lone surrogate such as the `\ud83d` escape fails (`unicode`); the day exists in the calendar (`date`); file ids and platforms do not repeat (`unique`); an entry's file is in `files` (`reference`); video has a duration (`required`). Whether a file is really in the folder is the loader's job (the share shows a missing-file blocker).

## Fields (version 2)
As version 1, except:
- `schemaVersion`: 2. Version 2 and the decision file's version 1 were extended in place on 2026-12-10 instead of getting a new version: entries, skips and reply targets take `threads`, `facebook` and `bluesky`, and the decision file's `approvedManifest` became `manifestText`, now also on `revision` rows. This is the one exception to the rule that a schema change bumps the version (Fields, version 1): no installed or distributed Postbell had read either file before.
- No `approval`: the designer decides in Postbell, and the decision is in `postbell-decision.json`.
- `rights`: the rights of the content as a whole: `public-domain`, `recent` (works still in copyright, shared with credit) or `own` (the brand's own work). It decides which credit fields a work needs.
- `risk` (optional): a note for the designer on rights or facts, in Turkish; Postbell shows it as written at the top of the card.
- `works` (optional): every artwork the package shows, each with `id` and the optional credit fields `maker`, `title`, `year` and `source` (free text: where the image comes from, such as a museum). The credit is written once here, for the card and the credit check; the share texts carry whatever credit the post needs. An unknown value is written as the source gives it (`c. 1925`, `n.d.`).
- `files`: roles add `cover` (a carousel's first page), `work` (shows a work), `note` (a page about a work) and `thumbnail` (a video's cover image, set when the video is uploaded). Optional `alt`, on images only: the alt text to paste for that image. `work`: the id of the work the file shows or is about; required on a `work` file, optional on the others. `durationSec` only on video.
- `files` may be empty, as may an entry's `files`: a post with no files is a text-only post, which Postbell shares only on `x`, `threads`, `facebook` and `bluesky`.
- `entries`: at most one per platform; `platform` adds `threads`, `facebook` (a Facebook Page post), `bluesky` and `youtube` (a long video). `title`: the video title, required on `youtube` and `youtube-shorts` and allowed only there. `files` (file ids in carousel order) instead of `file`; files no entry uses are allowed. `text` is the share text as posted and may be empty; it is complete, because Postbell never builds text from `works`. `replies`, only on `x`, `threads` and `bluesky`: the parts that follow the first, in order, each with `text` (not empty) and optional `files`. On `x` and `bluesky` they are posted in order as a thread, each reply under the one before it; on `threads` they are the post's later parts, while `text` and `files` are its first. The pipeline writes every text in full, mentions included with the platform's own account names; Postbell builds no text from another entry. `aiLabel`: the pipeline sets it from each platform's AI-label rules and `aiUsage`.
- `sources`: the references behind the text, such as a note's source; may be empty; `url` and `license` are optional.

Credit: when `rights` is `public-domain` or `recent`, every work in `works` needs `maker`, `title`, `year` and `source`; when `own`, only `title`. A field that is empty after JavaScript's `trim()` counts as missing. A `public-domain` or `recent` package with no works fails the credit check too. A missing credit does not fail the parse: Postbell shows it on the card and keeps «Onayla» closed.

Parser rules on top of version 1's: work ids do not repeat, two files do not share a path even in letter case, an entry with its replies uses a file at most once, and an entry lists at most one `thumbnail` (`unique`); every file id in an entry or a reply is in `files`, and every `work` is in `works` (`reference`); a `work` file has a `work`, and a `youtube` or `youtube-shorts` entry has a `title` (`required`); `replies` (even empty) only on `x`, `threads` and `bluesky`, `title` only on `youtube` and `youtube-shorts`, `alt` only on images, `durationSec` only on video, a `thumbnail` only on an image and only in the `files` of an entry that also lists a video, and the last part of a listed path is not `manifest.json` or a `postbell-*` name in any letter case (`not-allowed`). Platform limits, such as four images in an X post or reply, the length of a Threads part or of a YouTube title, are Postbell's share checks, not the contract.

## Decision file (`postbell-decision.json`, version 1)
- `schemaVersion`: 1. `packageId`: the manifest's `id`. The file is at most 16 MiB; each approved and revision row carries the manifest text, so a package with a large manifest has room for fewer decisions.
- `history`: the designer's decisions, oldest first, at most 500. Postbell only appends, and refuses a decision that would pass 500 rows or 16 MiB, saying why. Each row has `at`, `state`, `notes` and `fingerprint`, and `undo` and `manifestText` where they apply. The last row is the current decision. An empty history, like a missing file, means no decision yet.
- `at`: a real moment: the date exists, hours 00-23, minutes and seconds 00-59, and an offset of at most ±14:00 with minutes 00-59. Compared as instants, no row is earlier than the row before it; when the clock is behind the last row, Postbell writes the last row's `at`.
- `state`: `approved` («Onayla»), `revision` («Değişsin»), `held` («Beklet»), `pending` (no decision: «Kararı geri al» left none in effect).
- `undo`: true on a row that «Kararı geri al» added; leaving it out means false. The row restores an earlier decision with its `state`, `notes`, `fingerprint` and `manifestText`, or, when none is left, is `pending` with no notes; which decision is Postbell's choice, and the row stands on its own like any other.
- `notes`: `text` and `target`. A target has `kind` and exactly the fields that kind needs:
  - `content` (the whole package): none.
  - `file` (the image itself) and `alt` (its alt text): `file`.
  - `credit` (a work's credit): `work`.
  - `entry` (a platform's whole post), `title` (its video title) and `text` (its share text): `platform`.
  - `reply` (one of `replies`): `platform`, which is `x`, `threads` or `bluesky`, and `reply`, the index in `replies` from 0.

  Targets are not checked against the manifest: a note stays valid after a newer manifest drops its target.
- `fingerprint`: the package the decision is about (for a restored decision, the package of the decision it restores; for `pending`, the package when the row was written). `manifest` is the sha256 of the manifest file's bytes. `files` has one item per distinct path the manifest lists that is in the folder, in ASCII order: `path`, `sha256`, `size` (bytes) and `modifiedMs` (last modification, milliseconds since 1970-01-01 UTC).
- A package matches a fingerprint when the sha256 of its manifest and the set of its listed paths that are in the folder, with their sha256, are the fingerprint's; a file whose size and modification time are the fingerprint's counts as unchanged without hashing. Both sides use this rule, which is why a replaced file gets a new modification time.
- `manifestText`: on every `approved` and `revision` row and on no other: the manifest text as decided, to show what changed later. The sha256 of its UTF-8 bytes is `fingerprint.manifest`.
- `skipped`: platforms the designer chose not to share; nothing for the pipeline to change.
- `day` (optional): a real day the designer moved the content to, which may be any day; Postbell shows the content on it instead of `date`, and a `day` equal to `date` means not moved. The pipeline keeps its folder and its `date`.

For the pipeline, by the current decision:
- No decision (no file, empty history or `pending`), `held`, or a file that breaks the schema or a parser rule: nothing to do.
- `revision`: act on that row's notes (none: nothing to do) while the package matches the row's fingerprint; once the package has changed, the change waits for the designer. Earlier rows are history.
- `approved`: the package is approved while it matches the row's fingerprint. Postbell never posts by itself: only then does it list a version 2 package for the designer to share.

Parser rules, rule name in brackets: every string is well-formed Unicode (`unicode`); `packageId` is the manifest's `id` (`package`); `skipped` does not repeat (`unique`); `at` is a real moment (`moment`) and no earlier than the row before (`order`); `day` exists (`date`); a target has all its kind's fields (`required`) and no others, a `reply` target's platform is `x`, `threads` or `bluesky`, and a `title` target's is `youtube` or `youtube-shorts` (`not-allowed`); `manifestText` is on approved and revision rows only (`required`, `not-allowed`) and its hash is `fingerprint.manifest` (`hash`); `fingerprint.files` is in ASCII order without repeats (`order`, `unique`).

A decision file that fails gives `invalid-decision` with a path and a rule (`json` for text that is not JSON or starts with a BOM, `size`, `newer-version`, a schema rule or a rule above), and Postbell reads the package as undecided. A file whose `schemaVersion` is a whole number above 1 is from a later Postbell: it is left as it is, and Postbell does not decide on that package. Before Postbell writes over any other failing file, it renames it to `postbell-decision-broken-<YYYYMMDDTHHMMSSZ>.json` (UTC); those stay until the designer removes them.

## Pages file (`postbell-pages.json`, version 1)
- `look`: the values the pages were drawn with. `size`: width and height in pixels. `photo`: where a cover's or large photo page's photo stands: over the whole page (`full`), to the page edges beside the text (`edge`), inside the margins (`framed`). `margin` and `gap` in pixels. `font`: all texts but the credit, with `lead` as the line height in text sizes; `small`: the credit. `sizes`: the largest text size of each kind of text; a long text is drawn smaller. `colors`: background and text of ordinary pages (`paper`, `ink`), the credit (`soft`), background and text of big number pages, and of covers when `photo` is `edge` (`strong`, `onStrong`). `logo`: a file in the brand's folder, drawn on covers.
- `pictures`: `id`, `path` beside the manifest, `keep`: the box around the main subject, as shares of the picture's width and height from its top left corner, absent when the designer picked the picture, and `credit` as drawn on the page.
- `pages`, in posting order: `file` (the drawn page's `path` in the manifest), `kind` and what that kind needs:
  - `cover`, `photo` and `text-photo`: `text` and `picture`, and `move` when the designer placed the photo by hand: `x` and `y` as shares of the photo's area on the page, `zoom` on top of the automatic size.
  - `number`: `number` and `text`.
  - `whole-photo`: `picture`, optional `text`; the photo is never cut.
  - `text`: `text`.
- `checks` on a page: what the drawing found. The page is wrong with `overflow` (a `part` does not fit), `contrast` (a `part` is under 4.5:1; `value` is its ratio) or `credit` (its photo has none). The others are for a person to judge: `cut` and `covered` (`value`: percent of the main subject outside the photo's area or under the text), `soft` (how many times the photo is enlarged), `small-photo` (the photo's height in pixels).
- The pages belong to the post only while each of the manifest's `files` is one of these pages; the post then has the pages of its `files`, in the order of the `files`. Otherwise it is one with plain images and the pages file says nothing about it.

Parser rules on top of the schema: every string is well-formed Unicode (`unicode`); picture ids and page files do not repeat (`unique`); `left` is smaller than `right` and `top` than `bottom` (`order`); a page has its kind's fields (`required`) and no others (`not-allowed`); its `picture` is in `pictures` (`reference`); a check has its code's `part` and `value` (`required`) and no others (`not-allowed`). A file that fails gives `invalid-pages` with a path and a rule, `newer-version` for one from a later Postbell; the post is then shown as one with plain images.

## Error codes
- Manifest: `invalid-json` (not JSON, also a file starting with a BOM), `unknown-version` (a version Postbell does not read), `invalid-shape` (field path such as `entries[0].replies[1].files`, and rule, e.g. `title` `required`), `not-approved` (version 1 only: pending or in revision). Order: version first, then the schema and the parser rules, approval last; Postbell reports only the first failure it finds.
- Decision file: `invalid-decision` (path and rule).
- Pages file: `invalid-pages` (path and rule).
- Loader: `manifest-unreadable` (over 1 MiB or not UTF-8 text), `newer-version` (what the loader shows for `unknown-version` when the version is a whole number above the newest Postbell reads), `duplicate-id`, `brand-mismatch`.

## Sample packages (`fixtures/`)
Made-up data, two brands (`initech`, `globex`), days 2026-11-12 to 2026-11-18. Images are small flat-color PNGs; videos are empty placeholder files.

| Package | Expected |
|---|---|
| `initech/2026-11-12/hidden-dog`, `…/2026-11-14/signature`, `globex/2026-11-12/gizli-kopek` | video package, parses |
| `initech/2026-11-13/green-sky`, `globex/2026-11-13/yesil-gok` | image package, parses |
| `globex/2026-11-14/missing-file` | parses; `images/detail-1x1.png` is not in the folder |
| `initech/2026-11-15/missing-title` | `invalid-shape` `title` `required` |
| `initech/2026-11-15/version-3` | `unknown-version` 3 (the loader shows `newer-version`) |
| `initech/2026-11-16/carousel` | version 2 image package with X replies, parses; waits for a decision |
| `initech/2026-11-16/not-approved` | `not-approved` `pending` |
| `initech/2026-11-17/five-platforms` | version 2 package on X, Instagram, Threads (three parts), a Facebook Page and Bluesky, parses; waits for a decision |
| `initech/2026-11-17/facebook-replies` | `invalid-shape` `entries[3].replies` `not-allowed` |
| `initech/2026-11-18/text-only` | version 2 text-only package: an X post with two replies and no files, parses; waits for a decision |
| `initech/2026-11-16/invalid-json` | `invalid-json` |

Summary: `npm run packages` in `apps/desktop` prints a summary table.
