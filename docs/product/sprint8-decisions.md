# Sprint 8 — açık ürün kararları ve bildirim stratejisi

Sprint 8 bir tasarım ve deneyim sprintiydi; ürün ekonomisine (XP, seri, günlük kapılar, SRS
kuralları) bilerek dokunulmadı. Bu belge, ekranlar düzenlenirken görünür hâle gelen ama
karar gerektiren konuları toplar. Her madde için **bugünkü davranış** kodla doğrulanmıştır,
**öneri** yalnızca öneridir; uygulanması kullanıcı kararı ister.

## A. Ürün ekonomisi

### A1. Aynı gün yanlış bilinen kelime, "Yanlış Kelimeleri Tekrar Et"te puan kazanıyor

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

### B2. Öneri (uygulanmadı)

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
