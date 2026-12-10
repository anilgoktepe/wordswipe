# App Store Connect "App Privacy" — cevap taslağı ve veri akışı envanteri

**Durum:** taslak. App Store Connect'e **girilmedi**. Kaynak koddan statik olarak çıkarıldı
(`feat/launch-configuration`, 2026-12-06). İşaretli maddeler kullanıcı kararı ister.

- Apple tanımları: <https://developer.apple.com/app-store/app-privacy-details/> ve
  <https://developer.apple.com/app-store/user-privacy-and-data-use/> (2026-12-06'da okundu).
- Google SDK beyanı: Google Mobile Ads SDK 13.1.0 ve UMP 3.1.0'ın kendi
  `PrivacyInfo.xcprivacy` dosyaları (`ios/Pods/…`, yerel pod kurulumu).

## 0. Apple'ın ölçütleri (kısa alıntılar)

- **Collect:** *"transmitting data off the device in a way that allows you and/or your
  third-party partners to access it for a period longer than what is necessary to service the
  transmitted request in real time."* Yalnızca cihazda işlenen veri toplanmış sayılmaz.
- **Üçüncü taraflar:** *"including the practices of third-party partners whose code you
  integrate into your app"*. Google AdMob'un topladığı veri bizim cevabımıza girer.
- **Tracking:** *"linking user or device data collected from your app with user or device
  data collected from other companies' apps, websites, or offline properties for targeted
  advertising or advertising measurement purposes"*. Buna, böyle birleştiren bir üçüncü taraf
  SDK'yı uygulamaya koymak da dahildir: *"even if you don't use the SDK for these purposes"*.
- **Linked:** veri, kullanıcının kimliğine (hesap, cihaz veya başka ayrıntılar yoluyla)
  bağlanıyorsa "linked" sayılır.

## 1. Veri akışı envanteri (koddan)

**Cihaz yedeği (2026-12-10 kararı):** AsyncStorage'ın tamamı iOS cihaz yedeğine girer:
öğrenme verisi, sıfırlama öncesi kopyalar, rastgele kurulum kimliği
(`@wordswipe_install_id`), sunucunun son bildirdiği Premium bitiş tarihi
(`@wordswipe_premium_access_until`), AI onayı ve sözlük önbelleği. Canlı senkronizasyon
yok. Yedek Apple'da veya kullanıcının bilgisayarında, kullanıcının kendi hesabında durur;
geliştiriciye iletilmediği için Apple'ın "collect" tanımına girmez. Hassas veri incelemesi:
satın alma JWS'i, oturum token'ı ve API anahtarı **saklanmıyor** (token yalnızca bellekte);
kurulum kimliği tek başına oturum açmaz (`/api/entitlement/verify` Apple imzalı işlem
ister); geri yüklenen `isPremium` yalnızca yerel ücretsiz kolaylıkları açar ve açılışta
App Store'a sorulur, işlem yoksa `false` olur. Bilinen yan etki: aynı yedekten kurulan iki
cihaz aynı kurulum kimliğini paylaşır, yani sunucunun cihaz sınırında tek cihaz sayılır.

| Veri | Cihazda | Bizim sunucumuza | Üçüncü tarafa | Saklama | Kullanıcıya bağlı mı |
|---|---|---|---|---|---|
| Öğrenme geçmişi, XP, seri, ayarlar | Evet (AsyncStorage; iOS cihaz yedeğine **dahil**, `RCTAsyncStorageExcludeFromBackup: false`) | Hayır | Hayır | Cihazda + kullanıcının iCloud/bilgisayar yedeğinde (bizim erişimimiz yok) | — (toplanmıyor) |
| Free Sentence Builder cümlesi | Evet (yerel kurallar) | Hayır | Hayır | — | — (toplanmıyor) |
| Premium Sentence Builder cümlesi, hedef kelime, yerel kontrol sonucu | Evet | Evet (`/api/sentence-analysis/detailed`) | OpenAI | Sonuç sunucuda abonelikle birlikte ~1 saat (`reservations.result`, yinelenen ücretlendirmeyi önlemek için); loglara yazılmaz | Evet (abonelik) |
| Sentence Builder ödül kaydı (hedef kelime, gün, XP) | Evet | Evet (`sb_awards`, `sb_xp_ledger`) | Hayır | ~3 gün / 2 gün | Evet (abonelik + kurulum kimliği) |
| Apple satın alma bilgisi (orijinal işlem kimliği, ürün, bitiş, yenileme/iade, ortam) | — | Evet (`entitlements`) | Apple (doğrulama) | Abonelik bitince otomatik silinmez; silme talebine kadar | Evet |
| Kurulum kimliği (rastgele, cihaz başına) | Evet | Evet (`devices`, Premium) | Hayır | Abonelik bitince otomatik silinmez; silme talebine kadar (5 cihaz sınırında en eskisi düşer) | Evet (abonelik) |
| Premium AI günlük kullanım sayısı | — | Evet (`usage`) | Hayır | ~40 gün | Evet (abonelik) |
| "Kelime Ekle" çevirisi (yazılan kelime) | — | Evet (`/api/translate`) | MyMemory; Premium'da DeepL (açıksa) | Sunucu belleğinde ≤ 24 saat, kullanıcıya bağlanmadan | Hayır |
| Sözlük araması (İngilizce kelime) | Önbellek cihazda | Hayır | dictionaryapi.dev (cihazdan doğrudan) | Bizde yok; üçüncü tarafınki bilinmiyor | Hayır |
| IP adresi, istek zamanı/durumu/süresi | — | Evet (hız sınırı, loglar) | Railway (barındırma) | Log saklama süresi Railway planına bağlı, **doğrulanmadı** | Loglarda abonelik yalnızca kısa tek yönlü hash ile |
| Reklam verisi (yalnızca Free, consent sonrası) | — | Hayır | Google (AdMob + UMP) | Google'ın | Google manifest'ine göre (aşağıda) |
| Yerel bildirim (hatırlatma) | Evet (cihazda planlanır) | Hayır | Hayır (push token yok) | — | — (toplanmıyor) |
| Tanılama / çökme raporu (uygulamanın kendisi) | — | Hayır | Hayır | — | — (toplanmıyor) |

**Google Mobile Ads SDK 13.1.0 manifest'i** (ios-arm64 dilimi, birebir):

| Tür | Linked | Tracking | Amaçlar |
|---|---|---|---|
| DeviceID | true | **true** | ThirdPartyAdvertising, DeveloperAdvertising, Analytics |
| AdvertisingData | true | false | ThirdPartyAdvertising, DeveloperAdvertising, Analytics |
| ProductInteraction | true | false | ThirdPartyAdvertising, DeveloperAdvertising, Analytics |
| CoarseLocation | true | false | ThirdPartyAdvertising, DeveloperAdvertising, Analytics |
| PerformanceData | false | false | ThirdPartyAdvertising, DeveloperAdvertising, Analytics |
| OtherDiagnosticData | false | false | ThirdPartyAdvertising, DeveloperAdvertising, Analytics |
| CrashData | false | false | Analytics |

**UMP 3.1.0 manifest'i:** CoarseLocation, PerformanceData ve ProductInteraction. Hepsi
linked false, tracking false, amaç AppFunctionality.

## 2. App Store Connect cevap taslağı

"Do you or your third-party partners collect data from this app?" → **Evet**.

| Apple kategorisi → türü | Kaynak | Amaç | Linked | Tracking | Güven |
|---|---|---|---|---|---|
| **User Content → Other User Content** | Premium cümleleri; çeviri için yazılan kelime | App Functionality | Evet | Hayır | Kesin (veri akışı). Çeviri kısmı tek başına "not linked" olurdu; tür başına tek cevap verildiği için "linked" |
| **Purchases → Purchase History** | Apple işlem bilgisi | App Functionality | Evet | Hayır | Kesin |
| **Identifiers → Device ID** | (1) Kurulum kimliği, (2) Google Mobile Ads | (1) App Functionality; (2) Third-Party Advertising, Developer's Advertising or Marketing, Analytics | Evet | **Evet — "Used to Track You"** (yalnızca (2), Google; ATT izniyle) | (1) kategori eşlemesi yorum; (2) SDK beyanı + seçenek A |
| **Usage Data → Product Interaction** | (1) AI kullanım sayıları ve ödül kayıtları; (2) Google | (1) App Functionality; (2) Third-Party Advertising, Developer's Advertising, Analytics | Evet | Hayır | (1) yorum; (2) SDK beyanı |
| **Usage Data → Advertising Data** | Google Mobile Ads | Third-Party Advertising, Developer's Advertising, Analytics | Evet | Hayır | SDK beyanı |
| **Location → Coarse Location** | Google (IP'den) | Third-Party Advertising, Developer's Advertising, Analytics; UMP için App Functionality | Evet | Hayır | SDK beyanı |
| **Diagnostics → Crash Data** | Google | Analytics | Hayır | Hayır | SDK beyanı |
| **Diagnostics → Performance Data** | Google; UMP | Third-Party Advertising, Developer's Advertising, Analytics; App Functionality | Hayır | Hayır | SDK beyanı |
| **Diagnostics → Other Diagnostic Data** | Google; **⚠ bizim sunucu loglarımız** | Analytics…; sunucu için App Functionality | Hayır (Google) / **⚠ karar** (sunucu) | Hayır | Sunucu kısmı yorum |

**Beyan edilmeyenler** (kod buna göre; değişirse bu tablo da değişir): Contact Info, Health &
Fitness, Financial Info (ödeme Apple'da), Precise Location, Sensitive Info, Contacts,
Browsing History, Search History, User ID (hesap yok), Photos/Videos, Audio, Gameplay,
Customer Support, Other Data. Öğrenme geçmişi yalnızca cihazdadır, bu yüzden toplanmış
sayılmaz.

**⚠ Açık kararlar:**

1. **Device ID tracking** → § 3: seçenek A seçildi; Device ID "Used to Track You" olarak
   beyan edilir. Kurulum kimliği (1) izleme için kullanılmaz.
2. **Sunucu logları (IP, zaman, durum, süre):** Apple, gönderilip saklanmayan IP'nin
   beyan edilmesi gerekmediğini söylüyor. Ancak loglar Railway'de saklanıyor ve süresi
   doğrulanmadı. Muhafazakâr seçenek: Diagnostics → Other Diagnostic Data, App
   Functionality, **linked** (abonelik hash'i yüzünden).
3. **dictionaryapi.dev ve MyMemory/DeepL'in kendi saklama süreleri** bizim kontrolümüzde
   değil ve doğrulanmadı. Bu yüzden kelimeler Other User Content'e dahil edildi.
4. **OpenAI'ın API veri saklaması** bu sprintte doğrulanmadı. Cümleler zaten Other User
   Content olarak beyan ediliyor; politika metni (`privacy.html` § 2.4) OpenAI'a
   yönlendiriyor.

## 3. ATT / izleme kararı — seçenek A (kullanıcı kararı, 2026-12-06)

**Karar:** ATT, mevcut UMP altyapısı üzerinden (seçenek A). Yeni bağımlılık yok.

**Kaynaklar (resmî belgeler):**

- `react-native-google-mobile-ads` 16.3.0, `docs/european-user-consent.mdx`: *"If you configure
  an ATT message in your Google AdMob account, the UMP SDK will automatically handle the ATT
  alert. This will also show an IDFA explainer message."* Ayrıca bir user tracking usage
  description gerekir.
- AdMob, https://support.google.com/admob/answer/10115331: yayımlanan IDFA explainer mesajı
  (veya AB consent mesajı) *"immediately before the iOS ATT alert"* gösterilir. ATT
  alert'ini durdurmak için mesaj yayından kaldırılır. Bölge, iOS sürümü veya ATT durumu
  hedeflemesi sayfada yazmıyor; Avrupa kullanıcıları IDFA mesajı yerine AB mesajını
  görebilir.
- AdMob, https://support.google.com/admob/answer/7676680: kişiselleştirilmemiş reklamlar
  tanımlayıcıyı hedefleme için kullanmaz, *"they do still use cookies or mobile ad
  identifiers for frequency capping and aggregated ad reporting."* Bu yüzden NPA tek başına
  "izleme yok" sayılmaz.
- Google Mobile Ads SDK 13.1.0 manifest'i Device ID'yi **tracking: true** beyan ediyor (§ 1).
- Apple 5.1.2: izleme için ATT izni gerekir; özellikler izne bağlanamaz.

**Bu dalda uygulananlar (kod):**

- **ATT açıklaması:** `app.json` → `react-native-google-mobile-ads` eklentisi →
  `userTrackingUsageDescription` (Türkçe; tanımlayıcının sıklık sınırı ve toplu raporlama
  için kullanılabileceğini, kişiselleştirilmiş reklam istenmediğini ve izin vermeyenlerde
  her şeyin çalıştığını söyler).
  - Eklenti bunu `NSUserTrackingUsageDescription` olarak yazar
    (`plugin/build/index.js:81-86`).
  - `app.config.js` bu metni `EXPO_PUBLIC_AD_MODE=off` build'ten çıkarır, çünkü reklam
    yoksa izin istemi de olmaz.
- **Sıra:** UMP `gatherConsent` önce çalışır. IDFA mesajı ve ATT alert'i, AdMob'da
  yayımlanmışsa, bu sırada gelir. Ardından `getConsentInfo().canRequestAds` okunur,
  ardından `mobileAds().initialize()` çalışır, en son reklam istenir. ATT kararı her
  reklam isteğinden önce verilir.
- **UMP consent ile ATT karıştırılmaz:**
  - Reklam kapısı yalnızca UMP `canRequestAds`'e bakar.
  - Uygulama ATT durumunu okumaz; `test:ads` G9 bunu kod düzeyinde korur.
  - ATT reddi reklamları kapatmaz, yalnızca IDFA'yı kapatır. Bunu iOS yapar.
- **İzin olsa da olmasa da kişiselleştirilmemiş reklam:** üç reklam türü de
  `requestNonPersonalizedAdsOnly: true` ister (`test:ads` G8).
- **Başka tanımlayıcıyla izleme yok:**
  - Uygulamanın kendi kurulum kimliği yalnızca abonelik cihaz sınırı içindir.
  - Reklam koduna verilmez (G9) ve kimseyle paylaşılmaz.
  - Google SDK'nın IDFA olmadan ne yaptığı Google'ın beyanına tabidir; bizim kodumuzla
    doğrulanamaz.

**Kullanıcının yapacağı AdMob işlemleri (hesap işlemi, bu dalda yapılmadı):**

1. AdMob → Apps: iOS uygulamasını App Store kaydıyla bağla ve gerçek iOS App ID'yi al.
2. AdMob → Privacy & messaging → **IDFA explainer** (Apple ATT) mesajı:
   - iOS uygulamasını ve dilleri (Türkçe) seç;
   - mesajı oluştur ve **yayımla**.
3. Aynı yerde **European regulations (GDPR)** mesajını oluştur ve yayımla. Mevcut kod
   bunun için hazır.
4. Mesaj yayımlanmazsa ATT alert'i hiç çıkmaz. O durumda Device ID tracking beyanı ile
   uygulama davranışı yeniden değerlendirilmeli; App Review'da Info.plist açıklaması var
   ama istem görünmüyor olur.

**Gerçek cihazda doğrulanmadı:** IDFA mesajının ve ATT alert'inin bizim App ID'mizle
gerçekten çıkması; reddedince reklamların kişiselleştirilmemiş olarak sürmesi; Ayarlar →
Gizlilik → İzleme'de uygulamanın görünmesi. Test yolu § 6'da.

## 4. Ödüllü reklam girişleri ve yanlış kelime tekrarı (S3)

**Ürün kararı (kullanıcı, 2026-12-06):** "Yanlışlarını Yeniden Çalış" Free ve Premium için
ödüllü reklamdan **tamamen bağımsızdır**. Reklam hazır, yükleniyor, no-fill, consent reddi
veya kullanılamaz — hangi durumda olursa olsun kullanıcı beklemeden yanlış kelimelerini
yeniden çalışır. Bu akışta ödüllü reklam gösterilmez. (`ResultsScreen.tsx` →
`handleRetryWrong`; `test:ads` G10.)

Ödüllü reklam yalnızca iki reklam destekli girişte kalır ve orada üç duruma ayrılır
(`src/utils/adPolicy.ts` → `rewardedAvailability`, `rewardedChoice`; `test:ads` H1–H10):

| Durum | Ne zaman | Home "+5 Bonus Kelime" | Results "Dersi Yeniden Çalış" |
|---|---|---|---|
| **ready** | Reklam yüklü | Reklam oynar, ödülle bonus | Reklam oynar, ödülle tekrar |
| **loading** (geçici) | Consent kararı bekleniyor, reklam yükleniyor ya da başarısız yükleme 30 sn sonra yeniden deneniyor | "Reklam Hazır Değil" — tek gösterildiği durum | Aynı mesaj |
| **unavailable** (bu açılışta kalıcı) | `off` modu, ödüllü birim yok veya UMP reklama izin vermedi | Düğme **gösterilmez**; reklamsız bonus yok | Düğme **gösterilmez**; reklamsız tekrar yok |

Premium her iki girişte reklamsız geçer (değişmedi).

- **Değişmeyenler:** +5 bonus ve tam ders tekrarının reklam politikası; banner ve
  interstitial politikası; XP, SRS, günlük hak ve tekrar kuralları.
- **Tekrar oturumu (`kind: 'redo'`) ne verir — değişmedi:**
  - Verir: ilk denemede doğru cevaba quiz XP'si (kelime başına günde bir kez,
    `AWARD_QUIZ_XP`; istisnası `docs/learning-engine.md`'de), `MARK_WORD_LEARNED`, yanlışta
    `ADD_DIFFICULT_WORD`, oturum sonunda `UPDATE_STREAK`.
  - Vermez: günlük ders hakkı (`START_LESSON` yalnızca Home'dan), +5 bonus
    (`CLAIM_LESSON_BONUS`), seri bonusu, ders kaydı.
  - Reklam oynamadığı için `RECORD_AD_SHOWN` saymaz.
- Sonuç: Free kullanıcı yanlış kelime tekrarını artık reklamsız ve sınırsız açabilir; tekrar
  oturumunun ödülleri aynı kaldığı için bu bir erişim değişikliğidir, XP ekonomisi
  değişikliği değildir.

## 5. Tutarlılık kontrolü (bu dalda)

- **`privacy.html`** güncellendi:
  - § 2.1: ödül kaydı ve saklama süreleri;
  - § 3: yalnızca kişiselleştirilmemiş reklam, UMP consent, ATT izni (UMP'den ayrı; izin
    verilirse IDFA sıklık sınırı ve toplu raporlama için kullanılabilir, reddedilirse başka
    tanımlayıcıyla izleme yok), Ayarlar'daki "Reklam Gizlilik Tercihleri";
  - § 4: push token yok, yalnızca yerel bildirim;
  - § 8.
- **Uygulama manifest'i** (`app.json` → `ios.privacyManifests`): `NSPrivacyCollectedDataTypes`
  artık uygulamanın **kendi** kesin akışlarını beyan ediyor. Dördü de linked, tracking
  false, amaç AppFunctionality:
  - OtherUserContent;
  - PurchaseHistory;
  - DeviceID;
  - ProductInteraction.
- **Reklam türleri** uygulama manifest'ine yazılmadı: onları Google'ın kendi manifest'i
  beyan ediyor ve Apple gizlilik raporu ikisini birleştirir.
- **Sözleşme dışı bir tutarsızlık (değiştirilmedi):** `privacy.html` iki farklı iletişim
  adresi kullanıyor (§ 7 kişisel Gmail, § 10 `support@wordswipe.app`). Ayarlar'daki "Geri
  Bildirim" `support@wordswipe.app`'e gider. Hangisinin gerçek olduğu kullanıcı kararı.

## 6. UMP ve ATT'yi güvenli test etmek (gerçek App ID + Google test birimleri)

**Neden gerçek App ID:**
- Google, https://developers.google.com/admob/ios/privacy: *"The UMP SDK attempts to display
  a privacy message created from the AdMob Application ID set in your project."*
- Google'ın test App ID'si (`~1458002511`) bizim AdMob hesabımızdaki mesajları yükleyemez.
  O yüzden yalnızca test App ID'li bir build ile bizim consent ve IDFA mesajlarımız
  **doğrulanamaz**.

**Bu dalda mümkün kılınan yol:**
- `EXPO_PUBLIC_AD_MODE=test` build'i, EAS ortamında geçerli bir `ADMOB_APP_ID_IOS` varsa
  **gerçek App ID'yi** kullanır; yoksa Google'ın test App ID'sini (`test:ads` E15/E16).
- Reklam birimleri test modunda her zaman Google'ın demo birimleridir.
- Google, https://developers.google.com/admob/ios/test-ads: demo birimleri *"not associated
  with your AdMob account, so there's no risk of your account generating invalid
  traffic"*.
- **Doğrulanmamış nokta:** gerçek App ID ile demo birimlerinin birlikte kullanılabildiği
  Google belgesinde açıkça yazmıyor. İlk cihaz testinde reklamlarda **"Test mode"**
  etiketi görülmeli. Görülmezse dur ve reklama tıklama.

**Adımlar (dış işlemler kullanıcıda; bu dalda hiçbiri yapılmadı):**

1. AdMob'da gerçek iOS App ID'yi al. IDFA explainer ve GDPR mesajlarını yayımla (§ 3).
2. expo.dev → Environment variables → **preview** ortamına `ADMOB_APP_ID_IOS` ve
   `EXPO_PUBLIC_API_URL` ekle.
3. `testflight` profiliyle build al, Faz 1 dahili teste yükle. Test reklamı ve gerçek App ID
   olur.
4. Gerçek iPhone'da, uygulama ilk kez kurulurken:
   - IDFA explainer → ATT alert → reklam sırasını gözle;
   - **"İzin verme"** ile reklamların yine geldiğini ve "Test mode" etiketini kontrol et;
   - Ayarlar → Gizlilik ve Güvenlik → İzleme'de WordSwipe'ı gör.
5. **ATT'yi yeniden denemek:** uygulamayı silip yeniden kur. Google'a göre ATT durumu
   yalnızca böyle sıfırlanır.
6. **GDPR (AB) mesajı:** Türkiye'den gerçek cihazla görülmez.
   - Google'ın debug coğrafyası (`geography = EEA`) için: *"debug settings only work on test
     devices"*.
   - Simülatörler varsayılan test cihazıdır.
   - Gerçek cihaz için hash'li cihaz kimliği `testDeviceIdentifiers`'a eklenmeli.
   - Mevcut kod debug ayarı geçirmiyor. Eklemek, yalnızca test modunda açılan küçük bir kod
     değişikliğidir; bu dalda yapılmadı, öneri olarak kayıtlı.
7. **Production'dan önce:** `production` profili gerçek App ID'yi ve gerçek birimleri
   ister. Test modu ile production modu aynı build'de asla karışmaz (`test:ads` E8/E9).

