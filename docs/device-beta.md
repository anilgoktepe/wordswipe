# İlk cihaz betası — gerçek iPhone, sunucusuz, $0

Amaç: WordSwipe'ı mevcut Apple Developer üyeliği ve yerel Xcode ile **tek bir gerçek
iPhone'da** denemek. Ticari lansman değil; satış, gerçek reklam geliri, Railway, ücretli AI,
EAS cloud build, TestFlight ve App Store yok.

Durum işaretleri: **[kod]** bu dalda yazıldı ve testli · **[cihaz]** gerçek iPhone'da
doğrulanmadı · **[kullanıcı]** senin yapacağın adım.

## 1. Build yapılandırması

| Değişken | Değer | Nerede okunur |
|---|---|---|
| `EXPO_PUBLIC_AD_MODE` | `test` | JS bundle (Google demo birimleri) |
| `ADMOB_APP_ID_IOS` | `ca-app-pub-6314763035298663~7899037162` | `app.config.js` → prebuild → `Info.plist` `GADApplicationIdentifier` |
| `EXPO_PUBLIC_API_URL` | **boş bırakılır** | JS bundle → sunucusuz mod |

- Release build'de `EXPO_PUBLIC_API_URL` yoksa uygulama **hiçbir backend'e bağlanmaz**:
  localhost'a da, eski bir Railway adresine de gitmez (`src/utils/backendUrl.ts`,
  `test:ads` I1–I4). Geliştirme build'i (Metro) eski davranışı korur: Simulator'da
  `localhost:8787`.
- **Tek giriş noktası: `scripts/device-beta-ios.sh`** (`prepare` → `build` → `verify`).
  Her adım temiz bir ortamda (`env -i`) ve dotenv kapalıyken (`EXPO_NO_DOTENV=1`) koşar.
  Yalnızca tablodaki iki değer verilir. Bu yüzden ne bir `.env` dosyası ne de kabukta
  export edilmiş eski bir `EXPO_PUBLIC_API_URL` / `EXPO_PUBLIC_AD_MODE` native config'e
  veya bundle'a sızabilir. (`app.config.js`'in URL kontrolü yalnızca EAS'te çalışır;
  yerel güvence bu script'tir.)
- `prepare` ayrıca `ios/.xcode.env.local` yazar: `EXPO_NO_DOTENV=1`,
  `EXPO_PUBLIC_AD_MODE=test`, beta App ID'si, `unset EXPO_PUBLIC_API_URL` ve mutlak
  `NODE_BINARY`. Xcode'un
  bundle aşaması bu dosyayı okur. Böylece **Xcode uygulamasından** başlatılan bir Release
  build de aynı değerleri alır; Xcode'un ortamını kontrol etmiyoruz.
- Build yine `.env`'siz worktree'den alınır (`wordswipe.worktrees/device-beta`; SDK 58: `wordswipe.worktrees/sdk58`). Ana
  checkout'ta bir `.env` var (içeriği okunmadı). `prepare`, kendi üretmediği bir `ios/`'u
  **değiştirmeyi reddeder**; ana checkout'taki el yapımı `ios/` bu yüzden korunur.
- App ID gizli değildir: her uygulamanın `Info.plist`'inde açıkça durur. Beta App ID'si
  script'te sabittir; `app.config.js` onu mevcut `ADMOB_APP_ID_IOS` mekanizmasıyla okur.
- Kurulumdan sonra paywall'daki "Bu test sürümünde…" metni sunucusuz modun cihazdaki
  kanıtıdır.
- Kişiselleştirilmemiş reklam ve UMP/ATT consent gate değişmedi.

## 2. Sunucusuz kullanım [kod; cihaz doğrulaması bekliyor]

| Özellik | Sunucusuz | Not |
|---|---|---|
| Onboarding, seviye, günlük ders | Çalışır | Yerel |
| Flashcard, Quiz, XP, seri | Çalışır | Yerel reducer; kurallar değişmedi |
| SRS tekrarları, zorlu / öğrenilen kelimeler | Çalışır | Yerel |
| Yanlışlarını Yeniden Çalış | Çalışır, reklamsız | PR #12 kararı |
| Sentence Builder yerel değerlendirme | Çalışır | Local rules; LanguageTool zaten kapalı |
| Yerel bildirimler | Çalışmalı | Sunucu kullanmaz; cihazda doğrulanmadı |
| Reklamlar (test) | Çalışmalı | AdMob'a gider, sunucuya değil |
| Kelime sözlük zenginleştirme | Ağ varsa | Ücretsiz `dictionaryapi.dev`; ücretli değil |
| Premium satın alma / geri yükleme | **Kapalı** | Doğrulayacak sunucu yok |
| Premium AI cümle analizi | **Yok** | Premium-only; Premium alınamaz |
| Kelime ekle → otomatik çeviri | **Yok** | Sunucu (DeepL) gerekir; çeviri elle yazılır, hata yok |
| Abonelik ödül kurtarma | **Yok** | Sunucu gerekir; sessizce atlanır |

Sunucusuz build'de backend'e, OpenAI'a, DeepL'e veya LanguageTool'a **hiç istek gitmez**
(`test:ads` I5–I8, bir `fetch` sayacıyla ölçüldü).

## 3. Premium satış güvenliği [kod]

- Sunucu yoksa satış politikası `not_for_sale` olur. Satın alma StoreKit'e **hiç
  ulaşmadan** durur (`subscriptionService.purchase`, `test:ads` I5/I10).
- Bir işlem doğrulanamaz, yani cihaz hiçbir zaman Premium olmaz (I6).
- Paywall: *"Bu test sürümünde Premium satın alma ve geri yükleme kullanılamıyor:
  uygulama sunucuya bağlı değil. …"* (I9). Sunucu varken eski metin aynen kalır.
- Premium kodu korundu. Sahte entitlement veya `DEBUG_FORCE_PREMIUM` eklenmedi.
- Paid Apps sözleşmesi ertelendiği için App Store ürünleri büyük olasılıkla yüklenmez.
  O durumda paywall ayrıca "fiyat alınamadı" notunu gösterir. Satın alma zaten kapalı.

## 4. Test build'inin ticari release'e taşınmasına karşı

- **Teknik:** EAS `testflight` ve `production` profilleri public https
  `EXPO_PUBLIC_API_URL` olmadan durur (değişmedi, `test:ads` E10/E19). Sunucusuz bir
  bundle bu iki profilden çıkamaz. `production` profili test reklamıyla durur (E8/E9).
- **İmza:** Cihaz build'i Apple **Development** imzasıyla yapılır. App Store'a gitmesi
  için ayrıca bir distribution archive ve yükleme gerekir; bu görevde ikisi de yok.
- **Süreç:** Bu build Xcode Organizer'dan "Distribute App" ile yüklenmez.
- Kaçsa bile: satın alma kapalı, reklamlar Google demo birimi. Gelir veya yanlış ücret
  oluşmaz; yalnızca App Review reddi riski var.

## 5. AdMob kimlikleri

| Tür | Kimlik | Biçim | Yayıncı |
|---|---|---|---|
| App ID | `ca-app-pub-6314763035298663~7899037162` | `~` + 10 hane ✓ | 6314763035298663 |
| Banner | `ca-app-pub-6314763035298663/1229687034` | `/` + 10 hane ✓ | aynı |
| Interstitial | `ca-app-pub-6314763035298663/6174891954` | ✓ | aynı |
| Rewarded | `ca-app-pub-6314763035298663/3548728618` | ✓ | aynı |

- Yayıncı numarası mevcut Android birimleriyle de aynı (`test:ads` I11).
- iOS birimleri `src/config/admobUnits.json`'da. Yalnızca `production` modunda kullanılır.
  `test` modu dosyada ne olursa olsun Google demo birimlerini kullanır (I12).
  Bu betada gerçek birime **istek gitmez**.
- **[kullanıcı]** AdMob panelinde birebir karşılaştır:
  - [ ] App ID WordSwipe **iOS** uygulamasına ait (Android değil);
  - [ ] üç birim de o iOS uygulamasının altında ve doğru formatta (banner / interstitial / rewarded);
  - [ ] GDPR ve IDFA mesajları **bu App ID için** yayınlanmış (TR + EN).

## 6. Native iOS ve imza durumu

### Native hazırlık — yapıldı (2026-12-07, kullanıcı onayıyla, yalnızca bu worktree'de)

Ana checkout'taki `ios/`'a ve diğer worktree'lere dokunulmadı.

1. `npm ci` (lockfile'dan, yeni paket yok). Worktree'deki `node_modules` symlink'i önce
   kaldırıldı. Yerinde bırakılsaydı `npm ci` ana checkout'un `node_modules`'ünü silebilirdi;
   ayrıca symlink dinamik `import()`'u bozuyordu.
2. `scripts/device-beta-ios.sh prepare`: `expo prebuild --platform ios --clean
   --no-install` → `.xcode.env.local` → `pod install`.
3. `scripts/device-beta-ios.sh build --unsigned`: imzasız Release build
   (`generic/platform=iOS`). Sertifika gerektirmez; amacı derlemeyi ve uygulama
   içeriğini doğrulamak.
4. `scripts/device-beta-ios.sh verify`: build edilmiş `.app` ve bundle kontrolü.
   Bundle kontrolü, Hermes'ten önceki düz JS bundle'ı okur:
   `Release-iphoneos/main.jsbundle`, minify kapalı.

`prepare` her çalıştığında `ios/`'u (içindeki `ios/build` dahil) sıfırdan üretir. Bu
bir prebuild'dir; ajan için `CLAUDE.md` onay kapısı geçerli.

- İşaret dosyası (`ios/.device-beta`) prebuild'den **önce** yazılır. Böylece yarıda kalan
  bir `prepare` aynı komutla yeniden çalıştırılabilir.
- `build` yalnızca argümansız (imzalı) veya `--unsigned` kabul eder. Yanlış yazılmış bir
  argüman reddedilir (exit 2). Hesabı değiştirebilecek imzalı build hiçbir zaman yanlışlıkla
  başlamaz.
- `verify` entitlement'ları önce okur, sonra değerlendirir. Okunamayan entitlement
  ("yok" sanılmak yerine) **FAIL** sayılır. İmzalı build'de `application-identifier`
  aranır.

### Tekrar üretilebilirlik: `plugins/withIosNativeFixes.js`

> **Expo SDK 58 ile kaldırıldı (2026-12-08).** Bu bölüm SDK 55 dönemini anlatır. İki
> düzeltme de artık Expo'da: autolinking resource-bundle hedeflerini kendi pod'unun
> hedefine çıkarıyor, expo-notifications `enableRemoteNotifications: false` ile
> `aps-environment` eklemiyor. Ayrıntı: aşağıda "Expo SDK 58 geçişi".

`ios/` gitignore'da ve prebuild çıktısı. Oradaki el düzenlemesi bir sonraki prebuild'de
kaybolur ve EAS'e hiç ulaşmaz. Bu yüzden iki native ayar yerel bir Expo config plugin'ine
taşındı. Yeni paket yok: `expo/config-plugins` Expo'nun parçası.

- **Pod deployment-target tabanı (Xcode 27).** Ölçüldü:
  - iPhoneOS 27.2 SDK `SDKSettings.plist`: `MinimumDeploymentTarget = 15.0`.
  - Hook'suz `pod install` sonrası üç resource-bundle hedefi daha düşük:
    - `Google-Mobile-Ads-SDK-GoogleMobileAdsResources` 12.0;
    - `GoogleUserMessagingPlatform-UserMessagingPlatformResources` 12.0;
    - `RNCAsyncStorage-RNCAsyncStorage_resources` 13.4.
  - Üçü de tek başına derlendi ve **hata** verdi (uyarı değil): *"The iOS deployment target
    … is set to 12.0, but the range of supported deployment target versions is 15.0 to
    27.2.x"*.
  - Plugin, `react_native_post_install`'dan sonra 15.1'in altındaki her pod hedefini
    15.1'e çıkarır. 15.1, uygulama hedefi ve Expo SDK 55'in Podfile varsayılanıdır.
  - Sonuç: 228 yapılandırmanın hepsi 15.1; aynı üç hedef exit 0.
  - Podfile'da anchor bulunmazsa prebuild **durur**; tabansız sessizce devam etmez.
  - Ana checkout'taki elle yazılmış `ios/Podfile` hook'u artık tek kopya değil.
- **Push yeteneği yok.**
  - Uygulama yalnızca yerel bildirim kullanıyor: `getPermissionsAsync`,
    `requestPermissionsAsync`, `scheduleNotificationAsync`, `setNotificationHandler`.
    Push token yok, uzak bildirim yok.
  - Yerel bildirim entitlement istemez.
  - expo-notifications `aps-environment`'ı koşulsuz ekliyor ve kapatma seçeneği yok.
    Plugin bu entitlement'ı siler; otomatik imza böylece App ID'de **Push Notifications
    yeteneğini açmaz**.
  - EAS etkisi: plugin EAS build'ine de girer. EAS'in yetenek senkronu App ID'deki Push
    Notifications'ı kapatabilir; doğrulanmadı, yerel bildirim için zararsız. EAS'te build
    yapılmadı.
  - Sıra önemli: aynı mod türünde app.json'da **sonra** listelenen plugin **önce** çalışır
    (`@expo/config-plugins` `withMod`: önce action, sonra nextMod). Bu yüzden plugin
    expo-notifications'ın **önünde** listelenir.
  - Olası yan etki: ileride App Store'a yüklenen bir build için Apple, "Missing Push
    Notification Entitlement" (ITMS-90078) **uyarısı** e-postalayabilir; expo-notifications
    uzak bildirim API'sini içerdiği için. Bu bir uyarıdır, ret değildir. Uzak bildirim
    eklenirse plugin'in bu kısmı kaldırılır.
- Testler `test:ads` J1–J10. Kırmızı önce görüldü (3 başarısız). 5 mutasyonun hepsi
  yakalandı:
  - idempotency;
  - taban değeri;
  - entitlement silme;
  - anchor yokken durma;
  - hook'un yeri.
  Ayrıca üretilen Podfile `ruby -c` ile, final entitlement ve Info.plist ise
  `expo config --type introspect` ile uçtan uca kontrol ediliyor.

### Native kontrol sonucu (prebuild + imzasız Release build)

`build --unsigned`: **BUILD SUCCEEDED** (exit 0, Xcode 27.2). Uygulama 57 MB; `ios/build`
2,2 GB, `ios/Pods` 510 MB. `verify`: **12/12 ok**. Kontroller yanlış bir bundle'ı da
yakalıyor: bozulmuş bir kopyada dört bundle kontrolünün dördü de düştü.

| Alan | Değer |
|---|---|
| Bundle ID | `com.anilgoktepe.wordswipe` |
| `DEVELOPMENT_TEAM` | `YYCVR2LB33`. Otomatik imza: `CODE_SIGN_STYLE` tanımsız, varsayılanı Automatic |
| Deployment target | uygulama 15.1, tüm pod'lar ≥ 15.1 |
| Cihaz ailesi | iPhone + iPad (`1,2`) |
| Sürüm | 1.1.0 (build 2) |
| `GADApplicationIdentifier` | `ca-app-pub-6314763035298663~7899037162` (gerçek) |
| `NSUserTrackingUsageDescription` | var (PR #12 metni) |
| Eski anahtarlar | `NSUserNotificationsUsageDescription` / `NSLocalNetworkUsageDescription` yok |
| `ITSAppUsesNonExemptEncryption` | `false` |
| Privacy Manifest | `.app` içinde: 4 toplanan veri türü (`app.json`) + pod'lardan toplanan 4 required-reason API (DiskSpace, FileTimestamp, SystemBootTime, UserDefaults); `NSPrivacyTracking = false` |
| Entitlements | boş (`aps-environment` yok) |
| JS bundle | Hermes bytecode. Düz JS kopyasında `var _isDev = false;`, `resolveAdMode)("test", false)`, `envUrl: undefined` |
| Backend adresi | yok. `localhost:8787` yalnızca `isDev` dalında, release'de ulaşılamaz. Barındırılan backend host'u yok ("railway" geçişleri ikon adları) |

Gözlem, değiştirilmedi:
- `NSAllowsLocalNetworking = true` Expo varsayılanı.
- `SKAdNetworkItems` yok. Bu yalnızca gerçek reklam atıfını etkiler; test birimlerini
  etkilemez. Ticari reklamdan önce değerlendirilmeli.
- iPad yatay yönelimler template varsayılanı.

### İmza durumu — dokunulmadı

- Mac'teki tek Apple Development sertifikası **başka bir takıma** ait (OU `AF6Z9G9B7Y` ≠
  `YYCVR2LB33`).
- Yerelde hiç provisioning profile yok.
- Xcode'un `YYCVR2LB33` için bir development sertifikası ve profil oluşturması gerekecek.
  Bu bir hesap değişikliği; **[kullanıcı]** işlemi.
- Push yeteneği artık **gerekmiyor** (yukarıda).
- Araçlar: Xcode 27.2 (iOS SDK 27.2), CocoaPods 1.16.2, Node 23.11 (`engines >=22.13`).
- Expo SDK 55 bu Xcode'da `expo run:ios`'u desteklemiyor. Yol: `xcodebuild` + `devicectl`.
  Release yapılandırması JS'i uygulamaya gömer, **Metro gerekmez**.

## 7. Eve geldiğinde: Xcode ve iPhone adımları (sırayla) [kullanıcı]

Hazırlık bitti; buradan sonrası imza ve cihaz.

1. **Xcode hesabı.** Xcode → Settings → Accounts → `+` → Apple Account. `YYCVR2LB33`
   takımının hesabıyla gir; takım listede "Apple Development" rolüyle görünmeli.
2. **iPhone'u bağla.**
   - USB ile bağla, kilidini aç → "Bu bilgisayara güvenilsin mi?" → **Güven** → parola.
   - Xcode → Window → Devices and Simulators'da cihaz görünmeli. İlk bağlantıda Xcode
     cihaz desteğini hazırlar; birkaç dakika sürebilir.
3. **Geliştirici Modu.** iPhone: Ayarlar → Gizlilik ve Güvenlik → **Geliştirici Modu** →
   aç → yeniden başlat → açılışta **Aç**. Seçenek, cihaz bir kez Xcode'a bağlandıktan sonra
   görünür.
4. **İmzayı onayla.**
   - Xcode'da `wordswipe.worktrees/sdk58/ios/WordSwipeIngilizceOgren.xcworkspace`'i aç.
     `.xcodeproj` değil, `.xcworkspace`.
   - Hedef `WordSwipeIngilizceOgren` → **Signing & Capabilities**:
     - "Automatically manage signing" işaretli olmalı;
     - Team: `YYCVR2LB33`'ün adı.
   - Xcode development sertifikası ve profil oluşturmayı önerir; bunu **sen onaylarsın**.
     Cihaz da takıma kaydedilir.
   - Capabilities listesinde **Push Notifications olmamalı**. Görürsen ekleme, bana söyle.
   - `AF6Z9G9B7Y` sertifikasını iptal etme; o başka bir takımın.
5. **Build ve kurulum** — iki yoldan biri:
   - **Terminal (önerilen, doğrulamalı):**
     ```
     cd ~/Projects/wordswipe.worktrees/sdk58
     xcrun devicectl list devices          # iPhone'un kimliği
     scripts/device-beta-ios.sh build --device <kimlik>   # imzalı Release
     scripts/device-beta-ios.sh verify     # Info.plist, bundle, entitlement
     xcrun devicectl device install app --device <kimlik> \
       ios/build/Build/Products/Release-iphoneos/WordSwipeIngilizceOgren.app
     ```
     Takımda henüz cihaz yokken çıplak `build` (`generic/platform=iOS`) profil
     oluşturamaz: "Your team has no devices…" (ölçüldü, 2026-12-07). `--device`
     hedefi cihazı takıma kaydeder; sonraki build'lerde çıplak `build` da yeter.
   - **Xcode:**
     - Product → Scheme → Edit Scheme → Run → Build Configuration: **Release**. Debug
       Metro ister ve localhost'a bağlanır.
     - Hedef olarak iPhone'u seç → ▶︎.
     - `.xcode.env.local` sayesinde bundle yine test reklamı ve sunucusuz modla oluşur.
6. **İlk açılış.** Gerekirse Ayarlar → Genel → VPN ve Cihaz Yönetimi → geliştirici
   uygulaması → **Güven**.
7. Sonra § 8'deki kontrol listesi.

### Cihaz turu sonucu (2026-12-07/08) — açılışta çöküyor, çözülmedi

- İmzalı Release build başarılı, `verify` 13/13, `codesign --verify --deep --strict`
  geçerli, `devicectl` kurulum ve başlatma exit 0.
- **Uygulama açılışta çöküyor** (iPhone 15, iOS 27.2.1). Çöken çerçeve:
  `___UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption_block_invoke`
  (`EXC_BREAKPOINT`). UIKit: *"UIScene life cycle is required for apps built with this
  SDK"*. iOS 27 SDK ile derlenen uygulama UIScene yaşam döngüsünü benimsemek zorunda.
- Expo SDK 55 bunu sağlamıyor: `AppDelegate` `UIWindow(frame:)` kuruyor, Info.plist'te
  `UIApplicationSceneManifest` yok. Yerel simülatörler yalnızca iOS 26 olduğu için daha
  önce görülmedi.
- npm kayıt defterinden ölçüldü (2026-12-08): `expo-template-bare-minimum` 55, 56, 57'de
  sahne desteği **yok**. **SDK 58'de var**: `SceneDelegate: ExpoAppSceneDelegate`,
  Info.plist'te sahne manifesti. `ExpoAppSceneDelegate` olayları AppDelegate
  abonelerine (splash, notifications) iletiyor. SDK 58 = RN 0.88.1, React 19.3.
- Yükseltme büyük bağımlılık değişikliği; ayrı onay ister. Yapılmadı.
  → 2026-12-08'de kullanıcı onayıyla yapıldı; aşağıda.

### Expo SDK 58 geçişi (2026-12-08, `feat/expo-sdk-58`, worktree `wordswipe.worktrees/sdk58`)

Kademeli: SDK 55 → 56 → 57 → 58, her adım ayrı commit ve etiket (`sdk58/rollback-base` =
8c739b4, `sdk58/step-56`, `sdk58/step-57`, `sdk58/step-58-js`, `sdk58/step-native`).
SDK 58 = RN 0.88.1, React 19.3, Hermes V1. Uygulamanın asgari iOS sürümü **15.1 → 16.4**
(Expo SDK 56'dan beri).

- **UIScene:** prebuild Expo'nun resmî şablonunu üretiyor (`SceneDelegate:
  ExpoAppSceneDelegate`, `UIApplicationSceneManifest`, tek sahne). Özel SceneDelegate yok.
- **`plugins/withIosNativeFixes.js` kaldırıldı**; ikisi de ölçülerek gereksiz bulundu:
  - Podfile hook'u olmadan `pod install` logu: *"Raised resource bundle deployment targets
    to match their pods: Google-Mobile-Ads-SDK-GoogleMobileAdsResources,
    GoogleUserMessagingPlatform-UserMessagingPlatformResources,
    RNCAsyncStorage-RNCAsyncStorage_resources"*. 15.0'ın altında hedef kalmadı.
  - `expo-notifications` `enableRemoteNotifications: false`: imzalı entitlement `{}`.
- **İki SDK 58 regresyonu bulundu ve düzeltildi:**
  - Splash: plugin seçeneksiz listelenince üst düzey `splash` okunmuyor, açılış ekranı
    boş çıkıyordu. Plugin'e aynı görsel/renk ve SDK 55 tam ekran düzeni
    (`enableFullScreenImage_legacy`) verildi. `test:ads` J7, `verify` splash kontrolü.
  - Durum çubuğu: iOS 27 SDK'da uygulama düzeyi API etkisiz; native-stack
    `statusBarStyle` uygulamanın koyu modundan geliyor. `test:ads` J9.
- İmzalı Release build: **BUILD SUCCEEDED**, `verify` **16/16**, `codesign --verify
  --deep --strict` geçerli (Apple Development, takım `YYCVR2LB33`). Uygulama 63 MB.

**Cihaz (iPhone 15, iOS 27.2.1):**
- Kurulumdan önce: cihazdaki tek kopya PR #13'ün yerel build'i (1.1.0 (2),
  `builtByDeveloper`), TestFlight değil. Veri kabında 13 KB AsyncStorage (son yazım
  23.08.2026). İçeriği okunmadan Mac'e yedeklendi. AsyncStorage 2.2.0, sürüm değişmedi.
- Kurulum üzerine yapıldı (silme yok). Veri kabı aynen duruyor.
- **Soğuk açılış 3/3:** süreç ayakta, yeni çökme kaydı yok. SDK 55'teki UIScene çökmesi
  giderildi. **Ama bu yeterli değildi:** kullanıcı cihazda splash'in 2 dakikadan uzun
  kaldığını gördü (P0, aşağıda). "Süreç ayakta" kullanılabilirlik kanıtı sayılmaz.

### P0: splash'te asılı kalma (2026-12-08) — kök neden ve düzeltme

- **Ölçüm** (`devicectl … process launch --console`, ekran görüntüsü yok): JS paketi
  değerlendirilirken yakalanmamış istisna:
  *"Failed to install Nitro: installJSIBindingsWithRuntime: was not called - JSI Bindings
  could not be installed!"*. Paket yarıda kaldığı için `App` hiç render olmadı,
  `SplashScreen.hideAsync()` hiç çağrılmadı; AsyncStorage dosyası da hiç yazılmadı.
- **Kök neden (SDK 58 / RN 0.88):** RN 0.88 `RCTTurboModuleManager.mm:351` JSI
  bağlamalarını yalnızca `installJSIBindingsWithRuntime:callInvoker:` ile kuruyor; tek
  argümanlı biçim (RN 0.83'te deprecated) kaldırıldı. `react-native-iap` 14.7.19'un
  istediği `react-native-nitro-modules` 0.35.x yalnızca tek argümanlıyı uyguluyor →
  `NitroModulesProxy` kurulmuyor → `import 'react-native-iap'` atıyor. İki argümanlı
  biçim Nitro **0.36.5**'te geldi (0.35.3, 0.35.10, 0.36.0'da yok).
- **Düzeltme:** `react-native-iap` ^14.7.19 → ^15.6.2 (peer `react-native-nitro-modules`
  ^0.36.1 → 0.36.5; native `openiap` 1.3.x → 2.4.4, aynı kaynak). Yeni paket yok; Amazon
  peer'ları `optional`, kurulmadı. Splash mantığına dokunulmadı.
- **iap 15 davranış farkı incelendi:** kullandığımız 9 fonksiyonun imzası aynı;
  `ErrorCode` değerleri aynı; iOS satın alma dedupe'u 14'te de vardı, 15'te varsayılan;
  `fetchProducts` hatası artık `PurchaseError` (bizde genel `catch`);
  `deepLinkToSubscriptions` iOS'ta artık hatayı fırlatıyor (bizde web yedeği var).
  GitHub deposu 16.11.2026'da arşivlenmiş — bakım riski.
- **Regresyon testi:** `test:ads` K1/K2: RN yalnızca iki argümanlı biçimi çağırıyor, ve
  `node_modules`'teki hiçbir native modül yalnızca tek argümanlıyı uygulamıyor. Düzeltmeden
  önce K2 Nitro dosyasını göstererek kırmızıydı.
- **Cihaz (düzeltilmiş build):** `"Running "main""`, React ağacı monte oldu
  (`RCTScrollViewComponentView … on screen`), StoreKit / UMP / Google Mobile Ads (test
  cihazı uyarısıyla) başladı, AsyncStorage 18:43'te yazıldı (mevcut veri okundu, silinmedi),
  süreç 40 sn aynı PID, yeni çökme yok. Görsel doğrulama (splash kapandı, ana ekran,
  dokunma) **kullanıcıda**.
- Henüz doğrulanmadı (cihazda kullanıcı gerekiyor): arka plan/ön plan, ders akışı,
  test reklamları + ATT/UMP, yerel bildirim, splash görünümü, koyu modda durum çubuğu.
  Kontrol listesi § 8.

## 8. Gerçek cihaz test kontrol listesi [cihaz]

Hiçbiri henüz doğrulanmadı. Her madde için sonuç + ekran görüntüsü.

- **Onboarding ve günlük ders:** seviye → kelime sayısı → ders başlar; günlük hak düşer.
- **Flashcard ve Quiz:** kaydırma, doğru/yanlış, yeniden deneme; ilk denemede doğru XP verir.
- **SRS ve XP:** yanlış kelime zorluya düşer; Yanlışlarını Yeniden Çalış reklamsız açılır;
  ertesi gün tekrar görünür.
- **Yerel gramer:** doğru cümle, yapısal hata (XP yok), hedef kelime eksik (fail),
  typo/noktalama.
- **Premium:** paywall'da "Bu test sürümünde…" metni; satın alma düğmesi pasif;
  geri yükle çökmez ve Premium vermez. Geri yükle düğmeleri etkin kalır ve StoreKit'e
  sorar; Apple ID sorusu çıkıp çıkmadığını not et.
- **Bildirim:** izin sorusu → hatırlatma kur → uygulama kapalıyken teslim.
- **Kapat / yeniden aç:** ilerleme, XP, seri, SRS korunur.
- **Offline (uçak modu):** ders, quiz, SRS, yerel değerlendirme çalışır; çökme yok.
- **Reklamlar:** banner, interstitial, rewarded (+5 Bonus / Dersi Yeniden Çalış) — hepsinde
  "Test mode" etiketi.
- **UMP/GDPR:** TR'de form beklenmez. EEA testi için debug geography gerekir; cihazın
  test cihazı olarak eklenmesi gerekir (`app-privacy-answers.md` § 6).
- **ATT:** önce Google'ın IDFA açıklaması, sonra iOS uyarısı.
  - İzin ver: reklam gelir.
  - Reddet: reklam yine gelir, kişiselleştirilmemiş.
  - Ayarlar → Gizlilik → İzleme'de uygulama görünür.
  - ATT'yi sıfırlamak için uygulamayı silip yeniden kur.
- **Erişilebilirlik:** VoiceOver ile ana akış; en büyük yazı boyutunda kırpılma.
- **Performans:** soğuk açılış süresi, kaydırma akıcılığı (gözlem; ölçüm aracı kurulu değil).
