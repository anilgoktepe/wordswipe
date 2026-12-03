# WordSwipe — Analitik Olay Planı (Sprint 6B)

**Durum:** Yalnızca plan. **Hiçbir olay gönderilmiyor**, analitik SDK'sı veya servis yok.
Uygulamaya alınması ayrı bir karar ve onay gerektirir:
- yeni bağımlılık veya servis,
- gizlilik metninin güncellenmesi,
- App Store gizlilik etiketinin güncellenmesi.

Amaç, dönüşüm hunisini ölçmeye karar verildiğinde neyin, hangi alanlarla ve hangi sınırlarla
ölçüleceğini önceden sabitlemektir.

---

## 1. Kesin yasaklar

Hiçbir olayda, hiçbir biçimde yer almaz:

- Kullanıcının yazdığı cümle veya onun bir parçası, düzeltilmiş cümle, AI açıklaması
- App Store transaction ID'leri, `originalTransactionId`, imzalı JWS, makbuz
- Oturum token'ı, `installId`, cihaz kimliği, reklam kimliği (IDFA)
- E-posta, ad, IP adresi, kesin konum
- Fiyat ve para birimi (StoreKit'te zaten var; analitikte gereksiz)

Bu liste `docs/product/monetization.md` § 8 ile aynı kuraldır.

## 2. Olaylar

Bütün alanlar sabit kümeden seçilen değerlerdir. Serbest metin alanı yoktur.

| Olay | Ne zaman | Alanlar |
|---|---|---|
| `paywall_viewed` | Premium ekranı açıldı | `source`: `sentence_builder_upsell`, `settings`, `home`, `quota_full`, `expired` |
| `purchase_started` | Satın al düğmesine basıldı | `plan`: `monthly`, `yearly` |
| `purchase_result` | StoreKit + sunucu doğrulaması bitti | `plan`; `result`: `verified`, `cancelled`, `pending`, `failed`, `not_verified_yet` |
| `restore_result` | Geri yükleme bitti | `result`: `restored`, `none_active`, `unavailable` |
| `ai_consent` | Onay modalı yanıtlandı | `accepted`: `true`, `false` |
| `ai_demo_viewed` | Free kullanıcı "Örnek analiz"i gördü | — |
| `ai_analysis_outcome` | Premium ayrıntılı analiz bitti | `outcome`: `served`, `fallback`, `quota_exhausted`, `expired`, `unavailable` |
| `premium_state_changed` | Sunucu doğrulaması Premium durumunu değiştirdi | `to`: `premium`, `free`; `reason`: sunucunun `reason` kümesi |

## 3. Bu olaylarla cevaplanacak sorular

- **Paywall dönüşümü:** `purchase_result{verified}` / `paywall_viewed`, kaynağa göre kırılımlı.
- **Satın alma kaybı:** `cancelled`, `pending` ve `not_verified_yet` oranları.
  - `not_verified_yet`'in yüksek olması sunucu veya Apple sorununa işaret eder.
- **Demo etkisi:** `ai_demo_viewed` sonrası `paywall_viewed{sentence_builder_upsell}`.
- **Kota baskısı:** `ai_analysis_outcome{quota_exhausted}` sıklığı. 50/gün kotasının
  gözden geçirilmesine girdi olur.
- **Onay reddi:** `ai_consent{false}` oranı.

## 4. Uygulama seçenekleri (karar bekliyor)

1. **Yalnızca cihaz içi sayaçlar.** Hiçbir şey cihazdan çıkmaz, gizlilik etiketi değişmez.
   Ürün sahibi yalnızca kendi cihazında görür; dönüşüm ölçmeye yetmez.
2. **Kendi backend'ine toplu sayaç gönderimi.** Kimliksiz, günlük toplu sayılar. Yeni bir uç
   nokta ve gizlilik metni değişikliği gerektirir; ücretsizdir.
3. **Üçüncü taraf analitik SDK'sı.** Yeni bağımlılık, olası ücret ve gizlilik etiketi
   değişikliği getirir. Bu sprintte **yasak**.

Sprint 6'da hiçbiri uygulanmadı.
