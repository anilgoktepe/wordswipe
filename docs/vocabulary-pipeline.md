# Kelime Motoru ve İçerik Hattı (Phase 3B.0 + 3B.1)

**Tarih:** 2026-12-17 (3B.1 güncellemesi aynı gün) · **İçerik standartları:** [`content-standards.md`](content-standards.md) · **Dal:** `feat/wordswipe-global-phase3` (draft PR #25)
**Kapsam:** 1.000 → ~3.000 → 5.000 → 10.000+ kelimeye ölçeklenen, çok dilli içerik hattının
**altyapısı**. Bu aşamada toplu kelime veya toplu dil paketi üretilmedi; yalnızca 50 kelimelik
bir pilot `staging` alanında duruyor ve uygulamaya girmiyor.

Hat, klasik ETL'in içerik sürümüne göre uyarlanmış hâlidir:
**Extract → Transform → Validate → Review → Load.** AI kelime **seçmez** (seçim kaynak
listelerinden, açıklanabilir kurallarla yapılır); AI yalnızca Transform'da, kayıtlı ve geri
izlenebilir bir zenginleştirme aracı olarak kullanılır. Çalışma zamanında AI veya sözlük API'si
yoktur.

---

## 1. Dosya düzeni — her alan için tek düzenlenebilir kaynak

| Dosya | İçerik | Düzenlenir mi |
|---|---|---|
| `content/core/core.json` | `coreVersion` (aktif snapshot) | Yalnızca promotion ile |
| `content/core/senses.csv` | İngilizce çekirdek: `id, lemma, pos, gloss, example, level, cefr, cefrBasis, topic, tags, sourceId, sourceRank, exampleOrigin, levelOrigin` | Evet |
| `content/core/id-ledger.csv` | Her yerleşik id'nin durumu: `active` / `reserved` / `retired` + batch + not | Yalnızca script'lerle |
| `content/packs/<lang>/meta.json` | Paket sürümü, durumu, satır kaynakları (`sources`: yöntem, araç, lisans) | Evet |
| `content/packs/<lang>/senses.csv` | Anlam + örnek çevirisi; İngilizce sütunlar **salt okunur kopya** | Evet (yalnızca çeviri sütunları) |
| `content/packs/<lang>/changes.csv` | Paket değişiklik kaydı (3B.2.1): `packVersion,senseId,field,old,new,reason,method`; yalnızca ekleme. `tr` için yalnızca `senseId=meta` kayıtları (TR satır geçmişi `content/core/changes/`'te) | Yalnızca sonuna ekleme |
| `content/sources/sources.json` | Dış kaynak kaydı (sha256, lisans, kullanım) | Evet (hash değişikliği bilinçli) |
| `content/staging/<batchId>/` | Henüz aktif olmayan yeni anlamlar | Evet |
| `src/data/vocabulary.ts` (VOCABULARY DATA bloğu), `src/content/coreMeta.generated.ts`, `src/data/attributions.generated.ts` | **Üretilir** | **Hayır** |

Uygulamanın gördüğü `Word[]` adaptörü değişmedi: `npm run vocab:generate -- --write`
`content/core` + `content/packs/tr`'den `vocabulary.ts`'i üretir. Geçiş kayıpsızdır:
geçişten sonra çıktı eski CSV'den üretilenle byte byte aynıydı (`fcf0f56`). `content/vocabulary.csv`
kaldırıldı; `merge:candidates` ve `export:vocab` artık hata verip staging akışına yönlendiriyor.
Veritabanı / ORM yok.

## 2. Kaynak kaydı (`content/sources/sources.json`)

| id | Kaynak | Lisans | `use` | Depoda | Uygulamada atıf |
|---|---|---|---|---|---|
| `ngsl-1.2` | NGSL 1.2, `NGSL_1.2_stats.csv` (2.809 lemma) | CC BY-SA 4.0 | `selection` | Evet | Evet |
| `ngsl-gr-1.0` | NGSL-GR 1.0 rank listesi (50 ek + 5.000) | CC BY-SA 4.0 | `reference-only` | Evet | Hayır (henüz içerikte yok) |
| `cefrj-1.6` | CEFR-J Wordlist 1.6 (7.801 madde, A1–B2) | Koşullar çelişkili (bkz. `content-sources-and-licences.md`) | `reference-only` | **Hayır** — yalnızca gitignore'daki `content/sources/cache/` | Hayır |
| `oewn-2026` | Open English WordNet 2026 (`english-wordnet-2026.xml.gz`, sha256 `4be64823…`) | CC BY 4.0 | `reference-only` — yalnızca benzerlik karşılaştırması | **Hayır** — gitignore'daki `content/sources/cache/` | Hayır (içerik alınmıyor) |

- `npm run sources:verify` (CI'da): depodaki her dosyanın sha256'sı ve boyutu kayıtla
  eşleşmezse **exit 1**. Değişen hash sessizce kabul edilmez; kaydı bilerek güncellemek gerekir.
- `npm run sources:fetch -- <id>`: yalnızca önbellek kaynaklarını indirir ve hash'i doğrular.
- `npm run sources:attributions`: `shippedInApp: true` kaynaklardan
  `src/data/attributions.generated.ts`'i üretir → Ayarlar → **Kaynaklar ve Lisanslar**.
- Yalnızca `use: selection` olan kaynak bir çekirdek anlamın kaynağı olabilir. NGSL-GR'yi
  seçime açmak lisans incelemesinden sonra tek alanlık bir değişikliktir.

## 3. Extract — aday motoru (`scripts/lib/vocabEngine.ts`)

`npm run select:candidates [-- --limit N --csv|--json --out <yol>]`

- **Katmanlar:** 1) NGSL 1.2, SFI sırasıyla; 2) NGSL-GR'nin NGSL'de olmayan sıralı satırları;
  3) NGSL-GR ek listesi (günler, aylar, sayılar). **Farklı kaynakların frekansları
  karşılaştırılmaz**; yalnızca kaynak içi sıra kullanılır.
- **Normalizasyon:** NFC, kırpma, küçük harf anahtar; `Monday` gibi özel yazımlar ve `café`
  gibi aksanlar görüntü biçiminde korunur, tekrar kontrolü ASCII'ye katlanmış anahtarla yapılır.
- **Sınıflar** (her adayda tek ve açıklanabilir bir neden kodu):
  - `flashcard-ready`
  - `context-candidate`: işlev kelimeleri, zamirler, belirleyiciler, edatlar, bağlaçlar,
    yardımcı fiiller, modallar, ünlemler, sayılar, gün/ay adları. **Kalıcı olarak dışlanmaz**;
    cümle/bağlam içinde öğretilmeye adaydır.
  - `excluded`: `IN_CORE`, `INFLECTION` (çekirdekte veya daha üst sırada tabanı olan gerçek
    çekim), `NON_WORD`, `ABBREVIATION`.
- **Eski kurala göre değişenler:** "3 harften kısa kelimeyi at" kuralı kaldırıldı; STOP_WORDS
  listesindeki kapalı sınıf kelimeler artık bağlam adayıdır; `well`, `now`, `also`, `only`,
  `here`, `there`, `then` gibi zarflar flashcard'a hazırdır.
- **İşaretler (dışlamaz):** `review:derivation` (ör. `slowly` ← `slow`), `review:other-pos`,
  `review:source-casing`. Sahte eşleşmeler testle korunur: `card` ≠ `car`+`d`,
  `seed` ≠ `see`+`d`, `news` ≠ `new`+`s`.
- **CEFR-J:** önbellekte varsa `cefrRef` olarak **yalnızca referans** eklenir; sıralamayı veya
  uygunluğu **etkilemez**. Akademik doğrulama iddiası yoktur; çekirdekteki `cefrBasis` bugün
  1.000 satırın tamamında `ai-estimate`.
- **Temalar:** her adayda ve çekirdek satırında `tags` alanı (`;` ile çoklu kategori). Kopya
  satır yok; kategori ekranı yok.

### 3.000 hedefi için gerçek sayılar (2026-12-17)

| Katman | Toplam | Hazır | Bağlam adayı | Dışlanan |
|---|---|---|---|---|
| 1 NGSL 1.2 | 2.809 | 1.882 | 146 | 781 |
| 2 NGSL-GR (NGSL dışı) | 2.192 | 2.108 | 9 | 75 |
| 3 NGSL-GR ek liste | 50 | 0 | 50 | 0 |

- **Bugün staging'e alınabilir:** yalnızca NGSL (tek `selection` kaynağı) → **1.882**.
  Çekirdekle birlikte **2.882**, yani 3.000'e **118 eksik**. NGSL-GR lisans incelemesinden
  sonra seçime açılırsa 2.108 aday daha eklenir.
- Dolgu kelime yok: eksik, uydurma kelimeyle kapatılmaz.
- Açık temizlik: hazır listede hassas kelimeler var (ör. `sex`, `ass`); pilot seçimi bunları
  bir engel listesiyle dışarıda bıraktı, motorun kendisinde henüz hassas-kelime filtresi yok.
  `review:derivation` gürültülü (506).

## 4. Stabil ID'ler (`scripts/lib/idLedger.ts`)

- Mevcut 1.000 id **değişmedi**; yeniden numaralandırma veya toplu anlam bölme yapılmadı.
- `senseId = 's' + id`. Bir lemmanın ikinci anlamı kendi yeni id'sini alır. Aynı
  lemma + tür + anlam tekrarına izin yoktur (`DUPLICATE_SENSE`).
- Yeni id = defterdeki **en yüksek id + 1**. Emekli id'ler (164, 460) ve rezerve id'ler
  asla yeniden kullanılmaz. Id, frekans sırasından veya kelime metninden türetilmez.
- Aynı batch ve aday anahtarıyla tekrar çalıştırma aynı id'leri verir (idempotent).
- **Aralıklar:** yerleşik `1..99_999` (`BUILTIN_ID_MAX`) · API kelimeleri `100_000+`
  (`API_ID_OFFSET`) · kullanıcı kelimeleri `Date.now()` (~1,8·10¹²). 99.999'a ulaşınca hata.
- İkinci anlam (3B.1'de çözüldü): `validateCore` aynı lemmanın ikinci anlamına **yalnızca iki
  anlamın da boş olmayan ve birbirinden farklı gloss'u varsa** izin verir; aynı lemma + aynı
  anlam yine hata. `validate:vocab` ikinci anlamları bilgi satırı olarak raporlar. Quiz ve
  Word Match aynı İngilizce kelimenin iki anlamını aynı soruya/tura koymaz (`test:engine` V8,
  200 tohum). Staging aynı lemma + **aynı tür** için hâlâ daha katıdır (`ACTIVE_OVERLAP`);
  gevşetmek ayrı karar. İlk 3k'da gereksiz çok anlamdan kaçınılır (standartlar §1).

## 5. Transform + Review — staging (`content/staging/<batchId>/`)

```
npm run staging:new -- <batchId> --from-candidates N     # ya da --lemmas a,b,c:verb
# içerik doldurulur (AI zenginleştirme veya insan)
npm run staging:validate -- <batchId>
```

| Dosya | Ne |
|---|---|
| `batch.json` | `batchId`, `coreVersion`, `createdAt`, `tool`, `model`, `reviewStatus`, kaynak sha256'ları, satır başına `state` + `contentHash` |
| `core.csv` | Çekirdek sütunları + `candidateKey` |
| `<lang>.csv` | Paket satır biçimi (aktif paketi olan diller) |
| `<lang>.meta.json` + `<lang>.csv` | Henüz aktif paketi olmayan dil (ör. `es`): yalnızca `draft`, aktif paketi gölgeleyemez |

- Satır durumları `pending → generated → reviewed`, ayrıca **`rejected`** (3B.1).
  **`reviewed` yalnızca insan incelemesi içindir.** AI incelemesi batch klasöründe ayrı bir dosya olarak kaydedilir; satırı
  `reviewed` yapmaz, `reviewer` alanına isim yazılmaz.
- Satır başına yeniden üretim: `npm run staging:reset -- <batch> <senseId>` yalnızca o satırı
  `pending`'e çeker (aynı id; içerik dosyaları silinmez). Tamamlanmış satırlar hiçbir script
  tarafından kendiliğinden yeniden üretilmez.
- Ret: `npm run staging:reject -- <batch> <senseId>`. Reddedilen satırın id'si batch'e rezerve
  kalır, **başka kelimeye verilmez** ve promotion'da `retired` olur (`test:engine` R1–R3).
- Çekirdek sürümü artınca: `npm run staging:rebase -- <batch>` batch'i güncel çekirdeğe karşı
  doğrular, `coreVersion`'ı taşır ve `coreHistory`'ye ekler; hash'i tutmayan `reviewed` satır
  `generated`'e döner (R4). pilot-001 bu yolla `1 → 2` taşındı.
- İnsan inceleme listesi: `npm run review:sheet -- <batch>` → `content/review/<batch>.{md,csv}`
  (id başına içerik + son AI incelemesinin ipuçları + boş karar/inceleyici/not alanları).
  Liste hiçbir satır durumunu değiştirmez.
- **İnsan imzası (3B.2):** `npm run staging:review -- <batch> <senseId> --reviewer "<ad>"`
  yalnızca `generated` ve hatasız bir satırı `reviewed` yapar; `reviewer`, `reviewedAt` (ISO) ve
  o anki `contentHash` yazılır. AI/model adları (Claude, Sonnet, Opus, GPT, ChatGPT, Gemini, AI
  …, Copilot, Llama, Mistral, DeepSeek, Qwen, LLM, Assistant; benzer harfli yazımlar dahil) ve
  boş ad reddedilir, `batch.json` değişmeden kalır. Ad bir beyandır; denetim izi git
  yazarlığıdır (bkz. `docs/content-standards.md`). İmzasız `reviewed` satır
  `REVIEW_UNSIGNED`; rebase değişmeyen satırların imzasını korur, değişenleri `generated`'e
  döndürür.
- `staging:validate` kontrolleri: şema, id'nin defterde bu batch için rezerve olması, aktif
  çekirdekle çakışma, tekrar anlam, boş içerik, örnek cümlenin lemmayı içermesi, paket
  hattının tüm kontrolleri (staged çekirdeğe karşı), kaynak hash'inin değişmemesi
  (`SOURCE_CHANGED`), incelenmiş satırın sonradan değişmesi (`CHANGED_AFTER_REVIEW`).
- Staged anlamlar **aktif çekirdekte, `vocabulary.ts`'te ve uygulamada yoktur**
  (`test:engine` T5/T6).

## 6. Load — sürümleme (`scripts/lib/versioning.ts`)

- **Aktif snapshot:** `content/core` + aktif paketler, `coreVersion` ile.
  **Hazırlanan snapshot:** staging batch'leri.
- `promoteBatch`: yalnızca ekleme yapar (mevcut satırlar byte byte aynı kalır), `coreVersion`'ı
  artırır, defterde `reserved → active`; `rejected` satırlar `retired` olur. Ön koşullar:
  tüm satırlar `reviewed` veya `rejected`; **doğrulama sonucu batch'in gerçek içerik
  parmak izine bağlı** (batch.json, staged çekirdek, paket satırları, staged meta) —
  doğrulamadan sonra değişen batch `STALE_VALIDATION` ile reddedilir; **zorunlu her paket**
  tüm yeni anlamları kapsıyor (`PACK_MISSING`), paket sürümü artmış (`PACK_VERSION`), aynı dil
  iki kez yok (`PACK_DUPLICATE`). **Paketler hazır olmadan aktif snapshot değişmez.**
- `coreDelta`: eklenen / değişen (→ yeniden inceleme listesi) / emekli edilen.
- **Geri alma politikası (defterle hizalandı, 3B.1):** defter yalnızca ileri gider.
  - Promotion henüz base dala (main) girmediyse: yerel git revert serbest (defter base'e göre
    hiç değişmemiş sayılır).
  - Base'e girdiyse: **yalnızca `rollbackBatch`**. Satırlar çekirdekten çıkar, `coreVersion`
    artar, id'ler `active → retired` (`rollback:<batch>` notu), paketlerden düşülecek anlamlar
    listelenir; id'ler asla yeniden kullanılmaz. Base'e girmiş bir promotion'ı git revert ile
    geri almak `ledger:check`'te `active → reserved` geçişi olarak **reddedilir** (V6).
- **Çekirdek düzeltmeleri** (mevcut satırlarda içerik değişikliği): `coreVersion` artar, her
  alan değişikliği `content/core/changes/<coreVersion>.csv`'ye
  (`coreVersion,senseId,file,field,old,new,reason,method`) yazılır; `test:core` C6 kayıttaki
  son değerin dosyayla aynı olduğunu doğrular. **Tamlık** `ledger:check`'te: çekirdek ve TR
  dosyaları base'deki (çekirdeği yoksa sabitlenmiş baseline'daki) hâliyle karşılaştırılır;
  `id`/`lemma` ve `senseId`/`wordId`/`word` değişemez, diğer her farklı alan için
  `oldVersion+1 … newVersion` kayıtlarında eski → yeni zinciri olmalı ve sürüm artmış olmalı
  (`checkContentHistory`, `test:core` C7/L11). 3B.1'de kayıtsız değişiklik ve lemma takası
  gerçek veride denendi: ikisi de exit 1.
- **Dil paketlerinin geçmişi (3B.2.1, `scripts/lib/packHistory.ts`):** `ledger:check` aynı
  karşılaştırma commit'ine karşı `content/packs/` altındaki **her gerçek paketi** denetler
  (`_` ile başlayan klasörler fixture/örnektir, denetlenmez; `tr` satırları yukarıdaki çekirdek
  kaydıyla, `tr/meta.json` buradaki kayıtla denetlenir). Dil başına kod yok: yeni bir dil klasörü
  otomatik kapsanır. Dil adına benzemeyen veya symlink olan klasör exit 1'dir, atlanmaz.
  - **Karşılaştırma commit'i (paket başına):** paketi içeren ilk commit — `<git-ref>`, sonra
    `content/core/pack-history-baseline.json`'daki **paket geçmişi baseline'ı** (şu an
    `168b522`, es-draft.0), sonra ledger baseline'ı. Paket baseline'ı HEAD'in atasıdır; taban bir
    baseline sabitlemişse yalnızca **tabanda zaten bulunan** bir commit'e ileri gider (bir PR
    kendi kayıtsız değişikliğini sabitleyemez). İlk sabitleme incelemeyle güvenilir.
    Bunların hiçbirinde yoksa (3B.2.2): HEAD geçmişinde `content/packs/<lang>/meta.json`'ı
    **ekleyen en eski commit** — yani yeni bir paket commit'lendiği andan itibaren kendi giriş
    commit'ine karşı denetlenir; baseline'lar değişmeden yeni paket "first record" olarak
    kalamaz. Giriş commit'inin kendi kaydı da ilk kayıt kuralına tabidir (yalnızca giriş
    `packVersion`'ı; geriye tarihlenmiş kayıt exit 1); merge commit'inin kendisiyle eklenen paket
    de bulunur (`git log -m`); commit'lenmiş ama girişi bulunamayan paket exit 1.
  - **İlk kayıt:** paket henüz hiçbir commit'te yoksa (commit'lenmemiş yeni klasör) geçmiş
    yoktur; "first record" notu basılır. Kayıt varsa hepsi güncel `packVersion`'ı taşır
    (geriye dönük kayıt yok).
  - **Sonraki değişiklik:** satırlar `senseId` ile eşleşir (sıra içerik değildir; sıra kuralı
    `ROW_ORDER`). `senseId`/`wordId`/`word` değişemez; `partOfSpeech`/`example` çekirdeğin
    kopyasıdır ve çekirdek kaydını izler. `meaning`, `exampleTranslation`, `source`, `status`,
    `reviewer`, `notes` ve `meta.json`'daki `status`, `source.*`, `sources.<id>.*`
    (kayıtta `senseId=meta`) için karşılaştırmadan sonra eklenen kayıtlarda eski → yeni zinciri
    gerekir. Yeni anlam ve yeni kaynak girdisi eklemedir; var olan kaynağa eklenen anahtar
    değişikliktir (eski değer boş). Silinen anlam exit 1'dir (sil-yeniden-ekle aklama olurdu).
    Kaynak id'si `[A-Za-z0-9-]`, anahtar düz ad olmalı.
  - **Kayıt yalnızca eklenir:** karşılaştırma commit'indeki kayıtlar bugünkü kaydın önekidir.
    Yeni kayıtlar karşılaştırılan sürümden yeni bir `packVersion` taşır (geriye tarihleme
    yok). Sürüm `<ad>.<sayı>` biçimindedir ve **sayısal** karşılaştırılır (3B.2.2: `.10`,
    `.9`'dan sonradır; aynı veya küçük sayı, kendinden önceki kayıttan küçük sayı ve sayısız
    sürüm exit 1). Sınır, şimdiye dek kullanılan **en yüksek** sürümdür (eski `packVersion` veya
    eski kayıtlardan biri) ve başka hiçbir şey değişmese de `packVersion` geri gidemez, `reason` ve `method` (kim/ne karar verdi) boş olamaz, değişiklik varsa
    `meta.packVersion` son kaydın sürümüne taşınır. Silinen gerçek paket exit 1.
  - **CI:** taban (`main`) paket içermediği için `es` ve `tr` paket baseline'ına (`168b522`),
    `pt-BR`, `fr` ve `de` ise giriş commit'lerine (`033374a`, `7f7e02c`, `aa33904`) karşı denetlenir; `ledger:check -- origin/main`
    üzerinde kayıtsız `es` ve kayıtsız `pt-BR` denemesi exit 1.
    Squash merge sonrası `168b522` `main`'in atası olmaz → merge sonrası ledger baseline'ıyla
    birlikte paket baseline'ı da `main`'deki bir commit'e yeniden sabitlenmeli.
  - **Errata:** kayıt metni hatalı çıkarsa kayıt yeniden yazılmaz; düzeltme
    `content/core/changes/ERRATA.md`'ye yazılır (ilk girdi: s57).
- Promotion bu aşamada da **gerçek veride çalıştırılmadı**; yalnızca fixture testleri var.

## 7. Kalite kapıları

| Komut | Ne kanıtlar | Ne kanıtlamaz |
|---|---|---|
| `test:core` | Geçişin kayıpsızlığı, üretilen dosyaların senkronu, defter kuralları | İçeriğin doğruluğu |
| `test:engine` | Sınıflandırma kuralları, id ayırma, staging hata kodları, promotion | Seçilen kelimelerin pedagojik değeri |
| `test:content` / `pack:validate` | Paket şeması, kaynak/statü kuralları, çakışma, oynanabilirlik | Çevirinin doğruluğu |
| `test:release-gate` | Üretim kapısının karar matrisi | Lisansın hukuken temiz olduğu |
| `sources:verify` | Kaynak dosyaların kayıtlı byte'lar olduğu | Kaynağın lisansı |
| `staging:validate` (CI) | Commit'lenmiş her batch'in şema/defter/paket kurallarına uyduğu | Dil kalitesi |
| `ledger:check [-- <base>]` (CI) | Defterin **sabitlenmiş değişmez baseline'a** (`content/core/ledger-baseline.json` → `9ca85df`, defter sha256'sı) ve base'e göre yalnızca eklendiği: id kaybolmaz, durum yalnızca ileri gider (`reserved → active → retired`), batch değişmez. Base'de defter yoksa **sessizce atlamaz**, baseline'a karşı denetler; baseline commit'i erişilemezse, hash tutmazsa veya **HEAD'in atası değilse** exit 1 (sığ checkout karar veremezse de exit 1; CI tam geçmiş çeker). Ardından çekirdek/TR içerik geçmişi: kayıtsız alan değişikliği veya kelime takası exit 1 | Id'nin doğru kelimeye verildiği |
| `content:similarity` (yerel) | Gloss/örneklerin OEWN 2026 tanım ve örnekleriyle ortak kelime dizisi; iç tekrarlar | **Özgünlüğü kanıtlamaz**: ticari öğrenci sözlükleri derlemde yok; bayrak ihlal kanıtı değil. Derlem yoksa exit 2 ("NOT RUN") |
| `review:sheet` | İnsan incelemesi için id bazlı liste | Hiçbir şeyi onaylamaz |
| `pack:batch -- split\|apply\|fix\|sheet <lang> …` (3B.2.4) | Dilden bağımsız parti aracı: paketi 200'lük girdi dosyalarına böler; parti çıktısını kanonik sırada, NFC ve dil tipografisiyle (fr'de `? ! ; :` öncesi U+202F) uygular, boş değeri, çekirdekte olmayan, tekrarlanan veya sırası tutmayan satırı reddeder (hata varsa `senses.csv`'ye dokunmaz); inceleme düzeltmelerini (`senseId, meaning\|example, değer, not`) kaynak id'siyle yazar; inceleme TSV'lerinden `content/review/<lang>-<packVersion>.{md,csv}` insan listesini (öncelik 1–5) üretir (`test:content` S1–S6) | Çevirinin doğruluğu; hiçbir satırı `reviewed` yapmaz, liste "No row has human review" der |
| `pack:generate -- content/packs/<lang> [--check]`, `pack:generate -- --all [--check]` (CI) | `src/content/packs/<lang>.generated.ts`'nin yazım dosyalarından deterministik üretildiği (başlıkta kaynak sha256'ları, core sırası, sabit anahtar sırası); `--check` (CI) sapmayı exit 1 ile yakalar. Hatası olan, çekirdek sürümü eski, eksik kapsamlı, `fixture` statülü veya klasörü `lang` ile uyuşmayan paketi reddeder ve hiçbir şey yazmaz | Çevirinin doğruluğu. Üretilen dosya uygulama kodundan **import edilmez** (`test:content` R4); taslak paket yalnızca `allowUnreleased` ile, lab'da kaydedilir. `--all` (3B.2.2) `content/packs/`'taki her gerçek klasörü bulur (`tr` yerleşik, `_` önekli fixture/örnek hariç); dil adına benzemeyen/symlink klasör, `meta.json`'sız klasör ve klasörü olmayan yetim `*.generated.ts` exit 1 |
| `pack:sort -- content/packs/<lang> [--check]` | Satırları `content/core/senses.csv` satır sırasına koyar; yalnızca sıra değişir (dosya serializer biçiminde olmalı, her `senseId`'nin her alanı karşılaştırılır; tekrar/bilinmeyen sense reddedilir) | Çevirinin doğruluğu |
| `ROW_ORDER` (`pack:validate`, `pack:generate`) | Gerçek paketin satırları kanonik çekirdek sırasında; `pack:template` yeni paketi bu sırada yazar (`CORE.senses` uygulama sırasıdır, kanonik değil). Muafiyet konuma bağlı (3B.2.2): yalnızca `packs` altında olmayan veya `_` önekli klasördeki `fixture` statülü paket muaftır; gerçek paket `meta.status`'u `fixture` yaparak kuraldan kaçamaz | — |
| `test:content` R4b (`scripts/lib/productionGraph.ts`) | `package.json` `main` → `index.js` → `App.js` → `src` gerçek import grafiğinde (tüm platform varyantları, `require`, `import()`) üretilmiş veya fixture paket yok; eski R4 yalnızca `src/`'yi tarıyordu | Grafik dışındaki (lab) girişler |
| `test:content` R3–R5 (`packEngineCheck`) | Her üretilmiş pakette gerçek `generateQuiz` (iki yön, her sense) ve Word Match `buildRound` (4/5/6 çift): 4 farklı seçenek, tek doğru, çakışan seçenek/çift yok | Öğretim kalitesi |

Şema kontrolü kalite kanıtı değildir. Dil kalitesi bağımsız inceleme ister; insan incelemesi
uydurulmaz.

## 8. Üretim kapısı (EAS)

`package.json` → `"eas-build-post-install": "node scripts/eas-release-gate.cjs"`.

- EAS dışında (yerel, GitHub CI) → atlanır. EAS tespiti `EAS_BUILD=true/1` (büyük-küçük harf
  duyarsız) **veya** `EAS_BUILD_ID` / `EAS_BUILD_PLATFORM` / `EAS_BUILD_RUNNER`'dan herhangi
  biri; şüphede kontrol yönüne düşer.
- Yalnızca `development` ve `preview` profilleri → atlanır.
- **`testflight` kapıya tabidir** (güvenlik incelemesi I1). Gerekçe: `eas.json`'da
  `testflight` → `extends: production`, `distribution: store`; aynı binary App Store
  incelemesine yükseltilebilir. **Sonuç:** içerik blokerleri çözülene kadar EAS'ta
  `testflight` build'i de başarısız olur. Bu geri alınabilir bir ürün kararıdır
  (`SKIP_PROFILES`'a geri eklemek tek satır); brief yalnızca dev/QA/preview'ın çalışmasını
  istiyordu.
- **Diğer her profil** (`production`, boş, bilinmeyen) → `validate-release-content`
  koşar; engel varsa, script başlatılamazsa veya sinyal alırsa **build başarısız** (fail-closed).
- **Kapsam dışı:** Xcode'dan yerel archive (EAS'sız) bu kapıdan geçmez; EAS hook'u yalnızca
  EAS build'lerinde çalışır.
- Bugün `production` ve `testflight` exit 1: NGSL lisansı `verified` değil, TR paketi `prototype`, TR paket
  lisansı doğrulanmadı. Gerçek production build veya deploy yapılmadı.

## 9. Ölçek benchmark'ı (`npm run bench:vocab`)

Sentetik veri, yalnızca bellekte (asla `content/` altına yazılmaz, içerik değildir). Node
v23.11'de ölçüldü; Hermes veya cihaz ölçümü değildir.

| Adım | 3k | 5k | 10k |
|---|---|---|---|
| CSV ayrıştırma (çekirdek + paket) | 16 ms | 24 ms | 52 ms |
| Aday normalizasyon/tekrar/sınıflandırma | 14 ms | 20 ms | 42 ms |
| Id ayırma (500) | 1,2 ms | 0,9 ms | 1,4 ms |
| `buildLanguagePack` | 0,4 ms | 0,4 ms | 0,8 ms |
| **`checkPack` (tam doğrulama)** | **5,9 s** | **16,4 s** | **65,5 s** (+61 MB) |
| `validatePack` (uygulama kurulumu) | 1,1 ms | 1,4 ms | 3,7 ms |
| `getVocabulary` soğuk yükleme | 0,9 ms | 1,1 ms | 2,3 ms |
| Quiz, 10 soruluk bir tur | 3,4 ms | 5,2 ms | 11 ms |
| Word Match, 5 kartlık bir tur | 0,8 ms | 0,8 ms | 1,4 ms |

Uygulama tarafı 10k'da da tek haneli milisaniyede. **Tek darboğaz** yapım zamanındaki
`checkPack`'in çakışma döngüsü (O(n²); `wordsConflict` her çift için iki kez normalizasyon
yapıyor). Önerilen düzeltme: `src/utils/quizGenerator.ts`'ten önceden hesaplanmış aday
biçimini dışa açmak (uygulama kodu → ayrı onay). 3.000 kelimede ~6 s kabul edilebilir;
5.000'den önce düzeltilmeli.

## 10. Pilot: `content/staging/pilot-001` (2026-12-17)

- **Seçim:** NGSL `flashcard-ready` adaylarından, bayrağı olmayanlar ve hassas kelime listesi
  çıkarıldıktan sonra (1.648 aday) sıraya göre tabakalı **50 kelime**:
  `pick[i] = clean[floor(i·step + step/2)]`. AI kelime seçmedi; yalnızca kural seçti.
- **Id'ler:** 1003–1052, defterde `pilot-001` için `reserved`. Uygulamada yok (`vocabulary.ts`
  değişmedi; QA paketinde arandı, bulunmadı).
- **İçerik:** İngilizce gloss + özgün örnek + `tr` ve `es` anlam/örnek çevirisi; üretici Claude
  Opus 5.5 (Claude Code alt-ajanı). `tr` kaynağı `claude-pilot-2026-12` (`ai-assisted`,
  `unverified`), `es` batch-yerel `draft` meta.
- **Bağımsız AI incelemesi** (`review-ai.json`): 50 satır → 22 sorunsuz, 26 küçük, 2 düzeltme,
  0 ret; toplam 41 bulgu (38 küçük, 3 düzeltme). **Sınır:** inceleyici ayrı bağlamda ama
  üreticiyle **aynı model ailesinden** (Opus 5.5); bağımsızlığı sınırlıdır, insan incelemesinin
  yerini tutmaz.
- **Uygulanan düzeltmeler:** s1013 `satisfy` gloss'u (Cambridge tanımına neredeyse birebir →
  yeniden yazıldı) ve TR örnek çevirisi (ilgi cümlesi kapsamını değiştiriyordu); s1014 `net`
  TR anlamı `balık ağı` → `ağ`; s1006 `askeri` → `askerî`; sözlük tanımına yakın veya örnekle
  çelişen 7 gloss daha (s1004, s1005, s1006, s1009, s1014, s1025, s1038). Satırlar
  **`generated` kaldı**; `reviewer` boş.
- **Teknik kontrol:** `staging:validate pilot-001` → 0 hata, 2 uyarı (`PACK_CONFLICT`:
  `temel` s214/s869/s1037, `ağ` s322/s1014; quiz bu anlamları aynı soruya koymaz).
- **Ölçeklenmeden önce karar gereken politikalar** (inceleme bulgusu):
  1. Anlam biçimi: mevcut TR paketinde virgüllü anlam 0/1.000; pilotta TR 6, ES 4. Uzun
     seçenek quizde cevabı ele verebilir → tek anlam mı, liste mi?
  2. İspanyolca varyant: es-419 ve es-ES karışık (computadoras/vitrina ↔ en directo/conduce).
  3. Gloss özgünlüğü: inceleyici birkaç gloss'u öğrenci sözlüklerine yakın buldu; ölçekte
     insan incelemesinden **önce** otomatik benzerlik kontrolü gerekir.
  4. CEFR seviyeleri AI tahmini (`cefrBasis=ai-estimate`); advance/conservative/compose B2
     olabilir.

  3B.1'de 1–3 karara bağlandı (standartlar §1, §4, §3); sonuç §11'de.
- **Sonuç:** yöntem hata oranı düşük (50'de 2 düzeltme), hatalar çoğunlukla sistematik
  (politika ile çözülür); sistematik olmayanlar (anlam kayması, dar anlam) her satırın insan
  tarafından okunmasını gerektirir. 3B.1 bu pilotu **insan incelemesi** ile `reviewed`'a
  taşımadan toplu üretime geçmemeli.

## 11. Phase 3B.1 — içerik kalitesi (2026-12-17)

Standartlar: [`content-standards.md`](content-standards.md). Ayrıntılı sonuçlar:
[`content-inventory.md`](content-inventory.md) §4.

- **Çekirdek 2**: 1.000 anlamın hepsine özgün gloss; 128 örnek, 164 TR örnek
  çevirisi, 7 aynı-anlam TR düzeltmesi, 1 pos. Id, sense id, level, CEFR ve topic değişmedi.
  Toplam 1.779 alan değişikliği `content/core/changes/2.csv`'de; insan inceleme listesi
  `content/review/core-2.{md,csv}` (195 öğrenci-görünür id + 1.000 gloss).
- **183 Mart anlamı:** kör yeniden türetim (girdi yalnızca `lemma`, `pos`, İngilizce örnek);
  172 aynı → `claude-3b1-2026-12`, 11 farklı → `legacy-2026-03` + insan kararı. Kanıt:
  `content/review/core-2-tr-blind.csv`.
- **İnceleme düzeni:** üretici Claude Opus 5.5; bağımsız inceleme Claude Sonnet 5.5 (iki
  yarı, ayrı bağlam); koordinatör kararları öğretilen anlamı koruma kuralına göre. **Hiçbiri
  insan incelemesi değildir;** TR satırları `draft`, `reviewer` boş.
- **Benzerlik:** `content:similarity` (OEWN) sonrası aynı-lemma tanımıyla en güçlü örtüşen 26
  gloss yeniden yazıldı; kalan 74 bayrak kısa ortak ifadeler (en yüksek: 5 kelimelik dizi,
  Jaccard 0,57). Kontrol ticari sözlükleri kapsamaz.
- **pilot-001:** ikinci bağımsız AI incelemesi (`review-ai-2.json`), düzeltmeler uygulandı,
  çekirdek 2'ye rebase edildi; satırlar `generated`. İnsan listesi `content/review/pilot-001.{md,csv}`.
- **Altyapı:** sabit ledger baseline, içerik parmak izine bağlı promotion doğrulaması, zorunlu
  paket kapsamı/sürümü, `rollbackBatch`, `rejected` + `reset`/`reject`/`rebase`, ikinci anlam
  politikası, değişiklik kayıtları.

## Merge sonrası kontrol listesi (PR #25 `main`'e girdiğinde)

Merge bu fazda yapılmaz; ürün sahibi onayıyla yapıldığında:

1. **Ledger baseline'ı yeniden sabitle:** `content/core/ledger-baseline.json` bugün `9ca85df`'i
   gösteriyor (base'de çekirdek yokken kullanılan sabit). Merge commit'i `main`'de olunca
   baseline'ı o commit'e ve defterin o anki sha256'sına taşı, `ledger:check`'i `main`'e karşı
   koştur (exit 0).
2. CI'ın `main` push koşusunun merge SHA'sında yeşil olduğunu doğrula.
3. `pack:generate -- --all --check` `main`'de de exit 0 (de, es, fr, pt-BR).
4. Squash merge'de `033374a`, `7f7e02c` ve `aa33904` de `main`'in atası olmaz; `pt-BR`, `fr` ve
   `de` o zaman `main`'deki giriş commit'ine (merge commit'i) karşı denetlenir — ek sabitleme
   gerekmez, ama `ledger:check` çıktısındaki "pt-BR/fr/de pack history compared against …"
   notlarını doğrula.
