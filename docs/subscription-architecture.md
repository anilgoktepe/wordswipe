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
                                         → model → strict merge → yerel düzeltme kapısı
                                           (LanguageTool yalnızca lisanslı uç nokta varsa, § 15)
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
| 200 `{premium:true, token, tokenExpiresAt, entitlement, quota}` | Doğrulandı. `entitlement.accessUntil`: sunucunun verdiği erişimin sonu (grace içindeyse grace bitişi); istemci çevrimdışı ayrıcalıklar için saklar (§ 14) |
| 200 `{premium:false, reason}` | `revoked`, `expired`, `billing_retry`, `environment_not_allowed`, `not_found`, `invalid_transaction` |
| 400 `invalid_request` | Gövde hatalı |
| 503 `verification_unavailable` | Apple'a ulaşılamadı veya ücretli AI kapalı (fail-closed) |

### `GET /api/entitlement/status`

Bearer token ile çağrılır. Dönen yanıt `{premium, entitlement, quota}` olur; token
reddedilirse 401 `auth_required` / `invalid_token` / `device_not_registered`.

### `GET /api/entitlement/policy` (herkese açık, Sprint 6.1 / 6.2)

`{ paidAiAvailable, sentenceAnalysisDailyLimit }` — başka alan yok, kimlik gerekmez,
`Cache-Control: no-store` (Sprint 6.2; önce `public, max-age=300` idi — iOS URL önbelleği bunu uyguluyor ve satın alma anındaki yeniden kontrolü 5 dakika eski cevapla yanıtlıyordu, simülatörde gözlendi), status ile aynı hız sınırı. Paywall günlük analiz
sayısını **yalnızca** bu yanıttan gösterir; yanıt alınamazsa sayı vermeden "günlük adil
kullanım sınırına tabidir" der. Böylece sunucudaki `PREMIUM_DAILY_AI_ANALYSES` ile
paywall metni ayrışamaz.

**Satış kapısı (Sprint 6.2).** `paidAiAvailable` (`premiumForSale`,
`backend/entitlement/entitlementRoutes.ts`) = Premium'un sunduğu şey yapılandırılmış mı:
ücretli AI çalışma zamanı ve deposu hazır, `OPENAI_API_KEY` var, `AI_DAILY_BUDGET_USD`,
`AI_MONTHLY_BUDGET_USD` ve `AI_DAILY_GLOBAL_LIMIT` sıfırdan büyük. **Yalnızca
yapılandırma:** bugünün bütçesinin bitmesi, sağlayıcı kesintisi veya yoğunluk geçicidir ve
satışı durdurmaz (S62 testi: harcanmış bütçe → analiz 503, politika `true`).

İstemci (`readPremiumPolicy`, `src/config/premiumPolicy.ts`) üç duruma ayırır:

| Yanıt | Durum | Paywall | Satın alma |
|---|---|---|---|
| 200, `paidAiAvailable: true` | `for_sale` | normal | başlar |
| 200, `paidAiAvailable: false` | `not_for_sale` (kalıcı) | "Premium şu anda satışta değil" + geri yükle / yönet yönlendirmesi | **başlamaz** |
| yanıt yok, 5xx, bozuk gövde | `unknown` (geçici) | "sunucuya ulaşılamadı — tekrar denemek için dokun" | **başlamaz** |

Kapı iki yerde: düğme (`PremiumScreen`) ve `purchaseSubscription`, StoreKit sayfası
açılmadan önce politikayı yeniden sorar (`not_for_sale` / `sales_unavailable`). **Geri
yükleme, yenilemeler ve "Aboneliği yönet" politikayı hiç sormaz**; `verify` mevcut aboneler
için çalışmaya devam eder (S62: dört "satışta değil" yapılandırmasının her birinde verify 200,
istemci restore'u `restored`).

### `POST /api/sentence-analysis/detailed` (Premium)

| Kod | Durum |
|---|---|
| 401 | `auth_required`, `invalid_token`, `device_not_registered` |
| 402 | `entitlement_inactive` (+`reason`) |
| 403 | `environment_not_allowed` |
| 409 | `analysis_in_progress` — aynı istek zaten işleniyor (`Retry-After: 2`) |
| 422 | `example_copy` — örnek / gösterilen cümlenin birebir kopyası (Sprint 8.5, A11); kota ve model çağrısı **yok** |
| 429 | `quota_exhausted` `{limit, used, resetAt}` |
| 503 | `paid_ai_unavailable`, `budget_exhausted`, `store_unavailable` |
| 200 | Sonuç. `X-Quota-Limit`, `X-Quota-Remaining`, `X-Quota-Reset`; tekrar isteğinde `X-Idempotent-Replay` |

İsteğe bağlı `attemptId` (`/^[A-Za-z0-9_-]{8,64}$/`, Sprint 6.1): uygulama her kelime
kartı için yeni bir kimlik üretir, aynı kartta "Tekrar Dene" aynı kimliği kullanır. Kimlik
tekrar önbelleği anahtarının parçasıdır, prompt'a girmez. Sonuç: önbellekten dönen yanıt
yalnızca **aynı denemenin** tekrarını cevaplar; yeni bir kartta aynı cümle yeni bir
değerlendirmedir (kota düşer). ~~XP kart başına bir kez, `handleNext`'te verilir.~~
**Sprint 8.5 (A3):** XP'yi sunucu defteri belirler. Doğrulanmış sonuç bir `reward` taşır
(`{awardId, attemptId, day, wordKey, xp, verdictXp, evidence}`); uygulama her `awardId`'yi
geldiği anda bir kez uygular. Ayrıntı: `docs/learning-engine.md` §6a.

İsteğe bağlı `shown` (Sprint 8.5, A11): bu kartta gösterilen cümleler, en fazla 8 × 800
karakter. Yalnızca kopya kontrolü için okunur; prompt'a, dedupe anahtarına ve loglara girmez
(log yalnızca sayıyı yazar). Sunucu kelimenin yerleşik örneklerini kendisi ekler; `shown`
yalnızca referans **ekleyebilir**, çıkaramaz. Kopya kontrolü oturum kontrolünden (adım 1–6)
**sonra**, rezervasyondan **önce** çalışır: anonim veya Free istek kopya cevabı bile almaz
(401/402), kopya ne kota ne bütçe harcar.

**Kapı sırası (Sprint 8.5).** `authorizePaidCall` ikiye ayrıldı, davranış aynı:
`authorizePaidSession` (1 kimlik bilgisi, 2 yapılandırma, 3 token, 4 fiyat, 5 cihaz,
6 yetki/ortam) + `reservePaidCall` (7 atomik dedupe/kota/bütçe). Kopya kontrolü ikisinin
arasındadır.

### `POST /api/sentence-analysis/awards` (Premium, Sprint 8.5)

Yanıtı kaybolmuş denemelerin ödüllerini sorar. Gövde `{attemptIds: string[]}` (1–20,
`/^[A-Za-z0-9_-]{8,64}$/`). Kapı adım 1–6 (fiyat kontrolü yok, kota ve model çağrısı yok).
Yalnızca **çağıranın abonelik kimliği + cihazı** için kayıtlı ödüller döner:
`200 {awards: [...]}`. Hata kodları analizle aynı (401/402/403/503); 400 `invalid_request`.
Hız sınırı IP başına 15 dakikada 60 (yalnızca yerel okuma).

Kota ve maliyetin hangi sonuçta düştüğü § 5'teki tabloda.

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
| SDK yeniden denemesinden sonra yanıt (Sprint 6.1) | Düşer | Son isteğin gerçek kullanımı **+ her ek deneme için tek-istek en kötü durumu** |
| Sağlayıcı yanıt vermedi: timeout, ağ, 5xx (fallback) | Kullanıcıya iade edilir | En kötü durum maliyeti harcamada kalır |
| DeepL HTTP hata yanıtı | İade | 0 (faturalanmaz) |
| DeepL timeout, bağlantı kopması, okunamayan yanıt (Sprint 6.1) | İade | **Tahmin harcamada kalır** (faturalanmış olabilir) |
| Hiç çağrı yapılmadı | İptal: ikisi de geri | İptal: ikisi de geri |

İçerik kaynaklı fallback'te kotanın düşmesi bilinçli bir karardır. Kullanıcının metni
prompt'un içinde olduğundan, iade edilseydi tek bir abonelik modeli fallback'e yönlendirerek
kotasını hiç harcamadan global bütçeyi tüketebilirdi (bağımsız güvenlik incelemesi, H1).
Bedeli: dürüst bir kullanıcı, nadir bir model hatasında bir analiz hakkını kaybeder.

- **Paralellik:** Dört ayrı süreç aynı limite yarıştığında bile limit aşılmaz (`U4b`).
- **Tekrar önbelleği:**
  - Anahtar `sha256(abonelik konusu + istek gövdesi)`; gövde `attemptId`'yi içerir.
    Başka bir abonelik aynı baytları gönderse de bu önbellekten cevap almaz (S61 testi,
    anahtardan abonelik çıkarılınca kırmızıya düştüğü mutasyonla görüldü).
  - Aynı aboneliğin aynı denemesi 1 saat içinde tekrar gelirse saklanan sonuç döner.
  - Bu durumda ücret alınmaz.
  - İşlenirken gelen kopya 409 alır.
- **Saklama:**
  - Önbellekteki sonuç bir saatten sonra silinir.
  - Budama sunucu açılışında ve 10 dakikada bir çalışır; yeni trafik gerekmez.
  - Kullanım satırları 40 gün, bildirim kimlikleri 60 gün tutulur.

**Global maliyet korumasının kapsamı (Sprint 6.1 denetimi):**

| Durum | Davranış | Kanıt |
|---|---|---|
| SDK yeniden denemesi | `analyzeSentenceWithModel` OpenAI istemcisine sayaçlı bir `fetch` verir (`AsyncLocalStorage`); her ek deneme tek-istek en kötü durumuyla yazılır | S61, kırmızı: `booked=285`, yeşil: `≥ 285 + 2103` |
| Timeout (12 s) | Kullanım bilinmez → rezervasyonun en kötü durumu kalır | mevcut K testleri |
| Süreç çökmesi | `pending` satır mutabakat görmez → en kötü durum kalıcı olarak harcamada kalır (güvenli taraf; satır budanmaz, küçük bir sızıntı) | kod incelemesi |
| Faturası bilinmeyen sağlayıcı isteği | OpenAI: en kötü durum kalır. DeepL: tahmin kalır | S61, kırmızı: `booked=0` |
| DeepL | Global bütçeden geçer (`translation` özelliği, aynı rezervasyon) | mevcut K testleri |
| MyMemory | Ücretsiz uç; global USD bütçesine girmez, yalnızca IP hız sınırı | — |
| LanguageTool | **Varsayılan kapalı (Sprint 6.2).** Public API hiçbir yoldan çağrılmaz; lisanslı uç nokta yapılandırılırsa bütçeye girmez, maliyeti o sözleşmeye bağlı. § 15 | N2–N8 |

Ücretli olup bütçenin dışından geçen bir yol bulunmadı: OpenAI ve DeepL'e giden tek kod
yolu `authorizePaidCall`'dan geçiyor (`grep -rln "from 'openai'\|deepl.com" backend server.ts src`
→ yalnızca `analyzeSentenceWithModel.ts`, `pricing.ts` (fiyat tablosu), `translateRoute.ts`).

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
| `OPENAI_API_KEY` yok, USD bütçesi 0, `AI_DAILY_GLOBAL_LIMIT=0` | `paidAiAvailable: false` → yeni satın alma başlamaz; `verify` / geri yükleme çalışır (§ 3) |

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
| `SANDBOX_DAILY_AI_ANALYSES` | hayır | Sandbox aboneliği başına günlük analiz. Varsayılan: `PREMIUM_DAILY_AI_ANALYSES` (paywall'un gösterdiği sayı). Daha küçük verilirse inceleme ekibi ekranda vaat edilenden az alır. Bkz. § 10 |
| `SANDBOX_AI_DAILY_BUDGET_USD` / `SANDBOX_AI_MONTHLY_BUDGET_USD` | hayır | Sandbox'ın **ayrı** USD bütçesi. Varsayılan 0.25 / 3. 0 = Sandbox analizleri kapalı |
| `AI_DAILY_BUDGET_USD` / `AI_MONTHLY_BUDGET_USD` | hayır | Varsayılan 2 / 30. Geçersiz değer 0 olur, yani her şey kapanır |
| `AI_DAILY_GLOBAL_LIMIT`, `AI_DAILY_CLIENT_LIMIT`, `AI_MAX_CONCURRENT`, `AI_MAX_CONCURRENT_PER_CLIENT` | hayır | Eski sayaçlar, bkz. § 9 |
| `LT_API_URL` | **hayır — tanımlamayın** | Tanımsız = LanguageTool kapalı (varsayılan mimari). Public API (`*.languagetool.org`) verilirse yok sayılır. Yalnızca lisanslı / self-hosted uç nokta için; önce onay metni ve `privacy.html` değişmeli (§ 15) |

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

## 10. Sandbox, TestFlight ve App Review (Sprint 6.1)

### Apple'ın resmî belgeleri ne diyor

Kaynak: `developer.apple.com` belge JSON'ları, 2026-12-02'de okundu.

- TestFlight: *"Apps that you download from TestFlight always run in the sandbox
  environment."* ve *"TestFlight uses the sandbox environment for Apple In-App Purchases.
  Transactions and purchases that occur in the sandbox don't incur charges."*
- App Review: *"Use the test environment URL … when testing your app in the sandbox and
  while your app is in review"*; *"Verify your receipt first with the production URL; then
  verify with the sandbox URL if you receive a 21007 status code. This approach ensures you
  don't have to switch between URLs while your app is in testing, in review by App Review,
  or live in the App Store."* (Validating receipts with the App Store)
- App Store Server API: *"Call the endpoint using the production URL… If you receive an
  error code 4040010, call the endpoint using the sandbox environment."*
- App Review Guideline 2.1(b): *"If you offer in-app purchases in your app, make sure they
  are complete, up-to-date, visible to the reviewer and functional."*

**Sonuç:** İnceleme ekibi production build'i **Sandbox** satın alımıyla kullanır. Strict
varsayılan (`Production`) bu satın alıma Premium vermez; inceleme ekibi satın aldığı
Premium AI'ı çalışır göremez. Bu 2.1(b) ile çelişir ve red riski taşır. Dolayısıyla
lansman sunucusunda Sandbox açık olmalı — ama gerçek Premium'dan yalıtılmış olarak.

### Uygulanan yalıtım

`APPLE_ALLOWED_ENVIRONMENTS=Production,Sandbox` açıldığında:

| | Production aboneliği | Sandbox aboneliği |
|---|---|---|
| Kota konusu | `sub:<otid>:<özellik>` | `sbx:<otid>:<özellik>` |
| Günlük analiz | `PREMIUM_DAILY_AI_ANALYSES` (50) | `SANDBOX_DAILY_AI_ANALYSES` (varsayılan: Production limiti) |
| USD bütçe dönemi | `d:YYYY-MM-DD`, `m:YYYY-MM` | `sbx:d:…`, `sbx:m:…` |
| Bütçe | `AI_DAILY/MONTHLY_BUDGET_USD` (2 / 30) | `SANDBOX_AI_DAILY/MONTHLY_BUDGET_USD` (0.25 / 3) |

- Sandbox harcaması Production bütçesini **tüketemez**; Sandbox bütçesi dolunca yalnızca
  Sandbox analizleri 503 alır (S61 testi).
- Ortam, istemcinin iddiasından değil Apple imzalı işlemden ve App Store Server API'den
  gelir. Oturum token'ındaki ortam ile kayıttaki ortam uyuşmazsa ücretli çağrı 403.
- **Kimlik çakışması:** Apple, `originalTransactionId`'nin ortamlar arasında tekil olduğunu
  belgelemiyor. Sandbox bir işlem, Production kaydının kimliğini taşısa bile kaydın
  ortamını değiştiremez (`upsertEntitlement` ortam koruması) ve oturum alamaz (S61).
- Bütçe tavanı: Sandbox günlük $0.25. Rezervasyon en kötü durumla (~$0.0042) tutulur,
  çağrı bitince gerçek maliyete iner; yani aynı anda ~59 bekleyen analiz, gün boyunca
  ölçülen ortalamayla (~$0.00027) ~900 analiz.
- **Operasyonel risk (inceleme L2):** herkese açık TestFlight test kullanıcıları ile App
  Review aynı Sandbox bütçesini paylaşır; bütçe dolarsa inceleme ekibi 503
  `budget_exhausted` alır. İnceleme penceresinde Sandbox bütçesini yükseltmek veya public
  TestFlight'ı kapalı tutmak operatör kararıdır.
- Limit varsayılanı Production limitidir (inceleme L1): paywall `GET /policy`'den o sayıyı
  gösterir; inceleme ekibi ekranda vaat edilenden azını almamalı. Maliyeti ayrı Sandbox
  bütçesi sınırlar.
- Varsayılan değişmedi: strict modda `Production`. Sandbox'ı açmak **operatör kararıdır**
  ve lansman yapılandırmasının parçasıdır (bkz. § 14 lansman engelleri).

**Doğrulama seviyesi:** yalnızca mock/yerel (sahte Apple PKI, sahte App Store Server API).
Gerçek Sandbox hesabıyla doğrulanmadı.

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

- **Abonelik paylaşımı (Sprint 6.1 değerlendirmesi):** Apple imzalı bir JWS taşınabilir
  bir belgedir; onu dışa aktaran abone erişimini paylaşabilir. 5 cihaz sınırı sahiplik
  kanıtı değildir.
  - **Maliyet etkisi sınırlı:** kota aboneliğe bağlı; paylaşım ücretli kullanımı
    çoğaltamaz, yalnızca aynı kotayı böler.
  - **Gelir etkisi:** en fazla 5 eşzamanlı cihaz; LRU nedeniyle sahibin cihazı düşebilir,
    uygulama `device_not_registered`'da kendiliğinden yeniden doğrular.
  - **Gerçek sahiplik bağları ve bedelleri:**
    - `appAccountToken` — Apple: *"A UUID that associates the transaction with a user on
      your own service."* Hesap sistemi gerektirir (bugün yok; Sign in with Apple = yeni
      bağımlılık ve mimari değişiklik).
    - `deviceVerification` — Apple: *"…verify whether the transaction belongs to the
      device"*, SHA-384(nonce + `AppStore.deviceVerificationID`). Tek başına kanıt
      **değildir**: paylaşan kişi kendi cihazının `deviceVerificationID`'sini de iletebilir;
      cihaz attestasyonu (App Attest) olmadan sunucu değerin gerçek cihazdan geldiğini
      bilemez. App Attest yeni native modül = onay kapısı.
  - **Karar:** mimariyi gereksiz büyütmemek için kod değişikliği yapılmadı. Ölçülen
    kötüye kullanım olursa sıradaki adım App Attest + `deviceVerification` (onay ister).
- **LanguageTool public API — kapatıldı (Sprint 6.2).** Sunucu ve istemci public API'ye
  hiçbir yoldan istek göndermiyor; § 15.
- **Kota metni — düzeltildi (Sprint 6.1):** paywall sayıyı `GET /api/entitlement/policy`'den
  alır; alamazsa sayı göstermez.
- **Çevrimdışı ayrıcalıklar — düzeltildi (Sprint 6.1):** istemcinin `isPremium` bayrağı
  yalnızca ücretsiz yerel ayrıcalıkları (reklamsızlık, ders boyu) etkiler, ücretli AI'ı
  açamaz. Sunucunun son `accessUntil` değeri cihazda saklanır; **mağazaya (StoreKit)
  ulaşılamadığında** bu tarih **3 günden** (`OFFLINE_PREMIUM_GRACE_MS`, ürün parametresi)
  fazla geçmişse yerel ayrıcalıklar kapanır. Tarih bilinmiyorsa son cevap korunur.
  StoreKit aktif bir abonelik listelerken sunucu karar veremiyorsa (503) son cevap
  korunur: bir sunucu kesintisi, cihazın hâlâ ödeme yapan gösterdiği aboneden ayrıcalık
  almaz (inceleme M1). Ağ dönünce sunucu yeniden karar verir. Doğrulama: saf fonksiyon
  testleri (S61); `subscriptionService` dalları StoreKit gerektirdiği için yalnızca kod
  incelemesiyle doğrulandı.
- **Aynı önbellek sonucundan tekrar XP — düzeltildi (Sprint 6.1):** `attemptId`, § 3.

### Bağımsız güvenlik incelemesinden kalanlar (Sprint 6)

Düzeltilenler: H1 (içerik kaynaklı fallback'te kota iadesi), M1 (bildirim uç noktasında
hız sınırı yoktu), L2 (çeviri sağlayıcı URL'leri üretimde değiştirilebiliyordu), L3 (fiyat
önek eşleşmesi), L5 (bildirim boyut sınırı), T2/T3 (tek nedenli testler, gerçek hız
sınırı testi). Her biri önce kırmızı görülen bir testle.

Açık kalanlar (Sprint 8.5'te kapananlar aşağıda, "Sprint 8.5" alt bölümünde):
- **M3 — Apple API yükseltmesi. Sprint 8.5'te düzeltildi.** Her `verify` App Store Server
  API'yi çağırıyordu; geçerli bir JWS çok sayıda IP'den tekrar gönderilirse uygulamanın
  Apple API kotası tükenebilirdi. Mekanizma aşağıda. Apple'ın gerçek sınır sayıları
  doğrulanmadı.
- **M2 — Node sürümü. Lansman yapılandırması görevinde kodda kapandı.** `node:sqlite`
  Node ≥ 22.13 ister.
  - `package.json` artık `"engines": { "node": ">=22.13.0" }` diyor; `test:ads` bunu korur.
  - `server_started` logu çalışan Node sürümünü yazar.
  - Railway'de builder'ın sürümü seçmesi yine operatör adımıdır:
    `NIXPACKS_NODE_VERSION=22` / `RAILPACK_NODE_VERSION=22`
    (`docs/launch-readiness.md` § 2, adım 3).
  - Ayarlanmazsa ücretli özellikler kapalı açılır (fail-closed, 503).
- **L1 — Katı mod tespiti.** Railway dışında katı mod yalnızca `NODE_ENV=production` ile
  açılır. Tek üretim ortamı Railway olduğu ve orada katı mod her zaman açık olduğu için
  bugün etkisiz; başka bir sunucuya taşınırsa varsayılan katı olmalı.
- **L4 — Bildirim işaretleme ile uygulama aynı transaction'da değil. Sprint 8.5'te
  düzeltildi** (aşağıda). Eskiden aradaki pencere senkron koddu; yalnızca SIGKILL veya
  donanım arızası bir REFUND'u kaybettirebilirdi.
- **L6 — Çeviri muhasebesi.** DeepL timeout'unun 0 maliyet yazması **Sprint 6.1'de
  düzeltildi** (faturası bilinmeyen istek tahminle kalır). Açık kalan: çökme sonrası kalan
  rezervasyonlar budanmaz (bütçe tarafında muhafazakâr); DeepL sonucu paylaşılan bellek
  önbelleğinden Free kullanıcıya da dönebilir (maliyetsiz, kullanıcıya bağlı değil).
- **`DISABLE_RATE_LIMIT=true` üretimde de geçerlidir.** Operatör ayarıdır, istemciden
  değiştirilemez; üretimde tanımlanmamalıdır.
- **T1 —** "imzada reddedildi, Apple API çağrılmadı" testinin `hits` yarısı üretim modunda
  bir şey kanıtlamaz; kanıtı `invalid_transaction` yarısı taşır.

Sprint 6.1 bağımsız incelemesi (`cd9b190..07244f9`, Kritik/Yüksek yok):
- **M1 düzeltildi:** çevrimdışı süre kuralı, StoreKit aktif abonelik gösterirken sunucu
  503 verdiğinde de ayrıcalıkları kapatabiliyordu (ve M2'nin etkisini büyütüyordu).
  Artık yalnızca mağazaya ulaşılamadığında uygulanıyor.
- **L1 düzeltildi:** Sandbox limiti paywall'daki sayıdan küçük olabiliyordu; varsayılan
  artık Production limiti. Önce kırmızı görülen test: `sandbox=10 policy=50`.
- **L2 belgelendi:** Sandbox bütçesinin TestFlight ile paylaşımı (§ 10).
- **Bilgi:**
  - Ortam kilidi "ilk yazan kazanır": bildirim rotası, Sandbox izinli değilken de Sandbox
    kaydı yazar; aynı kimlikle sonradan gelen Production satın alımı kilitlenebilir.
    Apple kimliklerin ortamlar arası tekilliğini belgelemediği için teorik; daha temiz
    tasarım `(environment, otid)` anahtarı.
  - `/status`, token ortamını kayıtla karşılaştırmıyor (kapı karşılaştırıyor). Upsert
    ortam değişimini reddettiği için bugün ayrışamazlar.
  - Paywall `paidAiAvailable`'ı okumuyordu — **Sprint 6.2'de düzeltildi:** politika
    `false` veya okunamıyorsa yeni satın alma başlamaz (§ 3).
  - `privacy.html`'deki "yalnızca aynı denemenin tekrarı" ifadesi `attemptId` göndermeyen
    istemciler için tam doğru değil; böyle bir istemci yayımlanmadı (Sprint 6 istemcisi
    birleştirilmedi).
- Sprint 6 açıkları: M2, M3, L1, L4, C-L1 değişmedi; L6 kısmen düzeldi.

İstemci incelemesinden (aynı ajan, ikinci tur):
- **C-L2 düzeltildi:** onay metni artık sunucuya ulaşılamadığında cümlenin cihazdan doğrudan
  LanguageTool'a gidebileceğini söylüyor (`privacy.html` ile aynı). *Sprint 6.2: o yol
  kapatıldı; iki metin de LanguageTool'u artık anmıyor.*
- **C-L1 — Sprint 8.5'te düzeltildi (mock ile; Sandbox doğrulaması bekliyor).** Satın alma
  sırasında StoreKit eski, bitmemiş bir işlemi araya sokarsa paywall bekleyen satın almayı
  ilk gelen işlemle sonuçlandırıyor ve "doğrulanamadı" gösterebiliyordu. Mekanizma
  aşağıda.
- **Bilgi:** çevrimdışı ayrıcalıklar ve önbellekten tekrar XP Sprint 6.1'de düzeltildi
  (yukarıda). Açık kalan: bildirim rotasında 80 KB'lık gövde, hız sınırından önce
  ayrıştırılır.

### Sprint 8.5 — M3, L4 ve C-L1 kapatıldı

Her biri önce kırmızı görülen bir testle; testler `scripts/entitlement-security-test.ts`
içinde, sonuçlar mock + yerel (loopback) düzeydedir. **Apple Sandbox ve production
doğrulaması yapılmadı** (`docs/launch-readiness.md`).

- **M3 — Apple yeniden kontrolünün sınırlanması** (`entitlementPolicy.ts`
  `reusableAppleCheck`, `entitlementRoutes.ts`).
  - Kayıt Apple'ın kendi cevabıysa (API veya imzalı bildirim), 60 saniyeden
    (`APPLE_RECHECK_REUSE_MS`, kod sabiti) yeniyse, ortam aynıysa ve cihaz daha yeni bir
    işlem getirmiyorsa verify Apple'ı yeniden çağırmaz.
  - Şu durumlarda Apple'a yine sorulur:
    - yenileme veya yeni satın alma (daha geç bitiş);
    - Apple'ın cevabından beri biten ödeme veya ek süre (faturalama geçişi);
    - yalnızca cihaz kopyasından yazılmış kayıt;
    - saatin geri gitmesi;
    - cihaz kopyasında iptal tarihi (`revocationDate`). Bu sonuncusu bağımsız incelemenin
      bulgusuydu ve kırmızı-önce düzeltildi: düzeltmeden önce, pencere içinde iade
      edilmiş bir işlem Apple'a sorulmadan yeni oturum token'ı alıyordu.
  - Aynı abonelik için eşzamanlı verify'lar tek Apple çağrısını paylaşır (single-flight).
    Anahtar `ortam:otid`; başka aboneliğin cevabı paylaşılamaz.
  - Davranış değişikliği: Sprint 6 testlerinden K7 ve S61, kaydın `updated_at` değerini
    61 saniye geriye çekerek Apple'ın yeniden sorulduğu yolu sınıyor. Kasıtlıdır.
- **L4 — bildirim tam bir kez uygulanır** (`notificationsRoute.ts`, `paidAiStore.ts`).
  - `notificationUUID` işareti ile yetki güncellemesi **aynı** SQLite transaction'ında.
    `tx()` yeniden girilebilir; iç çağrı dıştakine katılır.
  - İmza kontrolleri işaretten önce yapılır. Uygulama başarısızsa işaret de yazılmaz;
    Apple'ın tekrar denemesi bildirimi uygular.
  - Kanıt: `scripts/support/notification-crash-worker.ts` yetki yazılmadan hemen önce
    süreci SIGKILL ile öldürür. Ardından gelen tekrar deneme bildirimi uygular.
- **C-L1 — satın almayı yalnızca kendi işlemi cevaplar** (`subscriptionService.ts`).
  - Uçuştaki satın alma `{sku, startedAt}` tutar. Kendi işlem şu koşulları sağlar:
    - aynı ürün;
    - bekleyen ya da `transactionDate ≥ startedAt − 5 dk`.
  - Başka işlemlerin cevabı **bekletilir** (Premium olan tercih edilir). Bekletilen cevap
    yalnızca StoreKit akışı bittikten sonra kullanılır: `requestPurchase` sonuçlanmış
    olmalı, üstüne 1,5 sn geçmeli ve kendi işlem görülmemiş olmalı.
  - Önceki bir satın almanın geç cevabı yok sayılır. "Doğrulanıyor" durumu yalnızca kendi
    işlem için gösterilir.
  - **Native varsayımlar cihazda doğrulanmadı.** Kurulu OpenIAP pod'unun kaynağından
    okundu:
    - `emitPurchaseUpdate`, `return .purchase`'tan önce gelir;
    - `transactionDate` = satın alma tarihi;
    - bekleme ve iptal hata olayıyla gelir.
  - Bilerek kullanılmadı: `appAccountToken` eşleştirmesi (hesap sistemi yok).
  - **Kalan risk (bağımsız inceleme, not):** kendi işlem JS'e `requestPurchase`
    sonuçlandıktan 1,5 sn'den **sonra** ulaşırsa ve o sırada başka bir işlemin cevabı
    bekletiliyorsa, satın alma bekletilen cevapla sonuçlanır. Premium kaybolmaz, çünkü
    kendi işlem yine `_onEntitlementChanged(true)` çalıştırır; yalnızca sonuç ekranı
    yanlış olabilir. Sandbox'ta kontrol edilmeli (`docs/launch-readiness.md`).

Sprint 8.5 bağımsız incelemesinin diğer notları (engelleyici yok):
- **Kaybolan cümle ödülü, Premium bittikten sonra kurtarılamaz.** Ödül yanıtı kaybolur ve
  bir sonraki açılıştan önce abonelik biterse veya iade edilirse, kurtarma çağrısı
  (`POST /api/sentence-analysis/awards`) 402 alır ve o ödül uygulanmaz. "Ağ kaybı ödülü
  kaybettirmez" kuralının dar bir istisnasıdır.
- **Tekrarlanan ödül, yeni bir değerlendirmeyle çelişebilir.** Aynı kart, aynı cümle ve aynı
  `attemptId`, 1 saatlik sonuç önbelleği dolduktan sonra yeniden gönderilirse ödül kimliği
  aynı kalır ve saklı ödül döner. Model ise yeni ve farklı bir karar verebilir. Örnek:
  - İlk değerlendirme FLAWED (0 XP), yenisi PERFECT olursa ekranda "bugünkü puanını zaten
    aldın" görünür ve SRS ilerlemez.
  - Çift ödeme ve yapısal hataya XP **olmaz**.
- **Yarıda kalan Premium dersi, Premium bittikten sonra da tamamlanabilir.** Yeni hak
  yaratmaz.

## 15. LanguageTool değerlendirmesi (Sprint 6.1) ve karar (Sprint 6.2)

**Sorun:** Public `api.languagetool.org` ticari olmayan kullanım içindir; production için
uygun değil. İki yerde kullanılıyor:
1. **Sunucu**, her Premium analizinde (`LT_API_URL` tanımsızsa public API).
2. **İstemci**, sunucuya ulaşılamadığında doğrudan public API'ye
   (`src/services/languageToolService.ts:58`, derlenmiş sabit).

**Ölçüm — kayıtlı yanıtlarla ablasyon, $0, ağ yok:**
`scripts/ai-eval-replay-test.ts`, depo dışında bir kopyada, 88 kayıtlı gerçek yanıtla iki kez
koşturuldu: kayıtlı LT yanıtlarıyla ve LT bulguları boşaltılmış hâlde.

| | Sonuç |
|---|---|
| LT bulgusu olan kayıt | 15 / 88 (GRAMMAR 11, STYLE 2, TYPOS 2) |
| LT çıkarılınca **verdict veya XP'si değişen** kayıt | **0** |
| LT çıkarılınca **gösterilen düzeltmesi değişen** kayıt | 2 (aynı vaka, `d13` "depend **of** the weather", iki gpt-4o-mini koşusu): verdict FLAWED, XP 0 kaldı; LT'nin düzeltmesi yerine düzeltme gösterilmedi (güvenli yön) |
| `gpt-6-luna` kayıtlarında fark | **0** |
| Ölçüm yan etkisi | `d07`'de düzeltme kontrolü kayıtsız bir LT isteği yaptı; nihai sonuç değişmedi ama yol tam ölçülmedi |

**Yorum:** Bu sette LT'nin öğrenme kalitesine ölçülen katkısı tek bir düzeltme metnidir;
hiçbir verdict, XP ya da güvenlik kararı LT'ye bağlı değil. **Sınır:** set küçük (88 kayıt,
49 farklı cümle) ve geliştirme sırasında seçildi; bu bir kanıt, genelleme değil.

**Seçenekler** (fiyatlar doğrulanmadı; hiçbir hizmet satın alınmadı):

| | Kalite | Maliyet | Bakım |
|---|---|---|---|
| **Self-host LT** (açık kaynak sunucu, LGPL) | Bugünkü ile aynı kurallar | Ek sürekli çalışan JVM servisi; tutarı Railway tarifesine bağlı, ölçülmedi | Sürüm güncellemesi, bellek ayarı, ikinci bir servis |
| **Ücretli LT API** | Aynı veya daha fazla kural (premium kurallar) | Plan fiyatı doğrulanmadı | Düşük; lisans ve veri işleme şartları incelenmeli |
| **Local + GPT-6 Luna** (sunucuda `LT_API_URL=''`) | Bu sette fark 0 (luna) | $0 ek | En düşük; ama mimari yön (`CLAUDE.md`: LT katmanı) değişir |

### Karar ve uygulama (Sprint 6.2, 2026-12-03)

Ürün sahibi **Local + GPT-6 Luna**'yı onayladı. LanguageTool varsayılan mimaride kapalı:

| Yol | Önce | Şimdi |
|---|---|---|
| Sunucu, `LT_API_URL` tanımsız | public API | kapalı, istek yok |
| Sunucu, `LT_API_URL` = public API (eski bir deploy değeri) | public API | yok sayılır, istek yok (`resolveLanguageToolUrl`) |
| Sunucu, lisanslı / self-hosted uç nokta | o uç nokta | aynı (kod korundu) |
| İstemci, sunucuya ulaşılamadı / zaman aşımı | cihazdan public API | istek yok (`LT_API_URL = ''`) |
| Düzeltilmiş cümle kontrolü (sunucu) | LT; LT yoksa düzeltme **gizlenir** | yerel `assessCorrection` her zaman; LT yalnızca yapılandırılmışsa ek kontrol |

Kapalı LT **arıza değildir**: log'a `lt_call_failed` yazılmaz, sonuç fallback sayılmaz,
analiz `verified` kalır (N7).

**Kök neden — neden yalnızca kapatmak yetmezdi:** sunucunun düzeltme kapısı LT `null`
dönünce düzeltmeyi gizliyordu. 6.1 koduyla `LT_API_URL=''` ölçüldü: 88 kaydın **19'unda**
doğru düzeltme kayboluyordu (verdict/XP değişmeden). Çözüm: kapı artık istemcideki ile aynı
yerel `assessCorrection`'ı (hedef kelime, dilbilgisi, anlam ve olumsuzluk korunumu, kural
kaynaklı düzeltmelerde tek cümlecik sınırı) sunucuda çalıştırıyor — sunucunun cevabı her
istemci sürümü için tek başına güvenli (N9: olumsuzluğu çeviren bir model düzeltmesi
sunucuda gizleniyor; kapıyı devre dışı bırakan mutasyonda N9 kırmızı).

**Ölçüm — 88 kayıtlı gerçek yanıt, iki gerçek `server.ts` geçişi, $0, dış ağ yok**
(`npm run test:ai`, `R` = varsayılan, `R-LT` = loopback'te lisanslı LT, `C` = karşılaştırma):

| | Sonuç |
|---|---|
| XP, verdict, `verified`, ödül türü, **SRS etkisi** farklı olan kayıt | **0 / 88** |
| Gösterilen düzeltmesi farklı olan kayıt | **2 / 88** — `d13` "depend **of** the weather", iki gpt-4o-mini koşusu. Model düzeltme vermemişti (`correctedSentence: null`); gösterilen düzeltme LT'dendi. Şimdi: FLAWED, 0 XP, tercih sorunu ve güvenli örnek cümle |
| LT kapalıyken **yeni** gösterilen düzeltme | **0** (LT'nin engellediği hiçbir düzeltme açığa çıkmadı) |
| `gpt-6-luna` kayıtlarında fark | **0** |
| Dışarı giden istek (varsayılan sunucu, public URL'li sunucu) | **0** — `external-fetch-guard.cjs` loopback dışı her `fetch`'i reddedip raporluyor; koruyucunun kendisi N0'da kırmızıya düşebildiği gösterildi |

**Kalite kaybı, açıkça:** LT'nin tek ölçülen katkısı, modelin düzeltme vermediği bir
edat hatasında düzeltme metniydi; o metin artık yok. Hiçbir güvenlik kararı LT'ye bağlı
değil. Sınır 6.1 ile aynı: set küçük (88 kayıt, 49 cümle) ve geliştirme sırasında seçildi.
LT'nin trust-gate'i (yerel + LT temiz → AI'nın yapısal hatası öneriye düşürülür) artık
çalışmıyor; bu sette etkisi 0, ama doğru cümlelerde AI'nın aşırı katı yapısal hatası
FLAWED'a yol açabilir (yanlış XP vermez, eksik XP verir — güvenli yön).

**Eski sürümler:** depodaki son sürüm etiketi `v1.1.0` (2026-03-14) LanguageTool
istemci kodundan önce (`src/services/languageToolService.ts` 2026-04-08'de eklendi); o
sürümde cihazdan LT çağrısı yok. Sonrasında dağıtılmış bir build (TestFlight) olup olmadığını
depo göstermiyor — varsa o build'in çevrimdışı yolu public API'yi çağırabilir ve sunucudan
kapatılamaz; App Store Connect geçmişinde kontrol edilmeli. Sunucu, eski istek biçimleri
(`attemptId`'siz) için de LT'ye gitmiyor (R geçişi bu biçimle koşuyor).

## 16. Gizlilik ve onay metinleri — veri akışı denetimi (Sprint 6.1)

| Akış | Ne gider | Nereye | Metin |
|---|---|---|---|
| Premium analiz | cümle, hedef kelime, yerel kontrol özeti, `attemptId` | sunucu → OpenAI (`attemptId` prompt'a girmez) | `privacy.html` § 2.4 ve onay modali: doğru |
| ~~Premium analiz~~ | ~~cümle~~ | ~~sunucu → LanguageTool~~ | **Sprint 6.2: kapatıldı**; metinlerden çıkarıldı |
| ~~Sunucuya ulaşılamazsa~~ | ~~cümle (+ cihaz IP'si)~~ | ~~cihaz → LanguageTool~~ | **Sprint 6.2: kapatıldı**; cümle cihazda kalır. `privacy.html` § 2.4 ve § 5, onay modalı güncellendi |
| Kelime çevirisi | kelime/ifade | sunucu → MyMemory veya (Premium) DeepL | doğru; sunucunun 24 saatlik bellek önbelleği § 2.5'e **eklendi** |
| Abonelik | Apple imzalı işlem, kurulum kimliği | sunucu → App Store Server API | § 2.1: doğru |
| Free cümle kontrolü | hiçbir şey | — | doğru |

**Analiz sonucu önbelleği:**
- **Ne tutuluyor:** sonuç JSON'u (cümleden türetilmiş düzeltme ve açıklama içerebilir) ve
  `sha256(abonelik + gövde)` anahtarı. Cümlenin kendisi anahtar olarak saklanmaz.
- **Ne kadar:** 1 saatten sonra servis edilmez; disk üzerinde en fazla ~70 dakika durur
  (budama 10 dakikada bir). Metindeki "yaklaşık bir saat" bununla uyumlu.
- **Çökmeden kalan `pending` satırlar** sonuç içermez.
- **Kullanıcılar arası yalıtım:** anahtar aboneliği içerir; başka bir abonelik aynı baytları
  gönderse de önbellekten cevap almaz. S61 testi bunu koruyor; mutasyonla doğrulandı.
- **Loglar:** `L` testleri cümle, token, JWS, anahtar ve gizli değerlerin hiçbir logda
  olmadığını doğruluyor.

**Açık kalan:**
- `privacy.html`'deki "Effective Date: March 16, 2025" Sprint 6 değişikliklerinden önceki
  tarih; politika yayına girdiği gün güncellenmeli.
- dictionaryapi.dev için "no personal data" ifadesi cihaz IP'sini saymıyor (Sprint 6
  öncesinden kalma); düzeltme önerilir.

**Onay anahtarı (Sprint 6.2):** onay metni değişti ama `@wordswipe_ai_consent_v1`
**yükseltilmedi**: veri akışı daraldı (alıcılar OpenAI + LanguageTool → yalnızca OpenAI).
Eski onay yeni akışın üst kümesini kapsıyor; herkese yeniden sormak gereksiz sürtünme olur.
Akış genişlerse (ör. lisanslı LT açılırsa) anahtar yükseltilmeli.

## 17. Lansman kontrol listesi (Sprint 8.5 itibarıyla)

İşaretli maddeler **kodda** kapandı (mock + yerel test). Açık maddeler onay veya gerçek
Apple/Railway ortamı ister. Sıralı operatör adımları: `docs/launch-readiness.md`.

- [ ] **M2 — Node sürümü:** kodda `engines` ≥ 22.13.0 (kapandı). Railway'de `NIXPACKS_NODE_VERSION=22` / `RAILPACK_NODE_VERSION=22` ve deploy sonrası `server_started.node` kontrolü — § 9, § 14, `launch-readiness.md` § 2.
      `engines` alanı hâlâ eklenmedi (öneri; `package.json` değişikliği onay ister).
- [x] **M3 — Apple API yükseltmesi:** 60 sn yeniden kullanım + single-flight (Sprint 8.5) — § 14.
- [x] **L4 — bildirim işaretleme ve uygulama tek transaction'da** (Sprint 8.5) — § 14.
- [x] **C-L1 — satın almayı yalnızca kendi işlemi cevaplar** (Sprint 8.5, mock). Native
      varsayımlar **Sandbox'ta doğrulanmalı** — § 14.
- [ ] **Abonelik sahipliği:** imzalı işlem taşınabilir bir belge; 5 cihaz sınırı tek
      önlem. Ölçülen kötüye kullanım olursa App Attest + `deviceVerification` (onay ister) — § 14.
- [ ] **Gerçek Apple Sandbox doğrulaması:** § 13'ün 12 maddesi, TestFlight + Sandbox test
      hesabı. Bu sprintteki simülatör kontrolleri **mock'tur**, Apple doğrulaması değildir.
- [ ] **Railway yapılandırması:** § 9 (volume, `PAID_AI_DB_PATH`, Apple anahtarları, token
      secret, bütçeler). **`LT_API_URL` tanımlanmamalı** (§ 7).
- [ ] **Production doğrulaması:** deploy sonrası `GET /health` commit'i ve
      `GET /api/entitlement/policy` → `paidAiAvailable: true` (değilse uygulama satış
      yapmaz — § 3); ilk gerçek satın alma ve geri yükleme.
- [ ] `privacy.html` "Effective Date" yayın günü güncellenmeli; dictionaryapi.dev IP notu — § 16.
