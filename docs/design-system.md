# WordSwipe tasarım sistemi (Sprint 8 / 8.1)

Bu belge, ekranları birbirine benzer gösteren kuralları toplar. Kaynak kod her zaman
üstündür: token'lar `src/utils/theme.ts`, ortak bileşenler `src/components/` altındadır.
Yeni bir ekran ya da değişiklik bu kurallara uymuyorsa ya kod ya bu belge yanlıştır; ikisi
birlikte güncellenir.

## 1. Görsel dil — "Playful Premium" (UI/UX 2.0)

Yön 2026-12-09'da ürün sahibinin onayıyla değişti: "sakin çalışma masası" → **"Playful
Premium"**. Kişilik: **sıcak, oyunbaz, modern, yetişkin.** Ayrıntılı ekran önerileri, token
v2 tablosu ve ölçülmüş oranlar: `docs/design-proposals/ui-ux-2.0-home-flashcard-quiz.md`.
Bu bölüm yön belgesidir; kod henüz bu yöne geçmedi (geçiş planı öneri belgesinin §9'unda).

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
- Açık modda alçak, mor tonlu gölge; koyu modda gölge yok: derinlik bir üst yüzey tonu + 1 pt
  kenarla verilir. Koyu modda kart ile zemin arası ayırt edilebilir olmalı (flashcard arka yüzü
  bugün 1,11:1).
- Yuvarlak, yumuşak formlar: kart 24, hero/panel 32, buton kapsül.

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

**Sonraki adımda güncellenecek** — §2–§9 bu yönle çelişen yerlerde henüz eski kuralı
anlatıyor; kod geçişiyle birlikte güncellenecek:
- **§2 Renk token'ları:** ölçülmüş tablo eski nötrleri (`#F4F4F8`, `#1A1A2E`, koyu
  `#0D0D1B` / `#18182C`) anlatıyor; kavram aileleri, `surfaceRaised`, kutlama gradyanı ve
  altın tabloda yok. "Ekranlarda yeni hex yazılmaz" kuralı aynen kalır.
- **§3 Tipografi/köşe/gölge:** `display` (40/44) ve `tabular-nums` yok; `h4` 18 → 17,
  `label` 11 → 12 önerisi; köşe ölçeğinde çip 10 yok; "**Mor gölge yok**" kuralı yeni mor
  tonlu gölgeyle çelişiyor.
- **§4 Dokunma, ikon, hareket:** `motion.slow` 300 (öneri 320), `celebrate` token'ı yok;
  haptik maddesi "buton basışında" diyor, yeni tablo anlamlı anlarla sınırlıyor. İkon
  metaforları (Zorlu → `flag`, seri → `fire`) yazılı değil.
- **§5 Ortak bileşenler:** `GoalRing`, `WeekStrip`, `StreakFlame`, `MilestoneSheet` ve
  pastel aile kartı yok; `ActionRow` "ana ekrandaki ikincil girişler" olarak geçiyor.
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

Ölçülmüş oranlar (WCAG, her çift kendi temasında):

| Çift | Açık | Oran | Koyu | Oran |
|---|---|---|---|---|
| text / background | `#1A1A2E` / `#F4F4F8` | 15.55 | `#F0F0F8` / `#0D0D1B` | 16.99 |
| textSecondary / surface | `#525868` / `#FFFFFF` | 7.11 | `#B4B4C6` / `#18182C` | 8.53 |
| textSecondary / background | `#525868` / `#F4F4F8` | 6.48 | `#B4B4C6` / `#0D0D1B` | 9.43 |
| textTertiary / surface | `#62677A` / `#FFFFFF` | 5.61 | `#9A9AB0` / `#18182C` | 6.32 |
| textTertiary / surfaceSecondary | `#62677A` / `#EEEEF5` | 4.86 | `#9A9AB0` / `#23233A` | 5.55 |
| primary / surface | `#5B52F0` / `#FFFFFF` | 5.37 | `#8F89FF` / `#18182C` | 5.96 |
| primary / primaryLight | `#5B52F0` / `#ECEAFF` | 4.55 | `#8F89FF` / `#252250` | 5.05 |
| onPrimary / primaryFill | `#FFFFFF` / `#5B52F0` | 5.37 | `#FFFFFF` / `#5B52F0` | 5.37 |
| correct / correctLight | `#047857` / `#D1FAE5` | 4.84 | `#34D399` / `#0F2A22` | 7.95 |
| incorrect / incorrectLight | `#B42318` / `#FEE2E2` | 5.38 | `#F87171` / `#3A1418` | 5.87 |
| warning / warningLight | `#A15C07` / `#FEF3C7` | 4.66 | `#FBBF24` / `#33260A` | 8.84 |
| info / infoLight | `#1D5FD1` / `#E6EFFD` | 5.02 | `#60A5FA` / `#0F2340` | 6.19 |
| streak / surface | `#C2410C` / `#FFFFFF` | 5.18 | `#FB923C` / `#18182C` | 7.69 |
| xp / surface | `#B45309` / `#FFFFFF` | 5.02 | `#FBBF24` / `#18182C` | 10.43 |

Sprint 8 öncesindeki değerler: `correct`/`correctLight` 2.24, `incorrect`/`incorrectLight`
3.08, `textTertiary`/beyaz 2.54, `warning`/beyaz 2.15, `primary`/beyaz 4.32.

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

Ekranlarda yeni hex yazılmaz. Gerekirse önce token eklenir, oranı ölçülür, bu tablo
güncellenir.

## 3. Tipografi, aralık, köşe, gölge

- **Yazı ailesi.** Inter (lisanslı, uygulamada yüklü). Tek aile; başlık, gövde, etiket ve veri
  aynı ailede. Yeni font onay ister.
- **Ölçek.** `typography` ön ayarları: `h1` 32/38, `h2` 26/32, `h3` 20/26, `h4` 18/24,
  `body`/`bodyBold` 16/23, `caption` 13/18, `small` ve `label` 11/15, `word` 36/42,
  `meaning` 22/28 (boyut / satır yüksekliği, pt). 11 pt alt sınırdır.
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
- **Köşe.** `radius` 8 / 16 / 24 / 32 / full. Kartlar `radius.md`; butonlar kapsül (`full`).
- **Gölge.** Nötr ve alçak (`#1A1A2E`): `sm` 1/3, `md` 2/8, `lg` 6/16 (y-ofset / yarıçap).
  Mor gölge yok.

## 4. Dokunma, ikon, hareket

- **`minTouch` = 44.** Her dokunulabilir öğe en az 44×44 pt'dir. Küçük ikonlarda `hitSlop`
  veya iç boşluk kullanılır.
- **`iconSize`.** 16 / 20 / 24 / 32.
- **`motion`.** fast 150, base 220, slow 300 ms.
  - Hareket yalnızca durumu anlatır: geri bildirim, geçiş, açılma.
  - Öğrenmeyi bekletmez.
  - Sonsuz dekoratif döngü (ör. seri nabzı) yoktur.
- **Reduce Motion.** `useReduceMotion()` (`src/hooks/useReduceMotion.ts`) açıkken dekoratif
  hareket atlanır: giriş kaydırmaları, sallama, parlama, konfeti. Durum değişikliği yine anında
  olur. XP balonu yerinde belirip söner; konfeti hiç çizilmez.
- **Haptik.** Doğru, yanlış ve buton basışında ölçülü haptik. Yanlış cevap animasyonu utandırmaz.

## 5. Ortak bileşenler

| Bileşen | Ne zaman | Erişilebilirlik |
|---|---|---|
| `Button` | Her eylem butonu. Varyantlar: `primary` (düz `primaryFill`), `secondary`, `outline`, `ghost`, `danger`. Boyut: sm 44, md 52, lg 56. | `accessibilityRole="button"`, etiket = başlık, `disabled`/`busy` durumu |
| `ProgressBar` | Günlük hedef, kart/soru ilerlemesi | `progressbar` rolü, `valueText` ile okunur değer ("3 / 10 kelime") |
| `StageBadge` + `STAGE_META` | SRS aşaması nerede görünürse | İkon + metin; "Aşama: Öğreniliyor" |
| `Notice` | Satır içi durum, bilgi, hata, kesinti | Ton ikonu + metin, tek erişilebilir öğe; isteğe bağlı eylem butonu |
| `ActionRow` | Ana ekrandaki ikincil girişler, listeler | `button` rolü; etiket = başlık + sayı + alt başlık |
| `ScreenHeader` | Tab ekranlarında büyük başlık; itilen ekranlarda satır içi başlık + 44 pt geri/kapat. Büyük başlık tek satırdır, büyük yazı boyutunda küçülür, kelime ortasından bölünmez. | Başlık `header` rolünde; geri "Geri", kapat "Kapat" |

Aynı amaçlı öğe her yerde aynı görünür. Bir ekranda farklı bir "kaydet" butonu varsa biri
yanlıştır.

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
