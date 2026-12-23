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
- **Şapka (â, î, û) — karar: TDK madde başı (çekirdek 3, 2026-12-20).** Bir kelimenin şapkalı
  yazılıp yazılmadığına **TDK Güncel Türkçe Sözlük'teki madde başı** karar verir
  (sozluk.gov.tr), kural ezberi değil: `dükkân`, `hikâye`, `rüzgâr`, `kâğıt`, `kâse`,
  `güzergâh`, `hükûmet`, `dâhil`, `hâkim` (egemen), `hâl` (durum: `hâle gelmek`, `hâlinde`,
  `ruh hâli`), `resmî`, `tarihî`, `madenî`, `merkezî`; ama TDK'de şapkasız olanlar şapkasız
  kalır: `mali`, `tıbbi`, `siyasi`, `tesadüfi`, `alaka`, `nihai`. Anlam ayrımına dikkat: iyelik
  ekli `resmi` (resim), `tarihi` (tarih), `merkezi` (merkez); `hal` (pazar, çözüm), `hakim`
  (bilge). Kelime **paketin tamamında** aynı yazılır; yeni satır da bu listeye uyar. Listede
  olmayan bir kelime için TDK'ye bakılır; doğrulanamıyorsa mevcut yazım korunur ve bulgu olarak
  kaydedilir.

## 5. Quiz dengesi

- Anlam uzunluğu aynı seviyedeki diğer anlamlardan belirgin şekilde uzun olmamalı (yanlış
  seçenekler tek kelimeyken doğru cevap iki kelimelik liste olmamalı).
- Aynı dilde aynı anlamı paylaşan sense'ler (`temel`, `ağ`) hata değildir; quiz bunları aynı
  soruya koymaz. Yine de daha belirgin bir karşılık varsa o tercih edilir.
- **Tür (`pos`) dilbilgisel olarak doğru olandır; testi geçmek için yanlış tür tutulmaz.**
  Quiz yanlış seçenekleri önce aynı türden seçer; bir türün yeterli adayı yoksa (bugün tek
  `preposition`: 876 throughout) güvenli bir yedek havuzdan diğer türlere geçer. Sözleşme
  (`test:quiz`): aynı türden en az 3 adayı olan her hedefte tür dışı seçenek **0** (G6); kıt
  türde 4 farklı seçenek, tek doğru cevap ve var olan aynı tür kelimelerin önce kullanılması
  (G5b). Türler: `noun`, `verb`, `adjective`, `adverb`, `preposition`, `phrase`, `other`.

## 6. İnceleme ve durumlar

- Satır durumları: `pending → generated → reviewed`, ayrıca `rejected`.
- **`reviewed` yalnızca gerçek insan incelemesidir.** AI incelemesi batch klasöründe
  `review-ai*.json` dosyasına yazılır; satırı `reviewed` yapmaz, `reviewer` alanına isim
  yazılmaz. Bir staging satırı yalnızca `npm run staging:review -- <batch> <senseId>
  --reviewer "<ad>"` ile `reviewed` olur: inceleyici adı (AI/model adları reddedilir),
  `reviewedAt` ve satırın o anki `contentHash`'i yazılır; içerik sonra değişirse
  `CHANGED_AFTER_REVIEW`. Paketlerde `reviewed`/`verified` satır insan `reviewer` ister
  (`REVIEWER_MISSING`, `REVIEWER_AI`). İnceleme sayfalarındaki insan kararlarının üzerine
  script yazmaz.
  **Sınır:** `reviewer` bir *beyandır*, kimlik kanıtı değil. AI adı kontrolü (aksan, tam
  genişlik ve Kiril/Yunan benzer harfler katlanarak) dürüst hatayı yakalar; elle yazılmış bir
  `batch.json` satırı yeniden hesaplanmış hash ile yine geçer. Denetim izi **git yazarlığıdır**
  (imzayı hangi commit'in, kimin eklediği). CODEOWNERS veya zorunlu imza yok; kurulmuş gibi
  gösterilmez. Liste reddetmeye meyillidir: adı listedeki bir kelimeyle aynı olan kişi
  (ör. "Ai") daha uzun bir biçimle imzalar.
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
  yazılır. `id`, `senseId` ve `lemma` değişmez (başka kelime = yeni id). **Dil paketlerinde**
  (TR hariç) her değişiklik `content/packs/<lang>/changes.csv`'ye yeni `packVersion` ile yazılır
  (3B.2.1, `docs/vocabulary-pipeline.md` §6); kayıt yalnızca eklenir, hatalı kayıt metni
  `content/core/changes/ERRATA.md`'de düzeltilir. `test:language`
  parmak izi değişirse eski ve yeni değer, değişen alanlar ve gerekçe test dosyasına geçmişiyle
  yazılır.
- **Satır sırası:** paket `senses.csv` satırları `content/core/senses.csv` sırasındadır
  (`ROW_ORDER`); sırayı yalnızca `npm run pack:sort` düzeltir.
