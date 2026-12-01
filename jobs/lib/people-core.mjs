// "People at <company>": plain LinkedIn search links she opens in her own browser (no node: imports).
// Nothing is fetched from or stored about LinkedIn; the finder only builds the search addresses.
// Her schools and past employers come from her resume at runtime, so none are written into this code.
const plain = (s) => String(s ?? '').replace(/\*\*/g, '').trim();
const search = (q) => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(q)}`;
export const PEOPLE_WORDS = ['recruiter', 'analytics manager', 'data'];

// Schools: the bold name (or the part before the first comma) of each education line.
// Past employers: each role's organisation, before the first comma (the city usually follows).
export function backgroundOf(resume) {
  const name = (head) => { const b = String(head ?? '').match(/\*\*(.+?)\*\*/); return plain(b ? b[1] : String(head ?? '').split(/[,;]/)[0]); };
  const uniq = (a) => [...new Map(a.filter(Boolean).map((x) => [x.toLowerCase(), x])).values()];
  const schools = uniq((resume?.education || []).map((e) => name(e.head)));
  const isSchool = (x) => schools.some((s) => s.toLowerCase() === x.toLowerCase()) || /\b(university|college|laborator(y|ies)|lab|school)\b/i.test(x);
  return {
    schools,
    // a place already searched as a school, or a campus lab, is covered by the school searches
    employers: uniq((resume?.experience || []).map((x) => plain(String(x.org ?? '').split(',')[0]))).filter((x) => !isSchool(x)),
  };
}

// -> [{ group, label, url }] for one role. resume is in content.mjs shape (fromDoc of her resume doc).
export function peopleLinks(company, resume) {
  const co = plain(company);
  if (!co || co === 'Unknown') return [];
  const same = (x) => x.toLowerCase() === co.toLowerCase();
  const { schools, employers } = backgroundOf(resume);
  return [
    ...PEOPLE_WORDS.map((w) => ({ group: 'who', label: `${co} ${w}`, url: search(`${co} ${w}`) })),
    ...schools.filter((s) => !same(s)).map((s) => ({ group: 'school', label: `${s} alumni at ${co}`, url: search(`${co} ${s}`) })),
    ...employers.filter((e) => !same(e)).map((e) => ({ group: 'work', label: `Also worked at ${e}`, url: search(`${co} ${e}`) })),
  ];
}
