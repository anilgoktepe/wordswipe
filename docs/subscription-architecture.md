# WordSwipe — Abonelik ve Ücretli AI Mimarisi

**Sprint 6** ile eklendi. İş kuralları: `docs/product/monetization.md`. Bu belge teknik
karşılığını, yapılandırmayı ve lansman adımlarını anlatır.

---

## 1. Akış

```
App (StoreKit 2)                         Backend (server.ts)                       Apple
────────────────                         ───────────────────                       ─────
satın alma / geri yükleme
  → imzalı transaction (JWS)
POST /api/entitlement/verify ──────────→ 1. JWS imzası: x5c zinciri Apple Root CA G3'e
  { installId, transactions[1..3] }         bayt bayt eşit, OID'ler, CA bayrakları,
                                            signedDate'te geçerlilik
                                         2. bundleId, productId, tip, ortam
                                         3. App Store Server API ───────────────→ GET /inApps/v1/subscriptions/{id}
                                            (dönen imzalı veri yeniden doğrulanır) ←── status 1..5 + imzalı veri
                                         4. kayıt → SQLite; cihaz kaydı (≤5)
  ←──────────────────────── 24 saatlik oturum token'ı (HMAC, installId'ye bağlı)

POST /api/sentence-analysis/detailed ──→ paid gate:
  Authorization: Bearer <token>             token → cihaz → abonelik kaydı (her çağrıda)
                                            → kota ve USD bütçesi rezervasyonu (atomik)
                                         → LanguageTool + model → strict merge
                                         → gerçek token kullanımıyla mutabakat
                                                                                   App Store Server
POST /api/apple/notifications ←─────────────────────────────────────────────────── Notifications V2
                                         REFUND / REVOKE → erişim anında kalkar
```

Token bir yetki **değildir**. Yalnızca "bu sunucu bu cihaz için bu aboneliği yakın zamanda
doğruladı" der. Her ücretli çağrı abonelik kaydını yeniden okur: süre, iade ve ortam
kontrolü token süresini beklemez.

## 2. Dosyalar

| Dosya | Görev |
|---|---|
| `backend/apple/appleRootCa.ts` | Apple Root CA G3 (PEM + SHA-256 parmak izi) |
| `backend/apple/jwsVerifier.ts` | App Store JWS doğrulaması (Node `crypto`, yeni bağımlılık yok) |
| `backend/apple/signedData.ts` | İmzalı verinin alan kontrolleri (bundle, ürün, tip, ortam) |
| `backend/apple/appStoreServerApi.ts` | App Store Server API istemcisi (ES256 JWT) |
| `backend/apple/notificationsRoute.ts` | Server Notifications V2 |
| `backend/entitlement/entitlementPolicy.ts` | Kayıt → karar (aktif / grace / süresi dolmuş / iade) |
| `backend/entitlement/sessionToken.ts` | Oturum token'ı (`ws1.<claims>.<hmac>`) |
| `backend/entitlement/entitlementRoutes.ts` | `/api/entitlement/verify`, `/status` |
| `backend/paidAi/paidAiGate.ts` | Ücretli çağrı kapısı: kimlik → yetki → kota → bütçe |
| `backend/paidAi/pricing.ts` | En kötü durum ve gerçek maliyet (mikro-USD) |
| `backend/paidAi/runtime.ts` | Başlangıçta her şeyi kurar; eksik varsa ücretli AI kapalı |
| `backend/store/paidAiStore.ts` | SQLite: kayıtlar, cihazlar, kota, harcama, tekrar önbelleği |
| `src/config/premiumPolicy.ts` | Varsayılan günlük kota (istemci ve sunucu ortak) |
| `scripts/entitlement-security-test.ts` | `npm run test:entitlement` — CI kapısı |

## 3. API

### `POST /api/entitlement/verify`

İstek gövdesi:
- `installId`: `/^[A-Za-z0-9_-]{8,64}$/`
- `transactions`: 1–3 adet JWS

Hız sınırı IP başına 15 dakikada 20 istek.

| Yanıt | Anlamı |
|---|---|
| 200 `{premium:true, token, tokenExpiresAt, entitlement, quota}` | Doğrulandı |
| 200 `{premium:false, reason}` | `revoked`, `expired`, `billing_retry`, `environment_not_allowed`, `not_found`, `invalid_transaction` |
| 400 `invalid_request` | Gövde hatalı |
| 503 `verification_unavailable` | Apple'a ulaşılamadı veya ücretli AI kapalı (fail-closed) |

### `GET /api/entitlement/status`

Bearer token ile çağrılır. Dönen yanıt `{premium, entitlement, quota}` olur; token
reddedilirse 401 `auth_required` / `invalid_token` / `device_not_registered`.

### `POST /api/sentence-analysis/detailed` (Premium)

| Kod | Durum |
|---|---|
| 401 | `auth_required`, `invalid_token`, `device_not_registered` |
| 402 | `entitlement_inactive` (+`reason`) |
| 403 | `environment_not_allowed` |
| 409 | `analysis_in_progress` — aynı istek zaten işleniyor (`Retry-After: 2`) |
| 429 | `quota_exhausted` `{limit, used, resetAt}` |
| 503 | `paid_ai_unavailable`, `budget_exhausted`, `store_unavailable` |
| 200 | Sonuç. `X-Quota-Limit`, `X-Quota-Remaining`, `X-Quota-Reset`; tekrar isteğinde `X-Idempotent-Replay` |

Doğrulanmamış (fallback) bir sonuç kullanıcının kotasından **düşmez**. Gerçek sağlayıcı
maliyeti yine de global harcamaya yazılır.

### `POST /api/translate`

- DeepL yalnızca şu üç koşul birlikte sağlanırsa kullanılır:
  - sunucuda `DEEPL_API_KEY` tanımlı,
  - istek geçerli bir Premium token taşıyor,
  - çeviri kotası dolmamış.
- Diğer her durumda MyMemory (ücretsiz) kullanılır.

### `POST /api/apple/notifications`

App Store Server Notifications V2 uç noktası.
- İmza geçersizse 400 döner.
- Her `notificationUUID` yalnızca bir kez uygulanır.
- Uygulanamayan bildirim 500 alır; Apple yeniden dener.
- IP başına dakikada 120 istek sınırı vardır; 429 alan bildirimi Apple sonra yeniden dener.
- Bu rotanın kendi gövde sınırı (80 KB) ve kendi JWS sınırı (64 KB) vardır. Gerçek bir
  bildirim, Apple boyutunda sertifikalarla yaklaşık 22 KB tahmin edildi. Boyut yüzünden
  reddedilen bir bildirim, kaybolmuş bir REFUND demektir.

## 4. Yetki kararı

| App Store durumu | Karar |
|---|---|
| 1 aktif, `expiresDate` gelecekte | Premium |
| 4 billing grace, `gracePeriodExpiresDate` gelecekte | Premium (grace) |
| 3 billing retry | Premium değil |
| 2 süresi dolmuş | Premium değil |
| 5 iade/iptal, `revocationDate` dolu | Premium değil (anında) |
| Otomatik yenileme kapalı, dönem sürüyor | Premium (dönem sonuna kadar) |
| İzin verilmeyen ortam (ör. strict'te Sandbox) | Premium değil |

**Apple kesintisi:**
- Son 72 saat içinde Apple'dan (API veya bildirim) gelmiş bir kayıt varsa o kullanılır.
- Bu kayıt yalnızca imzalı JWS'den gelmişse kullanılmaz.
- Hiçbiri yoksa sonuç 503 olur: ücretli AI kapalı kalır.

**Geç gelen veri:** daha eski imza tarihli App Store verisi, daha yeni bir iadeyi geri
alamaz (`signed_at` sıralaması).

## 5. Kota ve bütçe

Her ücretli çağrıdan **önce**, tek bir SQLite transaction içinde (`BEGIN IMMEDIATE`) şunlar
rezerve edilir:
- aboneliğin günlük kotası,
- çağrının **en kötü durum** maliyeti, global günlük ve aylık USD bütçesinden.

Rezervasyondan sonraki yollar:

| Çağrı sonucu | Kota | USD bütçesi |
|---|---|---|
| Doğrulanmış sonuç | Düşer | Gerçek token kullanımıyla mutabakat |
| Sağlayıcı yanıt verdi ama içerik kullanılamadı (fallback) | **Düşer** | Gerçek token kullanımıyla mutabakat |
| Sağlayıcı yanıt vermedi: timeout, ağ, 5xx (fallback) | Kullanıcıya iade edilir | En kötü durum maliyeti harcamada kalır |
| Hiç çağrı yapılmadı | İptal: ikisi de geri | İptal: ikisi de geri |

İçerik kaynaklı fallback'te kotanın düşmesi bilinçli bir karardır. Kullanıcının metni
prompt'un içinde olduğundan, iade edilseydi tek bir abonelik modeli fallback'e yönlendirerek
kotasını hiç harcamadan global bütçeyi tüketebilirdi (bağımsız güvenlik incelemesi, H1).
Bedeli: dürüst bir kullanıcı, nadir bir model hatasında bir analiz hakkını kaybeder.

- **Paralellik:** Dört ayrı süreç aynı limite yarıştığında bile limit aşılmaz (`U4b`).
- **Tekrar önbelleği:**
  - Aynı aboneliğin aynı isteği 1 saat içinde tekrar gelirse saklanan sonuç döner.
  - Bu durumda ücret alınmaz.
  - İşlenirken gelen kopya 409 alır.
- **Saklama:**
  - Önbellekteki sonuç bir saatten sonra silinir.
  - Budama sunucu açılışında ve 10 dakikada bir çalışır; yeni trafik gerekmez.
  - Kullanım satırları 40 gün, bildirim kimlikleri 60 gün tutulur.

Önceki koruma katmanı (`AiBudget`) da yerinde kalır, ücretli kapının **arkasında** çalışır:
- IP başına günlük sayaç ve eşzamanlılık sınırı,
- global günlük sayaç (`AI_DAILY_GLOBAL_LIMIT`).

## 6. Fail-closed tablosu

| Durum | Sonuç |
|---|---|
| Strict modda Apple kimlik bilgileri, `APPLE_APP_APPLE_ID` veya token secret eksik | Ücretli AI kapalı (503) |
| Railway'de volume yok veya veritabanı volume dışında | Kapalı |
| Veritabanı açılamıyor | Kapalı |
| Model fiyatı `pricing.ts`'te yok | Kapalı |
| Store çağrısı hata veriyor | 503 `store_unavailable` |
| USD bütçesi 0 veya geçersiz | Her ücretli çağrı reddedilir (kill switch) |
| `AI_DAILY_GLOBAL_LIMIT=0` | Her analiz reddedilir (kill switch) |

**Strict mod:**
- `NODE_ENV=production` olduğunda **veya** Railway'de çalışıldığında (her `NODE_ENV` ile)
  açıktır.
- Strict modda test ayarları yok sayılır ve loglanır: test kök sertifikası, sahte Apple API
  adresi.

**Test modu:**
- Yalnızca `NODE_ENV=test` ve Railway dışında açılır.
- Sahte Apple API adresi yalnızca loopback olabilir.
- İstek parametresi, header veya istemci bayrağıyla açılamaz.

## 7. Yapılandırma (sunucu ortam değişkenleri)

| Değişken | Zorunlu | Açıklama |
|---|---|---|
| `APPLE_IAP_KEY_ID` | strict'te evet | App Store Connect → Users and Access → Integrations → In-App Purchase anahtarı |
| `APPLE_IAP_ISSUER_ID` | strict'te evet | Aynı sayfadaki Issuer ID |
| `APPLE_IAP_PRIVATE_KEY` | strict'te evet | `.p8` içeriği (PEM). Tek satır ise `\n` kaçışları kabul edilir. **Asla loglanmaz.** |
| `APPLE_APP_APPLE_ID` | strict'te evet | Uygulamanın sayısal Apple ID'si (App Information) |
| `APPLE_BUNDLE_ID` | hayır | Varsayılan `com.anilgoktepe.wordswipe` |
| `APPLE_ALLOWED_ENVIRONMENTS` | hayır | strict varsayılanı `Production`. Bkz. § 10 |
| `ENTITLEMENT_TOKEN_SECRET` | strict'te evet | En az 32 karakter rastgele. Örnek üretim: `openssl rand -hex 32`. Değişirse tüm oturumlar düşer; uygulama yeniden doğrular |
| `PAID_AI_DB_PATH` | Railway'de hayır | Railway'de volume içinde olmalı; verilmezse `<volume>/paid-ai.db` |
| `PREMIUM_DAILY_AI_ANALYSES` | hayır | Varsayılan 50 |
| `PREMIUM_DAILY_TRANSLATIONS` | hayır | Varsayılan 200 |
| `AI_DAILY_BUDGET_USD` / `AI_MONTHLY_BUDGET_USD` | hayır | Varsayılan 2 / 30. Geçersiz değer 0 olur, yani her şey kapanır |
| `AI_DAILY_GLOBAL_LIMIT`, `AI_DAILY_CLIENT_LIMIT`, `AI_MAX_CONCURRENT`, `AI_MAX_CONCURRENT_PER_CLIENT` | hayır | Eski sayaçlar, bkz. § 9 |

## 8. Apple tarafında yapılacaklar (yapılmadı — onay gerektirir)

1. App Store Connect'te iki otomatik yenilenen abonelik, **tek bir abonelik grubunda**,
   `src/config/subscriptionProducts.ts`'teki kimliklerle.
   - Mevcut durumları bu sprintte **doğrulanmadı**.
2. In-App Purchase anahtarı (`.p8`) oluşturulur; Key ID ve Issuer ID alınır.
   - `.p8` yalnızca bir kez indirilebilir. Depoya veya sohbete **konmaz**.
3. App Store Server Notifications **Version 2** adresi:
   - Production URL: `https://<railway-domain>/api/apple/notifications`
   - Sandbox URL: aynı adres. Sandbox bildirimleri kaydedilir; Sandbox izinli değilse
     Premium vermez.
4. Paywall bağlantıları:
   - Gizlilik Politikası URL'si App Store Connect'te girilmelidir.
   - Kullanım Koşulları için Apple Standart EULA kullanılıyor.
   - Uygulama içindeki bağlantılar: `src/config/legalLinks.ts`.

## 9. Railway tarafında yapılacaklar (yapılmadı — onay gerektirir)

1. **Volume** eklenir; `RAILWAY_VOLUME_MOUNT_PATH` otomatik gelir.
   - Volume'lü serviste replica olamaz; servis **tek örnek** kalır.
   - SQLite tek yazıcı için doğru tercih budur.
2. **Node ≥ 22.13** zorunlu (`node:sqlite`).
   - `package.json`'da `engines` alanı bilerek eklenmedi: yerelde (Node 23) her kurulumda
     uyarı üretir.
   - Railway'de servis değişkeni olarak `NIXPACKS_NODE_VERSION=22` verilmeli veya build
     günlüğünde Node sürümü doğrulanmalı.
   - Daha eski Node'da store açılmaz ve ücretli AI kapalı kalır. Bu güvenlidir ama çalışmaz.
3. § 7'deki zorunlu değişkenler girilir.
4. Eski sayaçlar Premium sayısına göre büyütülür:
   - `AI_DAILY_GLOBAL_LIMIT` (varsayılan 1000/gün) sunucu genelidir; 50 kotayı dolduran
     yaklaşık 20 aktif abonede tükenir.
   - `AI_DAILY_CLIENT_LIMIT` (100/gün) ve `AI_MAX_CONCURRENT_PER_CLIENT` (3) IP başınadır.
     Mobil operatör CGNAT'ı arkasında birçok abone tek IP'yi paylaşabilir.
   - Ücretli kapı artık abonelik başına kota ve USD bütçesi koyduğu için bu iki sayaç
     güvenle yükseltilebilir. Önerilen başlangıç: 1000 / 10.
5. USD bütçeleri abone sayısına göre ayarlanır (bkz. § 11).

## 10. Açık karar: Sandbox, TestFlight ve App Review

- App Review ve TestFlight satın alımları **Sandbox** ortamındadır.
- Strict varsayılan (`Production`) bu satın alımlara Premium **vermez**.
  - Sonuç: inceleme ekibi Premium AI'ı deneyemez.
  - Bu durum reddedilme sebebi olabilir.
- Sandbox açılırsa (`APPLE_ALLOWED_ENVIRONMENTS=Production,Sandbox`), ücretsiz test
  abonelikleri production sunucusunda gerçek AI maliyeti üretir. Sunucu bunu açılışta uyarı
  olarak loglar.

Seçenekler (ürün sahibi kararı):
- **(a)** İnceleme süresince Sandbox'ı açmak, ardından kapatmak.
- **(b)** Ayrı bir inceleme sunucusu. Ancak inceleme production build'ini kullanır, bu da
  build'de farklı API adresi demektir.
- **(c)** Sandbox'ı kalıcı açıp düşük USD bütçesine güvenmek.

Bu bir **lansman engelidir**; kod hazır, karar bekliyor.

## 11. Maliyet

**Analiz başına maliyet:**
- **Ölçülen:** Sprint 5'te 12 holdout analizinde `gpt-6-luna` için ortalama **$0.00027**
  (canlı harness kaydı, n=12).
- **En kötü durum:** `pricing.ts` analiz başına ~**$0.0042** rezerve eder. Bu; önbelleksiz
  tam prompt, en uzun kullanıcı mesajı, tam çıktı limiti ve bir SDK yeniden denemesi demektir.
  - Bu bir tavandır, beklenti değildir.

**Aylık maliyet:**

| Senaryo | Abone başına aylık (ölçülen ortalama) | En kötü durum |
|---|---|---|
| Günde 5 analiz | ~$0.04 | ~$0.63 |
| Günde 50 analiz (kota dolu) | ~$0.41 | ~$6.30 |

**Fiyat kaynakları ve doğrulama durumu:**
- Model fiyatları `pricing.ts`'teki 2026-12-01 tablosu.
- DeepL fiyatı ($25 / 1M karakter) Sprint 6'da **yeniden doğrulanmadı**.
- Railway volume ücreti Railway'in güncel tarifesine bağlı ve **doğrulanmadı**.
- Apple komisyonu (%15–30) gelirden düşülür.

## 12. Doğrulama durumu

| Seviye | Durum |
|---|---|
| **Mock** | `test:entitlement` sahte bir Apple PKI, sahte App Store Server API ve gerçek `server.ts` ile çalışır. 20 kabul kriterinin sunucu tarafı burada; mutasyon testinden geçti |
| **Yerel (loopback)** | Aynı süit; production modu senaryoları (P1–P4) dahil |
| **Apple Sandbox** | **Yapılmadı.** Sandbox hesabı, App Store Connect ürünü, `.p8` anahtarı ve StoreKit yapılandırma dosyası yok |
| **Production** | **Yapılmadı.** Railway deploy onay gerektirir |

Gerçek Apple imzalı bir JWS ile uçtan uca doğrulama ilk kez TestFlight'ta yapılacak (§ 13).

## 13. TestFlight doğrulama ölçütleri

Her madde gerçek cihazda ve Sandbox test hesabıyla. Sunucuda § 10'daki karara uygun
`APPLE_ALLOWED_ENVIRONMENTS` olmalı.

1. Paywall fiyatları StoreKit'ten geliyor. Ağ kapalıyken satın alma düğmesi pasif.
2. Satın al → sunucu `premium:true`. Sentence Builder ayrıntılı analizi çalışıyor;
   `X-Quota-Remaining` azalıyor.
3. Satın almayı iptal et → Premium yok, AI çağrısı yok.
4. Ask to Buy (bekleyen) → Premium yok, "onay bekliyor" mesajı.
5. Uygulamayı sil, yeniden kur, **geri yükle** → Premium geri geliyor.
6. Sandbox'ta hızlandırılmış yenileme süresi dolunca → 402, Premium kalkıyor.
7. App Store Connect'ten Sandbox iadesi/iptali → bildirim geliyor; dakikalar içinde 402.
8. Otomatik yenilemeyi kapat → dönem sonuna kadar Premium sürüyor.
9. Altıncı cihazda giriş → en eski cihazın oturumu düşüyor (401 `device_not_registered`).
10. Kota dolduğunda 429 ve yenilenme saati gösteriliyor; yeni model çağrısı yok.
11. Sunucu kapalıyken → Free akışları çalışıyor, AI "geçici olarak kullanılamıyor".
12. Sunucu loglarında cümle, token, JWS ve anahtar **yok**.

## 14. Kalan riskler

- **Abonelik paylaşımı:** JWS'sini dışa aktaran bir abone erişimini paylaşabilir. Sınır:
  5 cihaz ve tek kota.
- **LanguageTool public API ticari olmayan kullanım şartlarına tabidir.** Lansman engeli:
  self-host veya ücretli plan gerekir.
- **Kota metni:** Paywall metnindeki 50, istemcide derlenmiş sabittir. Sunucu değeri
  değişirse uygulama güncellemesi gerekir.
- **İstemci önbelleği:** İstemcinin `isPremium` bayrağı yalnızca ücretsiz yerel ayrıcalıkları
  (reklamsızlık, ders boyu) etkiler. Ücretli AI'ı açamaz.

### Bağımsız güvenlik incelemesinden kalanlar (Sprint 6)

Düzeltilenler: H1 (içerik kaynaklı fallback'te kota iadesi), M1 (bildirim uç noktasında
hız sınırı yoktu), L2 (çeviri sağlayıcı URL'leri üretimde değiştirilebiliyordu), L3 (fiyat
önek eşleşmesi), L5 (bildirim boyut sınırı), T2/T3 (tek nedenli testler, gerçek hız
sınırı testi). Her biri önce kırmızı görülen bir testle.

Açık kalanlar:
- **M3 — Apple API yükseltmesi.** Her `verify` App Store Server API'yi çağırır. Geçerli bir
  JWS, çok sayıda IP'den tekrar gönderilirse uygulamanın Apple API kotası tükenebilir;
  Apple 429 verirse yeni satın alanlar Premium'u açamaz. Mevcut aboneler etkilenmez
  (ücretli çağrı yerel kayda bakar). Önerilen çözüm: son ~60 saniyede Apple'ın doğruladığı
  kaydı yeniden kullanmak veya abonelik başına verify sınırı. Apple'ın gerçek sınır
  sayıları doğrulanmadı.
- **M2 — Node sürümü.** `node:sqlite` Node ≥ 22.13 ister; `package.json`'da `engines`
  yok. Railway'de `NIXPACKS_NODE_VERSION=22` ayarlanmazsa ücretli özellikler kapalı açılır
  (fail-closed, 503). § 9'daki adım.
- **L1 — Katı mod tespiti.** Railway dışında katı mod yalnızca `NODE_ENV=production` ile
  açılır. Tek üretim ortamı Railway olduğu ve orada katı mod her zaman açık olduğu için
  bugün etkisiz; başka bir sunucuya taşınırsa varsayılan katı olmalı.
- **L4 — Bildirim işaretleme ile uygulama aynı transaction'da değil.** Aradaki pencere
  senkron koddur, SIGTERM bölemez; yalnızca SIGKILL veya donanım arızası bir REFUND'u
  kaybettirebilir.
- **L6 — Çeviri muhasebesi.** DeepL timeout'u 0 maliyet yazar; çökme sonrası kalan
  çeviri rezervasyonları budanmaz (bütçe tarafında muhafazakâr); DeepL sonucu paylaşılan
  önbellekten Free kullanıcıya da dönebilir (maliyetsiz).
- **`DISABLE_RATE_LIMIT=true` üretimde de geçerlidir.** Operatör ayarıdır, istemciden
  değiştirilemez; üretimde tanımlanmamalıdır.
- **T1 —** "imzada reddedildi, Apple API çağrılmadı" testinin `hits` yarısı üretim modunda
  bir şey kanıtlamaz; kanıtı `invalid_transaction` yarısı taşır.

İstemci incelemesinden (aynı ajan, ikinci tur):
- **C-L2 düzeltildi:** onay metni artık sunucuya ulaşılamadığında cümlenin cihazdan doğrudan
  LanguageTool'a gidebileceğini söylüyor (`privacy.html` ile aynı).
- **C-L1 açık:** satın alma sırasında StoreKit eski, bitmemiş bir işlemi araya sokarsa
  paywall bekleyen satın almayı ilk gelen işlemle sonuçlandırır ve "doğrulanamadı"
  gösterebilir. Yeni satın alma doğrulanınca Premium yine açılır; zarar yanlış durum
  mesajıdır, kayıp satın alma değil. Önerilen düzeltme (ürün ve tarih eşleştirme) StoreKit
  ortamında test edilemediği için uygulanmadı; Sandbox doğrulamasında kontrol edilmeli.
- **Bilgi:** çevrimdışı kalan, aboneliği bitmiş bir kullanıcı son bilinen `isPremium` ile
  yerel ayrıcalıkları (ders boyu, reklamsızlık) korur; ücretli AI etkilenmez. Aynı kelime
  ve aynı cümle bir saat içinde yeniden gönderilirse önbellekteki doğrulanmış sonuç yerel
  XP'yi tekrar verebilir (maliyetsiz; XP zaten cihazda tutulur). Bildirim rotasında 80 KB'lık
  gövde, hız sınırından önce ayrıştırılır.
