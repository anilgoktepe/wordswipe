# WordSwipe Global — Resmi Yol Haritası

**Karar:** ürün sahibi, 2026-12-15 ("WordSwipe Global — Final Product Strategy").
**Güncelleme:** ürün sahibi, 2026-12-16 ("Roadmap Update: XP, Level & League System") —
Phase 4 kapsamı ve geliştirme / QA politikası.
**Slogan:** *Swipe. Match. Learn.*

WordSwipe Global: global pazara hitap eden, sade, eğlenceli, oyunlaştırılmış ve düşük işletme
maliyetli bir İngilizce kelime öğrenme uygulaması. **Yeni bir ana öğrenme modu eklenmez.**
Gelir modeli: ücretsiz temel kullanım, rahatsız etmeyen reklamlar, aylık ve yıllık Premium
(reklamsız deneyim ve sürdürülebilir Premium avantajları).

Bu belge **tek aktif yol haritasıdır**. Daha önceki ürün yol haritaları tarih kaydı olarak
kalır; aktif geliştirme kapsamı olarak kullanılmaz:

- Sprint 6–8.5 kararları: `docs/product/*.md`, `docs/launch-readiness.md`
- UI/UX 2.0 önerileri: `docs/design-proposals/`
- Global 3.0 (dört oyun modu, Word Hunt): PR #22, taslak, merge edilmedi

Bir faz, kalite kapıları (aşağıda, "Geliştirme ve QA politikası") tamamlanmadan bitmiş
sayılmaz. **Sonraki faza otomatik geçiş yoktur**: her faz, ürün sahibinin ayrı geliştirme
talimatıyla başlar. Fiziksel cihazın bağlı olmaması tek başına faz geçişini engellemez
(2026-12-16 kararı; önceki "her faz sonunda fiziksel cihaz değerlendirmesi" kuralının yerine
geçer).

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

## Phase 1 — Core Product Final

**Durum:** teknik geliştirme tamamlandı (PR #23, taslak; merge edilmedi).

Dört özellik, yeni Home (2×2 kart), bağımsız Flashcard ve Quiz, Word Match, Kelimelerim;
üç sekme (Ana Sayfa / Kelimelerim / Profil); küçük bir metin anahtarı katmanı
(`src/i18n/strings.ts`).

Phase 1 kapsamında yazılan hazırlık belgeleri:

- Dil mimarisi: `docs/language-architecture.md` (Phase 2'nin girdisi)
- İçerik ve lisans envanteri: `docs/content-inventory.md` (**yayın blokerleri** içerir)
- Analitik olay sözleşmesi: `docs/product/analytics-event-plan.md` § 7

**Çıkış kapısı:** CI yeşil, simülatör QA, bağımsız QA ve güvenlik incelemesi — karşılandı.
Fiziksel cihaz değerlendirmesi 2026-12-16'dan beri faz geçişi için zorunlu değil; cihazda
doğrulanmamış davranışlar **NOT TESTED** olarak kalır.

## Phase 1.1 — Stabilization & Final Gate

**Durum:** teknik geliştirme ve CI tamamlandı. Son kod checkpoint'i `abb5364`
(CI 49762590110 başarılı). Fiziksel cihaz doğrulaması **bekliyor**; sonraki geliştirme
fazı için zorunlu engel değildir, ama App Store hazırlığı için gereklidir (Phase 6).

Navigasyon, istatistik doğruluğu, kullanıcı verilerinin korunması, Quiz Policy A,
erişilebilirlik ve temel ürün stabilizasyonu; yeni özellik yok. Verilen yorum kararları:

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

**Durum (2026-12-16): GELİŞTİRİLDİ — draft PR #24, merge edilmedi.** Dal
`feat/wordswipe-global-phase2` (`6de339e` üzerinden; #23 → #22 → #21 yığınına bağlı).
Uygulanan mimari: `docs/language-architecture.md`.

- Kapılar: `tsc` + 13 süit yeşil; `test:language` 100 test (Türkçe içerik parmak izi:
  1000 kelime, `d78e4653`, değişmedi). CI `workflow_dispatch` ile koşuldu.
- **Simülatör (lab bundle, iOS Simulator, cihaz dili tr-TR): PASS** — TR/TR, EN/TR, canlı dil
  değişimi + yeniden açılış, fixture dilleri (es/pt-BR/fr/de, yalnızca lab), Phase 1 kaydıyla
  güncelleme, ilk açılış, koyu tema, en büyük yazı boyutu; crash yok. QA'nın 4 düşük bulgusu
  düzeltildi ve simülatörde yeniden doğrulandı.
- **Fiziksel cihaz: NOT TESTED.** Hermes'in büyük harf ve tarih davranışı, uzun İngilizce
  metinlerin gerçek cihazda sığması, cihaz dili İngilizce olan ilk açılış, Reduce Motion.
- Türkçe içerik `prototype`; hiçbir dil `releaseReady` değil. es/pt-BR/fr/de yalnızca test
  fixture'ı, kullanıcıya sunulmaz. **App Store hazırlığı: HAZIR DEĞİL** (içerik lisansı
  doğrulanmadı).

- Arayüz dili ile kullanıcının ana dilinin ayrılması.
- İngilizce kelime çekirdeği; stabil kelime ve anlam kimlikleri.
- Dil paketleri altyapısı ve lokalizasyon sistemi (eski ekranların metinleri `t()`
  anahtarlarına taşınır; `UI_LANG` cihaz diline bağlanır).
- Dil seçimi.
- Mevcut kullanıcı verilerinin korunması.
- Dil bazlı Quiz ve Word Match doğrulaması.

## Phase 3 — International Content

İlk hedef diller: Türkçe, İspanyolca, Brezilya Portekizcesi, Fransızca, Almanca. Kelime
anlamları, örnek cümle çevirileri, arayüz metinleri, içerik lisansları ve dil kalite
kontrolleri. Doğrulanmamış dil paketi yayına girmez. Üç alt göreve ayrıldı; hepsi
`feat/wordswipe-global-phase3` dalında, `feat/wordswipe-global-phase2` tabanlı draft PR'da.

### Phase 3A — Content Foundation & License Validation

**Durum (2026-12-16): GELİŞTİRİLDİ — draft PR, merge edilmedi.** Lisans **sorunları
kapanmadı**; teknik kapılar ayrı.

- Kaynak/lisans araştırması: `docs/content-sources-and-licences.md`. NGSL 1.2 = CC BY-SA 4.0
  (ticari serbest; atıf uygulamada yok). Türkçe içerik ve İngilizce örnek cümlelerin kökeni
  **doğrulanamadı** (yalnızca id 903–1002'nin AI destekli üretimi Git'te kanıtlı).
- Yayın güvenliği: `verified` durumu tek başına yeterli değil (`isReleaseReady`); draft /
  reviewed / kayıtlı prototype paket kullanıcıya açılmaz; `npm run validate:release-content`
  bugün exit 1.
- Quiz: yalnızca 4 seçenekli, tek doğrulu oynanabilir soru gösterilir; hiç soru yoksa boş durum.
- 3B üretim hattı: `content/packs/<lang>/` biçimi, `pack:template`, `pack:validate`,
  `test:content`.
- Fiziksel cihaz: **NOT TESTED**. App Store: **HAZIR DEĞİL**.

### Phase 3B.0 — Scalable Vocabulary Engine & Content Pipeline

**Durum (2026-12-17): GELİŞTİRİLDİ — draft PR #25, merge edilmedi.** (Önceki "Phase 3B
International Content Production" talimatının yerini aldı.) Ayrıntı: `docs/vocabulary-pipeline.md`.

- Kanonik İngilizce çekirdek (`content/core/`) + dil paketleri (`content/packs/<lang>/`),
  kayıpsız geçiş (`vocabulary.ts` byte byte aynı üretildi); `content/vocabulary.csv` kaldırıldı.
- Kaynak kaydı (sha256, lisans, kullanım): NGSL 1.2, NGSL-GR 1.0, CEFR-J 1.6 (yalnızca referans),
  OEWN (kullanılmıyor). Ayarlar → **Kaynaklar ve Lisanslar** kayıttan üretilir.
- Aday motoru: 3 katman, açıklanabilir sınıflar, bağlam adayları dışlanmaz. Gerçek sayı:
  NGSL'den bugün staging'e alınabilecek **1.882** hazır aday → çekirdekle **2.882**;
  3.000 için NGSL-GR'nin lisans incelemesiyle seçime açılması gerekir.
- Stabil id defteri (emekli id yeniden kullanılmaz, üst sınır 99.999), staging batch'leri,
  append-only sürümleme (`promoteBatch`, `coreDelta`) — sürümleme gerçek veride çalıştırılmadı.
- EAS `production` **ve `testflight`** profilleri fail-closed içerik kapısından geçer (bugün
  engelli; testflight'ı kapsamak geri alınabilir ürün kararı). CI: `staging:validate` +
  `ledger:check` (defter append-only).
- Pilot: 50 NGSL kelimesi, tr + es, `content/staging/pilot-001/` — aktif havuzda değil.
  Bağımsız AI incelemesi (aynı model ailesi): 22 sorunsuz / 26 küçük / 2 düzeltme / 0 ret;
  düzeltmeler uygulandı, satırlar `generated` (insan incelemesi yok).
- Güvenlik incelemesi: 3 önemli + 12 küçük bulgu düzeltildi, test-önce (kırmızı → yeşil).
- Simulator QA: TR akışları + Kaynaklar ve Lisanslar (açık/koyu, TR/EN, büyük metin, linkler,
  erişilebilirlik rolleri) PASS.
- Fiziksel cihaz: **NOT TESTED**. App Store: **HAZIR DEĞİL**.

### Phase 3B.1 — Content Quality & Production Standards

**Durum: TAMAMLANDI — checkpoint, taslak PR #25'te; main'e merge yok.** Kapsam 2026-12-17
brief'iyle "çekirdek büyütme"den **içerik kalitesine** daraltıldı; ~3.000'e büyüme bu fazda
yapılmadı.

- Üretim standartları: `docs/content-standards.md` (tek sense id = tek anlam, dil varyantları,
  özgünlük, quiz dengesi, durumlar).
- Çekirdek 2: 1.000 gloss, 3 kökeni belirsiz örnek yeniden yazıldı, 183 Mart anlamının kör
  yeniden türetimi (172 aynı, 11 insan kararına), 6 örnek öğretilen anlama hizalandı.
  Id/ilerleme korundu; her alan `content/core/changes/2.csv`'de. Sonuçlar:
  `docs/content-inventory.md` §5.
- Arayüz: CEFR aralıkları "yaklaşık" (Ayarlar + onboarding).
- pilot-001: ikinci bağımsız AI incelemesi, çekirdek 2'ye rebase; satırlar `generated`.
- Altyapı: sabit ledger baseline, içerik parmak izine bağlı promotion, zorunlu paketler,
  `rollbackBatch` (ileri yönlü), `rejected` durumu, ikinci anlam politikası, yerel OEWN
  benzerlik kontrolü, id bazlı insan inceleme listeleri (`docs/vocabulary-pipeline.md` §11).
- İnsan incelemesi: **yok**. VERIFIED statüsü yok. Fiziksel cihaz: **NOT TESTED**.
  App Store: **HAZIR DEĞİL**.

### Phase 3B.2 — International Content Production

**Durum: İspanyolca TAMAMLANDI (taslak) — checkpoint, taslak PR #25'te; main'e merge yok.**
pt-BR, fr ve de toplu üretimi **başlamadı** (ayrı onay).

- Çekirdek 3: TR anlam kararları, `legacy-blind-matched` etiketi, TDK şapka kuralı, 876
  `preposition`, 6 örnek tekrarı (`docs/content-inventory.md`, çekirdek 3).
- Altyapı: imzalı insan incelemesi (`staging:review`), `pack:generate` (+ CI `--check`), gerçek
  quiz/Word Match motoruyla paket uyumluluk testi, kıt tür için quiz sözleşmesi (G6/G5b).
- `es` paketi: 1.000/1.000, `draft`, AI üretim + bağımsız AI inceleme; insan incelemesi yok
  (`docs/content-inventory.md` §6). Uygulama kodu import etmez; yalnızca lab.
- Hedef 3.000 kelime ayrı kilometre taşı. Fiziksel cihaz: **NOT TESTED**. App Store: **HAZIR DEĞİL**.

### Phase 3B.2.1 — Content Pipeline Stabilization & Spanish Final QA

**Durum: TAMAMLANDI — taslak PR #25'te; main'e merge yok.** pt-BR üretimi **başlamadı**.

- İçerik geçmişi tüm gerçek paketlerde (`content/packs/<lang>/changes.csv`, `ledger:check`);
  paket geçmişi baseline'ı `168b522` (CI'da `es` artık korunuyor); `tr/meta.json` de denetleniyor.
- `markReviewed` toplu-doğrulama hatalarında kilitli; R4b gerçek üretim giriş grafiği
  (`index.js` → `App.js` → `src`); `pack:sort` + `ROW_ORDER` (kanonik çekirdek sırası).
- `es-draft.1`: hedefli bağımsız AI incelemesi (31 satır), 1 düzeltme (s597 örnek), 10 açık
  insan kararı (`content/review/es-draft-1-targeted.md`). `tr-legacy.4`: s57 köken etiketi
  düzeltmesi (`content/core/changes/ERRATA.md`).
- Simulator QA (lab): ES Flashcard/Quiz iki yön/Word Match/dil değişimi/ilerleme/flag-off PASS;
  gerçek offline NOT TESTED; AXXXL'de 3 yerleşim hatası (Word Match kelime bölme, çıkış
  diyalogları, Flashcard bitiş ekranı) — açık, dilden bağımsız.
- Merge sonrası: ledger baseline'ı **ve** paket baseline'ı `main`'deki bir commit'e yeniden sabitle.

### Phase 3B.2.2 — Brazilian Portuguese Content Production

**Durum: TAMAMLANDI (taslak) — taslak PR #25'te; main'e merge yok.** fr/de **başlamadı**.

- `pt-BR` paketi: 1.000/1.000 anlam + örnek çevirisi, `pt-BR-draft.0`, `draft`; Opus üretim
  (5 × 200), bağımsız Sonnet inceleme (898 OK / 95 MINOR / 7 FIX / 0 REJECT), 13 düzeltme,
  değişen 15 satır yeniden denetlendi; insan incelemesi yok (`docs/content-inventory.md` §7,
  `content/review/pt-BR-draft-0.md`). pilot-001'e `pt-BR.csv`; promotion yok.
- Altyapı: `pack:generate --all` (CI keşifle tüm gerçek paketler, eksik/eski/yetim modül
  exit 1), yeni paketin geçmişi giriş commit'ine karşı (`first record`'da kalamaz), sayısal
  sürüm sırası (`.10` > `.9`), `ROW_ORDER` muafiyeti konuma bağlı, `review:sheet` pt-BR'yi
  gösteriyor.
- Quiz/Word Match: iki yön 2.000/2.000 (gerçek motorlar). Word Hunt politikası `en`/`tr`: kapsam
  dışı. Simulator QA: bkz. PR #25. Fiziksel cihaz: **NOT TESTED**. App Store: **HAZIR DEĞİL**.

### Phase 3B.2.3 — French Content Production

**Durum: TAMAMLANDI (taslak) — taslak PR #25'te; main'e merge yok.** Almanca (de) o fazda başlamadı (3B.2.4'te üretildi).

- `fr` paketi: 1.000/1.000 anlam + örnek çevirisi, `fr-draft.0`, `draft`, Fransa merkezli
  standart Fransızca (`content/review/fr-style.md`, `nounArticles: forbid`); Opus üretim
  (5 × 200), bağımsız Sonnet inceleme (938 OK / 55 MINOR / 7 FIX / 0 REJECT), 47 satır
  düzeltildi, değişen her satır yeniden denetlendi (pilot dahil 50/50); insan incelemesi yok
  (`docs/content-inventory.md` §8, `content/review/fr-draft-0.md`). pilot-001'e `fr.csv`;
  promotion yok.
- Altyapı değişmedi: `fr` keşifle zorunlu paket oldu (`pack:generate --all`, `staging`);
  engine-test T5/V5 dil listeleri güncellendi.
- Quiz/Word Match: iki yön 2.000/2.000 (gerçek motorlar), 21 ortak anlam grubu. Word Hunt
  politikası `en`/`tr`: kapsam dışı. Simulator QA: bkz. PR #25. Fiziksel cihaz: **NOT TESTED**.
  App Store: **HAZIR DEĞİL**.

### Phase 3B.2.4 — German Content Production & Final Language Pack QA

**Durum: TAMAMLANDI (taslak) — taslak PR #25'te; main'e merge yok.** Hedeflenen beş anlam
dilinin (tr, es, pt-BR, fr, de) hepsi 1.000/1.000 dosya kapsamında; **hiçbiri yayına hazır değil**.

- `de` paketi: 1.000/1.000 anlam + örnek çevirisi, `de-draft.0`, `draft`, Almanya merkezli
  Standarddeutsch (`content/review/de-style.md`, `nounArticles: forbid`); Opus üretim
  (5 × 200), bağımsız Sonnet inceleme (940 OK / 51 MINOR / 9 FIX / 0 REJECT), 53 satır
  düzeltildi ve yeniden okundu; insan incelemesi yok (`docs/content-inventory.md` §9,
  `content/review/de-draft-0.md`). pilot-001'e `de.csv` (45/4/1; 4 düzeltme); promotion yok.
- Araç: `.s8-local`'deki tek kullanımlık parti araçları dilden bağımsız hâle getirilip kalıcı
  oldu — `npm run pack:batch -- split|apply|fix|sheet` (`scripts/pack-batch.ts`,
  `scripts/lib/packBatch.ts`, `test:content` S1–S6). Mevcut hat yeniden tasarlanmadı.
- Quiz/Word Match: iki yön 2.000/2.000 (gerçek motorlar), 22 ortak anlam grubu; ß/ss, umlaut,
  boşluk/kısa çizgi katlaması yok (`language-test` E1). Word Hunt `en`/`tr`: kapsam dışı.
- Özel kelime izolasyonu: beş dilin tamamında, havuzun **tamamı** üzerinde deterministik test
  (`language-test` N6): bağımsız quiz, quiz çeldiricileri ve normal Word Match özel kelime
  içermiyor; Kelimelerim quiz'i/eşleştirmesi yalnızca o dilin özel kelimelerini kullanıyor.
  **Açık ürün kararı:** normal "Kartlar" dersi (`getDailyWords` → `sessionPool`) yeni özel
  kelimeleri **içerebilir** (yeni kelime sayılırlar) — değiştirilmedi, bkz. 3C listesi #7.
- Simulator QA (iPhone SE 3 + iPhone 17 Pro Max; açık/koyu; normal ve AXXXL; 164 ekran
  görüntüsü): Flashcard, Quiz (EN→DE; retry XP vermiyor), Word Match, 5 dil arası geçiş, ortak
  ilerleme + yeniden açılış, Kelimelerim quiz'i, normal uygulamada Almanca seçilemiyor → PASS.
  DE→EN yön simulator'da görülmedi (yeni kelimeler önce EN→DE sorulur, `chooseDirection`);
  motorda 1.000/1.000 test edildi. Almanca bulgu: Word Match kutucukları uzun bileşik
  kelimeleri ortasından bölüyordu (SE, normal boyut) → `c049837` ile düzeltildi (L6), SE'de
  yeniden doğrulandı. Production bundle'ında taslak paket yok (statik grep). Fiziksel cihaz:
  **NOT TESTED**. Gerçek offline: **NOT TESTED** (ana makinenin ağı değiştirilmedi). App Store:
  **HAZIR DEĞİL**.

### Phase 3C — Localization & Global QA

Ürün sahibi 2026-12-23'te Phase 3C'yi üç alt faza böldü; her alt faz ayrı talimatla başlar
(otomatik geçiş yok). Phase 4+ değişmedi.

| Alt faz | Kapsam | Durum |
|---|---|---|
| **3C.1** Learning Experience, Accessibility & Quiz Integrity | aşağıdaki iş listesi #1–#8, Almanca 57 satır yeniden inceleme, DE→EN simulator kanıtı | **TAMAMLANDI** (2026-12-24, PR #25, draft) — sonuçlar aşağıda |
| **3C.2** Global UI Localization & Language Preferences | arayüz dilleri (`STRING_TABLES`), dil tercihleri | BAŞLAMADI |
| **3C.3** Global UI/UX Review & Final Integration QA | global UI/UX incelemesi, son entegrasyon QA'sı, fiziksel cihaz | BAŞLAMADI |

**İş listesi (3B.2.1–3B.2.4 simulator QA'dan, dilden bağımsız) — 3C.1 sonucu "3C.1 sonuçları"nda:**

1. AXXXL: Word Match kartlarında kelime ortasından bölünme. 3B.2.4'ten sonra tek kelimeler tek
   satırda küçülüyor (`c049837`); kalan: içindeki bir kelime kutudan geniş olan **öbek**
   ("sich konzentri/eren") ve AXXXL'de küçülen Almanca kelimenin İngilizce sütundan belirgin
   küçük görünmesi.
2. AXXXL: çıkış (ders/test bırakma) diyaloglarında yerleşim taşması.
3. AXXXL: Flashcard bitiş (özet) ekranında yerleşim taşması.
4. AXXXL: Kelimelerim boş durum metninde kelime ortasından bölünme.
5. **ÖNCELİKLİ — iPhone SE, normal metin boyutu:** Kelimelerim'deki "Kartlar" / "Eşleştir"
   etiketleri kelime ortasından bölünüyor (erişilebilirlik ayarı gerekmeden, en küçük desteklenen
   ekranda varsayılan boyutta görülüyor).
6. Gerçek offline QA (ağ ayarına dokunmadan yapılabilecek bir yöntemle ya da fiziksel cihazda).
7. Ürün kararı: yeni özel kelimeler normal "Kartlar" dersine girmeli mi? Bugün girebiliyor;
   bağımsız quiz, çeldiriciler ve normal Word Match onları dışarıda tutuyor (`language-test` N6).
8. AXXXL Quiz: tek kelimelik uzun **doğru** seçenek (Fremdenfeindlichkeit, unmissverständlich)
   sığmak için küçülüyor, kısa çeldiriciler büyük kalıyor → küçük yazı cevabı ele veriyor (SE ve
   Pro Max). Mevcut küçültme kuralının (seçenek başına) Almanca uzun kelimelerle görünür olan
   yan etkisi; çözüm tüm seçeneklerde ortak ölçek — dar bir düzeltme değil, 3C işi.

#### 3C.1 sonuçları (2026-12-24)

| # | Sonuç | Kanıt |
|---|---|---|
| 8 | **Düzeldi.** Quiz'in dört seçeneği tek ölçeği paylaşıyor (en geniş bölünemez kelimeden), 16 pt taban, gerekirse ortak 12 pt'ye kadar; kelime ortasından bölünme yok, öbekler satır kırıyor. Puanlama değişmedi. | `917ba98`; `quiz-test` TF1–TF11; sim: SE + Pro Max AXXXL BEFORE FAIL → AFTER PASS (5 dil), normal boyutta BEFORE = AFTER |
| 1 | **Düzeldi.** Word Match tahtası tek ölçek (iki sütun birlikte), öbekler kırılıyor. Eşleştirme/zamanlama/puan değişmedi. | `917ba98`; `wordmatch-test` F1–F4, `language-test` L6 (mutasyonla doğrulandı) |
| 5 | **Düzeldi.** Kelimelerim butonları ölçülen etiketler sığmazsa alt alta (SE normalde alt alta, Pro Max normalde tek satır). | `917ba98` + `94dd4fd` (Pro Max'te satırın geri gelmemesi regresyonu, `wordmatch-test` Q3) |
| 4 | **Düzeldi.** Boş durum ve liste kartları AXXXL'de kelimeyi bölmüyor. | `917ba98`, `5c79a06` (`language-test` L7) |
| 3 | **Düzeldi (PARTIAL tasarım notu).** Özet istatistikleri sığmazsa alt alta; başlıklar sınırlı. Uzun dipnot AXXXL'de aksiyonları kaydırma gerektirecek kadar aşağı itiyor → 3C.3. | `917ba98`; `theme-test` X0–X4 |
| 2 | **Düzeldi.** Çıkış diyalogları (Quiz, Kartlar; açık/koyu) taşmıyor; davranış aynı. Koyu Quiz diyaloğunda kart kenarı perde altından görünüyor (P3) → 3C.3. | `917ba98`; `DIALOG_MAX_SCALE` |
| 7 | **Karar uygulandı:** özel kelimeler normal Kartlar dersine **girmiyor**; Kelimelerim'den başlayan oturumlar onları kullanıyor. Kayıtlı ilerleme, SRS, zor kelime, yarım ders özel kelimeleri kaybetmiyor (`progressPool`). `sessionPool` değişmedi. | `61942af`; `language-test` N7 (5 dil, aynı İngilizce metin), `srs-test` Q17 |
| 6 | **NOT TESTED** (gerçek offline). Ağ hatası simülasyonu (`fetch`/XHR reddi, lab-only) PASS — gerçek offline değildir. | `.g1-lab` `-nonet` |
| — | Almanca 57 satır: KEEP 44 · MINOR 9 · FIX 2 · HUMAN_DECISION 2; 8 düzeltme `de-draft.1` olarak uygulandı (8/8 yeniden kontrol KEEP). İnsan kararı bekleyen 5 satır: s72, s247, s276, s293, s1035. **AI incelemesi; insan incelemesi değil.** | `5aabf36`; `content/review/de-draft-1*.{md,csv}` |
| — | DE→EN simulator kanıtı PASS (lab senaryosu `dedir`). | `.s8-local/p3c1/qa` (izlenmiyor) |

**3C.2 / 3C.3'e kalanlar:** gerçek offline QA; Flashcard özet dipnotu AXXXL; koyu diyalog
perdesi; AXXXL'de ortak ölçeğin bedeli (bir uzun seçenek dördünü de küçültüyor — bilinçli
adalet tercihi); ~26 karakteri aşan özel kelime 12 pt'de yine bölünebilir; Kelimelerim yapışkan
başlığının kaydırılan içeriği kesmesi; challenge bildirimi yolunun (`sessionPool`) özel kelime
sorabilmesi ve gölgelenen yerleşik kelimeyi bulamaması (güvenlik notu N2); VoiceOver canlı
testi, kontrast ölçümü, fiziksel cihaz. Release-content kapısı hâlâ 3 blocker ile çıkıyor
(core/tr lisans, tr durum) — 3C.1 dokunmadı.

## Phase 4 — Gamification & Engagement

**Durum: PLANLANDI — geliştirilmedi.** Aşağıdaki Level, lig, rozet ve ödül sistemlerinin
**hiçbiri** bugün uygulamada yok. Karar: ürün sahibi, 2026-12-16.

Bu sistem **beşinci bir ana özellik değildir**; dört temel özelliği birbirine bağlayan ortak
motivasyon katmanıdır. Kullanıcının kazandığı XP'nin somut bir karşılığı olmalı: ilerlemesini
görmek, seviye atlamak ve düzenli çalışmak keyif vermeli. Ticari hedef D1 / D7 / D30
bağlılığı, oturum sıklığı ve uzun vadeli kullanıcı değeri; başarı **gerçek analitik
verisiyle** ölçülür (analitik altyapısı Phase 6'da, yani Phase 4'ün etkisi o zamana kadar
ölçülemez).

Önceki öğrenme kalitesi hedefleri (gerçek günlük aktivite, öğrenme ilerlemesi, istatistik
doğruluğu, kişisel koleksiyon deneyimi, erişilebilirlik, etkileşim kalitesi) **kaldırılmadı**;
oyunlaştırma katmanıyla bütünleştirilir.

### Bugünkü durum (2026-12-16, `abb5364`) — tasarımın başlangıç noktası

- XP yalnızca **Quiz'de ilk denemede doğru** cevaptan gelir (Policy A; retry ve yeniden
  sorulan soru XP vermez). Aynı kelime için XP günde bir kez ödenir.
- Kartlar ve Word Match XP yazmaz; ikisi de yalnızca seriye sayılır.
- Quiz içi kombo bonusu yalnızca ders kaynaklı Quiz'de açık.
- Premium'a bağlı doğrudan XP çarpanı yok. Premium'a özgü oturum boyutu gibi **dolaylı**
  farkların haftalık lige etkisi Phase 4'te incelenir.
- Kalıcı Level, unvan, rozet, haftalık lig ve sıralama **yok**.

### A. XP ve Level sistemi

- Toplam XP'ye bağlı kalıcı kullanıcı seviyesi; kademeli artan XP eşikleri.
- Seviye unvanları ve rozetleri. Önerilen unvanlar: Beginner, Explorer, Challenger,
  Expert, Master, Champion, Legend. **Kesin seviye aralıkları Phase 4'te belirlenir.**
- Sonraki seviyeye kalan XP göstergesi; Home ve Profil'de Level ve ilerleme çubuğu.
- Kartlar, Quiz ve Word Match için dengeli XP kazanımı.
- Kısa, tatmin edici seviye atlama animasyonları.
- Günlük seri ödülleri; 7, 30 ve daha uzun seriler için başarı rozetleri.
- Gerçek kullanıcı performansına dayanan başarılar.
- Mevcut XP kayıtlarının ve öğrenme ilerlemesinin korunması.
- **Oyun içi Level, gerçek İngilizce yeterliliğini ifade etmez**; CEFR'den ve kelime zorluk
  seviyesinden bağımsızdır, arayüz metinleri de bunu ima etmez.

### B. Haftalık lig ve sıralama

Profil ve istatistiklerde haftalık sıralama. Önerilen lig kademeleri: Bronz, Gümüş, Altın,
Platin, Elmas, Master, Legend.

- Haftalık kazanılan XP üzerinden sıralama; kullanıcının güncel sırası.
- Bir üst sıraya ulaşmak için gereken XP; üst lige yükselme bölgeleri.
- Haftalık lig sonuçları ve haftalık yenilenme.
- **Kalıcı toplam XP ile haftalık lig XP'si ayrı tutulur.**
- Geçmiş lig başarıları korunur.

**İlk aşama: çevrimdışı Pratik Ligi** — yeni sunucu maliyeti yok.

- Farklı isim ve avatarlara sahip sanal rakipler; dengeli, anlaşılır rakip puanları.
- Uygulama yeniden açıldığında tutarlı lig durumu.
- Arayüz, **sanal rakiplerle oynandığını açıkça belirtir**. Sanal rakipler gerçek insan veya
  aktif çevrim içi kullanıcı olarak sunulmaz.
- Gerçek çevrim içi sıralama yalnızca yeterli kullanıcı tabanı oluştuğunda değerlendirilir.
  **Şimdilik multiplayer ve yeni backend yok.**

### C. XP ekonomisi ve güvenlik

XP gerçek öğrenme aktivitesini ödüllendirir.

- Aynı işlemi tekrarlayarak sınırsız XP kazanılamaz (XP farming koruması).
- Çift ödül koruması; oturum sonuçları yalnızca bir kez işlenir.
- Kartlar, Quiz ve Word Match arasında dengeli ödül dağılımı.
- Mevcut Quiz Policy A kuralları yeniden değerlendirilir (bugün yürürlükte; değişiklik ayrı
  karar ister).
- Kullanıcıya kazandığı XP miktarı anlaşılır biçimde açıklanır (bugün Sonuçlar ekranı günde
  bir kez ödeme yüzünden oluşan kısmi XP'yi açıklamıyor — açık konu).
- **Premium sıralamada haksız avantaj sağlamaz.**
- Level ve XP kayıtları uygulama kapatılıp açıldığında korunur.
- Haftalık lig dönemleri güvenli yönetilir (cihaz saati, saat dilimi, hafta sınırı).
- İlerleme sıfırlama ve yedekten geri yükleme ile tutarlılık.
- Mevcut XP kayıtları geriye uyumlu biçimde yeni Level sistemine bağlanır.

**Kesin XP ödülleri, Level eşikleri, bonuslar, lig yükselme kuralları ve haftalık puan dengesi
Phase 4'te, mevcut kod ekonomisi incelendikten sonra belirlenir.**

### Phase 1'den bu faza bırakılan kararlar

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

Ücretsiz temel kullanım, seyrek ve kullanıcı dostu reklamlar, aylık / yıllık Premium,
sürekli değer sağlayan abonelik avantajları, entitlement ve restore, Sandbox satın alma
doğrulaması, reklam ve abonelik ekonomisi. Apple abonelik gereksinimleri, mağaza fiyatları ve
nihai Premium avantajları burada doğrulanır. Mevcut abonelerin hakları korunur.

## Phase 6 — Analytics & Release QA

Analitik (SDK kararı dahil), veri güvenliği, **içerik lisansı**, gizlilik, **kapsamlı fiziksel
cihaz testleri**, yayın engellerinin kapatılması, mağaza hazırlığı. D1 / D7 / D30 retention,
reklam geliri, Premium dönüşümü, ülke bazlı ölçüm.

**Yayın kontrol listesi — içerik kapısı (3B.1'de eklendi):**
- [ ] **EAS dışı archive riski:** içerik kapısı (`eas-build-post-install`) yalnızca EAS
  build'lerinde çalışır. Xcode'dan yerel archive (Product → Archive) veya `xcodebuild archive`
  ile alınan mağaza build'i kapıyı **atlar**. Yayından önce: mağazaya giden her build'in EAS
  `production`/`testflight` profilinden geldiği doğrulanır ya da yerel archive için aynı kapı
  (`npm run validate:release-content`) zorunlu bir adım olarak koşturulur.
- [ ] NGSL / NGSL-GR ShareAlike hukuki incelemesi (`docs/content-sources-and-licences.md` §0.4).
- [ ] TR paketi `prototype` → insan incelemesi + lisans doğrulaması olmadan `verified` olmaz.

## Phase 7 — Global Launch

TestFlight, App Store, yerelleştirilmiş mağaza içerikleri, ASO, kontrollü pazarlama, global
lansman.

## Phase 8 — Data-Driven Growth

İlk 60–90 günün gerçek kullanıcı verisiyle ürün, içerik, reklam ve abonelik optimizasyonu.

---

## Geliştirme ve QA politikası (2026-12-16)

Ürün sahibi, her faz sonunda fiziksel iPhone testi ve manuel cihaz onayı zorunluluğunu
kaldırdı. Bu bölüm önceki belgelerdeki ve promptlardaki zorunlu cihaz değerlendirmesi
hükümlerinin **yerine geçer**. Yürütme mevcut beş ajanla yapılır (yeni ajan yok); roller
`CLAUDE.md` → "Faz kalite kapıları ve otonom QA" bölümünde.

### Faz kalite kapıları

Her geliştirme fazının sonunda:

1. Kabul kriterleri tamamlanmış.
2. `npx tsc --noEmit` başarılı.
3. Regresyon testleri başarılı.
4. Mevcut CI kapıları yeşil.
5. Değişen kullanıcı akışları bağımsız `mobile-qa` tarafından simülatörde doğrulanmış.
6. Riskli değişiklikler `code-security-reviewer` incelemesinden geçmiş; engelleyici bulgu açık
   değil.
7. Arayüz değişiklikleri Impeccable ile değerlendirilmiş (launcher yoksa yazılı Assessment,
   Craft Floor ve Critique yöntemi).
8. Engelleyici hatalar çözülmüş.
9. Güncel hafıza checkpoint'i ve teslimat raporu hazır.

Fiziksel cihazın bağlı olmaması tek başına sonraki faza geçişi engellemez; ürün sahibinden
her faz sonunda manuel cihaz testi istenmez. **Sonraki faza otomatik geçiş yoktur**: kapılar
tamamlandıktan sonra ürün sahibinin ayrı talimatıyla başlar.

### Fiziksel cihaz QA

Yalnızca şu durumlarda:

- Simülatörde güvenilir doğrulanamayan kritik native davranışlar.
- Haptics, gerçek VoiceOver, cihaz performansı gibi gerçek donanım gerektiren kontroller.
- Satın alma ve Sandbox doğrulamaları.
- AdMob production yapılandırması ve gerçek cihazda reklam kontrolleri.
- Önemli bütünleşik ürün kilometre taşları.
- TestFlight ve App Store öncesi kapsamlı QA.

Önerilen cihaz değerlendirme noktaları: **Phase 4, Phase 5 ve yayın öncesi Phase 6**
(mümkünse birleştirilir). Her faz için ayrı Release build ve cihaz kurulumu zorunlu değildir.
Cihazda doğrulanmamış davranışlar **NOT TESTED** raporlanır; `mobile-qa` simülatörde
doğrulanamayan davranışa PASS vermez. Gereksiz native build, provisioning değişikliği ve
kurulumdan kaçınılır; ürün sahibinin mevcut kullanıcı verisi korunur. **App Store hazır olma
koşulları gevşetilmez.**

---

## Kesin olarak kapsam dışı (Phase 1)

Beşinci özellik, Word Hunt geliştirme, Word Connect, yeni imza oyun mekanikleri, AI cümle
analizi, yeni SRS algoritması, multiplayer, turnuva / global (çevrim içi) leaderboard —
Phase 4'teki çevrimdışı Pratik Ligi bunun istisnası değil, ayrı ve planlı bir kapsamdır —
karmaşık ekonomi,
widget, beş dilin çeviri paketleri, yeni backend mimarisi, runtime AI çevirisi, yeni analytics
veya reklam SDK'sı, production fiyat değişikliği, production deploy, main'e merge.
