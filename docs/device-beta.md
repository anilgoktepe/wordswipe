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
- **Build ana checkout'tan değil, `.env` dosyası olmayan worktree'den alınır.** Ana
  checkout'ta bir `.env` var (içeriği okunmadı). Expo `.env`'yi hem config hem bundle
  sırasında yükler; oradaki bir `EXPO_PUBLIC_API_URL` sunucusuz modu sessizce bozar.
  `wordswipe.worktrees/device-beta`'da `.env` yok.
- Build'i başlatan kabukta da `EXPO_PUBLIC_API_URL` export edilmemiş olmalı:
  `app.config.js`'in URL kontrolü yalnızca EAS'te çalışır, yerel build'de uyarı vermez.
  Kurulumdan sonra paywall'daki "Bu test sürümünde…" metni sunucusuz modun kanıtıdır.
- App ID git'e yazılmadı; mevcut `ADMOB_APP_ID_IOS` mekanizması kullanılır.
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

İncelendi (salt okunur):

- Mevcut `ios/` (ana checkout) **eski ve kullanılamaz**:
  - `Info.plist` 2026-06 tarihli, içinde Google test App ID'si var;
  - PR #12'nin ATT açıklaması yok;
  - kaldırılan eski anahtarlar (`NSUserNotificationsUsageDescription`,
    `NSLocalNetworkUsageDescription`) duruyor;
  - `DEVELOPMENT_TEAM` yok.
- Doğru olanlar:
  - bundle id `com.anilgoktepe.wordswipe`;
  - iPhone + iPad;
  - deployment target 15.1 ve Xcode 27 için gereken Podfile hook'u.
- `npx expo config --type introspect` (dosya yazmaz) yeni prebuild'in şunları üreteceğini
  gösteriyor:
  - gerçek App ID ve ATT açıklaması;
  - eski anahtarlar yok;
  - `aps-environment: development`;
  - Team ID artık `app.json` `ios.appleTeamId`'den gelir.
- Araçlar: Xcode 27.2 (iOS SDK 27.2), CocoaPods 1.16.2, Node 23.11 (`engines >=22.13`).
- Expo SDK 55 bu Xcode'da `expo run:ios`'u desteklemiyor. Yol: `xcodebuild` + `devicectl`.
  Release yapılandırması JS'i uygulamaya gömer, **Metro gerekmez**.
- **İmza bulgusu:**
  - Mac'teki tek Apple Development sertifikası **başka bir takıma** ait
    (OU `AF6Z9G9B7Y` ≠ `YYCVR2LB33`);
  - yerelde hiç provisioning profile yok;
  - bu yüzden Xcode'un `YYCVR2LB33` için bir development sertifikası ve profil
    oluşturması gerekecek.
  Bu bir hesap/provisioning değişikliğidir → **[kullanıcı]** onayı ve işlemi.
- `aps-environment` entitlement'ı (expo-notifications) nedeniyle otomatik imza, App ID'de
  Push Notifications yeteneğini açmak isteyebilir. Uygulama yalnızca yerel bildirim
  kullanıyor; bu da bir portal değişikliği → onayına.

### Önerilen izole yöntem (onay ister — henüz yapılmadı)

Ana checkout'taki `ios/`'a dokunulmaz.

1. `wordswipe.worktrees/device-beta`'da gerçek `node_modules` kur: `npm ci`, lockfile'dan,
   yeni paket yok. Worktree'deki symlink, dinamik `import()` kullanan bildirim modülünü
   bozuyor (Simulator'da ölçüldü).
2. Aynı worktree'de sunucusuz ortamla `npx expo prebuild --platform ios --no-install`.
   Bu worktree'de `ios/` yok, yani **hiçbir şey ezilmez**. Yine de `CLAUDE.md` gereği
   prebuild onay ister.
3. Ana checkout'taki `ios/Podfile:55-69` deployment-target hook'unu yeni Podfile'a kopyala,
   sonra `pod install`.
4. **[kullanıcı]** Xcode'da `ios/WordSwipengilizceren.xcworkspace` → Signing & Capabilities
   → Team `YYCVR2LB33`, "Automatically manage signing". Sertifika/profil oluşturmayı sen
   onaylarsın.
5. `xcodebuild -workspace … -scheme WordSwipengilizceren -configuration Release
   -destination 'platform=iOS,id=<UDID>'`, ardından `xcrun devicectl device install app`.

## 7. Senin fiziksel adımların (sırayla) [kullanıcı]

1. iPhone'u USB ile Mac'e bağla, kilidini aç.
2. "Bu bilgisayara güvenilsin mi?" → **Güven**, cihaz parolasını gir.
3. iPhone: Ayarlar → Gizlilik ve Güvenlik → **Geliştirici Modu** → aç → yeniden başlat →
   açılışta onayla. (Seçenek, cihaz bir kez Xcode'a bağlandıktan sonra görünür.)
4. Xcode → Settings → Accounts: `YYCVR2LB33` takımının Apple hesabıyla oturum açık mı,
   kontrol et.
5. § 6'daki izole yöntem için onay ver: `npm ci`, prebuild, Podfile hook, `pod install`.
6. Xcode'da Team ve otomatik imzayı seç (development sertifika/profil oluşur).
7. Kurulumdan sonra ilk açılışta, gerekirse Ayarlar → Genel → VPN ve Cihaz Yönetimi →
   geliştiriciye güven.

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
