# Lansman hazırlığı — reklam, App Store Connect, Railway, TestFlight ve gerçek cihaz

Sprint 8.5'te yazıldı; "Launch Configuration & TestFlight Preparation" görevinde
(`feat/launch-configuration`) güncellendi.

Bu belge **sıralı operatör adımlarıdır**. Hiçbiri yapılmadı. Apple hesabı, App Store
Connect, AdMob hesabı, Railway deploy, EAS build ve gerçek ödeme kullanıcı onayı ister.

İlgili belgeler:
- Mimari: `docs/subscription-architecture.md`.
- Öğrenme kuralları: `docs/learning-engine.md`.
- App Privacy cevap taslağı ve veri akışı envanteri: `docs/app-privacy-answers.md`.
- İlk gerçek iPhone betası (sunucusuz, $0, yerel Xcode): `docs/device-beta.md`.

**Bu belge "lansmana hazır" demez.** Gerçek Apple Sandbox ve production doğrulaması
yapılmadan böyle bir iddia yapılmaz.

## 0. Doğrulama katmanları

| Katman | Ne kanıtlar | Sprint 8.5 durumu |
|---|---|---|
| **Mock** | Sahte Apple PKI + sahte App Store Server API + gerçek `server.ts`; sahte StoreKit (`scripts/support/store-fakes.cjs`); sahte OpenAI | Yapıldı: dokuz CI kapısı, mutasyon testleri |
| **Yerel (loopback)** | Aynı süitler 127.0.0.1'de; simülatörde mock Premium ve yerel backend | Yapıldı. Mock Premium, gerçek satın alma **değildir** |
| **Apple Sandbox** | Gerçek StoreKit, gerçek Apple imzalı JWS, Sandbox bildirimleri | **Yapılmadı** |
| **Production** | Railway'de canlı backend, gerçek satın alma | **Yapılmadı** |

Lansman yapılandırması görevinde:
- **Mock** katmanı yapıldı: on CI kapısı (yeni `test:ads` dahil) ve reklam/consent
  mutasyonları.
- Sahte bir reklam SDK'sı kullanıldı. Gerçek AdMob ve gerçek UMP formu yalnızca **gerçek
  build'de** görülür.

Ücretli API harcaması **$0**'dır. Canlı OpenAI veya DeepL çağrısı yapılmadı.

## 0a. Reklam modları — TestFlight ve production ayrımı

Mod build sırasında `EXPO_PUBLIC_AD_MODE` ile seçilir. Kurallar `src/utils/adPolicy.ts`'te,
testler `scripts/ad-policy-test.ts`'te.

| EAS profili | EAS `environment` | `EXPO_PUBLIC_AD_MODE` | Reklam birimleri | AdMob App ID | ATT açıklaması |
|---|---|---|---|---|---|
| `development` (dev client) | (yazılmadı → EAS varsayılanı `development`) | — → `test` | Google demo birimleri | gerçek varsa o, yoksa Google test | var |
| `preview` (internal) | `preview` | `test` | Google demo birimleri | gerçek varsa o, yoksa Google test | var |
| **`testflight`** (store) | **`preview`** | `test` | Google demo birimleri | gerçek varsa o, yoksa Google test | var |
| **`production`** | **`production`** | `production` | `src/config/admobUnits.json` | yalnızca gerçek (`ADMOB_APP_ID_IOS` / `_ANDROID`) | var |
| herhangi bir release, mod `off` | — | `off` | hiç istek yok | Google test (SDK için; başlatılmaz) | **yok** |

Bilinen sınır (kabul edildi): EAS dışında, modu **boş** bırakılmış yerel bir release build
uygulamada reklamı kapatır (`off`), ama `app.config.js` boş modu `off` saymadığı için ATT
açıklaması plist'te kalır. `testflight` ve `production` EAS build'leri boş modda zaten durur (release kontrolü,
`RELEASE_PROFILES`; diğer profiller bu kontrole girmez). App Store'a giden yol bu iki
profil olduğu için sınır yalnızca yerel deneme build'lerini etkiler.

**EAS ortamları — açık ayrım:**
- `eas.json`'da her release profili kendi ortamını açıkça seçer: `testflight`/`preview` →
  `preview`, `production` → `production` (`test:ads` F18).
- Kurulu `eas-cli` 18.3.0'ın şeması `environment` alanını kabul ediyor. Alan verilmezse
  `distribution: store` profili **`production`** ortamını kullanır
  (`eas-cli` kaynağı: `build/build/evaluateConfigWithEnvVarsAsync.js:63-67`). `testflight`
  `production`'dan türediği için önceden production değişkenlerini alıyordu; artık açıkça
  `preview`. Sonuç: TestFlight için `EXPO_PUBLIC_API_URL` (ve UMP/ATT testi yapılacaksa
  `ADMOB_APP_ID_IOS`) **preview ortamına** girilmeli.
- Aynı kaynağa göre (`:44-53`) `eas.json` profil `env`'i, expo.dev ortam değişkenini ezer.
  Bu yüzden `EXPO_PUBLIC_API_URL` ve App ID'ler `eas.json`'a yazılmadı.
- expo.dev → Environment variables'ta:
  - **preview** ortamı: `EXPO_PUBLIC_API_URL` (TestFlight'ın backend'i) ve isteğe bağlı
    `ADMOB_APP_ID_IOS` (UMP/ATT testi için, `app-privacy-answers.md` § 6);
  - **production** ortamı: `EXPO_PUBLIC_API_URL`, `ADMOB_APP_ID_IOS`,
    `ADMOB_APP_ID_ANDROID`.
- `EXPO_PUBLIC_AD_MODE` EAS ortamına değil, `eas.json` profil `env`'ine yazılı. Böylece
  modu git geçmişinde görürsün.
- Aynı Railway backend'i iki ortamda da kullanılabilir. Sandbox satın almaları backend'de
  ayrı tutuluyor (Sprint 6.1). Değer yine de her ortamda ayrı girilir.
- **Tutarlılık testleri** (`test:ads`, build yapmaz): profil ↔ ortam (F18), profil ↔ reklam
  modu (E8/E9/F6–F8), backend URL'si public https olmalı (E10, E19/E20: localhost, noktasız ad,
  127/10/192.168/172.16–31/169.254/100.64–127 ve `.local`/`.internal`/`.lan`/`.home.arpa`
  reddedilir; sondaki nokta temizlenir), production'da test App ID yok (E3/E4).
- **Test edilemeyen nokta:** EAS'in seçilen ortamdaki değişkenleri build'e gerçekten
  yüklediği. Bu yalnızca bir EAS build'inde görülür; build bu dalda yapılmadı.
  `app.config.js` eksik `EXPO_PUBLIC_API_URL`'de release build'i durdurduğu için hata
  sessiz kalmaz.

**Yerel `ios/` ile EAS girdileri ayrı (doğrulandı):**
- `ios/WordSwipengilizceren.xcodeproj/project.pbxproj` `.gitignore:44`'e takılıyor ve
  `.easignore` yok.
- Kurulu `eas-cli`'nin `project/workflow.js` → `resolveWorkflowAsync` fonksiyonu bu
  durumda iOS'u **managed** sayıyor. EAS, native projeyi kendi sunucusunda
  `app.json` + `app.config.js`'ten üretiyor; yerel `ios/` yüklenmiyor (`test:ads` F21).
- **Sonuç 1:** bu daldaki Info.plist, ATT ve privacy manifest değişiklikleri EAS build'ine
  girer, ama yerel `ios/`'a girmez. Yerel `xcodebuild` eski Info.plist'le çalışır.
  Yeniden üretmek (`expo prebuild`) onay ister; yapılmadı.
- **Sonuç 2 (yerelde çözüldü, EAS'te ölçülmedi — PR #13):** Xcode 27 için gereken
  deployment-target `post_install` hook'u artık yerel config plugin
  `plugins/withIosNativeFixes.js` ile prebuild'de üretiliyor; yeni bağımlılık yok.
  - Yerelde ölçüldü: temiz prebuild sonrası imzasız Release build başarılı.
  - Plugin `app.json`'da kayıtlı olduğu için EAS prebuild'i de onu uygular. EAS'in Xcode
    imajında henüz **build yapılmadı**; sonuç beklenen, ölçülmüş değil.
  - **Expo SDK 58 (2026-12-08, `feat/expo-sdk-58`):** plugin kaldırıldı. Taban artık Expo
    autolinking'de, push entitlement'ı resmî `enableRemoteNotifications: false` ile kapalı.
    EAS'te yine ölçülmedi.
  - Plugin `aps-environment`'ı da kaldırıyor. EAS'in yetenek senkronu bu yüzden App ID'deki
    Push Notifications'ı **kapatabilir**. Bu doğrulanmadı; yalnızca yerel bildirim
    kullanan uygulama için zararsız.
  - Gerekçe ve ölçüm: `docs/device-beta.md` § 6.

**Kurallar:**
- `production` modu eksik veya yer tutucu bir birimi **kapatır**; test birimine düşmez.
- `test` modu hiçbir production birimini kullanmaz.
- EAS build çalışanında (`EAS_BUILD=true`) `app.config.js` şu durumlarda build'i **açık
  hatayla durdurur**:
  - `production`/`testflight` profilinde mod yok;
  - `production` profilinde `test`, ya da `testflight` profilinde `production` modu;
  - `EXPO_PUBLIC_API_URL` https değil;
  - `production` modunda App ID veya birim kimliği eksik.
- Yerelde aynı sorunlar yalnızca uyarı olarak yazılır, çünkü EAS sırları yerelde yüklenmez.
- Elle kontrol (build yapmaz):
  `EAS_BUILD=true EAS_BUILD_PROFILE=production EAS_BUILD_PLATFORM=ios EXPO_PUBLIC_AD_MODE=production npx expo config --type public`

**Reklam isteği kuralı:**
- Yalnızca Free kullanıcı için, kayıtlı ilerleme (Premium bayrağı) yüklendikten **ve** bu
  açılıştaki ilk abonelik kontrolü yanıt verdikten sonra (mağaza/sunucuya ulaşılamazsa da
  biter; doğrulama en çok 15 sn). Yeniden yükleme sonrası abone, sunucu yanıtı gelmeden
  consent formu görmez. Kalan kenar durum: sunucuya hiç ulaşılamazsa kayıtlı bayrak geçerli.
- Google UMP `canRequestAds` sonrası. Consent her açılışta bir kez sorulur.
- Premium kullanıcıdan consent istenmez, reklam isteği yapılmaz.
- Consent alınamazsa reklam yoktur.
- UMP gerektirirse (ör. AB/UK) Ayarlar'da "Reklam Gizlilik Tercihleri" görünür; tercih
  geri çekilirse reklamlar durur.

**Bugünkü durum:**
- `admobUnits.json`'da iOS birimlerinin üçü de boş.
- Android'de banner ve geçiş reklamı dolu, ödüllü boş.
- Bu yüzden `production` profiliyle bir iOS EAS build'i, gerçek kimlikler girilene kadar
  **kasıtlı olarak** başarısız olur. Reklamsız yayın için o profilde `off` seçilmeli
  (`docs/app-privacy-answers.md` § 3, seçenek C).

**Uyarı — TestFlight build'i App Store'a gönderilmez.** `testflight` profiliyle alınan
build test reklamı içerir. App Store incelemesine **yalnızca `production` profiliyle alınmış
ayrı bir build** gönderilir.

**S4 — test reklamlı build'in App Store'a kaçmasına karşı korumalar:**

Teknik olarak var olanlar:
- `production` profili test modunu reddeder; `testflight` profili production modunu
  reddeder. EAS build'i durur (E8/E9).
- `production` modu test App ID'yi ve test birimlerini asla kullanmaz (A10/A11/E3).
- Test reklamları Google'ın **"Test mode"** etiketini taşır. İnceleme veya dahili testte
  görünür.

Teknik olarak **yok** — süreç gerekir:
- App Store Connect, aynı sürüme yüklenmiş herhangi bir store build'ini incelemeye
  seçtirebilir.
- `eas submit --latest` profil ayırt etmeden son build'i alabilir. Bu bir **çıkarım**;
  `eas-cli` kaynağında doğrulanmadı. Bu yüzden:
  1. App Store'a giden build için yalnızca
     `eas build --profile production --platform ios --auto-submit` ya da
     `eas submit --platform ios --id <production build id>` kullan; `--latest` kullanma.
  2. ASC'de sürümün build'ini seçmeden önce build numarasını EAS build listesindeki
     **production** profilli build ile karşılaştır.
  3. TestFlight build'lerini yalnızca dahili gruba ekle (Faz 1). Harici teste (Faz 2)
     yalnızca bilinçli olarak geç.

**"TestFlight Internal Only" (Apple):**
- Apple'a göre Xcode veya Xcode Cloud ile **TestFlight Internal Only** olarak yüklenen build
  ASC'de "internal" işaretlidir. Yalnızca dahili test gruplarına eklenebilir; harici teste
  veya müşterilere gönderilemez.
  Kaynak: https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers
- App Review'a gönderilip gönderilemeyeceği sayfada ayrıca yazmıyor.
- **EAS desteği doğrulanmadı:**
  - Kurulu `eas-cli` 18.3.0'ın `eas.json` build ve submit şemalarında, ve Expo'nun `eas.json`,
    `submit/ios`, `build-reference/ios-builds` belgelerinde böyle bir seçenek yok.
  - Submit profilindeki `groups` yalnızca build'i dahili gruplara ekler; build'i
    "internal only" yapmaz.
  - Bu yüzden EAS ile bu koruma **varsayılmaz**.
- **Faz 1 için seçenekler:**
  - (a) EAS build + yalnızca dahili grup + yukarıdaki süreç. Önerilen; mevcut araçlar.
  - (b) Yerel Xcode Organizer ile "TestFlight Internal Only" yükleme. Bu, yerel `ios/`'u
    yeniden üretmeyi (`expo prebuild`, onay ister) ve Xcode 27 ile release archive almayı
    gerektirir. Bu dalda yapılmadı.

**Ödüllü reklam girişleri (S3 — düzeltildi).**
- "Yanlışlarını Yeniden Çalış" ödüllü reklamdan tamamen bağımsız: Free ve Premium, her
  reklam durumunda beklemeden açar (ürün kararı 2026-12-06). Tekrar oturumunun kuralları
  değişmedi (günlük hak, +5 bonus, seri bonusu, kayıt yok).
- "+5 Bonus Kelime" ve "Dersi Yeniden Çalış" reklam destekli kaldı; kalıcı durumda (`off`
  modu, ödüllü birim yok, UMP reklama izin vermedi) gösterilmez.
- "Reklam Hazır Değil" yalnızca bu iki girişte, geçici durumda görünür.
Ayrıntı: `app-privacy-answers.md` § 4.

## 1. App Store Connect ve Apple Sandbox — sıralı adımlar

Önkoşul (onay ister):
- App Store Connect erişimi;
- Sandbox test hesabı;
- Railway'de Sandbox'a izin veren bir backend (`APPLE_ALLOWED_ENVIRONMENTS=Production,Sandbox`,
  § 2).

Kaynaklar 2026-12-06'da okundu: Apple "Overview for configuring in-app purchases" ve
"Testing subscriptions and in-app purchases in TestFlight". İki sayfa da kesildi; `[özet]`
işaretli maddeler birebir değildir.

**Kodda kullanılan gerçek kimlikler** (değerler kaynak dosyadadır, burada tekrar edilmez):
- abonelik ürünleri: `src/config/subscriptionProducts.ts` (aylık + yıllık);
- bundle id: `app.json` → `ios.bundleIdentifier`;
- uygulamanın Apple ID'si: `src/config/legalLinks.ts` `APP_STORE_ID`. Bu değer
  `eas.json` `ascAppId` ile eşittir ve test bunu korur; **ASC'de doğrulanmadı**.

**Kayıt ve ürünler**
1. **Uygulama kaydını doğrula.** App Store Connect → Apps:
   - bundle id `app.json` ile aynı olmalı;
   - "App Information → Apple ID", `APP_STORE_ID` ile aynı olmalı.
   - Farklıysa `legalLinks.ts` ve `eas.json` birlikte düzeltilir.
2. **Paid Apps Agreement, banka ve vergi bilgisi** Business bölümünde tamam olmalı
   [özet: *"the membership Account Holder must accept the Paid Apps Agreement"*].
3. **Subscription group:** iki otomatik yenilenen abonelik tek grupta.
   - Product ID'ler `subscriptionProducts.ts` ile **birebir**.
   - Mevcut fiyatlar değiştirilmez, yenisi uydurulmaz.
4. **Her ürün için:**
   - reference name, süre ve fiyat (mevcut);
   - en az bir yerelleştirme (görünen ad ve açıklama);
   - inceleme ekran görüntüsü ve inceleme notu.
   - Ürün durumu "Ready to Submit" olmalı.
5. **İlk abonelikler yeni bir uygulama sürümüyle birlikte gönderilir.** Apple bunu IAP
   için söylüyor [özet: *"If you're submitting your first In-App Purchase, you must submit it
   with a new version of your app."*]. Aboneliklere uygulanması çıkarımdır.
6. **Sandbox gecikmesi:** ürün metadata değişikliği Sandbox'a en fazla ~1 saatte yansır
   [özet].

**Sunucu kimlikleri** (değerler yalnızca Railway'e; § 2)
7. **App Store Server API anahtarı:** Users and Access → Integrations → In-App Purchase.
   - `.p8`, Key ID ve Issuer ID.
   - `.p8` **bir kez** indirilir. Depoya, sohbete veya loga **konmaz**.
8. **App Apple ID** ile bundle id → `APPLE_APP_APPLE_ID` / `APPLE_BUNDLE_ID`.
9. **App Store Server Notifications V2:** App Information.
   - Production URL: `https://<railway-domain>/api/apple/notifications`.
   - Sandbox URL: aynı adres. Sunucu ortamı JWS'ten ayırt eder.

**Gizlilik**
10. **App Privacy:** `docs/app-privacy-answers.md` § 2 taslağı.
    - ATT kararı: **seçenek A** (2026-12-06). Device ID → "Used to Track You" (Google).
      AdMob'daki IDFA explainer mesajı yayımlanmadan bu beyan ile istem uyuşmaz
      (`app-privacy-answers.md` § 3).
    - Privacy Policy URL: `src/config/legalLinks.ts` `PRIVACY_POLICY_URL`.
    - Bu daldaki `privacy.html` değişikliği, sayfa yayımlandığında geçerli olur.

**TestFlight**
11. **Test bilgileri:** açıklama, ne test edilecek, geri bildirim e-postası.
12. **İlk internal build** (onay ister: EAS build ve upload):
    - `eas build --profile testflight --platform ios`, ardından upload.
    - EAS ortam değişkenleri: `EXPO_PUBLIC_API_URL`, https ve Railway adresi. Eksikse build
      durur. `EXPO_PUBLIC_AD_MODE=test` profilden gelir.
    - Build numarası: `eas.json` `appVersionSource: "remote"` + `autoIncrement`. EAS sayıyı
      kendi tutar; `app.json` `buildNumber` ("2") **kullanılmaz**.
    - EAS'taki uzak sayaç, ASC'ye en son yüklenen build'den küçükse yükleme reddedilir.
      İlk build'den önce `eas build:version:get` ile bakılmalı. Son yüklenen numara bu
      görevde doğrulanmadı.
13. **TestFlight satın alımları Sandbox'tadır**
    [özet: *"Apps downloaded from TestFlight will automatically operate in a sandbox
    environment."*].
    - Abonelikler günde bir yenilenir, bir hafta içinde en fazla 6 kez [özet].
    - Billing retry gibi senaryolar Sandbox hesabının ayarlarıyla test edilir.
14. **Harici test (ikinci aşama):**
    - Grup oluştur; ilk build Beta App Review'dan geçer.
    - 5–10 kişi (§ 5).

**Sandbox kontrolleri** (TestFlight build'iyle, gerçek iPhone)
15. `docs/subscription-architecture.md` § 13'ün 12 maddesi, sırayla.
16. **Sprint 8.5'e özgü kontroller:**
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
3. **Node ≥ 22.13** (`node:sqlite`).
   - **M2 kodda kapandı:** `package.json` → `"engines": { "node": ">=22.13.0" }`.
     `test:ads` bunu korur. CI `node-version: '22'` ile en yeni 22.x'i kullanır.
   - **Builder'ı doğrula.** `railway.json` `"builder": "NIXPACKS"` diyor, ama Railway'in
     güncel belgeleri Railpack'ten söz ediyor. Hangisinin bu serviste çalıştığı ve
     `NIXPACKS` değerinin hâlâ geçerli olup olmadığı doğrulanmadı.
     - **Nixpacks:** yalnızca major sürüm kabul eder, varsayılanı 18'dir. Bir aralığı
       (`>=22.13.0`) nasıl çözdüğünü belgesi söylemiyor. Bu yüzden
       `NIXPACKS_NODE_VERSION=22` **mutlaka** verilir.
     - **Railpack:** öncelik `RAILPACK_NODE_VERSION` > `engines.node` > … > `lts`.
       Güvenli olmak için `RAILPACK_NODE_VERSION=22` verilir.
   - **Deploy sonrası kanıt:** `server_started` log satırındaki `node` alanı ≥ 22.13
     olmalı. `/health` sürüm göstermez; bilerek, herkese açık yüzeye sürüm bilgisi
     konmuyor.
   - Sürüm düşükse ücretli özellikler kapalı açılır (fail-closed, `paidAiAvailable:
     false`).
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

**Lansman yapılandırması görevindeki durum** (madde numaraları Sprint 8.5'teki gibi):

| # | Madde | Durum |
|---|---|---|
| 1 | iOS reklam birimleri yer tutucu | **Kodda çözüldü.** Yer tutucular kaldırıldı; `testflight` test birimi kullanır; `production` gerçek kimlik ister, yoksa build durur (§ 0a). Gerçek kimlikler **kullanıcıdan** gelir |
| 2 | App ID test kimliğine düşüyor | **Kodda çözüldü.** `production` modu artık test App ID'sine düşmüyor; EAS build'i `ADMOB_APP_ID_IOS` olmadan durur |
| 3 | Gizlilik beyanı ↔ veri akışı | **Kısmen.** Uygulama manifest'i kendi akışlarını beyan ediyor; `privacy.html` güncellendi; App Privacy taslağı hazır (`app-privacy-answers.md`). ASC'ye girmek ve iki ⚠ satırı kararlaştırmak kullanıcının |
| 4 | ATT kararı | **A seçildi, kodda uygulandı.** `NSUserTrackingUsageDescription` eklenti üzerinden (reklam `off` ise yok); istemi UMP gösterir. **Kullanıcıda:** AdMob'da IDFA explainer + GDPR mesajlarını yayımlamak. **Cihazda doğrulanmadı** (`app-privacy-answers.md` § 3, § 6) |
| 5 | `NSLocalNetworkUsageDescription` | **Kaldırıldı.** Uygulama yerel ağ kullanmıyor; release build `https` backend'e gider |
| 6 | `NSUserNotificationsUsageDescription` | **Kaldırıldı.** iOS anahtarı değil |
| 7 | iPad | **Korunuyor** (`supportsTablet: true`); öneri § 5 |
| 8 | `buildNumber` | **Açıklandı.** EAS uzak sayaç kullanıyor (§ 1 adım 12) |
| — | Değerlendirme bağlantısı `id0000000000` | **Düzeltildi.** `APP_STORE_ID` + `?action=write-review` |
| — | Release'te backend URL'si | **Korundu.** `EXPO_PUBLIC_API_URL` verilmezse iOS `http://localhost:8787`'ye düşüyordu. Release EAS build'i artık https URL olmadan durur |

Sprint 8.5'teki ilk metin aşağıda, tarihçe için:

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
7. **Reklamlar:**
   - **TestFlight (`testflight` profili):** Free'de banner, geçiş ve ödüllü reklam
     **"Test mode"** etiketiyle gelmeli. Etiketsiz reklam görülürse dur: yanlış birim.
   - **Consent:** Türkiye'de UMP formu büyük olasılıkla çıkmaz. AB/UK davranışı ancak
     debug geography ile görülür; bunun için kod değişikliği gerekir, bu dalda yok.
     Gerçek cihazda doğrulanmadı.
   - **Premium'da reklam ve consent formu olmamalı.** Premium'a geçişte önceden yüklenmiş
     ödüllü reklam bırakılır.
   - **Reklam yüklenemezken** (uçak modu) ders, quiz, SRS ve Sentence Builder çalışmalı.
   - **Production kimlikleriyle gerçek reklam testi yapılmaz.** Google gerçek reklamlara
     tıklamanın hesabı işaretletebileceğini söylüyor.
8. **Satın alma akışları:** § 1'deki Sandbox adımları; iptal, Ask to Buy, geri yükleme,
   iade, yenileme.
9. **Safe area:** tab bar'sız ekranlarda (paywall, Results) içeriğin ana ekran çubuğuna
   göre bitişi gözlenmeli. Açık madde (`docs/design-system.md` §8).

## 5. TestFlight planı ve iPad

**Aşama 1 — yalnızca ürün sahibi, gerçek iPhone, internal TestFlight:**
- `testflight` profili kullanılır: test reklamları ve Sandbox satın alma.
- Kontrol listesi:
  1. onboarding;
  2. flashcard;
  3. quiz;
  4. yarım kalan derse devam;
  5. SRS;
  6. Free Sentence Builder;
  7. test reklamları;
  8. Sandbox Premium satın alma;
  9. restore;
  10. abonelik iptali ve iade (§ 1 adım 16);
  11. kota ve XP;
  12. bildirim teslimi;
  13. VoiceOver ve büyük yazı;
  14. release performansı (§ 4).
- **Gerçek AI testi bu aşamada yapılmaz.** Premium AI çağrısı OpenAI'a gider. Ayrı ve açık
  bir maliyet bütçesi onaylanana kadar TestFlight backend'inde `paidAiAvailable` **kapalı**
  tutulmalı, örneğin `OPENAI_API_KEY` tanımsız bırakılarak (fail-closed).
  - Satış da kapanır: Sandbox satın alma testi yapılacaksa, Sandbox bütçesi (`SANDBOX_AI_*`)
    çok küçük tutulmalı.
  - Hangisinin seçileceği kullanıcı kararı.

**Aşama 2 — 5–10 kişilik kontrollü grup, external TestFlight:**
- Beta App Review gerekir.
- Geri bildirim kanalı TestFlight'ın kendisi; yeni analytics SDK'sı kurulmaz.
- Ölçüm planı `docs/product/analytics-event-plan.md`.

**iPad:**
- `supportsTablet: true`. Bu sürüm iPad'e de yüklenebilir ve App Store iPad ekran
  görüntüsü ister.
- Daha önce yayımlanmış bir sürüm olup olmadığı **doğrulanmadı**: ASC'deki sürüm
  geçmişine bakılmalı.
- Yayımlanmış bir sürüm iPad'i destekliyorsa, desteği sonradan kaldırmak mevcut iPad
  kullanıcılarını etkiler. Onaysız daraltılmaz.

**Öneri:**
1. `supportsTablet` olduğu gibi kalır.
2. TestFlight aşama 1 yalnızca iPhone'dur.
3. Aşama 2'den önce mevcut iPad simülatöründe temel akış ve ekran görüntüleri alınır.
4. iPad düzeni ciddi bozuksa `supportsTablet: false` yalnızca ASC'de iPad'li yayımlanmış
   sürüm **yoksa** ve kullanıcı onaylarsa değerlendirilir.

## 6. Sprint A kapanışı (2026-12-12) — açık riskler ve App Store öncesi QA

PR #13 → #14 → #15 main'e merge commit ile girdi (`61181ca`, `bbec610`, `0cc1d48`). Üç
merge sonrası main CI'ı da başarılı. Main HEAD'de 10 kapı yeşil. Ayrıntı ve cihaz kanıtı
PR #15'in açıklamasında.

**Merge kriterleri ile App Store kriterleri ayrıdır.** Aşağıdaki maddeler merge'ü
engellemedi. Hiçbiri **doğrulanmış davranış değildir**: her biri ya test edilmedi ya da
bilinen bir sınırdır.

**Kabul edilen ürün kararları** (bu maddeler değiştirilmeden korunur):
- Zorlu Kelimeler her girişten reklamsızdır: banner, geçiş ve ödüllü reklam yok.
  `adFreeSession`, `src/utils/adPolicy.ts`.
- Cümle Kur'da "Bu kelimeyi atla" için 400 ms klavye koruma penceresi var. Dokunuş,
  parmak indiği anda (`onPressIn`) değerlendirilir. Her press-in yalnızca kendi press'ine
  karar verir. `src/utils/keyboardTapGuard.ts`.
- XP, SRS ve Premium davranışı değişmedi.

### 6a. Gerçek cihazda test edilmedi — App Store öncesi yapılacak

| # | Madde | Not |
|---|---|---|
| 1 | **VoiceOver ile gerçek geçiş** | § 4 madde 2. Ek olarak Cümle Kur'da "Bu kelimeyi atla" VoiceOver çift dokunuşuyla tek kelime atlamalı. iOS'un sentetik dokunuş yolu kodda okundu, cihazda **gözlenmedi**. |
| 2 | **Bluetooth / donanım klavye** | Yazılım klavyesi açılmaz, klavye olayları gelmeyebilir. Analiz Et ve Atla normal çalışmalı. |
| 3 | **Premium gerçek cihazda** | Satın alma yapılmadı. Premium'da reklam olmaması kod ve testlerle doğrulandı (§ 1 Sandbox adımları). |
| 4 | **Diğer modların reklam politikası** | Normal ders, quiz, SRS: banner/geçiş sayaçları ayrı, tam ekran reklamlar arası 5 dk. Yalnızca test süitiyle doğrulandı. |
| 5 | **Zorlu Kelimeler'de XP kazanılan oturum** | Cihaz QA'da günlük kelime-başı sınır nedeniyle 0 puan görüldü. Ödüllü hâl gözlenmedi. |

### 6b. Teknik borç ve bilinen sınırlar

| # | Madde | Etki |
|---|---|---|
| 1 | **Ad-free giriş noktaları yalnızca kaynak-metin regex'iyle sabitli** (`scripts/ad-policy-test.ts` G14/G22/G23) | `focus: 'difficult'` taşımayan yeni bir Zorlu girişi testleri geçer ama reklam gösterir. Davranışsal (navigasyon düzeyi) test gerekiyor. |
| 2 | **İptal edilen dokunuştan sonraki erişilebilirlik tıklaması bir kez yutulabilir** | Pencere içinde başlayıp iptal edilen dokunuş bayrağı bırakır. Ardından gelen press-in'siz tıklama (TalkBack `onClick`) bir kez yok sayılır. Yanlış atlama üretmez. |
| 3 | **Atla'ya hızlı çift dokunuş iki kelime atlar** | Sprint A'dan önce de vardı. Değiştirilmedi. |
| 4 | **400 ms'den sonra eski koordinata dokunuş** | Klavye düzeni kaydırdıktan 400 ms sonra eski düzene nişan alan dokunuş "Atla"ya düşer. Onaylı pencerenin kendisi. Cihaz ölçümünde MCP ile ~350 ms engellendi, ~400 ms civarı geçti. |
| 5 | **`test:entitlement` sunucu başlangıç süresi (20 sn) yük altında aşılabiliyor** | 2026-12-12'de main HEAD'de bir kez `server did not start` görüldü. Kod değişmeden yeniden koşu 337/337 geçti. Altyapı flake'i. `startApi` zaman aşımı, `scripts/entitlement-security-test.ts`. |

**Operatör notu:** Cihaz QA için kurulan mobilecli ajan uygulaması telefonda,
`YYCVR2LB33.*` wildcard geliştirme profili de Mac'te duruyor. Kaldırmak ürün sahibinin
onayına bağlı. TestFlight'tan önce gözden geçirilmeli.
