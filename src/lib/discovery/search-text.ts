// Search text matching shared by the trip listing, the agency list, and the search suggestions
// (owner 2026-12-21: Arabic search and suggestions). Pure, and safe in the browser.
//
// Both sides are folded the same way before comparing: lower case, Latin accents dropped, and the
// Arabic spellings people type interchangeably made one (أ إ آ ٱ → ا, ى → ي, ة → ه, ؤ → و, ئ → ي),
// with harakat and the tatweel removed. So "الغردقة", "الغردقه", and "غردقة" all find Hurghada's
// Arabic name, and "dahab" finds "Dahab".

const ARABIC_MARKS = /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g;
const LATIN_MARKS = /[\u0300-\u036f]/g;
const ARABIC_LETTERS: Record<string, string> = {
  أ: "ا",
  إ: "ا",
  آ: "ا",
  ٱ: "ا",
  ى: "ي",
  ة: "ه",
  ؤ: "و",
  ئ: "ي",
};
const ARABIC_VARIANTS = /[أإآٱىةؤئ]/g;

/** One form for comparing: lower case, no accents, no harakat, one spelling of each Arabic letter. */
export function foldSearchText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(LATIN_MARKS, "")
    .replace(ARABIC_MARKS, "")
    .replace(ARABIC_VARIANTS, (letter) => ARABIC_LETTERS[letter] ?? letter)
    .normalize("NFC")
    .toLowerCase();
}

/** Every word (already folded) appears in at least one field. No words matches everything. */
export function matchesWords(
  fields: readonly (string | null | undefined)[],
  words: readonly string[],
): boolean {
  if (words.length === 0) return true;
  const folded = fields.filter((field): field is string => Boolean(field)).map(foldSearchText);
  return words.every((word) => folded.some((field) => field.includes(word)));
}
