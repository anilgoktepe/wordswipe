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

---

## 5. Öğrenme metrikleri (Sprint 7) — yalnızca tanım

**Durum:** Tanım. Hiçbir şey toplanmıyor ve gönderilmiyor. § 1 yasakları ve § 4 seçenekleri
aynen geçerli. Motorun kuralları: `docs/learning-engine.md`.

**Ek yasak:** Kelimenin metni ve kelime id'si hiçbir olayda yer almaz. Custom kelimeler
kullanıcının kendi yazdığı metindir, yani kişisel veri olabilir. Yalnızca kova değerleri
kullanılır.

### Olaylar

| Olay | Ne zaman | Alanlar (sabit küme) |
|---|---|---|
| `review_answered` | Quiz sorusu sonuçlandı | `direction`: `en_tr`, `tr_en`; `scheduled`: `due`, `practice`, `new`; `interval_bucket`: `0`, `1`, `3`, `4_7`, `8_21`, `22_plus`; `result`: `first_correct`, `retry_correct`, `first_wrong`; `reask`: `true`, `false` |
| `session_finished` | Quiz oturumu bitti ya da kapatıldı | `source`: `lesson`, `review`, `difficult`, `my_words`; `size_bucket`: `1_5`, `6_10`, `11_20`; `completed`: `true`, `false` |
| `sentence_reward` | SB kartı sonuçlandı | `kind`: `decideSentenceReward` kümesi (`verified-perfect` … `unverified`) |
| `mastery_changed` | Türetilmiş aşama değişti (cihaz içinde hesaplanır) | `from`, `to`: `new`, `learning`, `reviewing`, `difficult`, `mastered` |

### Metrikler ve cevapladıkları soru

| Metrik | Tanım | Soru |
|---|---|---|
| **Tekrar başarısı** | `first_correct / (first_correct + first_wrong)`; yalnızca `scheduled = due`, `interval_bucket` kırılımlı | Takvim doğru aralıkları mı seçiyor? Kovada çok yüksek oran aralığın kısa, çok düşük oran uzun olduğunu gösterir |
| **Lapse oranı** | `interval_bucket ≥ 3` ve `first_wrong` / aynı kovadaki due cevaplar | Uzun aralıklı kelimeler ne sıklıkla unutuluyor? |
| **Yön farkı** | Tekrar başarısının `en_tr` − `tr_en` farkı | Aktif tanıma pasif tanımanın ne kadar gerisinde? |
| **Retry bağımlılığı** | `retry_correct / tüm sonuçlanan sorular` | Kullanıcı ilk denemede mi biliyor, yoksa eleyerek mi buluyor? |
| **Oturum içi tekrar başarısı** | `reask = true` ve ilk denemede doğru / tüm `reask` | Hata sonrası kısa vadeli düzelme |
| **Birikmiş due** | Oturum başında due ve ≥ 1 gün gecikmiş sayısı (kova) | Takvim kullanıcıyı boğuyor mu? |
| **Zor kelimeden çıkış** | `difficult → *` geçişlerinin 7 ve 14 gün içindeki oranı | Zor kelimeler toparlanıyor mu? |
| **Mastery kazanımı ve kaybı** | `→ mastered` ve `mastered →` geçişleri | Ustalık kalıcı mı, yoksa geri mi alınıyor? |
| **Doğrulanmış kullanım** | `sentence_reward` `verified-*` dağılımı; `unverified` ayrı | Cümle kurma başarısı. `unverified` kullanıcı hatası değildir, altyapı göstergesidir |
| **Oturum tamamlama** | `completed = true` oranı, `source` kırılımlı | Oturumlar fazla mı uzun? |

### Yorum kuralları

- **Test ve simülasyon kanıt değildir.** `scripts/` altındaki süitlerin ve Sprint 7
  ölçümlerinin hiçbiri insan öğrenmesi sonucu değildir; bu metriklerin yerine geçmez.
- **Hedef değerler sabitlenmedi.** Tekrar başarısı için literatürde yaygın hedef ~%85–90'dır
  (FSRS varsayılanı 0,9). Ancak çoktan seçmelide %25 şans payı vardır. Gerçek veri olmadan bu
  hedefe göre ayar yapılmaz.
- **Retry yorumu.** Retry ile doğru bir öğrenme anıdır, bağımsız hatırlama değildir. İlk
  denemeyle aynı ağırlıkta raporlanmaz.

## 6. Sprint 8.5 — ürün kuralları (yalnızca tanım)

Durum yine **yalnızca plan**: olay gönderilmiyor, SDK yok, yeni bağımlılık yok. §1'deki
yasaklar aynen geçerli; özellikle cümle metni, `attemptId`, `awardId` ve kelime **metni**
hiçbir olaya girmez (kelime metni, kullanıcının neyi çalıştığını cümle olmadan da açığa
çıkarır; gerekirse yalnızca seviye kovası).

| Olay | Ne zaman | Alanlar (sabit küme) |
|---|---|---|
| `study_activity` | Günün ilk etkinliği yazıldı (`UPDATE_STREAK` gerçekten değişti) | `source`: `quiz`, `sentence_free_local`, `sentence_premium`, `sentence_copy`; `streak_bucket`: `1`, `2_6`, `7_29`, `30_plus` |
| `sentence_award` | Sunucu ödülü uygulandı (`APPLY_SENTENCE_AWARD` ilk kez) | `verdict_xp`: `0`, `5`, `10`; `granted`: `0`, `5`, `10`; `evidence`: `true`, `false`; `via`: `response`, `recovery` |
| `sentence_example_copy` | Kopya reddedildi | `where`: `local`, `server` |
| `sentence_award_recovery` | Kurtarma isteği bitti | `result`: `found`, `none`, `failed`; `asked_bucket`: `1`, `2_5`, `6_20` |
| `lesson_resumed` | Yarıda kalan ders açıldı | `kind`: `free_base`, `free_bonus`, `premium`; `stage`: `cards`, `quiz`; `day`: `same`, `later` |
| `lesson_abandoned` | Ders kaydı yeni bir dersle değişmeden kaldı ve 7 gün geçti (cihaz içinde hesaplanır) | `kind`; `stage` |
| `reminder_offer` | Results'taki tek seferlik hatırlatıcı teklifi cevaplandı | `answer`: `accepted`, `declined`; `permission`: `granted`, `denied`, `unavailable` |
| `reminder_setting_changed` | Ayarlar'da hatırlatıcı açıldı/kapandı veya saat değişti | `enabled`: `true`, `false`; `hour`: `REMINDER_HOURS` içinden bir değer; `permission`: `granted`, `denied`, `unavailable` |
| `reminder_opened` | Kullanıcı hatırlatıcı bildirimine dokunarak uygulamayı açtı | `kind`: `review`, `study`; `due_bucket`: `0`, `1_5`, `6_20`, `21_plus` |
| `purchase_answered_by` | Paywall satın alması sonuçlandı (C-L1 Sandbox ölçümü) | `by`: `own`, `held_after_flow_end`; `result`: `verified`, `not_premium`, `pending`, `cancelled`, `error` |

### Bu olaylarla cevaplanacak sorular

- **Etkinlik ile XP ayrımı işliyor mu?** `study_activity` `sentence_free_local` payı: Free
  kullanıcılar cümle kurarak gün tutuyor mu?
- **Kelime başına günlük sınır pratiği engelliyor mu?** `sentence_award` `granted = 0` ve
  `evidence = true` oranı yüksekse kullanıcılar sınırdan sonra da pratik yapıyor demektir;
  sınırdan sonra cümle kurmayı bırakıyorlarsa bu oran düşer. Karşılaştırma için gerçek veri
  gerekir; hedef değer sabitlenmedi.
- **Kopya ne kadar sık?** `sentence_example_copy` / tüm gönderimler. Yüksekse örnek cümlenin
  gösterilme biçimi tartışılır (UI kararı; bu sprintte değişmedi).
- **Kurtarma gerekli mi?** `sentence_award` `via = recovery` oranı, ağ kopmasıyla kaybolan
  yanıtların gerçek sıklığını gösterir.
- **Devam etme işe yarıyor mu?** `lesson_resumed` / (`lesson_resumed` + `lesson_abandoned`).
- **Hatırlatıcı istenmiyor mu, izin mi engelliyor?** `reminder_offer` içinde
  `accepted` + `denied` payı, iOS izninin teklifi boşa çıkardığı durumdur. Bildirim
  **teslimi** bu olaylarla ölçülmez. `reminder_opened` yalnızca dokunulan bildirimi sayar.
- **C-L1 varsayımı gerçek StoreKit'te tutuyor mu?** `purchase_answered_by` içinde
  `held_after_flow_end` hiç görülmemeli ya da çok seyrek olmalı. Görülürse kendi işlem,
  akış bittikten 1,5 sn sonra da gelmemiş demektir (`docs/subscription-architecture.md`
  §14). Ürün kimliği ve işlem kimliği olaya girmez.

### Yorum kuralları (ek)

- `streak_bucket` bir çalışma serisidir (gün); test içi "üst üste doğru" serisi ile
  karıştırılmaz ve bu planda hiç ölçülmez.
- Gerçek kullanıcı verisi olmadan elde tutma (retention), dönüşüm veya gelir etkisi iddia
  edilmez.

---

## 7. WordSwipe Global — olay sözleşmesi (Phase 1, 2026-12-15)

**Durum:** yalnızca sözleşme. SDK yok, hiçbir olay gönderilmiyor. Bağlama Phase 6'nın işidir;
o zaman tek bir `track(name, props)` fonksiyonu bu tabloya göre yazılır ve sağlayıcı onun
arkasına konur. § 1'deki yasaklar aynen geçerlidir; ek olarak **kullanıcının kelimeleri,
anlamları, örnek cümleleri ve hiçbir serbest metin** olaya girmez — kelime içeriği yerine
yalnızca sayılar ve kaynak türü (`general` / `mine`) gönderilir.

Ortak alanlar (her olayda): `app_version`, `ui_lang`, `platform`, `is_premium` (bool).
Kimlik yok; cihaz / reklam kimliği yok.

| Olay | Ne zaman | Alanlar |
|---|---|---|
| `first_open` | Uygulamanın ilk açılışı (kurulum başına bir kez) | — |
| `onboarding_completed` | Seviye seçilip Home'a geçildi | `level` |
| `session_started` | Dört özellikten biri açıldı | `feature` (`flashcard` \| `quiz` \| `word_match`), `source` (`general` \| `mine`) |
| `session_completed` | O oturum sonuna ulaştı (yarıda bırakma sayılmaz) | `feature`, `source`, `duration_s` (tamsayı, üstten 3600 ile kırpılır) |
| `flashcard_started` | Kart destesi açıldı | `source`, `card_count` |
| `flashcard_completed` | Özet ekranı göründü | `source`, `cards_seen`, `marked_known`, `next` (`quiz` \| `more` \| `home` \| `none`) |
| `quiz_started` | Quiz'in ilk sorusu göründü | `source` (`home` \| `cards` \| `mine` \| `redo`), `question_count` |
| `quiz_completed` | Sonuç ekranı göründü | `source`, `question_count`, `first_try_correct` |
| `word_match_started` | Bir tur başladı | `source`, `pairs` |
| `word_match_completed` | Tur tamamlandı (kayıt bir kez yazıldığı anda) | `source`, `pairs`, `mistakes`, `perfect` (bool) |
| `custom_word_added` | Kelimelerim'e kelime eklendi | `has_example` (bool), `meaning_lang` |
| `premium_viewed` | Premium ekranı açıldı | `entry` (`home` \| `settings` \| `other`) |
| `purchase_completed` | Sunucu doğrulaması başarılı | `plan` (`monthly` \| `yearly`) — fiyat, para birimi, transaction id **yok** |
| `ad_impression` | Bir reklam gösterildi (`RECORD_AD_SHOWN` ile aynı an) | `format` (`banner` \| `interstitial` \| `rewarded`) |

**Kurallar**

- `*_completed` olayı, ilgili kaydın yazıldığı **aynı** işleyiciden ve **bir kez** gönderilir
  (Word Match: `recordRound` id koruması; Quiz: `SET_SESSION_RESULTS`). Yeniden render,
  çift dokunuş veya geri dönüş ikinci olay üretmez.
- Kart oturumu "öğrenme" olayı değildir: `flashcard_completed` XP veya öğrenilmiş kelime
  anlamı taşımaz (§ 5'teki öğrenme metrikleri Quiz cevaplarından hesaplanır).
- Phase 6 soruları: D1 / D7 / D30 retention, ilk oturumda başarıya ulaşma süresi
  (`first_open` → ilk `session_completed`), özellik başına tekrar kullanım, Premium dönüşümü,
  ülke bazlı performans (ülke sağlayıcı tarafında, istemci göndermez).
- **İlk oturum başarı süresi hedefi:** henüz ölçülemez (SDK yok). Phase 6'da ilk ölçümle
  belirlenir; Phase 1 bir değer iddia etmez.
