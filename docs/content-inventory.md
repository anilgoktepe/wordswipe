# İçerik, Kaynak ve Lisans Envanteri

**Tarih:** 2026-12-15 (WordSwipe Global, Phase 1) · **Güncelleme:** 2026-12-16 (Phase 3A —
kaynak ve lisans araştırması; kanıt ve URL'ler: `docs/content-sources-and-licences.md`).
**Kural:** kaynağı ve lisansı belgelenmemiş
içerik **yayın blokeridir**. Bu belge blokerleri kaydeder; hiçbirini çözdüğünü iddia etmez.

Ölçüm komutu: `src/data/vocabulary.ts` üzerinde bir `tsx` betiği (bu oturumda koşuldu; sayılar
aşağıda). Üretim zinciri: `content/vocabulary.csv` → `npm run vocab:generate` →
`src/data/vocabulary.ts` (oluşturulan blok elle düzenlenmez).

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
