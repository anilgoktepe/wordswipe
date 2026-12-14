// Word Hunt UI text in Turkish and English.  The UI language follows the
// device and is independent of the game language (the TR / EN pack toggle).

export type UiLang = 'tr' | 'en';

/** Device language: Turkish → Turkish UI, anything else → English. */
export function deviceUiLang(): UiLang {
  try {
    const loc = Intl.DateTimeFormat().resolvedOptions().locale || '';
    return loc.toLowerCase().startsWith('tr') ? 'tr' : 'en';
  } catch {
    return 'tr';
  }
}

const TR = {
  title: 'Kelime Avı',
  back: 'Geri',
  langGroup: 'Oyun dili',
  langEn: 'İngilizce kelimeler',
  langTr: 'Türkçe kelimeler',
  level: (n: number) => `Seviye ${n}`,
  found: (n: number, total: number) => `${n}/${total} bulundu`,
  score: (n: number) => `${n} puan`,
  hint: 'Parmağını harflerin üzerinde kaydır. Ya da ilk ve son harfe dokun.',
  tapFound: 'Bulduğun bir kelimeye dokun, anlamını gör.',
  newPuzzle: 'Yeni bulmaca',
  doneTitle: 'Hepsini buldun!',
  doneBody: (score: number) => `Bu bulmacadan ${score} puan.`,
  next: 'Sonraki bulmaca',
  meaningIn: { en: 'İngilizcesi', tr: 'Türkçesi' },
  listen: 'Dinle',
  add: 'Kelimelerime ekle',
  added: 'Kelimelerinde',
  close: 'Kapat',
  cell: (ch: string, r: number, c: number) => `${ch}, satır ${r}, sütun ${c}`,
  cellHintStart: 'Kelimenin ilk harfi olarak seçer',
  cellHintEnd: 'Kelimenin son harfi olarak seçer',
  wordTodo: (w: string) => `${w}, henüz bulunmadı`,
  wordDone: (w: string) => `${w}, bulundu. Anlamını göster`,
  announceFound: (w: string, left: number) => (left > 0 ? `${w} bulundu. ${left} kelime kaldı` : `${w} bulundu. Hepsini buldun`),
  announceStart: (ch: string) => `${ch} seçildi. Son harfe dokun`,
  announceMiss: 'Bu bir kelime değil',
};

const EN: typeof TR = {
  title: 'Word Hunt',
  back: 'Back',
  langGroup: 'Game language',
  langEn: 'English words',
  langTr: 'Turkish words',
  level: n => `Level ${n}`,
  found: (n, total) => `${n} of ${total} found`,
  score: n => `${n} pts`,
  hint: 'Drag across the letters, or tap the first and last letter.',
  tapFound: 'Tap a word you found to see its meaning.',
  newPuzzle: 'New puzzle',
  doneTitle: 'All found!',
  doneBody: score => `${score} points from this puzzle.`,
  next: 'Next puzzle',
  meaningIn: { en: 'In English', tr: 'In Turkish' },
  listen: 'Listen',
  add: 'Add to my words',
  added: 'In my words',
  close: 'Close',
  cell: (ch, r, c) => `${ch}, row ${r}, column ${c}`,
  cellHintStart: 'Chooses the first letter of a word',
  cellHintEnd: 'Chooses the last letter of a word',
  wordTodo: w => `${w}, not found yet`,
  wordDone: w => `${w}, found. Show its meaning`,
  announceFound: (w, left) => (left > 0 ? `Found ${w}. ${left} to go` : `Found ${w}. All found`),
  announceStart: ch => `${ch} chosen. Tap the last letter`,
  announceMiss: 'Not a word',
};

export const STRINGS: Record<UiLang, typeof TR> = { tr: TR, en: EN };
export type WordHuntStrings = typeof TR;
