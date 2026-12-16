# İçerik Kaynakları ve Lisans Doğrulaması (Phase 3A)

**Tarih:** 2026-12-16 · **Dal:** `feat/wordswipe-global-phase3` · **Taban:** `c0a262d`

**Kural:** WordSwipe ticari bir uygulamadır (reklam + Premium). Bir içeriğin internette ücretsiz
bulunması ticari kullanımının serbest olduğu anlamına gelmez. Kanıtı olmayan hiçbir içerik
`verified` değildir. Bu belge hukuki görüş **değildir**; aşağıdaki "hukuki inceleme" maddeleri
bir uzmana sorulmalıdır.

Durum sözlüğü:

| Durum | Anlamı |
|---|---|
| **KAYNAK DOĞRULANDI** | Kaynağın lisans metni birincil kaynaktan okundu ve kaydedildi. Uyum yükümlülükleri ayrıca yazılıdır; yerine getirildikleri anlamına gelmez. |
| **DOĞRULANAMADI** | Kökeni veya kullanım hakkı kanıtla gösterilemiyor. |
| **KULLANILMIYOR** | Aktif kullanıcı akışından erişilmiyor (kod durabilir). |

---

## 1. Özet

| İçerik | Kaynak / köken | Lisans | Durum | Yayın engeli mi? |
|---|---|---|---|---|
| NGSL 1.2 frekans listesi (`content/sources/NGSL_1.2_stats.csv`, yalnızca depoda; uygulamaya paketlenmiyor) | Browne, Culligan & Phillips — newgeneralservicelist.com | **CC BY-SA 4.0**, ticari kullanım açıkça serbest | **KAYNAK DOĞRULANDI** | Evet — atıf uygulamada yok; aynı-lisansla-paylaşım kapsamı hukuki inceleme ister |
| 1.000 İngilizce başlık kelime seçimi | 781'i NGSL 1.2'de, 219'u değil | NGSL kısmı için yukarıdaki | Kısmen kaynaklı | Atıf ile birlikte çözülür |
| 1.000 İngilizce örnek cümle | Depo sahibinin commit'leri; son 100 kelime AI destekli (aşağıda) | Belgelenmemiş | **DOĞRULANAMADI** | **Evet** |
| 1.000 Türkçe anlam | aynı | Belgelenmemiş | **DOĞRULANAMADI** | **Evet** |
| 1.000 Türkçe örnek çevirisi | aynı; `37af250` (2026-05-03) toplu ekleme | Belgelenmemiş | **DOĞRULANAMADI** | **Evet** |
| CEFR etiketleri (kelime başına) | Atama yöntemi yazılı değil; NGSL CEFR vermez | — | **DOĞRULANAMADI** | Evet — arayüz "A1-A2" gibi CEFR aralığı gösteriyor (doğruluk iddiası) |
| Kelime türü, konu, zorluk | aynı | — | DOĞRULANAMADI | Düşük risk (olgusal etiket), köken yine belgelenmeli |
| Free Dictionary API (`dictionaryapi.dev`) | Wiktionary verisi | Veri **CC BY-SA 3.0**; ses dosyaları karışık (BY-SA 4.0, BY 3.0 US) | **KULLANILMIYOR** (kod bundle'da) | Hayır — etkinleştirilirse olur |
| Çeviri servisi (`/api/translate`, DeepL vb.) | — | — | **KULLANILMIYOR** (Phase 1'de UX'ten çıktı) | Hayır |
| Telaffuz (`expo-speech`) | Cihazın sistem sesi | İçerik lisansı gerekmez | Sorun yok | Hayır |
| Kullanıcı kelimeleri | Kullanıcının kendisi | Kullanıcı verisi, dışarı gönderilmez | Sorun yok | Hayır |

**Sonuç:** Türkçe içerik ve İngilizce örnek cümleler **ticari yayın için doğrulanmış değildir**.
Bu belge onları "kapatılmış" göstermez.

---

## 2. NGSL 1.2 — kanıt

Erişim tarihi: **2026-12-16**, hepsi HTTP 200.

| URL | Alıntı (birebir) |
|---|---|
| https://www.newgeneralservicelist.com/new-general-service-list | "New General Service List by Browne, C., Culligan, B., and Phillips, J. … is licensed under a Creative Commons Attribution-ShareAlike 4.0 International License." |
| aynı | "The NGSL 1.2 is the latest version of the NGSL, released in April of 2023." |
| aynı | "Permissions beyond the scope of this license may be available at http://www.charlie-browne.com" |
| https://newgeneralservicelist.com/ | "The lists are free to use, including commercially, and publishers and developers have built real products on them." · "Free under Creative Commons, including commercial use." |
| https://www.newgeneralservicelist.com/faqs-4 | Önerilen atıf: "Browne, C., Culligan, B. & Phillips, J. (2013). The New General Service List. Retrieved from https://www.newgeneralservicelist.com" · ayrıca: "The former domain, newgeneralservicelist.org, is no longer owned, operated, or authorized by Dr. Charles Browne." |
| https://creativecommons.org/licenses/by-sa/4.0/ | Paylaşma ve uyarlama "for any purpose, even commercially"; "You must give appropriate credit, provide a link to the license, and indicate if changes were made."; "you must distribute your contributions under the same license as the original." |

Depodaki dosya `content/sources/NGSL_1.2_stats.csv` (2.809 lemma; başlık
`Lemma,SFI Rank,SFI,Adjusted Frequency per Million (U)`) `8abcc45` (2026-05-07) ile eklendi.
Dosyanın resmi sitedeki indirme ile bayt bayt aynı olduğu **doğrulanmadı** (indirme yapılmadı);
başlık ve satır sayısı NGSL 1.2 istatistik dosyasıyla tutarlı.

### Ticari kullanım yükümlülükleri

1. **Ticari kullanım:** serbest (lisans + sitenin açık beyanı).
2. **Atıf:** yaratıcılar, başlık, lisans adı ve bağlantısı, değişiklik yapıldığının belirtilmesi.
   Önerilen metin:
   > Word selection partly based on the New General Service List 1.2 by Browne, C., Culligan, B.
   > & Phillips, J. (2013), https://www.newgeneralservicelist.com, licensed under CC BY-SA 4.0
   > (https://creativecommons.org/licenses/by-sa/4.0/). WordSwipe uses a subset of headwords;
   > frequency data is not included.

   Bugün bu atıf **uygulamada da, mağaza metninde de yok** → yayın engeli.
3. **Aynı lisansla paylaşım (ShareAlike):** yalnızca NGSL'den *uyarlanmış materyal* için geçerli.
   Uygulama NGSL dosyasını, sıralamasını veya frekans verisini içermiyor; 781 başlık kelimeyi
   219 başka kelimeyle karıştırıp kendi seviyelerine dağıtıyor. Tek tek kelimeler eser değildir;
   soru, bu seçimin NGSL'in seçim/düzenlemesinden "uyarlama" sayılıp sayılmadığıdır.
   **Hukuki inceleme gerekir.** Muhafazakâr yol: İngilizce başlık kelime listesini (yalnızca
   kelimeler, örnek cümle ve çeviriler hariç) CC BY-SA 4.0 ile açık tutmak — ürün değeri bu
   listede değil. Örnek cümlelerin ve çevirilerin NGSL'den türemediği (NGSL cümle içermez) not
   edilmeli.

## 3. Mevcut öğrenme içeriğinin kökeni — kanıt

Kaynak: `git log` (bu oturumda koşuldu), commit mesajları ve `Co-Authored-By` başlıkları.

| Aralık | Commit | Tarih | Kanıt |
|---|---|---|---|
| id 1–301 (300 kelime) | `91920b9` "initial wordswipe project" | 2026-03-14 | Kaynak notu yok. 214/300 NGSL'de. |
| Türkçe örnek çevirileri (o zamanki tümü) | `37af250` | 2026-05-03 | Tek commit'te 1.000 satır; araç belirtilmemiş. |
| id 302–600 | `8abcc45`, `50f9273` (aday CSV iş akışı: `content/candidates/vocab_batch_00N.csv`) | 2026-05-07 | Seçici betik yalnızca başlık kelime basar; **anlam/cümle üretmez** (`scripts/select-vocab-candidates.ts:9`). Üretici belirtilmemiş. |
| id 601–902 | `d49875c`, `ddcc3c2`, `24fb1c7`, `339034a` | 2026-05-11/12 | Aynı iş akışı; araç belirtilmemiş. |
| id 903–1002 | `15a24d3` | 2026-05-14 | **`Co-Authored-By: Claude Sonnet 4.6`** → AI destekli üretim (Claude Code). |
| Örnek iyileştirme 1–200 | `7740df8` … `612f7b6` | 2026-05-17 | Araç belirtilmemiş. |
| Kalite düzeltmeleri | `6b04a8a`, `1df8933` (Claude Opus 5.5 ortak yazar) | 2026-05-26, 2026-12-05 | Tekil düzeltmeler. |

**Ne kanıtlanıyor:** tüm içerik depo sahibinin hesabından commit'lendi; son 100 kelimenin
üretimi AI destekli (Claude). **Ne kanıtlanamıyor:** ilk 902 kelimenin anlam, örnek ve
çevirilerinin hangi araçla üretildiği; bir sözlük veya rakip uygulamadan kopyalanmadığı.

**AI çıktısının kullanım koşulları (Anthropic):**
- Ticari Koşullar (https://www.anthropic.com/legal/commercial-terms, yürürlük 2025-06-17):
  "Customer (a) retains all rights to its Inputs, and (b) owns its Outputs." ve "Anthropic
  hereby assigns to Customer its right, title and interest (if any) in and to Outputs." —
  ayrıca: "should not be relied upon without independently checking their accuracy".
- Tüketici Koşulları (https://www.anthropic.com/legal/consumer-terms, yürürlük 2025-10-08):
  "we assign to you all of our right, title, and interest—if any—in Outputs."

Yani AI çıktısı üzerinde Anthropic bir hak iddia etmiyor; bu, çıktının **üçüncü kişi
haklarından ari olduğu** veya **doğru olduğu** anlamına gelmez ("if any"). Başka bir araç
(ör. ChatGPT) kullanıldıysa onun koşulları ayrıca kaydedilmelidir.

### Kapatmak için gereken kanıt (ürün sahibi)

1. **Üretim beyanı:** id 1–902 için hangi araç/hesap (tüketici mi, ticari mi) ve yöntem
   kullanıldı; bir sözlükten veya uygulamadan toplu kopyalama yapılmadığı.
2. **Özgünlük örneklemi:** rastgele ~50 örnek cümle için birebir eşleşme kontrolü (elle; içerik
   toplu olarak dış servise gönderilmez).
3. **CEFR yöntemi:** atama nasıl yapıldı. Lisanslı bir listeye (ör. English Vocabulary Profile,
   Oxford 3000/5000) dayanıyorsa o listenin ticari koşulu; dayanmıyorsa arayüzdeki "A1-A2"
   aralıkları "yaklaşık" olarak sunulmalı veya açık lisanslı bir CEFR listesine göre yeniden
   doğrulanmalı (aday listenin lisansı ayrıca araştırılmalı — bu görevde yapılmadı).

## 4. Harici servisler — aktif akış denetimi

Ölçüm: `grep` ile çağrı zinciri + yayın bundle'ında dize araması
(`expo export:embed --entry-file index.js`, Phase 2 üretim bundle'ı).

| Servis | Kod | Aktif akıştan erişim | Yayın bundle'ı |
|---|---|---|---|
| dictionaryapi.dev (örnek kelimeler) | `vocabularyService._fetchApiWords` ← `getWords({source:'api'})` ← `AppContext.getSupplementaryApiWords` ← `DiscoverWordsScreen` | **Yok** — `DiscoverWordsScreen` hiçbir navigator'a kayıtlı değil; `vocabularySource` hep `'local'` | URL dizesi var (modül başka nedenle import ediliyor) |
| dictionaryapi.dev (zenginleştirme) | `wordEnrichment.getWordEnrichment` ← `useWordEnrichment` | **Yok** — hook'un çağıranı yok; Ayarlar yalnızca yerel önbelleği siler (`clearEnrichmentCache`, ağ yok) | URL dizesi var |
| Çeviri (`translationService`, backend `/api/translate`) | — | **Yok** — import eden yok | Yok |
| TTS | `expo-speech` | Var — İngilizce, cihaz sesi | — |

Bu erişilemezlik `scripts/content-test.ts` (P grubu) sınır testleriyle korunur (bkz. §7):
`vocabularyService` ağ fonksiyonlarının (`getWords`, `getApiWord`, `_fetchApiWords`)
`AppContext` dışından import edilmesi, `getSupplementaryApiWords`'ün çağrılması,
`DiscoverWordsScreen`'in yeni bir yerde kullanılması, `wordEnrichment` / `useWordEnrichment` /
`translationService` import'u test hatası verir. Testler kaynak metni okur; dolaylı yeniden
dışa aktarma gibi her yolu kapsadığı iddia edilmez — dış servis açılması kod incelemesinde de
aranır. Ölü kod
**silinmedi** (CLAUDE.md); etkinleştirilmesi Wiktionary atfı + CC BY-SA 3.0 aynı-lisans
koşulu ve kişisel kelimelerin dış servise gitmemesi kuralı nedeniyle ayrı onay ister.

## 5. İçerik stratejisi

| İçerik | Karar önerisi |
|---|---|
| 1.000 İngilizce başlık kelime ve id'ler | **Koru.** Id'ler değişmez, yeniden numaralanmaz. NGSL atfı eklenir. |
| İngilizce örnek cümleler | **Koru, dondur** — ürün sahibinin üretim beyanı + özgünlük örneklemi geçerse. Bunlar çekirdeğin parçası; her dil paketinin örnek çevirisi bu cümleden türetilir, bu yüzden **lisansı diğer dillerin üretiminden önce** temizlenmelidir. Beyan verilemezse: Phase 3B'den önce belgelenmiş bir süreçle özgün yeniden üretim (toplu yeniden üretim bu görevde yapılmadı). |
| Türkçe anlam ve örnek çevirileri | Durum `prototype` kalır; aynı beyan + bağımsız Türkçe dil incelemesi olmadan `verified` olmaz. |
| CEFR etiketleri | Yöntem belgelenene kadar "yaklaşık zorluk" kabul edilir; doğrulanmış CEFR iddiası yapılmaz. |
| Harici zenginleştirme | Kapalı kalır (zaten erişilemez). |

**Anlam değişikliği ve ilerleme:** ilerleme İngilizce kelime id'sine bağlıdır
(`wordProgress[wordId]`). Yazım/ton düzeltmesi aynı `senseId` ile yapılır. Bir kelimenin
**anlamı esaslı değişiyorsa** (başka bir sense), eski id **emekliye ayrılır** (çekirdekte kalır,
yeni derslere girmez, eski ilerleme kaydı korunur ama yeni anlama taşınmaz) ve yeni anlam
**yeni bir id** alır. Ayrıntı: `docs/language-architecture.md` §8.

## 6. Ne şimdi güvenle üretilebilir, ne beklemeli

| Güvenle başlanabilir | Beklemeli |
|---|---|
| Phase 3B üretim hattı ve doğrulayıcı (içerikten bağımsız) | Örnek **çevirileri** (es/pt-BR/fr/de) — İngilizce örnek cümlelerin lisansı temizlenene kadar |
| Kelime **anlamları** (tek kelimelik karşılıklar: olgusal, İngilizce başlık kelimeden bağımsız üretilebilir) — belgelenmiş araç ve inceleme ile, `draft` durumunda | Herhangi bir dilin `verified` / yayın durumu |
| NGSL atıf metninin hazırlanması | Türkçe paketin `verified` yapılması |

## 7. Doğrulama komutları

- `npm run validate:release-content` — ticari yayın kapısı; engel varken **exit 1**
  (bugünkü dürüst durum).
- `npm run test:content` — Phase 3B paket hattı ve harici servis sınır testleri.
- `npm run test:language` — kayıt sistemi yayın politikası.
