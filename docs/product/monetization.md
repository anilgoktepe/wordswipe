# WordSwipe — İş Modeli ve Monetizasyon Kuralları

**Durum:** Karar verildi. Ürün sahibi 2026-12-01'de onayladı, Sprint 6'da uygulandı.
**Kapsam:** Free / Premium ayrımı, ücretli AI erişimi, kota, XP politikası, fiyat ve pazarlama dili.
**Teknik karşılığı:** `docs/subscription-architecture.md`.

Bu belge bir **karar kaydıdır**. Davranışı değiştirmek, önce bu belgeyi değiştirmeyi gerektirir.

---

## 1. Temel ilke

**Gelirle desteklenmeyen ücretli API çağrısı yok.**

Ücretli bir sağlayıcıya (OpenAI, DeepL) yapılan her çağrının arkasında sunucunun kendisinin
doğruladığı bir App Store aboneliği bulunur. İstemcinin söyledikleri (`isPremium`, kullanıcı
ID'si, çıplak transaction ID) tek başına hiçbir şey kanıtlamaz.

## 2. Free

| Özellik | Maliyet |
|---|---|
| Flashcard, Quiz, SRS | Cihazda, ücretsiz |
| Sentence Builder **yerel** kontrolü | Cihazda, ücretsiz |
| Hazır AI analiz örnekleri ("Örnek analiz") | Uygulamaya gömülü statik veri, çağrı yok |
| Kelime ekleme çevirisi | Sunucu üzerinden MyMemory (ücretsiz servis) |

- Free kullanıcı **hiçbir koşulda** ücretli OpenAI veya DeepL çağrısı üretmez.
- İstemci, Free kullanıcı için ayrıntılı analiz uç noktasını hiç çağırmaz.
- Sunucu, token taşımayan her isteği modelden **önce** reddeder (401).

## 3. Premium

Premium, Free'deki her şeyi içerir. Ek olarak:

- **Yapay zekâ destekli ayrıntılı cümle analizi:** dilbilgisi, anlam ve doğallık; Türkçe
  açıklamalar; güvenli düzeltmeler.
- **Reklamsız deneyim.**
- **Kontrollü günlük AI kotası:** varsayılan **50 ayrıntılı analiz/gün**
  (`src/config/premiumPolicy.ts` → `PREMIUM_DAILY_AI_ANALYSES_DEFAULT`).
  - Sunucudan değiştirilebilir (`PREMIUM_DAILY_AI_ANALYSES`).
  - Paywall bu sayıyı sunucudan (`GET /api/entitlement/policy`) alır; alamazsa sayı
    göstermez (Sprint 6.1).
  - **Nihai ticari limit değildir**; maliyet ölçüldükçe gözden geçirilir.
  - Kota abonelik başınadır, cihaz başına değil.
- Premium çeviri, sunucuda DeepL anahtarı tanımlıysa DeepL kullanır.
  - Ayrı bir günlük kotası vardır (varsayılan 200).
  - Anahtar yoksa Premium çeviri de MyMemory'ye gider.

Uygulama içinde model adı (GPT, Luna vb.) pazarlanmaz: model değişebilir, fayda değişmez.

## 4. Geçersiz kılınan eski politikalar

- **Free günlük AI hakkı** (`FREE_DAILY_AI_ANALYSES`, ödüllü reklamla ek AI hakkı) kaldırıldı.
- **Sınırsız Premium AI** hiçbir zaman sunulmaz.
  - "Sınırsız" kelimesi AI için kullanılmaz.
  - Kota her zaman "adil kullanım" olarak anlatılır.

Ödüllü reklamla **+5 ders** hakkı (AI değil) değişmedi.

## 5. Mevcut fayda olarak pazarlanamayacaklar

AI Conversation, Roleplay, hata defteri, kişisel AI alıştırmaları ve Voice AI **planlanan**
özelliklerdir. Paywall'da, mağaza metninde veya ekran görüntülerinde mevcut fayda gibi
gösterilmez.

## 6. XP politikası (değişmedi)

| Sonuç | XP | SRS |
|---|---|---|
| Doğrulanmış PERFECT | +10 | ilerler |
| Doğrulanmış ACCEPTABLE | +5 | ilerler |
| Doğrulanmış FLAWED / REJECTED | 0 | tekrar öne çekilir |
| Doğrulanmamış (yerel kontrol, fallback) | 0 | değişmez |

Kaynak: `src/utils/sentenceReward.ts`.

**Sonuç:** Free kullanıcı Sentence Builder'dan XP kazanmaz, çünkü doğrulanmış bir AI
değerlendirmesi almaz. Bu, eski Free AI hakkı bittiğinde de geçerli olan davranışın
aynısıdır. Bilinçli bir karardır; ilerde değişecekse bu tablo değişmelidir.

## 7. Fiyat ve paywall dili

- Fiyat **yalnızca StoreKit'ten** gelir (yerelleştirilmiş fiyat).
  - Uygulamada sabit veya yedek fiyat yoktur.
  - Fiyat yüklenemezse satın alma düğmesi kapalı kalır.
- Uydurma indirim, geri sayım, sahte kıtlık ve "sınırsız AI" iddiası yoktur.
- Paywall'da bulunması zorunlu olanlar:
  - otomatik yenileme açıklaması,
  - dönem süresi,
  - geri yükleme,
  - aboneliği yönetme,
  - Gizlilik Politikası,
  - Kullanım Koşulları (Apple Standart EULA).
- Çalışmayan bir hukuki bağlantı "hazır" gibi gösterilmez.

## 8. Veri ve analitik

- Analitik SDK'sı veya ücretli analitik servisi **yok**.
  - Olay planı: `docs/product/analytics-event-plan.md`.
  - Plan yalnızca belgedir, uygulanmadı.
- Kullanıcı cümleleri, transaction verisi, token'lar ve App Store imzalı belgeler analitiğe veya
  loglara **hiçbir zaman** yazılmaz.
- İlk AI analizinden önce açık onay alınır (App Review 5.1.2(i)).

## 9. Bu kararın değişmesi

Şunlar ürün sahibinin onayını ister:
- kota varsayılanı,
- Free / Premium sınırı,
- XP tablosu,
- pazarlanan fayda listesi.

Değişiklik, kodla aynı PR'da bu belgeye ve `CLAUDE.md`'deki özet bölümüne yansıtılır.
