# İçerik Kaynakları ve Lisans Doğrulaması (Phase 3A, güncelleme Phase 3B.0)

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

## 0. Phase 3B.0 güncellemesi (2026-12-17)

§1 ve §3, Phase 3A'nın (2026-12-16) git'e dayalı bulgularıdır. 2026-12-16'daki köken
araştırması onları **Claude Code oturum kayıtlarıyla** genişletti. Güncel durum bu bölümdür.
Hiçbir lisans sorunu kapanmadı; kökeni belgelenen içerik "üretim yöntemi kanıtlı" demektir,
"hukuken temiz" değil.

### 0.1 Mevcut 1.000 kelimenin kökeni — kanıt

Kaynaklar: git geçmişi (`91920b9` … `fab86ee`), yerel Claude Code oturum günlüğü
(2026-04-09 → 2026-11-30, içerik işlerinde `claude-sonnet-4-6`; sırlar maskelendi). Erişilemeyen:
2026-03 oturum kayıtları (yerelde yok), ChatGPT konuşmaları (yerelde yok), Claude Mem (yok).

| Alan | Kanıtlı (araç + tarih) | Kökeni belirsiz | Kayıt |
|---|---|---|---|
| İngilizce örnek cümle | **997** — Claude Sonnet 4.6, Claude Code (`Write`/Bash heredoc), 2026-04-24 → 05-26. id 480 ve 502 dahil: 2026-04-24 20:36–20:37'de Bash heredoc ile yazıldı (kaçışlı kesme işareti farkı) | **3** — id 1 (pencil), 7 (car), 441 (infection): ilk kez kullanıcı isteminde öneri olarak geçiyor (2026-05-16, 05-26) | `content/core/senses.csv` → `exampleOrigin` (`claude-documented` / `unknown`) |
| Türkçe anlam | **817** — Claude (Nisan sonrası commit'ler + oturum) | **183** — 2026-03 ilk setten (`91920b9`) değişmeden kalan | `content/packs/tr/senses.csv` → `source` (`claude-code-2026` / `legacy-2026-03`) |
| Türkçe örnek çevirisi | **1.000** — Claude, 2026-05-03 ve sonrası | 0 | aynı dosya; `legacy-2026-03` satırlarında not: "exampleTranslation source: claude-code-2026" |
| İngilizce başlık kelime | 701 (NGSL ile seçim 500, Claude'a konu/seviye istemiyle 201) | 299 Mart kelimesi (temel kelimeler; liste kaynağı kayıtsız) | `sourceId` (`ngsl-1.2` 781 / `editorial` 219) |
| `level` | 701 | 299 (`unknown-2026-03`) | `levelOrigin` |
| CEFR | 1.000 — Claude tahmini (istemle), dış liste yok | 0 | `cefrBasis = ai-estimate` (1.000/1.000) |

- **Ürün sahibi beyanı (destekleyici kanıt, eşleştirilmedi):** 2026-03-13'te ChatGPT ile
  300 kelimelik (100/100/100) bir JSON/CSV hazırlandı. Dosya bulunamadığı için 183 anlamla
  eşleştirilemedi; kaynak belirsiz kalır.
- **Kopyalama taraması:** 32 cümlelik tabakalı örneklemde birebir web eşleşmesi yok. Bu,
  özgünlük kanıtı değil; yalnızca kopyalamaya dair pozitif kanıt bulunamadığını gösterir.
- **level ↔ CEFR:** tam bant eşlemesi (easy = A1/A2, medium = B1/B2, hard = C1/C2), iki dönemde
  de. **CEFR-J 1.6 ile karşılaştırma (yalnızca referans):** 861 kelime eşleşti; 383'ü aynı
  seviye (%44), 761'i bir bant içinde; 139 kelime CEFR-J'de yok; eşleşenlerden 45'i bizde
  C1/C2 (CEFR-J yalnızca A1–B2 kapsar). Sonuç: CEFR etiketleri "yaklaşık zorluk"tur;
  doğrulanmış CEFR iddiası yapılmaz.

### 0.2 Kaynak kaydı (yeni kaynaklar dahil)

Makine tarafından okunan kayıt: `content/sources/sources.json` (sha256 + boyut;
`npm run sources:verify` CI'da).

| Kaynak | Sürüm / sha256 | Lisans (birincil kaynaktan) | Karar |
|---|---|---|---|
| NGSL 1.2 | `2098bab8…` — yerel dosya resmî `/s/NGSL_12_stats.csv` ile **byte byte aynı** (2.809 lemma, Nisan 2023) | CC BY-SA 4.0. Ticari kullanım lisansın kendisinden; sitede "Permissions beyond the scope of this license may be available at charlie-browne.com" | `selection`; atıf uygulamada (Ayarlar → Kaynaklar ve Lisanslar). **ShareAlike yükümlülüğü açık** (aşağıda) |
| NGSL-GR 1.0 (Browne & Culligan, 2024) | `5c4f7bb8…`, `/s/NGSL-GR_rank.csv` — 50 ek satır + 5.000; NGSL'in 2.808/2.809'unu içerir | CC BY-SA 4.0 | Depoda `content/sources/NGSL-GR_1.0_rank.csv`; `reference-only`. Seçime açmak lisans incelemesi ister |
| CEFR-J Wordlist 1.6 (Tono, 2020-03-24) | `c837d2c0…` (zip, tek xlsx; ALL sayfası 7.801 madde, A1–B2) | **Çelişkili:** "free of charge for research and education as well as for commercial use, provided that appropriate citations are made" **ve** "In the case of commercial use, the necessary expenses will be charged after separate consultation." | **Yalnızca referans.** Depoya girmez (gitignore'daki önbellek), uygulamaya girmez, sıralamayı etkilemez. Akademik doğrulama iddiası yok |
| Open English WordNet 2026 (2026-12-11) | indirilmedi (JSON ~9 MB) | CC BY 4.0 ("derived from Princeton WordNet by the Open English Wordnet Community"); sayfada Princeton lisans metni yer almıyor | `not-used`; veritabanı paketlenmedi. Kullanılırsa Princeton WordNet lisans bildirimi de eklenmeli |
| NGSL Business / Academic (NAWL) / TOEIC / Fitness | — | — | Yalnızca gelecekteki aday kaynaklar; bu aşamada indirilmedi |

### 0.3 Açık yayın engelleri (kapanmadı)

1. **NGSL ShareAlike kapsamı:** NGSL'den türetilmiş seçim listesinin (ve onu içeren çekirdeğin)
   aynı lisansla paylaşılması gerekip gerekmediği — **hukuki inceleme**. Gizlenmedi; uygulamadaki
   atıf metni lisansı adıyla gösteriyor.
2. **3 örnek cümle (id 1, 7, 441)** ve **183 Türkçe anlam:** kökeni belirsiz →
   Phase 3B.1 hedefli düzeltme listesi (`docs/content-inventory.md` §4). Bu satırlar
   `reviewed`/`verified` yapılamaz (`UNKNOWN_ORIGIN` hata kodu).
3. **AI çıktısı:** Anthropic koşulları çıktı haklarını kullanıcıya bırakır ("if any"); doğruluk
   ve üçüncü kişi hakları için garanti değildir. Hukuki teyit açık.
4. Ticari yayın kapısı: `npm run validate:release-content` → exit 1; EAS `production` ve
   `testflight` profilleri bu kapıdan geçmeden build almaz (`docs/vocabulary-pipeline.md` §8).
5. **Gloss özgünlüğü (pilot bulgusu):** bağımsız AI incelemesi pilotta bir gloss'u (s1013)
   Cambridge tanımına neredeyse birebir buldu ve birkaçını öğrenci sözlüklerine yakın buldu;
   hepsi yeniden yazıldı. Ölçekli üretimden önce sözlüklere karşı otomatik benzerlik kontrolü
   gerekir (`docs/vocabulary-pipeline.md` §10).

### 0.4 NGSL ve NGSL-GR: ShareAlike kapsamı, atıf ve dağıtım stratejisi (Phase 3B.1)

> Bu bölüm mühendislik değerlendirmesidir, **hukuki görüş değildir**. Karar verilmedi; kaynak
> kodu veya özel içerik açık kaynak yapılmadı ve yapılması önerilmiyor.

**Lisans:** her iki liste CC BY-SA 4.0 (NGSL 1.2: Browne, Culligan & Phillips; NGSL-GR 1.0:
Browne & Culligan). NGSL-GR bugün yalnızca referans (`use: reference-only`); seçimde
kullanılırsa aşağıdaki analizin aynısı ona da uygulanır.

**WordSwipe'ta katmanlar:**

| Katman | Ne | NGSL'den mi? | Uygulamada mı? |
|---|---|---|---|
| Kaynak dosya | `NGSL_1.2_stats.csv`, `NGSL-GR_1.0_rank.csv` (değiştirilmemiş kopya) | Evet, kopya | Hayır (yalnızca depo; depo özel) |
| Seçim | Çekirdekte 781 başlık kelime NGSL'den; `sourceRank` sütunu sıra numarası | Seçim + sıra | Kelimeler evet; sıra/frekans **hayır** (`vocabulary.ts`'te yok) |
| Öğretim içeriği | Gloss, örnek cümle, seviye, CEFR tahmini, çeviriler | **Hayır** (NGSL cümle, tanım veya çeviri içermiyor) | Evet |

**ShareAlike neye uygulanır (lisans metnine göre):** yalnızca lisanslı materyalden türetilen
ve telif / benzer haklar gerektiren "Adapted Material"a (Bölüm 1(a), 3(b)). Tek tek İngilizce
kelimeler esere konu değildir. Açık sorular:
1. 781 kelimelik **seçim**, NGSL'in seçim/düzenlemesinden uyarlama sayılır mı?
2. Liste bir veritabanı hakkına (AB *sui generis*) konu ise, lisansın Bölüm 4'ü veritabanı
   içeriğinin "önemli bir kısmının" kendi veritabanına alınmasını uyarlama sayar; bu durumda
   SA **o veritabanına** (kelime listesi) uygulanır, örnek cümle/çeviri gibi ayrı eserlere
   değil.
3. CC 4.0, uyarlanmış materyali bağımsız eserlerle aynı üründe bir araya getirmeyi tek başına
   uyarlama saymaz; öğretim içeriği NGSL'den türemediği için SA'nın ona uzanmaması beklenir.
   Bu bir beklentidir, teyit edilmedi.

**Atıf gereksinimi (Bölüm 3(a)) ve bugünkü durum:**

| Gereken | Uygulamada (Ayarlar → Kaynaklar ve Lisanslar) |
|---|---|
| Eser sahipleri | Var (Browne, Culligan & Phillips) |
| Lisans adı ve bağlantısı | Var (CC BY-SA 4.0, bağlantı) |
| Kaynak bağlantısı | Var (NGSL sayfası) |
| Değişiklik bildirimi | Var ("yalnızca kelime seçimi için kullanıldı; tanım, örnek ve çeviriler NGSL'den değil") |
| Garanti reddi | Lisans metninde; bağlantı yoluyla |

Mağaza açıklamasında atıf gerekip gerekmediği (Bölüm 3(a)(2) "makul biçimde") hukuki inceleme
listesinde.

**Dağıtım stratejisi seçenekleri (karar verilmedi):**
- **A — Bugünkü durum:** atıf uygulamada; hukuki inceleme SA'nın uygulamaya veya içeriğe
  uzanmadığını teyit ederse ek işlem yok.
- **B — İnceleme SA'nın seçim listesine uzandığını söylerse:** yalnızca NGSL'den türeyen
  kelime listesi (başlık kelime + kaynak sıra numarası; öğretim içeriği hariç) CC BY-SA 4.0 ile
  ayrı bir dosya olarak yayımlanır. Uygulama kodu, örnek cümleler, gloss'lar ve çeviriler bu
  kapsamda **değildir**.
- **C — Kaçınma:** kelimeleri NGSL olmadan yeniden seçmek. Önerilmez: frekans tabanlı seçim
  kaybolur ve 3.000 hedefi doğrulanmış kaynaksız kalır.

**3.000 hedefi:** NGSL-GR'nin seçime açılması (motor sayısı: 2.882'den 3.000'e) aynı hukuki
incelemeye bağlıdır. Dolgu veya kaynağı doğrulanmamış kelime kullanılmaz. CEFR-J yalnızca
referanstır (ticari koşulu çelişkili).

**Hukuki incelemeye gidecek sorular:** (1) seçim listesi uyarlama mı; (2) veritabanı hakkı ve
Bölüm 4; (3) mağaza metninde atıf; (4) Japonya ve AB'de lisansın uygulanması; (5) NGSL-GR
için aynı yanıtlar; (6) seçenek B gerekirse yayın biçimi.

---

## 1. Özet

> Phase 3A durumu (2026-12-16). Güncel köken ve kaynaklar: §0.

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
