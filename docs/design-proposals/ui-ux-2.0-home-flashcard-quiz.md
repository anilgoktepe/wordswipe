# WordSwipe UI/UX 2.0 — Ana ekran, Flashcard, Quiz

**Durum:** öneri, kod yok. Wireframe'lerdeki semboller yer tutucudur; arayüzde emoji yok, ikonlar Ionicons / MaterialCommunityIcons.
**Tarih:** 2026-12-09. **Yön:** `docs/design-system.md` §1
("Playful Premium"). **Kapsam:** Ana ekran, Flashcard, Quiz + ortak token'lar, `GoalRing`,
`WeekStrip`. Results, Cümle Kur ve Premium bu belgede yok.

## 0. Kanıt türleri ve sınırlar

- **[Gözlem]** — simulator ekran görüntüsünde görüldü:
  `.s8-local/qa-2026-12-08/screens/` (açık, koyu, XXL). Bu belge için şu dosyalara
  bakıldı: `10-home-first`, `32-home-after-lesson`, `71-dark-home`, `86-a11y-xxl-home`,
  `16-flashcard-front`, `73-dark-flashcard-back`, `21-quiz-correct`, `22-quiz-streak-bonus`,
  `23-quiz-wrong`, `74-dark-quiz-question`, `89-a11y-xxl-quiz-resumed`. **[Rapor]**
  etiketi, `RAPOR.md`'de olup bu belge için yeniden açılmayan görüntüleri gösterir.
- **[Statik]** — koddan çıkarım. Satır numaraları `feat/sprint-a-product-trust` @ `a18ff02`
  içindir. Sprint A aynı anda `src/` üzerinde çalıştığı için satırlar kayabilir; uygulamadan
  önce yeniden bakılmalı. Bu belge yazılırken `AppContext.tsx` ve `theme.ts` çalışma
  kopyasında commit'lenmemiş Sprint A değişiklikleri vardı; `AppContext` satır numaraları
  `a18ff02`'ye göredir.
- Kontrast oranları hex değerlerinden WCAG 2.x formülüyle **hesaplandı**, cihazda
  ölçülmedi. Haptik simulator'da hissedilmez. FPS ya da bellek ölçümü yok; performans
  notları statik çıkarımdır.
- Impeccable bu depoda yalnızca metin olarak kurulu. Launcher çalışmadı ("Launcher
  unavailable" yolu izlendi); `PRODUCT.md`/`DESIGN.md` yok ve yazılmadı. Web'e özgü
  tavsiyeler RN'ye çevrildi (`StyleSheet`, birimsiz pt, hover/blur/aria yok).

## 1. Özet — önerilen yedi değişiklik

| # | Öneri | Ekran | Efor | Onay |
|---|---|---|---|---|
| 1 | Hero'da ilerleme çubuğu yerine `GoalRing` (günlük ders halkası) ve `WeekStrip`; uzun "ne sayılır" notu "Nasıl sayılır?" bağlantısının arkasına | Ana ekran | M | metin |
| 2 | Ana eylem hero'dan ayrılan beyaz bir "Bugünün planı" kartında; Premium hiçbir zaman ana buton değil | Ana ekran | S | — (Sprint A kuralı) |
| 3 | Beyaz satır listesi yerine 2×2 pastel aile kartları (Tekrar/Gök, Zorlu/Kayısı, Cümle Kur/Böğürtlen, Havuz/Deniz yeşili) | Ana ekran | M | — |
| 4 | Günlük dersler bitince bir kerelik kutlama paneli + ücretsiz pratik öne çıkar; sakin Premium satırı en altta, ilk gün gizli | Ana ekran | M | durum alanı |
| 5 | Koyu modda flashcard arka yüzü `surfaceRaised` + 3,6:1 kenar (bugün 1,11:1); örnek cümlede hedef kelime vurgulu | Flashcard | S | — |
| 6 | Ekranın en ağır öğesi "Bitir ve Teste Geç" yerine kart olur; "Atla" ile aynı işi yaptığı için ikisi tek, sessiz bir "Teste geç"e iner | Flashcard | S | davranış + metin |
| 7 | Quiz'de "+N puan" dokunulan şıktan yükselir, harf rozeti hata/doğru durumunda kaybolmaz, şıklar başparmak bölgesine iner, seri hapı Kor ailesinde | Quiz | S | — |

Yeni font, maskot, animasyon kütüphanesi ya da bağımlılık yok. Kurulu olanlar
kullanılıyor: `expo-linear-gradient` (~58.0.4, `BrandSurface`'te kullanımda),
`@expo/vector-icons`, `expo-haptics`, RN `Animated`. `react-native-reanimated` 4.7.1 kurulu
ama `src/` içinde hiç import edilmiyor [Statik]; bu öneriler ona ihtiyaç duymuyor.
`react-native-svg` **kurulu değil**: halka View'larla tanımlandı (§6).

---

## 2. Ana ekran

### 2.1 Bugünkü durum

> **Faz 4 düzeltmesi (2026-12-13).** Bu alt bölümdeki satır numaraları ve iki madde Sprint A
> öncesi koda aitti; `origin/main` `ff21167`'de (Faz 4'ün başladığı yer) doğrulandı ve
> tutmuyordu. Doğru hâli:
> - Hero `HomeScreen.tsx:380-446`: "Günlük hedef" başlığı `:429`, `ProgressBar` `:439`,
>   kalıcı not "Bitirdiğin her ders sayılır…" `:443`.
> - "Premium ile Devam Et" Sprint A'da kalktı; birincil eylem her zaman bir öğrenme eylemi
>   (`homePrimary`, `src/utils/dailyAllowance.ts`). Zorlu ikonu `barbell-outline` `:360`
>   (birincil) ve `:609` (satır).
> - Ödüllü metin butonu `:494-497`, kilit satırı `:567`, `ActionRow` 64 pt
>   (`ActionRow.tsx:76`).
> - Hedef `dailyGoal(state)` (`:141`): **bitirilen ders sayısı**
>   (`dailyLessonsCompleted`, `FINISH_LESSON`), free 2 / Premium 1, `done` hedefe kırpılı.
>   Aşağıdaki "`dailyProgress` yalnızca ilk denemede doğruyla artar" maddesi Sprint A
>   öncesine aittir.
> Faz 4 sonrası Ana ekran: §2.7.

- Hero: `BrandSurface` gradyanı; selam, seviye, seri/puan çipleri, "Günlük hedef" çubuğu ve
  tek cümlelik açıklama (`HomeScreen.tsx:398-468`; not `:462-466`).
- Ana eylem hero'nun hemen altında: üstte gri alt başlık, altında `Button lg`
  (`:484-495`). Ders kilitliyken başlık **"Premium ile Devam Et"**, ikon `star`
  (`:368-373`, `:379-382`). Sprint A bunu kaldırıyor.
- Ödüllü reklam metin butonu (`:498-508`), kilit satırı "Ders: 5 kelime · 8–20 kelimelik
  dersler Premium'da" (`:553-563`).
- İkincil girişler `ActionRow`: beyaz yüzey, ince kenar, 64 pt (`ActionRow.tsx:48`, `:76`).
  Zorlu'nun ikonu `barbell-outline` (`HomeScreen.tsx:605`).
- Hedef `dailyProgress / effectiveLessonSize` (`:153-157`), tamam `progressPct >= 100`
  (`:323`). `dailyProgress` yalnızca ilk denemede doğruyla artar.

### 2.2 Sorunlar

| Sorun | Kanıt |
|---|---|
| Hedef tamamlanınca kutlama yok, yalnızca bir tik ve "Bugünkü hedef tamam" | [Gözlem] `32-home-after-lesson`, `71-dark-home` |
| Ana buton (`#5B52F0`) hero gradyanıyla aynı tonda ve hemen altında; ikisi tek bir mor kütle gibi okunuyor | [Gözlem] `10`, `32` |
| Beyaz/gri ağırlık: dört beyaz satır eşit ağırlıkta, "ayar listesi" hissi; `secondary`/`accent` token'ları tanımlı ama hiç kullanılmıyor | [Gözlem] `32`; [Statik] `theme.ts:17-18` |
| Seri ikonu (`Ionicons flame`, 16 pt, `#FED7AA`) mor zeminde su damlası gibi görünüyor | [Gözlem] `32`, `71` |
| Zorlu ikonu halter: "spor salonu" gibi okunuyor | [Gözlem] `32` |
| XXL'de hero bütün ekranı kaplıyor; "Bugünkü / hedef / tamam" kelime kelime alt alta, ana eylem ekran dışında | [Gözlem] `86-a11y-xxl-home` |
| Uzun teknik açıklama hero'da sürekli görünüyor ("Testte ilk denemede doğru bildiğin kelimeler sayılır.") | [Gözlem] `10`, `32` |
| Hedef iki ayrı şeyi karıştırıyor: ders bitti mi, kaç kelime ilk denemede doğru. Yanlışı olan kullanıcı dersi bitirse de halka kapanmaz → kutlama hiç gelmez | [Statik] `:153-157`, `:323` |
| İlk açılışta sayfanın alt %35'i boş | [Gözlem] `10-home-first` |

### 2.3 Öneri — yerleşim (açık mod, iPhone 15, varsayılan yazı boyutu)

```
┌──────────────────────────────────────────────┐
│ ╔══════════════ BrandSurface ═════════════╗  │  hero: radius 32, padding 20
│ ║ İyi akşamlar                    ╭────╮  ║  │  h2 26/32 onBrand
│ ║ Başlangıç (A1–A2)               │1/2 │  ║  │  caption onBrandSecondary
│ ║                                 │ders│  ║  │  GoalRing 72 pt, stroke 8
│ ║ [fire 3 gün seri]  [★ 84 puan]    ╰────╯  ║  │  tint çipleri (MCI fire / star)
│ ║ ───────────────────────────────────────  ║  │
│ ║  Pt  Sa  Ça  Pe  Cu  Ct  Pz              ║  │  WeekStrip, 7 × 32 pt
│ ║  ●   ●   ○   ●   ●   ●   ◎               ║  │  ● yapıldı ◎ bugün ○ boş/bilinmiyor
│ ║                    Nasıl sayılır?  ⓘ     ║  │  44 pt bağlantı → sheet
│ ╚══════════════════════════════════════════╝  │
│                                              │  24 pt boşluk
│ ┌──────── Bugünün planı (surface) ────────┐  │  kart: radius 24, e1 gölge
│ │ DERS 2 / 2 · 5 YENİ KELİME              │  │  label 12/16 textSecondary
│ │ ┌──────────────────────────────────────┐│  │
│ │ │ ▶  Derse Başla                       ││  │  Button lg 56, primaryFill
│ │ └──────────────────────────────────────┘│  │
│ │  ▷ +5 bonus kelime · Reklamlı           │  │  ghost satır, 44 pt (yalnız ücretsiz)
│ └──────────────────────────────────────────┘  │
│                                              │
│ Pratik                                        │  h4 17/22, header rolü
│ ┌─────────────────┐ ┌─────────────────┐       │  kart: radius 24, minHeight 112
│ │ (↻) Gök          │ │ (⚑) Kayısı   (2)│       │  ikon karosu 40 pt, radius 12
│ │ Tekrar Et        │ │ Zorlu Kelimeler │       │  h4 17/22 text
│ │ 4 kelime hazır   │ │ phone, develop  │       │  caption 13/18 textSecondary
│ └─────────────────┘ └─────────────────┘       │
│ ┌─────────────────┐ ┌─────────────────┐       │
│ │ (✎) Böğürtlen    │ │ (▤) Deniz yeşili│       │
│ │ Cümle Kur        │ │ Kelime Havuzu   │       │
│ │ 14 kelimeyle     │ │ Aşamalara göre  │       │
│ └─────────────────┘ └─────────────────┘       │
│                                              │
│ ┌──── Premium (surface, sakin, ilk gün yok) ──┐│
│ │ (✦) Daha uzun dersler, AI cümle analizi  › ││  ActionRow, nötr ton
│ └──────────────────────────────────────────────┘│
└──────────────────────────────────────────────┘
```

Durumlar:

| Durum | Hero | Plan kartı | Not |
|---|---|---|---|
| Yeni kullanıcı (`isNewUser`) | Halka 0/2, çip ve WeekStrip yerine tek cümle karşılama (bugünkü metin, `:426-428`) | "Derse Başla · 5 yeni kelime" | Pratik ızgarasında yalnızca Cümle Kur (kilitli alt başlıkla); Premium satırı yok |
| Ders 1 bitti | Halka 1/2 (bir segment dolu) | "Ders 2 / 2" | — |
| Günlük dersler bitti (ücretsiz) | Halka kapalı + altın çerçeve + tik | Plan kartı yerine **kutlama paneli** (§2.4); ana buton Tekrar Et (vade varsa) ya da Ekstra Pratik | Premium ana buton olmaz (`:373` dalı Sprint A'da kalkıyor) |
| Devam eden ders (`activeLesson`) | Değişmez | "Derse Devam Et · Kaldığın yerden" | Mevcut mantık (`:365-369`) |
| Premium | Halka hedefi yine 2 ders; fazlası halkanın yanında "+1" çipi | Ders büyüklüğü segmentleri plan kartının içinde | Altın yalnızca tamam çerçevesinde |

**Token'lar (§5'teki v2 değerleri):** zemin `bg #F7F5FF`; plan kartı `surface #FFFFFF`,
radius 24, e1 gölge; pratik kartları ailenin `fill` + 1 pt `line` kenarı (pastel ile zemin
arası yalnızca 1,10–1,17:1; kenar olmadan kartlar zemine karışır). İkon karosu ailenin
`line` renginde, ikon `ink` renginde (beyaz karo pastel kartta "delik" gibi durur). Kart
başlığı `text`, alt başlık
`textSecondary` (pastel üstünde 6,27–6,66:1). `textTertiary` pastelde kullanılmaz (4,45'e
düşüyor). Sayaç rozeti: ailenin `ink` zemini değil, `surface` zemin + `ink` metin.

**İkonlar (Ionicons, kurulu):** Tekrar `refresh`, Zorlu `flag` (bugün `barbell-outline`),
Cümle Kur `create-outline`, Havuz `library-outline`, Premium `sparkles`. Seri:
`MaterialCommunityIcons fire` — Quiz zaten bunu kullanıyor (`QuizScreen.tsx:424`); 18 pt.
Tek dosyada iki ikon ailesi bugün de var; yeni paket değil.

**Koyu mod:** hero gradyanı aynı. Plan kartı `surface #1A1730` + 1 pt `border #3A3466`,
gölge yok. Pratik kartları koyu `fill` (ör. Gök `#132A47`) + koyu `line`, mürekkep açık ton
(ör. `#8DBBFF`, 7,37:1). Premium satırı nötr.

**Hareket:**

| An | Davranış | Süre | Reduce Motion | Haptik |
|---|---|---|---|---|
| Ana ekrana giriş | Mevcut opaklık geçişi (`:61-68`) korunur | base 220 | anında | — |
| Ders bitip Ana ekrana dönüş | Halkanın yeni segmenti 0 → 1 opaklık + −20° → 0° döner | slow 320 | anında dolu | — |
| Günlük dersler bitti (ilk dönüş) | Halka altın çerçeve; tik 0,6 → 1 ölçek; kutlama paneli aşağıdan 16 pt kayarak gelir | celebrate 700 | statik panel | `hapticSuccess` bir kez |
| Kart basma | ölçek 0,97 | fast 150 | opaklık 0,7 | — |

Hepsi `transform`/`opacity`, `useNativeDriver: true` [Statik: JS iş parçacığına yük
bindirmez; ölçülmedi].

**VoiceOver:**
- Hero halkası tek öğe: `accessibilityRole="progressbar"`, etiket "Günlük hedef",
  `accessibilityValue={{ text: "2 dersten 1'i tamam, bugün 4 kelimeyi ilk denemede doğru bildin" }}`.
- WeekStrip tek öğe: "Son 7 gün: 5 gün çalıştın. Bugün henüz çalışmadın." (gün gün okumak
  yerine özet; ayrıntı `accessibilityHint` değil, özette).
- Pratik kartı: `button`, etiket = başlık + sayı + alt başlık ("Zorlu Kelimeler, 2 kelime,
  phone, develop"). Dekoratif ikonlar ağaçtan gizli (§8 kuralı).
- Bonus satırı: "Reklam izleyerek 5 bonus kelime kazan" (bugünkü etiket, `:503`) korunur.

**XXL (`useWindowDimensions().fontScale >= 1.35`):**
- Hero dikey dizilir: halka 56 pt üstte solda, selam `maxFontSizeMultiplier` 1,5 ile tek
  satır küçülür; çipler sarar; WeekStrip harfleri 1,3 ile sınırlı (32 pt daireler sabit).
- Uzun not hero'da olmadığı için `86`'daki "kelime kelime" taşma kaynağı kalkar.
- Pratik ızgarası tek sütuna iner (her kart tam genişlik, `minHeight` korunur, yükseklik
  serbest). Plan kartı ve ana buton ilk ekranda kalır.

### 2.4 Kutlama paneli (günlük dersler bitti)

```
╔═══════════ kutlama gradyanı #5B3FD9 → #8B2F8F ═══════════╗
║ ✓  Bugünkü derslerin tamam                               ║  h3 20/26 onBrand
║    10 kelimeyle tanıştın · 8'ini ilk denemede bildin     ║  body onBrandSecondary
║  ┌───────────────────────────┐                           ║
║  │ ↻  Tekrar Et (4 hazır)     │  ← tek ana eylem (beyaz) ║  Button lg, onBrand dolgu,
║  └───────────────────────────┘                           ║  primary metin
║  Cümle Kur · Zorlu Kelimeler · Ekstra pratik             ║  ghost bağlantılar, 44 pt
╚═══════════════════════════════════════════════════════════╝
```

- Ekran başına bir gradyan kuralı: panel görünürken hero **düz** `surface` olur (halka ve
  WeekStrip korunur, renkler `primary`). Alternatif: panel hero'nun yerini alır (§2.5 B).
- Günde bir kez gösterilir; sonra plan kartının "tamam" sürümüne iner. Bunu kalıcı tutmak
  için `goalCelebratedDay: string` alanı gerekir (yeni alan → onay). Bellekte tutulursa
  uygulama yeniden açıldığında panel yeniden görünür.
- Panelin içinde ya da hemen ardından reklam, Premium ya da izin isteği yok (§1 sırası).

### 2.5 Alternatifler

- **A (önerilen):** hero = durum, plan kartı = eylem (yukarıdaki). Mor kütle ikiye ayrılır.
- **B — ana buton hero'nun içinde:** beyaz dolgulu (`onBrand`), `primary` metinli buton
  hero'nun dibinde. Daha kısa sayfa, tek bakışta "durum + eylem". Riski: hero kalabalıklaşır
  ve XXL'de buton yine ekran dışına itilir.
- **C — halka yerine segmentli çubuk** (2 ders = 2 kalın segment). En ucuz yol; halka
  spike'ı (§6.3) başarısız olursa yedek.

### 2.6 Efor ve risk

**M–L.** Sprint A'nın günlük ders sayacına bağlı (§6.2). Risk: `HomeScreen.tsx` şu an
Sprint A tarafından değiştiriliyor; aynı dosyaya paralel çalışılmamalı. İş mantığı
(`primary` seçimi `:351-359`) korunur, yalnızca sunum değişir; davranış regresyonu riski
düşük, görsel regresyon riski orta (mobile-qa turu gerekir).

---

### 2.7 Faz 4 sonucu (2026-12-13) — Ana ekran 2.0

Dal `feat/ui2-phase4-home` (`ff21167` üstüne), ayrı draft PR. Öğrenme motoru, reklam,
Premium fiyat/ödeme/yetki ve kalıcı veri şeması değişmedi; yeni bağımlılık yok.

- **Hero (durum):** selam, seviye, seri/puan çipleri (MCI `fire` 18 / `star`), `GoalRing`
  72 pt (sıkışık yazıda 56 pt, solda), "+N ders" çipi ve `WeekStrip`. Kalıcı not "Nasıl
  sayılır?" uyarısına taşındı (44 pt). Yeni kullanıcıda çipler ve şerit yerine karşılama
  cümlesi; sahte seri yok.
- **`GoalRing` verisi:** `dailyLessonsCompleted` (kırpılmamış) + `dailyGoal().target`
  (free 2, Premium 1). Hak (`lessonLocked`, başlatılan dersler) ve ilk denemede doğru
  sayısından ayrı.
- **Kutlama güvenliği (`src/utils/goalFeedback.ts`, oturum içi bellek):** Quiz yalnızca
  aktif dersin bitişini işaretler; ana ekran odaklandığında bu işareti bir kez tüketir.
  Halka yalnızca bu bitiş için dolar; kutlama yalnızca bu bitiş hedefi geçtiyse açılır.
  Yeniden mount (Sonuçlar `replace('Main')`), sekme değişimi, yedekten dönüş, gün ve
  Premium değişimi yeni durumu animasyonsuz gösterir. Halka dolumu ve panel yığının
  `transitionEnd` olayını bekler (ölçülen fade ~0,56 s; 1,2 s yedek zamanlayıcı), yani
  fade arkasında kaybolmaz; haptik ve VoiceOver duyurusu da panel görünür olunca bir kez.
  Bağımsız incelemenin üç bulgusu (gün değişiminde kalan kutlama, fade bitmeden çıkınca
  boşa çalan haptik ve kaybolan sonraki kutlama, test edilmemiş ekran durumu) saf
  `homeGoalStep` adımına taşındı ve GF5–GF8 önce kırmızı görülerek düzeltildi. Reduce
  Motion: beklenecek hareket yok; halka dolu, panel yerinde.
- **Bugünün planı:** nötr kart (açıkta e1, koyuda kenar). `homePrimary` sırası ve CTA'lar
  aynen; ikincil "Derse Başla · N yeni kelime", bonus satırı yalnızca politika izin verirse,
  ders büyüklüğü (Premium) / kilit satırı (free). "Bugünkü derslerin tamam" yalnızca free
  haklar bitti **ve** duraklatılmış ders yokken (önceden duraklatılmış dersle de
  gösteriliyordu; HP1 testi önce kırmızıydı).
- **Pratik 2×2:** Gök = Tekrar Et, Kayısı = Zorlu (`flag-outline`), Böğürtlen = Cümle Kur,
  Deniz yeşili = Kelime Havuzu. Gerçek sayılar; boş/kilitli kart nötr ve etkileşimsiz metin.
  Sıkışık yazıda, 350 pt altı genişlikte veya tek kartta tek sütun.
- **Premium satırı:** sakin `ActionRow`, görünürlük kuralı aynen
  (`lessonLocked && premiumPromptsAllowed`) + kutlama sırasında gizli. Ayarlar satırı
  değişmedi.
- **Kutlama paneli:** `celebrationGradient`, "Bugünkü hedefin tamam", ilk denemede doğru
  sayısı, içinde öğrenme CTA'sı (beyaz buton) ve gizlenen plan kartının ikincil ders
  bağlantısı. Ekranda tek gradyan (hero düzleşir). Reklam,
  Premium, izin istemi yok; öğrenmeyi bekletmez.
- **Dynamic Type sınırları:** başlıklar 1,5, plan metni 1,6, CTA 2; AX5'te birincil buton
  5 durumda ilk ekranda.
- **Ölçüm:** `test:theme` H1–H6 (yeni çiftler, metin ve grafik ayrı); Impeccable 26/40 →
  32/40 (`.s8-local/p4/impeccable-critique-after.md`).
- **Açık kalanlar:** açık modda aile kartı kenarı zemine 1,29–1,42 (tasarım eşiği 1,5,
  WCAG değil); Tekrar Et kartı birincil CTA ile aynı eylemi gösterebilir (ızgara bilerek
  sabit); AX5'te kart başlıkları sınırsız büyür; Sonuçlar'ın `replace('Main')` yığına yeni
  `Main` ekler (önceden var). Gerçek cihazda VoiceOver, haptik ve performans test edilmedi.

## 3. Flashcard

### 3.1 Bugünkü durum

> **Faz 3 notu (2026-12-13):** bu bölüm öneri anının (b6cb33d öncesi) kodunu anlatır; satır
> numaraları artık geçerli değil. `await showInterstitial()` main'de zaten yoktu —
> flashcard → quiz arası reklamsızdı (`FlashcardScreen` yorumu: interstitial Sonuçlar'dan
> sonra). Uygulanan hâl §3.6'da.

- Ön yüz `BrandSurface` (`FlashcardScreen.tsx:387`), kelime 40 pt, tek satır, küçülür
  (`:401-410`); dinle butonu; tür + seviye tint çipleri (`:412-423`).
- Arka yüz `surface` + `cardBorder` (`:326`), anlam, örnek cümle `surfaceSecondary` kutuda
  (`:476-481`).
- Kaydırma: sola = Biliyorum, sağa = Öğren (`:259-275`); haptik yalnızca bırakınca
  (`:261`, `:269`).
- Üstte "Atla" (`:679-687`) ve altta "Bitir ve Teste Geç" (`:790-800`) **aynı fonksiyonu**
  çağırır: `handleFinish` → `await showInterstitial()` → teste geç (`:582-585`).
- Arkadaki iki kart nötr yüzey (`:691-713`). Çevirme sesi doğru-cevap sesini yeniden
  kullanıyor (rapor §6.5; bu belgenin kapsamı dışında).

### 3.2 Sorunlar

| Sorun | Kanıt |
|---|---|
| Ekranın en ağır öğesi kart değil "Bitir ve Teste Geç" (56 pt dolu mor) | [Gözlem] `16-flashcard-front` |
| Aynı eylem iki yerde ("Atla" + alt buton); erken çıkış iki kez teşvik ediliyor | [Statik] `:680`, `:794` |
| Alt buton reklamı tetikliyor: kodlama ile geri çağırma arasına interstitial giriyor | [Statik] `:583`; [Rapor] `19-after-bitir-ve-teste-gec` |
| Koyu modda arka yüz zeminle neredeyse aynı (`#18182C` / `#0D0D1B` = 1,11:1); kart kenarı zor seçiliyor | [Gözlem] `73-dark-flashcard-back`; hesap |
| Kart çevrilince marka tamamen kayboluyor | [Gözlem] `73`; [Rapor] `17` |
| Örnek cümlede hedef kelime vurgulanmıyor | [Gözlem] `73` |
| Kaydırırken eşiğe gelindiğini yalnızca küçük köşe etiketi söylüyor; dokunsal işaret yok | [Statik] `:310-319`, `:259-275` |
| VoiceOver kullanıcısı Biliyorum/Öğren için kartı bırakıp alttaki butonları bulmalı | [Statik] `:388-398`, `:764-788` |

### 3.3 Öneri

```
┌──────────────────────────────────────────────┐
│  ✕     ▬▬▬▬▬▬▬▬░░░░░░░░░░       Teste geç    │  close 44, ProgressBar, ghost 44
│              Kart 2 / 5                      │  caption 12, maxFS 1.5
│                                              │
│  ╔════════════ BrandSurface ═══════════════╗ │  kart radius 32, e2 gölge
│  ║            ⟲ Çevirmek için dokun        ║ │
│  ║                                         ║ │
│  ║                achieve                  ║ │  word 40/—, 800
│  ║                  (ses)                    ║ │  44 pt
│  ║             [fiil] [Orta]               ║ │  tint çipleri
│  ╚═════════════════════════════════════════╝ │
│                                              │
│   ┌──────────────────┐ ┌──────────────────┐  │  56 pt, radius 24
│   │ ✓  Biliyorum      │ │ (kitap) Öğren         │  │  doğru / İris
│   └──────────────────┘ └──────────────────┘  │
│        Kaydır ya da butonlara dokun          │  caption, ilk 3 kartta
└──────────────────────────────────────────────┘
```

Arka yüz (açık):

```
╔═▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀ 4 pt marka bandı ▀▀▀▀▀▀▀▀▀▀▀▀▀═╗  BrandSurface şeridi, kartın parçası
║              ⟲ Geri dönmek için dokun          ║
║        achieve  [fiil]                         ║  h3 iris ink #4B3FD9
║        başarmak                                ║  meaning 32, text
║  ┌──────────── İris fill #E9E5FF ────────────┐ ║  radius 16, padding 16
║  │ She studied for months to **achieve**     │ ║  body 15/22 text; hedef kelime
║  │ the high score she needed.                │ ║  800 + iris ink (5,68:1)
║  │ Üniversite için … aylarca çalıştı.        │ ║  caption textSecondary (6,43:1)
║  └───────────────────────────────────────────┘ ║
╚═════════════════════════════════════════════════╝
```

- **Ana eylem kart olur.** Alt "Bitir ve Teste Geç" kaldırılır; başlıktaki "Atla" →
  "Teste geç" (ghost, `primary`, 44 pt, aynı `accessibilityHint`). Son karttan sonra akış
  zaten teste geçiyor (`handleNext` → `finishLesson`, `:573-580`). Davranış + metin
  değişikliği → onay (§7).
- **Reklam:** flashcard → quiz arasında hiç interstitial olmaması önerilir (Results "Devam
  Et" sonrasına; rapor §7). Sprint A ilk oturumu zaten muaf tutuyor; tamamen taşımak ayrı
  karar (§7).
- **Koyu arka yüz:** `surfaceRaised #2A2550` + 1 pt `#6A5FB8` kenar (zemine karşı 3,60:1).
  Metin `#F2F0FA` 12,59:1; anlam ikincil `#BDB7D4` 7,36:1. Örnek kutusu koyu İris
  `#2A2455`, hedef kelime `#B7B0FF` (7,20:1).
- **Marka bandı:** arka yüzün üstünde 4 pt marka gradyanı şeridi; marka kaybolmaz. Aynı
  kartın parçası olduğu için "ekran başına bir gradyan" kuralını aşmaz.
- **Hedef kelime vurgusu:** örnek cümle hedef kelimenin geçtiği yerden bölünür (saf
  yardımcı fonksiyon, `react-native` importu yok; `quizGenerator` deseni). Çekimli biçimler
  (achieved, achieving) için kök eşleşmesi; eşleşme yoksa vurgu yok, yanlış vurgu yok.
- **Kaydırma geri bildirimi:** eşik geçilince kartın kenarı hedef tona döner (sol: doğru
  `#047857`, sağ: İris `#4B3FD9`; opaklık `pan.x` ile interpolate) ve **bir kez**
  `hapticLight`. Geri dönerse yeniden tetiklenebilir. Bırakmadaki haptik korunur.
- **Yön:** bugünkü eşleme (sol = Biliyorum, buton da solda) korunur. Bkz. §3.4 B.

**Hareket:**

| An | Davranış | Süre | Reduce Motion | Haptik |
|---|---|---|---|---|
| Çevirme | Mevcut rotateY spring (`:241-246`) | ~320 | çapraz geçiş (bugün de anında, `:238-239`) | `hapticLight` (yeni; bugün yalnız ses) |
| Eşik geçişi | kenar tonu 0 → 1 | `pan.x`'e bağlı | yalnızca butonlar; kenar tonu yine görünür (durum) | hafif, bir kez |
| Kart gitme | Mevcut 280 ms (`:262-275`) | 280 | anında | mevcut |
| Destenin sonu | Son kart çıkınca "5 kelimeyle tanıştın" çipi başlıkta 600 ms belirir, sonra teste geçilir | celebrate 600 | çip anında, 600 ms bekleme yok | `hapticSuccess` |

**VoiceOver:** kart öğesine `accessibilityActions={[{name:'know',label:'Biliyorum'},{name:'learn',label:'Öğren'},{name:'flip',label:'Kartı çevir'}]}`
+ `onAccessibilityAction`; VoiceOver kullanıcısı kartta yukarı/aşağı kaydırarak seçer.
Alttaki butonlar ve etiketleri (`:769`, `:781`) aynen kalır. Kelime `header` rolü korunur.

**XXL:** kart yüksekliği sabit; arka yüz yalnızca taşarsa kayar (mevcut, design-system
§3). Kelime 1,3 + tek satır küçülme (mevcut). "Teste geç" 1,5 ile sınırlı. Biliyorum/Öğren
yan yana kalır; `fontScale >= 1.6` ise alt alta (her biri tam genişlik, 56 pt).

### 3.4 Alternatifler

- **A (önerilen):** alt buton kalkar, başlıkta "Teste geç".
- **B — kaydırma yönünü çevirmek** (sağ = Biliyorum; yaygın alışkanlık, rapor §5): butonlar
  da yer değiştirmeli, yoksa butonla kaydırma çelişir. Mevcut kullanıcı alışkanlığını bozar.
  Önerim: şimdilik değiştirme, ilk ipucu ekranında yön zaten anlatılıyor (`:740-758`).
- **C — alt butonu tutup outline'a indirmek:** en az değişiklik, ama iki aynı eylem kalır.

### 3.5 Efor ve risk

**S–M.** Koyu yüzey ve vurgu S; eşik haptiği ve VoiceOver eylemleri S; buton kaldırma S ama
onaylı. Risk: `PanResponder` dokunuşunu değiştirmek kaydırmayı bozabilir → yalnızca
interpolasyon eklenir, `onPanResponderRelease` mantığı değişmez. Arka yüzdeki
kaydırma-dokunma ayrımı (`:461-464`) korunmalı.

### 3.6 Faz 3 sonucu (2026-12-13) — Flashcard 2.0

Bu bölüm §3.3'ün **uygulanan** hâlidir; çelişirse bu bölüm geçerlidir. Kalıcı kurallar
`docs/design-system.md` §5 "Flashcard"ta.

**Uygulananlar** (`FlashcardScreen`, yeni `src/utils/exampleHighlight.ts`,
`src/utils/flashcardGesture.ts`, `theme.ts` → `exampleWell`):
- Alt "Bitir ve Teste Geç" kaldırıldı; başlıkta "Teste geç" (aynı `handleFinish`, 44 pt).
- AX5'te kaynak kelime artık gizlenmiyor; arka yüz Iris kuyu + kenarlı tür çipi, koyu temada
  kart yüzeyinden içe gömülü kuyu.
- Hedef kelime vurgusu: tam kelime, yoksa POS'a bağlı düzenli çekim; 1000 kelimenin 1000'i
  işaretli (938 tam, 62 çekimli), hepsi kökle başlıyor (test:quiz H1a–c).
- Eşik geçişinde tek haptik, kart başına tek karar kilidi, VoiceOver özel eylemleri,
  Reduce Motion, ölçülen alana göre kart yüksekliği, ipucu satırının yeri korunuyor.

**§3.3'ten sapmalar**
- **Marka bandı yok** (§3.4'teki seçenek B): marka Iris kaynak kelime, Iris kuyu ve Iris
  vurgu ile taşınıyor. Bant yuvarlak kartta kırpma ve yeni bir gradyan kullanımı
  gerektirirdi; ekran görüntülerinde arka yüz B ile jenerik okunmuyor.
- **Kenar tonu yok:** eşik geri bildirimi mevcut köşe etiketlerinin opaklığı/ölçeği + tek
  haptik. Yeni animasyon katmanı eklenmedi.
- **Destenin sonunda çip yok:** 600 ms bekleme "zorunlu bekleme yok" kuralını, sayaç ise
  erken çıkışta sahte sayıyı ihlal ederdi.
- **Çevirme haptiği eklenmedi:** kapsam dışı (öneri tablosunda "yeni"ydi, onaylanmadı).
- **`fontScale >= 1.6` alt alta düzen eklenmedi:** AX5'te butonlar yan yana sığdı (ölçüldü).
- **Koyu örnek kutusu `#2A2455` değil `background`:** kart yüzeyi zaten Iris tonlu olduğu
  için Iris dolgu (`#2A2455`) kartla (`#2A2550`) 1,00:1 — ölçüldü — kutu kayboluyordu; içe gömülü kuyu 1,35 dolgu + 1,57 kenar
  ayrım verir (dekoratif eşik, WCAG 1.4.11 değil — kutu etkileşimli değil).

**Karar verildi (2026-12-13) — erken "Teste geç" yalnızca görülen kartları sorar.**
Ürün sahibi onayladı; PR #20'de uygulandı ve `ff21167` ile `main`'de. Sözleşme:
`FlashcardScreen.finishLesson` görülen kartları (`cardsSeen`) `FINISH_CARDS` ile tek adımda
quiz kelimelerine, `lastLessonWordIds`'e ve kayıtlı derse yazar; görülmeyen kelimeler yeni
kalır ve sonraki derslere gider (XP, SRS, zorlanılan listesi almaz). Hiç kart çizilmeden
"Teste geç" hiçbir şey yapmaz. VoiceOver ipucu: "Şimdiye kadar gördüğün kartlarla teste
geçer. Kalan kelimeler sonraki derslere kalır." `FINISH_LESSON` yine dersi bir kez sayar.
Aşağıdaki paragraf kararın öncesini anlatır (tarihçe):

~~"Teste geç" görülmeyen kartları da test eder:~~ `QuizScreen` `state.sessionWords`'ün
tamamını soruyor, `finishLesson` yalnızca görülen alt kümeyi `lastLessonWordIds`'e yazıyor.
Görülmeyen kelimeler normal XP, SRS planlaması ve yanlışta zorlanılan listesi alıyor;
`FINISH_LESSON` kaç kart görüldüğünden bağımsız olarak günlük ders sayısını +1 artırıyor.
Bu davranış ilk commit'ten beri var; eski "Şimdiye kadar gördüğün kelimelerle teste geçer"
ipucu bunun tersini vaat ediyordu. Faz 3'te kural değiştirilmedi, yalnızca ipucu gerçek
davranışa uyduruldu ("Kalan kartları atlar ve dersin testine geçer"). Seçenekler ve öneri
Faz 3 PR açıklamasında; karar ürün sahibinde.

---

## 4. Quiz

### 4.1 Bugünkü durum

- Başlık: kapat, ilerleme, "✓ N | ✕ N" sayaç 14 pt (`QuizScreen.tsx:353-385`).
- Soru: talimat cümlesi 13 pt (`:406-408`), beyaz kelime kartı (`:409-428`), seri hapı
  `streak >= 3` (`:418-427`).
- Şıklar: 56 pt, radius 16, 2 pt kenar, 38 pt harf rozeti (`:435-493`).
- Doğru: büyüme + %18 yeşil tam ekran parlama + `haptic('success')` + ses, 700 ms sonra
  sonraki soru (`:237-240`, `:272-279`, `:505-517`). Yanlış: 12 px sarsıntı + `haptic('error')`
  (`:187-195`, `:283-285`).
- "+N puan" balonu ekranın %42'sinde sabit (`XPPopup.tsx:103-107`).
- Puan Policy A'ya göre (`computeAnswerXp`, `:243`); yeniden soru puansız (`:395-404`).

### 4.2 Sorunlar

| Sorun | Kanıt |
|---|---|
| "+8 puan" balonu A şıkkının üstüne biniyor | [Gözlem] `22-quiz-streak-bonus` |
| Yanlış/doğru şıkta harf rozetinin dairesi kayboluyor (rozet zemini satır zeminiyle aynı) | [Gözlem] `23-quiz-wrong`, `22`; [Statik] `:462-464` |
| Ekranın alt ~%25'i boş; şıklar başparmak bölgesinin üstünde | [Gözlem] `21`, `74` |
| Uygulamanın en klinik ekranı: beyaz kart, gri zemin, tek renk yok | [Gözlem] `21`, `74`; rapor §5 (W=1) |
| Sayaç küçük ve "|" ayıracı VoiceOver dışı bir glif | [Gözlem] `21`; [Statik] `:381` |
| Seri hapı beyaz kart içinde beyaz hap; kutlama anı sönük | [Gözlem] `22` |
| XXL'de talimat cümlesi 3 satır, kelime kartını aşağı itiyor | [Gözlem] `89-a11y-xxl-quiz-resumed` |
| Yeniden soru notu uzun ve teknik ("puan kazandırmaz, üst üste doğru sayını değiştirmez") | [Statik] `:401-403` |
| Rapor "doğru/yanlışta haptik yok" diyor; **kod tersini söylüyor** (`:239`, `:284`). Simulator haptik üretmez; cihazda doğrulanmalı | [Statik] vs [Rapor] çelişkisi |

### 4.3 Öneri

```
┌──────────────────────────────────────────────┐
│  ✕    ▬▬▬▬▬▬▬▬▬▬░░░░░░░    (✓ 3) (✕ 1)      │  sayaç: iki hap, 15/20 600, tabular
│              Soru 3 / 5                      │
│                                              │
│ ┌──────────── İris fill #E9E5FF ───────────┐ │  soru kartı radius 24, 1 pt line
│ │  [EN → TR]                 [fire 3 üst üste]│ │  label 12 iris ink · Kor hapı
│ │                                          │ │
│ │                 water                    │ │  40, 800, text
│ │            Türkçesi hangisi?             │ │  caption 13/18 textSecondary
│ └──────────────────────────────────────────┘ │
│                                              │  esnek boşluk (flexGrow)
│ ┌──────────────────────────────────────────┐ │
│ │ (A)  hemşire                              │ │  şık: 56+, radius 16, surface,
│ └──────────────────────────────────────────┘ │  1,5 pt border #E4DEFF
│ ┌──────────────────────────────────────────┐ │
│ │ (B)  su                          ✓  +8   │ │  doğru: correctLight + 2 pt correct
│ └──────────────────────────────────────────┘ │  "+8 puan" bu satırdan yükselir
│ ┌──────────────────────────────────────────┐ │
│ │ (C)  konu                                 │ │
│ └──────────────────────────────────────────┘ │
│ ┌──────────────────────────────────────────┐ │
│ │ (D)  çay                                  │ │  alt güvenli alan + 16
│ └──────────────────────────────────────────┘ │
└──────────────────────────────────────────────┘
```

- **Tek aile: İris** (soru kartı) + doğru/yanlış + Kor (seri hapı yalnızca ödül anında).
  Kart metni `text` (14,30:1), yön etiketi İris ink (5,68:1).
- **Şıklar başparmak bölgesinde:** gövde `ScrollView` kalır (XXL için şart), içerik
  `flexGrow: 1` + `justifyContent: 'space-between'`; kısa içerikte şıklar alta yaslanır,
  uzunda normal kayar. Soru değişince başa dönme (`:184`) korunur.
- **Harf rozeti:** zemin her durumda `surface`; doğru/yanlışta 1,5 pt kenar ve harf rengi
  durum mürekkebi (`#047857` beyazda 5,48; `#B42318` 6,57). Durum ikonu (✓/✕) sağda kalır;
  renk tek başına değil.
- **"+N puan":** `XPPopup` dokunulan şıkkın `onLayout`/`measureInWindow` konumundan 24 pt
  yükselir, şıkkın sağ ucuna hizalı. Bileşen API'si `show(amount, anchor?)`; anchor yoksa
  bugünkü konum (geri uyum).
- **Sayaç:** "✓ 3" ve "✕ 1" iki küçük hap (doğru/yanlış `light` zemin + mürekkep),
  `fontVariant: ['tabular-nums']`, "|" glifi kalkar. Etiket aynen (`:377`).
- **Seri hapı:** Kor ailesi (`#FFEDD5` / `#9A3412`, 6,38:1; koyu `#3A1E0E` / `#FDBA74`).
  3/5/10'da ölçek 1 → 1,15 → 1.
- **Sarsıntı:** genlik 12 → 6 pt, iki gidiş-dönüş (utandırmasın; rapor §6.5).
- **Yeniden soru:** rozet "Yeniden soru" + küçük "Puan yok" çipi; uzun açıklama
  `accessibilityHint`'e taşınır (metin değişikliği → onay).
- **Talimat:** görünür kısa biçim "Türkçesi hangisi?" / "İngilizcesi hangisi?" + yön
  etiketi; uzun cümle `accessibilityLabel`'da kalır (metin değişikliği → onay).

**Koyu mod:** soru kartı `#2A2455` + `#463E8C` kenar, kelime `#F2F0FA` (12,56:1). Şık
`surface #1A1730`, kenar `#3A3466`. Doğru/yanlış token'ları mevcut (7,95 / 5,87). Seri hapı
koyu Kor.

**Hareket ve haptik:**

| An | Davranış | Süre | Reduce Motion | Haptik |
|---|---|---|---|---|
| Doğru | Satır zemini çapraz geçiş; ✓ ölçek 0,6 → 1; "+N" şıktan yükselir; tam ekran parlama %18 → %10 | fast 150 / balon ~1000 (mevcut) | renk anında, balon yerinde belirip söner (mevcut) | başarı (mevcut `:239`) |
| Yanlış | 6 pt × 2 sarsıntı | ~200 | yalnızca kenar rengi | hata (mevcut `:284`) |
| Seri 3/5/10 | Kor hapı 1 → 1,15 → 1 | base 220 | statik | hafif (yeni) |
| Sonraki soru | Mevcut 700 ms bekleme korunur | — | — | — |

**VoiceOver:** şık etiketleri (`:447`) ve durumları korunur. Soru kartı tek öğe: "Soru 3 /
5. water. Türkçe anlamı hangisi?". Seri hapı (`:421`) korunur. Doğru cevapta
`AccessibilityInfo.announceForAccessibility("Doğru, 8 puan")` — puan yalnızca gerçekten
verildiyse (Policy A: retry ve yeniden soruda puan sözü yok).

**XXL:** talimat kısa olduğu için `89`'daki 3 satır kalkar; şık metni mevcut kural
(`maxFontSizeMultiplier` 2, küçülme, `:477-483`). Sayaç hapları 1,5 ile sınırlı. Gövde kayar,
şıklar alta yaslanma kuralı içerik ekranı aşınca kendiliğinden devre dışı.

### 4.4 Alternatifler

- **A (önerilen):** İris soru kartı + alttaki şıklar.
- **B — soru kartı `BrandSurface`:** flashcard ön yüzüyle süreklilik, daha "premium". Ama
  ekranın tek gradyanı olur ve doğru anındaki yeşil parlama morla çakışır; görev ekranı
  sakin kalmalı. Önermiyorum.

### 4.5 Efor ve risk

**S.** Saf sunum; `handleSelect` (`:220-304`) ve Policy A mantığına dokunulmaz. Risk:
`XPPopup` konumu ölçüme bağlanırsa ilk karede yanlış yer → ölçüm yoksa eski konum. Sprint
A'nın çıkış penceresi düzeltmesiyle aynı dosya; sıraya konmalı.

### 4.6 Faz 2 sonucu (2026-12-12) — Quiz 2.0

Bu bölüm §4.3'ün **uygulanan** hâlidir; çelişirse bu bölüm geçerlidir. Kalıcı kurallar
`docs/design-system.md` §5 "Quiz"te.

**Uygulananlar** (`QuizScreen`, `XPPopup`, yeni `src/utils/quizFeedback.ts`):
- **Soru kartı:** Iris kartı; içinde yön etiketi, kelime ve kısa talimat. Koyu temada da Iris
  (`surfaceRaised` değil).
- **Şıklar:** alta yaslı. İpucu sığıyorsa şıkların üstünde, sığmıyorsa altında. Rozet
  halkası, iki sayaç hapı, "Yeniden soru" / "Puan yok" çipleri ve Kor seri hapı eklendi.
- **Puan balonu:** dokunulan şıkka demirli `XPPopup.show(amount, anchor)`; animasyon
  150 + 300 + 200 ms; soru değişince `hide()`.
- **Geri bildirim:** parlama %18 → %10 ve yalnızca o dokunuşta kazanılan XP ile; sallama
  12 → 6 pt; her cevapta tek haptik; duyuruyu ekran yapıyor.
- **Değişmeyenler:** `handleSelect`'in puan, seri, SRS ve dispatch mantığı ile 700 ms geçiş.

**§4.3'ten sapmalar**
- Kart sıçraması kaldırıldı; yerine ✓ ikonu küçük bir yayla beliriyor. Böylece hareket
  cevabın üstünde, sorunun üstünde değil.
- Seri haptiği eklenmedi: cevap haptiğiyle üst üste binerdi.
- `XPPopup` balonunun rengi hâlâ sabit kodlu; yalnızca gölgesi `elevation`'a geçti.

**Ölçülen**
- `test:quiz` 89 → 118. Yeni F bölümü önce 23 başarısızla kırmızıydı (F1–F8). F9 sonradan
  6 başarısızla kırmızıydı. Mutasyon kontrolünde
  (retry'ı kutlamak, balon süresini 700 ms'yi aşacak kadar uzatmak) 3 test kırmızıya döndü.
- `test:theme` 210 → 244 (Q bölümü). En düşük yeni çift: açık `correct` / `correctLight`
  4,84.
- Simulator (iPhone 17 Pro, iOS 26.5, JS-only lab, aynı fixture), önce/sonra:
  - eski "+N puan"ın yeni soruda kalması ve doğru cevabı örtmesi giderildi;
  - retry doğrusunda parlama yok;
  - açık/koyu, XXXL ve AX5'te dört şık kırpılmadan erişilebilir;
  - Reduce Motion'da balon yerinde beliriyor.
  - Bağımsız QA'nın bulduğu P1 düzeltildi: AX5'te yanlış cevap sonrası ipucu şıkları 307 pt
    aşağı itiyordu ve B–D ekran dışına çıkıyordu. Şimdi kayma 0; ipucu altta ve kaydırmayla
    erişilebilir.
- Impeccable critique (Assessment A, native yol): 26/40 → 30/40.

**Merge öncesi düzeltmeler (2026-12-13, PR #19'a eklendi)**
- **Geri bildirim sözleşmesi.** İlk raporun "parlama yalnızca puanlı ilk denemede" ifadesi
  koda uymuyordu: `celebrate = newStreak !== null` günün puanı alınmış kelimede de
  parlatıyor ve `success` haptiği çalıyordu (F4 bunu bekliyordu).
  - Kararlar artık ayrı alanlarda: `shownXp` → balon ve puan duyurusu, `rewardFlash` →
    parlama (yalnızca `shownXp > 0`), `streakMilestone` → Kor nabzı (XP'den bağımsız).
  - Haptik: XP ya da seri eşiği varsa `success`, yoksa `light`.
  - F1/F3/F4 güncellendi, F4b eklendi. Kırmızıda 5 başarısız vardı, şimdi yeşil.
- **700 ms adımının yaşam döngüsü.** Önceden var olan bir hataydı: zamanlayıcı hiç iptal
  edilmiyordu.
  - Son soruda doğru cevaptan sonra 700 ms içinde çıkış diyaloğu açılırsa Sonuçlar'a
    diyaloğun altından geçiliyordu.
  - Onaylanan çıkıştan sonra kaldırılmış ekran `FINISH_LESSON`, `SET_SESSION_RESULTS` ve
    `replace('Results')` çalıştırabiliyordu.
  - Şimdi `createAnswerAdvance` kullanılıyor: diyalog açıkken duruyor, iptalde tam 700 ms ile
    yeniden kuruluyor, onaylanan çıkışta ve unmount'ta düşüyor.
  - Cevap dokunuşta kaydedildiği için (`answered: true`) hiçbir XP, SRS ya da tally verisi
    kaybolmuyor. Son soruda çıkılan ders, devam edildiğinde Sonuçlar'a geçiyor.
  - G1–G8 sahte saatle yazıldı. Kırmızıda 8 başarısız vardı, şimdi yeşil.
- `test:quiz` 118 → 133.

**Açık kalanlar (P3, uygulanmadı)**
- Seri hapı ilk belirdiğinde kart içeriği ~12 pt yukarı kayıyor.
- AX5'te balon, üstteki şıkkın son kelimesini ~0,5 s kısmen örtüyor.
- Uzun ekranda kart ile şıklar arasında boşluk kalıyor (başparmak bölgesi için bilinçli
  takas).

**Test edilmeyenler**
- Gerçek cihazda haptik ve VoiceOver konuşması: NOT TESTED.
- En küçük ekran (iPhone SE 375 pt): bu fazda simulator'da ölçülmedi.

---

## 5. Token v2

Ad önerileri `theme.ts`'e **ek** olarak girer; mevcut anahtarlar korunur, değerleri
değişir. Oranlar WCAG, her çift kendi temasında, hesaplandı.

### 5.1 Nötrler ve marka

| Token | Açık | Oran | Koyu | Oran |
|---|---|---|---|---|
| `background` | `#F7F5FF` (eski `#F4F4F8`) | — | `#0F0D1C` (eski `#0D0D1B`) | — |
| `surface` | `#FFFFFF` | — | `#1A1730` (eski `#18182C`) | — |
| `surfaceRaised` (yeni) | `#FFFFFF` + e2 gölge | — | `#2A2550` + 1 pt `#6A5FB8` | kenar/zemin 3,60 |
| `surfaceSecondary` | `#EFECFA` | — | `#24203F` | — |
| `border` | `#E4DEFF` | — | `#3A3466` | — |
| `text` / bg · surface | `#1B1530` | 16,26 · 17,55 | `#F2F0FA` | 17,01 · 15,40 |
| `textSecondary` / bg · surface | `#554D6B` | 7,32 · 7,89 | `#BDB7D4` | 9,95 · 9,00 |
| `textTertiary` / bg · surface | `#6B6385` | 5,19 · 5,60 | `#9C94B3` | 6,04 (surface) · 4,94 (raised) |
| `textTertiary` / surfaceSecondary | | 4,81 | | 5,39 |
| `primary` (metin) / bg · surface | `#5B52F0` | 4,98 · 5,37 | `#9D95FF` (eski `#8F89FF`) | 7,47 · 6,76 |
| `onPrimary` / `primaryFill` | `#FFFFFF` / `#5B52F0` | 5,37 | aynı | 5,37 |

Not: `primary` İris pastel üzerinde 4,38 → pastel üstünde İris ink kullanılır.
Rapor `textTertiary #7A7290` önermişti (zeminde ~4,2); `#6B6385` her yerde ≥ 4,5.
`border` değerleri dekoratiftir (şıklar metinle tanınıyor); 3:1 iddiası yok.

### 5.2 Kavram ve ödül aileleri

| Aile | Açık fill / ink | ink/fill | Açık line | Koyu fill / ink | ink/fill | Koyu line |
|---|---|---|---|---|---|---|
| İris (ders) | `#E9E5FF` / `#4B3FD9` | 5,68 | `#D4CCFF` | `#2A2455` / `#B7B0FF` | 7,20 | `#463E8C` |
| Gök (tekrar) | `#DDEBFF` / `#1A56BF` | 5,56 | `#BFD8FF` | `#132A47` / `#8DBBFF` | 7,37 | `#24497A` |
| Kayısı (Zorlu) | `#FFE6D1` / `#943F09` | 5,88 | `#FFD0AA` | `#3A2412` / `#FDBA8C` | 8,73 | `#6B4220` |
| Böğürtlen (Cümle Kur) | `#FBDDEE` / `#A3247A` | 5,40 | `#F6C2DF` | `#3A1631` / `#F59ACB` | 7,74 | `#6A2A5B` |
| Deniz yeşili (Havuz, Pekişti) | `#D3F2EE` / `#0B6560` | 5,82 | `#A9E6DE` | `#0E302D` / `#5EEAD4` | 9,60 | `#1D5A54` |
| Bal (puan) | `#FEF3C7` / `#92400E` | 6,37 | — | `#33270B` / `#FCD34D` | 10,14 | — |
| Kor (seri) | `#FFEDD5` / `#9A3412` | 6,38 | — | `#3A1E0E` / `#FDBA74` | 9,08 | — |
| Doğru (ayrılmış) | `#D1FAE5` / `#047857` | 4,84 | — | `#0F2A22` / `#34D399` | 7,95 | — |
| Yanlış (ayrılmış) | `#FEE2E2` / `#B42318` | 5,38 | — | `#3A1418` / `#F87171` | 5,87 | — |

- Pastel üzerinde `text` 14,3–15,4; `textSecondary` 6,27–6,66 (açık), 7,35–8,13 (koyu).
- Bal ve Kor mürekkepleri bugün `#B45309` / `#C2410C`: pastelde 4,51 / 4,52 (sınırda).
  Metin için koyulaştırıldı; bugünkü değerler yalnızca ikonda kalabilir.
- Pastel ile zemin arası 1,10–1,17 (açık), 1,22–1,35 (koyu): **line kenarı zorunlu.**

### 5.3 Gradyanlar

| Gradyan | Uçlar | Üstündeki öğe | Oran (zayıf uç) |
|---|---|---|---|
| Marka (mevcut) | `#4B3FD9 → #6A3FD8` | beyaz metin | 6,33 |
| | | `onBrandSecondary #E4E1FF` | 4,98 (design-system §2) |
| | | beyaz / %16 tint çip | 4,56 |
| | | altın `#F5C451` (yalnız grafik) | 3,89 |
| Kutlama (yeni) | `#5B3FD9 → #8B2F8F` | beyaz metin | 6,65 |
| | | `#E4E1FF` | 5,23 |
| | | beyaz / %16 tint çip | 4,75 |
| | | altın (grafik) | 4,08 |
| | | Kor ikon `#FED7AA` / tint · Bal `#FCD34D` / tint | 3,51 · 3,29 |

### 5.4 Tipografi, köşe, gölge, hareket

- Inter kalır. Eklenen: `display` 40/44, 800, letterSpacing −0,8 (halka içi sayı, kutlama);
  sayılarda `fontVariant: ['tabular-nums']`. Önerilen: `h4` 18 → 17/22, `label` 11 → 12/16.
  `maxFontSizeMultiplier`: display/h1 1,3; h2–h4 1,6; gövde sınırsız.
- Köşe: çip 10, satır/şık 16, kart 24, hero/panel 32, hap 999.
- Gölge (yalnız açık mod, `shadowColor #3E2FB8`): e1 y2/8/0,06 · e2 y8/24/0,10 ·
  e3 y16/40/0,14. Koyu modda gölge yok.
- `motion`: fast 150, base 220, slow 320, celebrate 600–900; giriş eğrisi
  `Easing.bezier(0.2, 0.8, 0.2, 1)`; basma yayı `Animated.spring` tension/friction eşdeğeri
  (Reanimated'ın damping 18 / stiffness 220 değerleri RN `Animated`'da
  `{ stiffness: 220, damping: 18, mass: 1 }` olarak da verilebilir).

### 5.5 Faz 1 sonucu (2026-12-12) — token v2 ve koyu flashcard arka yüzü

Bu bölüm §5.1–5.4'ün **uygulanan** hâlidir; çelişirse bu bölüm geçerlidir. Güncel tablo ve
oranlar `docs/design-system.md` §2–§4'te.

**Uygulananlar**
- **`theme.ts`:**
  - mor tonlu nötrler (§5.1 değerleri);
  - koyu `primary` `#9D95FF`;
  - `surfaceRaised`, `surfaceRaisedBorder`, `castsShadow`;
  - `family` ve `reward`;
  - `brand.celebrationGradient`;
  - `display` 40/44 (tabular), `h4` 17/22, `label` 12/16, `radius.chip` 10;
  - mor tonlu `shadows` (e1–e3) ve `elevation(theme, level)` (koyuda gölgesiz);
  - `motion` (slow 320, celebrate, enter, press).
  - `gold` ve `ringTrackOpacity` değişmedi.
- **Koyu flashcard arka yüzü:** `surfaceRaised` + `surfaceRaisedBorder` (`FlashcardScreen`
  arka yüz ve sarmalayıcı). Yerleşim, jest, öğrenme mantığı ve reklam akışı değişmedi.
- **Gölge kullanan üç modal** (Flashcard, Quiz, `MonetizationModals`) `elevation` ile
  çiziliyor. `GoalRing` giriş eğrisini `motion.enter`'dan alıyor (aynı değer).

**Tanımlı ama kullanılmayanlar** (ekranlar kendi fazında geçer):
- aileler, ödül renkleri, kutlama gradyanı;
- `display`, `radius.chip` / `lg` / `xl`;
- `motion.celebrate` / `press`.

**Ölçülen sonuç**
- Ortam: iPhone 17 Pro / iOS 26.5 simulator, JS-only lab, aynı fixture, açık/koyu,
  varsayılan/XXXL/AX5. Önce `c9f8359`, sonra Faz 1; 37 + 37 ekran görüntüsü.
- **Koyu arka yüz** (piksel ölçümü):
  - kenar/zemin **1,44 → 3,60:1**;
  - dolgu/zemin 1,11 → 1,35:1;
  - kart artık sayfadan açıkça ayrılıyor.
- **Açık arka yüz:** birebir aynı (`#FFFFFF` dolgu, `#E8E7F5` kenar). Değişen yalnızca
  zemin (`#F4F4F8` → `#F7F5FF`).
- **GoalRing:** 0/2, 1/2, tamam; hero ve düz; açık ve koyu sağlam. 12 pt "DERS" 72 pt halkada
  iz çizgisine değmiyor.
- **Diğer ekranlar** (Ana ekran ilk/ders sonrası, flashcard ön/arka, quiz soru/doğru/yanlış/
  yeniden soru, Results, Kelimelerim, Cümle Kur, İstatistik, Ayarlar, Premium): Faz 1'den
  gelen kırpılma, taşma, yeni satır kırılması ya da doğru/yanlış renk anlamı değişikliği yok.
- **Test:** `npm run test:theme` 210 kontrol (CI'da "Theme token tests"). Token'lardan önce
  yazıldı; eski değerlerde 89 kontrol başarısızdı. Mutasyon kontrolüyle kırmızıya
  düşebildiği doğrulandı.

**Bilerek yapılmayanlar**
- Açık mod flashcard'a e2 gölgesi (açık mod aynı kalsın diye; Faz 3).
- Kart köşesi 24'e geçiş (her ekran kendi fazında).
- §5.4'teki `maxFontSizeMultiplier` tavanları: design-system §3'teki ölçülmüş kurallarla
  çelişiyor, ekran fazlarında ölçülerek karar verilecek.
- Örnek cümlede hedef kelime vurgusu (Faz 3).
- `XPPopup`'ın sabit kodlu gölgesi.

**Açık kalanlar**
- **Koyu arka yüzde çip ve örnek kutusu gömük okunuyor.**
  - "isim" çipi (`primaryLight`) karta karşı 1,04; örnek kutusu (`surfaceSecondary`) 1,09.
  - Metinleri okunuyor (5,74 / 5,39).
  - Faz 3 flashcard yeniden tasarımında çip dolgusu ya da kenarı ele alınmalı.
- **AX5'te flashcard arka yüzündeki "pencil · isim" satırı görünmüyor.** Faz 1 öncesi de
  böyleydi; Faz 3.
- **AX5'te Ana ekran hero'su "Derse Başla"yı ilk görünümden çıkarıyor.** Faz 1 öncesi de
  böyleydi; Faz 4 (§6.5).
- **XXXL'de "Cümle Kur" ve "Kelimelerim" sekme etiketleri birbirine çok yakın.** Faz 1
  öncesi de böyleydi.
- **Ölü token'lar ve ölü ekran** (`primaryMid`, `secondary`, `accent`, `cardShadow`,
  `overlay`; `DiscoverWordsScreen`) silinmedi, yalnızca raporlandı.

**Doğrulanmayanlar**
- Gerçek cihaz, VoiceOver, haptik ve performans.
- Reduce Motion açıkken tekrar bakılmadı: `GoalRing`'in o yolu değişmedi, Faz 0'da doğrulandı.
- Küçük ekran (gerçek iPhone SE @2x ya da 375 pt simulator) Faz 1'de çalıştırılmadı.

---

## 6. `GoalRing`

### 6.1 Neyi ölçer — karar gerekiyor

| Seçenek | Halka | Artı | Eksi |
|---|---|---|---|
| **A (önerilen) — ders** | `lessonsDone / dailyLessonGoal` (ücretsiz 2) | Ürün kuralıyla birebir: "günlük dersler bitince kutla". Yanlışı olan da kapatır | Kelime sayısı halkada değil → halkanın altında "Doğru bildiğin: N" |
| B — doğru bildiğin kelime | `dailyProgress / 10` | Bugünkü hedef anlamı korunur | Yanlışı olan kullanıcı kutlamaya hiç ulaşmaz; dürüst ama cezalandırıcı |
| C — tanıştığın kelime | bugün gösterilen kelime / 10 | Her zaman kapanır | "Gördüm" ödüllendirilir; öğrenme iddiasına yakın durmaz |

### 6.2 Veri kaynağı (`AppState`, `src/context/AppContext.tsx`)

- `dailyProgress` (`:57`) — bugün ilk denemede doğru (Doğru bildiğin, gün içi).
- `dailyLearnedIds` (`:61`) — çift sayımı önler.
- `dailyBaseSessionStarted` / `dailyBonusSessionStarted` / `dailyLessonBonusClaimed`
  (`:121`, `:138`, `:127`) — bugün yalnızca **başlatılan** oturumları biliyor.
- `activeLesson` (`:155`) — sürmekte olan ders.
- **Eksik:** "bugün **biten** ders sayısı". Sprint A günde iki dersi getirirken bir sayaç
  ekleyecek; adı Sprint A'da belirlenecek (ör. `dailyLessonsCompleted`, `FINISH_LESSON`'da
  artar, `CHECK_NEW_DAY`'de sıfırlanır). Seçenek A buna bağlı. Hedef sabiti de Sprint A'nın
  (ör. `FREE_DAILY_LESSONS = 2`, `src/utils/monetization.ts`).
- Bonus (+5): halkaya üçüncü segment eklenmez; halkanın yanında "+5 bonus" çipi
  (`dailyLessonBonusClaimed`).

### 6.3 Çizim — SVG olmadan

`react-native-svg` yok. İki View tekniği:

1. **Segmentli halka (önerilen; segment sayısı 1, 2 ya da 4):** `size × size` kare,
   `borderRadius: size/2`, `borderWidth: stroke`, tüm kenarlar `track` rengi. Her segment
   aynı boyutta mutlak konumlu ikinci bir halka: 2 segmentte sağ yarı = `borderTopColor` +
   `borderRightColor` dolgu, diğerleri `transparent`, `transform: [{ rotate: '-45deg' }]`;
   sol yarı = `borderBottomColor` + `borderLeftColor`, aynı dönüş. Uçlar radyal kesik
   (yuvarlak uç yok). **Doğrulanmadı:** iOS'ta farklı renkli kenarların yuvarlatılmış
   köşede 45°'lik birleşimi bu tekniğin varsayımı; 30 dakikalık bir simulator spike'ı gerekir.
2. **Sürekli halka (Seçenek B/C için):** iki yarım kap (`width: size/2`,
   `overflow: 'hidden'`), her birinde yarım-halka; `rotate` 0 → 180° `Animated`, native
   driver. Bilinen RN deseni; %50'yi geçince ikinci yarı döner.
3. **Yedek — nokta halkası:** 10 (ya da 2×5) nokta `Math.cos/sin` ile mutlak konumlu;
   her durumda çalışır, en az "premium" görünen.

Hiçbiri olmazsa `react-native-svg` yeni bağımlılık olarak onaya gelir (§7).

### 6.4 Görünüm

| Bağlam | size / stroke | track | dolgu | tamam |
|---|---|---|---|---|
| Hero (gradyan) | 72 / 8 | `rgba(255,255,255,0.22)` | `#FFFFFF` | 2 pt altın `#F5C451` dış çerçeve + merkezde `checkmark` 28 pt |
| Düz yüzey | 56 / 6 | `border` | `primary` | aynı, altın yerine `primary` (altın mor zemin dışında yok) |

Merkez metin: `display` sayı ("1/2", tabular) + `label` "DERS". XXL: 1,3 ile sınırlı;
halka 56'ya iner. Erişilebilirlik §2.3. Reduce Motion: segment anında dolu.

### 6.5 Faz 0 sonucu (2026-12-12) — simulator'da doğrulandı

Bu bölüm §6.3–6.4'ün **ölçülen** hâlidir; çelişirse bu bölüm geçerlidir. Kanıt: iPhone 17 Pro /
iOS 26.5 simulator, açık/koyu, varsayılan/XXXL/AX5, 375 pt genişlik, Reduce Motion açık/kapalı.

- **Kod:** `src/utils/goalRing.ts` (saf model; `scripts/srs-test.ts` GR1–GR5 gerçek reducer
  akışıyla) + `src/components/GoalRing.tsx` (sunum). Henüz hiçbir ekrana bağlı değil (Faz 4).
- **§6.3/1 reddedildi.** `borderTop` + `borderRight` + `rotate(-45deg)` sağ yarıyı değil **üst
  yarıyı** boyadı; kenar rengi segmentler arasında boşluk üretemediği için 0/2 düz bir halka
  gibi görünüyor; saat 12'deki renk birleşiminde saç teli dikiş var.
- **Seçilen teknik:** §6.3/2'nin yarım-pencere döndürmesi, segment başına bir yay, yuvarlak
  uçlar, `View` + `Animated` (native driver). Boşluk = çizgi × 0,5. Boş segment hiç çizilmez
  (uç noktası bile; aksi hâlde sahte ilerleme gibi okunuyor). Hero izi opak beyaz, tek katmanda
  `brand.ringTrackOpacity` (%22) ile soluklaştırılır; parça parça yarı saydam çizim uç
  bindirmelerinde koyu lekeler bıraktı.
- **Ölçü düzeltmeleri:**
  - Sayı `display` 40/44 değil, boyut × 0,36 (72'de 26 pt). `/2` boyut × 0,2, `label` "DERS".
    56'nın içi 44 pt, 40'lık sayı sığmaz.
  - 64 pt altında "DERS" çizgiye değdi; 56'lık düz halkada yalnızca sayı var. Birimi yanındaki
    metin söylemeli.
  - **XXL'de halka küçülmez, büyür:** metinle aynı 1,3 sınırına kadar (72 → 94 pt). Belgedeki
    "56'ya iner" XXXL'de "DERS"i dolguya bindirdi.
  - Düz iz `border` değil, `primaryLight`. Dolgu/iz oranı açıkta 4.55, koyuda 5.05; gri
    `border` mor dolgunun yanında kopuk duruyor.
  - Altın çerçevenin yeri her durumda ayrılır (kutu = boyut + 8), tamamlanınca düzen kaymaz.
- **Hareket:** dolma 300 ms, boşluk kapanması, sayı söner, onay + çerçeve gelir. Toplam ≈ 850 ms,
  yalnızca bağlıyken gerçekten artan değerde. Gün sıfırlanması, hedef değişimi ve hedef üstü
  (2 → 3) anında ve kutlamasız. Reduce Motion: tek karede.
- **Erişilebilirlik:** tek öğe, etiket "Günlük ders hedefi", değer Türkçe cümle ("2 dersten 1
  tanesi tamamlandı"); rakam, "DERS" ve ikon ayrı okunmuyor. RN `progressbar` iOS'ta
  `UpdatesFrequently` özelliğine eşlenir, iOS'ta ayrıca "ilerleme çubuğu" denmez.
- **Açık kalanlar (Faz 4):**
  - Premium hedefi kodda **1** (`dailyGoal`, FL7 testi), bu belge 2 diyor (§2.3, §8.1). Ürün
    kararı gerekiyor.
  - Hedef üstü (`extra`) için "+1 çipi" çizilmedi.
  - Erişilebilirlik boyutlarında hero'da halka selamlamanın altına inmeli.
  - Düz yüzeyde tamam durumu (halka + aynı renk çerçeve) 56 pt'de hedef tahtası gibi
    okunuyor. Çerçeve yalnız hero'da kalabilir.
  - **Faz 1'de eklenenler.** Koddan okundu, cihazda gözlenmedi. Bağlarken Faz 4 çözer;
    Faz 1'de `GoalRing` refactor edilmedi.
    - **Gerçek hedef ile çizilebilir segment ayrı tutulmalı.** `goalRingModel` hedefi
      `[1, MAX_SEGMENTS = 4]` aralığına kırpıyor (`src/utils/goalRing.ts:29`). Gerçek hedef
      5 olsa bile 4. derste `complete` olur ve "Hedef tamam" der. Bağlanırken ya hedef ≤ 4
      garanti edilmeli ya da tamamlanma kırpılmış değere değil gerçek hedefe göre
      hesaplanmalı.
    - **Geçersiz hedef sahte tamamlanma üretmemeli.** 0, negatif ya da `NaN` hedef 1'e
      kırpılıyor; tek bir ders halkayı "tamam" yapıyor ve altın çerçeveyi açıyor. Geçersiz
      hedefte halka tamamlanma göstermemeli.
    - **Hedef üstü gerçek sayı korunmalı.** Model bugün koruyor: `extra = finished - done`,
      tamam durumunda erişilebilirlik değeri gerçek sayıyı söylüyor ("Hedef tamam, 3 ders
      tamamlandı"). Bağlarken bu sayı kırpılmamalı; "+1 çipi" hâlâ çizilmedi (yukarıda).
    - **Kutlamayı yalnızca gerçek ve görülen olay tetiklemeli.** `GoalRing.tsx:86`
      "büyüdü" kararını yalnızca önceki ve şimdiki değeri karşılaştırarak veriyor.
      - `RESTORE_PROGRESS` (yedekten geri yükleme) bağlıyken değeri artırırsa dolma ve
        kutlama oynar.
      - Ana ekran tab yığınında bağlı kaldığı için, başka ekranda biten ders kutlamayı
        görünmeden oynatır.
      - Bağlarken ekran odağı ve olay kaynağı (gerçek ders bitişi) kontrol edilmeli.
    - **Erişilebilirlik boyutlarında hero yerleşimi.** Faz 1 baseline'ında Ana ekran
      hero'su AX5'te tüm görünümü kaplıyor ve "Derse Başla" ilk ekranda görünmüyor (Faz 1
      öncesi de böyleydi, simulator'da gözlendi). Halka eklenince bu daha da sıkışır.
    - **Boş iz ile zemin ayrımı yeniden değerlendirilmeli.** Düz iz (`primaryLight`) /
      `surface` iki temada da 1,18:1 (hesap). İzin kendisi dekoratif; dolgu/iz oranı
      açıkta 4,55, koyuda Faz 1'den sonra **5,74** (eski 5,05). Boş halkanın kartta
      seçilebilir olup olmadığı bağlandığı yüzeyde ölçülmeli.
    - **Premium hedefi 1 ile 2 çelişkisi** açık (yukarıda). Faz 1 hedefi değiştirmedi.
  - **Faz 4'te kapandı (2026-12-13).** Hepsi bağlanırken çözüldü; ayrıntı §2.7.
    - Hedef: free 2, Premium 1 (ürün kararı; kod zaten böyleydi).
    - Gerçek hedef ve çizilen segment ayrı: `goalRingModel` en çok 4 segment çizer, ama
      tamamlanmayı gerçek hedefe göre verir; 4'ten büyük hedef 4. derste "tamam" demez.
    - Geçersiz hedef (0, negatif, `NaN`): `target 0`, asla tamam değil, "Günlük hedef
      bilinmiyor" okunur.
    - "+N ders" çipi çizildi; halkanın erişilebilirlik değeri gerçek sayıyı söyler.
    - Kutlama yalnızca Quiz'in işaretlediği gerçek ders bitişi ana ekrana dönüşte
      görüldüğünde (`src/utils/goalFeedback.ts`); yedekten dönüş, gün değişimi, Premium
      değişimi ve yeniden mount yeni durumu animasyonsuz gösterir.
    - AX5: hero sıkışık düzende (halka solda, 56 pt), plan kartının birincil butonu ilk
      ekranda (5 durumda ölçüldü).
    - Boş iz: düz halka yalnızca kutlama sırasında (hedef tamam) görünür, yani boş düz iz
      hiç çizilmez; 1,18 oranı pratikte görünmez.

---

## 7. `WeekStrip`

- **Pencere:** son 7 gün, bugün en sağda (takvim haftası Pazartesi sıfırlanınca çoğu gün
  "gelecek" görünür; kayan pencere daha dürüst). Etiketler `Pt Sa Ça Pe Cu Ct Pz`,
  `label` 12/16, 1,3 sınır.
- **"Çalışılan gün" tanımı:** serinin tanımıyla aynı — o gün bir test bitti
  (`UPDATE_STREAK`, `finishQuiz`'de, `QuizScreen.tsx:313`). İki farklı "gün" tanımı olmaz.
- **Durumlar (32 pt daire):** yapıldı = Kor dolgu + `checkmark` 14; bugün (henüz değil) =
  2 pt `primary` halka, kalın etiket; bugün yapıldı = Kor dolgu + halka; yapılmadı = 1 pt
  `border` boş daire; hero içinde renkler `onBrand` tonlarıyla (yapıldı: beyaz dolgu, Kor
  ikon `#9A3412`).
- **Veri v1 (yeni alan yok):** `streak` + `lastStudyDate` (`AppContext.tsx:30-31`). Seri
  koşusu = `lastStudyDate`'ten geriye `streak` gün → kesin "yapıldı". Koşunun hemen önceki
  günü kesin "yapılmadı" (yoksa seri daha uzun olurdu). Daha eski günler **bilinmiyor**: v1
  bunları "yapılmadı" diye çizemez; nötr nokta olarak çizer ve VoiceOver özetinde yalnızca
  koşuyu söyler. Dürüst ama eksik.
- **Veri v2 (önerilen):** yeni kalıcı alan `studyDays: string[]` (yerel gün dizgileri, en
  fazla 35), `UPDATE_STREAK`'te eklenir, `RESET_PROGRESS`'te temizlenir;
  `progressMigration.ts`'de şema artışı, eski veride v1 türetmesiyle doldurulur. Reducer +
  şema değişikliği → onay; `npm run test:srs` ile göç testi.
- **Kutlama:** 7 günün hepsi doluysa şerit bir kez Kor parıltısı (opaklık 0 → 1 → 0,
  celebrate 700); Reduce Motion: statik.
- **Yeniden kullanım:** aynı bileşen İstatistik ekranının tepesine (rapor §5, ayrı iş).
- **Faz 4'te uygulanan v1 (2026-12-13):** `src/utils/weekStrip.ts` (`weekStripModel`),
  `src/components/WeekStrip.tsx`. Yukarıdan farkları:
  - Yalnızca üç durum: yapıldı, bugün, bilinmiyor. Koşunun önceki günü de "bilinmiyor"
    çizilir (seri bir yedekten dönebilir; "yapılmadı" iddiası yok).
  - Yapıldı = dolu disk + `checkmark` 16; bugün = 2 pt halka; bilinmiyor = 6 pt nokta.
  - Tüm şerit tek erişilebilir öğe: "Son 7 gün. Son 7 günde N gün çalıştığın biliniyor.
    Bugün çalıştın / henüz çalışmadın."
  - 7/7 parıltısı yapılmadı (kapsam dışı). `studyDays` eklenmedi.

---

## 8. Onay gerektirenler

| Konu | Neden onay | Öneri |
|---|---|---|
| `theme.ts` token v2 | `src/` değişikliği; her ekranın görünümü değişir | Faz 1 |
| Yeni kalıcı alanlar: `studyDays`, `goalCelebratedDay`; Sprint A'nın ders sayacı | Reducer + şema/göç | v2 WeekStrip ve kutlama paneli için |
| "Bitir ve Teste Geç" kaldırma, "Atla" → "Teste geç" | Davranış + metin | §3.3 |
| Interstitial'ın flashcard → quiz arasından tamamen çıkması | Gelir etkisi | Results sonrası |
| Metin: hero notu → "Nasıl sayılır?"; "Türkçesi hangisi?"; yeniden soru "Puan yok"; bonus satırına "Reklamlı" etiketi; Premium satırı "Daha uzun dersler, AI cümle analizi"; kutlama paneli metni | Ürün metni | Hepsi §1 terimleriyle |
| Premium satırını ilk gün gizleme kuralı | İlk gün tanımı: `isNewUser` ya da `streak === 1 && lastStudyDate === bugün` (dönen kullanıcıda da gizler; zararsız) — kesin tanım yeni alan ister | Yaklaşık kural |
| Koyu modun sistemi izlemesi | Sprint A'da paralel olarak ekleniyor (`ThemePreference` `'system' \| 'light' \| 'dark'`, `theme.ts` çalışma kopyasında) | Bu belge her iki modu da tanımlıyor; ek karar gerekmiyor |
| Kaydırma yönünü çevirme | Alışkanlık | Önermiyorum (§3.4 B) |
| `react-native-svg` | Yeni bağımlılık | Yalnızca halka spike'ı başarısız olursa |
| Reanimated'ın ilk kullanımı | Mimari | Gerek yok; `Animated` yeterli |

Varlık (asset) gerekmiyor: illüstrasyon, maskot, font yok. İkon değişiklikleri kurulu
pakette (`flag`, `fire`, `sparkles`).

### 8.1 Ürün sahibi kararları (2026-12-10)

Bu kararlar kaydedildi; **UI/UX 2.0 kodlaması henüz başlamadı**. Uygulama §9'daki
fazlarla, her faz ayrı PR olarak yapılacak.

| Konu | Karar |
|---|---|
| `GoalRing` ölçüsü | Halka **günlük tamamlanan ders sayısını** ölçer: `0/2`, `1/2`, `2/2` (`FREE_DAILY_LESSONS`). İlk denemede doğru bilinen kelime hedefi **ayrı bir metrik** olarak korunur; halkayla birleştirilmez. |
| `WeekStrip` verisi | Gerçek çalışma günlerini kaydeden **sınırlı** bir `studyDays` alanı onaylandı (§9 Faz 5). Eski verilerden bilinmeyen günler **uydurulmaz**: alan ilk kayıttan itibaren dolar, geçmiş günler boş gösterilir. |
| Flashcard alt butonu | Büyük "Bitir ve Teste Geç" butonu **kaldırılır**; üstteki erişilebilir "Teste Geç" seçeneği **korunur** (§3.3). |
| Ayarlar'daki Premium satırı | **Kalır.** |
| Interstitial konumu | Results sonrası konum **kabul edildi**. İlk oturumdan çıkışta ve yanlış kelime tekrarında reklam **gösterilmez** — Sprint A'da uygulandı ve `test:ads` ile korunuyor (`resultsExitEndsFirstSession`, `adBreakAllowed`). |

Yukarıdaki tablonun "Bitir ve Teste Geç", interstitial ve `studyDays` satırları bu
kararlarla kapanmıştır; diğer satırlar (token v2, metinler, Premium'u ilk gün gizleme)
hâlâ faz bazında onay bekler.

## 9. Aşamalı uygulama planı

Önkoşul: Sprint A birleşmiş olmalı (`HomeScreen`, `QuizScreen`, `FlashcardScreen` onun
üzerinde değişiyor; paralel düzenleme yok).

| Faz | İçerik | Efor | Risk | "Bitti" ölçütü |
|---|---|---|---|---|
| 0 | Halka spike'ı (§6.3/1) — tek bileşen, simulator'da açık/koyu/XXL | S | düşük | Ekran görüntüsünde 0/2, 1/2, 2/2 doğru; başarısızsa C ya da onay |
| 1 | Token v2 (`theme.ts`) + design-system §2/§3 güncellemesi + koyu flashcard arka yüzü | S–M | orta (görsel, tüm ekranlar) | `npx tsc --noEmit` temiz; mobile-qa turu: `10, 32, 71, 86, 16, 73, 21, 23, 74, 89` aynı fixture ile önce/sonra |
| 2 | Quiz (§4) | S | düşük | tsc; `npm run test:quiz` (mantık değişmediği için aynı sonuç); `21/22/23/74/89` yeniden; +N şıktan yükseliyor |
| 3 | Flashcard (§3), onaylı buton değişikliğiyle | S–M | düşük–orta | tsc; `16/17/72/73` yeniden; VoiceOver eylemleri erişilebilirlik ağacında görünüyor (VoiceOver'ın kendisi simulator'da test edilmez) |
| 4 | Ana ekran (§2): hero + GoalRing + WeekStrip v1 + plan kartı + pratik ızgarası + Premium satırı + kutlama paneli | M–L | orta | tsc; `10/32/71/86/88` durumları + "günlük dersler bitti" durumu; ilk oturumda Premium/reklam yok |
| 5 | `studyDays` (WeekStrip v2) + `goalCelebratedDay` | S | orta (şema) | `npm run test:srs` + yeni göç testi önce kırmızı, sonra yeşil |

Her faz ayrı PR; her görsel adım önce simulator'da, sonra cihazda (haptik yalnızca cihazda
doğrulanır).

**Durum (2026-12-13):** Faz 0–3 `main`'de (Faz 3: PR #20, `ff21167`). Faz 4 ayrı draft PR
(`feat/ui2-phase4-home`), sonuç §2.7. Faz 5 (`studyDays`, `goalCelebratedDay`) yapılmadı;
Faz 4 kutlamayı oturum içi bellekle tekrar etmez, bu yüzden Faz 5 artık zorunlu değil,
yalnızca uygulama yeniden başlatıldıktan sonraki davranış ve WeekStrip'in "bilinmiyor"
günleri için gerekir.
