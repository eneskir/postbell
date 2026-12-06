# Content package contract

Three schemas are the contract between the content pipeline and Postbell: `manifest.schema.json` (package version 1), `manifest-v2.schema.json` (package version 2) and `decision.schema.json` (Postbell's decision file). Both sides read these files; neither keeps a copy. Postbell generates its types and validators from them: run `npm run contract` in `apps/desktop` to write `apps/desktop/src/core/*.gen.ts`; `npm run check` fails when one is stale.

## Package
The archive holds brand, day and content folders: `<brand>/<YYYY-MM-DD>/<content>/manifest.json`. File paths are relative to the manifest's folder, use `/` and never leave it.

## Who writes what
- The pipeline writes `manifest.json` and the files; Postbell never changes them.
- Postbell writes `postbell-decision.json` next to a version 2 manifest; the pipeline may read it and never writes, moves or deletes it, also when it rewrites the package.
- A changed package is a new `manifest.json` with the same `id` in the same folder; Postbell compares it with the fingerprint of the last approval and asks the designer again.

## Fields (version 1)
- `schemaVersion`: 1. A schema change bumps the version; Postbell rejects an unknown version with `unknown-version` and keeps reading older ones.
- `id`: content id (lowercase letters, digits, hyphens); the key of the share record in Postbell, never changes.
- `brand`: the brand key; matches the brand in Postbell.
- `date`: share day (local calendar day). The package has no time: it comes from the brand's schedule.
- `language`: `en` or `tr`.
- `title`: the content name, shown in Postbell's lists.
- `approval`: `approved`, `pending`, `revision`. Postbell shows only approved packages; the others give `not-approved`.
- `files`: `id`, `kind` (`video`, `image`), `role` (`main`, `detail`, `card`), `path`, `width`, `height` (pixels), and `durationSec` for video.
- `entries`: one entry per platform: `platform` (`x`, `instagram-reels`, `instagram-post`, `tiktok`, `youtube-shorts`, `pinterest`), `file` (a file `id`), `text` (share text), `aiLabel` (whether the platform needs an AI label).
- `sources`: `title`, `url` (https), `license`; at least one source.
- `aiUsage`: `voice`, `visuals`, `text`: whether that part was made with AI.

Rules the schema cannot express live in Postbell's parser (`apps/desktop/src/core/manifest.ts`): every string must be well-formed Unicode (a lone surrogate such as the `\ud83d` escape fails the `unicode` rule); the day must exist in the calendar; file ids and platforms do not repeat; an entry's file must be in `files`; video needs a duration. Whether a file is really in the folder is the loader's job (the share shows a missing-file blocker).

## Fields (version 2)
As version 1, except:
- `schemaVersion`: 2.
- No `approval`: the designer approves in Postbell, and the decision is in `postbell-decision.json`.
- `rights`: `public-domain`, `recent` (a work still in copyright, shared with credit), `own` (the brand's own work). It decides which credit fields a work needs.
- `risk` (optional): a note for the designer on rights or facts, in the designer's language; Postbell shows it at the top of the card.
- `works` (optional): the artworks the package shows: `id`, `maker`, `title`, `year`, `source`. The X image and the Instagram page of one work share its credit, so the credit is written once, on the work.
- `files`: roles add `cover` (a carousel's first page), `work` (shows a work; needs `work`) and `note` (a page about a work). Optional `alt` (the alt text to paste for that image) and `work` (a work `id`).
- `entries`: `files` (file ids in carousel order) instead of `file`. `replies` (only on `x`): posted in order under the main post, each with `text` and up to four `files`.
- `sources`: may be empty; `url` and `license` are optional, because a holding collection is credited by name without a link.

Credit: when `rights` is `public-domain` or `recent`, every work an entry shows needs `maker`, `title`, `year` and `source`; when `own`, only `title`. A missing credit does not fail the parse: Postbell shows it on the card and keeps «Onayla» closed.

Parser rules on top of version 1's: work ids do not repeat; every file id in an entry or reply is in `files`; every `work` is in `works`; a `work` file has a `work`; replies only on `x`. Platform limits (such as four images in an X post) are Postbell's share checks, not the contract.

## Decision file (`postbell-decision.json`, version 1)
- `schemaVersion`: 1. `packageId`: the manifest's `id`.
- `history`: the designer's decisions, oldest first; the last row is the current state, and nothing is deleted. Each row has `at` (a moment with seconds and a time zone), `state` and `notes`.
- `state`: `approved` («Onayla»), `revision` («Değişsin»), `held` («Beklet»), `pending` (no decision, after undoing the first one).
- `undo`: true on a row that «Kararı geri al» added; its `state` is the state it returns to, with that row's fingerprint and approved text.
- `notes`: `text` and `target`. `target.kind` and its fields: `content` (the whole package), `file` and `alt` (`file`), `credit` (`work`), `entry` and `text` (`platform`), `reply` (`platform`, and `reply`, the reply's index from 0).
- An `approved` row holds `fingerprint` (sha256 of the manifest text, and of each file with its size and change time) and `approvedManifest` (the manifest text as approved, to show what changed later); other rows hold neither.
- `skipped`: platforms the designer chose not to share.
- `day` (optional): the day the designer moved the content to; it overrides the folder's and the manifest's `date`. The pipeline does not move the folder.

Parser rules: `packageId` is the manifest's `id`; `at` never goes back; a target has the fields its kind needs; `skipped` does not repeat. A broken decision file is reported on its own; the package is still read.

## Error codes
`invalid-json` (text is not JSON), `unknown-version` (version is not 1), `invalid-shape` (field path and rule, e.g. `title` `required`), `not-approved` (pending or in revision). Order: version first, then shape, approval last.

## Sample packages (`fixtures/`)
Made-up data, two brands (`initech`, `globex`), days 2026-11-12 to 2026-11-16. Images are small flat-color PNGs; videos are empty placeholder files.

| Package | Expected |
|---|---|
| `initech/2026-11-12/hidden-dog`, `…/2026-11-14/signature`, `globex/2026-11-12/gizli-kopek` | video package, parses |
| `initech/2026-11-13/green-sky`, `globex/2026-11-13/yesil-gok` | image package, parses |
| `globex/2026-11-14/missing-file` | parses; `images/detail-1x1.png` is not in the folder |
| `initech/2026-11-15/missing-title` | `invalid-shape` `title` `required` |
| `initech/2026-11-15/version-2` | `unknown-version` 2 |
| `initech/2026-11-16/not-approved` | `not-approved` `pending` |
| `initech/2026-11-16/invalid-json` | `invalid-json` |

Summary: `npm run packages` in `apps/desktop` prints a summary table.
