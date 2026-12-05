# WordSwipe — Öğrenme Motoru (Sprint 7)

**Durum:** Uygulandı (dal `feat/learning-intelligence`). Kod: `src/utils/srs.ts`,
`src/utils/reviewQueue.ts`, `src/utils/progressMigration.ts`, `src/utils/quizGenerator.ts`,
`src/utils/quizScoring.ts`, `src/utils/sentenceReward.ts`. Testler yalnızca bu üretim
fonksiyonlarını ve gerçek reducer'ı çağırır: `scripts/srs-test.ts`, `scripts/quiz-test.ts`.

**Dürüstlük notu:** Bu belgedeki her sayı ya bir kuraldır ya da test/simülasyon çıktısıdır.
Gerçek kullanıcı öğrenme verisi **yok**; hiçbir bölüm "kalıcılık %X arttı" iddiası taşımaz.

---

## 1. Algoritma seçimi

| Ölçüt | Eski motor (Sprint 6) | SM-2 türevi (seçilen) | FSRS |
|---|---|---|---|
| Mevcut veriyle uyum | — | Eski merdiven aralığı aynen taşınır | Stabilite/zorluk değerleri **uydurulmak** zorunda: eski motor review log tutmadı |
| Az veriyle davranış | Sabit | Kurallar veri istemez | Kişisel ağırlıklar yüzlerce review ister; varsayılanlar Anki'nin 4 düğmeli öz değerlendirmesine göre fit edildi, %25 şans payı olan çoktan seçmeliye değil |
| Uyarlanabilirlik | Yok | Kelime başına ease + gecikme payı + lapse cezası | En yüksek (veri olunca) |
| Verimlilik | Erken tekrar aralığı şişiriyor | Yalnızca zamanı gelmiş başarı ilerletir | Yüksek |
| Offline | Evet | Evet | Evet |
| Bakım | Düşük | Düşük, ~300 satır, bağımlılık yok | Yeni bağımlılık veya port + parametre bakımı (onay kapısı) |
| Test edilebilirlik | Testler reducer kopyasıydı | Saf fonksiyonlar, saat enjekte edilebilir | İyi, ama doğruluk ölçütü veri ister |
| Veri koruma | — | Sahte geçmiş üretmeden v1 → v2 | Geçmiş uydurmadan başlatmak mümkün değil |

**Karar:** SM-2 türevi. FSRS popüler olduğu için seçilmedi; bugün onu besleyecek veri yok.
Bu model sonradan FSRS'e geçişi engellemiyor. Önce review log tutmak gerekir (Sprint 8 notu).

Eski motorun ölçülen kusurları (hepsi `scripts/srs-test.ts`'te önce kırmızıydı, 42/115):
- **Tıkıştırma şişirmesi.** Aynı gün 5 doğru cevap 30 günlük aralık veriyordu (I2).
- **Unutmanın cezası yoktu.** Yanlış cevap merdiveni düşürmüyordu; tek doğruyla yeniden 30
  güne çıkılabiliyordu.
- **DST.** "Dün" `now − 24 saat` ile hesaplanıyordu; saat değişimi seriyi siliyordu (K1–K3).
- **Bozuk veri.** Kalıcı veri bozulunca uygulama çöküyordu (M4).

## 2. Durumlar

| Durum | Kural |
|---|---|
| **new** | Hiç değerlendirilmemiş (`seenCount`/`correctCount`/`wrongCount` = 0). Dersle gelir |
| **learning** | Aralık < 7 gün. İlk başarı 1 gün, sonra 3 gün (`GRADUATING_INTERVAL_DAYS`) |
| **due** | `nextReviewAt ≤ now`. Kuyruk yalnızca bunları getirir |
| **success** | İlk denemede doğru. Sayaçlar **her zaman** güncellenir; takvim **yalnızca due (veya new) ise** ilerler |
| **failure** | İlk denemede yanlış: aralık 0, ertesi gün tekrar (`RELEARN_DELAY_DAYS = 1`), `isDifficult` |
| **relearning** | Failure sonrası aralık 0. Aralık ≥ 3 iken unutulduysa bu bir **lapse**: ease −0,2 (taban 1,3), `lapses + 1` |
| **difficult** | Failure ile girer. **Farklı 3 takvim gününde** ilk deneme doğru olunca çıkar. Aynı gün içindeki tekrarlar sayılmaz. **Failure günü de sayılmaz**: cevap az önce gösterildiği için o günkü başarı bağımsız bir hatırlama değildir |
| **long-term** | Aralık ≥ 3 gün: `round((aralık + gecikme/2) × ease)`, en az aralık+1, en çok 90 gün |
| **erken tekrar** | Tekrar öne çekildiyse (kusurlu cümle, quiz retry) ve aralık dolmadan başarı geldiyse büyüme **geçen süreden** hesaplanır: `max(aralık, round(geçen gün × ease))`. Aralık kısalmaz, ama erken başarı tam bir aralık büyümesi de kazanmaz |

Ease başlangıcı 2,3 (aralık 1,3–3,0). Gecikmenin yarısı sayılır: geç ama doğru hatırlanan
kelime daha uzun aralık hak eder, ama tamamı değil.

**Tek doğru cevap ≠ öğrenildi.** `isLearned` yalnızca "en az bir kez doğru tanındı" demektir.
Bu, tekrar ve Sentence Builder havuzuna giriş koşuludur.

## 3. Mastery — türetilir, saklanmaz, geri alınabilir

`masteryOf(p, now)`: `new` / `learning` / `reviewing` / `difficult` / `mastered`.

`mastered` için **hepsi** gerekir:
- aralık ≥ 21 gün,
- en az 3 **aralıklı** başarı (`spacedSuccesses`: zamanı gelmiş bir tekrarda doğru; ilk
  karşılaşma sayılmaz),
- en az bir **aktif kanıt** (`recallCorrect + usedCorrect ≥ 1`),
- tekrar aralığının bir katından fazla gecikmemiş olmak.

Sonraki bir hata kelimeyi `difficult`'a döndürür; büyük gecikme `mastered`'ı düşürür. Rozet
değildir.

Kanıt türleri ayrı tutulur:

| Kanıt | Kaynak | Ne ölçer |
|---|---|---|
| `recognition` | EN→TR çoktan seçmeli | Pasif tanıma |
| `recall` | TR→EN çoktan seçmeli | **Aktif tanıma**: verilen anlama karşılık İngilizce kelimeyi seçmek. Serbest üretim **değildir** (Laufer & Goldstein 2004 hiyerarşisi) |
| `use` | Doğrulanmış Sentence Builder başarısı | Cümlede doğru kullanım. Elimizdeki en güçlü kanıt |

Arayüz: `DifficultWordsScreen` rozetleri türetilmiş aşamayı gösterir: Öğreniliyor / Tekrarda /
Pekişti / Zorlu. "Öğrenildi" ifadesi kaldırıldı ve sekmenin adı "Doğru bilinen" oldu.
**Ancak bu ekrana bugün hiçbir yerden gidilemiyor.** Navigator'da kayıtlı, fakat ona
yönlendiren çağrı 8abcc45'te ("Prepare MVP beta flow…") kaldırılmış. Bu Sprint 7 öncesinden
kalan bir durum; simülatörde doğrulandı (Ana Sayfa'daki "Zorlanılanlarım" kartı liste değil,
quiz açıyor). Yani aşama rozetleri şu an **kullanıcıya görünmüyor**. Ekranı yeniden bağlamak
bir arayüz kararı ve Sprint 8'e bırakıldı. Görünen tek değişiklik Stats kartı: "Tanıdığın
kelime". Yüzde gösterimi yalnızca kapsamı ölçer (seviyedeki kelimelerin kaçı en az bir kez doğru
tanındı); ustalık iddiası değildir.

## 4. Tekrar kuyruğu (`buildReviewQueue`)

Kurallar:
- Önce yalnızca due kelimeler gelir. Sıra: aralığına göre en çok gecikmiş, sonra difficult,
  sonra en erken `nextReviewAt`, sonra id. Böylece öncelik **overdue > due > difficult** olur.
  Learning ve new kelimeler zaten due değilse gelmez; new kelimeler dersle gelir.
- Kapasite oturum boyutudur (Free 5, Premium seçili ders boyutu). Dışarıda kalan kelimeler
  due kalır ve sonraki oturumda gelir. Kapasite hiçbir kelimeyi "yapıldı" saymaz.
- Difficult kelimeler oturumun en çok %60'ı olabilir (`MAX_DIFFICULT_SHARE`); başka tür
  kalmazsa tamamlanır. Mümkünse iki difficult kelime arka arkaya gelmez.
- Hiçbir kelime due değilse **pratik modu** başlar: son tekrar oturumu dışarıda tutulur, due
  zamanına en yakın kelimeler gelir. Takvimi **ilerletmez**.
- Aynı id iki kez gelmez (`uniqueById`). Custom kelimeler dahildir; Sprint 6'da Tekrar Et'e
  hiç gelmiyorlardı.

Ana ekranda Tekrar Et satırı (`reviewSubtitle`) üç durumu ayırır:
- "N kelimenin tekrar zamanı geldi"; kapasite aşılınca "(bu oturumda K)" eklenir, yani due
  kelime gizlenmez,
- "Tekrar zamanı gelen yok · ekstra pratik",
- boş havuz.

## 5. Quiz

**Yön.** `chooseDirection`:
- Hiç doğru bilinmemiş veya difficult kelime EN→TR sorulur.
- Diğerleri, TR→EN başarıları EN→TR'nin gerisindeyse TR→EN sorulur.

Ders kelimeleri her zaman yeni olduğu için ders quiz'i EN→TR kalır; TR→EN tekrarlarda gelir.

**Seçenek güvenliği.** İki kelime **çakışır** eğer:
- İngilizce anlamlarından biri ortaksa, ya da
- Türkçe anlamlarından biri ortaksa.

Anlamlar şöyle ayrılır:
- `, ; /` ile parçalara bölünür,
- parantez içi niteleyici atılır,
- Türkçe İ/ı açıkça normalize edilir (Hermes yerel ayarına güvenilmez).

Çakışan kelime seçenek olamaz. Seçenekler de birbiriyle çakışamaz. Sonuç: tam bir doğru
seçenek, normalizasyon tekrarı yok, boş seçenek yok. Gerçek sözlükte 83 Türkçe anlam birden
çok İngilizce kelimeyle paylaşılıyor (ev = house/home, ay = moon/month).

**Çeldirici katmanları.** Sıra:
1. seviye + aynı tür,
2. yedek havuz + aynı tür,
3. seviye + herhangi tür,
4. yedek havuz + herhangi tür.

Seçenek uydurulmaz. Yedek havuz tüm yerleşik sözlüktür. Ölçüm (2000 soru, iki yön, gerçek
sözlük): türü uymayan çeldirici 5061/6000 → 0, birden çok doğru seçenekli soru 988 → 0.

**Rastgelelik.**
- Fisher–Yates karıştırma, enjekte edilebilir RNG: testlerde `mulberry32(seed)`, uygulamada
  `Math.random`.
- Doğru şıkkın yeri tekdüzedir.
- "Aynı şık iki kez üst üste gelmesin" kuralı **bilerek yok**: böyle bir kural, cevabı
  önceki sorudan tahmin edilebilir yapar.

**Oturum içi tekrar (`scheduleReask`).**
- İlk denemede kaçırılan kelime iki soru sonra, yeni seçeneklerle ve aynı yönde bir kez daha
  sorulur.
- Son soruysa tekrar edilmez, çünkü arka arkaya gelirdi; onu ertesi günkü SRS tekrarı
  karşılar.
- Tekrar soru pratiktir: XP yok, SRS yok, skor yok.
- **Sprint 8.5 (A6):** tekrar soru test içi seriyi ne artırır ne sıfırlar
  (`wrongAnswerStreak({ graded: false })` → `null`). Normal bir sorudaki ilk yanlış seriyi
  sıfırlamaya devam eder. Arayüz: "Yeniden sorulan soru — puan kazandırmaz, üst üste doğru
  sayını değiştirmez".

**Puan — Policy A** (`computeAnswerXp`):

| Cevap | XP | Test içi seri (bonus) |
|---|---|---|
| İlk denemede doğru | +5 | +1 |
| İlk denemede yanlış | 0 | sıfırlanır |
| Retry ile doğru | 0 | **yazılmaz** (`newStreak: null`) |

- Seri bonusu yalnızca lesson'da verilir: her 3. ardışık doğruda +3, 10'dan itibaren +5.
  **Sprint 8.5 (A1):** "Yeniden" oturumu (Results) ve Zorlandıklarım pratiği bonus almaz
  (`lessonEarnsStreakBonus`); yalnızca Home'dan başlayan ders (`free-base`, `free-bonus`,
  `premium`) alır.
- **Test içi seri ≠ çalışma serisi (A5).** Test içi seri, bir testteki üst üste ilk denemede
  doğru cevaplardır ve test bitince kaybolur; arayüzde "N doğru üst üste". Çalışma serisi
  (`streak`), çalışılan ardışık günlerdir; arayüzde "N gün seri" / "Çalışma serisi".
- Retry seriye hiç yazmaz. Aynı karede gelen yanlış→doğru dokunuşlarında ekran eski seri
  değerini görür; o değer geri yazılsaydı yanlış dokunuşun sıfırlaması geri alınırdı.
- XP yalnızca `AWARD_QUIZ_XP` ile ödenir. Reducer bir kelimeye **günde bir kez** öder; defter
  (`quizXpWordIds`) aynı gün yeniden açılışta korunur. Bu yüzden aynı gün zaten ödenmiş bir
  kelime Results "tekrar", yeniden quiz, çift dokunma veya yeniden açılışla ikinci kez XP
  getirmez. **İstisna:** derste ilk denemede yanlış (yani hiç ödenmemiş) bir kelime, aynı gün
  "Yanlışlarını Yeniden Çalış" oturumunda ilk denemede doğru cevaplanırsa +5 alır. Bu
  ayrı bir oturumdur, Policy A'daki "aynı sorunun retry'ı" değildir. XP ekonomisine
  dokunulmadı; ürün kararı olarak açık. SRS tarafı kapalı: o başarı zorluk temizlemeye
  sayılmaz.
- Ekran cevabı `attemptRef` ile senkron kilitler.

**SRS ile ilişkisi.**
- SRS XP'den bağımsızdır.
- İlk deneme doğru → `MARK_WORD_LEARNED` (yön → kanıt türü).
- İlk deneme yanlış → `ADD_DIFFICULT_WORD`.
- Retry ile doğru → `SCHEDULE_WORD_REVIEW`: tekrar öne çekilir, hata ikinci kez yazılmaz.

## 6. Sentence Builder → SRS

Karar fonksiyonu `decideSentenceReward`, uygulanan eylem `sentenceSrsAction`. Tablodaki XP,
sonucun **değeridir**; ödenen XP'yi Sprint 8.5'ten beri sunucu defteri belirler (aşağıda):

| Sonuç | XP | SRS |
|---|---|---|
| Doğrulanmış PERFECT | 10 | `use` kanıtı (takvim yalnızca due ise ilerler) |
| Doğrulanmış ACCEPTABLE | 5 | `use` kanıtı |
| Doğrulanmış FLAWED / REJECTED, yerel kesin hata | 0 | Tekrar en geç yarına çekilir; **hata yazılmaz** |
| Doğrulanmamış (kesinti, kota, ağ, fallback, Free yerel kontrol) | 0 | **Dokunulmaz** |

- AI kesintisi kullanıcı hatası değildir.
- Aynı gün quiz'de ilerlemiş bir kelimede SB başarısı yalnızca kanıt ekler; ikinci kez
  takvim adımı atılmaz.
- "Sonraki"ye çift dokunma tek kez sonuçlandırılır (`settledResultRef`).
- Free kullanıcıda ücretli sağlayıcı çağrısı yoktur. Kanıtı Sprint 6 testleri:
  `test:entitlement` "K1/K2 no model call for anonymous or Free", "0 DeepL calls".

### 6a. Sentence Builder XP defteri (Sprint 8.5, A3)

- **Kaynak sunucudur.** Doğrulanmış her değerlendirmenin yanıtı bir `reward` taşır:
  `{ awardId, attemptId, day, wordKey, xp, verdictXp, evidence }`. İstemci kendi başına AI
  XP'si üretmez; `ADD_XP` eylemi kaldırıldı.
- **Kural:** hedef kelime başına günde en fazla 10. Günün toplamı, o gün ulaşılan en iyi
  sonucun değeridir: PERFECT→PERFECT = 10 + 0; ACCEPTABLE→PERFECT = 5 + 5;
  FLAWED→PERFECT = 0 + 10. Sınır pratiği ve SRS kanıtını engellemez: 0 XP'lik PERFECT de
  `evidence: true` taşır.
- **Defter anahtarı:** güvenilen abonelik kimliği (`sub:`/`sbx:` + originalTransactionId) +
  UTC günü + normalize hedef kelime (`sb_xp_ledger`, `best_xp`). Aynı aboneliğin cihazları
  aynı defteri paylaşır.
- **Idempotens:** `awardId`, değerlendirmenin dedupe anahtarından türetilir. Aynı istek
  (tekrar gönderim, çift dokunma, önbellekten yanıt, saklanan sonucun süresi dolduktan sonra
  yeniden değerlendirme) **aynı** `awardId`'yi döndürür ve ikinci kez ödemez. Kayıt tek
  SQLite işleminde (`BEGIN IMMEDIATE`) yapılır; iki süreçli yarış testi toplamın 10
  kaldığını gösterir.
- **İstemci uygulaması:** `APPLY_SENTENCE_AWARD` her `awardId`'yi bir kez uygular
  (`appliedSentenceAwards`, son 300). Uygulanan XP = `min(sunucu xp, istemcinin sonuç
  değeri)`. ACCEPTABLE→PERFECT'te iki ödül de geldikleri anda uygulanır.
- **Kesinti:** değerlendirme isteği giderken `attemptId` bekleyenlere yazılır. Yanıt
  kaybolursa (ağ kopması, uygulama kapanması) Premium açılışta ve ön plana dönüşte
  `POST /api/sentence-analysis/awards` ile sorulur. Bulunan ödül yine `awardId` ile bir kez
  uygulanır. Yanıt hiç gelmez ve sunucuda ödül yoksa iki dakika sonra bekleme düşer.
- **SRS kanıtı** yalnızca sunucu ödülü `evidence: true` dediğinde yazılır. Ödülsüz
  doğrulanmış sonuç (sunucu defteri yazamadı veya eski backend) 0 XP ve kanıt yok demektir.
- **Örnek kopyası (A11):** kelimenin yerleşik örneğinin ya da bu kartta gösterilen bir
  alternatifin veya örneğin normalize edilmiş birebir kopyası, sunucuda kota ve model
  çağrısından **önce** 422 `example_copy` ile reddedilir. **Düzeltme kopya referansı
  değildir** (`cardCopyReferences`): gösterilen düzeltme öğrencinin **kendi** cümlesinin
  en küçük düzenlemesidir. Onu yazmak, sonuç kartının istediği şeyi, yani kendi cümleni
  düzeltmeyi yapmaktır ("düzeltirsen +5 puan daha", "yapısal hata düzeltilmeli").
  Bağımsız incelemenin bulgusuydu; düzeltmeden önce yazım hatası düzeltmesini yazan
  öğrenci "Örnek cümleyi doğru tekrar ettin" görüyor ve vaat edilen +5'i alamıyordu. İstemci aynı kontrolü yerelde
  de yapar ve ücretli çağrı göndermez. Kopya: XP yok, kanıt yok, SRS yok; etkinlik sayılır.
  Mesaj: "Örnek cümleyi doğru tekrar ettin. Puan kazanmak için kendi cümleni kur."
  Normalizasyon: NFKC, küçük harf, kesme işaretleri silinir, harf/rakam dışı her şey tek
  boşluk. Bulanık eşleşme yok: tek kelime farkı kopya değildir.
- **Etkinlik (A2):** hedef kelimeyi kullanan, en az üç harf-kelimelik bir gönderim
  (`isMeaningfulSentenceAttempt`), Free veya Premium, kopya olsun olmasın, günün çalışma
  etkinliğidir (`UPDATE_STREAK`, günde bir). Günlük hedefe sayılmaz; o yalnızca kelime
  sayısıdır.

## 7. Zaman

Dört ayrı saat kavramı vardır ve birbirine karışmaz:
- **SRS:** mutlak milisaniye (`nextReviewAt`).
- **Günlük hedef ve günlük bayraklar:** cihazın yerel takvim günü.
- **Seri:** yerel takvim günü. "Dün" ifadesi `dayString(now, −1)` ile, öğlen sabitlenerek
  hesaplanır; DST güvenlidir.
- **Backend AI kotası:** UTC günü (sunucu). İstemci gününden bağımsızdır.
- **Sentence Builder XP defteri (Sprint 8.5):** kotayla aynı UTC günü. Türkiye'de (UTC+3)
  bu gün yerel saatle 03:00'te döner; quiz XP defteri (`quizXpWordIds`) ise yerel gece
  yarısında. Bu yüzden 00:00–03:00 arasında quiz yeni güne geçmişken Sentence Builder hâlâ
  önceki günün kelime sınırını uygular. İki defter birbirine karışmaz ve hiçbiri kotayı
  değiştirmez.
- **Yarıda kalan ders (Sprint 8.5, A10):** başladığı yerel gün saklanır. Gün dönse de
  devam edilir; devam etmek bugünün hakkını kullanmaz.
- **Günlük hatırlatıcı (Sprint 8.5, §5):** cihazın yerel saati ve yerel takvim günü.
  "Bugün çalışıldı" serinin kuralıyla aynıdır (`dayString(now)` veya bir gün ilerisi).
  Takvim aritmetiği yerel öğlenden yapılır; 23 ve 25 saatlik günlerde de doğru gün ve saat
  çıkar. Tekrar sayısı, bildirimin çalacağı **andaki** vadesi gelmiş kelime sayısıdır.

Saklanan gün yalnızca **ileri** gider: bugün veya yarın ise "aynı gün" sayılır. Günlük
kapıyı değiştiren her eylem önce günü döndürür: oturum başlatma, bonus alma ve reklam
sayma. Gece yarısını ön planda geçen bir uygulamada yeni günde konan bayrak, sonraki cevabın
gün dönümünde silinmez; aksi hâlde Free günlük oturum sınırı aşılabiliyordu. Batıya saat
dilimi değişimi günlük sayaçları sıfırlamaz, XP defterini açmaz.

Gün, uygulama açıkken de döner (Sprint 8). `AppProvider`, bir sonraki yerel gece yarısına
(`msUntilNextDay`) bir zamanlayıcı kurar. Bu süre takvim alanlarından hesaplandığı için 23 ve
25 saatlik DST günlerinde de doğrudur. Zamanlayıcı dolunca `CHECK_NEW_DAY` gönderilir ve
zamanlayıcı yeniden kurulur. iOS arka plandaki JS zamanlayıcılarını durdurduğu için ön plana
her dönüşte de hem `CHECK_NEW_DAY` gönderilir hem zamanlayıcı yeniden kurulur.

`CHECK_NEW_DAY` seriyi `LOAD_STATE` ile **aynı kuralla** (`liveStreak`) bitirir: son çalışma
günü dünden eskiyse seri 0'dır. Böylece sıcak dönüş ile soğuk açılış her boşlukta aynı seriyi
gösterir (U7). Değişiklik yoksa aynı nesne döner; yeniden render ve kayıt olmaz. Gün dönümünde günlük
sayaçlar, oturum bayrakları, reklam sayaçları, son tekrar listesi ve XP defteri sıfırlanır.
Testler sahte saat ve çalışma anında değişen `TZ` ile yapılır:
- due öncesi, anı ve sonrası,
- gece yarısı,
- DST (America/New_York ilkbahar ve sonbahar geçişleri),
- TZ değişimi,
- uzun ara,
- yeniden başlatma,
- saat ileri/geri.

## 8. Migrasyon

- `SCHEMA_VERSION = 2`.
- `migratePersistedState` **idempotenttir** ve bilinmeyen anahtarları kopyalamaz.
- Eksik veya bozuk alan güvenli varsayılana döner. Geçersiz review zamanı "şimdi due"
  demektir: kelime kaybolmaz, yeniden çıkar.
- v1 kaydı:
  - eski motorun kendi atadığı aralığı alır,
  - lapse, aralıklı başarı, son review zamanı ve aktif kanıt **0/bilinmiyor** kalır,
  - sahte geçmiş üretilmez.
- Şema yükseltmesi, onarım veya ayrıştırılamayan JSON durumunda ham veri **bir kez**
  `@wordswipe_state_backup` anahtarına yedeklenir. Var olan yedeğin üzerine yazılmaz.
- Yedek zaten doluysa ve kayıt ayrıştırılamıyorsa, ham metin
  `@wordswipe_state_corrupt_<ms>` anahtarına ayrıca yazılır. Uygulama bu durumda sıfırdan
  başlar ve bir sonraki kayıt asıl anahtarın üzerine yazar. Bu kopya olmadan güncel
  ilerleme sessizce kaybolurdu. Kopyayı okuyan bir kurtarma akışı yok; veri cihazda korunur.
- Korunan veriler:
  - öğrenilen kelimeler,
  - custom listeler,
  - SRS geçmişi,
  - XP,
  - seri,
  - hedefler,
  - abonelik durumu.

  Fixture'lar: `scripts/fixtures/progress-{v1,legacy-arrays,corrupt}.json`.
- Sprint 8.5 alanları (şema numarası değişmedi; hepsi eksikse varsayılana döner, bozuksa
  bütün olarak düşer ve raporlanır):
  - `activeLesson` — yarıda kalan ders; yarım geçerli ders yanlış soruda açılabileceği için
    ya bütün tutulur ya bütün atılır,
  - `appliedSentenceAwards`, `pendingSentenceAttempts` — SB ödül defteri (§6a). Liste düşerse
    en kötü durumda hâlâ yeniden oynatılabilen bir ödül bir kez daha ödenebilir; uygulanmış
    XP asla kaybolmaz,
  - `quizStats` — İstatistik'teki ilk deneme oranının tek kaynağı (A9). Bu alan olmadan
    yüklenen ve quiz geçmişi olan kayıtta sayaç **bugünden** başlar (`since`); eski sayılar
    v1 migrasyonunun uydurduğu değerleri içerebildiği için kullanılmaz. 10 cevaptan önce oran
    gösterilmez ("Yeterli veri yok").

## 9. Kanıt

| Süit | Sonuç | Kırmızı (önce) | Mutasyon |
|---|---|---|---|
| `test:srs` | 192/192 | 42/115 eski reducer'a karşı; SB kanıtı 2, günlük plan satırı 3; bağımsız inceleme bulguları 5/129; Sprint 8 gece yarısı/seri/aşama 10/141 (131/141); Stats oranı W5 1/142 (modül yokken); Sprint 8.5: A10/A1 X7, P1–P17; SB1–16 ve QS1–6; hatırlatıcı NR1–NR10 (182 → 10 başarısız) | 18/18 + 6/6 + 10/10 öldürüldü; Sprint 8: saf 24 saatlik gece yarısı U2/U3'te öldü; `usedCorrect` çıkarılmayan oran W5'te öldü (67 ≠ 50); Sprint 8.5: A10 13/13, istemci (A2/A3/A9/A11) 20/20, hatırlatıcı 20/20 |
| `test:quiz` | 87/87 | Policy A 6/14; seçenek kalitesi 21/65; retry serisi 3/68; Sprint 8 oturum sayımı: `tallyAnswer` yokken 68. kontrolden sonra çöktü; Sprint 8.5: A6 tekrar sorusu P6, P7 | 19/19 + 1/1 öldürüldü; Sprint 8: retry'ı sayan tally T1/T2/T4'te öldü |
| `test:entitlement` (Sprint 8.5 kısmı) | 335/335 | A3/A11 sunucu ve istemci SB1–13, SC1–9; L4 gerçek SIGKILL (tekrar deneme 200, erişim kaldı); M3 (Apple çağrısı 6 ve 8); C-L1 8 kontrol; inceleme bulguları: düzeltme kopya sayılıyordu (SB1c, 3 başarısız), pencere içinde iade edilen işlem token alıyordu (2 başarısız) | backend 26/26; L4 + M3 + C-L1 24/24 öldürüldü |
| `validate:vocab` | temiz | "isim" çevirisi (id 90) POS etiketiyle aynı: kural eklendi, düzeltmeden önce hata verdi | — |

Bu sayılar kodun **kurallara uyduğunu** kanıtlar. Öğrenme etkisini kanıtlamaz.

## 10. Bilinen sınırlar

- **Yakın eş anlamlılar.** Farklı Türkçe karşılığı olan yakın anlamlı kelimeler (big = büyük,
  huge = devasa) çeldirici olabilir; eş anlamlı sözlüğü yok.
- **Çeldirici seviyesi.** Karışık seviyeli tekrar oturumunda çeldiriciler kullanıcının
  seçili seviyesinden gelir, kelimenin kendi seviyesinden değil.
- **Gece yarısı ön planda — Sprint 8'de kapandı.** Gece yarısı zamanlayıcısı (§7) günü
  döndürür. Kalan sınır: iOS uygulamayı askıya alırsa zamanlayıcı da durur; gün, ön plana
  dönüşte döner.
- **Kayıt boyutu.** Kalıcı veri kayıt başına ~169 B'tan ~329 B'a çıktı. 1200 kayıtta
  ~386 KB, her cevapta bir kez yazılıyor. Ölçüm Node'da yapıldı, cihazda ölçülmedi.
- **Retry ağırlığı.** Retry ile doğru, ilk denemeyle aynı ağırlıkta sayılmaz. Tekrarı öne
  çeker, başarı sayılmaz. Bunun öğrenme etkisi ölçülmedi.
- **Sentence Builder XP defteri — Sprint 8.5'te eklendi (§6a).** Kalan sınırlar:
  - Kurtarma etkin bir abonelik ister: abonelik bittikten sonra, kaybolmuş bir yanıtın ödülü
    geri alınamaz.
  - Kurtarılan ödül sunucunun xp'sini uygular, istemcinin sonuç okumasıyla karşılaştırılamaz
    (sonuç yanıtı kayıptır). Kurtarılan ödül SRS kanıtı yazmaz.
  - İstemci `min(sunucu, istemci)` uygular. İkisi ayrışırsa kullanıcı, defterin saydığı
    XP'nin bir kısmını kaybedebilir; tersi (fazla ödeme) olamaz.
  - Defter dürüst istemci için idempotens ve günlük sınırdır, hile önleme değildir: XP yerel
    tutulur ve cihazda değiştirilebilir.
  - Kopya kontrolü yalnızca **gösterilen** cümleleri bilir. İstemci `shown[]` göndermezse
    sunucu yalnızca yerleşik örneği kontrol eder; bu, Premium kapısını aşmaz, yalnızca
    ödülü etkiler.
- **Free yerel Sentence Builder — Sprint 8.5'te etkinlik (A2).** Anlamlı gönderim çalışma
  serisine işlenir; XP, kanıt, SRS ve ücretli çağrı yok.
- **Pratikte başarısızlık takvimi değiştirir.** "Ekstra pratik" modunda başarı takvimi
  ilerletmez, ama yanlış cevap yine relearning'e alır (unutmanın kanıtı). Bu asimetri
  bilinçli.
- **Doğrulanmış yanlış kullanım "Pekişti"yi geri almaz.** Kusurlu cümle yalnızca tekrarı
  öne çeker; ustalık o tekrardaki sonuca göre değişir.
- **Yerel saat.** Saati günlerce geri veya ileri almak yeni gün sayılır, Free günlük
  oturum hakkı yenilenir. Bunu ancak sunucu tarafı kota kapatır.
- **Reklam günü.** `RECORD_AD_SHOWN` kendi `adsDate` karşılaştırmasını da yapıyor;
  batıya seyahatte reklam sayacı gün değişmeden sıfırlanabilir. Etkisi yalnızca reklam
  sıklığı (Sprint 7 öncesinden).
- **Sprint 7 öncesinden kalan iki küçük yarış.** (1) Son sorudaki yanlış→doğru yarışı
  Sprint 8'de kapandı. Oturum sayımı (`tallyAnswer`) her dokunuşta bir ref'e işlenir; soru
  listesi de bir ref'te tutulur, böylece son soruda planlanan tekrar görülür. Render yarışının
  kendisi bileşen testi ister; RNTL kurulu değil (onay kapısı).
  (2) İlk açılışta bildirim izni istemi ile AppNavigator'ın hatırlatıcı planlaması
  arasındaki sıra garanti değildi. **Sprint 8.5'te kapandı:** açılışta izin istenmiyor;
  tek hatırlatıcı planı (`reminderPlan.ts`) yüklemede, plan değişince ve ön plana dönüşte
  sırayla uygulanıyor.
- **Günlük hatırlatıcı (Sprint 8.5) — sınırlar:**
  - Uygulama yalnızca açıkken planlayabilir. Üç gün açılmazsa hatırlatıcı durur; bir
    sonraki açılışta yeniden planlanır.
  - İzin iOS Ayarlar'dan kaldırılırsa planlama durur, ama uygulamadaki Ayarlar anahtarı
    açık görünmeye devam eder.
  - **Bildirim teslimi ve saati cihazda doğrulanmadı.** Simülatörde `expo-notifications`
    dinamik importu, symlink'li `node_modules` nedeniyle yüklenemiyor. Plan ve uygulama
    mantığı NR1–NR10 ile sahte API'ye karşı test edildi.
- **Aşamalar görünür (Sprint 8).** Kelime Havuzu, `groupByStage` ile kelimeleri `masteryOf`
  aşamasına göre gösterir. Aşama her açılışta yeniden türetilir; tekrarı uzun süre kaçan bir
  "Pekişti" kelime "Tekrarda" görünür (W3).

## Kaynaklar

Bellekten verilmiştir, bu sprintte çevrimiçi yeniden doğrulanmadı:
- Wozniak, SM-2 (SuperMemo, 1990).
- Cepeda vd. 2006 (Psychological Bulletin) ve 2008 (Psychological Science): aralıklı tekrar.
- Roediger & Karpicke 2006: test etkisi.
- Karpicke & Roediger 2008 (Science): ilk doğru hatırlamadan sonra da geri getirmeyi sürdürmek
  kalıcılığı belirler.
- Rawson & Dunlosky 2011: art arda yeniden öğrenme.
- Laufer & Goldstein 2004: tanıma/hatırlama hiyerarşisi.
- Murre & Dros 2015: Ebbinghaus eğrisi tekrarı.
- Settles & Meeder 2016: half-life regression.
- Ye, Su & Cao 2022 (KDD): FSRS'in kökeni.
