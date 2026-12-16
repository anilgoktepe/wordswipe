# WordSwipe Global — Resmi Yol Haritası

**Karar:** ürün sahibi, 2026-12-15 ("WordSwipe Global — Final Product Strategy").
**Slogan:** *Swipe. Match. Learn.*

Bu belge **tek aktif yol haritasıdır**. Daha önceki ürün yol haritaları tarih kaydı olarak
kalır; aktif geliştirme kapsamı olarak kullanılmaz:

- Sprint 6–8.5 kararları: `docs/product/*.md`, `docs/launch-readiness.md`
- UI/UX 2.0 önerileri: `docs/design-proposals/`
- Global 3.0 (dört oyun modu, Word Hunt): PR #22, taslak, merge edilmedi

Bir faz bitmeden sonrakine geçilmez. **Sonraki faza otomatik geçiş yoktur**: her faz, ürün
sahibinin fiziksel cihazda değerlendirmesinden sonra ayrı bir kararla başlar.

---

## Ürün: dört özellik

| Özellik | Özü |
|---|---|
| **Kartlar (Flashcard)** | Bağımsız kart oturumu. Sonunda zorunlu Quiz yok; özet ekranı, isteğe bağlı Quiz. Kartlar XP veya ilerleme yazmaz. |
| **Quiz** | Home'dan doğrudan, 10 soru, 4 farklı seçenek, süre ve can yok, sınırsız tekrar. |
| **Eşleştir (Word Match)** | İngilizce ↔ anlam, dokun-dokun eşleştirme, 4 çiftten 5–6'ya. Ayrı kayıt; XP / SRS yazmaz. |
| **Kelimelerim** | Kendi kelimen: ekle, düzenle, sil, anlam, isteğe bağlı örnek cümle, telaffuz. Kartlar / Quiz / Eşleştir kendi kelimelerinle. |

**Ürün yüzeyinden kaldırılanlar** (kod ve veri korunur, silinmez): Cümle Kur ve AI analizi,
AI sohbet / roleplay, Akıllı Tekrar, Zorlu Kelimeler ve Kelime Havuzu ayrı mod olarak,
Word Hunt ve diğer oyun konseptleri, zorunlu ders sonu Quiz'i, günlük 2 ders sınırı,
öğrenmenin önüne konan ödüllü reklam.

---

## Phase 1 — Core Product Final *(bu görev)*

Dört özellik, yeni Home (2×2 kart), bağımsız Flashcard ve Quiz, Word Match, Kelimelerim;
üç sekme (Ana Sayfa / Kelimelerim / Profil); küçük bir metin anahtarı katmanı
(`src/i18n/strings.ts`).

Phase 1 kapsamında yazılan hazırlık belgeleri:

- Dil mimarisi: `docs/language-architecture.md` (Phase 2'nin girdisi)
- İçerik ve lisans envanteri: `docs/content-inventory.md` (**yayın blokerleri** içerir)
- Analitik olay sözleşmesi: `docs/product/analytics-event-plan.md` § 7

**Çıkış kapısı:** CI yeşil, simülatör QA, bağımsız QA ve güvenlik incelemesi, **ürün sahibinin
fiziksel cihaz değerlendirmesi**.

## Phase 1.1 — Stabilization & Physical Device QA

Phase 1 üzerine küçük düzeltmeler; yeni özellik yok. Verilen yorum kararları:

- **Çalışılan gün:** bitmiş bir Quiz, en az `min(deste, 5)` kart görülmüş bir kart oturumu
  (`src/utils/studyActivity.ts`) veya bütün çiftleri eşleşmiş bir Word Match turu. Hepsi aynı
  `UPDATE_STREAK`'i gönderir; seri günde en fazla bir kez ilerler, haftalık şerit aynı
  kayıttan türetilir. Geçmiş kayıtlar yeniden hesaplanmadı.
- **İlk oturum:** sayılan bir kart özeti Quiz'e geçmeden bırakıldığında, Quiz Sonuçları'ndan
  çıkıldığında veya en az bir Word Match turu bitip ekran kapandığında tamamlanır.
- **"Çalıştığın kelime":** Quiz'de en az bir kez cevaplanmış **veya** kart olarak gösterilmiş
  kelimeler. "Öğrenildi" anlamına gelmez; kalıcı öğrenilmişlik Phase 4'te.
- **Kelimelerim oturumları** tüm koleksiyonu döndürür (`customRotation`): önce hiç
  çalışılmamış kelimeler, sonra en eski çalışılanlar. Ücretsiz oturum boyutu ve Premium
  hakları değişmedi.
- **Word Match kaydı ilerleme sıfırlamasında korunur** ve sıfırlama metninde açıkça yazar.
  Sıfırlamaya dahil edilip edilmeyeceği Phase 4'te kararlaştırılır.
- Kartların sözlük ön-yüklemesi (`api.dictionaryapi.dev`) kaldırıldı: sonucu gösterilmiyordu ve
  kişisel kelimeleri dışarı gönderiyordu.

## Phase 2 — Global Language Architecture

Arayüz dili, kullanıcının ana dili ve İngilizce kelime içeriğinin ayrıştırılması. Veri modeli
ve lokalizasyon altyapısı (`docs/language-architecture.md`). Eski ekranların metinleri
`t()` anahtarlarına taşınır; `UI_LANG` cihaz diline bağlanır.

## Phase 3 — International Content

İlk hedef diller: Türkçe, İspanyolca, Brezilya Portekizcesi, Fransızca, Almanca. İçerik
doğrulaması ve lisanslar. Doğrulanmamış dil paketi yayına girmez.

## Phase 4 — Engagement & Learning Quality

Gerçek günlük aktivite, öğrenme ilerlemesi, kişisel koleksiyon deneyimi, erişilebilirlik ve
etkileşim kalitesi. Phase 1'den bu faza bırakılan kararlar:

- **Seri** Phase 1.1'den beri Quiz, kart oturumu ve Word Match turuyla ilerliyor (yukarıda).
  Eşiklerin (5 kart, tam tur) ürün verisiyle doğrulanması burada.
- **Word Match ilerleme yazmıyor** (XP / SRS yok; yalnızca seriye sayılır ve kendi kaydı
  `@wordswipe_wordmatch_record_v1` var). XP / SRS etkisi ve **kaydın ilerleme sıfırlamasına
  dahil edilip edilmeyeceği** burada kararlaştırılır.
- **Günlük hedef** Phase 1.1'de Profil'den kaldırıldı (ders sayısıyla ölçülüyordu). Yeniden
  gelecekse yeni bir anlamla burada tasarlanır.
- Home'da sayılar: seri, XP, çalıştığın kelime ve son 7 gün. Kart görüntüleme, "biliyorum"
  işareti, Quiz doğrusu ve Word Match eşleşmesi **ayrı** anlamlar taşır; ortak bir ilerleme
  ekonomisi burada tasarlanır (büyük reducer refactor'ı Phase 1'de yapılmadı).

## Phase 5 — Monetization

Ücretsiz kullanım, seyrek reklamlar, aylık / yıllık Premium, satın alma doğrulaması. Apple
abonelik gereksinimleri, mağaza fiyatları ve nihai Premium avantajları burada doğrulanır.
Mevcut abonelerin hakları korunur.

## Phase 6 — Analytics & Release QA

Analitik (SDK kararı dahil), veri güvenliği, **içerik lisansı**, gizlilik, gerçek cihaz testleri,
mağaza hazırlığı. D1 / D7 / D30 retention, reklam geliri, Premium dönüşümü, ülke bazlı ölçüm.

## Phase 7 — Global Launch

TestFlight, App Store, yerelleştirilmiş ASO, kontrollü pazarlama.

## Phase 8 — Data-Driven Growth

İlk 60–90 günün gerçek kullanıcı verisiyle optimizasyon.

---

## Kesin olarak kapsam dışı (Phase 1)

Beşinci özellik, Word Hunt geliştirme, Word Connect, yeni imza oyun mekanikleri, AI cümle
analizi, yeni SRS algoritması, multiplayer, turnuva / global leaderboard, karmaşık ekonomi,
widget, beş dilin çeviri paketleri, yeni backend mimarisi, runtime AI çevirisi, yeni analytics
veya reklam SDK'sı, production fiyat değişikliği, production deploy, main'e merge.
