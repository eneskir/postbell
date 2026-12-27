# Make a post's pages

Use this when a post needs pages of text and photos, such as a carousel or a single picture with a sentence, and the designer has no finished images. You send texts and photos; Postbell draws the pages in the brand's look, which the designer set. If the designer has finished images, send those as `files` instead.

## Plan the pages

- Agree on the story with the designer, or take it from the card or text they gave you. One post tells one thing.
- Start with a cover: a short title on the strongest photo. Someone who sees only this page should want the next one.
- Give each further page one fact or one step. Four to eight pages are usually enough; twenty is the most.
- Choose the kind by what the page carries: `photo` when the photo speaks and a sentence is enough, `text-photo` when the text is longer, `number` for one figure worth remembering, `whole-photo` when cropping would spoil the photo, `text` for a quote or an end.
- Do not repeat a kind more than twice in a row, and do not use the same photo twice without a reason.

## Write short lines

- Cover: up to about 8 words. `photo`: one or two sentences. `text-photo` and `text`: up to about 40 words. `number`: the figure with its unit in `number`, and one sentence in `text`.
- Each page must make sense alone: name the person or thing instead of "it" or "they" from the page before.
- A text is one paragraph: a line break becomes a space. For two thoughts, write two sentences or two pages.
- Tie what must not be split over two lines with a no-break space (U+00A0): a number and its unit, a day and its month, a first and last name.
- Check every fact against a source and put the sources in the post's `sources`. Do not fill a gap with a guess.

## Choose the photos

- Follow the brand's rules from `get_brand_rules`: what its pictures are like and where they may come from. When the allowed sources give nothing that fits, ask the designer; do not fill the page with another kind of picture.
- Use the designer's own photos, or ones whose license allows it. Never take a photo from a search result without knowing who made it and under which license. Ask before you download anything.
- Larger is better: at least 1500 pixels on the short side.
- Look at each photo yourself and set `keep` to the box around what must stay visible: a face with its hair, a whole object. Postbell places the photo by it and keeps text away from it. A box around the whole photo helps nobody.
- Write the credit as the source asks for it, such as "Photo: Firstname Lastname, CC BY 4.0".

## Send, look, correct

- Send `create_post` with `pages` and `pictures`. The answer brings one picture with all pages, numbered. Look at it as a reader would, on a phone.
- What stands under `correct` is wrong: fix it with `update_post` before you tell the designer that the post is ready. What stands under `review` needs your eye: change it only if the page is better for it.
- `update_post` replaces the whole post, so send all its fields again. Send the `seen` mark of the last answer with it. A photo the post already has needs only its id.
- Then tell the designer in one or two sentences what the post says and that it waits on the Approval page. They decide there.

## After the designer's notes

- Read the post again with `list_posts` and its id: it gives the notes, the texts, the pages as they are now and a new `seen`. The designer may have changed the post in Postbell: left a page out, moved one, changed a caption, or corrected a page: its text, its credit, its kind, its photo, or where the photo stands (`move`). A photo without `keep` is one the designer chose. Keep all of that. A `warning` says what to do first.
- Change what the notes ask for and leave the other pages as they are.
