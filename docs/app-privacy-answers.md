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

| Veri | Cihazda | Bizim sunucumuza | Üçüncü tarafa | Saklama | Kullanıcıya bağlı mı |
|---|---|---|---|---|---|
| Öğrenme geçmişi, XP, seri, ayarlar | Evet (AsyncStorage) | Hayır | Hayır | Cihazda | — (toplanmıyor) |
| Free Sentence Builder cümlesi | Evet (yerel kurallar) | Hayır | Hayır | — | — (toplanmıyor) |
| Premium Sentence Builder cümlesi, hedef kelime, yerel kontrol sonucu | Evet | Evet (`/api/sentence-analysis/detailed`) | OpenAI | Sonuç sunucuda abonelikle birlikte ~1 saat (`reservations.result`, yinelenen ücretlendirmeyi önlemek için); loglara yazılmaz | Evet (abonelik) |
| Sentence Builder ödül kaydı (hedef kelime, gün, XP) | Evet | Evet (`sb_awards`, `sb_xp_ledger`) | Hayır | ~3 gün / 2 gün | Evet (abonelik + kurulum kimliği) |
| Apple satın alma bilgisi (orijinal işlem kimliği, ürün, bitiş, yenileme/iade, ortam) | — | Evet (`entitlements`) | Apple (doğrulama) | Abonelik kullanıldığı sürece; silme talep üzerine | Evet |
| Kurulum kimliği (rastgele, cihaz başına) | Evet | Evet (`devices`, Premium) | Hayır | Abonelik kullanıldığı sürece | Evet (abonelik) |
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
| **Identifiers → Device ID** | (1) Kurulum kimliği, (2) Google Mobile Ads | (1) App Functionality; (2) Third-Party Advertising, Developer's Advertising or Marketing, Analytics | Evet | **⚠ Karar (§ 3)** | (1) kategori eşlemesi yorum; (2) SDK beyanı |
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

1. **Device ID tracking** → § 3, ATT kararına bağlı.
2. **Sunucu logları (IP, zaman, durum, süre):** Apple, gönderilip saklanmayan IP'nin
   beyan edilmesi gerekmediğini söylüyor. Ancak loglar Railway'de saklanıyor ve süresi
   doğrulanmadı. Muhafazakâr seçenek: Diagnostics → Other Diagnostic Data, App
   Functionality, **linked** (abonelik hash'i yüzünden).
3. **dictionaryapi.dev ve MyMemory/DeepL'in kendi saklama süreleri** bizim kontrolümüzde
   değil ve doğrulanmadı. Bu yüzden kelimeler Other User Content'e dahil edildi.
4. **OpenAI'ın API veri saklaması** bu sprintte doğrulanmadı. Cümleler zaten Other User
   Content olarak beyan ediliyor; politika metni (`privacy.html` § 2.4) OpenAI'a
   yönlendiriyor.

## 3. ATT / izleme kararı — kaynaklar ve öneri

**Gerçekler:**

- **Google SDK manifest'i:** Google Mobile Ads SDK 13.1.0, Device ID'yi **tracking: true**
  beyan ediyor. Bu bir manifest gerçeği; nasıl yorumlanacağı Google'a ait.
- **Apple:** böyle birleştiren bir SDK'yı uygulamaya koymak, onu bu amaçla kullanmasak
  bile tracking sayılır. Tracking ve reklam tanımlayıcısına erişim için ATT izni gerekir.
- **Uygulama bugün:**
  - ATT istemi yok, `NSUserTrackingUsageDescription` yok;
  - reklamlar `requestNonPersonalizedAdsOnly: true` ile isteniyor.
- **IDFA:** ATT izni yokken iOS reklam tanımlayıcısını vermez.
- **Doğrulanamayan nokta:** Google'ın IDFA dışında bir cihaz kimliğini izleme amacıyla
  kullanıp kullanmadığı. Google'ın `admob/ios/privacy` sayfası bu konuda bir şey söylemiyor.
- **Brief'in kuralı:** kişiselleştirilmemiş reklam isteği tek başına "tracking yok" garantisi
  sayılmaz.

**Bu dalda uygulanan güvenli varsayılan:**

- Production iOS reklamları, gerçek birim kimlikleri girilene kadar **kapalı**.
  `admobUnits.json` boş olduğu için `production` modunda iOS EAS build'i açık hata verir.
- TestFlight build'leri Google'ın **test** birimlerini kullanır.
- Reklam yalnızca UMP `canRequestAds` sonrası istenir.
- Premium kullanıcıdan consent bile istenmez.

**Seçenekler (kullanıcı kararı, production reklamlarını açmadan önce):**

| Seçenek | Ne gerekir | App Privacy | Risk |
|---|---|---|---|
| **A — ATT, UMP üzerinden (önerilen, reklam gelirini korur)** | AdMob → Privacy & messaging'de **IDFA explainer** mesajı (AdMob hesabı işlemi); `app.json` eklentisine `userTrackingUsageDescription` eklenir. **Yeni bağımlılık yok**: istemi UMP gösterir. Bu yol bu sprintte uygulanmadı ve doğrulanmadı | Device ID → **Used to Track You**, Google SDK beyanıyla tutarlı | İzin vermeyenler kişiselleştirilmemiş reklam görür. UMP mesajının ATT istemini gösterdiği gerçek cihazda doğrulanmalı |
| **B — ATT yok, "tracking yok" beyanı** | Kod değişikliği yok | Device ID **tracking: hayır** | SDK manifest'i ile çelişir; Apple'ın "SDK davranışından geliştirici sorumlu" ilkesi karşısında **doğrulanamaz**. Önerilmez |
| **C — iOS'ta reklam yok (ilk sürüm)** | `production` profilinde `EXPO_PUBLIC_AD_MODE=off` | Reklam kaynaklı satırlar düşer (yalnızca 1. bölümün uygulama satırları kalır) | Free gelir yok. Rewarded reklama bağlı bonus ders ve yeniden çalışma Free'de "Reklam Hazır Değil" mesajında kalır (§ 4) |

Seçilen yol `docs/launch-readiness.md`'ye ve bu belgeye yazılmadan gerçek iOS reklam
kimlikleri girilmemeli.

## 4. Reklamsız durumda öğrenme akışı

Reklam kapalıysa veya consent reklama izin vermiyorsa:

- Free kullanıcının temel akışı **çalışır**: günlük ders, flashcard, quiz, SRS ve yerel
  Sentence Builder.
- Reklama bağlı iki **bonus**, mevcut monetization kuralı gereği açılmaz:
  - Home'daki "+5 kelime" bonusu;
  - Results'taki "Yanlışlarını Yeniden Çalış".
- Bu iki noktada kullanıcı "Reklam henüz yüklenmedi. Birkaç saniye bekleyip yeniden dene."
  mesajını görür. Reklam kalıcı olarak kapalıyken bu metin **yanıltıcıdır**.
- Kural değişikliği (reklamsız bonus) veya metin değişikliği kullanıcı kararıdır; bu dalda
  değiştirilmedi.

## 5. Tutarlılık kontrolü (bu dalda)

- **`privacy.html`** güncellendi:
  - § 2.1: ödül kaydı ve saklama süreleri;
  - § 3: yalnızca kişiselleştirilmemiş reklam, UMP consent, ATT istemi yok / IDFA yok,
    Ayarlar'daki "Reklam Gizlilik Tercihleri";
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
