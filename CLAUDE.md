# WordSwipe – Claude Working Rules

## İletişim Dili
Kullanıcıya dönük **tüm** iletişim Türkçe: ilerleme bildirimleri, analizler, ajan
sonuçlarının özetleri ve nihai teslimat raporları.

İngilizce kalır: kod, değişken/fonksiyon isimleri, teknik terimler, dosya ve yol isimleri,
komutlar, Git commit mesajları ve PR açıklamaları.

Bu kural alt-ajanların **kullanıcıya iletilecek** çıktıları için de geçerlidir; ajanlar arası
teknik raporlar İngilizce olabilir.

## Scope
Sadece bu repo içinde çalış.
Alakasız klasörlere, eski proje kopyalarına, Flashcard klasörlerine, Drive kopyalarına veya dış projelere dokunma.

## Product Overview
WordSwipe bir İngilizce kelime öğrenme uygulamasıdır.

> **Tarih kaydı.** Aşağıdaki akış Global öncesi üründür. Aktif ürün kapsamı yalnızca
> `docs/wordswipe-global-roadmap.md`'dir (dört özellik; yeni ana öğrenme modu yok).

Temel kullanıcı akışı:
1. Kullanıcı önce seviyesini seçer
2. Sonra öğrenmek istediği kelime sayısını seçer
3. Ders başlar
4. Önce seçilen kelime sayısı kadar kelime flashcard olarak gösterilir
5. Sonra bu kelimeler quiz/test olarak sorulur
6. Doğru ve yanlış sonuçlara göre kelimeler kelime havuzunda ayrışır
7. Doğru bilinen kelimeler ve zorlanılan kelimeler ayrı takip edilir
8. Kullanıcı daha sonra öğrendiği kelimelerle Sentence Builder içinde cümle kurar
9. Bu cümle local rules + AI (varsayılan model `gpt-6-luna`) ile analiz edilir
10. Sonuç olarak verdict, feedback, correction/example, XP ve ilerleme etkileri belirlenir

## Current Priorities

**Aktif yol haritası: `docs/wordswipe-global-roadmap.md`** (WordSwipe Global, ürün sahibi
kararı 2026-12-15). Ürün dört özelliktir: Kartlar, Quiz, Eşleştir (Word Match), Kelimelerim.
Cümle Kur / AI analizi, Akıllı Tekrar, Zorlu Kelimeler ve Kelime Havuzu ayrı mod olarak,
Word Hunt, zorunlu ders sonu Quiz'i, günlük ders sınırı ve öğrenme için ödüllü reklam **UX'ten
kaldırıldı**; kodları ve verileri korunur, silinmez. Fazlar arasında otomatik geçiş yoktur.

Phase 4 (Gamification & Engagement: kalıcı Level, unvan/rozet, çevrimdışı haftalık Pratik
Ligi, XP ekonomisi güvenliği) ürün sahibince **karara bağlandı ama geliştirilmedi**
(2026-12-16). Kesin eşikler ve ödüller o fazda belirlenir; tamamlanmış özellik gibi anlatma.

Aşağıdaki Sentence Builder ve SRS öncelikleri **tarih kaydıdır**; o kodlar korunur ve bu
dosyadaki kuralları (structural fail, correction trust, XP gating) geçerliliğini sürdürür,
ama aktif geliştirme kapsamı değildir.

1. **Sentence Builder**
   - sentence evaluation
   - grammar validation
   - target-word validation
   - correction reliability
   - LanguageTool: varsayılan mimaride **kapalı** (aşağıya bak)
   - verdict / XP / success gating

2. **SRS / Word Progression**
   - word progression logic
   - review scheduling
   - difficult words
   - learned words
   - Sentence Builder → SRS integration

## Hard Constraints
- UI redesign yapma unless explicitly asked
- Alakasız refactor yapma
- Gereksiz dosya taşıma / yeniden adlandırma yapma
- Değişiklikleri minimum ve kontrollü tut
- İstenen feature dışındaki davranışları bozma

## Core Product Rules
- Yanlış correction, hiç correction göstermemekten daha kötüdür
- Yapısal grammar hataları asla success sayılmamalı
- Güvenilmeyen correction gösterilmemeli
- Correction güvenli değilse safe example sentence göster
- AI, local rules (veya yapılandırılmışsa LanguageTool) kaynaklı structural fail’i override edemez
- Target word eksikse veya temelden yanlış kullanılmışsa fail olmalı
- Typo / punctuation ile structural grammar hataları aynı şekilde ele alınmamalı
- Structural grammar errors must not receive XP

### Quiz scoring politikası — KARAR VERİLDİ (2026-11-28), Sprint 7'de uygulandı

| Durum | XP | Seri (streak) |
|---|---|---|
| İlk denemede doğru | **Kazandırır** (+5, seri bonusu yalnızca lesson'da) | **Kazandırır** |
| İlk denemede yanlış | — | **Sıfırlanır** |
| Aynı sorunun retry cevabı (yanlış sonra doğru) | **Kazandırmaz** | **Kazandırmaz** |

Sonraki **bağımsız SRS tekrarları** bu kuralın dışındadır; kendi öğrenme ve ödül politikasına
tabidir. Bu, Phase 2–3'te belgelenen üç okumadan **A okumasıdır**.

Uygulama (Sprint 7, `docs/automation-workflow.md` § 7d Pilot 2 planıyla):
- Kural tek yerde: `src/utils/quizScoring.ts` → `computeAnswerXp`; testleri
  `scripts/quiz-test.ts` P1–P4 (kırmızı: 6 başarısız, mevcut davranışın birebir
  çıkarımına karşı).
- XP yalnızca `AWARD_QUIZ_XP` ile ödenir; reducer bir kelimeyi **günde bir kez** öder
  (`quizXpWordIds`, yeniden açılışta korunur). Results "tekrar" ve aynı gün yeniden quiz
  ikinci kez XP getirmez.
- `QuizScreen` cevabı `attemptRef` ile senkron kilitler: çift dokunma veya aynı karede
  yanlış→doğru, ilk deneme sayılamaz ve soruyu iki kez ilerletemez.
- Oturum içi tekrar soru (`reask`) pratiktir: XP, SRS ve skor yok.

### Öğrenme motoru — Sprint 7'de uygulandı

Tam kayıt: `docs/learning-engine.md`. Bozulmaması gereken kurallar:
- Tek doğru cevap ≠ öğrenildi. Mastery `masteryOf` ile **türetilir**, saklanmaz;
  sonraki hata onu geri alır.
- Takvimi yalnızca **due (veya new)** bir başarı ilerletir; erken başarı sadece sayaç ve
  kanıt ekler.
- AI kesintisi, kota veya fallback **SRS hatası değildir** (`sentenceSrsAction` → `null`).
  Doğrulanmış SB başarısı `use` kanıtıdır.
- Tekrar kuyruğunun kapasitesi hiçbir due kelimeyi düşürmez veya "yapıldı" saymaz.
- Gün hesabı takvim günüyle (`dayString(now, offset)`) yapılır, `now − 24 saat` ile değil.
  Saklanan gün geri gitmez. Günlük bir bayrağı veya sayacı yazan her reducer önce
  `rollDay` çalıştırır; yoksa gece yarısından sonra konan bayrak bir sonraki cevapta silinir.
- Kalıcı şema `SCHEMA_VERSION`'dır. Migrasyon idempotenttir, sahte geçmiş üretmez ve
  yükseltmede bir kez yedek alır.

### İş modeli ve ücretli AI — KARAR VERİLDİ (2026-12-01), Sprint 6'da uygulandı

Tam kayıt: `docs/product/monetization.md`. Teknik karşılığı:
`docs/subscription-architecture.md`.

- **Free:**
  - Flashcard, Quiz, SRS, **yerel** Sentence Builder kontrolü ve hazır (statik) AI örnekleri.
  - **Hiçbir koşulda** ücretli OpenAI/DeepL çağrısı üretmez.
- **Premium:** Free + AI ayrıntılı analiz + reklamsız + kontrollü kota.
  - Kota varsayılanı 50/gün, abonelik başına (`src/config/premiumPolicy.ts`).
  - Sunucudan değiştirilebilir; nihai ticari limit değildir.
  - Paywall sayıyı yalnızca `GET /api/entitlement/policy`'den gösterir; alamazsa sayı
    vermez. İstemcide derlenmiş bir limit pazarlanmaz.
- **Geçersiz politikalar:** Free günlük AI hakkı ve sınırsız Premium AI. "Sınırsız AI"
  denmez.
- **Yetki kaynağı:** Premium yetkisi **yalnızca sunucuda** belirlenir. Sunucu App Store
  imzalı işlemi ve App Store Server API'yi doğrular.
  - İstemcinin `isPremium`'u, kullanıcı ID'si veya çıplak transaction ID'si hiçbir ücretli
    çağrıyı açmaz.
  - Kimlik bilgisi, store veya fiyat eksikse ücretli AI **kapalı** kalır (fail-closed).
  - Sandbox satın alımı production yetkisi vermez: strict varsayılan yalnızca
    `Production`. Sandbox açılırsa (App Review/TestFlight için operatör kararı) ayrı kota
    ve ayrı USD bütçesi (`sbx:`, `SANDBOX_*`) kullanır; Production kaydını ezemez.
- **Pazarlama dili:**
  - Planlanan özellikler (Conversation, Roleplay, Voice…) mevcut fayda gibi pazarlanmaz.
  - Fiyat yalnızca StoreKit'ten gelir; uydurma fiyat veya indirim yok.
- **Veri:** Cümle, token, JWS ve transaction verisi loglara ve analitiğe yazılmaz.
- **Regresyon kapısı:** `npm run test:entitlement`.
  - Bu süitteki case'leri silmek veya gevşetmek `src/` değişikliğiyle aynı onay kapısına
    tabidir.

## Architecture Direction
Sentence Builder için tercih edilen sıra (Sprint 6.2, 2026-12-03 — **Local + GPT-6 Luna**):
1. local pre-validation
2. AI evaluation
3. strict merge layer
4. correction validation gate (backend'de yerel `assessCorrection`; istemcide aynısı)
5. XP / success / SRS gating

**LanguageTool varsayılan olarak kapalı.** Public API'ye (`*.languagetool.org`) hiçbir yoldan
istek gitmez: backend `LT_API_URL` tanımsız/boşsa veya public API'yi gösteriyorsa LT'yi
kapalı sayar (`resolveLanguageToolUrl`), istemcide `LT_API_URL` boş. Kapalı LT **arıza
değildir** — loglanmaz, fallback sayılmaz. Kod lisanslı / self-hosted bir uç nokta için
korunuyor; açılırsa structural floor ve düzeltilmiş cümlenin LT kontrolü yeniden devreye
girer — ama önce consent metni ve `privacy.html` değişmeli. Ölçüm ve gerekçe:
`docs/subscription-architecture.md` § 15.

## Source of Truth
Backend mümkün olduğunca şu alanlarda source of truth olsun:
- final verdict
- correction trust
- XP eligibility
- success / fail decision

Frontend ağırlıklı olarak:
- sonucu render etsin
- backend verdict’e göre gating uygulasın
- sadece gerektiğinde hızlı local pre-check yapsın

## Workflow Rules
Kod yazmadan önce:
1. gerçek runtime flow’u incele
2. ilgili dosyaları belirle
3. mevcut davranışı kısa özetle
4. root cause’u açıkla
5. istek birden fazla okumaya açıksa hepsini söyle — sessizce birini seçme
6. daha basit bir yol görüyorsan söyle, gerekiyorsa itiraz et
7. “bitti”nin ölçütünü baştan yaz: hangi komut, hangi çıktı

Hata düzeltiyorsan önce hatayı gösteren testi yaz, sonra geçir. Testin düzeltmeden önce
gerçekten **başarısız olduğunu gör** — yoksa neyi koruduğunu bilmiyorsun. `scripts/srs-test.ts`
bunun canlı örneği: Sprint 7'ye kadar 57 testi üretim reducer'ının **kopyasını** test ediyordu ve
sapmayı yakalayamıyordu (silinmiş bir action'ı test etmeye devam etti). Sprint 7'de yalnızca
üretim koduna karşı yeniden yazıldı; değişmemiş reducer'a karşı 115 testten 42'si kırmızıydı.

Kod yazarken:
- hangi dosyaların değiştiğini net söyle
- değişiklikleri odaklı tut
- geniş rewrite yapma
- kendi değişikliğinin yetim bıraktığı import/değişken/fonksiyonu temizle
- önceden var olan ölü kodu silme — gördüysen söyle, dokunma
- mevcut stile uy, kendi tercihin farklı olsa bile

Koddan sonra:
- ne değiştiğini özetle
- neden gerektiğini açıkla
- riskleri yaz
- test case öner

## Bağlam maliyeti — ölçülmüş kurallar

Fatura taze input'ta değil, **her istekte yeniden okunan bağlamda**. Ölçüldü (2026-11-29,
Phase 5): ana oturum 614 istekte 178,5 M cache_read, istek başına ortalama 304 K bağlam.
Kalıcı her ek, kalan **her** isteği pahalılaştırıyor. Ayrıntı: `docs/automation-workflow.md`
§ 7g.

- **`ToolSearch` yalnızca `select:<ad>` ile.** Anahtar kelime aramasının getirdiği şemalar
  oturum boyunca bağlamda kalır. Ölçüldü: araç şemaları 56.121 → 132.275 karaktere çıktı
  (**+19,5 K token/istek**), yüklenenlerin çoğu hiç çağrılmadı, ve tek bir anahtar kelime
  çağrısı bir defada 10 araç ekledi. İhtiyacın olan aracın adını biliyorsan `select:` ile
  al; bilmiyorsan dar bir sorgu ve düşük `max_results` kullan.
- **LSP referans sayıları `grep` ile çapraz doğrulanmadan tamamlanmış sayılmaz.** Ölçüldü:
  `generateQuiz` için `LSP` aracı **3** referans bildirdi, `grep` **16** buldu;
  `scripts/quiz-test.ts`'in tamamı atlandı (sunucu dosyaları tembel açıyor, `tsconfig.json`
  yalnızca `expo/tsconfig.base`'i genişletiyor). Bu, `find-polluter.sh` ve `impeccable
  detect` ile aynı **yanlış-temiz** sınıfı: eksik sonuç "temiz" diye okunuyor. İmza
  değiştiren biri bu sayıya güvenirse quiz regresyon kapısını kırar.

- **Aynı dosyayı gerekmedikçe tekrar okumaz.** Bir kez okuduğun dosya bağlamda duruyor;
  ikinci okuma onu ikinci kez ödetir. Diskte değiştiyse veya yalnızca bir bölümü gerekiyorsa
  oku.
- **Yalnızca işe yarayan Skill'i yükle.** Her Skill gövdesi bağlama kalıcı girer.
- **Tamamlanmış test ve analizi sebepsiz tekrarlamaz.** Kapılar bir kez yeşilse sonucu
  aktar; kodda değişiklik olmadıkça yeniden koşturma. (Değişiklik olduysa
  `verification-before-completion` zaten yeniden koşmayı emrediyor — o kural üstündür.)
- **Alt-ajan raporları kısa ve kanıta dayalı.** Dosya:satır ve komut çıktısı; anlatı değil.
- **`bashOutputMaxChars` (şu an 12.000) eşiğini aşabilen test/inceleme çıktısını
  önizlemeden okumaz.** Eşik aşılınca satır içinde yalnızca çıktının **başı** (~2 KB)
  kalır, test süitlerinin pass/fail özeti ise **sonundadır**. Ölçüldü (2026-11-29): en
  büyük kapı `test:grammar` 7.690 karakter — 12.000'de %64, yani bugün güvenli; 8.000'de
  **%96** idi ve `scripts/grammar-stress-test.ts`'e birkaç case eklemek özeti gizleyecek
  durumdaydı. Kapı çıktısı büyürse ya `| tail -40` kullan ya da kaydedilen dosyayı `Read`
  et. Bu bir **yanlış-temiz** kapısıdır; önizlemeye bakıp "geçti" deme.
- **Kapı sonucunu gerçek çıkış kodundan doğrular.** `$?` bir pipe'tan sonra son
  komutun kodudur; süitin kendi kodu için `${PIPESTATUS[0]}` kullan ya da komutu
  pipe'sız koştur. Satır içinde gördüğün "pass" satırları çıkış kodunun yerine geçmez.
- **Compaction öncesi kritik durumu koru.** Verilmiş kararlar, tamamlanan görevler ve açık
  sorunlar özetin içinde kalmalı; bunlar kaybolursa yeniden araştırma maliyeti tasarrufu
  aşar.

## Ajan model politikası — dinamik yükseltme

Beş ajanın kalıcı varsayılanı frontmatter'da (`model` + `effort`, 2026-11-29'da kullanıcı
onayıyla): `app-developer` sonnet/high, `test-engineer` sonnet/medium,
`ios-build-engineer` sonnet/high, `mobile-qa` sonnet/medium,
`code-security-reviewer` opus/high.

Varsayılan ucuz olandır; zorluk arttığında **koordinatör çağrı bazında yükseltir**
(`Agent` aracının `model`/`effort` parametreleri frontmatter'ı geçersiz kılar). Ölçüt:

| Görev | Model |
|---|---|
| Rutin kodlama, test, QA | Sonnet |
| Basit erişim ve envanter kontrolü | Haiku |
| Karmaşık hata çözümü, kritik güvenlik kararı | Opus |
| Büyük mimari denetim | Fable (gerektiğinde) |

`Agent` aracı `effort`'u yalnızca kullanıcı veya bu dosya açıkça isterse kullanmayı
emrediyor; yukarıdaki tablo o açık yetkidir. Yükseltmeyi gerekçesiyle söyle.

## Quality First — token politikası

Birinci öncelik kalite, doğruluk, güvenlik ve görev başarısı; token tasarrufu **ikinci**.

- Karmaşık görevde model/effort yükseltmekten kaçınma; gerekirse beş ajanın tamamını kullan.
  **Öncelik:** `Uzman Ajanlar`'daki *en az sayıda ajan* varsayılandır; görev gerçekten
  bağımsız parçalara ayrılıyorsa genişletmek serbesttir, gerekçesini söyle.
- Gerekli dosya okumasını, derin analizi, güvenlik kontrolünü ve test kapsamını kısmak
  tasarruf değildir.
- Kritik çıktıyı ve hata detayını kesme.
- `autoCompactWindow` ve `bashOutputMaxChars` **geri alınabilir pilot** değerlerdir, katı
  sınır değil. Bilgi kaybına veya yeniden araştırmaya yol açıyorlarsa değeri yükseltmeyi
  öner. Değeri kendin yükselttiysen **raporla**; ayarı tamamen kaldırmak kullanıcının
  onayladığı bir yapılandırmayı geri almaktır, **sor**.
- Ajan model optimizasyonu kaliteyi düşürüyorsa güçlü modele dön.
- Kalite kaybettiren hiçbir optimizasyon kalıcı olmaz.

Ölçüt daha az token değil: **aynı veya daha yüksek kalitede iş üretirken gereksiz tüketimi
azaltmak.**

## Quality Standard
Tek tek hack/patch biriktirme.
Mümkünse tekrar kullanılabilir, kategori bazlı ve sürdürülebilir çözüm üret.
Belirsizlik varsa tamam olmuş gibi davranma; açıkça söyle.

İstenmeyen hiçbir şey ekleme: özellik, soyutlama, konfigürasyon seçeneği, imkânsız durum
için hata yakalama. Tek kullanımlık kod için soyutlama açma.

İstisna: yukarıdaki regresyon testi kuralı bu maddeden muaftır. Hata düzeltmesinin testi
"istenmeyen ekleme" değildir; düzeltmenin kanıtıdır.

Yukarıdaki “kategori bazlı çözüm” kuralı **tekrar eden** problemler içindir (ör. gramer
kuralları, kelime veri doğrulaması); tek seferlik bir düzeltmeyi genelleştirme gerekçesi
değildir. İkisi çatışırsa somut problemi çöz, genellemeyi öner.

## Uzman Ajanlar

Tanımlar `.claude/agents/` altında. Ana oturum koordinatör olarak çalışır; göreve uygun **en az sayıda** ajanı çağırır. Küçük işler için ajan açma — doğrudan yap.

| Ajan | Ne zaman |
|---|---|
| `app-developer` | RN/Expo uygulama kodu: Flashcard, Quiz, SRS, Sentence Builder, ekranlar, XP |
| `ios-build-engineer` | Xcode, CocoaPods, native linking, `xcodebuild`/`simctl`, build logları |
| `mobile-qa` | Simulator'da gerçek ekran testi (Mobile MCP ile tap/swipe/yazma) |
| `test-engineer` | `tsc`, quiz/SRS/gramer/kelime test paketleri, regresyon |
| `code-security-reviewer` | Salt okunur inceleme: regresyon riski, backend yetki, IAP, sırlar |

Çağırma kuralları:
- Bağımsız **incelemeleri** paralelleştir; aynı dosyayı değiştirecek ajanları asla eş zamanlı çalıştırma.
- `mobile-qa` simulator'ı tek başına kullanır — başka bir ajan build/install yaparken çalıştırma.
- Ajanlar arası çelişkiyi kanıtla çöz. Aynı komut tekrar tekrar başarısız oluyorsa komutu yineleme, kök nedeni araştır.
- **Yükleme asimetrisi — 2026-11-28'de ölçüldü.** Yeni başlatılan bir ajan, `.claude/agents/*.md` tanımını **diskten taze** okuyor (aynı oturumda eklenen `Skill` aracı havuzunda göründü). Ama `CLAUDE.md` ajana **oturum başındaki hâliyle** enjekte ediliyor: oturum içinde yaptığın `CLAUDE.md` değişikliği alt-ajana **ulaşmaz**.
- Pratik sonuç: bu dosyayı değiştirdikten sonra kuralın ajanda geçerli olmasını istiyorsan ya oturumu yeniden başlat, ya ajana kuralı görev metninde ver, ya da ona `CLAUDE.md`'yi diskten okumasını söyle. İlk olumsuz probe sonucunu kesin kabul etme, tekrarla.

Tam akış: `docs/automation-workflow.md`

## Faz kalite kapıları ve otonom QA — 2026-12-16 kararı

Her faz sonunda **fiziksel iPhone testi ve manuel cihaz onayı zorunlu değil**; bu karar önceki
"faz sonu cihaz değerlendirmesi" hükümlerinin yerine geçer. Tam metin:
`docs/wordswipe-global-roadmap.md` → "Geliştirme ve QA politikası".

- **Koordinatör (ana oturum):** kapsam ve mimari bütünlük, görev dağıtımı, dosya sahipliği,
  bulguların kapanması, kabul kriterleri, teslimat raporu.
- **`app-developer`:** faz kodu, mevcut mimari ve Design System v2, regresyon testleri; QA ve
  güvenlik bulgularını düzeltir.
- **`mobile-qa`:** her fazın değişen akışlarını simülatörde **gerçek etkileşimle** doğrular
  (açılış, geçişler, dört özellik, Profil/Ayarlar, dil değişikliği, kalıcılık, hızlı/tekrarlı
  dokunuş, açık/koyu tema, büyük yazı, erişilebilirlik ağacı); ekran görüntüsü alır. Kaynak
  kod okumak yetmez. Bulguyu kendisi düzeltmez, iletir; düzeltmeden sonra bağımsız yeniden
  doğrular. **Gerçek cihaz gerektiren davranışa PASS vermez** → NOT TESTED.
- **`code-security-reviewer`:** state/reducer, persistence, migrasyon, XP/ödül ekonomisi, dil
  paketleri, kullanıcı verisi, entitlement, reklam/satın alma, çift işlem ve yarış koşulları.
  Engelleyici bulgu açıkken faz bitmiş sayılmaz.
- **Impeccable:** arayüz değişikliklerinde, Design System v2 ile; launcher yoksa yazılı
  Assessment / Craft Floor / Critique. Çalışan tasarımı baştan kurma.
- **Hafıza:** her anlamlı görevden sonra checkpoint (commit, biten işler, test sonuçları, açık
  sorunlar, sonraki adım, ürün kararları). Kesintiden sonra biten işi yeniden yapma.

Kapılar: kabul kriterleri, `tsc`, regresyon süitleri, CI yeşil, bağımsız `mobile-qa`, riskli
alanda güvenlik incelemesi, arayüzde Impeccable, engelleyici hata yok, checkpoint + rapor.
Cihaz bağlı değil diye faz geçişi bloklanmaz; **sonraki faza otomatik geçiş yine yoktur**.

Fiziksel cihaz yalnızca: simülatörde güvenilmez native davranış, haptics / gerçek VoiceOver /
performans, Sandbox satın alma, AdMob production, büyük kilometre taşları, TestFlight / App
Store öncesi kapsamlı QA. Önerilen noktalar Phase 4, 5 ve 6. App Store hazır olma koşulları
**gevşetilmez**.

## Proje Skills

| Skill | Ne zaman | Kaynak |
|---|---|---|
| `codebase-design` | Modül arayüzü tasarlamak/iyileştirmek, seam yeri kararı, test edilebilirliği artırmak | `mattpocock/skills` @ `bbadaa6`, MIT — detay: `.claude/skills/codebase-design/SOURCE.md` |
| `react-native-best-practices` | RN/Expo performansı: gereksiz render, liste kaydırma, animasyon jank'ı, bellek, TTI, bundle boyutu | `callstackincubator/agent-skills` @ `59e9d17`, MIT — detay: `.claude/skills/react-native-best-practices/SOURCE.md` |
| `react-native-testing` | **Yalnızca** RNTL (`@testing-library/react-native`) bileşen testleri | `callstack/react-native-testing-library` @ `5a05c26`, MIT — detay: `.claude/skills/react-native-testing/SOURCE.md` |
| `systematic-debugging` | Hata, test başarısızlığı, beklenmeyen davranış — düzeltme önermeden **önce** kök neden | `obra/superpowers` v7.0.2 @ `22f0b46`, MIT — detay: `.claude/skills/systematic-debugging/SOURCE.md` |
| `test-driven-development` | Özellik/bugfix öncesi başarısız test tasarımı | `obra/superpowers` v7.0.2 @ `22f0b46`, MIT — detay: `.claude/skills/test-driven-development/SOURCE.md` |
| `verification-before-completion` | "Bitti/geçti/düzeldi" demeden önce kanıt | `obra/superpowers` v7.0.2 @ `22f0b46`, MIT — detay: `.claude/skills/verification-before-completion/SOURCE.md` |
| `impeccable` | Native mobil tasarım değerlendirmesi: görsel hiyerarşi, tipografi, kontrast, dokunma alanları, HIG/Material uyumu | `pbakaus/impeccable` v4.11.1 @ `2fc5e14`, Apache-2.0 — detay: `.claude/skills/impeccable/SOURCE.md` |

Yedisi de `.claude/skills/` altında proje kapsamında duruyor: hiçbiri plugin veya marketplace
üzerinden **etkinleştirilmedi** ve yeni MCP getirmiyor. (Depodaki `.mcp.json`'daki Mobile MCP
ayrı ve dokunulmadı.) İki Callstack, üç Superpowers ve Impeccable 2026-11-28'de kullanıcının
açık onayıyla eklendi.

### `impeccable` sınırları — en iddialı skill, en net sınırlar

Impeccable bir ajana "tasarım direktörü gibi davranma izni" veren güçlü bir ses. Bu depoda
**tavsiye niteliğindedir**; `CLAUDE.md` her maddede üstündür.

- **Yalnızca prose kuruldu.** Upstream'in `scripts/` dizini (~1,73 MB) **kurulmadı**: launcher
  **ilk çalıştırmada native binary indiriyor**, `live-browser.js` (595 KB) tarayıcı
  otomasyonu (web-only), `font-index.json` (1,1 MB) web fontu indeksi. Kurulan 53 dosyanın
  tamamı markdown/lisans — **hiçbiri çalıştırılabilir değil**.
- **Engine indirilmedi.** Davranışı incelendi ve aslında iyi kurgulanmış (resmî GitHub
  releases, sabit sürüm 0.1.31, her indirme `engine-checksums.txt`'e karşı sha256 ile
  doğrulanıyor, üç ayrı noktada fail-closed). Yine de: global cache'e (`~/.impeccable`)
  yazıyor, taze indirilmiş native binary çalıştırmak görev kapsamında yasaklı ve pilot salt
  okunur. `SKILL.md`'nin **kendi** "Launcher unavailable" yolu var — o yolu izle, tekrar
  deneme. Alternatifler (`IMPECCABLE_HOME`, `IMPECCABLE_BIN`) `SOURCE.md`'de.
- **Hook'unu etkinleştirme.** `/impeccable hooks on`, `settings.json`'a hook girdisi
  **yazıyor**. Otomatik hook kurulumu kapsam dışı ve yeni hook onay kapısında.
- **`PRODUCT.md` / `DESIGN.md` yazdırma.** `init` ve `document` depo köküne dosya üretiyor;
  bu bir kapsam değişikliği, tasarım gözlemi değil.
- **Alt-ajan delegasyonu `en az sayıda ajan` kuralıyla sınırlı — ama gerekçeyi doğru kur.**
  `critique` için **çatışma yok**: `critique.md:33` native platformlarda *"Assessment A alone
  … skip both sub-agent gates … complete native method and **carries no degraded banner**"*
  diyor. Yani iOS'ta tek bağlam upstream'in **birinci sınıf** yolu.
  Aynı satır bir **yanlış-temiz uyarısı** da taşıyor: *"Do not run `impeccable detect` on
  native source; its empty result reads as clean."* — `find-polluter.sh` ile aynı sınıf.
  Diğer roller (`finish-reviewer`, `motion-reviewer`, `documenter`, `asset-producer`) için
  çatışma **gerçek**: `critique.md:36` "unavailable"ı *"alt-ajan aracı yok — rahatsızlık
  demek değil"* diye tanımlıyor ve `reference/degraded/*` dosyalarının hepsi *"this harness
  has no subagent capability"* ile açılıyor. Claude Code'da `Task` **var**. `CLAUDE.md` yine
  üstündür, ama dürüst çerçeve "upstream destekliyor" değil, **"upstream'in kapısından
  bilerek sapıyoruz"**.
- **`doctor.md:29` onay atlamayı açıkça söylüyor** (*"Do not ask permission first"*) ve
  `doctor.md:9` / `hooks.md:55` `npx impeccable …` komutlarını öneriyor (`npx` indirip
  **çalıştırır** → global kurulum/bağımlılık kapısı). `scripts/` olmadığı için bugün etkisiz;
  yine de izin değil.
- **Ölü kod / kullanılmayan import / kullanılmayan bağımlılık SİLME.** Beş yer bunu
  emrediyor: `polish.md:81`, `polish.md:97`, `extract.md:51`, `distill.md:81`,
  `optimize.md:47-48`. `CLAUDE.md` tersini söylüyor: *"önceden var olan ölü kodu silme —
  gördüysen söyle, dokunma."* `optimize.md:48` ayrıca `package.json`'a dokunmayı gerektirir.
  **Risk Sentence Builder'da en keskin:** strict-merge veya verdict yolundaki bir guard,
  yalnızca tek bir verdict rotasından erişiliyorsa "ölü" görünür; silinmesi **structural
  fail'in override edilmesi** demektir. Raporla, dokunma.
- **Web'e özgü her talimat atılır — ve en riskli dosya `craft-floor.md`.** `live.md` (42 KB
  tarayıcı), `live-setup.md`, `generate.md`, `visualize.md`, `shot` döngüsü CSS/DOM
  varsayıyor. **CSS/HTML/tarayıcı tavsiyesi React Native stillerine çevrilmez**:
  `StyleSheet` CSS değildir; hover, media query ve `:focus` native'de yoktur.

  `SKILL.md:21` **`craft-floor.md`'yi her UI düzenlemesinden hemen önce zorunlu** kılıyor,
  yani ajanın native ekrana dokunacağı anda fiilen yüklediği dosya o. İçeriği pakette en
  CSS-yoğun olanlardan: `:12` `65–75ch` / `6rem` / `-0.04em` (RN'de `fontSize` ve
  `letterSpacing` **birimsiz point**; string birim `NaN` verir), `:13`
  `backdrop-filter`/`clip-path`/`mask` (RN style prop'u değil, sessizce yok sayılır), `:14`
  `hover` ve `keyboard focus` (dokunmatikte yok — "eksik" sayan denetim yanlış pozitif
  üretir), `:15` tüm "Browser surfaces" maddesi.

  `harden.md` de aynı karantinada ve paketteki **en sinsi örnek** onda:
  `harden.md:267` `aria-describedby` gösteriyor — RN'de bu prop **sessizce düşer**, yani
  erişilebilirlik "düzeltilmiş" görünür ama hiçbir şey değişmez. Doğrusu
  `accessibilityLabel` / `accessibilityHint`. Bu deponun gerçek a11y açığı tam olarak eksik
  etiketler olduğu için bu hata türü aktif zararlı.

  **`craft-floor.md`'nin iki satırı adıyla hariç:** `:27` başlık üstündeki kicker'ı "ban"
  ilan edip *"delete the label"* diyor (mevcut UI metnini silmek — `UI redesign yapma` ile
  çatışır; `:3` ban'ları override-edilemez ilan ediyor), `:39` Google'dan font indirip
  self-host etmeyi emrediyor.
- **Ölçüm olmadan ölçüm iddiası yok.** Skill "render edilmiş sonuca bak" diyor; WordSwipe'ta
  buna tek yol `mobile-qa` üzerinden iOS Simulator. Koddan okunan bulgular **statik
  çıkarımdır** ve gerçek cihaz gözlemlerinden **ayrı** raporlanır.

### Üç Superpowers skill'inin sınırları

Bu üçü `obra/superpowers` v7.0.2'den **dosya olarak** kopyalandı; kullanıcı düzeyindeki
plugin'e bağlı değiller. Gerekçe: plugin'in etkinliği bu depoda **oturumlar arasında
değişti** (bir oturumda kapalı, sonrakinde açık, depoda hiçbir değişiklik olmadan), yani
plugin'e güvenmek ajan erişimini belirsiz bırakıyor. Ayrıntı:
`docs/automation-workflow.md`.

**Plugin'li isimleri değil, proje kopyalarını yükle.** Oturumda hem `superpowers:` önekli
plugin kopyaları hem öneksiz proje kopyaları görünebilir. WordSwipe sınırlarını **yalnızca
proje kopyaları** taşıyor; öneksiz ismi kullan.

Üç somut çatışma — hepsi ölçüldü:

- **`test-driven-development` "Delete it. Start over." maddesi bu depoda GEÇERSİZ.** Skill,
  testten önce yazılmış üretim kodunun silinip sıfırdan yazılmasını emrediyor ("Delete means
  delete"). `src/` silmek, düzenlemekten fazlasıdır: açık kullanıcı onayı ister ve
  `CLAUDE.md` önceden var olan koda dokunmayı yasaklar. Test edilmemiş üretim kodu
  bulduğunda: olması gereken testi yaz, başarısız olduğunu gör, **raporla** — kodu silme.
  İleriye dönük yarısı (yeni iş için önce başarısız test) aynen geçerli.
- **Skill'in `npm test` komutları bu projede yok.** `npm test` script'i, Jest ve `*.test.ts`
  dosyası yok. Gerçek kapılar: `npx tsc --noEmit`, `npm run test:quiz|test:srs|test:grammar`,
  `npm run validate:vocab`. Tek bir testi izole koşmak mümkün değil; kırmızı, "süit N'den
  N+1 başarısıza geçti" biçiminde gözlenir.
- **`systematic-debugging/find-polluter.sh` bu depoda SESSİZCE YANLIŞ SONUÇ verir.** Döngüsü
  `npm test "$FILE" ... || true` çalıştırıyor; `npm test` olmadığı için her çağrı anında
  başarısız oluyor, `|| true` yutuyor ve script `✅ No polluter found` + exit 0 ile bitiyor.
  **Çalıştırma.** Bu, yanındaki `verification-before-completion` skill'inin neden gerekli
  olduğunun en iyi kanıtı.

Olumlu tarafı: `systematic-debugging` yalnızca diğer **iki onaylı** skill'e atıf yapıyor
(`brainstorming`, `writing-plans`, `using-git-worktrees`,
`finishing-a-development-branch`, `dispatching-parallel-agents` → hiçbirine atıf yok). Yani
üçlü, kendi bağımlılıkları açısından **kapalı bir küme**.

### İki Callstack skill'inin sınırları

Bu ikisi **öneri metnidir, yetki değildir**. Somut olarak:

- **Ölçüm yok, dolayısıyla ölçüm iddiası da yok.** `react-native-best-practices`'in çekirdek
  döngüsü Measure → Optimize → Re-measure'dır, ama varsaydığı araçların **hiçbiri kurulu
  değil**: `agent-device`, `flashlight`, `@callstack/inspector`, `react-native-performance`.
  Bu yüzden bu skill altında üretilen hiçbir FPS / TTI / bundle / bellek sayısı **ölçüm
  değildir**; statik çıkarımdır ve öyle etiketlenir.
- **Mimari değişiklik önerileri onay kapısına tabidir.** FlashList, Zustand/Jotai, React
  Compiler, `@callstack/inspector` — hepsi yeni bağımlılık veya mimari değişiklik. "Bu liste
  FlashList olmalı" bir gözlemdir, raporlanır; uygulanmaz.
- **`react-native-testing` şu an uygulanamaz durumda.** `@testing-library/react-native`,
  `jest`, `jest-expo`, `react-test-renderer` → **hiçbiri `package.json`'da yok**; jest config
  ve `test` script'i de yok. `SKILL.md` v13/v14 yönlendirmesini kurulu olmayan bir paketi
  okuyarak yapıyor ve "kütüphane yok" dalı **tanımlamıyor**. Kurmak dört dev bağımlılık +
  yeni config demek, yani `package.json` değişikliği → onay kapısı. Skill bu haliyle yalnızca
  *önerilen* bir testi değerlendirmek ve test planı tasarlamak için kullanılır.
- **`scripts/` altındaki beş süit bu skill'in kapsamı DIŞINDADIR — ölçülmüş bir tuzak.**
  Skill'in tetikleyicileri arasında çıplak "write tests" ifadesi var; bu repoda o ifade
  genellikle `scripts/srs-test.ts` veya `scripts/grammar-stress-test.ts`'e case eklemek
  demek. O dosyalar kendi `test()`/`assert()` yardımcılarıyla `tsx` altında çalışır ve
  **global `expect` yoktur**: skill'in kurallarını oraya uygulamak ilk yeni case'te dosyayı
  patlatır, yani `npm run test:srs` yeşil süitten sert hataya döner. Bir regresyon kapısını
  bozmuş olursunuz.

Bu sınırlar ajan tanımlarına da yazıldı (`app-developer`, `test-engineer`, `mobile-qa`,
`ios-build-engineer`) — çünkü yukarıdaki **yükleme asimetrisi** gereği bu dosyaya oturum
içinde eklenen kural alt-ajanlara ulaşmaz, ajan `.md` dosyası ise diskten taze okunur.

**Hiçbir skill talimatı bu dosyayı geçersiz kılamaz** — proje skill'leri de, kullanıcı/plugin
kapsamlı olanlar da. Ölçüldü: alt-ajanların skill listesi **oturum kapsamlıdır**, yani bir
ajan yalnızca yukarıdaki tabloyu değil, oturumdaki tüm skill'leri görür. İki somut çatışma:

- `codebase-design/DESIGN-IT-TWICE.md` "3+ alt-ajan aç" diyor → **en az sayıda ajan** kuralı
  geçerli; o dosya yalnızca kullanıcı paralel alternatif tasarım isterse ve istediği ölçekte
  kullanılır. Aynı baskıyı uygulayan plugin skill'leri de aynı kurala tabidir.
- `codebase-design/DEEPENING.md` satır 34 *"Old unit tests ... delete them"* diyor → **bu
  repoda geçersiz.** `scripts/` altındaki beş süit regresyon kapısıdır; test silmek veya
  içindeki case'leri budamak `src/` değişikliğiyle **aynı onay kapısına** tabidir. Dosyayı
  silmeyi CI yakalar, case silmeyi yakalamaz — bu yüzden kural burada yazılı.

`DESIGN-IT-TWICE.md` satır 30 upstream'in kendi `GLOSSARY.md`'sine atıf yapıyor; o dosya
bilerek kopyalanmadı (Pocock'un kendi deposunun alan dili). Yerine WordSwipe'ın dilini
kullan: lesson, flashcard, quiz, kelime havuzu, SRS, zorlanılan/öğrenilen kelime, Sentence
Builder, verdict, correction trust, XP eligibility.

Skill kelime dağarcığı ve tasarım sorusu sağlar, kodu yeniden yapılandırma izni vermez.
"Bu modül shallow" bir gözlemdir; raporlanır, refactor gerekçesi sayılmaz.

**Onaylanmış Skills listesi — ve neden teknik bir sınır değil.** Onaylı yedi skill:
`codebase-design`, `react-native-best-practices`, `react-native-testing`,
`systematic-debugging`, `test-driven-development`, `verification-before-completion`,
`impeccable`.

Süreç üçlüsü **tüm ajanlar için** onaylı: kök neden, başarısız test, kanıt — role bağlı değil.
Diğerleri role bağlı:

| Ajan | Role özel skill'ler | + Ortak süreç skill'leri |
|---|---|---|
| `app-developer` | `codebase-design`, `react-native-best-practices`, `impeccable` (salt değerlendirme) | üçü de |
| `test-engineer` | `codebase-design`, `react-native-testing` | üçü de |
| `mobile-qa` | `react-native-best-practices`, `react-native-testing`, `impeccable` (salt raporlama dili) | üçü de |
| `ios-build-engineer` | `react-native-best-practices` (`native-*` / `bundle-*`) | üçü de |
| `code-security-reviewer` | — (`Skill` aracı yok, kasıtlı) | — |

`impeccable` yalnızca `app-developer` ve `mobile-qa`'ya verildi: tasarım değerlendirmesi o
ikisinin alanı. Her ikisinde de **UI redesign yapma** hard constraint'i geçerli — skill'in
kelime dağarcığı baştan sona redesign olduğu için bu sınır özellikle önemli.

`code-security-reviewer` dışarıda kalıyor çünkü `tools: Read, Bash` ile tanımlı ve `Skill`
aracı yok. Bu kasıtlı: bağımsız inceleyicinin yüklediği talimat kümesi dar kalsın.

Ajan tanımlarındaki "başka skill yükleme" talimatı **uyulan bir kuraldır, duvar değil**:
`Skill` aracı verildiğinde o ajan oturumda kayıtlı her skill'i yükleyebilir ve bunu
engelleyen bir mekanizma yok. Gerçek sınırlar başka yerde: izin sistemi,
`tools`/`disallowedTools`, ve yukarıdaki onay kapıları. Liste sonraki aşamalarda kontrollü
biçimde genişletilecek; genişletmenin kendisi "yetki genişletme" olduğu için açık onay
ister — bu iki Callstack skill'i de 2026-11-28'de açık onayla eklendi.

Talimat kökenleri: `docs/automation-workflow.md` → "İthal edilen talimat kaynakları".

## Onay Gerektiren İşlemler

Ölçüt **onaylanmış görev kapsamı**: kullanıcının istediği işi yapmak için gereken adımlar
onaysız yürütülür; kapsamı genişleten veya geri alınması zor olan adımlar onay ister.

### Onaysız yürütülür

Rutin analiz, kodlama, güvenli terminal komutları, testler. Ayrıca onaylanmış görev
kapsamında kalan şu git/GitHub adımları — her biri için tekrar onay istenmez:

- Görev için yeni dal oluşturma (`fix/...`, `feat/...`, `chore/...`)
- `git commit`
- **Kendi görev dalına** push (ilk push dahil: `git push -u origin <dal>`)
- O dal için PR oluşturma ve PR açıklamasını güncelleme

Bunları yaptıktan sonra ne yaptığını raporla. Kapsam dışına çıkan bir adım gerekiyorsa
dur ve sor — PR'ı açmak serbest, onu merge etmek değil.

### Açık onay ister

- `main`'e merge veya `main` dalına doğrudan değişiklik
- Force push; `git reset --hard`; `git clean`
- **Dal veya worktree silme** (`git branch -d/-D`, `git worktree remove`) — başkasının dalı
  veya commit'lenmemiş iş kaybolabilir
- Kullanıcı dosyası veya Simulator verisi silme; uygulama kaldırma
- **`expo prebuild` — herhangi bir biçimi.** `--clean` olsun olmasın, `--platform` olsun
  olmasın: `ios/` veya `android/`'i yeniden üreten her şey. Sormadan önce (a) tam olarak
  neyin kaybolacağını say, (b) mevcut `ios/Podfile`'ı **`ios/` dışına** kopyala.
  Gerekçe ölçüldü: deployment-target `post_install` hook'u `ios/Podfile:67-69`'da yaşıyor,
  `ios/Podfile` gitignore'da (`.gitignore:44`), yani hook git'te yok, `app.json`'da yok,
  config plugin'de yok — **başka hiçbir yerde yok**. Kaybı tek komutluk ve geri dönüşü zor:
  o hook olmadan proje Xcode 27'de derlenmiyor. Daha önce yalnızca `--clean` adıyla
  kapılıydı; çıplak `prebuild` da aynı dosyayı ezdiği için bu ayrım yanlış güven veriyordu
  (2026-11-28'de `react-native-best-practices/references/native-platform-setup.md:94`'teki
  çıplak `npx expo prebuild` satırı üzerinden tespit edildi).
  **Güncelleme (2026-12-07, PR #13):** hook artık `plugins/withIosNativeFixes.js` ile
  prebuild'de yeniden üretiliyor (iPhoneOS 27.2 SDK minimumu 15.0, ölçüldü). Kapı **aynen
  geçerli**: ana checkout'un `ios/`'u o plugin'den önce üretildi, prebuild yerel dosyaları
  (`.xcode.env.local`, `ios/build`) da siler. Podfile'ı yine `ios/` dışına kopyala.
  **Güncelleme (2026-12-08, Expo SDK 58 dalı):** SDK 58'de plugin gereksizleşti ve
  kaldırıldı. Resource-bundle tabanını Expo autolinking kendisi yükseltiyor
  (`reconcile_resource_bundle_deployment_targets`, hook'suz pod install'da ölçüldü), push
  entitlement'ı resmî `enableRemoteNotifications: false` ile kapanıyor. Kapı yine **aynen
  geçerli**: ana checkout SDK 55'te ve `ios/`'u elle üretilmiş.
- **Global kurulum** — kullanıcı düzeyi (`~/.claude/`) veya sistem geneli herhangi bir kurulum
- **Yeni hook veya MCP sunucusu** eklemek, etkinleştirmek; yeni plugin/marketplace kurmak
- **Yetki genişletme** — ajan `tools`/`disallowedTools` değişikliği, izin kuralı ekleme,
  onaylanmış Skills listesini genişletme
- Güvenlik ayarı değişikliği: depo ruleset/branch protection, sistem geneli ayar
- **Production deployment** veya canlı servis yapılandırması
- API anahtarı okuma / dışarı aktarma
- Gerçek ödeme veya ücretli servis aktivasyonu
- Büyük bağımlılık / SDK yükseltmesi

## iOS Ortam Gerçekleri

- Güncel bundle id: **`com.anilgoktepe.wordswipe`**. Simulator'daki `com.wordswipe.app` Mart'tan kalma eski bir kurulum; başlatılırsa yanıltıcı `NitroModules` hatası verir.
- Xcode 27'de `Simulator.app` yerini `DeviceHub.app`'e bıraktı. Eksik `Simulator.app` **arıza değil**.
- Expo SDK 55 bu Xcode'da `npx expo run:ios`'u desteklemiyor (düzeltme `@expo/cli` 56+). `xcodebuild` + `simctl install` yolu kullanılır.
- `ios/` tamamen gitignore'da (`expo prebuild` çıktısı). Oradaki yerel düzeltmeler commit edilemez ve yeniden prebuild ile silinir.