# İçerik Üretim Standartları (Phase 3B.1)

Kabul: ürün sahibi, 2026-12-17 (Phase 3B.1 talimatı). Bu belge **her** yeni veya düzeltilen
içerik satırı için geçerlidir: çekirdek (İngilizce) ve tüm dil paketleri. Teknik kontroller
(`staging:validate`, `pack:validate`) bu kuralların bir kısmını yakalar; geri kalanını yalnızca
inceleme yakalar. Şema kontrolü kalite kanıtı değildir.

## 1. Sense

- **Bir Sense ID = bir temel anlam.** Gloss, İngilizce örnek ve her dildeki anlam **aynı**
  sense'i anlatır. Örnek cümle o sense'te kullanılmamışsa satır hatalıdır.
- **Virgüllü anlam listesi yok.** Hedef dildeki anlam tek bir karşılıktır (`ağ`, `memnun
  etmek`). İki karşılık gerçekten eşdeğer ve ikisi de gerekliyse yine de tekini seç; quizde
  uzun seçenek cevabı ele verir. Parantez içi açıklama da kullanılmaz.
- **İkinci anlam** altyapıda ayrı bir id ile desteklenir (aynı lemma, farklı sense; her iki
  sense'in gloss'u dolu ve farklı olmalı). İlk 3.000 kelimelik hedefte ikinci anlam yalnızca
  öğretim açısından gerçekten gerekliyse üretilir; varsayılan "lemma başına bir sense".
- Kelime türü (`pos`) örnekteki kullanımla aynı olmalı (`advance` fiil ise örnekte fiil).

## 2. İngilizce (çekirdek)

- **Amerikan İngilizcesi** esastır: yazım (`center`, `favorite`, `organize`, `traveler`,
  `practicing`) ve sözcük seçimi (`vacation`, `apartment`, `math`).
- **Gloss:** sense'i belirginleştiren kısa İngilizce açıklama. Hedef 4–14 kelime, tek cümle
  parçası, nokta yok. Başlık kelimenin kendisini (veya türevini) kullanmaz. Öğrencinin
  anlayacağı basit kelimeler. Örneğe uymalı.
- **Örnek cümle:** özgün, kısa (hedef 6–14 kelime, en çok 18), doğal, günlük kullanıma uygun.
  Başlık kelimeyi öğretilen sense'te içerir. Kısaltma (`don't`) kullanılmaz (mevcut stil).
  Özel isim, marka, hassas konu (siyaset, din, şiddet ayrıntısı, cinsellik) yok.
- **CEFR:** AI tahminidir (`cefrBasis=ai-estimate`). Doğrulanmış akademik seviye gibi
  sunulmaz; arayüzde "yaklaşık" olarak belirtilir. CEFR-J yalnızca referanstır.

## 3. Özgünlük

- Gloss ve örnek **yayımlanmış sözlüklerden kopyalanmaz** ve onlara bakarak yeniden
  yazılmaz (Oxford, Cambridge, Longman, Collins, Merriam-Webster, Macmillan, WordNet,
  Wiktionary). Model, tanımı kendi kelimeleriyle ve örnek cümleye bakarak kurar.
- Bilinen bir sözlük tanımına benzediğini fark eden üretici veya inceleyici satırı işaretler
  ve yeniden yazar.
- Kısa tanımlarda tesadüfi benzerlik doğaldır (`a large animal that …`). Benzerlik skoru tek
  başına ihlal kanıtı değildir; düşük skor da özgünlük kanıtı değildir.
- Otomatik benzerlik kontrolü yalnızca **yasal olarak kullanılabilen** bir karşılaştırma
  korpusuna karşı yapılır. Ticari sözlükler toplu indirilmez. Korpus yoksa "otomatik
  özgünlük kontrolü yapıldı" denmez.

## 4. Hedef diller

| Dil | Standart |
|---|---|
| `tr` | Güncel İstanbul Türkçesi, TDK yazımı (`askerî`, `hâlâ`). Fiiller `-mak/-mek`. |
| `es` | **Nötr Latin Amerika** İspanyolcası (es-419). İspanya'ya özgü sözcük ve yapı yok (`coche`, `ordenador`, `vosotros`, `en directo`, `conducir` yerine `manejar`, `piso`); belirli bir ülkeye özgü argo da yok. |
| `pt-BR` | Brezilya Portekizcesi standardı. |
| `fr`, `de` | Doğal, güncel standart dil; bölgesel veya eski biçim yok. |

- Anlam: tek karşılık, sense'e tam uyar; çok dar (`balık ağı` → `ağ`) veya çok geniş değil.
- Örnek çevirisi anlamı korur: ilgi cümlesi kapsamı, kim-ne-yaptı, zaman ve olumsuzluk.
- **Şapka (â, î, û) — ertelenmiş karar.** Mevcut TR paketi şapkasız yazıyor (`resmi`, `merkezi`,
  `kağıt`). TDK yazımına geçiş paket genelinde **tek seferlik** bir karardır; o karara kadar
  satır satır şapka eklenmez veya kaldırılmaz (paket içinde karışık yazım oluşmasın). Anlam
  ayırt eden `kâr` ve `hâlâ` istisnadır. Yalnızca şapkadan ibaret bir düzeltme önerisi bulgu
  olarak kaydedilir.

## 5. Quiz dengesi

- Anlam uzunluğu aynı seviyedeki diğer anlamlardan belirgin şekilde uzun olmamalı (yanlış
  seçenekler tek kelimeyken doğru cevap iki kelimelik liste olmamalı).
- Aynı dilde aynı anlamı paylaşan sense'ler (`temel`, `ağ`) hata değildir; quiz bunları aynı
  soruya koymaz. Yine de daha belirgin bir karşılık varsa o tercih edilir.
- **Tür (`pos`) değişikliği quiz değişmezini korumalı:** quiz yanlış seçenekleri aynı türden
  seçer ve her tür için en az 3 aday gerekir (`test:quiz` G6). Havuzda tek örneği olacak bir
  türe (ör. `other`/edat) geçiş yapılmaz; dilbilgisel olarak daha doğru olsa bile bulgu olarak
  kaydedilir (876 throughout).

## 6. İnceleme ve durumlar

- Satır durumları: `pending → generated → reviewed`, ayrıca `rejected`.
- **`reviewed` yalnızca gerçek insan incelemesidir.** AI incelemesi batch klasöründe
  `review-ai*.json` dosyasına yazılır; satırı `reviewed` yapmaz, `reviewer` alanına isim
  yazılmaz.
- `rejected`: satır kullanılmayacak. Id defterde batch'e ayrılmış kalır, **asla başka kelimeye
  verilmez**; promotion'da emekli edilir. Aynı aday yeniden üretilecekse aynı id ile
  `pending`'e döner ve `generated` olur; farklı bir kelime için yeni id alınır.
- Mevcut 1.000 kelimede öğretilen anlamın esaslı değişmesi gerekiyorsa otomatik yapılmaz;
  ayrı bulgu olarak raporlanır (kullanıcı ilerlemesi id'ye bağlıdır).
- **Öğretilen anlam = `lemma` + hedef dil anlamı.** Anlam geçerliyse örnek ve gloss ona
  hizalanır; aynı anlam içinde daha doğru bir karşılık seçmek düzeltmedir, farklı bir anlama
  geçmek bulgudur.
- **Mevcut satırda her değişiklik kayıtlıdır:** `coreVersion` artar ve her alan değişikliği
  `content/core/changes/<coreVersion>.csv`'ye eski değer, yeni değer, gerekçe ve yöntemle
  yazılır. `id`, `senseId` ve `lemma` değişmez (başka kelime = yeni id). `test:language`
  parmak izi değişirse eski ve yeni değer, değişen alanlar ve gerekçe test dosyasına geçmişiyle
  yazılır.
