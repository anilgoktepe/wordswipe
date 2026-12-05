# Sprint 8 — açık ürün kararları ve bildirim stratejisi

Sprint 8 bir tasarım ve deneyim sprintiydi; ürün ekonomisine (XP, seri, günlük kapılar, SRS
kuralları) bilerek dokunulmadı. Bu belge, ekranlar düzenlenirken görünür hâle gelen ama
karar gerektiren konuları toplar. Her madde için **bugünkü davranış** kodla doğrulanmıştır,
**öneri** yalnızca öneridir; uygulanması kullanıcı kararı ister.

> **Sprint 8.5 (2026-12-05):** A1–A11 kullanıcı tarafından onaylanmış hedef politikalardır ve
> uygulandı. Aşağıdaki "Bugün" satırları Sprint 8 sonundaki durumu anlatır; uygulanan kural
> ve testleri `docs/learning-engine.md` §5–§8'de, kısa özeti burada:
>
> | Madde | Sprint 8.5 kararı | Durum |
> |---|---|---|
> | A1 | Policy A aynen; ödenmemiş yanlış kelime aynı gün ayrı bir gerçek oturumda bir kez +5 alabilir; "Yeniden" ve pratik oturumları seri bonusu almaz | Uygulandı (`lessonEarnsStreakBonus`) |
> | A2 | Free yerel anlamlı gönderim etkinliktir; XP/kanıt/SRS/ücretli çağrı yok | Uygulandı (`isMeaningfulSentenceAttempt`) |
> | A3 | SB XP sunucu defteri: kelime başına günde en fazla 10, en iyi sonuç; idempotent ödül kimliği; kurtarma | Uygulandı (`sb_awards`, `sb_xp_ledger`, `/api/sentence-analysis/awards`) |
> | A4 | SRS değişmedi | Değişiklik yok |
> | A5 | Etkinlik ≠ XP; günlük hedef kelime sayısı olarak kaldı; test içi seri "N doğru üst üste", çalışma serisi "Çalışma serisi" | Uygulandı (metin) |
> | A6 | Tekrar soru XP vermez, seriyi ne artırır ne sıfırlar | Uygulandı |
> | A7 | CEFR etiketi içerik seviyesidir; "C1-C2" tireden bölünmez | Uygulandı (görünmez U+2060) |
> | A8 | Aşama filtreleri kaldı; "Kelime Ekle" görünür "Ekle" etiketi aldı; "Cevapladıklarım" filtresi yalnızca öneri | Uygulandı / öneri |
> | A9 | İlk deneme oranı yalnızca güvenilir veriden: `quizStats`, eski geçmişte "bu sürümden sonra", 10 cevaptan önce "Yeterli veri yok" | Uygulandı |
> | A10 | Yarıda kalan ders kaydedilir ve devam eder; yeni hak yaratmaz | Uygulandı (`activeLesson`) |
> | A11 | Kelimenin örneğinin veya kartta gösterilen alternatif/örnek cümlenin birebir kopyası: kota ve model çağrısından önce 422, XP/kanıt yok, etkinlik sayılır. Öğrencinin kendi cümlesinin düzeltmesi kopya sayılmaz (yorum, aşağıda) | Uygulandı |

## A. Ürün ekonomisi

### A1. Aynı gün yanlış bilinen kelime, "Yanlışlarını Yeniden Çalış"ta (Sprint 8: "Yanlış Kelimeleri Tekrar Et") puan kazanıyor

- **Bugün:** Quiz XP'si kelime başına günde bir kez ödenir (`quizXpWordIds`). Derste yanlış
  bilinen kelime o gün ödenmemiş olduğundan, Results'tan açılan "Yanlış Kelimeleri Tekrar
  Et" oturumunda ilk denemede doğru cevap tam puan alır.
- **Gerilim:** Policy A "aynı sorunun retry cevabı puan kazandırmaz" der. Tekrar oturumu
  teknik olarak yeni bir test, ama kullanıcı açısından aynı dersin tekrarıdır.
- **Seçenekler:**
  1. Olduğu gibi kalsın: yeni oturum bağımsız sayılır.
  2. Yanlış bilindiği gün o kelimeye puan ödenmesin: yanlışta kelimeyi günün defterine yaz.
- **Öneri:** 2. Policy A'nın amacıyla tutarlı, kod değişikliği küçük; Results'taki "Bu
  kelimelerin puanı bugün zaten alındı" açıklaması da her durumda doğru kalır.

### A2. Free yerel Sentence Builder kontrolü etkinlik sayılmıyor

- **Bugün:** Free kullanıcının yerel kontrolü ne SRS'e, ne günlük hedefe, ne seriye işlenir.
- **Seçenekler:**
  1. Olduğu gibi kalsın.
  2. Seriye "bugün çalıştı" olarak işlensin, puan ve SRS etkisi olmadan.
- **Öneri:** 2, ama yalnızca A5'teki ayrım kabul edilirse. Seri "uygulamaya geldin ve
  çalıştın" demektir, doğruluk iddiası değildir. Yerel kontrol doğrulanmış kullanım
  sayılmaz, bu yüzden puan ve SRS etkisi olmamalı.

### A3. Sentence Builder puanının günlük kelime defteri yok

- **Bugün:** Doğrulanmış PERFECT 10, ACCEPTABLE 5 puan verir. Aynı kelimeyle aynı gün art
  arda cümle kurmak her seferinde puan verir. Üst sınır yalnızca sunucudaki AI kotasıdır.
- **Öneri:** Quiz'deki gibi kelime başına günde bir kez ödeme. Puan uygunluğunun
  (XP eligibility) asıl kaynağı backend olmalı (`CLAUDE.md` → Source of Truth); istemci
  tarafı defter yalnızca görüntü içindir.

### A4. Doğrulanmış yanlış kullanım "Pekişti"yi geri almıyor

- **Bugün:** Kusurlu (FLAWED/REJECTED, doğrulanmış) cümle yalnızca tekrarı yarına çeker;
  aşama o tekrardaki sonuca göre değişir.
- **Öneri:** Olduğu gibi kalsın. Tek bir cümle hatası tanımayı geri almaz; tekrar zaten
  gerçek sınavdır. Kelime Havuzu'ndaki aşama açıklaması bu davranışla uyumlu.

### A5. Öneri: "etkinlik" ile "puan"ı ayır

İki kavram bugün iç içe:
- **Etkinlik:** seri ve günlük hedef. Kullanıcının dürüstçe pratik yapması: ders, tekrar,
  ekstra pratik, (A2 kabul edilirse) Free yerel cümle kontrolü.
- **Puan (XP):** yalnızca ilk denemede doğru quiz cevabı ve doğrulanmış cümle. AI kesintisi,
  kota, Free yerel kontrol ve retry hiçbir zaman puan vermez.

Bu ayrım kabul edilirse A1–A3 tek bir kuralla açıklanır ve arayüzdeki "puan İngilizce
seviyesi değildir" notu daha kolay anlaşılır.

### A6. Tekrar sorusunda yanlış cevap, test içi bonus serisini sıfırlıyor

- **Bugün:** Tekrar sorusu puan ve seri kazandırmaz (Policy A). Ama tekrar sorusunda yanlış
  cevap test içi bonus serisini (her 3 doğruda +3) sıfırlar (`QuizScreen.tsx`
  `handleSelect`, `setStreak(0)`).
- Arayüz metni buna göre yazıldı: "Tekrar sorusu — puan ve seri kazandırmaz". "Etkilenmez"
  denmedi, çünkü doğru değil.
- **Öneri:** Olduğu gibi kalsın; karar kullanıcının.

### A7. Seviye etiketlerinde CEFR aralığı

- "Başlangıç (A1-A2)" gibi etiketler kelime listesinin seviyesini anlatır, kullanıcının
  seviyesi hakkında iddia değildir. Değiştirilmedi.
- **Öneri:** Pazarlama metinlerinde ve İstatistik'te CEFR iddiası kullanılmasın; seviye
  seçiminde içerik etiketi olarak kalabilir.

### A8. Kelime Havuzu'nda "Doğru bilinen" filtresi kalktı

- **Önce:** "Doğru bilinen" sekmesi, testte en az bir kez doğru cevaplanan kelimeleri
  (`correctCount >= 1`) tek bir set olarak gösteriyor ve "Pratik Yap" ile çalıştırıyordu.
- **Şimdi:** Sekmeler aşamaya göre: Zorlu, Öğreniliyor, Tekrarda, Pekişti, Yeni, Tümü,
  Kendi kelimelerim. "Pratik Yap" seçili filtreyi çalıştırır; `handlePractice` aynı kaldı.
  "En az bir kez doğru" kümesi artık tek parça çalışılamıyor. Öğreniliyor, Tekrarda ve Pekişti
  ayrı ayrı çalışılabiliyor; Tümü bunlara Yeni ve Zorlu'yu da ekler.
- **Öneri:** Olduğu gibi kalsın; aşamalar daha anlamlı. Kullanıcılar eski seti isterse
  "Cevapladıklarım" filtresi eklenebilir.

### A9. İstatistik'teki ilk deneme oranı ve eski kayıtlar

Oran, `correctCount − usedCorrect` (quiz doğruları) bölü quiz cevapları olarak hesaplanır
(`src/utils/progressStats.ts`). Şema v2 öncesinden taşınan kayıtlarda `correctCount` başka
başarıları da içerebilir; bu kullanıcılarda oran biraz iyimser olabilir. Doğrulanmadı, ölçülemez:
eski kayıtta ayrım yok.

### A10. Yarıda bırakılan ders, günün ücretsiz dersini kullanmış sayılıyor

- **Bugün:** Free kullanıcıda "Derse Başla", `MARK_BASE_SESSION_STARTED`'ı dersin başında
  gönderir. Kartlardan ya da testten çıkılırsa ders kullanılmış sayılır. Ana ekran sonra
  "Bugünkü ücretsiz ders tamamlandı" der (simülatörde görüldü).
- Bu kural baseline'da da aynıydı ve Sprint 8'de değişmedi. Amacı, başlatıp çıkarak yeni
  kelimeleri önceden görmeyi engellemek.
- **Seçenekler:**
  1. Kural kalsın, çıkış diyaloğu Free kullanıcıya bunu söylesin ("Bugünkü ücretsiz dersin
     kullanılmış sayılır").
  2. Ders yalnızca tamamlanınca kullanılmış sayılsın.
- **Öneri:** 1. Ancak diyalog metni yalnızca gerçekten günün ücretsiz dersi olan oturumda
  görünmeli; bonus, tekrar ve pratik oturumlarında görünmemeli. Bu ayrım bugün çıkış
  diyaloğuna taşınmıyor, bu yüzden metin bu sprintte eklenmedi.

### A11. Örnek cümleyi aynen yazmak puan kazandırabiliyor (Sprint 8.1'de görünür oldu)

- **Bugün:** Sentence Builder örnek cümleyi artık yalnızca "Örnek cümleyi göster" ile,
  kelime başına isteğe bağlı açıyor; klavye açılınca katlanıyor. Ama örneği aynen yazan
  kullanıcının cümlesi, değerlendirmede kendi yazdığı bir cümle gibi işlenir: istemci ve
  backend örnekle birebir eşleşmeyi kontrol etmiyor (koddan okundu).
- **Seçenekler:**
  1. Olduğu gibi kalsın: örneği yazmak da bir alıştırmadır.
  2. Örnekle birebir (büyük/küçük harf ve noktalama hariç) eşleşen cümle doğru gösterilsin
     ama puan ve SRS kanıtı vermesin; backend karar versin.
- **Öneri:** 2. Puan uygunluğu backend'in alanı; ipucunu açmak ile cevabı kopyalamak farklı
  şeyler. XP ekonomisi değişikliği olduğu için bu sprintte uygulanmadı.

## B. Bildirim stratejisi

### B1. Bugünkü durum (koddan okundu; cihazda bildirim teslimi test edilmedi)

> **Simülatör kanıtı geçersiz.** Sprint 8 simülatör turlarında izin istemi hiç çıkmadı ve
> "Test Bildirimi" "Bildirim gönderilemedi" dedi. Bunun nedeni uygulama değil, test ortamı.
> - Kod `expo-notifications`'ı dinamik `import()` ile yüklüyor. Metro geliştirme modunda bunu
>   ayrı bir paket olarak istiyor.
> - İzole worktree'nin `node_modules`'u ana depoya bir symlink. Bu yüzden istenen yol proje
>   kökünün dışında kalıyor ve Metro 404 `UnableToResolveError` döndürüyor (cihaz log'u ve
>   `curl` ile görüldü).
> - Release derlemesinde ayrı paket yoktur. Bildirimler bu sprintte hiçbir ortamda
>   doğrulanmadı; doğrulama gerçek cihazda veya TestFlight'ta yapılmalı.

- **İzin.** Uygulamanın ilk açılışında, onboarding'den önce, bağlam olmadan istenir
  (`App.js` `setUpNotifications`).
- **Planlama.** Dört hatırlatıcı var. Hepsi tek seferlik, saniye cinsinden zamanlayıcıdır ve
  yalnızca **uygulama soğuk açıldığında** planlanır (`AppNavigator.tsx`, `[isLoaded]`):

  | Saat | Kimlik | Koşul |
  |---|---|---|
  | 09:00 | `ws_daily_challenge` | Bir sonraki 09:00; dokununca o kelimenin testine gider |
  | 11:00 | `ws_sentence_reminder` | En az 3 öğrenilmiş kelime ve saat 11'den önce açılış |
  | 14:00 | `ws_add_word_reminder` | Saat 14'ten önce açılış |
  | 20:00 / 21:00 | `ws_streak_reminder` | Açılış anında bugün çalışılmamışsa |

- **Sonuçları:**
  - **Gelmeyen gün.** Uygulama bir gün hiç açılmazsa, o gün en fazla önceki açılıştan kalan
    09:00 bildirimi gelir. İkinci günden sonra hiçbir hatırlatıcı yoktur. Yani seri
    hatırlatıcısı, seriyi asıl kaybetmek üzere olan kullanıcıya ulaşmaz.
  - **Yanlış seri uyarısı.** Kullanıcı sabah uygulamayı açıp ders yaparsa, açılışta kurulan
    20:00 bildirimi iptal edilmez. Uygulama arka planda kalırsa akşam "serin tehlikede"
    bildirimi gelir, oysa kullanıcı o gün çalışmıştır. İptal yalnızca bir sonraki soğuk
    açılışta olur.
  - **Ayar yok.** Hatırlatıcıları açıp kapatacak veya saatini seçecek bir ayar yoktur.
    Ayarlar'da yalnızca "Test Bildirimi" var.
- **Metin.** Doğrulanmamış iddialar Sprint 8'de çıkarıldı: "%70 hızlandırır", "21 gün sürer",
  Free kullanıcıya "AI seni değerlendirsin". Hitap da "sen"e birleştirildi. Yalnızca metin
  değişti; zamanlama değişmedi.

### B2. Öneri (Sprint 8.5'te uygulandı — `src/utils/reminderPlan.ts`)

> **Sprint 8.5 (§5):** öneri şu farklarla uygulandı:
> - Açılıştaki izin istemi ve dört kanal (09:00 meydan okuma, 11:00/14:00/20:00 seri) kalktı.
> - Günde en fazla **bir** hatırlatıcı var. Önümüzdeki 3 yerel gün planlanır ve her günün
>   kendi kimliği vardır.
> - O gün çalışıldıysa hatırlatıcı gelmez. Sayı, bildirim anında vadesi gelen tekrar
>   sayısıdır.
> - Metinde seri kaybı uyarısı **yok** (B2.1'in "seri hatırlatması" bilerek uygulanmadı;
>   B3 aciliyet yasağı).
> - Teklif, ilk dersten sonra Results'ta bir kez yapılır. Ayarlar'da aç/kapat ve saat
>   seçimi var.
> - Kanıt: `test:srs` NR1–NR10. **Teslim cihazda doğrulanmadı**
>   (`docs/launch-readiness.md` §4).

1. **Yanlış seri uyarısını kapat.** Seri güncellendiğinde (`lastStudyDate` değişince)
   `scheduleStreakReminder` yeniden çağrılsın; fonksiyon bugün çalışıldıysa bildirimi zaten
   iptal ediyor. Küçük, düşük riskli; ilk yapılması gereken bu.
2. **Bağlamlı izin.** İzni ilk açılışta değil, ilk ders bittikten sonra Results'ta, ne
   geleceğini anlatan bir cümleyle iste ("Tekrar zamanı gelen kelimeler için günde bir
   hatırlatma"). Reddedilirse bir daha sorma; Ayarlar'da sistem ayarına giden satır göster.
3. **Daha az, daha anlamlı bildirim.** Günde en fazla bir hatırlatma:
   - Tekrar zamanı gelen kelime varsa "N kelimenin tekrar zamanı geldi".
   - Yoksa ve bugün çalışılmadıysa seri hatırlatması.
   - 11:00 ve 14:00 kanalları kaldırılsın veya bu tek bildirime katılsın.
4. **Gelmeyen günleri kapsa.** Her açılışta yalnızca bugünü değil, önümüzdeki birkaç günü
   planla (ör. 3 gün, takvim tetikleyicisi). Ertesi gün açılırsa yeniden planlanır.
   iOS'un uygulama başına 64 bekleyen bildirim sınırı bunun için yeterli.
5. **Ayar.** "Hatırlatıcılar" aç/kapat ve saat seçimi. Kullanıcıya çalışmayan bir
   hatırlatıcı vaat edilmesin: ayar yalnızca 1–4 uygulandıktan sonra eklensin.
6. **Doğrulama.** Bildirim teslimi simülatörde güvenilir test edilemez. Planlanan
   bildirimler (`getAllScheduledNotificationsAsync`) bir test ekranından veya log'dan
   kontrol edilir, teslim ise gerçek cihazda/TestFlight'ta doğrulanır.

### B3. Bildirim metni kuralları

- Sahte istatistik, bilimsel iddia, aciliyet yok; utandırmak yok.
- Free kullanıcıya AI vaadi yok.
- Seri uyarısı yalnızca seri gerçekten tehlikedeyse gönderilir (B2.1).
- Bildirimdeki sayı gerçek veriden gelir (tekrar sayısı, seri günü).

## C. Kalan tasarım işleri (Sprint 8 sonunda açık)

Bağımsız tasarım incelemesi ve simülatör turlarında bulundu. Düzeltilmedi; her birinin nedeni
yanında.

1. **Paywall'da fiyat yüklenemezse yerinde "tekrar dene" yok.**
   - Not, ekranı kapatıp açmanın yeniden denediğini söylüyor. Bu doğru, çünkü ürünler ekran
     açılınca yükleniyor.
   - Buton için `useSubscription`'a yeniden yükleme eklemek gerekir. Bu abonelik kodudur ve
     Sandbox olmadan test edilemez.
2. **En büyük yazı boyutlarında seçili sekme etiketi kısalıyor** ("Kelimeler…").
   - Baseline'da kelime ortadan bölünüyordu.
   - Yerel UITabBar Dynamic Type ile büyümez. Ölçeği sınırlamak ayrı bir karar.
3. **Birden çok eşit görünen eylem:**
   - Results: bir dolu birincil, iki çerçeveli buton ve bir metin bağlantısı.
   - Etkin Ana ekran: Tekrara Başla, Derse Başla satırı ve bonus reklam bağlantısı.
   - Kelime Havuzu: SE'de iki yapışkan buton ekranın yaklaşık dörtte birini kaplıyor.
4. **Metin sözlüğü.**
   - "Tekrar" birkaç anlamda kullanılıyor.
   - "Zorlu", "Zorlandıklarım" ve "Zor kelime" aynı kümeyi anlatıyor.
   - Yalnızca metin değişikliği gerektiren bir geçiş öneriliyor.
5. **Tab bar'sız ekranlarda kaydırma içeriği ana ekran çubuğunun üstünde bitiyor**
   (paywall, Results …).
   - Tüm ekranlar RN `SafeAreaView` kullanıyor. Bu baseline'dan kalma.
   - Tek ekranlık yama değil, uygulama geneli bir düzen değişikliği olarak ele alınmalı.
6. **Flashcard ön yüzünün alt yarısı boş.**
   - "Sakin kart" kararının sonucu.
   - İnceleme bunu kişilik kaybı olarak okudu.
7. **Pro Max'te Quiz ve Cümle Kur ekranlarının alt yarısı boş kalıyor.**
8. **AX-XXXL'de "Analiz Et" butonunun alt kenarı klavyeye değiyor.** Etiket görünür ve
   dokunulabilir.

### Sprint 8.1 sonrası durum

Aynı fixture, aynı cihaz ve aynı yazı ölçeğiyle Sprint 8 / 8.1 karşılaştırmasına göre:

| # | Durum |
|---|---|
| 1 | Açık. Abonelik koduna dokunulmadı. |
| 2 | Açık. Tab bar'a dokunulmadı. |
| 3 | Kısmen. Results'ta tek dolu birincil eylem kaldı; Kelime Havuzu footer'ı tek büyük buton + ghost bağlantı. Ana ekranda Tekrara Başla / Derse Başla ikiliği sürüyor. |
| 4 | Kapandı. "Tekrar" yalnızca SRS; yeniden çalışma "Yeniden …"; küme her yerde "Zorlu". |
| 5 | Açık. Uygulama geneli düzen değişikliği. |
| 6 | Kapandı. Ön yüz marka yüzeyinde; arka yüz düz ve kelime + tür başlığıyla ayrışıyor. |
| 7 | Kısmen. Kelime kartları büyüdü; Pro Max'te quiz ve Cümle Kur'un alt kısmı hâlâ boş. |
| 8 | Kapandı. Klavye açıkken ekran "Analiz Et"i klavyenin üstünde tutacak kadar kayıyor (SE, varsayılan ve AX5). |

Yeni bulunan, düzeltilmeyenler:
- Bazı ikon glifleri erişilebilirlik ağacında boş etiketli `StaticText` olarak duruyor
  (Results bilgi ikonu, quiz "Yeniden soru" ikonu, Sentence Builder analiz ve "Düzeltilmiş
  hali" ikonları). §8'deki gizleme kuralı bu ikonlara uygulanmamış; Sprint 8 öncesinden.
- Kelime Havuzu "Tümü" sekmesinde "Pratik Yap (5)" oturum sınırını yazıyor ama nedenini
  söylemiyor.
- Quiz çeldiricileri arasında "isim" gibi kelime olmayan bir sözlük girdisi çıkabiliyor
  (veri sorunu).
- AX5'te paywall yaklaşık 12.000 pt uzunluğunda; içerik tam Dynamic Type'ta kaldığı için
  bilinçli.
- AX5'te diyalog gövdesi başlıktan büyük görünebiliyor: gövde okunabilirlik için sınırsız.
- Ana ekranda "İleri (C1-C2)" seviye etiketi büyük yazıda tireden kırılıyor.

Bağımsız tasarım incelemesinde (yalnızca ekran görüntüleri; Nielsen 32/40, Sprint 8: 30/40)
kalan ve bu sprintte düzeltilmeyenler:
- Premium gate modalı hâlâ beyaz kart + küçük taç: paywall'daki marka kimliğini taşımıyor.
- AX5'te Home durum alanı ve paywall hero'su ilk ekranın tamamını mor bir bloğa çeviriyor;
  CTA ekranın altında kalıyor.
- AX5'te klavye açıkken Cümle Kur'da hedef kelime kartı yukarı kayıp görünmez oluyor
  ("Analiz Et" ve giriş görünür kalıyor; ikisi birden sığmıyor).
- Kelime Havuzu'nda "Kelime Ekle" footer'dan başlığa yalnızca "+" ikonu olarak taşındı
  (erişilebilirlik etiketi var). Keşfedilebilirlik azaldı.
- Ana ekranda "Tekrara Başla" butonu hemen üstündeki mor durum alanıyla aynı tonda.
- Quiz'deki "✓0 | ×0" sayacı küçük.
- Kod incelemesi notu: Android'de `keyboardDidShow` yerleşimden sonra geldiği için klavye
  kaydırması tetiklenmeyebilir; iOS (`keyboardWillShow`) etkilenmiyor ve doğrulandı.

İncelemede bulunup düzeltilenler:
- Destenin arkasındaki kartlar mor ön yüzle çiziliyordu. Arka yüz açıkken beyaz kartın altında
  mor bir "dikiş" gibi görünüyordu. Artık nötr yüzeydeler.
- AX5'te sığmayan modal kaydırılabildiğini belli etmiyordu. Artık açılışta kaydırma çubuğunu
  bir kez gösteriyor.

### Sprint 8.5 sonrası durum

Kod düzeyinde kapananlar (commit `0943a3a`, `8db5da1`, `1df8933`, `451f775`). Simülatör:
S8-SE (iPhone SE, varsayılan ve AX5), S8-Std ve S8-Max'te tümü gözlendi. **VoiceOver ile
gerçek geçiş yapılmadı**; erişilebilirlik ağacı Mobile MCP ile okundu.

| Madde | Durum |
|---|---|
| Boş etiketli ikon glifleri (Results bilgi ikonu, quiz "Yeniden soru" ikonu, Sentence Builder ikonları; QA'nın bulduğu "+N puan" yıldızı) | Kapandı: §8 gizleme kuralı uygulandı. Dilbilgisi satırları tek öğe, etiket önem derecesini söylüyor ("Hata: …", "Uyarı: …", "Öneri: …"). Simülatörde ağaçta boş öğe yok; Premium'a özgü "Hata/Uyarı/Öneri" satırları simülatörde görülemedi |
| Quiz'de "isim" çeldiricisi | Kapandı, kaynağında: kelime 90 (name) çevirisi "ad"; `validate:vocab` POS etiketine eşit çeviriyi hata sayıyor |
| "İleri (C1-C2)" tireden kırılıyor (A7) | Kapandı: görünmez kelime birleştirici (U+2060) |
| AX5'te klavye açıkken hedef kelime görünmüyor | Kapandı: kelime yukarı kayınca klavye açık kaldıkça listenin üstünde tek satır "Hedef kelime: …". Varsayılan yazı boyutunda kayma olmadığı için değişiklik görünmez |
| Kelime Havuzu "Kelime Ekle" yalnızca "+" ikonu (A8) | Kapandı: görünür "Ekle" etiketi, erişilebilirlik etiketi "Kelime ekle" |
| Paywall fiyatı yüklenemezse "kapatıp aç" | Kapandı: bildirimde "Yeniden dene" (`reloadProducts`) |
| 5 — tab bar'sız ekranlarda içerik ana ekran çubuğunun üstünde bitiyor | **Açık, belgelendi** (`docs/design-system.md` §8). Uygulama geneli düzen değişikliği; bu sprintte yapılmadı |

**A11 yorumu (bağımsız inceleme bulgusu):** ilk uygulama kartta gösterilen düzeltmeyi de
kopya referansı sayıyordu. Yazım hatasını düzelten öğrenci "Örnek cümleyi doğru tekrar
ettin" görüyor ve kartın vaat ettiği "+5 puan daha"yı alamıyordu. Düzeltme, öğrencinin kendi
cümlesinin en küçük düzenlemesidir; onu yazmak kendi cümlesini düzeltmektir. Artık kopya
referansı yalnızca kelimenin örneği, kartta gösterilen alternatif ve örnek cümlelerdir.
Yapısal hataya XP verilmez kuralı değişmedi: hatalı cümle 0 XP alır, düzeltilmiş hali ayrı
bir değerlendirmedir ve kelime başına günlük 10 XP sınırı geçerlidir.
