import { test } from "node:test";
import assert from "node:assert/strict";
import type { CardText } from "../core/approval-card.ts";
import type { EntryPlatform } from "../core/manifest.ts";
import { parseLocal, type LocalDate } from "../core/time.ts";
import { setLanguage, text } from "./text.ts";
import { genitive } from "./text/tr.ts";
import type { Preview } from "../core/preview.ts";
const grid = (network: "x" | "bluesky" | "facebook", count: number): Preview => ({ kind: "grid", network, count, ratio: 1, columns: 1, rows: [1], cells: [], more: count > 5 ? count - 4 : null });

setLanguage("tr");

const today = "2026-11-12" as LocalDate;
const week = (start: string, offset: number) => text.approval.week(start as LocalDate, offset, today);

test("week label: this week and the next are named, later weeks give the range alone", () => {
  assert.equal(week("2026-11-09", 0), "Bu hafta · 9-15 Kasım");
  assert.equal(week("2026-11-16", 1), "Gelecek hafta · 16-22 Kasım");
  assert.equal(week("2026-11-23", 2), "23-29 Kasım");
});

test("week label: a week across two months names both; another year adds it; across two years names both", () => {
  assert.equal(week("2026-11-30", 3), "30 Kasım-6 Aralık");
  assert.equal(week("2027-01-04", 8), "4-10 Ocak 2027");
  assert.equal(week("2026-12-28", 7), "28 Aralık 2026-3 Ocak 2027");
});

test("Takvim's range shares the week label's form but always names the year", () => {
  const range = (a: string, b: string) => text.calendar.range(a as LocalDate, b as LocalDate);
  assert.equal(range("2026-11-09", "2026-11-15"), "9-15 Kasım 2026");
  assert.equal(range("2026-11-30", "2026-12-06"), "30 Kasım-6 Aralık 2026");
  assert.equal(range("2026-12-28", "2027-01-03"), "28 Aralık 2026-3 Ocak 2027");
});

test("summary: the waiting and to-be-changed parts are left out at zero", () => {
  assert.equal(text.approval.summary(28, 16, 1), "28 içerik, 16'sı onay bekliyor, 1'i değişecek.");
  assert.equal(text.approval.summary(9, 0, 3), "9 içerik, 3'ü değişecek.");
  assert.equal(text.approval.summary(7, 0, 0), "7 içerik.");
});

test("week tally and mix: in their fixed order, zeros left out, nothing at all when every count is zero", () => {
  assert.equal(text.approval.tally({ approved: 2, pending: 4, revision: 0, held: 1 }), "2 onaylı, 4 bekliyor, 1 bekletiliyor");
  assert.equal(text.approval.mix({ "public-domain": 5, own: 0, recent: 2 }), "5 kamu malı, 2 yakın dönem");
  assert.equal(text.approval.mix({ "public-domain": 0, own: 0, recent: 0 }), "");
});

const field = (length: [number, number | null], photos: [number, number] | null = null, hashtags: [number, number] | null = null) => ({
  target: { kind: "content" } as const,
  text: "",
  length: { n: length[0], max: length[1] },
  cut: null,
  photos: photos && { n: photos[0], max: photos[1], quiet: false },
  hashtags: hashtags && { n: hashtags[0], max: hashtags[1] },
  pages: null,
  warning: null,
});

test("card counter: photos and hashtags before the length, thousands grouped, the length alone where no limit is known", () => {
  const count = text.approval.card.count;
  assert.equal(count(field([113, 280], [3, 4])), "3 / 4 görsel · 113 / 280");
  assert.equal(count(field([590, 2200], null, [5, 5])), "5 / 5 etiket · 590 / 2.200");
  assert.equal(count(field([1234, null])), "1.234 karakter");
  assert.equal(count(field([41, 1000])), "41 / 1.000");
});

test("card counter: a Threads or Facebook post's pages, photos without a limit, and the counts over their limit", () => {
  const { count, over, oneTopic } = text.approval.card;
  const threads: CardText = { ...field([144, 500], null, [5, 1]), pages: { n: 11, images: true }, warning: "one-topic" };
  assert.deepEqual([count(threads), over(threads), oneTopic({ n: 5, max: 1 })], ["11 sayfa · 5 / 1 etiket · 144 / 500", ["5 / 1 etiket"], "5 etiketten yalnız 1'i Threads'te konu olur."]);
  assert.equal(count({ ...field([519, null]), pages: { n: 2, images: false } }), "2 dosya · 519 karakter");
  assert.deepEqual([count({ ...field([128, 300]), photos: { n: 4, max: 4, quiet: true } }), over(field([128, 300]))], ["4 görsel · 128 / 300", []]);
  // A quiet limit shows only once it is passed.
  assert.deepEqual([count({ ...field([128, 300]), photos: { n: 5, max: 4, quiet: true } }), over({ ...field([128, 300]), photos: { n: 5, max: 4, quiet: true } })], ["5 / 4 görsel · 128 / 300", ["5 / 4 görsel"]]);
  assert.deepEqual(over(field([301, 280], [5, 4], [6, 5])), ["5 / 4 görsel", "6 / 5 etiket", "301 / 280"]);
});

test("card names: Threads numbers its posts, Bluesky has a post and replies, Facebook a caption", () => {
  const c = text.approval.card;
  assert.deepEqual(
    [c.post("threads"), c.reply("threads", 0), c.reply("threads", 1), c.post("bluesky"), c.reply("bluesky", 0), c.post("facebook"), c.post("x"), c.reply("x", 1)],
    ["Gönderi 1", "Gönderi 2", "Gönderi 3", "Gönderi", "Yanıt 1", "Açıklama", "Gönderi", "Yanıt 2"],
  );
  const n = text.approval.notes;
  assert.deepEqual([n.place({ kind: "text", platform: "threads" }), n.place({ kind: "reply", platform: "threads", reply: 0 })], ["Threads · Gönderi 1", "Threads · Gönderi 2"]);
});

test("an alt text names its networks, «her platform» when three or more all post the picture, or the few that do not", () => {
  const alt = text.approval.card.alt;
  const work = { role: "work", n: 1, part: null } as const;
  assert.equal(alt(work, ["x", "instagram", "threads", "facebook", "bluesky"], []), "Görsel 1 · her platform");
  assert.equal(alt({ role: "cover", n: null, part: null }, ["instagram", "threads", "facebook"], ["x", "bluesky"]), "Kapak · X ve Bluesky dışında");
  assert.equal(alt(work, ["x"], ["instagram", "tiktok"]), "Görsel 1 · X");
  assert.equal(alt(work, ["x", "instagram"], ["tiktok", "youtube"]), "Görsel 1 · X ve Instagram");
  assert.equal(text.approval.notes.place({ kind: "alt", name: work, networks: ["x", "instagram", "threads"], others: [] }), "Alt metin · Görsel 1 · her platform");
});

test("card names: the panel bar's day and networks, an alt text's picture and networks", () => {
  const c = text.approval.card;
  assert.equal(c.eyebrow("2026-11-22" as LocalDate, ["x", "instagram"]), "Paz 22 Kasım · X ve Instagram");
  assert.equal(c.eyebrow("2026-11-20" as LocalDate, ["x", "instagram", "tiktok"]), "Cum 20 Kasım · 3 platform");
  assert.equal(c.alt({ role: "cover", n: null, part: null }, ["instagram"], ["x"]), "Kapak · Instagram");
  assert.equal(c.alt({ role: "work", n: 1, part: null }, ["x", "instagram"], []), "Görsel 1 · X ve Instagram");
  assert.equal(c.alt({ role: "work", n: 1, part: 2 }, ["x"], ["instagram"]), "Görsel 1b · X");
  assert.equal(c.alt({ role: "note", n: 2, part: null }, ["x"], ["instagram"]), "Not sayfası 2 · X");
});

test("credit and shape lines: the field named as in the frame, its possessive after «görselin»", () => {
  const { missing, odd } = text.approval.card;
  const blocked = text.approval.decision.blocked;
  assert.deepEqual([missing(["source"]), missing(["year", "source"]), missing(["maker", "title"])], ["Kaynak eksik", "Yıl ve kaynak eksik", "Yapan ve ad eksik"]);
  assert.deepEqual(
    [blocked({ kind: "works", works: [{ n: 3, fields: ["source"] }] }), blocked({ kind: "works", works: [{ n: 3, fields: ["year", "source"] }] }), blocked({ kind: "works", works: [{ n: 1, fields: ["source"] }, { n: 3, fields: ["maker"] }] }), blocked({ kind: "no-works" })],
    ["3. görselin kaynağı eksik. Kaynak eklenince açılır.", "3. görselin yılı ve kaynağı eksik. Bunlar eklenince açılır.", "1. ve 3. görselin künyesi eksik. Künyeler eklenince açılır.", "İçerikte künyesi yazılacak iş yok. Üretici ekleyince açılır."],
  );
  assert.deepEqual(
    [odd([4]), odd([4, 7])],
    ["4. sayfanın biçimi farklı. Instagram seçtiğin biçimi bütün sayfalara uygular, bu\u00a0sayfa kırpılır.", "4. ve 7. sayfanın biçimi farklı. Instagram seçtiğin biçimi bütün sayfalara uygular, bu\u00a0sayfalar kırpılır."],
  );
});

test("card files: only an image carousel off X has pages", () => {
  const c = text.approval.card;
  const file = (kind: "image" | "video") => ({ id: kind, kind, role: "main" as const, path: `${kind}`, width: 1, height: 1 });
  const label = (p: EntryPlatform, kinds: ("image" | "video")[]) => [c.pages(p, kinds.map(file)), c.pageCount(p, kinds.map(file))];
  assert.deepEqual(label("instagram-post", ["image", "image"]), ["Sayfalar", "2 sayfa"]);
  assert.deepEqual(label("instagram-post", ["image"]), ["Dosya", ""]);
  assert.deepEqual(label("youtube", ["video", "image"]), ["Dosyalar", "2 dosya"]);
  assert.deepEqual(label("x", ["image", "image"]), ["Dosyalar", "2 dosya"]);
});

test("card credit and work lines leave out what the manifest does not give", () => {
  const c = text.approval.card;
  const w = { id: "w", maker: "Firstname Lastname", title: "Green Field", year: "1911", source: "Sample museum" };
  assert.equal(c.work(1, w), "1. Green Field, 1911");
  assert.equal(c.credit(w, "public-domain"), "Firstname Lastname · Sample museum · Kamu malı");
  assert.equal(c.work(2, { id: "v", title: "Untitled" }), "2. Untitled");
  assert.equal(c.credit({ id: "v", maker: "Firstname Lastname" }, null), "Firstname Lastname");
  assert.equal(c.meta("recent", { kind: "pending" }), "Yakın dönem · Onay bekliyor");
  assert.equal(c.meta(null, { kind: "approved" }), "Onaylı");
});

test("decided line: today and yesterday by word, another day by date, another year adds it", () => {
  const at = (s: string) => parseLocal(s) ?? assert.fail(s);
  const d = text.approval.decision;
  assert.equal(d.decided("approved", at("2026-11-12T14:20"), today), "Onayladın, bugün 14:20.");
  assert.equal(d.decided("revision", at("2026-11-11T21:40"), today), "Değişsin dedin, dün 21:40.");
  assert.equal(d.decided("held", at("2026-11-05T09:05"), today), "Beklettin, 5 Kasım 09:05.");
  assert.equal(d.decided("approved", at("2025-12-31T23:59"), today), "Onayladın, 31 Aralık 2025 23:59.");
});

test("a failed decision names what to fix; a code with no own line gets the write line", () => {
  const why = text.approval.decision.why;
  assert.match(why("decision-read-only"), /başka bir programda açık/);
  assert.match(why("decision-read-only"), /salt okunur/);
  assert.match(why("decision-disk-full"), /Diskte yer/);
  assert.equal(why("decision-write"), why("folder-missing"));
  assert.equal(why("decision-rows"), why("decision-size"));
  // A refusal, and a package changed since the scan, are not a folder that cannot be written.
  const own = ["package-changed", "decision-changed", "decision-nothing-to-undo", "decision-invalid", "decision-rows"] as const;
  assert.equal(new Set([...own.map(why), why("decision-write")]).size, own.length + 1);
});

test("a note target is named as the card names it, the platform first; the count says how many notes the decision writes", () => {
  const n = text.approval.notes;
  assert.deepEqual(
    [
      n.place({ kind: "content" }),
      n.place({ kind: "work", n: 2 }),
      n.place({ kind: "title", platform: "youtube" }),
      n.place({ kind: "text", platform: "x" }),
      n.place({ kind: "text", platform: "instagram-post" }),
      n.place({ kind: "reply", platform: "x", reply: 0 }),
      n.place({ kind: "alt", name: { role: "work", n: 1, part: 2 }, networks: ["x", "instagram"], others: [] }),
    ],
    ["Bütün içerik", "Görsel 2", "YouTube · Başlık", "X · Gönderi", "Instagram · Açıklama", "X · Yanıt 1", "Alt metin · Görsel 1b · X ve Instagram"],
  );
  assert.deepEqual(
    [n.pending(1, []), n.pending(0, [3]), n.pending(1, [3]), n.pending(2, [1, 3, 5])],
    [
      "1 not kararla birlikte kaydedilir.",
      "3. sayfadaki değişiklik kararla birlikte kaydedilir.",
      "1 not ve 3. sayfadaki değişiklik kararla birlikte kaydedilir.",
      "2 not ile 1, 3 ve 5. sayfalardaki değişiklikler kararla birlikte kaydedilir.",
    ],
  );
  assert.match(n.full, /50 not/);
});

test("skipping names the card's section with the suffix it is read with; the bar names where an approval still shares", () => {
  const s = text.approval.skip;
  const all: EntryPlatform[] = ["x", "instagram-reels", "instagram-post", "tiktok", "youtube-shorts", "youtube", "pinterest"];
  assert.deepEqual(all.map(s.skip), ["X'i atla", "Reels'i atla", "Instagram'ı atla", "TikTok'u atla", "Shorts'u atla", "YouTube'u atla", "Pinterest'i atla"]);
  assert.deepEqual(all.map(s.line), [
    "Bu içerik X'te paylaşılmayacak.",
    "Bu içerik Reels'te paylaşılmayacak.",
    "Bu içerik Instagram'da paylaşılmayacak.",
    "Bu içerik TikTok'ta paylaşılmayacak.",
    "Bu içerik Shorts'ta paylaşılmayacak.",
    "Bu içerik YouTube'da paylaşılmayacak.",
    "Bu içerik Pinterest'te paylaşılmayacak.",
  ]);
  assert.deepEqual([s.only(["instagram-post"]), s.only(["x", "instagram-post"]), s.only(["x", "tiktok", "pinterest"])], [
    "Onaylarsan yalnız Instagram'da paylaşılır.",
    "Onaylarsan yalnız X ve Instagram'da paylaşılır.",
    "Onaylarsan yalnız X, TikTok ve Pinterest'te paylaşılır.",
  ]);
  assert.deepEqual([s.failed("x", true), s.failed("x", false)], ["X atlanamadı.", "Atlama geri alınamadı."]);
});

test("at the note limit the line says how to add another: delete one", () => {
  assert.equal(text.approval.notes.full, "50 not sınırına geldin. Yeni not için birini sil.");
});

test("the changed block counts what changed and names changed files, a video as Video", () => {
  const c = text.approval.changed;
  assert.equal(c.body({ since: "approved", summary: { pictures: 1, videos: 0, texts: 1, other: false }, pictures: new Set<string>(), more: false, works: new Set(), pages: new Map(), texts: new Map() }), "Üretici 1 görseli ve 1 metni değiştirdi. Yeniden\u00a0onaylayana kadar paylaşılmaz.");
  assert.equal(c.pages([{ role: "video", n: 1, part: null }, { role: "video", n: 2, part: null }]), "Video 1, Video 2 değişti.");
  assert.equal(c.pages([{ role: "video", n: null, part: null }, { role: "thumbnail", n: null, part: null }]), "Video, Video kapağı değişti.");
  assert.deepEqual([c.before("approved"), c.before("revision")], ["Onayladığın hâli", "Değişsin dediğin hâli"]);
});

test("a change while the card is open names the pages in one phrase, and other pictures each by its name", () => {
  const { whileOpen } = text.approval.changed;
  const page = (n: number) => ({ kind: "file", name: { role: "page", n, part: null } }) as const;
  assert.equal(whileOpen([], true), "Sen bakarken değişti");
  assert.equal(whileOpen([page(2)], false), "2. sayfa sen bakarken değişti.");
  assert.equal(whileOpen([page(2), page(4), page(5)], true), "2., 4. ve 5. sayfalar sen bakarken değişti. Gönderinin başka yerleri de değişti.");
  assert.equal(whileOpen([{ kind: "file", name: { role: "cover", n: null, part: null } }, { kind: "work", n: 2 }], false), "Kapak ve Görsel 2 sen bakarken değişti.");
  assert.equal(text.approval.page.lost([2]), "2. sayfa bu pencerenin dışında değişti, bu yüzden o sayfada yaptığın değişiklikler saklanamadı.");
});

test("share steps: Threads' posts under the one before, the genitive by how the number is read", () => {
  const s = text.share;
  assert.deepEqual(
    [s.threadHint(2, 3), s.threadHint(3, 3), s.threadHint(2, 2), s.threadHint(7, 11), s.threadHint(11, 11), s.replyHint(1), s.replyHint(4)],
    [
      "Gönderi 1'in altına, aynı pencerede ekle.",
      "Gönderi 2'nin altına ekle, sonra üçünü birden paylaş.",
      "Gönderi 1'in altına ekle, sonra ikisini birden paylaş.",
      "Gönderi 6'nın altına, aynı pencerede ekle.",
      "Gönderi 10'un altına ekle, sonra hepsini birden paylaş.",
      "Gönderinin altına yanıt olarak yaz.",
      "Yanıt 3'ün altına yanıt olarak yaz.",
    ],
  );
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 40, 100].map(genitive), ["in", "nin", "ün", "ün", "in", "nın", "nin", "in", "un", "un", "nin", "ın", "ün"]);
  assert.deepEqual(
    [s.item({ kind: "image", n: 5 }), s.item({ kind: "page", n: 11 }), s.item({ kind: "video-cover", n: null }), s.missingFiles([{ kind: "page", n: 2 }, { kind: "page", n: 3 }]), s.missingFiles([{ kind: "video", n: null }, { kind: "video-cover", n: null }]), s.openPage("Initech")],
    ["Görsel 5", "Sayfa 11", "Video kapağı", "Sayfa 2 ve 3 taşınmış ya da silinmiş.", "Video ve Video kapağı taşınmış ya da silinmiş.", "Initech Sayfasını aç"],
  );
});

test("approximate previews in Turkish", () => {
  const h = text.approval.card.previewHint;
  assert.deepEqual(
    [h(grid("x", 4)), h(grid("x", 2)), h(grid("facebook", 3)), h(grid("facebook", 5)), h(grid("facebook", 7))],
    [
      "X dört görseli 2×2 dizer ve kırpar; gerçek kırpma farklı olabilir.",
      "X iki görseli yan yana dizer ve kırpar; gerçek kırpma farklı olabilir.",
      "Facebook ilk görseli üstte, öbür ikisini altta gösterir; gerçek kırpma farklı olabilir.",
      "Facebook beş görseli ikisi üstte, üçü altta gösterir; gerçek kırpma farklı olabilir.",
      "Facebook ilk beş görseli ikisi üstte, üçü altta gösterir ve beşincinin üstüne +3 yazar; gerçek kırpma farklı olabilir.",
    ],
  );
});

test("moving an item to another day in Turkish", () => {
  const m = text.approval.move;
  const D = (s: string) => s as LocalDate;
  assert.deepEqual(
    [m.to(D("2026-11-23")), m.to(D("2026-11-20")), m.to(D("2026-11-30")), m.months(D("2026-11-09"), D("2026-12-06")), m.months(D("2026-02-02"), D("2026-02-22")), m.day(D("2026-11-20"), true), m.day(D("2026-11-23"), false), m.moved(D("2026-11-23"))],
    ["Pzt 23'e taşı", "Cum 20'ye taşı", "Pzt 30'a taşı", "Kasım-Aralık", "Şubat", "20 Kasım Cuma, şimdiki gün", "23 Kasım Pazartesi", "23 Kasım Pazartesi gününe taşındı."],
  );
  assert.deepEqual(m.weekdays, ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"]);
  const failed = m.failed("decision-read-only");
  assert.deepEqual([typeof failed === "string" ? failed : failed.text.slice(0, 19), typeof failed === "string" ? null : failed.code], ["İçerik taşınamadı. ", "decision-read-only"]);
  assert.deepEqual(m.failed("package-changed"), { text: "İçerik taşınamadı. Bu pencerenin dışında değişti. Liste güncel, yeniden taşı.", code: "package-changed" });
});
