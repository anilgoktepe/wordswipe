# Dil Mimarisi — Phase 2 Tasarımı

**Durum:** tasarım. Phase 1'de yalnızca iki küçük parça uygulandı (§ 5). Beş dilin içeriği,
dil seçici ve veri migrasyonu **Phase 2–3'ün işidir**.

Üç ayrı dil kavramı vardır ve birbirine bağlanmaz:

| Kavram | Örnek | Bugün |
|---|---|---|
| **Arayüz dili** (UI) | Düğme metinleri | Türkçe (`UI_LANG = 'tr'`) |
| **Ana dil** (anlamların dili) | "house" → "ev" / "casa" | Türkçe (tek dil) |
| **Öğrenilen dil** | İngilizce kelime, örnek cümle | İngilizce |

Arayüzü İngilizce, anlamları Türkçe olan bir kullanıcı geçerli bir durumdur.

---

## 1. Hedef veri modeli

```ts
/** Bir İngilizce kelimenin bir anlamı. Dil değişince id değişmez. */
interface LexemeSense {
  id: number;                 // Stabil. Bugünkü Word.id ile AYNI sayı (geri uyum, § 3).
  lemma: string;              // İngilizce lemma: "house"
  pos: PartOfSpeech;          // noun | verb | adjective | adverb | phrase | other
  senseId: string;            // "house.n.1" — aynı lemmanın farklı anlamlarını ayırır
  level: 'easy' | 'medium' | 'hard';
  cefr?: CEFRLevel;
  example: string;            // İngilizce örnek cümle
  topic?: WordTopic;
  source: ContentSource;      // § 2
}

/** Bir anlamın bir dildeki karşılığı. Dil paketinde durur, çekirdekte değil. */
interface SenseTranslation {
  senseId: string;
  lang: 'tr' | 'es' | 'pt-BR' | 'fr' | 'de';
  meaning: string;            // "ev"
  exampleTranslation?: string;
  status: 'draft' | 'reviewed' | 'verified';   // yalnızca 'verified' yayına girer
  source: ContentSource;
}

interface ContentSource {
  name: string;               // "NGSL 1.2", "elle — editör X", ...
  licence: string;            // SPDX kimliği veya açık metin; boş = yayın blokeri
  attribution?: string;
}

interface LanguagePack {
  lang: SenseTranslation['lang'];
  packVersion: string;        // "tr-2027.01.0"
  coreVersion: string;        // uyumlu olduğu LexemeSense sürümü
  translations: SenseTranslation[];
}
```

**Anlam çakışmaları** (`docs/content-inventory.md`: 83 grup, 173 kelime) bu modelde dil
bazlıdır: "house" ve "home" Türkçede ikisi de "ev", İspanyolcada "casa" / "hogar". Çakışma
denetimi (`wordsConflict`) bu yüzden **seçili ana dilin** anlamlarıyla, çalışma anında yapılır.

## 2. Kurallar

1. **Kelime id'si dil değişiminde değişmez.** İlerleme (`wordProgress`) id'ye bağlıdır,
   gösterilen anlam metnine asla bağlanmaz.
2. **Motorlar dil bilmez.** Flashcard, Quiz ve Word Match `{ id, term, meaning }` alır; yeni
   dil yalnızca yeni bir dil paketidir, motor yeniden yazılmaz.
3. **Kişisel kelimeler çevrilmez.** Kullanıcının yazdığı anlam, yazıldığı dilde kalır
   (`meaningLang`). Ana dil değişince sessizce çevrilmez veya başka dille değiştirilmez;
   farklı dilde olanlar kendi dilinde gösterilir.
4. **Doğrulanmamış paket gösterilmez.** Dil seçicide yalnızca `verified` paketi olan diller
   görünür. Desteklenmeyen dil seçeneği gösterilmez.
5. **Runtime AI çevirisi yok.** Çeviriler paket olarak gelir ve kaynak / lisans taşır.
6. **Uzun metin.** İspanyolca, Fransızca ve Almanca anlamlar Türkçeden uzundur: kartlar
   `numberOfLines` + `maxFontSizeMultiplier` ile sarar (Word Match kartı bugün 3 satır), sabit
   genişlik varsayılmaz. Paket doğrulaması en uzun anlamı raporlar.

## 3. Geri uyumluluk

- Bugünkü `Word` (`src/data/vocabulary.ts`) `LexemeSense` + Türkçe `SenseTranslation`'ın
  düzleştirilmiş hâlidir: `id`, `word` = lemma, `partOfSpeech` = pos, `cefrLevel`, `example`,
  `translation` = meaning, `exampleTr` = exampleTranslation.
- Phase 2 bir **seçici** ekler: `getWords(lang)` çekirdek + paketten bugünkü `Word[]`
  biçimini üretir. Ekranlar ve motorlar değişmeden çalışır.
- `senseId` bugün yok; ilk sürümde `"<id>"` olarak üretilebilir. Aynı lemmanın ikinci anlamı
  eklendiğinde **yeni id** alır; eski id eski anlamda kalır.
- Kalıcı durum (`@wordswipe_state`) değişmez: `wordProgress` id ile anahtarlı, `customWords`
  kendi `translation` + `meaningLang` alanlarını taşır. Migrasyon gerekmez.

## 4. Arayüz metni

`src/i18n/strings.ts`: anahtar → metin tablosu, `t(key, params)`, `{name}` yer tutucuları,
çoğul mantığı yok (metinler her sayıyla okunacak biçimde yazılır). Phase 2'de:

1. Eski ekranların Türkçe metinleri anahtarlara taşınır (bugün 17 / 46 ekran ve bileşen
   dosyasında gömülü Türkçe var; en çok Settings, SentenceBuilder, Premium, Flashcard).
2. `UI_LANG` cihaz diline bağlanır (`pickUiLang`, `src/games/wordhunt/strings.ts`'te var).
3. Yeni dil tablosu `Record<Key, string>` olarak eklenir: derleyici eksik anahtarı yakalar,
   `scripts/wordmatch-test.ts` I1 yer tutucu farkını yakalar.

## 5. Phase 1'de uygulananlar

- `src/i18n/strings.ts` (tr + en tabloları; uygulama Türkçe kilitli) ve yeni ekranların
  (`HomeScreen`, `WordMatchScreen`, Flashcard özeti, AddWord) metinleri bu katmandan.
  `scripts/wordmatch-test.ts` I3: yeni ekranlarda gömülü Türkçe yok.
- `Word.meaningLang?` — yeni kişisel kelimeler `'tr'` kaydeder; eski kayıtlarda alan yok ve
  Türkçe sayılır.
