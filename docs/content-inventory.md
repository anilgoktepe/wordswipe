# İçerik, Kaynak ve Lisans Envanteri

**Tarih:** 2026-12-15 (WordSwipe Global, Phase 1) · **Güncelleme:** 2026-12-16 (Phase 3A —
kaynak ve lisans araştırması; kanıt ve URL'ler: `docs/content-sources-and-licences.md`) ·
**Güncelleme:** 2026-12-17 (Phase 3B.0 — köken kanıtı, kanonik çekirdek, hedefli düzeltme
listesi §4) · **Güncelleme:** 2026-12-17 (Phase 3B.1 — sonuç §5).
**Kural:** kaynağı ve lisansı belgelenmemiş
içerik **yayın blokeridir**. Bu belge blokerleri kaydeder; hiçbirini çözdüğünü iddia etmez.

Ölçüm komutu: `src/data/vocabulary.ts` üzerinde bir `tsx` betiği (bu oturumda koşuldu; sayılar
aşağıda). Üretim zinciri (Phase 3B.0'dan beri): `content/core/senses.csv` (İngilizce) +
`content/packs/tr/` (Türkçe) → `npm run vocab:generate -- --write` → `src/data/vocabulary.ts`
(oluşturulan blok elle düzenlenmez). `content/vocabulary.csv` kaldırıldı. Ayrıntı:
`docs/vocabulary-pipeline.md`.

> §1 tablosu Phase 3A durumudur. 2026-12-17 köken kanıtı (997/3 örnek, 817/183 anlam,
> 1.000/0 örnek çevirisi, CEFR = Claude tahmini) `docs/content-sources-and-licences.md` §0'da;
> NGSL atfı artık uygulamada (Ayarlar → Kaynaklar ve Lisanslar). Lisans blokerleri **açık**.

---

## 1. Kaynaklar ve lisans durumu

| İçerik | Nerede | Kaynak | Lisans | Durum |
|---|---|---|---|---|
| İngilizce kelime seçimi | `content/sources/NGSL_1.2_stats.csv`, `scripts/select-vocab-candidates.ts` | New General Service List 1.2 (Browne, Culligan & Phillips). 1.000 kelimenin **781**'i NGSL'de, 219'u değil | **CC BY-SA 4.0** — ticari kullanım serbest (birincil kaynaktan okundu, 2026-12-16). Atıf **uygulamada yok**; aynı-lisans kapsamı hukuki inceleme ister | **BLOKER** (atıf) |
| Türkçe anlamlar (`translation`) | `content/vocabulary.csv` | Depo sahibinin commit'leri; id 903–1002 **AI destekli** (`15a24d3`, Claude Sonnet 4.6), id 1–902 aracı **belgelenmemiş** | Yok | **BLOKER** — ürün sahibi üretim beyanı gerekli |
| İngilizce örnek cümleler (`example`) | aynı | aynı | Yok | **BLOKER** — tüm dillerin örnek çevirisi bu cümleden türediği için 3B'den önce temizlenmeli |
| Örnek cümle çevirileri (`exampleTr`) | aynı; git: `37af250` (2026-05-03) "Add Turkish example translations for all vocabulary" | **Belgelenmemiş** | Yok | **BLOKER** |
| CEFR seviyeleri (`cefrLevel`) | aynı | **Belgelenmemiş** (NGSL CEFR vermez); arayüz seviyelerde "A1-A2" aralığı gösteriyor | Yok | **BLOKER** (yöntem belgelenmeli; doğrulanmış CEFR iddiası yapılmaz) |
| Kart zenginleştirme (fonetik, tanım, ek örnek) | `src/services/wordEnrichment.ts`, `vocabularyService` → `dictionaryapi.dev` | Free Dictionary API; yanıtın kendi `license` alanı: **CC BY-SA 3.0**, kaynak Wiktionary (API yanıtındaki beyan, 2026-12-16; birincil lisans metni alıntılanmadı — kullanılmadığı için ayrıca doğrulanmadı) | Atıf + aynı lisans | **KULLANILMIYOR** — aktif akıştan erişim yok (`content-test` sınır testleri); kod bundle'da duruyor, silinmedi. Etkinleştirmek ayrı onay |
| Telaffuz | `expo-speech` | Cihazın sistem sesi | İçerik lisansı gerekmez | Sorun yok |
| Kullanıcı kelimeleri | AsyncStorage | Kullanıcının kendisi | Kullanıcı verisi; dışarı gönderilmez | Sorun yok |

**Phase 1 değişikliği:** Kelimelerim'deki otomatik çeviri (backend `/api/translate` → DeepL
veya ücretsiz sağlayıcı) UX'ten çıkarıldı; kullanıcı anlamı kendisi yazar. Servis kodu
(`src/services/translationService.ts`) ve endpoint silinmedi.

## 2. Veri kalitesi (ölçüldü, 2026-12-15)

| Ölçüt | Değer |
|---|---|
| Kelime sayısı / benzersiz id | 1.000 / 1.000 |
| Seviye | kolay 347, orta 492, zor 161 |
| CEFR | A1 156, A2 191, B1 328, B2 164, C1 137, C2 24 |
| Kelime türü | isim 416, sıfat 239, fiil 252, zarf 93 |
| Eksik anlam / örnek / örnek çevirisi | 0 / 0 / 0 |
| Tekrarlanan İngilizce kelime | 0 |
| Birden çok anlam ayırıcı (`,` `;` `/`) içeren anlam | 0 |
| En uzun anlam / örnek | 26 / 100 karakter |
| Örnek cümlesi kelimeyi birebir içermeyen | 2 (çekim eki olabilir; incelenmeli) |
| **Anlam çakışması** (aynı Türkçe anlama gelen kelimeler, `wordsConflict`) | **98 çift, 83 grup, 173 kelime** (ör. house / home → "ev") |

Anlam çakışması Quiz ve Word Match için gerçek bir risktir: aynı turda iki "ev" kartı iki doğru
cevap demektir. İki motor da `wordsConflict` ile bu kelimeleri aynı tura koymaz
(`scripts/quiz-test.ts`, `scripts/wordmatch-test.ts` D1–D2). Veri tarafında çözüm (anlam
kimliği / `senseId`) Phase 2'nin işidir: `docs/language-architecture.md`.

## 3. Yayın öncesi yapılacaklar (Phase 3A sonrası durum)

1. ~~NGSL'in lisans beyanını kaynağından oku~~ — **yapıldı** (CC BY-SA 4.0). Kalan: atıf
   metnini uygulamaya ve mağaza/hakkında metnine eklemek (öneri metni
   `docs/content-sources-and-licences.md` §2); aynı-lisans kapsamı için hukuki görüş.
2. Türkçe anlamların, örnek cümlelerin, çevirilerin ve CEFR etiketlerinin kökeni — **açık**.
   Gerekli kanıt: ürün sahibinin üretim beyanı (araç, hesap türü, toplu kopya yapılmadığı),
   ~50 cümlelik özgünlük örneklemi, CEFR yöntemi.
3. `dictionaryapi.dev` — **kapalı tutuluyor** (erişilemez; sınır testleri koruyor).
4. Yeni diller aynı sütunlarla `content/packs/<lang>/meta.json` `sources` alanında izlenir
   (`docs/language-architecture.md` §8).
5. Ticari yayın kapısı: `npm run validate:release-content` — bugün **exit 1**.

## 4. Phase 3B.1 girdisi — hedefli düzeltme listesi (2026-12-17)

Toplu değişiklik yok. Her madde satır düzeyinde, mevcut id ve `senseId` korunarak yapılır.
Satırlar dosyadan makine ile bulunabilir; liste elle tutulmaz.

| # | Ne | Kaç | Nasıl bulunur | Önerilen işlem |
|---|---|---|---|---|
| 1 | Kökeni belirsiz İngilizce örnek cümle | 3 (id 1 pencil, 7 car, 441 infection) | `content/core/senses.csv` → `exampleOrigin = unknown` | Ürün sahibi kendisinin yazdığını beyan eder (`human`) ya da belgelenmiş yöntemle yeniden yazılır; örnek çevirisi de yenilenir |
| 2 | Kökeni belirsiz Türkçe anlam (2026-03 ilk set) | 183 | `content/packs/tr/senses.csv` → `source = legacy-2026-03` | Belgelenmiş doğrulama turu: bağımsız öneriyle karşılaştırma, fark varsa insan kararı; değişmeyenler yeni kaynak anahtarıyla "yeniden doğrulandı" olarak işaretlenir |
| 3 | Mart dönemi `level` | 299 | `levelOrigin = unknown-2026-03` | Yöntem notu; CEFR ile birlikte yeniden değerlendirme (#5) |
| 4 | İngilizce `gloss` (tanım) | 1.000 boş | `gloss = ''` | Yeni kelimelerle aynı stilde doldurulur (pilot örnek: `content/staging/pilot-001/core.csv`); çok anlamlı kelimelerde hangi sense'in öğretildiğini sabitler |
| 5 | CEFR etiketleri | 1.000 (`cefrBasis = ai-estimate`) | — | CEFR-J ile 383/861 birebir (%44), 761 bir bant içinde; 139 kelime CEFR-J'de yok. Arayüzdeki CEFR aralığı "yaklaşık" sunulur ya da lisansı uygun bir listeye göre yeniden tabanlanır (CEFR-J'nin ticari koşulu çelişkili) |
| 6 | Anlam çakışmaları | 83 grup (`CONFLICT` uyarısı) | `npm run pack:validate -- content/packs/tr` | Çekirdek büyürken daha belirgin anlam seçimi; motor zaten aynı tura koymuyor |

Kapı: 1 ve 2 kapanmadan Türkçe paket `reviewed`/`verified` olamaz (`UNKNOWN_ORIGIN`).

## 5. Phase 3B.1 sonucu (2026-12-17, çekirdek 2)

Standartlar: [`content-standards.md`](content-standards.md). Her alan değişikliği
`content/core/changes/2.csv`'de (eski/yeni değer, gerekçe, yöntem). İnsan inceleme listesi:
`content/review/core-2.{md,csv}`. Id, `senseId`, `level`, CEFR ve topic değişmedi; kayıtlı
ilerleme etkilenmez. **Hiçbir satır insan incelemesinden geçmedi**; TR satırları `draft`.

| # | Sonuç |
|---|---|
| 1 | 3 örnek yeniden yazıldı (`exampleOrigin = claude-documented`): 1 pencil "Can I borrow your pencil for the math test?", 7 car "My father washes the car every Sunday morning.", 441 infection "She took medicine for a week to treat her ear infection." TR çevirileri birlikte yenilendi. Çekirdekte `unknown` örnek kalmadı |
| 2 | 183 Mart anlamı **kör** yeniden türetildi: türeten modele yalnızca `lemma`, `pos` ve İngilizce örnek verildi, Türkçe hiçbir şey verilmedi. **172** birebir aynı çıktı → kaynak `claude-3b1-2026-12`. **11** farklı çıktı → `legacy-2026-03` kaldı, kör sonuç `notes`'ta, insan kararı bekliyor (id 1, 35, 46, 57, 62, 107, 113, 119, 121, 123, 125). Kanıt: `content/review/core-2-tr-blind.csv` (girdi ve çıktının birleşimi; ham dosyaların sha256'sı: girdi `5bfc3a93…`, çıktı `f162758b…`). Ayrıca `claude-code-2026` kaynaklı 7 satırda aynı-anlam düzeltmesi yapıldı (273, 275, 395, 420, 606, 739, 862) |
| 3 | 299 Mart `level` değeri **değiştirilmedi**; `levelOrigin = unknown-2026-03` kaldı. Yöntem notu: dağılım easy 100 / medium 99 / hard 100. 225'i CEFR-J'de var: 128'i aynı bantta (easy = A1–A2, medium = B1–B2, hard = C1–C2), 97'sini biz daha zor derecelendirmişiz, hiçbirini daha kolay derecelendirmemişiz. Daha zor sınıflandırma öğrenciyi yanlış yönlendirmez, ama CEFR-J ticari koşulu belirsiz olduğu için yeniden tabanlama yapılmadı (yalnızca referans) |
| 4 | 1.000 anlama özgün gloss yazıldı (4–14 kelime, Amerikan İngilizcesi, başlık kelime geçmiyor). Bağımsız AI incelemesi iki yarıda; OEWN 2026 ile yerel benzerlik kontrolünden sonra 26 gloss, ikinci dil kontrolünden sonra 3 gloss (376, 773, 817) yeniden yazıldı |
| 5 | Arayüzde CEFR "yaklaşık" olarak sunuluyor: Ayarlar ve onboarding seviye adımına not eklendi, ileri seviye açıklaması "tahmini C1" diyor. Seviyeler yeniden tabanlanmadı |
| 6 | Değişmedi (kapsam dışı) |

Öğretilen anlam kuralı: öğretilen anlam `lemma` + TR anlamıdır. TR anlamı geçerliyse örnek ve
gloss ona hizalanır (6 satır: 817, 868, 894, 924, 930, 942). Anlam değişikliği önerileri
**uygulanmadı**, bulgu olarak duruyor.

**İnsan kararı bekleyen bulgular**
- 707 public: "genel" doğru karşılık değil.
- 486 stream: fiil anlamı öğretilmiyor; `pos` isim olarak hizalandı.
- 876 throughout: edat, ama `pos` zarf kaldı. Quiz değişmezi gereği tek "other" sözcük üç
  aday kuralını bozuyor.
- İnceleyicilerin önerdiği, uygulanmayan anlam değişiklikleri: 123 (tarif etmek), 602 (kurs),
  792, 817, 868, 894, 915 (kuruluş), 924, 930, 942, 945 (esas olarak).
- Şapka (â, î, û) kullanımı paket genelinde ayrı karar. Paket bugün şapkasız yazıyor; kâr ve
  hâlâ istisna.
- **Sentence Builder yerel kural yanlış pozitifleri** (`test:corpus` ile bulundu; içerik
  etrafından dolaşıldı, kural değiştirilmedi — `src/` ayrı görev ve onay ister):
  "her simple plan prevailed" → özne-fiil uyumu hatası sanılıyor (sıfat + hem isim hem fiil
  olan isim + geçmiş zaman fiil; "simple idea" geçiyor); "raise the pay of" → yanlış sözcük
  türü sanılıyor. Kullanıcı bu doğru cümleleri yazarsa haksız yere fail alır.
- Örnek tekrarı: 181/108, 527/353, 748/630, 932/380, 933/802, 964/815 çiftlerinin örnekleri
  birbirine benziyor.

Kapı: Mart anlamlarından 11'i hâlâ `legacy-2026-03`, yani TR paketi `reviewed`/`verified`
olamaz. Yayın kapısı exit 1'de kalıyor.

### Çekirdek 3 (Phase 3B.2, 2026-12-20)

Kaynak: `content/core/changes/3.csv` (304 alan değişikliği), insan listesi
`content/review/core-3.{md,csv}` (56 öğrenci-görünür id). Id, `senseId`, `level`, CEFR ve
topic değişmedi. Kararlar AI'dır (Claude Opus 5.5 koordinatör; girdiler: ürün sahibinin
ChatGPT ile hazırladığı öneriler, 3B.1 kör türetimi, bağımsız AI incelemesi); ayrıca karar
listesinin tamamı Claude Sonnet 5.5 ile ayrı bağlamda incelendi (22 satır: 18 ok, 4 minor,
0 wrong; minor'lardan 3'ü uygulandı). **İnsan incelemesi değildir.**

| Konu | Sonuç |
|---|---|
| Kaynak etiketi | 172 kör-eşleşen Mart anlamı + s57 (TDK yazımı `dükkân` kör sonuçla aynı) → yeni `legacy-blind-matched` (`method: unknown`: tarihî köken kanıtlanmadı; bağımsız kör AI türetimi aynı anlamı verdi; insan incelemesi yok). `claude-3b1-2026-12` artık yalnızca 7 aynı-anlam düzeltmesi |
| Açık 11 Mart anlamı | Değişti → `review-3b2-2026-12`: 1 kurşun kalem, 35 kız ("kız çocuk" standart değil; gloss genç kadını da kapsıyor, öneri "kız çocuğu" daha dar), 113 dâhil etmek, 123 tarif etmek, 125 içermek (113 ile tekrar giderildi). Tutuldu (`legacy-2026-03`, gerekçe `notes`'ta): 46 sayı, 62 yemek yemek, 107 göz önünde bulundurmak ("değerlendirmek" s319 evaluate), 119 bağlamak, 121 hazırlamak |
| Diğer öneriler | Değişti: 707 public → halka açık (örnek yeniden yazıldı: "The library is public, so anyone can use it for free."), 602 kurs, 792 eski (s81 old ile paylaşılan gerçek Türkçe karşılık; quiz aynı soruya koymaz), 915 kuruluş, 945 esas olarak. Zaten aynıydı: 486 akış (isim), 817 ateş, 868 kalıp, 894 her neyse, 924 hafifçe, 930 kuru, 942 yasal |
| Tür | 876 throughout `adverb → preposition`; quiz kıt tür için güvenli yedek havuz kullanıyor |
| Şapka | TDK madde başına göre paket genelinde (`docs/content-standards.md` §4); 8 anlam + 37 örnek çevirisi (yalnızca yazım; kaynak değişmedi) |
| Örnek tekrarları | 6 çiftin birer üyesi özgün örnekle değişti: 108 suggest, 353 route, 630 issue, 380 temperate, 802 evidence, 815 animal (her biri `analyzeSentenceLocal` ile `perfect`, yinelenme taraması temiz) |
| Yan etki | Word Hunt yalnızca tek kelimelik anlamları ızgaraya koyar: TR'de "kalem" yerine artık "kurşun kalem" olduğu için s1 Word Hunt havuzundan çıktı (`test:wordhunt` K2 bu yüzden s2 kitap'a taşındı). Şapka bu sınıfa girmez: ızgarada Â/Î/Û olmadığı için `norm` yalnızca şapkayı (U+0302) atar, ğ/ş/ç/ü/ö kalır; dükkân → DÜKKAN, resmî → RESMİ olarak oyunda kalır (K2'de sabitlendi). Havuzdan düşen yalnızca çok kelimeli anlamlar: s1 kurşun kalem, s707 halka açık |

Teknik borç (bu fazda düzeltilmedi): Sentence Builder'ın iki yerel kural yanlış pozitifi
(yukarıda) aynen duruyor.

Kapı: 5 anlam hâlâ `legacy-2026-03`, 173 `legacy-blind-matched` (köken kanıtsız; 172'si 3B.1 kör türetimle harfi harfine, s57 `dükkân` ise yalnızca 3B.2 TDK yazımından sonra eşleşti — `content/core/changes/ERRATA.md`); TR paketi
`reviewed`/`verified` olamaz, yayın kapısı exit 1'de.

## 6. İspanyolca paket (`es`, es-419) — Phase 3B.2, taslak

`content/packs/es/` (`es-draft.1` — 3B.2.1: kanonik sıra + s597 örnek düzeltmesi, `changes.csv`; `coreVersion 3`, `status: draft`), üretilen modül
`src/content/packs/es.generated.ts` (`npm run pack:generate -- content/packs/es`; CI `--check`).
**Uygulama kodundan import edilmez**; kullanıcıya ve üretime açık değildir, yalnızca testler ve
QA lab'ı kayıt eder.

| Ölçü | Sonuç |
|---|---|
| Kapsam | 1.000/1.000 sense, 1.000 anlam, 1.000 örnek çevirisi; en uzun anlam 19 karakter (s974) |
| Quiz | 2.000/2.000 soru oynanabilir (iki yön); gerçek `generateQuiz` ve Word Match `buildRound` her sense için `test:content` R4'te |
| Üretim | Claude Opus 5.5, tek bağlam, 5 × 200 satır; girdi yalnızca çekirdek 3 İngilizce sense'i (gloss + örnek); sözlük veya dış servis yok. Bölgesel tercihler bir kez kararlaştırıldı: `content/review/es-style.md` |
| Bağımsız inceleme | Claude Sonnet 5.5, ayrı bağlam, 1.000 satırın hepsi: 974 ok, 26 minor, 0 error, 0 reject (batch başına 196/4, 193/7, 191/9, 196/4, 198/2) |
| Koordinatör | 26 minor'dan 13'ü uygulandı (6 anlam: s209 escéptico, s300 oscurecer, s481 empatizar, s546 exigente, s659 imagen, s708 período escolar; 7 örnek çevirisi), 13'ü + s651/s770 insan kararına açık bırakıldı; s839 "función" önerisi s997 function ile çakıştığı için reddedildi. Koordinatör ayrıca orta güvenli 73 satırı taradı (ek hata yok) |
| Kaynaklar | `claude-es-2026-12` 994 satır, `review-es-2026-12` 6 anlam + 7 örnek çevirisi (`notes`) |
| Uyarılar | 21 ortak anlam grubu (quiz aynı soruya koymaz), 36 eş köken (color, hotel …), 35 "örnekte anlam kökü yok" (çoğu düzensiz fiil çekimi; gerçek eksik 4: s78, s93, s572, s823 — doğal İspanyolca gereği) |
| İnsan incelemesi | **Yok.** Liste: `content/review/es-draft-0.{md,csv}` (öncelik sırasıyla, karar sütunları boş) |

Paket `content/packs/` altında olduğu için **zorunlu paket** oldu: bundan sonraki her kelime
promotion'ı İspanyolca anlam da ister (`staging:new` artık `es.csv` üretir). pilot-001'in
staged `es.meta.json`'ı bu yüzden kaldırıldı; tek kaynak anahtarı (`claude-pilot-2026-12`)
`content/packs/es/meta.json`'a taşındı (TR paketindeki düzenle aynı).


## 7. Brezilya Portekizcesi paketi (`pt-BR`) — Phase 3B.2.2, taslak

`content/packs/pt-BR/` (`pt-BR-draft.0`, `coreVersion 3`, `status: draft`, lisans doğrulanmadı),
üretilen modül `src/content/packs/pt-BR.generated.ts` (`npm run pack:generate -- --all`; CI
`--all --check`). **Uygulama kodundan import edilmez**; yalnızca testler ve QA lab'ı
(`-ptpack 1`) kayıt eder.

| Ölçü | Sonuç |
|---|---|
| Kapsam | 1.000/1.000 sense, 1.000 anlam, 1.000 örnek çevirisi; en uzun anlam 17 karakter (s470 ponto de encontro, s974 entrar em contato) |
| Quiz | 2.000/2.000 soru oynanabilir (iki yön, 4 ayrı seçenek); gerçek `generateQuiz` ve Word Match `buildRound` her sense için `test:content` R4'te |
| Üretim | Claude Opus 5.5, 5 × 200 satır, kanonik çekirdek sırasında, her parti ayrı ajan bağlamı; girdi yalnızca İngilizce sense (lemma, POS, gloss, örnek). TR/ES üzerinden zincirleme çeviri, sözlük veya dış servis yok. Bölgesel standart: `content/review/pt-BR-style.md` |
| Bağımsız inceleme | Claude Sonnet 5.5, ayrı bağlam, 1.000 satırın hepsi: 898 OK, 95 MINOR, 7 FIX, 0 REJECT (parti başına 196/4/0, 177/22/1, 172/24/4, 174/24/2, 179/21/0) |
| Koordinatör | 13 satır düzeltildi: 5 uydurma cinsiyet (s171, s427, s480, s571, s747 → eril genel), doğallık/pt-PT (s20 tomar, s821 "a sua"), zaman (s476, s694), birim (s379 milhas), fiil (s986 assado), anlam (s276 generalizado, s790 ensolarado). Değişen her satır aynı bağımsız inceleyiciyle yeniden denetlendi: 15/15 onay (pilot dahil) |
| Kaynaklar | `claude-ptbr-2026-12` 998 satır, `review-ptbr-2026-12` 2 anlam + 11 örnek çevirisi (`notes`) |
| Uyarılar | 28 ortak anlam grubu (quiz aynı soruya/tura koymaz), 34 eş köken (hospital, popular …), 23 "örnekte anlam kökü yok" (çoğu çekim: loja/lojinha, bom/boa; gerçek eksikler s522, s572, s680, s731, s942 insan listesinde) |
| İnsan incelemesi | **Yok.** Liste: `content/review/pt-BR-draft-0.{md,csv}` — 13 düzeltilmiş, 75 açık soru, 45 orta güven, 22 ortak anlam, 845 rutin |

Paket `content/packs/` altında olduğu için **zorunlu paket** oldu: `staging:new` artık
`pt-BR.csv` de üretir. pilot-001'e `pt-BR.csv` (50 satır, aynı yöntem, 44 OK / 6 MINOR,
promotion yok) eklendi; `staging:validate` 0 hata. Word Hunt dil politikası yalnızca `en`/`tr`
(`src/games/wordhunt/engine.ts:14`): pt-BR Word Hunt kapsamı dışında, genişletilmedi.

## 8. Fransızca paketi (`fr`) — Phase 3B.2.3, taslak

`content/packs/fr/` (`fr-draft.0`, `coreVersion 3`, `status: draft`, lisans doğrulanmadı),
üretilen modül `src/content/packs/fr.generated.ts` (`npm run pack:generate -- --all`; CI
`--all --check`). **Uygulama kodundan import edilmez**; yalnızca testler ve QA lab'ı
(`-frpack 1`) kayıt eder. Production bundle'ında (`expo export:embed --entry-file index.js`)
`fr-draft.0` ve fr'ye özgü metinler yok (statik grep, 2026-12-22).

| Ölçü | Sonuç |
|---|---|
| Kapsam | 1.000/1.000 sense, 1.000 anlam, 1.000 örnek çevirisi; en uzun anlam 21 karakter (s473 passer en contrebande), en uzun tek kelime s780 vraisemblablement (17), en uzun örnek s996 (130) |
| Quiz | 2.000/2.000 soru oynanabilir (iki yön, 4 ayrı seçenek); gerçek `generateQuiz` ve Word Match `buildRound` her sense için `test:content` R4'te |
| Üretim | Claude Opus 5.5, 5 × 200 satır, kanonik çekirdek sırasında; girdi yalnızca İngilizce sense (lemma, POS, gloss, örnek). TR/ES/pt-BR üzerinden zincirleme çeviri, sözlük veya dış servis yok. Standart: Fransa merkezli standart Fransızca, `content/review/fr-style.md` (anlam alanında artikel yok, fiil mastar, sıfat eril tekil; ASCII kesme işareti, `? ! ; :` ve `« »` önünde U+202F) |
| Bağımsız inceleme | Claude Sonnet 5.5, ayrı bağlam, 1.000 satırın hepsi: 938 OK, 55 MINOR, 7 FIX, 0 REJECT (parti başına 190/8/2, 185/14/1, 187/11/2, 186/13/1, 190/9/1) |
| Koordinatör | 47 satır düzeltildi (7 FIX'in hepsi + seçilmiş MINOR'lar + 4 partiler arası çakışma: s153 performant, s266 saisir, s456 ajuster, s532 surtout). Örnekler: yalancı eşdeğer (s18 recommandé → commandé, s362 excité → enthousiaste), anlam (s641 à distance → loin, s986 sur place → localement, s519 avoir faim), birim geri alındı (s379 miles), uydurma dişil cinsiyet (s890, s977 → eril genel). Değişen her satır aynı bağımsız inceleyiciyle yeniden denetlendi: 50/50 onay (pilot dahil) |
| Kaynaklar | `claude-fr-2026-12` 987 satır, `review-fr-2026-12` 13 anlam + 47 örnek çevirisi (`notes`) |
| Yalancı eşdeğerler | actually → en fait, library → bibliothèque, attend → assister à, demand → demande, opportunity → occasion, comprehensive → exhaustif, currently → actuellement, realize → se rendre compte, excited → enthousiaste, sympathize → compatir, lucid → limpide, grandiose → démesuré, implication → répercussion, dissertation → thèse, condition → état, domestic → intérieur, significant → notable. eventually / sensible / assist / location / pretend / deception / lecture çekirdekte yok; örnek çevirilerinde `sensibles`, `location`, `lecture`, `assister à` yalnızca doğru anlamda |
| Unicode | Hepsi NFC; kıvrık kesme işareti, NBSP, çift boşluk yok; anlamlar kesme işareti/kısa çizgi/boşluk farkıyla çakışmıyor; yalnızca aksanla ayrışan çiftler (zèle/zélé, fatigue/fatigué) motorda ayrı kalır (`normalizeMeaning` aksanı korur) |
| Uyarılar | 21 ortak anlam grubu (quiz aynı soruya/tura koymaz; State/condition = État/état büyük-küçük harf farkıyla aynı grup), 91 eş köken (UNTRANSLATED? uyarısı), 20 "örnekte anlam kökü yok" |
| İnsan incelemesi | **Yok.** Liste: `content/review/fr-draft-0.{md,csv}` — 47 düzeltilmiş, 23 açık soru, 37 ortak anlam, 15 yalancı eşdeğer, 878 rutin |

Paket `content/packs/` altında olduğu için **zorunlu paket** oldu: `staging:new` artık `fr.csv`
de üretir. pilot-001'e `fr.csv` (50 satır, aynı yöntem, 46 OK / 4 MINOR, 3 MINOR uygulandı ve
yeniden denetlendi, promotion yok) eklendi; `staging:validate` 0 hata. Word Hunt dil politikası
yalnızca `en`/`tr` (`src/games/wordhunt/engine.ts:14`): fr Word Hunt kapsamı dışında,
genişletilmedi.

## 9. Almanca paketi (`de`) — Phase 3B.2.4, taslak

`content/packs/de/` (`de-draft.1` — Phase 3C.1'de 57 satırın AI yeniden incelemesiyle 8 satır
düzeltildi, `content/review/de-draft-1-targeted.md`; `coreVersion 3`, `status: draft`, lisans doğrulanmadı),
üretilen modül `src/content/packs/de.generated.ts` (`npm run pack:generate -- --all`; CI
`--all --check`). **Uygulama kodundan import edilmez**; yalnızca testler ve QA lab'ı
(`-depack 1`) kayıt eder. Production bundle'ında (`expo export:embed --entry-file index.js`)
`DE_PACK`, `de-draft.0`, `claude-de-2026-12` ve en uzun Almanca anlamlar yok; es/fr/pt-BR
paket adları da yok (statik grep, 2026-12-23).

| Ölçü | Sonuç |
|---|---|
| Kapsam | 1.000/1.000 sense, 1.000 anlam, 1.000 örnek çevirisi; en uzun anlam s284 Fremdenfeindlichkeit (20), en uzun çok kelimeli s205 sich verschlechtern (19), en uzun örnek çevirisi s220 (135 karakter); 33 çok kelimeli anlam, 17'si `sich …` |
| Quiz | 2.000/2.000 soru oynanabilir (iki yön, 4 ayrı seçenek); gerçek `generateQuiz` ve Word Match `buildRound` her sense için `test:content` R4'te |
| Standart | Almanya merkezli Standarddeutsch (`content/review/de-style.md`): anlam artikelsiz (`nounArticles: forbid`, isim büyük harfle), örneklerde tam artikel; belirsiz cinsiyette eril jenerik; ß korunur (İsviçre yazımı yok) |
| Üretim | Claude Opus 5.5, 5 × 200 satır, kanonik çekirdek sırasında; girdi yalnızca İngilizce sense (lemma, POS, gloss, örnek). TR/ES/pt-BR/FR üzerinden zincirleme çeviri, sözlük veya ücretli servis yok |
| Bağımsız inceleme | Claude Sonnet 5.5, ayrı bağlam, 1.000 satırın hepsi: 940 OK, 51 MINOR, 9 FIX, 0 REJECT (parti başına 190/8/2, 182/18/0, 194/5/1, 183/14/3, 191/6/3) |
| Koordinatör | 53 satır düzeltildi (9 FIX'in hepsi + seçilmiş MINOR'lar + partiler arası çakışma s457 erreichen → verwirklichen); 10 anlam değişti (ör. s245 klar → verständlich, s247 komplex → filigran, s261 wohlwollend → wohltätig). 6 öneri reddedildi, insan listesinde (s254, s292, s736, s852, s923, s935). Değişen 53 satırın hepsi koordinatör tarafından satır satır yeniden okundu (inceleyicinin yeniden denetimi satır bazlı değildi — kayıtta öyle yazıyor) |
| Kaynaklar | `claude-de-2026-12` 990 satır, `review-de-2026-12` 10 anlam; 53 satırda değişiklik notu (`notes`) |
| Yalancı eşdeğerler | gift → Geschenk (Gift = zehir), fast → schnell, nearly → fast, kind → freundlich, child → Kind, become → werden, actually → tatsächlich, opinion → Meinung, soon → bald, perhaps → eventuell, current → aktuell, arm → Arm — üretici ve inceleyici doğruladı |
| Unicode ve normalizasyon | Hepsi NFC (ayrışmış umlaut yok); kıvrık kesme işareti, NBSP, çift boşluk yok; 20 anlamda ve 126 örnekte ß, 135 anlamda umlaut. Motor (`normalizeMeaning`) yalnızca NFC + küçük harf yapar: ß/ss, umlaut/ae-oe-ue, boşluk/kısa çizgi ve bitişik/ayrı yazım **birleştirilmez** (`language-test` E1); paket bu katlamalarla da çakışma üretmiyor. Tek katlama büyük/küçük harf: Essen/essen, Morgen/morgen, Wissen/wissen aynı grup sayılır ve aynı soruya/tura konmaz (güvenli yön) |
| Uyarılar | 22 ortak anlam grubu (doğal çok anlamlılık; ör. besonders s532/s783/s923, groß s76/s626), 57 eş köken (UNTRANSLATED? uyarısı, ör. online, Problem), 84 "örnekte anlam kökü yok" sezgisi (Almanca ayrılabilen fiil ve çekim; hata değil) |
| İnsan incelemesi | **Yok.** Liste: `content/review/de-draft-0.{md,csv}` — 53 düzeltilmiş, 45 açık soru, 40 ortak anlam, 9 yalancı eşdeğer, 853 rutin. Açık sorular arasında: Schüler/Student, sıra sayısı/üstünlük biçimi politikası (erste, letzte, beste…), US kat numarası (s636), Medikament/Arzneimittel |

Paket `content/packs/` altında olduğu için **zorunlu paket** oldu: `staging:new` artık `de.csv`
de üretir. pilot-001'e `de.csv` (50 satır, aynı yöntem, 45 OK / 4 MINOR / 1 FIX; FIX ve 3 MINOR
uygulandı, 3 açık soru notta, promotion yok) eklendi; `staging:validate` 0 hata. Word Hunt dil
politikası yalnızca `en`/`tr`: de Word Hunt kapsamı dışında, genişletilmedi.

### Beş dilin özeti (2026-12-23)

| Dil | Paket | Durum | Anlam | Örnek | Quiz | Ortak anlam grubu | Açık insan kararı | Lisans |
|---|---|---|---|---|---|---|---|---|
| tr | `tr-legacy.4` | prototype | 1.000/1.000 | 1.000 | 2.000/2.000 | 80 | ayrı süreç (çekirdek/provenance listeleri), sayılmadı | doğrulanmadı |
| es | `es-draft.1` | draft | 1.000/1.000 | 1.000 | 2.000/2.000 | 21 | 10 (`es-draft-1-targeted.md`) | doğrulanmadı |
| pt-BR | `pt-BR-draft.0` | draft | 1.000/1.000 | 1.000 | 2.000/2.000 | 28 | 75 | doğrulanmadı |
| fr | `fr-draft.0` | draft | 1.000/1.000 | 1.000 | 2.000/2.000 | 21 | 23 | doğrulanmadı |
| de | `de-draft.1` | draft | 1.000/1.000 | 1.000 | 2.000/2.000 | 22¹ | 45¹ | doğrulanmadı |

¹ `de-draft.0` ölçümü (2026-12-23); `de-draft.1` için yeniden sayılmadı. 3C.1'in 57 satırlık
incelemesi 5 satırı insan kararına bıraktı (s72, s247, s276, s293, s1035).

"5.000/5.000" yalnızca **dosya kapsamıdır** (5 dil × 1.000 anlam ve örnek çevirisi). Hiçbir
satır insan incelemeli değil, hiçbir paket lisansı doğrulanmadı; `validate:release-content`
exit 1 (çekirdek NGSL lisansı, tr `prototype`, tr lisansı). Yayına hazır dil: **yok**.
