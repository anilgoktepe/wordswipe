# İçerik, Kaynak ve Lisans Envanteri

**Tarih:** 2026-12-15 (WordSwipe Global, Phase 1). **Kural:** kaynağı ve lisansı belgelenmemiş
içerik **yayın blokeridir**. Bu belge blokerleri kaydeder; hiçbirini çözdüğünü iddia etmez.

Ölçüm komutu: `src/data/vocabulary.ts` üzerinde bir `tsx` betiği (bu oturumda koşuldu; sayılar
aşağıda). Üretim zinciri: `content/vocabulary.csv` → `npm run vocab:generate` →
`src/data/vocabulary.ts` (oluşturulan blok elle düzenlenmez).

---

## 1. Kaynaklar ve lisans durumu

| İçerik | Nerede | Kaynak | Lisans | Durum |
|---|---|---|---|---|
| İngilizce kelime seçimi | `content/sources/NGSL_1.2_stats.csv`, `scripts/select-vocab-candidates.ts` | New General Service List 1.2 (frekans listesi) | **Depoda kayıt yok.** Kaynağın kendi lisans beyanı okunmalı ve atıf koşulu yerine getirilmeli. | **BLOKER** |
| Türkçe anlamlar (`translation`) | `content/vocabulary.csv` | **Belgelenmemiş** (kim / hangi araç üretti bilinmiyor) | Yok | **BLOKER** |
| İngilizce örnek cümleler (`example`) | aynı | **Belgelenmemiş** | Yok | **BLOKER** |
| Örnek cümle çevirileri (`exampleTr`) | aynı; git: `37af250` (2026-05-03) "Add Turkish example translations for all vocabulary" | **Belgelenmemiş** | Yok | **BLOKER** |
| CEFR seviyeleri (`cefrLevel`) | aynı | **Belgelenmemiş** (hangi CEFR listesine göre atandığı yazılı değil) | Yok | **BLOKER** (bir lisanslı listeye dayanıyorsa) |
| Kart zenginleştirme (fonetik, tanım, ek örnek) | `src/services/wordEnrichment.ts` → `dictionaryapi.dev` | Free Dictionary API; verisinin Wiktionary'den geldiği biliniyor — **doğrulanmadı** | Wiktionary içeriği atıf + aynı lisansla paylaşım koşulu taşır; uygulamada atıf yok | **BLOKER** (atıf veya özelliği kapatma kararı) |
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

## 3. Yayın öncesi yapılacaklar

1. NGSL'in lisans beyanını kaynağından oku; atıf metnini uygulamaya ve bu belgeye yaz.
2. Türkçe anlamların, örnek cümlelerin, çevirilerin ve CEFR etiketlerinin kökenini belgele
   (elle mi, hangi araçla mı, hangi lisanslı kaynaktan mı). Kökeni gösterilemeyen içerik
   yeniden üretilmeli veya lisanslı bir kaynakla değiştirilmeli.
3. `dictionaryapi.dev` zenginleştirmesi için ya atıf ekle ya da özelliği kapat (ürün kararı).
4. Bu tablo Phase 3'te her yeni dil için aynı sütunlarla genişletilir.
