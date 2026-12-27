# Postbell

[English](README.md) | Türkçe

Aynı içeriği birkaç sosyal medya hesabında elle paylaşmak için Windows masaüstü uygulaması. Her markan için bir klasör eklersin. Postbell oradaki içerik paketlerini okur ve her hesabın bugün ne paylaşacağını dosyası, metni ve saatiyle listeler. Saati gelince Windows bildirimiyle haber verir. Platformun paylaşım sayfasını bir düğmeyle açarsın, gönderiyi kendin atarsın ve paylaşıldı diye işaretlersin.

X, Instagram, Threads, Facebook, Bluesky, TikTok, YouTube Shorts ve Pinterest destekleniyor. Postbell'in bunların hiçbiriyle ilişkisi yok.

Windows 10 ve 11 için [Microsoft Store](https://apps.microsoft.com/detail/9MTRTMZ1T01V)'dan ücretsiz indirebilirsin. [postbell.app](https://postbell.app) uygulamayı tanıtıyor. Arayüz İngilizce, Türkçe, Almanca, İspanyolca, Fransızca ve Portekizce (Brezilya).

Gönderini kendin de yazabilir, fotoğraflarından yapay zekâ uygulaması olmadan kaydırmalı gönderi sayfaları yapabilirsin.

## Gönderileri yapay zekâyla hazırlamak

Bilgisayarındaki bir yapay zekâ uygulaması, kendi Claude ya da ChatGPT aboneliğinle Postbell'de gönderi hazırlayabilir. Ondan bir gönderi iste; gönderi markanın Onay sayfasına gelir, sen onaylarsın, bekletirsin ya da notla değişiklik istersin. Markanın kurallarını yaz; yapay zekâ uygulaman her gönderiden önce bunları okur. Kaydırmalı bir gönderinin sayfalarını da yazabilir; Postbell bu sayfaları markanın tasarımıyla çizer. İstersen arşiv klasörü ve hesaplarıyla yeni bir marka da ekler; markayı yeniden adlandırmaz ya da silmez, şifreler sende kalır. Yapay zekâ hiçbir zaman onaylamaz ve paylaşmaz. Postbell'i uygulamaya bir kez ekle:

- Claude Desktop: Ayarlar > Geliştirici > Yapılandırmayı düzenle, Postbell'in Ayarlar'dan kopyaladığı satırı `"mcpServers"` altına yapıştır.
- Claude Code ve Codex: Postbell'in Ayarlar'dan kopyaladığı komutu bir terminalde çalıştır.

Kopyalanan satır `postbell.exe`'yi tam yoluyla verir.

Aynı yapay zekâ uygulaması Postbell'in fikir alanı Tahta'yı da doldurabilir: bir genel tahta ve her marka için bir tahta; fikir kartlarını ve örnek görselleri çerçevelerle gruplarsın; görselleri sürükleyip bırakır, yapıştırır, boyutlandırır ve çevirirsin; sen de yapay zekâ da taşıyıp düzenleyebilirsiniz. Tahtadaki hiçbir şey paylaşılmaz.

## Nasıl yapılıyor

Postbell'i Enes Kır tasarlıyor ve her değişikliği o onaylıyor. Kod Claude Code ile yazılıyor.

## Geliştirme

WebView2 Runtime kurulu Windows 10 ya da 11, Node.js 24, stable Rust (rustup ile) ve Microsoft C++ Build Tools gerekir. Sonra `apps/desktop` klasöründe:

```sh
npm ci
npm run dev                  # yalnız arayüz, tarayıcıda; senin dosyaların yerine örnek paketlerle
npx tauri dev                # gerçek uygulama; kurulu Postbell'le aynı veri klasörünü kullanır
npm run check                # tipler, testler, üretilen dosyalar, lisans bildirimleri ve Rust testleri
npx tauri build --no-bundle  # sürüm exe'si, src-tauri/target/release klasöründe
```

Depoda şunlar var:

- `apps/desktop`: uygulama. Rust kabuğu (Tauri 2) `src-tauri`'de, TypeScript mantığı `src/core`'da, React arayüzü `src/ui`'da.
- `apps/site`: postbell.app, `main`'den yayınlanır.
- `contracts`: içerik paketi biçimi (`manifest.schema.json`) ve örnek paketler.

## Lisans

- Kod ve çizimler: [MIT Lisansı](LICENSE).
- Üçüncü taraf bileşenlerin kendi lisansları var, listesi [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) dosyasında. Inter yazı tipi SIL Open Font License ile dağıtılır.
- Postbell adı ve logosu MIT Lisansı'nın kapsamında değil, bkz. [TRADEMARKS.md](TRADEMARKS.md).

## Katkı

Hataları ve fikirlerini issue formlarıyla iletebilirsin. Pull request şimdilik yalnız projeyi yürütenlere açık. Ayrıntılar [CONTRIBUTING.md](CONTRIBUTING.md)'de (İngilizce). Güvenlik sorunlarını nasıl bildireceğin [SECURITY.md](SECURITY.md)'de.
