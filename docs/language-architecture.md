# Dil Mimarisi — Phase 2 (uygulanan)

**Durum:** Phase 2'de **altyapı** uygulandı (dal `feat/wordswipe-global-phase2`, başlangıç
`6de339e`). Uygulamada sunulan tek anlam dili hâlâ **Türkçe** ve o da **yayına hazır değil**
(lisans doğrulanmadı). Phase 2 yazıldığında İspanyolca, Brezilya Portekizcesi, Fransızca ve
Almanca için yalnızca **test fixture'ları** vardı; gerçek çeviriler Phase 3'ün işiydi (§ 8).

**Güncelleme (Phase 3B.2.4, 2026-12-23):** O fixture-only durum artık geçerli değil. `es`
(3B.2), `pt-BR` (3B.2.2), `fr` (3B.2.3) ve `de` (3B.2.4) için 1.000/1.000 anlam + örnek
çevirisi içeren **gerçek `draft` paketler** var (`content/packs/<lang>/`, üretilmiş modül
`src/content/packs/<lang>.generated.ts`). Hepsi yalnızca AI incelemeli, insan incelemesi ve
lisans doğrulaması yok; `isReleaseReady` değiller, **uygulama kodu onları import etmez** ve
kullanıcıya açılmazlar — yalnızca testler ve QA lab'ı `registerPack(…, { allowUnreleased: true })`
ile yükler. Ayrım şöyle: **draft paket var** ≠ **üretimde sunulan dil**. Üretimde sunulan tek
anlam dili bugün de Türkçe (prototip, yayına hazır değil). Fixture'lar (`fixtures.ts`,
`_fixture-sample/de`) mühendislik testi için yerinde duruyor.

Üç ayrı dil kavramı vardır ve birbirine bağlanmaz:

| Kavram | Örnek | Kod | Bugün |
|---|---|---|---|
| **Arayüz dili** (UI) | Düğme metinleri | `state.uiLang`, `t()` | `tr`, `en`; varsayılan = cihaz dili, yoksa İngilizce |
| **Anlam dili** (meaning) | "house" → "ev" / "casa" | `state.meaningLang`, paket | Üretimde `tr` (prototip); `es`/`pt-BR`/`fr`/`de` gerçek `draft` paket, yalnızca test/lab (Phase 2'de fixture'dı) |
| **Hedef dil** (target) | İngilizce kelime, örnek cümle, TTS | `CORE` | İngilizce (sabit) |

Arayüzü İngilizce, anlamları Türkçe olan bir kullanıcı geçerli bir durumdur. Arayüz dilinin
yedeği (İngilizce) ile içerik yedeği **ayrıdır**: içerik için yedek **yoktur** — bir dilin
paketi yoksa o dil sunulmaz, yerine sessizce Türkçe gösterilmez.

---

## 1. Veri akışı

```
content/vocabulary.csv ──vocab:generate──▶ src/data/vocabulary.ts   (TEK içerik kopyası)
                                              │
                        ┌─────────────────────┴─────────────────────┐
                        ▼                                           ▼
          src/content/core.ts  CORE                 src/content/packs/tr.ts  TR_PACK
          (yalnızca İngilizce alanlar,              (translation + exampleTr,
           senseId = "s<id>")                        status 'prototype')
                        │                                           │
                        └───────────────▶ src/content/registry.ts ◀─┘
                                     validatePack · registerPack
                                     getVocabulary(lang): Word[] | null   (önbellekli)
                                              │
                         ekranlar ve motorlar (Flashcard, Quiz, Word Match, Kelimelerim)
                         geriye uyumlu Word[] biçimini alır; her Word `meaningLang` taşır
```

- İçerik **çoğaltılmadı**: çekirdek ve Türkçe paket aynı `vocabulary.ts` dizisinin
  görünümleridir. `scripts/language-test.ts` C3, registry'den gelen Türkçe listenin orijinal
  `Word[]` ile alan alan aynı olduğunu doğrular.
- `getVocabulary(lang)` sunulmayan dil için **`null`** döner (boş liste veya Türkçe değil).
  Çevrilmemiş anlamlar listeye girmez; örnek cümle çevirisi yoksa `exampleTr` alanı yoktur.

## 2. Çekirdek ve paket sözleşmesi (`src/content/types.ts`)

```ts
interface ContentSource { name: string; licence: string | null;
                          licenceStatus: 'unverified' | 'verified'; attribution?: string }

/** İngilizce çekirdek: bir kelimenin bir anlamı. */
interface LexemeSense { id: number; senseId: string; lemma: string; pos?: PartOfSpeech;
                        level: 'easy' | 'medium' | 'hard'; cefr?: CEFRLevel;
                        example: string; topic?: WordTopic }
interface CoreContent { coreVersion: string; source: ContentSource; senses: LexemeSense[] }

/** Bir anlamın bir dildeki karşılığı. */
interface SenseTranslation { senseId: string; meaning: string; exampleTranslation?: string }

type PackStatus = 'fixture' | 'prototype' | 'draft' | 'reviewed' | 'verified';
interface LanguagePack { format: 1; lang: MeaningLang; packVersion: string;
                         coreVersion: string; status: PackStatus; source: ContentSource;
                         translations: SenseTranslation[] }
```

- **Stabil kimlikler:** `id` bugünkü `Word.id` ile aynı sayıdır; yeniden numaralandırma ve
  ilerleme migrasyonu yok. `senseId = "s" + id`. Aynı lemmanın ikinci anlamı eklenirse **yeni
  id** alır; eski id eski anlamda kalır. (Tasarım taslağındaki `"house.n.1"` biçimi yerine
  `s<id>` seçildi: lemma düzeltmesi id'yi değiştirmesin diye.)
- `CORE.coreVersion = '1'`. İngilizce alanlardan biri değişirse sürüm artırılır; eski sürüme
  yazılmış paketler **uyumsuz** sayılıp reddedilir.
- Çekirdeğin kaynağı NGSL olarak kayıtlı ama **lisansı doğrulanmadı** (`licenceStatus:
  'unverified'`) — yayın blokeri olarak duruyor.

## 3. Paket durumu ve registry kuralları (`src/content/registry.ts`)

| Durum | Anlamı | Uygulamada seçilebilir mi? |
|---|---|---|
| `fixture` | Mühendislik test verisi, dil incelemesi yok | **Hayır.** Yalnızca `registerPack(p, { allowFixture: true })` ile (testler, QA lab) |
| `prototype` | Mevcut Türkçe içerik — kullanılıyor, doğrulanmadı | Yalnızca **yerleşik** paket (`resetRegistry()` kurar; bugün Türkçe). `registerPack` ile gelen prototype reddedilir |
| `draft` / `reviewed` | Phase 3 çeviri ara aşamaları | **Hayır** — `registerPack` reddeder; yalnızca `allowUnreleased` (QA lab, testler) |
| `verified` | Dil incelemesi tamam | **Yalnızca yayına hazırsa** (`isReleaseReady`): paket lisansı + çekirdek lisansı doğrulanmış, doğrulama hatasız, kapsam %100. `verified` durumu **tek başına** ticari yayın izni değildir |

**Phase 3A yayın politikası (2026-12-16):** `allowUnreleased` yalnızca testler ve QA lab
içindir; `src/` altında hiçbir dosya geçemez (`language-test` M11). Çekirdek lisansı bugün
doğrulanmadığı için çalışma anında hiçbir yeni `verified` paket sunulamaz — bilinçli.
`releaseBlockers()` registry'nin ticari olarak yayınlanamaz olma nedenlerini listeler;
`npm run validate:release-content` bunları basar ve engel varken **exit 1** verir. Bugünkü
çıktı (dürüst durum): çekirdek (NGSL) lisansı doğrulanmadı · tr: `prototype` · tr: paket
lisansı doğrulanmadı. Kapı CI'da ve EAS'te **yayın kapısı olarak koşulmuyor** (bugün kırmızı
olurdu); CI yalnızca `test:language` M12 içinde bugünkü **exit 1** sonucunu doğruluyor — lisanslar
çözüldüğünde M12 de güncellenmeli. App Store
gönderiminden önce elle koşulacak yayın adımıdır — EAS `production` profiline bağlanması ürün
sahibinin kararıdır. Türkçe yerleşik paket geliştirme, QA ve mevcut kullanıcılar için her
ortamda çalışmaya devam eder.

- **`releaseReady`** = `isReleaseReady(pack, report, coreLicence)`: paket `verified` + paket
  lisansı doğrulanmış + çekirdek lisansı doğrulanmış + doğrulama hatasız + kapsam %100. Bugün
  hiçbir dil `releaseReady` değil; Türkçe dahil.
- `validatePack` hiç exception atmaz; bozuk girdide gerekçeli hata listesi döner. Denetimler:
  biçim, desteklenen dil kodu (tam eşleşme), `coreVersion` uyumu, durum, kaynak biçimi,
  `verified` için adı konmuş lisans, bilinmeyen / tekrarlanan `senseId`, boş veya kenarı
  boşluklu anlam, kontrol ve bidi karakterleri, anlam ≤ 60, örnek çeviri ≤ 300 karakter.
- Geçersiz paket mevcut geçerli paketin **yerine geçmez**. Seçilebilir bir paketin yerine
  yalnızca yine seçilebilir **ve** kapsamı düşük olmayan bir paket geçer (`registerPack`
  "status X cannot replace…" / "coverage … is below…" ile reddeder): bozuk veya yarım bir
  güncelleme çalışan dili sessizce boşaltamaz. Kurulan paket JSON kopyası olarak derinlemesine
  dondurulur; çağıranın nesnesini sonradan değiştirmesi registry'ye ulaşmaz. Paket değişince o
  dilin önbelleği silinir. `packVersion` ve `source.name` da görünmez/bidi karakter
  denetiminden geçer. Önbellek anahtarı `lang@packVersion@coreVersion` — diller ve sürümler liste
  paylaşmaz.
- `src/content/` ağ erişimi yapmaz; runtime çeviri yok (`language-test` H2).
- Fixture dosyası (`src/content/packs/fixtures.ts`) uygulama kodundan import edilmez
  (`language-test` H1); Metro yalnızca erişilebilir modülleri paketlediği için yayın
  bundle'ına girmez.

## 4. Dile göre karşılaştırma ve çakışma

- `src/content/normalize.ts` yalnızca **aynılık kararı** için kullanılır, gösterim için değil:
  NFC, küçük harf (Türkçede I→ı, İ→i açıkça), boşluk sadeleştirme. **Bilerek yapılmayanlar:**
  aksan silme (es "año" ≠ "ano", pt "avó" ≠ "avô"), ß→ss, œ→oe, kök bulma. Yanlış "aynı"
  iki anlamı birleştirir; kaçan bir tekrar ondan iyidir.
- `wordsConflict(a, b)` anlam dilini de karşılaştırır: farklı anlam dilindeki iki kelime her
  zaman çakışır, yani **aynı turda asla birlikte çıkmaz**. Böylece Türkçe çakışma grupları
  ("house"/"home" → "ev") İspanyolcada ("casa"/"hogar") çakışma sayılmaz; tersine, Türkçede
  ayrı olup başka dilde aynı olanlar (time/weather → es "tiempo") o dilde yakalanır.
- Quiz yönleri dilden bağımsız adlandı: `term-meaning` (İngilizce → anlam) ve `meaning-term`.
  Kayıtlı derslerdeki eski `en-tr` / `tr-en` okunmaya devam eder.

## 5. Kalıcı durum ve migrasyon

- Yeni alanlar: `uiLang: 'tr' | 'en' | null` (null = cihaz dilini izle) ve
  `meaningLang: MeaningLang | null` (null = henüz seçilmedi).
- **Phase 2 öncesi kayıt** (alan yok) → `uiLang 'tr'`, `meaningLang 'tr'`: mevcut Türk
  kullanıcı hiçbir değişiklik görmez. (Diğer okuma — mevcut kullanıcının da cihaz dilini
  izlemesi — İngilizce telefonlu Türk kullanıcının arayüzünü sessizce değiştireceği için
  seçilmedi.)
- Bozuk dil kodu → `null` + `invalidFields` raporu; uygulama çökmez, kaydın geri kalanı
  yüklenir.
- `activeLesson.meaningLang` ders başlarken sabitlenir; eski derslerde yoksa `'tr'`. Ayar
  sonradan değişse de ders kendi dilinde biter. Bozuk dil kodlu ders bütünüyle atılır.
- `RESET_PROGRESS` ve geri alma (`RESTORE_PROGRESS`) dil ayarlarını değiştirmez (ayardır,
  ilerleme değil).
- Dil değiştirmek XP, seri, `wordProgress`, `cardsSeenWordIds`, kişisel kelimeler, quiz
  istatistikleri, tema ve Premium durumunu değiştirmez (`language-test` G3).
- `SCHEMA_VERSION` 2 → **3**. Migrasyon eksik alanı varsayılanla zaten dolduruyordu; sürüm
  yükseltmesinin tek amacı, Phase 2'nin ilk açılışında mevcut tek seferlik yedeğin
  (`BACKUP_KEY`) alınmasıdır — dil alanları eklenmeden önceki kayıt geri alınabilir kalır.
  `sanitizeWordProgress` `fromSchema >= 2` koşulunu kullandığı için 3 ile davranışı değişmez
  (`language-test` G1).

## 6. Arayüz metni (`src/i18n/strings.ts`)

- `t(key, params?, lang?)`: arama sırası seçili tablo → İngilizce → anahtarın kendisi.
  **Türkçeye asla düşmez.**
- `setUiLang()` modül düzeyinde dili ayarlar; uygulama kökü değişimde yeniden çizer.
- Çoğul: `<anahtar>.one` / `<anahtar>.other` + `tn(base, n)`; CLDR kuralı (fr ve pt-BR'de
  0 ve 1 "one"). Tablolar aynı anahtar ve yer tutucu kümesini taşımak zorunda
  (`language-test` B3–B4).
- Cihaz dili iOS'ta `AppleLanguages` tercih listesinden okunur (Intl uygulamanın tek
  yerelleştirmesine kısıtlı; Hermes'te `toLocaleLowerCase` güvenilmez). Listedeki ilk
  desteklenen dil seçilir, yoksa İngilizce.
- Dil adları endonim ile gösterilir (`ENDONYMS`); bayrak kullanılmaz.

## 7. Ekran entegrasyonu

- **Tek kelime yolu:** `src/utils/meaningVocab.ts` (saf) + `src/hooks/useVocabulary.ts`.
  `sessionPool(lang, customWords)` = sunulan paketin kelimeleri + **yalnızca o dildeki**
  kişisel kelimeler. Etiketsiz eski kişisel kelime Türkçe sayılır; bozuk etiketli kelime hiçbir
  oturuma girmez ama Kelimelerim'de `?` rozetiyle görünür. Aktif ekranlardaki modül düzeyi
  `getLocalWords()` kaldırıldı (`language-test` I7 bunu korur).
- **Hangi havuz nerede (Phase 3C.1 ürün kararı, 2026-12-23):** kişisel kelimeler normal
  derse **otomatik eklenmez**.
  - `newLessonPool(lang)` — yeni normal "Kartlar" dersi (`getDailyWords`): yalnızca yerleşik
    paket. Bağımsız quiz ve normal Word Match zaten öyleydi.
  - Kelimelerim'den başlatılan Kartlar / Quiz / Eşleştir: yalnızca o dilin kişisel kelimeleri
    (`customWordsIn`).
  - `progressPool(lang, customWords)` — ilerleme taşıyan her kelime, **gölgeleme yok**:
    duraklatılmış dersin devamı (`activeLessonWords`), Tekrar Et, Zorlandıklarım, son ders.
    Aynı İngilizce metne sahip kişisel kelime ile yerleşik kelime iki ayrı kelimedir (ayrı id,
    ayrı ilerleme); normal ders yerleşik olanı, Kelimelerim kişisel olanı öğretir, hiçbiri
    yetim kalmaz. Bu değişiklikten önce kaydedilmiş, kişisel kelime id'si taşıyan bir ders de
    devam eder.
  - `progressVocab(builtIn, customWords)` — Ana sayfa / Profil / Ayarlar sayaçları (id
    birleşimi; sayaç yalnızca artabilir, hiçbir şey iki kez sayılmaz).
  - `sessionPool` değişmedi (`useVocabulary().pool`: bildirim kelimesi seçimi).
  Testler: `language-test` N6–N7, `srs-test` Q17.
- **Arayüz dili:** `AppNavigator` `state.uiLang ?? cihaz dili` ile `setUiLang` çağırır;
  değişimde `NavigationContainer` yeni anahtarla yeniden kurulur ve son gezinme durumundan
  başlar (kullanıcı Ayarlar'da kalır; kaydırma konumu sıfırlanır).
- **Anlam dili seçimi:** onboarding'de (`LevelSelectionScreen`) anlam dili açıkça gösterilir;
  tek dil sunuluyorsa metin olarak ("Kelime anlamları: Türkçe"), birden fazlaysa seçim
  listesi. Cihaz dili sunulan bir paketle eşleşiyorsa önceden seçilir, yoksa seçilmeden
  ilerlenemez. Kayıtlı dil artık sunulmuyorsa `MeaningLangGate` oturumdan önce yeniden sorar.
- **Ayarlar:** "Uygulama dili" (Cihaz dili / Türkçe / English) ve "Kelime anlamlarının dili"
  (yalnızca sunulan paketler, endonim ile). Duraklatılmış dersin dili farklıysa not gösterilir.
- **Dersler:** `START_LESSON` dersi **kelimelerin diline** sabitler; devam eden ders kendi
  dilinin ilerleme havuzundan (`progressPool`) çözülür. Dili artık sunulmayan ders güvenle atılır; ilerleme İngilizce
  kelime id'sine bağlı olduğu için kaybolmaz.
- **Quiz:** çeldiriciler oturumun dil paketinden; rozet, yönerge ve erişilebilirlik metni
  anlam dilinin adını kullanır. Çok kelimeli seçenekler satır sınırı olmadan sarar.
- **Flashcard:** anlam ve varsa örnek çevirisi seçili dilden; çeviri yoksa hiçbir örnek
  çevirisi gösterilmez. TTS her zaman İngilizce (`en-US`).
- **Word Match:** havuz ve sağ sütun başlığı anlam diline göre; başka dildeki kişisel
  kelimeler dışarıda kaldığında boş durum bunu açıklar; 3 satır sınırı kaldırıldı.
- **Kelimelerim / AddWord:** tüm kişisel kelimeler listelenir, farklı dildekiler metin
  rozetiyle; yeni kelime seçili anlam dilini kaydeder, düzenleme kelimenin kendi dilini
  korur; tekrar denetimi dil başınadır; Türkçe I/İ küçültmesi yalnızca Türkçe kelimelerde.
- **Sayılar:** Ana sayfa / Profil / Ayarlar sayaçları = geçerli dilin yerleşik kelimeleri +
  tüm kişisel kelimeler.

## 8. Phase 3: gerçek dil paketi ekleme

Phase 3 alt görevleri: **3A** içerik temeli + lisans doğrulaması (bu bölümün altyapısı),
**3B.0** ölçeklenebilir kelime motoru ve içerik hattı (2026-12-17; §8.6), **3B.1** İngilizce
çekirdek genişletme, **3B.2** çok dilli içerik üretimi, **3C** yerelleştirme + global QA.
Kaynak/lisans kanıtı: `docs/content-sources-and-licences.md`. Hattın tamamı:
`docs/vocabulary-pipeline.md`.

### 8.1 Yazım biçimi (`content/packs/<lang>/`)

| Dosya | Seviye | İçerik |
|---|---|---|
| `meta.json` | **Paket** | `format`, `lang`, `packVersion`, `coreVersion`, `status`, `source` (adı, lisansı, lisans durumu, atıf) → çalışma anındaki `LanguagePack` alanları. Ayrıca `sources`: satırların başvurduğu kaynak kimlikleri (ad, lisans, lisans durumu, yöntem `human` / `ai-assisted` / `licensed-dataset` / `fixture`, araç, URL) — yalnızca yazım tarafında, uygulamaya girmez |
| `senses.csv` | **Satır** | `senseId, wordId, word, partOfSpeech, example, meaning, exampleTranslation, source, status, reviewer, notes`. `word` / `partOfSpeech` / `example` İngilizce çekirdeğin salt okunur kopyasıdır (çevirmen bağlamı + sapma denetimi). `source` → `meta.sources` anahtarı; `status` draft / reviewed / verified; reviewed ve verified satırda `reviewer` zorunlu. Kaynağın yöntemi `unknown` ise satır (veya paket) reviewed/verified olamaz (`UNKNOWN_ORIGIN`) |

Çalışma anındaki paket yalnızca `senseId / meaning / exampleTranslation` taşır
(`buildLanguagePack`); satır kaynağı ve inceleme durumu denetimde kullanılır, bundle'a girmez.
Paket durumu en düşük satır durumunu aşamaz (`STATUS_RANK`). Phase 3B.0'dan beri paket durumu
`prototype` da olabilir (Türkçe paket: mevcut kullanıcılar için sunulur, `draft` gibi sıralanır,
yayına hazır sayılmaz) ve kaynak yöntemi `unknown` olabilir (kökeni belgelenmemiş satırlar).
Türkçe paket artık `content/packs/tr/` altında yazılır; `vocab:generate` ondan üretir.

### 8.2 Kalite hattı

- `npm run pack:template -- <lang> --write` — 1.000 çekirdek anlamla boş şablon (var olan
  dosyanın üzerine yazmaz; dosyalardan biri bile varsa hiçbir şey yazmadan reddeder).
  `--write` olmadan yalnızca planı yazdırır. Şablon, `source` ve editör lisansı
  doldurulana kadar bilerek `SOURCE_META` / `REGISTRY` hatası verir.
- `npm run pack:validate -- content/packs/<lang>` — kimlik (eksik/tekrar/uyumsuz), çekirdek
  sapması ve sürümü, boş çeviri, Unicode/görünmez karakter, uzunluk (registry sınırları + kart
  sığması uyarısı), yanlış dil sezgileri, kelime türü biçimi, örnek ↔ anlam uyumu, dil bazlı
  çakışmalar, Quiz oynanabilirliği (`isPlayableQuestion`) ve Word Match havuzu, kaynak/lisans
  metadata bütünlüğü, kapsam; sonunda registry'nin kendi `validatePack`'i. Hata varsa exit 1.
  Testi: `npm run test:content` (CI'da "Content pack pipeline tests" adımı).
  - Ciddiyet duruma bağlıdır: boş anlam `draft`/`fixture`'da uyarı, `reviewed`/`verified`'da
    hata; `META` (bozuk `meta.json`) ve `CSV_FORMAT` (başlık/sütun) her zaman hata.
  - Çakışma ve Quiz/Word Match denetimleri uygulamayla **aynı** eşlemeyi kullanır
    (`registry.ts` → `wordsFromPack`). Word Match uyarı eşiği seviye başına 5 karşılıklı
    çakışmasız anlam (açgözlü alt sınır; zincirli çakışmada fazla uyarabilir).
  - `WRONG_LANG` / `POS_SHAPE` küçük sezgilerdir: Türkçe sızıntısını ve yanlış dilde
    yapıştırmayı yakalar, **yanlış çeviriyi yakalamaz**. Anlam İngilizce kelimeyle aynıysa
    `UNTRANSLATED?` uyarısı verir.
- **Otomatik şema doğrulaması çeviri kalitesini garanti etmez.** Doğal, günlük, pedagojik
  olarak tutarlı çeviri için her dil bağımsız bir insan dil incelemesinden geçer (`reviewed`).
- Hattın kendisi mühendislik fixture'ından mekanik olarak türetilmiş bir örnekle doğrulandı:
  `content/packs/_fixture-sample/de/` (durum `fixture`, kapsam 36/1000) — **dil paketi değildir**.

### 8.3 Adımlar (her dil ayrı görev)

1. **Kaynak ve lisans:** satır kaynakları `meta.sources`'ta; AI destekli üretimde araç, hesap
   türü ve koşulları kaydedilir. Örnek **çevirileri**, İngilizce örnek cümlelerin lisansı
   temizlenene kadar bekler (her dilin örnek çevirisi o cümleden türer).
2. **Üretim:** şablondan; eksik örnek çevirisi boş bırakılır — uydurulmaz, başka dilden
   doldurulmaz.
3. **Doğrulama:** `pack:validate` hatasız; uyarılar (çakışma, uzunluk, biçim) incelenir.
4. **Durum:** `draft` → `reviewed` (bağımsız dil incelemesi) → `verified` (inceleme + lisans).
   Kullanıcıya yalnızca `isReleaseReady` paket sunulur.
5. **Kayıt:** `pack:generate` (3B.2'de eklendi) `src/content/packs/<lang>.generated.ts` üretir.
   `draft` paket bu modülle yalnızca testte/lab'da kaydedilir; `resetRegistry()`'deki yerleşik
   paketlere ancak paket yayına hazır olduğunda eklenir (bugün hiçbiri). Fixture o dil için
   yalnızca testte kalır.
6. **Testler:** `language-test`'e paketin `validatePack` sonucu, kapsamı ve Quiz/Word Match
   tekliği; `validate:release-content` çıktısı.
7. **Arayüz dili** ayrıca bir tablo (`STRING_TABLES.<lang>`) gerektirir — 3C'nin işi.

### 8.4 Anlam değişikliği ve ilerleme

İlerleme İngilizce kelime id'sine bağlıdır (`wordProgress[wordId]`, `senseId = s<id>`).
- Yazım, ton, doğal ifade düzeltmesi → **aynı** `senseId`; ilerleme geçerli kalır.
- Bir kelimenin **anlamı esaslı değişiyorsa** (başka bir sense: "bank" = banka → kıyı) eski id
  **emekliye ayrılır**: çekirdekte kalır, yeni derslere ve havuzlara girmez, eski ilerleme kaydı
  silinmez ama yeni anlama taşınmaz. Yeni anlam **yeni id** alır. Çekirdek sürümü artar; o
  sense'in tüm dillerdeki örnek çevirileri yeniden incelenir.
- Id'ler hiçbir zaman yeniden numaralanmaz veya başka anlama verilmez. Phase 3B.0'dan beri bu
  kural makine tarafından tutulur: `content/core/id-ledger.csv` her id'nin durumunu
  (`active` / `reserved` / `retired`) kaydeder, emekli id'ler (bugün 164, 460) yeniden
  kullanılamaz, yeni id = en yüksek id + 1, üst sınır 99.999 (`API_ID_OFFSET` = 100.000'in
  altında). Ayrıntı: `docs/vocabulary-pipeline.md` §4.

### 8.5 Quiz güvenliği (Phase 3A)

`generateQuiz` küçük havuzda 4'ten az seçenek döndürebilir (motor davranışı, `quiz-test` Q6).
Kullanıcıya yalnızca **oynanabilir** soru gösterilir (`isPlayableQuestion`: tam 4 seçenek,
normalize edilmiş hâliyle hepsi farklı, tek doğru, doğru seçenek kelimenin kendisi).
Oynanamayan soru oturumdan çıkarılır (XP ve ilerleme getirmez); yanlış cevaptan sonraki
yeniden sorma yeni seçenekler oynanamazsa orijinal soruyu tekrarlar (Policy A değişmedi);
hiç soru kalmazsa açıklayıcı boş durum + Ana Sayfa düğmesi gösterilir. Türkçe 1.000 kelimede
iki yönde de 2.000/2.000 soru oynanabilir (`quiz-test` PL1).

### 8.6 Phase 3B.0 — kelime motoru (özet)

- İngilizce çekirdek (`content/core/senses.csv`) ve dil paketleri (`content/packs/<lang>/`)
  ayrı; her alanın tek düzenlenebilir kaynağı var; `src/data/vocabulary.ts` üretilir ve
  `Word[]` adaptörü değişmedi.
- Yeni kelimeler önce `content/staging/<batchId>/`'ye girer; uygulamaya ancak tüm satırlar
  insan tarafından `reviewed` olduğunda ve her aktif paket yeni `coreVersion` için hazır
  olduğunda `promoteBatch` ile geçer. Henüz aktif paketi olmayan dil (ör. `es`) batch içinde
  kendi `draft` meta'sıyla tutulabilir.
- 50 kelimelik pilot (`content/staging/pilot-001/`; başta tr + es, bugün tr, es, pt-BR, fr, de)
  staging'de; aktif havuzda değil.

## 9. Açık konular

- Türkçe içeriğin ve NGSL çekirdeğinin lisansı doğrulanmadı — **yayın blokeri**.
- `quizGenerator`'ın varsayılan seviye havuzu (`getWordsByLevel`) Türkçedir; dil koruması
  başka dilden yanlış seçenek gelmesini engeller ama çağıranların dil havuzunu geçmesi
  gerekir.
- Pasif ekranlar (Sentence Builder, Zorlu Kelimeler, Keşfet, Word Hunt) Phase 2'de
  dillendirilmedi.
