# WordSwipe tasarım sistemi (Sprint 8 / 8.1)

Bu belge, ekranları birbirine benzer gösteren kuralları toplar. Kaynak kod her zaman
üstündür: token'lar `src/utils/theme.ts`, ortak bileşenler `src/components/` altındadır.
Yeni bir ekran ya da değişiklik bu kurallara uymuyorsa ya kod ya bu belge yanlıştır; ikisi
birlikte güncellenir.

## 1. Görsel dil — "Playful Premium" (UI/UX 2.0)

Yön 2026-12-09'da ürün sahibinin onayıyla değişti: "sakin çalışma masası" → **"Playful
Premium"**. Kişilik: **sıcak, oyunbaz, modern, yetişkin.** Ayrıntılı ekran önerileri, token
v2 tablosu ve ölçülmüş oranlar: `docs/design-proposals/ui-ux-2.0-home-flashcard-quiz.md`.
Bu bölüm yön belgesidir. **Token katmanı Faz 1'de (token v2) bu yöne geçti** (§2–§4).
Ekranlar fazlarla geçiyor (öneri belgesinin §9'u). Aileler, ödül renkleri, `display` ve
kutlama gradyanı tanımlı ama henüz hiçbir ekranda kullanılmıyor.

**İlke: "Sakin masa, parlak anlar."**
- Görev ekranları (flashcard, quiz, Cümle Kur girişi) sakin ve native kalır; dikkat kelimede.
- Renk ve hareket iki şeye harcanır: **ilerleme olayları** (doğru cevap, seri, ders tamam,
  günlük hedef tamam, aşama atlama) ve **kavram kimliği** (her özelliğin kendi pastel ailesi).
- Kutlanan şey gerçekten olmuş olmalı. Retry ile gelen doğru, eşik altı sonuç ya da
  "yeniden soru" kutlanmaz (Quiz Policy A ile aynı çizgi).

**Marka ve renk**
- **Mor kimlik korunur.** `primary` `#5B52F0`, marka gradyanı `#4B3FD9 → #6A3FD8`, uygulama
  ikonu ve adı değişmez.
- **Tek marka rengi + kavram aileleri.** Aileler süs değil kimliktir: İris (yeni ders),
  Gök (tekrar), Kayısı (Zorlu), Böğürtlen (Cümle Kur), Deniz yeşili (Kelime Havuzu / Pekişti).
  Ödül renkleri: Bal (puan), Kor (seri). **Altın** yalnızca Premium ve ödül anında, yalnızca
  mor zemin üzerinde ve yalnızca grafik olarak (beyaz zeminde altın metin yok).
- **Doğru yeşili ve yanlış kırmızısı ayrılmıştır;** hiçbir özelliğin kimliği olmaz, Premium
  da ödünç almaz.
- **Daha az beyaz/gri ağırlık.** Nötrler mor tonludur (lavanta zemin, mürdüm metin). Ana
  ekrandaki girişler beyaz satır listesi değil, kendi ailesinin düz pastel kartıdır.
- **Aile sayısı.** Görev ekranında en fazla iki aile + nötrler + doğru/yanlış. Merkez ekranda
  (Ana ekran) her giriş kendi ailesini taşıyabilir, ama yalnızca düz pastel dolgu olarak.
- **Pastel üzerinde beyaz metin yok; pastel üzerinde `textTertiary` yok** (oran 4.5'in altına
  düşüyor). Pastel kartta metin `text` / `textSecondary` / ailenin mürekkep rengidir.

**Gradyan — anlamı olan yerde, ekran başına en fazla bir tane**
- İzinli yüzeyler: Ana ekran hero'su, flashcard ön yüzü, Results hero'su, Premium hero'su,
  **yeni:** günlük hedef tamam / kilometre taşı paneli ("kutlama" gradyanı
  `#5B3FD9 → #8B2F8F`) ve PremiumGate başlık bandı.
- Buton, satır, metin, ilerleme çubuğu, liste ve modal gövdesinde gradyan yok. Cam efekti
  (blur) ve dekoratif parıltı yok. Yeni bir gradyan yeri bu belgeyi değiştirmeyi gerektirir.

**Derinlik ve biçim**
- Açık modda alçak, mor tonlu gölge; koyu modda gölge yok: derinlik bir üst yüzey tonu
  (`surfaceRaised`) + kenarla (`surfaceRaisedBorder`) verilir. Koyu modda kart ile zemin arası
  ayırt edilebilir olmalı. Flashcard arka yüzünde Faz 1'den önce kenar/zemin 1,44:1 ve
  dolgu/zemin 1,11:1 gözlendi; Faz 1'den sonra kenar **3,60:1**, dolgu 1,35:1 (simulator
  ekran görüntüsünden piksel ölçümü).
- Yuvarlak, yumuşak formlar: kart 24, hero/panel 32, buton kapsül. Token'lar var
  (`radius.lg` / `xl`); ekranlardaki kartlar bugün hâlâ `radius.md` (16) kullanıyor, her ekran
  kendi fazında geçer.

**Hareket ve dokunsal geri bildirim birinci sınıftır**
- Hareket durumu anlatır: geri bildirim, geçiş, ilerleme. Öğrenmeyi bekletmez; sonsuz
  dekoratif döngü yok.
- Süreler: fast 150, base 220, slow 320, celebrate 600–900 ms. Yalnızca `transform` ve
  `opacity` canlandırılır (native driver).
- Reduce Motion açıkken dekoratif hareket atlanır, durum değişikliği anında olur.
- Haptik yalnızca anlamlı anlarda: doğru (başarı), yanlış (hata), eşik geçişi ve seri
  (hafif), hedef tamam (başarı).
- Araçlar kurulu olanlardır: RN `Animated`, `expo-haptics`, `expo-linear-gradient`.
  Reanimated kurulu ama `src`'de kullanılmıyor; ilk kullanımı ayrı bir karardır.

**Kutlama sırası: kutla → eyle → (sonra) iste**
- Kutlamanın içinde ya da hemen ardından reklam, satış veya izin isteği olmaz.
- İlk tam öğrenme oturumunda (ders başlangıcı → flashcard → quiz → Results) reklam yok.
  Yanlışları yeniden çalışma tamamen reklamsızdır.
- Günlük dersler bitince ekran kutlar ve **ücretsiz pratiği** öne çıkarır (Tekrar Et, Zorlu
  Kelimeler, Cümle Kur, ekstra pratik); duvar göstermez.

**Premium'un yeri**
- Premium hiçbir zaman Ana ekranın ana öğrenme butonu değildir. Ayrı, sakin bir
  zenginleştirme seçeneğidir; ilk oturumda agresif Premium yönlendirmesi yok.
- Altın ve taç yalnızca Premium yüzeylerinde.

**Metin ve terim**
- Yüzeyde tek kısa cümle; teknik ayrıntı ("ne sayılır, neden") bir dokunuş arkasında.
- Terimler: **Tanıştığın** (gösterilen kelime), **Doğru bildiğin** (en az bir kez ilk denemede
  doğru), aşamalar yalnızca **Öğreniliyor / Tekrarda / Pekişti**. Tek başına "öğrenilen" yok.

**Değişmeyenler**
- Ekran başına bir ana eylem; ikincil eylemler daha sessizdir.
- Durum hiçbir zaman yalnızca renkle anlatılmaz: her zaman ikon ve/veya metin.
- Emoji arayüz glifi değildir; arayüzde Ionicons (ve zaten kullanılan
  MaterialCommunityIcons) kullanılır. Emoji, Inter metnin içinde iOS'ta `?` kutusu olarak
  görünüyordu.
- iOS'a yakın: tab bar 2–5 bölüm, itilen ekranlarda solda 44 pt geri, kenardan geri kaydırma
  hiçbir ekranda engellenmez.
- Açık **ve** koyu mod; Dynamic Type en büyük boyuta kadar; metinde ≥ 4.5:1; 44 pt dokunma
  alanı; her etkileşimli öğede Türkçe VoiceOver etiketi.

**Yapılmayacaklar (çocuksulaşmasın, kalabalıklaşmasın)**
- Maskot, karikatür yüz, zıplayan metin, gökkuşağı gradyanı, ünlem zinciri.
- Rakip uygulamalardan yerleşim, karakter, renk ya da isim kopyası; ilham yalnızca ilke
  düzeyinde.
- Yeni font, yeni animasyon kütüphanesi, yeni bağımlılık (her biri onay kapısında).
- Olmayan olayı kutlamak; sahte sayı ya da sahte ilerleme.

**Faz 1'de güncellendi (token v2):** §2 renk token'ları (mor tonlu nötrler,
`surfaceRaised`, aileler, ödül renkleri, kutlama gradyanı, ölçülmüş oranlar), §3 tipografi,
köşe ve gölge (`display`, `h4` 17/22, `label` 12/16, çip köşesi 10, mor tonlu gölge,
`elevation`), §4 hareket (`slow` 320, `celebrate`, `enter`, `press`).

**Sonraki adımda güncellenecek:** §4–§9 bu yönle çelişen yerlerde henüz eski kuralı
anlatıyor. Kod geçişiyle birlikte güncellenecek:
- **§4 Dokunma, ikon, hareket:** haptik maddesi "buton basışında" diyor, yeni tablo anlamlı
  anlarla sınırlıyor. (İkon metaforları Faz 4'te §4'e yazıldı.)
- **§5 Ortak bileşenler:** `StreakFlame` ve `MilestoneSheet` yok. (`GoalRing`, `WeekStrip`
  ve aile kartı Faz 4'te §5'e eklendi.)
- **§6 SRS aşamaları:** tabloda `Yeni` ve `Zorlu` da aşama olarak listeleniyor (karar:
  yalnızca üç aşama); `mastered` tonu `success` (yeşil) — yeni kuralda yeşil yalnızca doğru
  cevaba ayrılmış, Pekişti deniz yeşili ailesine geçer; `learning` → İris, `reviewing` → Gök.
- **§7 Metin:** "Tanıştığın / Doğru bildiğin" terimleri ve "tek başına öğrenilen yok" kuralı
  yok.
- **§8 Erişilebilirlik:** koyu modun sistemi izlemesi (Sprint A'da `ThemePreference`
  `'system' | 'light' | 'dark'` olarak ekleniyor) yazılı değil; §2'deki "durum çubuğu uygulama
  temasını izler" maddesi bu tercihle birlikte yeniden yazılmalı.

## 2. Renk token'ları

`primary` metin, ikon ve vurgu rengidir. `primaryFill` ise beyaz (`onPrimary`) metnin altındaki
dolgu rengidir. Açık temada ikisi aynıdır; koyu temada ayrılır, çünkü tek bir indigo hem
koyu yüzeyde okunur metin hem beyaz metnin altında okunur dolgu olamaz.

Kural: beyaz metin yalnızca `primaryFill` üzerinde durur. `correct`, `incorrect` ve
`warning` dolgularının üstüne beyaz metin konmaz: koyu temada bunlar açık renktir. Renkli
rozet ve bildirimler için `toneColors(theme, tone)` → `{ fg, bg }` kullanılır. Tonlar:
`neutral`, `primary`, `success`, `warning`, `error`, `info`.

**Token v2 (UI/UX 2.0 Faz 1).** Nötrler mor tonludur (lavanta zemin, mürdüm metin).
Yüzey hiyerarşisi: koyu modda `background` < `surface` (= `card`) < `surfaceRaised` (üç
ayrı ton). Açık modda `surface` ve `surfaceRaised` ikisi de beyazdır; kural olarak
`surfaceRaised`'i gölge (`elevation(theme, 'md')`) ayırır. Faz 1'de açık mod flashcard arka
yüzüne gölge eklenmedi (açık mod birebir aynı kaldı); kenar ve gölge Faz 3'te ele alınır.
- **`surfaceRaised`** öğrenme kartının yüzeyidir (bugün flashcard arka yüzü).
- Açık modda beyazdır ve gölge taşır.
- Koyu modda gölge yoktur (`castsShadow: false`). Bir üst ton ile ≥ 3:1 kenar
  (`surfaceRaisedBorder`) taşır.

Ölçülmüş oranlar (WCAG 2.x, her çift kendi temasında; `npm run test:theme` aynı çiftleri
hesaplar ve eşiği tutturamayan her değişiklikte başarısız olur):

| Çift | Açık | Oran | Koyu | Oran |
|---|---|---|---|---|
| text / background | `#1B1530` / `#F7F5FF` | 16.26 | `#F2F0FA` / `#0F0D1C` | 17.01 |
| textSecondary / surface | `#554D6B` / `#FFFFFF` | 7.89 | `#BDB7D4` / `#1A1730` | 9.00 |
| textSecondary / background | `#554D6B` / `#F7F5FF` | 7.32 | `#BDB7D4` / `#0F0D1C` | 9.95 |
| textSecondary / surfaceRaised | `#554D6B` / `#FFFFFF` | 7.89 | `#BDB7D4` / `#2A2550` | 7.36 |
| textTertiary / surface | `#6B6385` / `#FFFFFF` | 5.60 | `#9C94B3` / `#1A1730` | 6.04 |
| textTertiary / surfaceSecondary | `#6B6385` / `#EFECFA` | 4.81 | `#9C94B3` / `#24203F` | 5.39 |
| textTertiary / surfaceRaised | `#6B6385` / `#FFFFFF` | 5.60 | `#9C94B3` / `#2A2550` | 4.94 |
| primary / surface | `#5B52F0` / `#FFFFFF` | 5.37 | `#9D95FF` / `#1A1730` | 6.76 |
| primary / surfaceRaised | `#5B52F0` / `#FFFFFF` | 5.37 | `#9D95FF` / `#2A2550` | 5.53 |
| primary / primaryLight | `#5B52F0` / `#ECEAFF` | 4.55 | `#9D95FF` / `#252250` | 5.74 |
| onPrimary / primaryFill | `#FFFFFF` / `#5B52F0` | 5.37 | `#FFFFFF` / `#5B52F0` | 5.37 |
| correct / correctLight | `#047857` / `#D1FAE5` | 4.84 | `#34D399` / `#0F2A22` | 7.95 |
| incorrect / incorrectLight | `#B42318` / `#FEE2E2` | 5.38 | `#F87171` / `#3A1418` | 5.87 |
| warning / warningLight | `#A15C07` / `#FEF3C7` | 4.66 | `#FBBF24` / `#33260A` | 8.84 |
| info / infoLight | `#1D5FD1` / `#E6EFFD` | 5.02 | `#60A5FA` / `#0F2340` | 6.19 |
| streak / surface | `#C2410C` / `#FFFFFF` | 5.18 | `#FB923C` / `#1A1730` | 7.67 |
| xp / surface | `#B45309` / `#FFFFFF` | 5.02 | `#FBBF24` / `#1A1730` | 10.40 |

Yüzey ayrımı (grafik; 3:1 eşiği yalnızca kenar için hedeflenir):

| Çift | Açık | Koyu | Not |
|---|---|---|---|
| surfaceRaisedBorder / background | 1.13 | **3.60** | Koyu kartın kenarı; açık modda ayrımı gölge verir |
| surfaceRaisedBorder / surface | 1.22 | 3.26 | |
| surfaceRaised / background | 1.08 | 1.35 | |
| surface / background | 1.08 | 1.10 | Kartlar kenara dayanır (Faz 1 öncesi 1.10 / 1.11) |
| primaryLight / surfaceRaised | 1.18 | 1.04 | Koyu: çip dolgusu kartta gömük okunur; metni 5.74 |
| surfaceSecondary / surfaceRaised | 1.16 | 1.09 | Örnek cümle kutusu: gömük kuyu |
| primaryLight / surface | 1.18 | 1.18 | Plain `GoalRing` izi; Faz 4'te düz halka yalnızca hedef tamamken (kutlama) görünür, boş düz iz çizilmez |

Faz 1 öncesi nötrler gri-maviydi:
- açık: `text` `#1A1A2E`, `background` `#F4F4F8`;
- koyu: `background` `#0D0D1B`, `surface` `#18182C`, `primary` `#8F89FF`.

Sprint 8 öncesindeki değerler: `correct`/`correctLight` 2.24, `incorrect`/`incorrectLight`
3.08, `textTertiary`/beyaz 2.54, `warning`/beyaz 2.15, `primary`/beyaz 4.32.

**Kavram aileleri ve ödül renkleri** (`theme.family`, `theme.reward`). Faz 1'de
tanımlandı; hiçbir ekranda henüz kullanılmıyor, her ekran kendi fazında geçer.
- `fill` pastel kart dolgusudur, `ink` ailenin metin ve ikon rengidir, `line` kenardır.
- Doğru yeşili ve yanlış kırmızısı hiçbir ailede ya da ödülde yeniden kullanılmaz (test F5).

| Aile | Açık fill · ink · line | ink/fill · text/fill · textSecondary/fill | Koyu fill · ink · line | ink/fill · text/fill · textSecondary/fill |
|---|---|---|---|---|
| İris (yeni ders) | `#E9E5FF` `#4B3FD9` `#D4CCFF` | 5.68 · 14.30 · 6.43 | `#2A2455` `#B7B0FF` `#463E8C` | 7.20 · 12.56 · 7.35 |
| Gök (tekrar) | `#DDEBFF` `#1A56BF` `#BFD8FF` | 5.56 · 14.54 · 6.54 | `#132A47` `#8DBBFF` `#24497A` | 7.37 · 12.84 · 7.51 |
| Kayısı (Zorlu) | `#FFE6D1` `#943F09` `#FFD0AA` | 5.88 · 14.62 · 6.58 | `#3A2412` `#FDBA8C` `#6B4220` | 8.73 · 12.92 · 7.56 |
| Böğürtlen (Cümle Kur) | `#FBDDEE` `#A3247A` `#F6C2DF` | 5.40 · 13.94 · 6.27 | `#3A1631` `#F59ACB` `#6A2A5B` | 7.74 · 13.91 · 8.13 |
| Deniz yeşili (Havuz / Pekişti) | `#D3F2EE` `#0B6560` `#A9E6DE` | 5.82 · 14.80 · 6.66 | `#0E302D` `#5EEAD4` `#1D5A54` | 9.60 · 12.59 · 7.36 |
| Bal (puan) | `#FEF3C7` `#92400E` | 6.37 · 15.76 | `#33270B` `#FCD34D` | 10.14 · 12.97 |
| Kor (seri) | `#FFEDD5` `#9A3412` | 6.38 · 15.32 | `#3A1E0E` `#FDBA74` | 9.08 · 13.57 |

Koyu tema yalnızca renkler değildir:
- Durum çubuğu sistem temasını değil uygulama temasını izler (`App.js` `ThemedStatusBar`).
- Her `TextInput` `keyboardAppearance` değerini `state.darkMode`'a göre alır.

Marka yüzeyi (`brand`, `src/utils/theme.ts`). Üstündeki her öğe gradyanın **iki ucunda da**
ölçülür; tabloda zayıf olan uç (`#6A3FD8`) yazılıdır. `tint` = %16 beyaz, uçların üstüne
karıştırılarak ölçüldü.

| Çift | Değer | Oran (min) | Eşik |
|---|---|---|---|
| onBrand / gradyan | `#FFFFFF` | 6.33 | 4.5 metin |
| onBrandSecondary / gradyan | `#E4E1FF` | 4.98 | 4.5 metin |
| onBrand / `tint` çip | `#FFFFFF` | 4.56 | 4.5 metin |
| `xp` ikon / `tint` çip | `#FCD34D` | 3.16 | 3 grafik |
| `streak` ikon / `tint` çip | `#FED7AA` | 3.37 | 3 grafik |
| `gold` çerçeve / gradyan | `#F5C451` | 3.89 | 3 grafik |
| onBrand halka dolgusu / `ringTrackOpacity` izi (%22 beyaz) | `#FFFFFF` | 4.03 | 3 grafik |

`streak` ilk hâliyle `#FDBA74` idi: zeminde 3.76 ama ikonun gerçekten durduğu `tint` çipinde
**2.70**. Ölçüm, öğenin durduğu yüzeyde yapılır.

`gold` yalnızca `GoalRing`'in hedef-tamam çerçevesidir (UI/UX 2.0 Faz 0): grafik, asla metin,
asla beyaz/açık zeminde. Simulator ekran görüntüsünden okunan değer 4.04 (gradyanın o
noktasında); tablo zayıf ucu yazar.

**Kutlama gradyanı** (`brand.celebrationGradient`, `#5B3FD9 → #8B2F8F`). Yalnızca günlük
hedef tamam ve kilometre taşı paneli içindir; Faz 1'de tanımlandı, henüz kullanılmıyor.
Aynı öğeler iki uçta ölçüldü (min):

| Öğe | Oran | Eşik |
|---|---|---|
| onBrand | 6.65 | 4.5 metin |
| onBrandSecondary | 5.23 | 4.5 metin |
| onBrand / tint | 4.75 | 4.5 metin |
| xp / tint | 3.29 | 3 grafik |
| streak / tint | 3.51 | 3 grafik |
| gold | 4.08 | 3 grafik |
| halka dolgusu / iz | 4.19 | 3 grafik |

Ekranlarda yeni hex yazılmaz. Gerekirse önce token eklenir, oranı ölçülür, bu tablo
güncellenir.

## 3. Tipografi, aralık, köşe, gölge

- **Yazı ailesi.** Inter (lisanslı, uygulamada yüklü). Tek aile; başlık, gövde, etiket ve veri
  aynı ailede. Yeni font onay ister.
- **Ölçek.** `typography` ön ayarları (boyut / satır yüksekliği, pt). 11 pt alt sınırdır.
  - Başlıklar: `display` 40/44, `h1` 32/38, `h2` 26/32, `h3` 20/26, `h4` 17/22.
  - Gövde: `body` / `bodyBold` 16/23, `caption` 13/18, `small` 11/15, `label` 12/16
    (büyük harf, aralık 1.2).
  - Öğrenme: `word` 36/42, `meaning` 22/28.
  - Faz 1'de değişenler: `display` eklendi; `h4` 18/24 → 17/22 (iOS headline); `label`
    11/15 → 12/16 (11 pt büyük harf etiket koyu zeminde zayıf kalıyordu).
- **Rakamlar.** `display` büyük sayılar içindir (hedef sayacı, kutlama) ve `tabular-nums`
  taşır. Yerinde değişen her sayı da `fontVariant: ['tabular-nums']` alır, rakamlar kaymasın.
  Faz 1'de tanımlandı, henüz hiçbir ekran `display` kullanmıyor.
- **Satır yüksekliği.** Ön ayarlarda satır yüksekliği var. Bir ön ayarı yayıp yalnızca
  `fontSize`'ı büyütürsen `lineHeight`'ı da büyüt, yoksa glifler kırpılır.
- **Dynamic Type.** RN metni sistem yazı boyutuyla varsayılan olarak ölçekler.
  - Metin taşıyan kaplarda sabit `height` yerine `minHeight` kullanılır.
  - `maxFontSizeMultiplier` (1.2–1.4) dar rozet, çip ve tab etiketlerinde kullanılır.
- **En büyük yazı boyutları (Sprint 8.1).** iPhone SE'de AX5'te ölçülen kırpılma ve
  kelime ortasından bölünmelere göre metin türüne göre kural:

  | Metin türü | Kural |
  |---|---|
  | Chrome: üst bar başlığı, sayaç, footer, açılır başlık, ikincil ghost eylem | `maxFontSizeMultiplier={1.5}` (iOS navigation bar gibi) |
  | Öğrenilen kelime (flashcard, quiz, Sentence Builder hedefi) | 1.3 + `numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}`; sabit `lineHeight` kaldırılır (yoksa küçülen kelimenin etrafında boşluk kalır) |
  | Liste satırındaki tek kelime | tek satır + küçülme; boşluk içeren ifade boşluklardan kırılır |
  | Diyalog / hero başlığı | 2 (paywall başlığı 1.5): başlık gövdeden küçük görünmesin |
  | İçerik: diyalog gövdesi, listeler, yasal metin, quiz ipucu | tam Dynamic Type, sınırsız |

  Yerleşim kuralları:
  - Modallar `ModalScroll` içindedir: sığmayan diyalog kayar, butonları erişilebilir kalır;
    açılışta kaydırma çubuğu bir kez görünür.
  - Flashcard arka yüzü yalnızca taşarsa kayar; quiz gövdesi her soruda başa dönen bir
    `ScrollView`'dur.
  - Sentence Builder: klavye açıkken ekran "Analiz Et"i klavyenin üstünde tutacak kadar,
    bir kare ertelenerek kayar. Sığıyorsa hiçbir şey kımıldamaz.
  - Fabric ölçüm önbelleği: `maxFontSizeMultiplier` değişikliği Fast Refresh ile eski kutu
    boyutunu korur. Doğrulamadan önce uygulamayı kapatıp yeniden aç.
- **Aralık.** `spacing` 4 / 8 / 16 / 24 / 32 / 48.
- **Köşe.** `radius` sm 8, chip 10, md 16, lg 24, xl 32, full. Hedef: çip 10, satır ve cevap
  seçeneği 16, kart 24, hero/panel 32, buton kapsül. Bugün kartlar hâlâ `radius.md`; her
  ekran kendi fazında geçer (Faz 1 köşe değiştirmedi).
- **Gölge (e1 / e2 / e3).** Alçak ve mor tonlu (`#3E2FB8`), yalnızca açık modda.
  - `shadows.sm` 2/8 %6, `md` 8/24 %10, `lg` 16/40 %14 (y-ofset / yarıçap / opaklık).
  - Gölge `elevation(theme, 'sm' | 'md' | 'lg')` ile uygulanır; `shadows` doğrudan yayılmaz.
  - Koyu temada `elevation` gölgesiz stil döner: koyu zeminde renkli parıltı süs gibi okunur
    (ve siyah gölge zaten görünmüyordu). Derinlik `surfaceRaised` + kenarla verilir.
  - Faz 1'de `shadows` token'ları yalnızca modal kartlarında kullanılıyor (Flashcard, Quiz,
    `MonetizationModals`).
  - Faz 2'de `XPPopup` da `elevation(theme, 'md')`'ye geçti; eski sabit kodlu `#1A1A2E`
    gölgesi kalktı, koyu temada gölge yok. Balonun rengi (`#5B52F0`, yıldız `#FDE68A`) hâlâ
    bileşende sabit; ödül ailesine bağlanması ileriki bir fazın işi.
- **`maxFontSizeMultiplier`.** Öneri belgesindeki başlık tavanları (display/h1 1.3, h2–h4
  1.6) Faz 1'de uygulanmadı. Yukarıdaki ölçülmüş tablo (hero/diyalog 2, chrome 1.5) geçerli.
  Tavanlar ekran fazlarında, ölçerek değerlendirilir.

## 4. Dokunma, ikon, hareket

- **`minTouch` = 44.** Her dokunulabilir öğe en az 44×44 pt'dir. Küçük ikonlarda `hitSlop`
  veya iç boşluk kullanılır.
- **`iconSize`.** 16 / 20 / 24 / 32.
- **`motion`.** fast 150, base 220, slow 320, celebrate 600 ms (çok adımlı gerçek ilerleme
  olayı 900'e kadar).
  - `motion.enter` giriş eğrisidir: `Easing.bezier(...motion.enter)` = (0.2, 0.8, 0.2, 1).
  - `motion.press` basılan kontrolün `Animated.spring` ayarıdır (stiffness 220, damping 18).
  - Faz 1'de `slow` 300 → 320 oldu; `GoalRing` segment dolumu bunu kullanır (Faz 4'te Ana
    ekrana bağlandı; dolum yığın geçişi bittikten sonra başlar, §5 Ana ekran).
  - Hareket yalnızca durumu anlatır: geri bildirim, geçiş, açılma.
  - Öğrenmeyi bekletmez.
  - Sonsuz dekoratif döngü (ör. seri nabzı) yoktur.
- **Reduce Motion.** `useReduceMotion()` (`src/hooks/useReduceMotion.ts`) açıkken dekoratif
  hareket atlanır: giriş kaydırmaları, sallama, parlama, konfeti. Durum değişikliği yine anında
  olur. XP balonu yerinde belirip söner; konfeti hiç çizilmez.
- **Haptik.** Doğru, yanlış ve buton basışında ölçülü haptik. Yanlış cevap animasyonu utandırmaz.
  Ana ekranda tek haptik: günlük hedefin gerçekten tamamlandığı kutlama (`hapticSuccess`).
- **İkon metaforları (Faz 4).** Zorlu kelimeler `flag-outline` (eski `barbell-outline`
  spor salonu okunuyordu); seri MCI `fire` 18 (Quiz'deki ile aynı); Tekrar `refresh`.

## 5. Ortak bileşenler

| Bileşen | Ne zaman | Erişilebilirlik |
|---|---|---|
| `Button` | Her eylem butonu. Varyantlar: `primary` (düz `primaryFill`), `secondary`, `outline`, `ghost`, `danger`. Boyut: sm 44, md 52, lg 56. | `accessibilityRole="button"`, etiket = başlık, `disabled`/`busy` durumu |
| `ProgressBar` | Kart/soru ilerlemesi (Ana ekran günlük hedefi Faz 4'te `GoalRing`'e geçti) | `progressbar` rolü, `valueText` ile okunur değer ("3 / 10 kelime") |
| `StageBadge` + `STAGE_META` | SRS aşaması nerede görünürse | İkon + metin; "Aşama: Öğreniliyor" |
| `Notice` | Satır içi durum, bilgi, hata, kesinti | Ton ikonu + metin, tek erişilebilir öğe; isteğe bağlı eylem butonu |
| `ActionRow` | Listeler; Ana ekranda yalnızca sakin Premium satırı (pratik girişleri Faz 4'te aile kartı) | `button` rolü; etiket = başlık + sayı + alt başlık |
| `ScreenHeader` | Tab ekranlarında büyük başlık; itilen ekranlarda satır içi başlık + 44 pt geri/kapat. Büyük başlık tek satırdır, büyük yazı boyutunda küçülür, kelime ortasından bölünmez. | Başlık `header` rolünde; geri "Geri", kapat "Kapat" |
| `GoalRing` (Faz 0, Faz 4'te bağlı) | Ana ekran günlük hedefi | Tek `progressbar` öğe, etiket "Günlük ders hedefi", değer `goalRingModel().accessibilityValue` (gerçek sayı, hedef üstü dahil) |
| `WeekStrip` (Faz 4) | Ana ekran hero'su, son 7 gün | Tek `text` öğe: "Son 7 gün. …" özeti; günler tek tek okunmaz |
| Aile kartı (`HomeScreen` içinde `PracticeCard`, Faz 4) | Ana ekran pratik ızgarası | Etkinse `button`, etiket = başlık + sayı + alt başlık; boş/kilitliyse etkileşimsiz `text` |

Aynı amaçlı öğe her yerde aynı görünür. Bir ekranda farklı bir "kaydet" butonu varsa biri
yanlıştır.

### Quiz (UI/UX 2.0 Faz 2)

Ne gösterilir, ne duyurulur, hangi haptik çalar: `src/utils/quizFeedback.ts`. Kural değil,
sunum kararıdır. Puan ve seri kuralı `src/utils/quizScoring.ts`'te kalır (Policy A).

- **Soru kartı.** Iris ailesi, iki temada da (`family.iris.fill` / `line`).
  - Sıra: yön etiketi ("EN → TR", `iris.ink`), kelime, kısa talimat ("Türkçesi hangisi?" /
    "İngilizcesi hangisi?").
  - Tam cümle ("Bu kelimenin Türkçe anlamı nedir?") yalnızca VoiceOver etiketindedir.
  - Koyu temada `surfaceRaised` yerine Iris seçildi: soru ile şıklar iki ayrı sınıf olarak
    okunur.
- **Şıklar.** Kısa içerikte başparmak bölgesinde, alttadır. Yanlış cevaptan sonra şıklar
  parmağın altında kımıldamaz; ipucunun yeri buna göre seçilir (`hintFitsAbove`):
  - Kart ile şıklar arasındaki ölçülen boşluğa sığıyorsa şıkların üstündedir.
  - Sığmıyorsa (büyük yazı, küçük ekran) şıkların altındadır ve boşluk yüksekliğini korur.
  - Ölçüldü: önceden AX5'te 286 pt'lik ipucu şıkları 307 pt aşağı itiyordu; şimdi varsayılan
    boyut, XXXL ve AX5'te kayma 0.
  - Uzun içerik ve büyük yazı boyutunda gövde kayar; her soruda başa döner.
  - A–D rozeti her durumda görünür. Doğru/yanlışta rozet, durum rengiyle halkalı bir
    `surface` diskidir; durum yalnızca renkle anlatılmaz (✓ / ✕ ikonu da var).
- **Sayaçlar.** İki ayrı hap: `correctLight` + ✓ ve `incorrectLight` + ✕. Rakamlar
  `tabular-nums`.
- **Yeniden soru.** Kartın üstünde iki çip: "Yeniden soru" (`info`) ve "Puan yok"
  (`surfaceSecondary`). Açıklama VoiceOver ipucundadır.
- **Seri.** 3 ve üstünde kartta Kor hapı (`reward.ember`). 3 / 5 / 10'da tek bir nabız
  (1 → 1,15 → 1), sonsuz döngü yok. Nabız gerçek seriyi kutlar, XP'den bağımsızdır: günün
  puanı alınmış bir kelimede de seri ilerler (Policy A) ve nabız atabilir.
- **"+N puan" balonu.** Yalnızca o dokunuşta gerçekten kazanılan puanda görünür.
  - Retry, yeniden soru ve günün ikinci ödemesi balon göstermez.
  - Dokunulan şıkkın sağ ucuna demirlenir: `show(amount, anchor)`.
  - Çapa, şıkkın `onLayout` çerçevesidir; balon aynı kaydırma içeriğinde çizildiği için
    kaydırma ofseti gerekmez.
  - Ölçüm yoksa eski ortalanmış konuma düşer.
  - Süre: 150 giriş + 300 bekleme + 200 çıkış. Bu, soru geçişi olan 700 ms'den kısadır;
    soru değişince `hide()` de çağrılır, balon yeni soruya taşınmaz.
  - Erişilebilirlik ağacının dışındadır.
- **Geri bildirim.** Karar alanları ayrıdır (`correctAnswerFeedback`): `shownXp`,
  `rewardFlash`, `streakMilestone`, `haptic`, `announcement`.
  - Her doğru cevapta ✓ küçük bir yayla belirir.
  - "+N puan" balonu, puan duyurusu ve %10 yeşil parlama yalnızca o dokunuşta gerçekten
    kazanılan XP ile gelir. Retry, yeniden soru ve günün puanı alınmış kelime bunları almaz.
  - Yanlışta 6 pt sallama olur.
  - Her cevapta tek haptik çalar: XP ya da seri eşiği varsa `success`, yalnızca onaylanan
    doğruda `light`.
  - Duyuruyu ekran yapar, balon yapmaz:
    - kazanılan puanda "Doğru, N puan";
    - diğer doğru cevaplarda "Doğru";
    - yanlışta "Yanlış. Doğru cevabı seçmeye devam et."
  - Reduce Motion'da sallama, nabız ve yükselme olmaz; balon yerinde belirip söner.
- **700 ms geçiş.** Cevap dokunuşta kaydedilir (`answered: true`). Gecikmeli adım, yani
  sonraki soru ya da Sonuçlar, yalnızca ekranı ilerletir (`createAnswerAdvance`).
  - Çıkış diyaloğu açıkken durur. Diyaloğu açan aynı dokunuşta durdurulur; bir effect'e
    bırakılsaydı açılış karesinde adım hâlâ gezinebilirdi.
  - İptalde tam 700 ms ile yeniden kurulur.
  - Onaylanan çıkışta ve unmount'ta düşer.
  - Son soruda çıkılan ders, devam edildiğinde mevcut sözleşmeyle Sonuçlar'a geçer.

### Flashcard (UI/UX 2.0 Faz 3)

Sunum kararlarıdır; öğrenme kuralı, XP, SRS, Premium, günlük hedef ve reklam davranışı
değişmedi. Vurgu kuralı `src/utils/exampleHighlight.ts`'te, eşik ve karar kilidi
`src/utils/flashcardGesture.ts`'te; ikisi de `react-native` import etmez ve
`npm run test:quiz` H/I bölümlerinde test edilir.

- **Ön yüz.** `BrandSurface` (mor marka) aynen. Kelime tek satırda küçülür; boşluk içeren
  ifadeler (phrase) en çok iki satıra iner.
- **Arka yüz.** `surfaceRaised` + kenar (Faz 1) korunur. Marka bandı **yok**; marka Iris
  yapısıyla taşınır:
  - Kaynak kelime satırı **her yazı boyutunda görünür** (eski `fontScale <= 1.4` gizlemesi
    kaldırıldı). Renk `exampleWell(theme).ink`; yanında aynı kuyunun dolgu/kenarıyla tür
    çipi.
  - Örnek kutusu `exampleWell(theme)`: açıkta `family.iris.fill`, koyuda `background` (kart
    yüzeyinden içe gömülü bir kuyu), iki temada `family.iris.line` 1 pt kenar.
  - Ölçülen kontrast (test:theme C bölümü): kuyu dolgusu/kart açık 1,23 · koyu 1,35;
    kenar/kart açık 1,51 · koyu 1,57. Bunlar **dekoratif ayrım** için tasarım eşiğidir
    (≥ 1,2 dolgu, ≥ 1,5 kenar), WCAG 1.4.11 eşiği değildir: kutu etkileşimli değil ve
    içeriği metinle taşınır. Metin kuyu üstünde `text` açık 14,30 · koyu 17,01;
    `textSecondary` açık 6,43 · koyu 9,95; hedef kelime mürekkebi kuyu üstünde açık 5,68 / koyu 9,75;
    kaynak kelime kart yüzeyinde açık 6,97 / koyu 7,21.
  - Çevirme ipucu akışın içinde (üstte), kaydırılabilir arka yüzde içerikle birlikte kayar.
- **Hedef kelime vurgusu.** Örnek cümlede hedef kelime `Inter_800ExtraBold` + `iris.ink`
  ile iç içe `<Text>` olarak işaretlenir; cümle her zaman segmentlerden birebir yeniden
  kurulur.
  - Önce tam kelime (büyük/küçük harf duyarsız, noktalama ve tire güvenli, çok kelimeli
    ifadeler boşluk esnek).
  - Tam eşleşme yoksa yalnızca **düzenli** çekimler ve yalnızca POS'a göre: isim -s/-es/-ies;
    fiil ayrıca -ed/-d/-ied/-ing/e düşmesi/ünsüz ikilemesi. Tek heceli CVC fiil yalnızca
    ikilenmiş biçimi alır ("hop" → "hopped", "hoping" değil).
  - Sıfat, zarf, phrase ve POS'suz kelime: yalnızca tam eşleşme. Eşleşme yoksa düz cümle —
    yanlış vurgu, vurgusuzluktan kötüdür.
- **Kararlar.** Sola = Biliyorum, sağa = Öğren; butonlar da aynı sırada.
  - Eşik ve bırakma davranışı değişmedi (`SWIPE_THRESHOLD`). Karar hapı kaydırmanın **arka**
    köşesinde durur (sola kaydırmada sağ üst): ön köşede eşik anında ekrandan çıkıyordu
    (simulator video karesiyle ölçüldü). Eşik geçilince **bir** hafif
    haptik; eşik çizgisinde titreme yeniden titreştirmez, `threshold − 8` altına dönüp
    yeniden geçmek titreştirir.
  - Her kart tek karar alır: butonlar, kaydırma bırakışı, VoiceOver eylemleri, "Teste geç"
    ve ilk "Biliyorum" modalı aynı karar kilidini talep eder; kilit kart değişince ve ekran
    yeniden odaklanınca serbest kalır.
  - Yatay hâkim sürükleme kartı alır; kaydırılamayan arka yüzde dikey sürükleme de kartta
    kalır, böylece dikey sürükleme kartı çevirmez.
- **Erken çıkış.** Alt "Bitir ve Teste Geç" kaldırıldı. Başlıktaki "Atla" → "Teste geç"
  (aynı `handleFinish`, 44 pt hedef, `primary`; zemine karşı açık 4,98 · koyu 7,47).
  Test yalnızca görülen kartları sorar (ürün kararı 2026-12-13, `FINISH_CARDS`); görülmeyen
  kelimeler yeni kalır ve sonraki derslere gider. VoiceOver ipucu: "Şimdiye kadar gördüğün
  kartlarla teste geçer. Kalan kelimeler sonraki derslere kalır." (bkz. öneri §3.6).
- **Destenin sonu.** Ek çip veya bekleme yok; son karttan sonra doğrudan teste geçilir.
  Sahte sayaç gösterilmez.
- **VoiceOver.** Kart öğesinde özel eylemler: "Biliyorum", "Öğren", "Kartı çevir" / "Kartı
  geri çevir". Butonlar ve etiketleri aynen kalır.
- **Büyük yazı.** Kart yüksekliği ölçülen alana göre `MIN`/`MAX` arasında sıkıştırılır;
  ipucu satırının yeri soluklaşınca da korunur (kart kaymaz). Biliyorum/Öğren AX5'te yan
  yana sığar (ölçüldü), alt alta düzen eklenmedi.
- **Reduce Motion.** Kart dönmesi, etiket büyümesi ve dinle butonu sekmesi kapanır; geri
  yaylanma 150 ms düz geçişe iner.

### Ana ekran (UI/UX 2.0 Faz 4)

Sunum ve geri bildirim kararlarıdır; öğrenme motoru, reklam, Premium ve kalıcı veri şeması
değişmedi. Veri modelleri `react-native` import etmez ve `npm run test:srs` GR/WS/GF/HP
bölümlerinde test edilir: `src/utils/goalRing.ts`, `src/utils/weekStrip.ts`,
`src/utils/goalFeedback.ts`, `freeLessonsDone` (`src/utils/dailyAllowance.ts`).

- **Sıra:** hero (durum) → kutlama paneli (yalnızca o an) → "Bugünün planı" (eylem) →
  "Pratik" ızgarası → Premium satırı. Premium hiçbir zaman öğrenme eyleminin üstünde değil.
- **Hero.** `BrandSurface` gradyanı; kutlama sırasında düz `surface` (açıkta e1, koyuda
  kenar), böylece ekranda tek gradyan kalır. Arka plan katmanı değişir, kap değişmez (aksi
  `GoalRing`'i yeniden mount edip dolumu siliyordu).
- **`GoalRing`.** `completed = dailyLessonsCompleted` (kırpılmamış), `target =
  dailyGoal().target`. En çok 4 segment çizilir; tamamlanma gerçek hedefe göre. Hedef
  üstü "+N ders" çipi (VoiceOver'dan gizli; halkanın değeri söyler). `/{hedef}` yalnızca
  geçerli hedefte.
- **Geri bildirim kuralı.** Quiz yalnızca aktif dersin bitişini işaretler
  (`markLessonFinished`); ana ekran odaklanınca işareti bir kez tüketir ve yalnızca o
  bitiş için halkayı doldurur, yalnızca hedefi geçtiyse kutlar. Son gösterilen hedef
  modül belleğinde (oturum içi) tutulur; yeniden mount, sekme değişimi, yedekten dönüş,
  gün ve Premium değişimi yeni durumu animasyonsuz gösterir. Kalıcı alan yok
  (`goalCelebratedDay`, `studyDays` eklenmedi).
- **Zamanlama (`homeGoalStep`, saf; testler GF5–GF8).** Ana ekran yığın fade'i başlarken
  odaklanır; halka dolumu, panel girişi, `hapticSuccess` ve VoiceOver duyurusu ("Bugünkü
  hedefin tamam") `transitionEnd`'i bekler (simulator'da ölçülen fade sonu ~0,56 s; olay
  gelmezse 1,2 s yedek). Haptik ve duyuru bir kez, yalnızca panel görünür olunca; fade
  bitmeden çıkılırsa hiç çalmaz. Bir sonraki dönüşün tabanı her zaman gerçek sayıdır, yani
  erken çıkış sonraki gerçek hedef geçişini gizlemez. Gün değişince ekrandaki kutlama
  kapanır. Reduce Motion: beklenecek hareket yok; halka dolu, panel yerinde, haptik hemen.
- **`WeekStrip`.** Bugün + önceki 6 gün; yalnızca `streak` + `lastStudyDate`. Durumlar:
  yapıldı (dolu disk + `checkmark` 16), bugün (2 pt halka, kalın etiket), bilinmiyor (6 pt
  nokta). "Yapılmadı" durumu yok. Etiketler 1,3 sınırlı. Hero'da `onBrand` tonları; düz
  hero'da disk `reward.ember.ink`.
- **Plan kartı.** Nötr yüzey, köşe 24. `homePrimary` ve CTA'lar aynen; ikincil "Derse
  Başla · N yeni kelime"; bonus satırı yalnızca politika izin verirse; Premium'da ders
  büyüklüğü, free'de kilit satırı. "Bugünkü derslerin tamam" yalnızca `freeLessonsDone`
  (haklar bitti ve duraklatılmış ders yok).
- **Pratik ızgarası.** Aile kartı: aile `fill` + `line` kenar, ikon karosu `line` üstünde
  `ink` ikon, rozet yüzey üstünde `ink`; köşe 24, en az 112 pt; basınca 0,97 ölçek (Reduce
  Motion: opaklık 0,7). Etkisiz kart nötr yüzey, gri ikon, etkileşimsiz. Gök = Tekrar Et,
  Kayısı = Zorlu, Böğürtlen = Cümle Kur, Deniz yeşili = Kelime Havuzu. Tek sütun:
  `fontScale ≥ 1,35`, genişlik < 350 pt veya tek kart (yeni kullanıcıda yalnızca Cümle Kur,
  tam genişlik).
- **Kutlama paneli.** `celebrationGradient`, "Bugünkü hedefin tamam", bugünkü ilk denemede
  doğru sayısı, içinde öğrenme CTA'sı (beyaz buton, indigo yazı 6,97:1, test:theme H2) ve
  plan kartı gizli olduğu için onun ikincil "Derse Başla · N yeni kelime" bağlantısı (beyaz,
  test:theme B1). `motion.celebrate` ile bir kez yükselir. Reklam, Premium, izin istemi yok.
- **Premium satırı.** Sakin `ActionRow` (`sparkles`), yalnızca `lessonLocked &&
  premiumPromptsAllowed` ve kutlama yokken.
- **Dynamic Type.** Başlık 1,5 · plan metni 1,6 · CTA 2 · çipler 1,4 · şerit etiketleri 1,3
  çarpanla sınırlı; `fontScale ≥ 1,35`'te hero sıkışık (halka 56 pt, solda). AX5'te
  birincil buton ilk ekranda (5 durumda ölçüldü). Kart başlıkları sınırsız.
- **Kontrast (`test:theme` H1–H6).** Metin ve grafik çiftleri ayrı ölçülür. Açık modda aile
  kartı kenarı zemine 1,29–1,42 (dekoratif, 1,5 tasarım eşiğinin altında; kartlar metin ve
  ikonla tanınır, WCAG 1.4.11 kapsamında değil).

## 6. SRS aşamaları — uygulamanın kimlik öğesi

Aşama `masteryOf`'tan türetilir, saklanmaz (`docs/learning-engine.md` §3). Görünür adları
ve anlamları `STAGE_META`'dadır:

| Aşama | Etiket | Ton | Ne demek |
|---|---|---|---|
| `new` | Yeni | neutral | Kartta görüldü, testte henüz cevaplanmadı |
| `learning` | Öğreniliyor | primary | Çalışılıyor; tekrarlar birkaç gün arayla |
| `reviewing` | Tekrarda | info | Tekrarlar en az bir hafta arayla |
| `mastered` | Pekişti | success | Aralığı üç haftayı aşan, aralıklı en az üç doğru ve en az bir aktif kanıt (TR→EN ya da doğrulanmış cümle) |
| `difficult` | Zorlu | warning | Testte yanlış cevaplandı; üç ayrı günde art arda ilk denemede doğruyla çıkar |

Dürüstlük kuralları:
- Yüzde yok, "kalıcı öğrendin" yok, akıcılık ya da CEFR iddiası yok.
- TR→EN çoktan seçmeli soru serbest hatırlama ya da konuşma kanıtı değildir.
- XP İngilizce seviyesi değildir.

## 7. Metin

- Türkçe, kısa, dürüst, cesaretlendirici; hiçbir zaman utandırmaz.
- Hitap her yerde "sen"dir: arayüz, uyarılar, bildirimler.
- XP kullanıcıya "puan" olarak gösterilir.
- Terimler:
  - **Tekrar** yalnızca SRS tekrarıdır ("Tekrara Başla", "Tekrarda").
  - Aynı içeriği yeniden çalışmak **Yeniden …**: "Yeniden Dene", "Yeniden soru",
    "Yanlışlarını Yeniden Çalış", "Dersi Yeniden Çalış".
  - Zorlanılan kelimeler her yerde **Zorlu**: "Zorlu Kelimeler", "Zorlu kelimeleri çalış".
- "Sınırsız" denmez:
  - Premium'un ders vaadi "günde istediğin kadar ders"tir.
  - AI analizinin sunucu kotası vardır.
- Sahte sayı, sahte grafik, örnek istatistik, sahte indirim, eski fiyat ya da aciliyet yok.
- Free yerel kontrol hiçbir zaman "doğru" ya da ustalık gibi okunmaz.
- Premium demosu her yerde "Örnek" olarak işaretlidir.

## 8. Erişilebilirlik kontrol listesi

- Her dokunulabilir öğede rol + Türkçe etiket, gerekiyorsa durum (selected, disabled, busy,
  checked).
- Ekran ve bölüm başlıkları `header` rolünde.
- Dekoratif ikonlar erişilebilirlik ağacının dışında:
  - Gizlemek için `accessibilityElementsHidden` (iOS) ile `importantForAccessibility="no-hide-descendants"` (Android) birlikte kullanılır.
  - `accessible={false}` yetmez. Ölçüldü (Sprint 8): ikon fontunun glifi ağaçta ayrı bir `StaticText` olarak kaldı ("󱇐").
- İçinde ikon olan dokunulabilir satırların açık bir `accessibilityLabel`'ı olur (başlık, alt başlık). Etiketsiz bir touchable, çocuklarını ikon glifleri dahil okur.
- Modallarda `accessibilityViewIsModal` ve etiketli, 44 pt'lik kapatma düğmesi.
- Klavye: giriş alanı ve gönder düğmesi, iPhone SE'de (375×667) klavye açıkken görünür kalır;
  varsayılan ve en büyük yazı boyutunda ölçüldü.
- Güvenli alan: tab bar, alt güvenli alan payını kullanır. Ana ekran çubuğu olmayan
  cihazda boş 20 pt kalmaz.
  - **Bugünkü durum (Sprint 8.5'te belgelendi, değiştirilmedi):** ekranlar RN
    `SafeAreaView` kullanıyor (13 dosya; baseline'dan kalma). Alt payı yalnızca
    `react-native-safe-area-context` ile iki yer okuyor: `TabNavigator` (tab bar) ve
    `ModalScroll`.
  - Sonuç: tab bar'sız ekranlarda (paywall, Results …) kaydırma içeriği ana ekran
    çubuğunun **üstünde** biter ve son öğenin altında fazladan boşluk kalabilir.
  - Önerilen düzeltme uygulama geneli bir düzen değişikliğidir. Tek ekranlık yama
    **yapılmaz**: her ekran `useSafeAreaInsets` ile alt payı içerik dolgusu olarak alır.
    Kullanıcı onayıyla ayrı bir görev; sıra: tab bar'sız ekranlar, sonra modallar.
- Klavye açıkken hedef kelime (Sprint 8.5): en büyük yazı boyutunda klavye kaydırması
  Cümle Kur'un hedef kelimesini görünümden çıkarırsa, klavye açık kaldıkça listenin üstünde
  tek satır "Hedef kelime: …" durur. Bu satır `typography.caption` kullanır ve
  `maxFontSizeMultiplier` 1,5'tir. Varsayılan boyutta kayma olmadığından görünmez.
- Doğrulama yolu:
  - simülatörde erişilebilirlik ağacı (Mobile MCP),
  - küçük ve büyük iPhone,
  - en büyük yazı boyutu (`content_size extra-extra-extra-large`),
  - koyu tema.
- VoiceOver'ın kendisi simülatörde test edilmez. Bunu yapmadan "VoiceOver doğrulandı" denmez.

## 9. Doğrulama

Ekran görüntüleri simülatörden alınır, tarayıcıdan değil. Önce/sonra karşılaştırması aynı
cihaz, aynı fixture ve aynı yazı boyutuyla yapılır. Koddan okunan bulgu statik çıkarımdır ve
cihaz gözleminden ayrı raporlanır. Impeccable bu depoda yalnızca metin olarak kurulu;
`impeccable detect` native kaynakta çalıştırılmaz, çünkü boş sonucu "temiz" gibi okunur.

Token'lar `npm run test:theme` (`scripts/theme-test.ts`, CI'da "Theme token tests") ile
doğrulanır. Test §2'deki her metin ve grafik çiftinin oranını hesaplar. Ayrıca şunları
denetler: mor tonlu nötrler, koyu yüzey sırası, doğru/yanlış renklerinin ailelerde
kullanılmaması, tip ölçeği, hareket ve gölge ölçekleri. Faz 2'den beri Quiz çiftlerini de
denetler (Q bölümü). Bunlar Iris kart üstündeki metin, Kor seri hapı, doğru/yanlış
satırları ile rozet halkası, "Puan yok" çipi ve "Yeniden soru" çipidir. Görsel sonuç bu
testle değil, simulator ekran görüntüsüyle kanıtlanır.
