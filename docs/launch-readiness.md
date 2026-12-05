# Lansman hazırlığı — Sandbox, Railway, TestFlight ve gerçek cihaz (Sprint 8.5)

Bu belge **sıralı operatör adımlarıdır**. Hiçbiri bu sprintte yapılmadı. Apple hesabı,
App Store Connect, Railway deploy ve gerçek ödeme kullanıcı onayı ister. Mimari ayrıntı:
`docs/subscription-architecture.md`; öğrenme kuralları: `docs/learning-engine.md`.

**Bu belge "lansmana hazır" demez.** Gerçek Apple Sandbox ve production doğrulaması
yapılmadan böyle bir iddia yapılmaz.

## 0. Doğrulama katmanları

| Katman | Ne kanıtlar | Sprint 8.5 durumu |
|---|---|---|
| **Mock** | Sahte Apple PKI + sahte App Store Server API + gerçek `server.ts`; sahte StoreKit (`scripts/support/store-fakes.cjs`); sahte OpenAI | Yapıldı: dokuz CI kapısı, mutasyon testleri |
| **Yerel (loopback)** | Aynı süitler 127.0.0.1'de; simülatörde mock Premium ve yerel backend | Yapıldı. Mock Premium, gerçek satın alma **değildir** |
| **Apple Sandbox** | Gerçek StoreKit, gerçek Apple imzalı JWS, Sandbox bildirimleri | **Yapılmadı** |
| **Production** | Railway'de canlı backend, gerçek satın alma | **Yapılmadı** |

Ücretli API harcaması bu sprintte **$0**'dır. Canlı OpenAI veya DeepL çağrısı yapılmadı.

## 1. Apple Sandbox — sıralı adımlar

Önkoşul (onay ister): App Store Connect erişimi, Sandbox test hesabı, Railway'de Sandbox'a
izin veren bir backend (`APPLE_ALLOWED_ENVIRONMENTS=Production,Sandbox`, § 2).

1. App Store Connect → iki otomatik yenilenen abonelik, **tek grupta**, kimlikler
   `src/config/subscriptionProducts.ts` ile birebir. Bu kimlikler bu belgede tekrar
   yazılmaz; kaynak dosyadır.
2. In-App Purchase anahtarı (`.p8`), Key ID, Issuer ID, uygulamanın sayısal Apple ID'si
   → Railway değişkenleri (§ 2). `.p8` depoya, sohbete veya loga **konmaz**.
3. App Store Server Notifications **V2**, Sandbox URL'si: `https://<railway-domain>/api/apple/notifications`.
4. TestFlight build'i (§ 3 engelleri çözüldükten sonra) → Sandbox hesabıyla gerçek iPhone.
5. `docs/subscription-architecture.md` § 13'ün 12 maddesi, sırayla.
6. **Sprint 8.5'e özgü kontroller:**
   1. **C-L1:** Bitmemiş eski bir işlem varken yeni satın alma yap. Sonuç ekranı yeni
      satın almanın sonucunu göstermeli; "doğrulanamadı" görünmemeli. Sonra satın alma
      sayfasını iptal et: paywall takılı kalmamalı.
      - Doğrulanacak native varsayım: kendi işlem olayı, `requestPurchase` sonuçlanmadan
        önce veya en geç 1,5 sn içinde JS'e ulaşıyor.
      - Ulaşmıyorsa (`subscription-architecture.md` § 14, kalan risk) yalnızca sonuç
        ekranı yanlış olur, Premium kaybolmaz.
   2. **M3:** Aynı aboneliği iki cihazda 60 sn içinde art arda geri yükle. İkisi de
      Premium olmalı. Sunucu loglarında ikinci verify için Apple çağrısı görünmemeli. Log
      yalnızca sayı ve sonuç içerir, JWS içermez.
   3. **M3 + iade:** Sandbox'ta iade/iptal et. Bildirim gelince erişim dakikalar içinde
      402 olmalı. Cihaz iade edilmiş işlemi gösterirse yeni oturum verilmemeli.
   4. **L4:** App Store Connect'ten aynı bildirimi yeniden gönder. Erişim değişmemeli,
      bildirim yalnızca bir kez uygulanmalı.
   5. **A3 ödül:**
      - PERFECT cümle +10, ACCEPTABLE +5, FLAWED/REJECTED 0.
      - Aynı kelimede aynı gün ikinci PERFECT 0 verir ("bugünkü puanını zaten aldın").
      - Uçak modunda gönderip yanıtı kaybet, sonra tekrar aç: ödül bir kez kurtarılır.
   6. **A11 kopya:**
      - Kelimenin örnek cümlesini aynen yaz: "Örnek cümleyi doğru tekrar ettin…" görünmeli.
        `X-Quota-Remaining` **değişmemeli**, XP 0 kalmalı.
      - Kartta gösterilen **düzeltmeyi** yazmak ise kopya sayılmaz ve puan alabilir.
   7. **Sandbox bütçesi ayrıdır:** `SANDBOX_AI_*_BUDGET_USD`. İnceleme ve TestFlight
      testleri Production bütçesini tüketmez.

## 2. Railway — sıralı operatör kontrol listesi

Yalnızca değişken **adları** yazılır. Değerler bu belgeye, depoya veya loglara girmez.
Deploy onay ister.

1. **Tek örnek + volume.** Servise volume eklenir; `RAILWAY_VOLUME_MOUNT_PATH` otomatik
   gelir. Volume'lü serviste replica olmaz; SQLite tek yazıcıdır.
2. **`PAID_AI_DB_PATH`** volume altında olmalı (verilmezse `<volume>/paid-ai.db`). Volume
   dışındaki bir yol her deploy'da defteri, kotayı ve ödül kayıtlarını siler.
3. **Node ≥ 22.13** (`node:sqlite`). `NIXPACKS_NODE_VERSION=22` verilir ve build
   günlüğünde sürüm görülür.
   - **M2 açık:** `package.json`'a `"engines": { "node": ">=22.13" }` eklenmesi
     önerilir. Yerelde Node 23 uyarısı nedeniyle eklenmedi; karar ve onay kullanıcının.
4. **Sırlar** (Railway "sealed" değişken olarak; adlar):
   - `ENTITLEMENT_TOKEN_SECRET` (≥ 32 karakter)
   - `APPLE_IAP_KEY_ID`, `APPLE_IAP_ISSUER_ID`, `APPLE_IAP_PRIVATE_KEY`
   - `OPENAI_API_KEY`
   - `DEEPL_API_KEY` (çeviri kullanılacaksa)
5. **Apple kimlikleri:** `APPLE_APP_APPLE_ID`, `APPLE_BUNDLE_ID` (varsayılan
   `com.anilgoktepe.wordswipe`).
6. **Ortam:** `APPLE_ALLOWED_ENVIRONMENTS`.
   - App Review ve TestFlight süresince `Production,Sandbox`. İnceleme ekibi Sandbox'ta
     satın alır; Sandbox kapalıysa inceleme Premium'u açamaz (2.1(b), § 3).
   - Bu ayarda sunucu, ayrı Sandbox kotası ve bütçesi hakkında uyarı loglar.
   - `APPLE_API_BASE_URL` ve `APPLE_TEST_ROOT_CA_FILE` **yalnızca testtir**; production'da
     tanımlanmaz.
7. **Model ve bütçeler:**
   - Değişmeyenler:
     - `OPENAI_MODEL` (varsayılan `gpt-6-luna`; bu sprintte değişmedi);
     - `PREMIUM_DAILY_AI_ANALYSES` (50; paywall sayıyı buradan alır);
     - `PREMIUM_DAILY_TRANSLATIONS`.
   - USD bütçeleri: `AI_DAILY_BUDGET_USD` / `AI_MONTHLY_BUDGET_USD`.
   - Sandbox bütçeleri: `SANDBOX_AI_DAILY_BUDGET_USD` / `SANDBOX_AI_MONTHLY_BUDGET_USD`.
     `SANDBOX_DAILY_AI_ANALYSES` paywall'daki sayıdan küçük verilmez.
   - Eski sayaçlar, abone sayısına göre: `AI_DAILY_GLOBAL_LIMIT`, `AI_DAILY_CLIENT_LIMIT`,
     `AI_MAX_CONCURRENT`, `AI_MAX_CONCURRENT_PER_CLIENT`.
   - Sentence Builder XP defteri kotadan **ayrıdır**; ayarı yoktur.
8. **`LT_API_URL` tanımlanmaz.** Tanımsız = LanguageTool kapalı. Public LanguageTool
   API'si verilse de yok sayılır.
9. **Ağ:**
   - `CORS_ALLOWED_ORIGINS`: production varsayılanı boş liste; native uygulama `Origin`
     göndermez.
   - `TRUST_PROXY_HOPS`: varsayılan 1, Railway'in tek proxy katmanı. 0 production'da
     uyarı üretir ve hız sınırları proxy IP'sine göre çalışır.
   - `DISABLE_RATE_LIMIT` production'da **tanımlanmaz**.
   - `PORT` ve `NODE_ENV` Railway'den gelir; strict mod Railway'de her zaman açıktır.
10. **Deploy sonrası (onaylı deploy'dan sonra):**
    - `GET /health`: `commit` alanı deploy edilen commit olmalı (`RAILWAY_GIT_COMMIT_SHA`).
    - `GET /api/entitlement/policy` → `paidAiAvailable: true` ve doğru günlük sayı. `false`
      ise uygulama satış başlatmaz (bilerek). Önce eksik sır veya bütçe aranır.
    - Loglarda cümle, JWS, token veya anahtar **olmamalı**.

## 3. TestFlight / App Store incelemesi (salt okunur, resmî belgelere karşı)

Kaynaklar 2026-12-05'te okundu. `[özet]` işaretli alıntılar sayfa kesildiği için model
özetidir, birebir değildir. Dördüncü kaynak (`describing-use-of-required-reason-api`) gövde
döndürmedi.

### Apple ne diyor

- **2.1(b), birebir:** *"If you offer in-app purchases in your app, make sure they are
  complete, up-to-date, visible to the reviewer and functional."*
- **Gönderimden önce, birebir:** *"Enable backend services so that they're live and
  accessible during review."*
- **3.1.2(c) [özet]:** *"Before asking a customer to subscribe, you should clearly describe
  what the user will get for the price."*
- **Abonelik kayıt ekranı, birebir** (`developer.apple.com/app-store/subscriptions/`):
  - *"Subscription name and duration, and the content or services provided during the
    subscription period"*
  - *"Full renewal price, shown clearly and prominently, and localized in available
    currencies"*
  - *"A way for current subscribers to sign in or restore purchases"*
  - *"your app and App Store metadata must include links to your Terms of Use and Privacy
    Policy."*
  - *"the amount that will be billed must be the most prominent pricing element in the
    layout."*
- **2.5.18 [özet]:** geçiş reklamları reklam olduklarını açıkça belirtmeli.
- **4.5.4 [özet]:** uygulama, push bildirimi olmadan çalışabilmeli.
- **5.1.1(i) [özet]:** gizlilik politikası bağlantısı App Store Connect metadata'sında
  olmalı.
- **5.1.2 [özet]:** izleme (tracking) için App Tracking Transparency ile açık izin gerekir.
- **Yükleme koşulları, birebir** (`developer.apple.com/news/upcoming-requirements/`):
  - 28 Nisan 2026'dan beri: *"Apps uploaded to App Store Connect must be built with
    Xcode 26 or later using an SDK for iOS 26"*.
  - 9 Eylül 2026'dan beri: *"must target iOS 13 or later"*.
  - 1 Mayıs 2024'ten beri: *"You'll need to include approved reasons for the listed APIs
    used by your app's code"* … *"(including from third-party SDKs) to upload"*.
- **TestFlight [özet]:**
  - Harici test kullanıcıları için ilk build Beta App Review'dan geçer.
  - Build en fazla 90 gün test edilir.
  - Test bilgileri gerekir: açıklama, test edilecekler, geri bildirim e-postası.

### Koddan okunan durum (statik çıkarım)

**Engeller.** Bunlar çözülmeden TestFlight'a gönderilmemeli:

1. **iOS reklam birimi kimlikleri yer tutucu.** `src/config/adConfig.native.ts`'te
   Release'te (`__DEV__ === false`) kullanılan banner, geçiş ve ödüllü kimlikler
   `ca-app-pub-XXXXXXXXXXXX/XXXXXXXX`. TestFlight ve App Store build'i bu kimliklerle reklam
   isteği yapar. Gerçek kimlikler kullanıcının AdMob hesabından gelir; uydurulmaz.
2. **AdMob uygulama kimliği test kimliğine düşüyor.** `app.config.js`, build sırasında
   `ADMOB_APP_ID_IOS` verilmezse Google'ın herkese açık test kimliğini kullanır.
   `app.json`'daki eklenti yapılandırması da test kimliğidir. Build ortamında gerçek
   kimlik verilmeli.
3. **Gizlilik beyanı ile gerçek veri akışı ayrışıyor.**
   - Uygulama manifest'i (`app.json` `privacyManifests`, prebuild çıktısı):
     `NSPrivacyCollectedDataTypes` **boş**, `NSPrivacyTracking` false.
   - Oysa:
     - Premium cümleler sunucuya gider;
     - satın alma doğrulanır;
     - kurulum kimliği (`install_id`) sunucuda tutulur;
     - **Google Mobile Ads SDK 13.1.0'ın kendi manifest'i** şu veri türlerini beyan eder:
       Device ID (**tracking: true**, linked: true), Advertising Data, Product
       Interaction, Coarse Location (linked), Performance, Crash ve diğer tanılama verileri.
   - App Store Connect "App Privacy" cevapları ve uygulama manifest'i, bu akışlara göre
     kullanıcı tarafından karara bağlanmalı. Örnekler: cümle "User Content",
     satın alma "Purchases", kurulum kimliği.
4. **ATT ve izleme kararı.**
   - Bugün ATT istemi yok ve reklamlar `requestNonPersonalizedAdsOnly: true` ile isteniyor.
   - Buna rağmen SDK manifest'i Device ID'yi tracking olarak beyan ediyor.
   - Karar kullanıcının: ya ATT istemi + `NSUserTrackingUsageDescription` eklenir, ya da
     izleme yapılmadığı App Privacy'de beyan edilip SDK yapılandırmasıyla desteklenir.
     5.1.2'ye göre izleme ATT izni ister.
   - Bu belge hangisinin yeterli olduğunu **doğrulamadı**.

**Düzeltilmesi gerekenler (engel değil, inceleme riski):**

5. `NSLocalNetworkUsageDescription` metni "Bu uygulama yerel ağ erişimi gerektirmez."
   İzin açıklaması, izni neden istediğini söylemeli. Anahtar gereksizse kaldırılması
   değerlendirilmeli.
6. `NSUserNotificationsUsageDescription` iOS'un tanıdığı bir anahtar değil. Bildirim izni
   için iOS açıklama metni istemez. Zararsızdır ama etkisizdir.
7. `supportsTablet: true`: App Store iPad ekran görüntüleri ister ve inceleme iPad'de de
   yapılabilir. iPad düzeni bu sprintte test edilmedi.
8. `buildNumber` "2". Her yükleme bir artırılmalı. `version` 1.1.0.

**Uyanlar (koddan veya yerel ortamdan):**

- Yerel Xcode 27 ve iOS 26+ SDK yükleme koşulunu karşılar. Deployment target 15.1 ≥ 13.
- Paywall:
  - fiyatı StoreKit'ten gösterir;
  - geri yükleme düğmesi, Gizlilik Politikası ve Kullanım Koşulları (EULA) bağlantıları var;
  - fiyat yüklenemezse "Yeniden dene" (Sprint 8.5) gösterir;
  - `paidAiAvailable: false` iken satış başlatmaz.
  - "Faturalanacak tutar en belirgin fiyat öğesi" ölçütü ekran görüntüsüyle gerçek
    cihazda kontrol edilmeli.
- Bildirim izni açılışta istenmiyor, yalnızca ilk dersten sonra bir kez veya Ayarlar'dan
  isteniyor. Uygulama bildirimsiz çalışır (4.5.4).
- **Required reasons:** prebuild'in ürettiği uygulama manifest'i FileTimestamp,
  UserDefaults, DiskSpace ve SystemBootTime kategorilerini beyan ediyor. Google SDK'larının
  kendi manifest'leri pod'larda var. Yükleme sırasındaki kontrol yalnızca gerçek yüklemede
  görülür.
- `ITSAppUsesNonExemptEncryption: false` (yalnızca HTTPS).

### App Review için

- 2.1(b) gereği inceleme süresince backend canlı olmalı ve Sandbox'a izin vermeli (§ 2,
  adım 6).
- Uygulamada hesap sistemi yok; demo hesap gerekmez. İnceleme notunda şunlar yazılmalı:
  - Premium'un Sandbox satın almasıyla açıldığı;
  - Sentence Builder ayrıntılı analizinin günlük sınırı (policy'deki sayı).

## 4. Gerçek iPhone kontrol listesi

Simülatörde yapılamayan veya yapılmayan her şey. Her madde gerçek cihazda, TestFlight
build'iyle.

1. **Bildirim teslimi ve saati:**
   - Results teklifini kabul et ve iOS izin istemini gör.
   - Ayarlar'da saati değiştir; seçilen saatte tek bildirim gelmeli.
   - O gün çalışılınca bildirim gelmemeli.
   - Tekrar sayısı, bildirim saatinde "Tekrar Et"in gösterdiğine eşit olmalı.
   - İzni iOS Ayarlar'dan kapat: bildirim gelmemeli. Uygulama Ayarları'ndaki anahtar açık
     görünmeye devam eder (bilinen sınır).
   - Saat dilimi değiştirildiğinde ve DST gününde kontrol et.
2. **VoiceOver ile gerçek geçiş.** Simülatörde yalnızca erişilebilirlik ağacı okundu;
   VoiceOver'ın kendisi **test edilmedi**. Kontrol edilecek ekranlar:
   - Home, ders, quiz (Yeniden soru rozeti);
   - Results;
   - Cümle Kur (dilbilgisi satırları "Hata: …" diye okunmalı, ikon glifleri okunmamalı);
   - Kelime Havuzu ("Kelime ekle");
   - Paywall ("Yeniden dene").
3. **AX5 + klavye:**
   - En büyük yazı boyutunda Cümle Kur'da klavye açıkken "Hedef kelime: …" satırı
     görünmeli.
   - Giriş alanı ve "Analiz Et" görünür kalmalı.
4. **A10 devam:**
   - Dersin ortasında uygulamayı zorla kapat ve aç: aynı karttan/sorudan devam etmeli.
   - Telefonu yeniden başlat ve aynı kontrolü yap.
   - Gece yarısını geçen bir dersi ertesi gün aç: o günün hakkı kullanılmamış olmalı.
5. **Gün dönümü:**
   - Uygulama ön plandayken yerel gece yarısını geç.
   - 00:00–03:00 (TR) arasında quiz yeni güne geçmiş, Sentence Builder XP defteri hâlâ
     önceki UTC gününde olmalı (bilinçli, `learning-engine.md` §7).
6. **Release performansı ölçülmedi.** Kaydırma, liste ve animasyon akıcılığı yalnızca debug
   build'de simülatörde görüldü. Release build'de cihazda gözlenmeli.
7. **Reklamlar** (gerçek kimliklerle, § 3 engel 1–2 çözüldükten sonra):
   - Free'de banner ve geçiş reklamı gelmeli; geçiş reklamı reklam olduğunu belirtmeli.
   - Premium'da reklam olmamalı.
8. **Satın alma akışları:** § 1'deki Sandbox adımları; iptal, Ask to Buy, geri yükleme,
   iade, yenileme.
9. **Safe area:** tab bar'sız ekranlarda (paywall, Results) içeriğin ana ekran çubuğuna
   göre bitişi gözlenmeli. Açık madde (`docs/design-system.md` §8).
