# Dil Mimarisi — Phase 2 (uygulanan)

**Durum:** Phase 2'de **altyapı** uygulandı (dal `feat/wordswipe-global-phase2`, başlangıç
`6de339e`). Uygulamada sunulan tek anlam dili hâlâ **Türkçe** ve o da **yayına hazır değil**
(lisans doğrulanmadı). İspanyolca, Brezilya Portekizcesi, Fransızca ve Almanca için yalnızca
**test fixture'ları** var; kullanıcıya açılmazlar. Gerçek çeviriler Phase 3'ün işidir (§ 8).

Üç ayrı dil kavramı vardır ve birbirine bağlanmaz:

| Kavram | Örnek | Kod | Bugün |
|---|---|---|---|
| **Arayüz dili** (UI) | Düğme metinleri | `state.uiLang`, `t()` | `tr`, `en`; varsayılan = cihaz dili, yoksa İngilizce |
| **Anlam dili** (meaning) | "house" → "ev" / "casa" | `state.meaningLang`, paket | `tr` (prototip); `es`/`pt-BR`/`fr`/`de` yalnızca fixture |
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
| `prototype` | Mevcut Türkçe içerik — kullanılıyor, doğrulanmadı | Evet (yalnızca TR) |
| `draft` / `reviewed` | Phase 3 çeviri ara aşamaları | Hayır |
| `verified` | Dil incelemesi + lisans tamam | Evet |

- **`releaseReady`** = paket `verified` + paket lisansı doğrulanmış + çekirdek lisansı
  doğrulanmış + kapsam %100. Bugün hiçbir dil `releaseReady` değil; Türkçe dahil.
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
  dilinin havuzundan çözülür. Dili artık sunulmayan ders güvenle atılır; ilerleme İngilizce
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

**Paket biçimi:** `LanguagePack` `format: 1` (yukarıda). Bir paket, `src/content/packs/<lang>.ts`
içinde tek bir `export const <LANG>_PACK: LanguagePack` olarak durur; çeviriler tercihen bir
CSV'den (`content/packs/<lang>.csv`: `senseId,meaning,exampleTranslation`) üretilir — Türkçe
içerikle aynı "CSV → üretilmiş TS" yolu.

**Adımlar:**
1. **Kaynak ve lisans:** her dil için kaynak ve lisans belirlenir, `source` alanına yazılır.
   Lisans doğrulanmadan paket `verified` olamaz. Çekirdek (NGSL) lisansı da doğrulanmalı.
2. **Çeviri:** 1.000 anlamın karşılıkları ve mümkünse örnek cümle çevirileri. Eksik örnek
   çevirisi boş bırakılır — uydurulmaz, başka dilden doldurulmaz.
3. **Doğrulama:** `validatePack` hatasız; dile özel çakışma raporu (aynı anlama düşen
   kelimeler) incelenir; en uzun anlamlar uzun metin ekranlarında kontrol edilir.
4. **Durum ilerlemesi:** `draft` → `reviewed` (dil incelemesi) → `verified` (inceleme +
   lisans). Yalnızca `verified` sunulur.
5. **Kayıt:** paket `resetRegistry()` içindeki yerleşik paketlere eklenir; test fixture'ı o
   dil için emekliye ayrılır veya yalnızca testte kalır.
6. **Testler:** `language-test`'e paketin `validatePack` sonucu, kapsamı ve Quiz/Word Match
   tekliği eklenir; `listMeaningLanguages()` ile `releaseReady` durumu doğrulanır.
7. **Ayar:** yeni dil Ayarlar'daki anlam dili listesinde kendiliğinden görünür (sunulan
   paketler). Arayüz dili ayrıca bir tablo (`STRING_TABLES.<lang>`) gerektirir; o, anlam
   paketinden bağımsız bir iştir.

## 9. Açık konular

- Türkçe içeriğin ve NGSL çekirdeğinin lisansı doğrulanmadı — **yayın blokeri**.
- `quizGenerator`'ın varsayılan seviye havuzu (`getWordsByLevel`) Türkçedir; dil koruması
  başka dilden yanlış seçenek gelmesini engeller ama çağıranların dil havuzunu geçmesi
  gerekir.
- Pasif ekranlar (Sentence Builder, Zorlu Kelimeler, Keşfet, Word Hunt) Phase 2'de
  dillendirilmedi.
