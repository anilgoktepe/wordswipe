/**
 * UI strings — a small key layer, no library.  Active screens read their text
 * through t(); they hold no hard-coded Turkish.
 *
 * Phase 2: the UI language is chosen at run time (src/i18n/languages.ts):
 * the user's choice, else the device's preferred languages, else English.
 * The app root calls setUiLang() before rendering and remounts the screens
 * when it changes, so t() needs no hook.  Every table has the same keys
 * (the compiler checks `Record<Key, string>`; scripts/wordmatch-test.ts I1
 * checks placeholders); a key missing at run time falls back to English.
 *
 * Placeholders: {name}.  Counted text uses plural keys: `<base>.one` and
 * `<base>.other`, read with tn(base, n) — every table has both, even where
 * the forms are the same (Turkish: "1 gün", "3 gün").
 */

import { FALLBACK_UI_LANG, type UiLang } from './languages';

const tr = {
  'tabs.home': 'Ana Sayfa',
  'tabs.myWords': 'Kelimelerim',
  'tabs.profile': 'Profil',

  'home.brand': 'WordSwipe',
  'home.tagline': 'Kaydır. Eşleştir. Öğren.',
  'home.week': 'Son 7 gün',
  'home.streak': 'Seri',
  'home.streakValue.one': '{n} gün',
  'home.streakValue.other': '{n} gün',
  'home.xp': 'XP',
  'home.studied': 'Çalıştığın',
  'home.streakA11y': 'Çalışma serisi: {n} gün',
  'home.xpA11y': 'Toplam XP: {n}',
  'home.studiedA11y': 'Çalıştığın kelime: {n}',
  'home.premium': 'Premium',
  'home.premiumA11y': 'Premium ayrıntılarını aç',
  'home.resume': 'Yarım kalan derse devam et',
  'home.resumeHint': 'Kaldığın karttan ya da sorudan devam eder',

  'feature.flashcard.title': 'Kartlar',
  'feature.flashcard.sub': 'Kaydırarak yeni kelimeler öğren',
  'feature.quiz.title': 'Quiz',
  'feature.quiz.sub': '10 soruluk hızlı test',
  'feature.match.title': 'Eşleştir',
  'feature.match.sub': 'Kelimeyi anlamıyla eşleştir',
  'feature.myWords.title': 'Kelimelerim',
  'feature.myWords.sub': 'Kendi kelime koleksiyonun',
  'feature.myWords.count': '{n} kelime',
  'feature.unavailable': 'Şu an kullanılamıyor',

  'quiz.notEnough': 'Quiz için yeterli kelime yok',
  'quiz.notEnoughBody': 'Quiz en az 4 farklı anlamlı kelime ister.',
  'quiz.questionOf': 'Soru {n} / {total}',
  'quiz.pickMeaning': '{lang} anlamı hangisi?',
  'quiz.pickTerm': 'İngilizcesi hangisi?',
  'quiz.meaningA11y': 'Bu kelimenin {lang} anlamı nedir?',
  'quiz.termA11y': 'Bu anlamın İngilizcesi hangisi?',

  'summary.title': 'Kartlar bitti',
  'results.newQuiz': 'Yeni Quiz',
  'results.studyCards': 'Bu kelimeleri kartlarla çalış',
  'flashcard.finish': 'Bitir',
  'flashcard.finishHint': 'Şimdiye kadar gördüğün kartlarla oturumu bitirir. Kalan kelimeler sonraki derslere kalır.',
  'flashcard.flipHint': 'Kelimenin {lang} anlamını ve örnek cümleyi gösterir',
  'summary.studied': 'Çalışılan kart',
  'summary.known': '"Biliyorum" dediğin',
  'summary.note': 'Bitirdiğin kart oturumları çalışma serine sayılır. XP yalnızca Quiz\'de ilk denemede doğru cevaplardan gelir.',
  'summary.quiz': 'Bu kelimelerle Quiz yap',
  'summary.more': 'Yeni kartlarla devam et',
  'summary.home': 'Ana sayfaya dön',
  'summary.noMore': 'Bu seviyede yeni kart kalmadı',

  'match.title': 'Eşleştir',
  'match.howTo': 'Bir kelimeye, sonra anlamına dokun.',
  'match.progress': '{done}/{total} eşleşti',
  'match.mistakes': 'Hata: {n}',
  'match.close': 'Kapat',
  'match.closeA11y': 'Eşleştir\'den çık',
  'match.left': 'İngilizce',
  'match.selectedA11y': 'seçili',
  'match.matchedA11y': 'eşleşti',
  'match.wrong': 'Bu ikisi eşleşmiyor. Tekrar dene.',
  'match.correct': 'Doğru: {term} = {meaning}',
  'match.done': 'Bölüm tamam',
  'match.perfect': 'Hatasız!',
  'match.resultPairs': 'Eşleşen çift: {n}',
  'match.resultMistakes': 'Hata: {n}',
  'match.next': 'Yeni kelimelerle devam et',
  'match.home': 'Ana sayfaya dön',
  'match.empty': 'Eşleştirmek için yeterli kelime yok',
  'match.emptyMine': 'Eşleştir için anlamları birbirinden farklı en az 3 kelime ekle.',
  'match.emptyMineLang': 'Eşleştir yalnızca {lang} anlamlı kelimelerini kullanır. Bu dilde anlamları birbirinden farklı en az 3 kelime ekle.',
  'match.emptyGeneral': 'Bu seviyede yeterli kelime bulunamadı.',
  'match.listen': '{term} kelimesini dinle',
  'match.source.mine': 'Kelimelerimden',

  'myWords.play': 'Kelimelerinle çalış',
  'myWords.flashcard': 'Kartlar',
  'myWords.quiz': 'Quiz',
  'myWords.match': 'Eşleştir',
  'myWords.needMore': 'Eşleştir için en az {n} kelime gerekir.',
  'myWords.edit': 'Düzenle',
  'myWords.editA11y': '{word} kelimesini düzenle',
  'myWords.otherLang': 'Başka dildeki kelimelerin oturumlara katılmaz. Yalnızca {lang} anlamlı kelimelerinle çalışırsın.',
  'myWords.noneInLang': 'Henüz {lang} anlamlı kelimen yok. Çalışmak için bu dilde bir kelime ekle.',
  'myWords.langA11y': 'Anlam dili: {lang}',
  'myWords.langUnknown': 'Bilinmeyen dil',
  'addWord.title': 'Kelime Ekle',
  'addWord.editTitle': 'Kelimeyi Düzenle',
  'addWord.hint': 'Kelimeyi ve anlamını kendin yaz. Örnek cümle isteğe bağlı.',
  'addWord.en': 'İngilizce kelime',
  'addWord.enPlaceholder': 'örn. perseverance',
  'addWord.meaning': '{lang} anlam',
  'addWord.meaningPlaceholder': 'örn. azim, ısrar',
  'addWord.example': 'Örnek cümle (isteğe bağlı)',
  'addWord.examplePlaceholder': 'örn. Perseverance is the key to success.',
  'addWord.save': 'Kaydet',
  'addWord.missing': 'Eksik alan',
  'addWord.missingEn': 'İngilizce kelimeyi gir.',
  'addWord.missingMeaning': '{lang} anlamı gir.',
  'addWord.duplicate': 'Zaten ekli',
  'addWord.duplicateBody': '"{word}" kelimeni zaten eklemişsin.',
  'addWord.gone': 'Bu kelime artık listende yok.',
  'myWords.listen': '{word} kelimesini dinle',

  'profile.title': 'Profil',
  'profile.settings': 'Ayarlar',
  'profile.settingsA11y': 'Ayarları aç',

  'settings.language': 'Dil',
  'settings.uiLang': 'Uygulama dili',
  'settings.uiLang.device': 'Cihaz dili ({lang})',
  'settings.meaningLang': 'Kelime anlamlarının dili',
  'settings.meaningLang.hint': 'İlerlemen, XP\'n ve serin değişmez. Eklediğin kelimeler çevrilmez.',
  'settings.meaningLang.more': 'Daha fazla dil yakında.',
  'settings.meaningLang.pinned': 'Yarım kalan dersin {lang} anlamlarla devam eder.',

  'meaningLang.current': 'Kelime anlamları: {lang}',
  'meaningLang.pick': 'Kelime anlamları hangi dilde gösterilsin?',
  'meaningLang.changeLater': 'Ayarlar\'dan değiştirebilirsin.',
  'meaningLang.gateTitle': 'Kelime anlamlarının dilini seç',
  'meaningLang.gateBody': 'Çalışmaya devam etmeden önce kelime anlamlarının hangi dilde gösterileceğini seç. İlerlemen korunur.',
  'meaningLang.continue': 'Devam et',
};

type Key = keyof typeof tr;

const en: Record<Key, string> = {
  'tabs.home': 'Home',
  'tabs.myWords': 'My Words',
  'tabs.profile': 'Profile',

  'home.brand': 'WordSwipe',
  'home.tagline': 'Swipe. Match. Learn.',
  'home.week': 'Last 7 days',
  'home.streak': 'Streak',
  'home.streakValue.one': '{n} day',
  'home.streakValue.other': '{n} days',
  'home.xp': 'XP',
  'home.studied': 'Studied',
  'home.streakA11y': 'Study streak: {n} days',
  'home.xpA11y': 'Total XP: {n}',
  'home.studiedA11y': 'Words studied: {n}',
  'home.premium': 'Premium',
  'home.premiumA11y': 'Open Premium details',
  'home.resume': 'Continue your unfinished lesson',
  'home.resumeHint': 'Picks up at the card or question where you stopped',

  'feature.flashcard.title': 'Flashcards',
  'feature.flashcard.sub': 'Swipe to learn new words',
  'feature.quiz.title': 'Quiz',
  'feature.quiz.sub': 'A quick 10-question test',
  'feature.match.title': 'Word Match',
  'feature.match.sub': 'Match each word to its meaning',
  'feature.myWords.title': 'My Words',
  'feature.myWords.sub': 'Your own word collection',
  'feature.myWords.count': 'Words: {n}',
  'feature.unavailable': 'Not available right now',

  'quiz.notEnough': 'Not enough words for a quiz',
  'quiz.notEnoughBody': 'A quiz needs at least 4 words with different meanings.',
  'quiz.questionOf': 'Question {n} of {total}',
  'quiz.pickMeaning': 'Which is the {lang} meaning?',
  'quiz.pickTerm': 'Which is the English word?',
  'quiz.meaningA11y': 'What does this word mean in {lang}?',
  'quiz.termA11y': 'Which English word has this meaning?',

  'summary.title': 'Cards done',
  'results.newQuiz': 'New quiz',
  'results.studyCards': 'Study these words as cards',
  'flashcard.finish': 'Finish',
  'flashcard.finishHint': 'Ends the session with the cards you have seen so far. The rest stay for later lessons.',
  'flashcard.flipHint': 'Shows the {lang} meaning and the example sentence',
  'summary.studied': 'Cards studied',
  'summary.known': 'Marked "I know"',
  'summary.note': 'Finished card sessions count towards your streak. XP comes only from first-try correct quiz answers.',
  'summary.quiz': 'Quiz these words',
  'summary.more': 'Continue with new cards',
  'summary.home': 'Back to home',
  'summary.noMore': 'No new cards left at this level',

  'match.title': 'Word Match',
  'match.howTo': 'Tap a word, then its meaning.',
  'match.progress': '{done}/{total} matched',
  'match.mistakes': 'Mistakes: {n}',
  'match.close': 'Close',
  'match.closeA11y': 'Leave Word Match',
  'match.left': 'English',
  'match.selectedA11y': 'selected',
  'match.matchedA11y': 'matched',
  'match.wrong': 'Those two do not match. Try again.',
  'match.correct': 'Correct: {term} = {meaning}',
  'match.done': 'Round complete',
  'match.perfect': 'No mistakes!',
  'match.resultPairs': 'Pairs matched: {n}',
  'match.resultMistakes': 'Mistakes: {n}',
  'match.next': 'Continue with new words',
  'match.home': 'Back to home',
  'match.empty': 'Not enough words to match',
  'match.emptyMine': 'Add at least 3 words with different meanings to play Word Match.',
  'match.emptyMineLang': 'Word Match uses only your words with {lang} meanings. Add at least 3 of them with different meanings.',
  'match.emptyGeneral': 'Not enough words were found at this level.',
  'match.listen': 'Listen to {term}',
  'match.source.mine': 'From My Words',

  'myWords.play': 'Practise your words',
  'myWords.flashcard': 'Flashcards',
  'myWords.quiz': 'Quiz',
  'myWords.match': 'Word Match',
  'myWords.needMore': 'Word Match needs at least {n} words.',
  'myWords.edit': 'Edit',
  'myWords.editA11y': 'Edit {word}',
  'myWords.otherLang': 'Words in another language are not used in sessions. You practise only your words with {lang} meanings.',
  'myWords.noneInLang': 'You have no words with {lang} meanings yet. Add one in this language to practise.',
  'myWords.langA11y': 'Meaning language: {lang}',
  'myWords.langUnknown': 'Unknown language',
  'addWord.title': 'Add a word',
  'addWord.editTitle': 'Edit word',
  'addWord.hint': 'Write the word and its meaning yourself. An example sentence is optional.',
  'addWord.en': 'English word',
  'addWord.enPlaceholder': 'e.g. perseverance',
  'addWord.meaning': '{lang} meaning',
  'addWord.meaningPlaceholder': 'e.g. azim, ısrar',
  'addWord.example': 'Example sentence (optional)',
  'addWord.examplePlaceholder': 'e.g. Perseverance is the key to success.',
  'addWord.save': 'Save',
  'addWord.missing': 'Missing field',
  'addWord.missingEn': 'Enter the English word.',
  'addWord.missingMeaning': 'Enter the {lang} meaning.',
  'addWord.duplicate': 'Already added',
  'addWord.duplicateBody': 'You have already added "{word}".',
  'addWord.gone': 'This word is no longer in your list.',
  'myWords.listen': 'Listen to {word}',

  'profile.title': 'Profile',
  'profile.settings': 'Settings',
  'profile.settingsA11y': 'Open settings',

  'settings.language': 'Language',
  'settings.uiLang': 'App language',
  'settings.uiLang.device': 'Device language ({lang})',
  'settings.meaningLang': 'Word meaning language',
  'settings.meaningLang.hint': 'Your progress, XP and streak stay the same. Your own words are not translated.',
  'settings.meaningLang.more': 'More languages are coming.',
  'settings.meaningLang.pinned': 'Your unfinished lesson continues with {lang} meanings.',

  'meaningLang.current': 'Word meanings: {lang}',
  'meaningLang.pick': 'Which language should word meanings be shown in?',
  'meaningLang.changeLater': 'You can change this in Settings.',
  'meaningLang.gateTitle': 'Choose the word meaning language',
  'meaningLang.gateBody': 'Before you continue, choose the language word meanings are shown in. Your progress is kept.',
  'meaningLang.continue': 'Continue',
};

export type { UiLang };
export type StringKey = Key;

export const STRING_TABLES: Record<UiLang, Record<Key, string>> = { tr, en };

let currentUiLang: UiLang = FALLBACK_UI_LANG;

/** Called by the app root before it renders (and in tests). */
export function setUiLang(lang: UiLang): void {
  currentUiLang = lang;
}

/** The UI language t() uses right now. */
export function getUiLang(): UiLang {
  return currentUiLang;
}

export function t(key: Key, params?: Record<string, string | number>, lang: UiLang = currentUiLang): string {
  const raw = STRING_TABLES[lang]?.[key] ?? STRING_TABLES[FALLBACK_UI_LANG][key] ?? key;
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (m, name) => (name in params ? String(params[name]) : m));
}

/** CLDR "one" for whole numbers: 1 in tr/en/es/de; 0 and 1 in fr and pt. */
export function pluralCategory(lang: string, n: number): 'one' | 'other' {
  if (!Number.isInteger(n)) return 'other';
  const i = Math.abs(n);
  if (lang === 'fr' || lang.startsWith('pt')) return i === 0 || i === 1 ? 'one' : 'other';
  return i === 1 ? 'one' : 'other';
}

type PluralBase = Key extends infer K ? (K extends `${infer B}.other` ? B : never) : never;

/** Counted text: `<base>.one` / `<base>.other` by the UI language's rule, with {n} filled. */
export function tn(base: PluralBase, n: number, params?: Record<string, string | number>, lang: UiLang = currentUiLang): string {
  const key = `${base}.${pluralCategory(lang, n)}` as Key;
  return t(key, { ...params, n }, lang);
}

/** Upper-case label in the UI language's own rules.  Use this, never
 *  textTransform 'uppercase': that one ignores Turkish (İngilizce → İNGILIZCE). */
export function tUpper(key: Key, lang: UiLang = currentUiLang): string {
  return toUiUpper(t(key, undefined, lang), lang);
}

/** Any text (a language name, say) upper-cased by the UI language's rules. */
export function toUiUpper(text: string, lang: UiLang = currentUiLang): string {
  return text.toLocaleUpperCase(lang === 'tr' ? 'tr-TR' : 'en-US');
}
