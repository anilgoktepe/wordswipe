/**
 * UI strings for the WordSwipe Global screens (Phase 1) — a small key layer,
 * no library.  New screens read their text through t(); they hold no
 * hard-coded Turkish.
 *
 * Phase 1 ships Turkish only: the rest of the app is still Turkish, and a
 * half-English UI on an English phone would be worse than one language.
 * UI_LANG flips to the device language (pickUiLang, games/wordhunt/strings)
 * in Phase 2, when the older screens move to these keys too.  The `en` table
 * exists now so every key is proven translatable (scripts/wordmatch-test.ts
 * checks both tables have the same keys and placeholders).
 *
 * Placeholders: {name}.  Keep strings free of plural logic; phrase them so
 * one form reads right for every count ("Eşleşen çift: 3").
 */

const tr = {
  'tabs.home': 'Ana Sayfa',
  'tabs.myWords': 'Kelimelerim',
  'tabs.profile': 'Profil',

  'home.brand': 'WordSwipe',
  'home.tagline': 'Kaydır. Eşleştir. Öğren.',
  'home.week': 'Son 7 gün',
  'home.streak': 'Seri',
  'home.streakValue': '{n} gün',
  'home.xp': 'XP',
  'home.studied': 'Çalıştığın',
  'home.streakA11y': 'Çalışma serisi: {n} gün',
  'home.xpA11y': 'Toplam puan: {n}',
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

  'summary.title': 'Kartlar bitti',
  'results.newQuiz': 'Yeni Quiz',
  'results.studyCards': 'Bu kelimeleri kartlarla çalış',
  'flashcard.finish': 'Bitir',
  'flashcard.finishHint': 'Şimdiye kadar gördüğün kartlarla oturumu bitirir. Kalan kelimeler sonraki derslere kalır.',
  'summary.studied': 'Çalışılan kart',
  'summary.known': '"Biliyorum" dediğin',
  'summary.note': 'Bitirdiğin kart oturumları çalışma serine sayılır. Puan yalnızca Quiz\'de ilk denemede doğru cevaplardan gelir.',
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
  'match.right': 'Anlam',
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
  'addWord.title': 'Kelime Ekle',
  'addWord.editTitle': 'Kelimeyi Düzenle',
  'addWord.hint': 'Kelimeyi ve anlamını kendin yaz. Örnek cümle isteğe bağlı.',
  'addWord.en': 'İngilizce kelime',
  'addWord.enPlaceholder': 'örn. perseverance',
  'addWord.meaning': 'Türkçe anlam',
  'addWord.meaningPlaceholder': 'örn. azim, ısrar',
  'addWord.example': 'Örnek cümle (isteğe bağlı)',
  'addWord.examplePlaceholder': 'örn. Perseverance is the key to success.',
  'addWord.save': 'Kaydet',
  'addWord.missing': 'Eksik alan',
  'addWord.missingEn': 'İngilizce kelimeyi gir.',
  'addWord.missingMeaning': 'Türkçe anlamı gir.',
  'addWord.duplicate': 'Zaten ekli',
  'addWord.duplicateBody': '"{word}" kelimeni zaten eklemişsin.',
  'addWord.gone': 'Bu kelime artık listende yok.',
  'myWords.listen': '{word} kelimesini dinle',

  'profile.title': 'Profil',
  'profile.settings': 'Ayarlar',
  'profile.settingsA11y': 'Ayarları aç',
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
  'home.streakValue': '{n} days',
  'home.xp': 'XP',
  'home.studied': 'Studied',
  'home.streakA11y': 'Study streak: {n} days',
  'home.xpA11y': 'Total points: {n}',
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

  'summary.title': 'Cards done',
  'results.newQuiz': 'New quiz',
  'results.studyCards': 'Study these words as cards',
  'flashcard.finish': 'Finish',
  'flashcard.finishHint': 'Ends the session with the cards you have seen so far. The rest stay for later lessons.',
  'summary.studied': 'Cards studied',
  'summary.known': 'Marked "I know"',
  'summary.note': 'Finished card sessions count towards your streak. Points come only from first-try correct quiz answers.',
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
  'match.right': 'Meaning',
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
  'addWord.title': 'Add a word',
  'addWord.editTitle': 'Edit word',
  'addWord.hint': 'Write the word and its meaning yourself. An example sentence is optional.',
  'addWord.en': 'English word',
  'addWord.enPlaceholder': 'e.g. perseverance',
  'addWord.meaning': 'Turkish meaning',
  'addWord.meaningPlaceholder': 'e.g. azim, ısrar',
  'addWord.example': 'Example sentence (optional)',
  'addWord.examplePlaceholder': 'e.g. Perseverance is the key to success.',
  'addWord.save': 'Save',
  'addWord.missing': 'Missing field',
  'addWord.missingEn': 'Enter the English word.',
  'addWord.missingMeaning': 'Enter the Turkish meaning.',
  'addWord.duplicate': 'Already added',
  'addWord.duplicateBody': 'You have already added "{word}".',
  'addWord.gone': 'This word is no longer in your list.',
  'myWords.listen': 'Listen to {word}',

  'profile.title': 'Profile',
  'profile.settings': 'Settings',
  'profile.settingsA11y': 'Open settings',
};

export type UiLang = 'tr' | 'en';
export type StringKey = Key;

export const STRING_TABLES: Record<UiLang, Record<Key, string>> = { tr, en };

/** Phase 1: Turkish only — see the header. */
export const UI_LANG: UiLang = 'tr';

export function t(key: Key, params?: Record<string, string | number>, lang: UiLang = UI_LANG): string {
  const raw = STRING_TABLES[lang][key] ?? STRING_TABLES.tr[key];
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (m, name) => (name in params ? String(params[name]) : m));
}

/** Upper-case label in the UI language's own rules.  Use this, never
 *  textTransform 'uppercase': that one ignores Turkish (İngilizce → İNGILIZCE). */
export function tUpper(key: Key, lang: UiLang = UI_LANG): string {
  return t(key, undefined, lang).toLocaleUpperCase(lang === 'tr' ? 'tr-TR' : 'en-US');
}
