// Filter and score. Every drop keeps its reasons; every point keeps its source.
import { makeLocator, californiaBar, abroadOnly, overseasHours } from './location.mjs';

// Does the posting require a security clearance the applicant already holds? She holds none (her resume lists none),
// so such a role is out (Alex, Dec 5, 2026: "Yes, add filters"; DECISIONS #28). Returns the clause, or null.
// "Active TS/SCI clearance", "TS/SCI with polygraph", "must hold a Secret clearance" → required.
// "Active clearance or the ability to obtain one", "and/or suitability", "will receive priority", anything under a
// Preferred heading → not required; those stay in (the clearancePattern stretch rule may still mark them).
const ACTIVE_CLEARANCE = /\b(?:active|current|existing|must (?:have|possess|hold))\b[^.;]{0,40}?\b(?:secret|top secret|ts\/sci|ts-sci|ts|sci|dod|security|government|public trust)\b[^.;]{0,25}?\bclearance\b|\bts\/sci\b[^.;]{0,30}?\bpoly(?:graph)?\b|\bactive\s+(?:dod\s+)?ts\/sci\b/i;
const NOT_REQUIRED = /\b(?:or|and\/or)\b[^.;]{0,30}?\b(?:eligib|abilit|able to|willing|suitab|capable|clearable|obtain)|\b(?:prefer|preferred|preference|priority|a plus|nice to have|desired|desirable|bonus|advantage)\b/i;
const HEAD_PREF = /\b(?:preferred|desired|nice[- ]to[- ]haves?|good to have|bonus|plus|impressive|stand out|ideally)\b[^:\n]{0,60}:/gi;
const HEAD_REQ = /\b(?:basic|minimum|required|requirements|qualifications|what you(?:'ll)? need|must have|you have)\b[^:\n]{0,20}:/gi;
// Where the last heading of a kind ends (its colon); "Preferred Qualifications:" ends both kinds at one colon, and a tie
// goes to Preferred.
const lastIndex = (re, s) => { let i = -1; for (const m of s.matchAll(re)) i = m.index + m[0].length; return i; };
export function activeClearance(text) {
  const t = String(text || '');
  const re = new RegExp(ACTIVE_CLEARANCE.source, 'gi');
  for (const m of t.matchAll(re)) {
    const start = Math.max(0, t.lastIndexOf('\n', m.index) + 1, ...['. ', '• ', '; '].map((s) => t.lastIndexOf(s, m.index) + s.length));
    const endAt = t.slice(m.index).search(/[.;•\n]\s/);
    const clause = t.slice(start, endAt < 0 ? undefined : m.index + endAt + 1);
    if (NOT_REQUIRED.test(clause)) continue;
    const before = t.slice(Math.max(0, m.index - 1500), m.index);
    const pref = lastIndex(HEAD_PREF, before);
    if (pref >= 0 && pref >= lastIndex(HEAD_REQ, before)) continue;
    return clause.trim().slice(0, 240);
  }
  return null;
}
import { jobNeeds, compileNodes, haveSkills, classOf } from './skilltree-core.mjs';

const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const N = String.raw`(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)`;
// "five (5) years", "Three (3+) years", "four (4) + years", "3 or more years" count too (Dec 27, 2026).
const PAREN = String.raw`(?:\s*\(\s*\d{1,2}\s*\+?\s*\))?`;
const YEARS_RE = new RegExp(String.raw`\b${N}${PAREN}\s*(?:\+|plus|or more)?\s*(?:(?:-|–|to)\s*${N}${PAREN}\s*)?(?:\+|plus|or more)?\s*(?:full\s+|-)?(?:years?|yrs?)(?:'|’)?`, 'gi');
const HAS_YEARS = new RegExp(YEARS_RE.source, 'i');
const PREF_RE = /\b(prefer\w*|nice[- ]to[- ]have|nice if you have|great if you|great to have|bonus|ideal\w*|a plus|desired|desirable|advantage)\b/i;
const toN = (s) => (s == null ? null : WORDNUM[s.toLowerCase()] ?? Number(s));

export function sentences(text) {
  return String(text || '').split(/(?<=[.;!?])\s+|\n+|•/).map((s) => s.trim()).filter(Boolean);
}

// Required years: within a sentence take the smallest (alternatives like "2-4 years" or
// "BA + 5 or MA + 3"); across sentences take the largest (separate requirements).
// A years phrase is "preferred" when it sits under a Preferred / Nice-to-have heading, or the
// preference word comes before it or within 40 characters after it ("5+ years preferred"),
// not when it qualifies something later in the sentence ("5+ years in a data role, preferably in SaaS").
// A posting that arrives as one line runs its bullets together: "… experience - 5+ years of Excel … - 3+ years of …" (Amazon,
// Dec 27, 2026). Each " - 5+ years" starts its own ask; "3 - 5+ years" stays one range. A Preferred heading before a
// bullet still covers it and the ones after it, until a Basic / Required / Minimum heading.
const RUN_ON = /(?<![\d+)]\s*)\s-\s(?=\d{1,2}\s*\+\s*(?:years?|yrs?)\b)/i;
const PREF_END = /\b(prefer\w*|nice[- ]to[- ]haves?|bonus|desired)\b[^.;-]{0,24}$/i, REQ_END = /\b(basic|minimum|required)\b[^.;-]{0,24}$/i;
function asks(line) {
  const res = [];
  for (const s of sentences(line)) {
    let pref = false;
    for (const part of s.split(RUN_ON)) {
      res.push({ s: part, pref });
      if (REQ_END.test(part)) pref = false; else if (PREF_END.test(part)) pref = true;
    }
  }
  return res;
}

// Adzuna often gives a whole posting as one line ("… Basic Qualifications - 3+ years … - Bachelor's … Preferred
// Qualifications - …"), so headings and bullets were lost and a "(preferred)" softened the bullet after it (UCLA Health,
// Dec 27, 2026). Long lines with at least 4 bullets run together go back to one bullet a line. Other lines stay as they are.
const RUN_BULLET = /(?<![\d–-])\s+[-+•*·]\s+(?=[A-Z0-9"“])/g;
const RUN_HEAD = /(?:^|\s+)((?:(?:basic|minimum|required|preferred|desired|additional) (?:qualifications|requirements|skills|experience)|(?:qualifications|requirements|skills|experience) (?:required|preferred)|(?:key )?(?:job )?responsibilities|qualifications|requirements|highly preferred|nice to have|bonus points if you have|here's what you(?:'ll| will)? need|what you(?:'ll| will)? need|a day in the life|about the team|benefits)(?::(?=\s)|(?=\s*\n• )))/gi;
// "… is essential **Qualifications** - Bachelor's …": a heading in bold marks, whatever follows it.
const BOLD_HEAD = /\s*\*\*\s*((?:(?:basic|minimum|required|preferred|desired|additional|key|job|position|your|our|the)\s+){0,2}(?:qualifications|requirements|skills|experience|responsibilities|description|summary|information|compensation|benefits|workplace|nice to have|education|what you(?:'|’)?(?:ll)? (?:need|bring|do)|who you are|about (?:you|us|the (?:role|team))|what we offer|why join us)\s*:?)\s*\*\*\s*:?\s*/gi;
export function splitRunOn(text) {
  const t = String(text || '');
  if (!/[^\n]{600}/.test(t)) return t;
  return t.split('\n').map((l) => {
    if (l.length < 600 || (l.match(RUN_BULLET) || []).length < 4) return l;
    return l.replace(RUN_BULLET, '\n• ').replace(BOLD_HEAD, '\n$1\n').replace(RUN_HEAD, '\n$1\n').replace(/\s+(A day in the life|About the team)\s+/g, '\n$1\n').replace(/\n\s*\n/g, '\n');
  }).join('\n');
}

// Is this short line one of the asks rather than a section heading? "• Bachelor's degree preferred." used to open a
// "preferred" section, so every ask after it counted as optional (Dec 27, 2026).
// A heading is short, or a little longer when it ends in a colon ("Preferred Qualifications, Education, Licenses, Certifications, Experience, etc.:").
const headSized = (l) => l.length <= 70 || (l.length <= 110 && l.endsWith(':'));
export function itemLine(line) {
  const l = String(line || '').trim();
  if (/:$/.test(l)) return false;
  if (/^[•*▪●◦\-–]/.test(l) || /[.;]$/.test(l) || /\b(degree|bachelor\S*|master\S*|diploma)\b/i.test(l)) return true;
  return /\S\s+(highly |strongly )?(preferred|desired|desirable|a plus|plus)$/i.test(l) && !/^(skills|qualifications|experience|requirements|additional|other|education|knowledge)\b/i.test(l);
}

// Years asked in a line of work she has never been in ("3+ years of legal secretarial experience", "3+ years … within a
// Medical Communications agency"), for project and program titles, where any trade can hide behind the title. Not when
// project work is offered as the other choice ("5 years of engineering or project management experience"), nor preferred.
const FIELD = '(legal|law firm|litigation|paralegal|medical communications|clinical (?:trials?|research|operations)|construction|real estate|architectur\\w+|(?:(?:civil|mechanical|electrical|software|systems|manufacturing|industrial) )?engineering|manufacturing|supply chain|automotive|aerospace|pharma\\w*|biotech\\w*|nursing|film|television|theatrical|animation|video games?)';
const N_YEARS = String.raw`(\d{1,2})\+?(?:\s*(?:-|–|to)\s*\d{1,2})?\+?\s*(?:\(\d+\)\s*)?years?['’]?`;
const FIELD_A = new RegExp(String.raw`${N_YEARS}\s+(?:of\s+)?(?:(?:relevant|related|progressive|professional|prior|direct|hands-on|full-time|proven|recent)\s+)*${FIELD}\b`, 'i');
const FIELD_B = new RegExp(String.raw`${N_YEARS}[^.;\n]{0,90}?\b(?:in|within)\s+(?:(?:an?|the)\s+(?:[\w-]+\s+){0,2}${FIELD}\b|${FIELD}\s+(?:industry|agency|environment|setting|sector|field|firm|company)\b)`, 'i');
// The same ask with no years: "Confirmed logistics or supply chain management experience" (GXO, Dec 27, 2026).
const FIELD_C = new RegExp(String.raw`^[\s•*\-]*(?:(?:confirmed|proven|demonstrated|prior|previous|direct|relevant|hands-on|strong|extensive|solid)\s+)+(?:[\w-]+\s+(?:or|and)\s+)?${FIELD}(?:\s+\w+){0,2}\s+experience\b`, 'i');
export function fieldYears(text) {
  let prefSection = false, best = null;
  for (const line of String(text || '').split('\n')) {
    const l = line.trim();
    if (headSized(l) && !HAS_YEARS.test(l) && !itemLine(l)) {
      if (PREF_RE.test(l)) prefSection = true;
      else if (/requirement|qualification|must|minimum|basic|what you|you have|you bring|about you|who you are/i.test(l)) prefSection = false;
    }
    if (prefSection) continue;
    for (const s of l.split(/;|(?<=[a-z)])\.\s+/)) {
      const m = s.match(FIELD_A) || s.match(FIELD_B);
      if (!m) {
        const c = s.length <= 140 && !PREF_RE.test(s) && !/\b(project|program)\b/i.test(s) && s.match(FIELD_C);
        if (c && !best) best = { n: null, field: c[1].toLowerCase() };
        continue;
      }
      const rest = s.slice(m.index + m[0].length, m.index + m[0].length + 90);
      if (PREF_RE.test(m[0]) || PREF_RE.test(rest.slice(0, 40)) || /\bor\b[^.;]{0,60}\b(project|program|coordinat\w*|operations|administrat\w*|related|similar)\b/i.test(rest)) continue;
      const n = Number(m[1]), field = (m[2] || m[3]).toLowerCase();
      if (n >= 1 && n <= 15 && (!best || n > (best.n ?? 0))) best = { n, field };
    }
  }
  return best;
}

export function parseYears(text) {
  const req = [], pref = [];
  let prefSection = false;
  for (const line of String(text || '').split('\n')) {
    const l = line.trim();
    if (headSized(l) && !HAS_YEARS.test(l)) {
      if (itemLine(l)) { /* an item, not a heading */ }
      else if (PREF_RE.test(l)) prefSection = true;
      else if (/requirement|qualification|must|minimum|basic|what you|you have|you bring|about you|who you are/i.test(l)) prefSection = false;
    }
    for (const { s, pref: headPref } of asks(l)) {
      const r = [], p = [];
      for (const m of s.matchAll(YEARS_RE)) {
        const end = m.index + m[0].length;
        const after = s.slice(end, end + 90);
        const before = s.slice(Math.max(0, m.index - 60), m.index);
        // A bullet that opens with "6+ years in analytical roles" asks for experience without the word; "we have 8+ years in
        // business" is about the company (Dec 27, 2026).
        const opens = m.index <= 30 && /\+|plus|or more/i.test(m[0]) && /^\s*(?:in|of|as|with)\b/i.test(after) && !/^\s*in (?:business|operation)\b/i.test(after) && !/\b(?:we|our|over|company)\b/i.test(s.slice(0, m.index));
        if (!opens && !/experience|exp\b|working|work in|in (a|an|the)? ?(data|analytics|analyst|business|role|similar|related|bi\b|sql|tableau|python|professional|industry|production)/i.test(after) && !/experience/i.test(before)) continue;
        if (/\b(ago|old|service|tenure|anniversary|history|founded)\b/i.test(after.slice(0, 25))) continue;
        if (/^\s*in business\s*(?:$|[.,;!]\s*(?:$|(?:we|our)\b))/i.test(after)) continue; // "With 8+ years in business, we …": the company
        // "Our senior consultants average 15+ years of industry experience": the company again; "our ideal candidate has 5+" is the ask.
        const lead = s.slice(0, m.index);
        if (/\bour\b[^.]{0,60}\b(average|averages|bring|brings|combine|combined|have|has|with)\b[^.]{0,20}$/i.test(lead) && !/\b(candidate|applicant|hire|teammate|you)\b/i.test(lead)) continue;
        const lo = toN(m[1]);
        if (lo == null || lo > 15) continue;
        const isPref = prefSection || headPref || PREF_RE.test(s.slice(0, m.index)) || PREF_RE.test(s.slice(end, end + 40));
        (isPref ? p : r).push({ n: lo, at: m.index, end });
      }
      // Two counts in one sentence: alternatives ("4+ years …, or 2+ years of IT experience") ask the smaller; joined
      // asks ("8+ years of BI and the last 3-4 years of Power BI") both apply, so the larger counts (Dec 11, 2026).
      const pick = (xs) => {
        const ns = xs.map((x) => x.n);
        const alt = xs.some((x, i) => i > 0 && /\bor\b/i.test(s.slice(xs[i - 1].end, x.at)));
        return alt ? Math.min(...ns) : Math.max(...ns);
      };
      if (r.length) req.push(pick(r));
      if (p.length) pref.push(pick(p));
    }
  }
  return { min: req.length ? Math.max(...req) : null, preferred: pref.length ? Math.max(...pref) : null };
}

// Master's degree required (not "or Bachelor's", not preferred, not "MS Excel").
const MASTERS = /\bmaster'?s\b|\bm\.s\.|\bmba\b|\bms\b(?=\s+(degree|in)\b)/i;
export function parseMasters(text) {
  let prefSection = false;
  for (const line of String(text || '').split('\n')) {
    const l = line.trim();
    if (headSized(l) && !MASTERS.test(l)) {
      if (itemLine(l)) { /* an item, not a heading */ }
      else if (PREF_RE.test(l)) prefSection = true;
      else if (/requirement|qualification|must|minimum|basic|what you|you have|about you/i.test(l)) prefSection = false;
    }
    for (const s of sentences(l)) {
      if (!MASTERS.test(s) || prefSection || PREF_RE.test(s)) continue;
      if (/\b(bachelor'?s?|b\.?s\.?|b\.?a\.?|undergraduate|equivalent)\b/i.test(s)) continue;
      return true;
    }
  }
  return false;
}

export function parsePhD(text) {
  let out = null;
  for (const s of sentences(text)) {
    if (!/\bph\.?\s?d\b|doctorate|doctoral/i.test(s)) continue;
    if (PREF_RE.test(s)) { out ??= 'preferred'; continue; }
    if (/\b(master'?s?|m\.?s\.?|ms|mba|bachelor'?s?|b\.?s\.?|b\.?a\.?|equivalent)\b/i.test(s) && /\b(or|and\/or)\b/i.test(s)) { out ??= 'preferred'; continue; }
    return 'required';
  }
  return out;
}

// "Required qualifications / skills / experience" added Dec 2: without it a posting's requirements section started at
// its "Preferred qualifications" heading (Thunkable), so required tools read as mere mentions.
// Dec 27, 2026: curly apostrophes and the everyday headings below were missed (204 of 583 saved postings had no requirements part).
const REQ_HEAD = /^(#+\s*)?(requirements|qualifications|required (qualifications|skills|experience)|minimum (requirements|skills)|minimum qualifications|basic qualifications|preferred qualifications|what you(['’]| wi)?ll (bring|need)|what you (bring|need(?! to know))|wh(at|o) we(['’]re| are) looking for|who you are|you have|you might be|about you|skills( and experience)?|must[- ]haves?|nice[- ]to[- ]haves?|experience|your background|you bring|you(['’]ll)? (have|bring)|(job|role|position|key|general|basic|mandatory|job[- ]specific minimum|desired|required) ((technical|education|interpersonal|competencies|qualifications|requirements|skills|and|&) )*(requirements|qualifications|skills|competencies|experience|education)|education(,? (and|&)|\/|,)( work)? ?experience|knowledge(,| and| &) skills|(to thrive in this role|you (might|may|will|['’]ll) (thrive|be a (good|great|strong) fit)))\b/i;
// "Nice to have" can't be where the requirements start; without another heading the whole posting is read.
const NICE_HEAD = /^(#+\s*)?(nice[- ]to[- ]haves?|nice if you have|preferred|desired|bonus)\b/i;
const END_HEAD = /^(#+\s*)?(benefits|perks|compensation|pay (range|transparency)|salary|base pay|the (base|annual|hiring)|about (us|the company|[A-Z])|equal (employment|opportunity)|what we offer|why (join|work)|our (benefits|commitment)|we offer|life at)\b/i;

// Requirement section text if found (else the whole text).
export function requirementsText(raw) {
  const text = splitRunOn(raw);
  const lines = text.split('\n');
  let start = -1;
  let nice = false; // past a "Nice to have" heading, a long line is one of its items, not a new heading
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (l.length >= 90 || !REQ_HEAD.test(l)) continue;
    if (NICE_HEAD.test(l)) { nice = true; continue; }
    if (l.length > 45 && (nice || /^you['’]ll have\b/i.test(l)) && !l.endsWith(':')) continue;
    start = i; break;
  }
  if (start < 0) return { text: String(text || ''), found: false };
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (END_HEAD.test(lines[i].trim()) && lines[i].trim().length < 90) { end = i; break; }
  return { text: lines.slice(start, end).join('\n'), found: true };
}

// The job itself, for the hire model's title gate: from the first duties or requirements heading to the benefits /
// "about us" / equal-opportunity text (else the whole text). Duties count: "build dashboards in Tableau" is the job
// using her skills even when the requirements list doesn't repeat it.
const DUTY_HEAD = /^(#+\s*)?(responsibilities|key responsibilities|what you('| wi)?ll (do|be doing|own|work on|accomplish)|what you will do|the role|about the role|your role|in this role|role overview|job summary|position summary|summary of (the )?(role|position)|duties|essential (duties|functions)|day[- ]to[- ]day|job description|the opportunity|what you'?ll be doing|how you('ll)? (contribute|make an impact)|your impact|the work)\b/i;
export function roleText(text) {
  const lines = String(text || '').split('\n');
  let start = -1;
  for (let i = 0; i < lines.length; i++) { const l = lines[i].trim(); if (l.length < 90 && (DUTY_HEAD.test(l) || REQ_HEAD.test(l))) { start = i; break; } }
  if (start < 0) return { text: String(text || ''), found: false };
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) { const l = lines[i].trim(); if (l.length < 90 && END_HEAD.test(l) && !/^(#+\s*)?about (the role|you|this role)/i.test(l)) { end = i; break; } }
  const role = lines.slice(start, end).join('\n');
  // Benefits listed between the duties and the requirements ended the reading too early (Dec 27, 2026).
  const req = requirementsText(text);
  return { text: req.found && !role.includes(req.text.slice(0, 200)) ? role + '\n' + req.text : role, found: true };
}

// Points each reach costs when settings don't say (settings saved before Dec 2 lack these keys).
export const REACH = { senior: 4, yearsFive: 4, phdPreferred: 4, mastersRequired: 8, modelingScience: 8, clearance: 10 };
// Reaches adding up to this many points put a role in the Stretch section (tiers.stretchReachMin).
export const REACH_STRETCH_MIN = 8;


// Degrees for the hire model: { masters, phd }, each 'required' | 'preferred' | null.
// A sentence that also accepts a bachelor's (or "equivalent experience") asks for no higher degree, unless it
// says the higher one is preferred ("Bachelor's required, Master's preferred"). "Master's or PhD" = master's required.
const PHD = /\bph\.?\s?d\b|doctorate|doctoral/i;
const BACHELOR = /\b(bachelor'?s?|b\.?s\.?|b\.?a\.?|ba\/bs|bs\/ba|undergraduate|equivalent(?! in (?!experience|work|practical))|4-year degree|four-year degree)\b/i; // "Master's degree or equivalent in social work" is still a master's
export function parseDegree(text) {
  const out = { masters: null, phd: null };
  const set = (k, v) => { if (v === 'required' || !out[k]) out[k] = v; };
  let prefSection = false;
  const all = String(text || '').split('\n').map((x) => x.trim()).filter(Boolean);
  for (const [i, l] of all.entries()) {
    // "Master's and 4+ years" / "OR" / "Bachelor's and 6+ years" on their own lines (Gilead): choices, not an ask.
    const choice = /^(?:and\/)?or\b[;:,.]?$/i.test(all[i + 1] || '') || /,?\s+or[;:,]?$/i.test(l);
    if (headSized(l) && !MASTERS.test(l) && !PHD.test(l)) {
      if (itemLine(l)) { /* an item, not a heading */ }
      else if (PREF_RE.test(l)) prefSection = true;
      else if (/requirement|qualification|must|minimum|basic|what you|you have|about you/i.test(l)) prefSection = false;
    }
    let prev = '';
    for (const s of sentences(l)) {
      const ms = MASTERS.test(s), phd = PHD.test(s.replace(/\b(?:MD|M\.D\.|DO|RN|MPH),\s*Ph\.?\s?D\.?/g, '')); // "Mustafa Sahin, MD, PhD" is a person
      // "Bachelor's … with 3 years; or a Master's … with 1 year" (JPL): the other choice, not an ask.
      const other = /^(?:and\/)?or\b/i.test(s) && BACHELOR.test(prev);
      prev = s;
      if ((!ms && !phd) || other || (choice && !PREF_RE.test(s))) continue;
      const pref = prefSection || PREF_RE.test(s);
      if (BACHELOR.test(s)) {
        if (!pref) continue;
        if (ms) set('masters', 'preferred');
        else set('phd', 'preferred');
        continue;
      }
      if (ms) set('masters', pref ? 'preferred' : 'required');
      else set('phd', pref ? 'preferred' : 'required');
    }
  }
  return out;
}

// ---------- the hire model (Dec 2, 2026; docs/hireability-model.md) ----------
// Score = Chance x Worth / 100. Every value here is a prior, not a measurement; settings `hire.*` override any of
// them, and settings saved before Dec 2 (no `hire` block) use these. DECISIONS.md lists them.
export const HIRE = {
  herYears: 3, // her claimable years (instructor 2025-26, BI intern 2023, lab manager 2021-22): for Alex to confirm
  gap: { R: 0.70, A: 0.97, P: 0.92, M: 1.00 }, // required, listed next to a tool she has, preferred, mentioned outside the requirements
  yearsOver: [0.70, 0.45], // years asked over hers: +1, +2 (6+ is dropped by yearsLimits.dropFrom)
  yearsPreferredOver: 0.90,
  masters: { required: 0.35, preferred: 0.90 },
  phd: { required: 0.35, preferred: 0.60 }, // PhD required on a science title (phdRolePattern) is dropped instead
  senior: 0.85, lead: 0.75, manager: 0.60,
  leadPattern: '\\blead(er)?\\b',
  analyticsTitle: 'analytic|data|insight|intelligence|reporting|metric|\\bbi\\b|quant|statistic',
  managerPattern: '\\b(manager|mgr)\\b',
  clearance: 0.20,
  freshness: [
    { maxHours: 48, x: 1.00, label: 'under 48 h' },
    { maxHours: 96, x: 0.92, label: '2-4 days' },
    { maxHours: 168, x: 0.85, label: '4-7 days' },
    { maxHours: 336, x: 0.70, label: '1-2 weeks' },
    { maxHours: 504, x: 0.50, label: '2-3 weeks' },
  ],
  remote: 0.75, // a national applicant pool
  staffing: 0.85, ghost: 0.50, repost: 0.85,
  noCoreTool: 0.85, // an analyst-family title naming no SQL, BI tool or Python (full posting only)
  noPayInCA: 0.95,
  titleFactor: { data: 1.00, adjacent: 0.85, other: 0.70 },
  pay: { zero: 60000, full: 140000, min: 0.25, unknown: 0.5 },
  place: { la: 1.00, 'la-remote': 1.00, sd: 1.00, 'remote-us': 0.95, oc: 0.90, 'remote-unclear': 0.85 },
  contract: 0.85,
  // The title gate: a title outside the analyst / BI / data family is analyzed when its duties and requirements
  // name gateMinSkills of these (her core skills) including gateRequire, or gateMinWithout of them in any mix.
  // Tightened from "any 2" after the Dec 2 measurement (reports/scoring-v2-before-after-2026-12-02.md): 2 without
  // SQL let in accounts payable, compliance and coordinator roles.
  gateMinSkills: 2,
  gateRequire: 'SQL',
  gateMinWithout: 3,
  gateSkills: [
    { key: 'SQL', pattern: '\\bsql\\b|\\bt-sql\\b|\\bpostgres\\w*|\\bmysql\\b|sql server|\\bredshift\\b' },
    { key: 'Tableau', pattern: '\\btableau\\b' },
    { key: 'Power BI', pattern: '\\bpower ?bi\\b|\\bdax\\b' },
    { key: 'Excel (pivot, XLOOKUP, Power Query)', pattern: 'pivot ?tables?|\\bpivots\\b|xlookup|vlookup|index[/ ]match|power query|advanced excel|excel \\(advanced\\)|excel (formulas|modeling|macros)' },
    { key: 'Python', pattern: '\\bpython\\b|\\bpandas\\b' },
    { key: 'R', pattern: '\\bR\\b(?![&/-])|\\brstudio\\b|\\btidyverse\\b', caseSensitive: true },
    { key: 'BigQuery', pattern: '\\bbig ?query\\b' },
    { key: 'dashboards', pattern: 'dashboard' },
    { key: 'KPIs', pattern: '\\bkpis?\\b|key performance indicator' },
    { key: 'data analysis', pattern: 'data analy(sis|ses|tics)|analy[sz](e|ing) (the |large |complex )?data' },
  ],
  // Sections: fixed numbers, set once from the Dec 2 before/after run (PROGRESS.md). Never set per run.
  applyMinScore: 33, strongMinScore: 25, checkMinScore: 25,
  stretchChanceBelow: 30, stretchWorthMin: 70,
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
// Code defaults with the settings' `hire` block on top (one level deep for the factor maps).
export function hireSettings(cfg) {
  const out = { ...HIRE };
  for (const [k, v] of Object.entries(cfg?.hire || {})) {
    if (k.startsWith('_')) continue;
    out[k] = isObj(v) && isObj(HIRE[k]) ? { ...HIRE[k], ...v } : v;
  }
  return out;
}
// ---------- the fit model (Dec 3, 2026; docs/fit-model.md) ----------
// Alex, Dec 3: "odds of hearing back" is unsubstantiated; score only how well her skills line up with the posting.
// Fit = 100 x (sum of met x weight) / (sum of weight) over what the posting itself asks: each of her skills and each
// gap it names, its years, its degree, a clearance. Nothing about freshness, applicant pools, who posted it, pay or
// place goes into the score; those stay filters, facts and ordering. Basis (docs/fit-model.md): demands-abilities fit
// (Kristof-Brown et al. 2005), LinkedIn's "x of y skills match" (y = what the job asks), and OPM category rating
// (minimum qualifications first, then fixed categories: 90 / 80 / 70 in the published agency examples).
export const FIT = {
  herYears: 3, // her claimable years (instructor 2025-26, BI intern 2023, lab manager 2021-22): Alex confirmed 3 (DECISIONS #18)
  // The project and program track (Alex, Dec 27, 2026: "focus more on finding roles in project management"). Its years are
  // counted apart: Research Lab Manager (2021-2022) is the one dated role that ran a program. For Alex to confirm.
  // minItems: project postings say "timelines" everywhere, so one match proves little; a fit there needs this many
  // checkable asks (skills, gaps or years), or the role goes to "Read the posting first".
  pm: { herYears: 2, minItems: 2 },
  // Listing order between tracks inside one place: lowest first, a family not named here counts 1.
  trackOrder: { pm: 0 },
  weight: { required: 1, preferred: 0.5 }, // a preferred item counts half: the one number here that is a choice, not a count
  // A senior, lead or manager title that states no years is counted as asking this many (an assumption, shown on the role).
  seniorAssumedYears: 5,
  // OPM category cutoffs (Best qualified 90+, Well qualified 80+, Qualified 70+), fixed before any run.
  best: 90, good: 80, qualified: 70,
  // Reach: under `qualified` or short a credential, with a posted (or Adzuna-estimated) pay midpoint at least this.
  reachPayMin: 116000,
  // A posting asking this many years or more (6+ drops) is never Best or Good fit: she has herYears (Alex, Dec 10;
  // DECISIONS #33). The years still count in the fit as her share of the years asked.
  gateYears: 5,
  // Catalog keys that are credentials (a license or certificate, not a tool): required ones keep a role out of Best and Good fit.
  credentials: ['CPA', 'PMP', 'Six Sigma', 'professional license (LCSW, RN, PE, attorney)', 'clinical trials'],
  // A narrower skill of hers counts once with its parent when both are named (MySQL is SQL; Power Query and VBA are Excel).
  mergeInto: { MySQL: 'SQL', 'Power Query': 'Excel', VBA: 'Excel', 'scikit-learn': 'Python' },
  // Soft or office skills of hers that the gap catalog has no counterpart for: counting them only when she has them
  // would lift every fit one way, so they are shown but not counted.
  notItems: ['stakeholders', 'Google Workspace'],
  // A fit needs at least this many tools or methods (hers or gaps) named in the posting; with none, years and degree
  // alone say nothing about her skills, and the role goes to "Read the posting first".
  minSkillItems: 1,
  // Level numbers after the job word count as a senior title ("Analytics Engineer 5", "Data Analyst IV").
  levelPattern: '\\b(analyst|engineer|scientist|developer|specialist)\\s+(iv|v|vi|[4-9])\\b',
  // Within a section the roles are equals by fit (OPM: categories are not ranked inside), so they are listed by her
  // place order (BRIEF.md: LA and San Diego first, Orange County next, remote last), then pay, then fit, then newest.
  placeOrder: { la: 0, sd: 0, 'la-remote': 1, oc: 2, 'remote-us': 3, 'remote-unclear': 4 },
  // Pay orders roles inside a section (Alex, Dec 4: "a higher paying position should be pushed up somewhat"); it never
  // moves a role between sections and is not in the score. Pay midpoint (posted, or Adzuna's estimate) in steps of
  // this many dollars, highest first; within a step, higher fit first. Roles with no pay at all come after those with pay.
  payStep: 10000,
  // "Apply today" (Alex, Dec 4: "newer postings are genuinely better"): a Best or Good fit whose posting date is at
  // most this many days old is listed in its own section above Best fit. Not in the score. 4 days = 96 hours: the
  // St. Louis Fed found 56% of a posting's applications arrive in its first 96 hours (Nov 2017); TalentWorks (a vendor,
  // method not public) reports about 8x the interview odds for applying within 96 hours. A choice, from those.
  applyTodayDays: 4,
};
// A Best or Good fit with a real posting date (not "first seen") within `days` of now: the Apply today section.
// Works on hunt jobs (j.a.ageBasis) and app jobs (j.ageBasis). Browser-safe; the app has its own copy.
export function isApplyToday(j, nowMs = Date.now(), days = FIT.applyTodayDays) {
  if (!days || !(j.tier === 'apply' || j.tier === 'strong')) return false;
  if ((j.ageBasis ?? j.a?.ageBasis) !== 'posted') return false;
  const t = Date.parse(j.postedAt || '');
  return Number.isFinite(t) && nowMs - t <= days * 86400000;
}
export function fitSettings(cfg) {
  const out = { ...FIT };
  for (const [k, v] of Object.entries(cfg?.fit || {})) {
    if (k.startsWith('_')) continue;
    out[k] = isObj(v) && isObj(FIT[k]) ? { ...FIT[k], ...v } : v;
  }
  return out;
}
// Listing order inside a section on fit runs: place, then pay step, then fit, then newest. Browser-safe; the app has its own copy.
export function fitOrder(placeOrder = FIT.placeOrder, payStep = FIT.payStep, trackOrder = FIT.trackOrder) {
  const k = (j) => trackOrder?.[j.family ?? j.a?.family] ?? 1;
  const p = (j) => placeOrder[j.loc ?? j.a?.loc] ?? 9;
  const s = (j) => (typeof j.score === 'number' ? j.score : j.score?.total ?? -1);
  const age = (j) => j.age ?? j.a?.ageHours ?? 0;
  // App jobs carry payMid; hunt jobs carry it on the score.
  const pay = (j) => { const m = j.payMid ?? j.score?.payMid ?? null; return m == null || !payStep ? -1 : Math.floor(m / payStep); };
  return (a, b) => p(a) - p(b) || k(a) - k(b) || pay(b) - pay(a) || s(b) - s(a) || age(a) - age(b);
}

// "fit" unless the settings ask for the Dec 2 hire model or the old points model.
export const scoreModelOf = (cfg) => (cfg?.scoreModel === 'points' ? 'points' : cfg?.scoreModel === 'hire' ? 'hire' : 'fit');

// The settings a role's page explains its score with (GET /api/job on both doors, app/server.mjs and
// lib/cloud-api.mjs): one list, so a key can't go missing on one door ("Points by place: 0", Dec 2).
export function jobSettings(cfg) {
  const pick = ['payFloorAnnual', 'contractMinHourly', 'penalties', 'bonuses', 'skillsPointsMax', 'payFullScoreAnnual', 'maxAgeDays', 'tiers', 'gapPenaltyEach', 'gapPenaltyMax', 'locationPoints', 'yearsPoints', 'freshness'];
  const { gateSkills, ...hire } = hireSettings(cfg);
  return { ...Object.fromEntries(pick.map((k) => [k, cfg[k]])), scoreModel: scoreModelOf(cfg), hire: { ...hire, gateSkills: gateSkills.map((s) => s.key) }, fit: fitSettings(cfg) };
}

// Title families for the hire model's title factor: titleGroups[].family ('data' unless marked; the business or
// ops analyst group, needsBI, is 'adjacent'), else 'other'.
// A title in the catch-all analyst group (needsBI) that also has an analytics word ("Revenue Intelligence Analyst",
// "Data Quality Analyst") is in her family; "Business Analyst" or "Operations Analyst" is adjacent.
const familyOf = (g, title, H) => {
  if (!g) return 'other';
  if (g.family) return g.family;
  if (!g.needsBI) return 'data';
  return new RegExp(H.analyticsTitle, 'i').test(title) ? 'data' : 'adjacent';
};
// A skill or gap marked `track: "pm"` in the settings (budgets, vendors, timelines…) is an ask only on that track: a data
// posting that mentions a budget isn't asking her to run one.
// A line that opens with the week's hours, under 30 ("• 6 hours weekly"): a part-time or volunteer post whatever its label says.
export const fewHours = (text) => /^[\s•*\-]*(?:[1-9]|[12]\d)(?:\s*(?:-|–|to)\s*(?:[1-9]|[12]\d))?\s*(?:hours|hrs)\s*(?:weekly|(?:\/|per|a|each)\s*(?:week|wk))\b/im.test(String(text || ''))
  || /\(part[- ]time work\b|\bthis is an? (?:\w+ )?part[- ]time\b/i.test(String(text || ''));
// `track: "data"` is the other way round: an ask on every title but a project one ("forecasting" there is a budget forecast).
// "Ability to travel up to 85%", "50% domestic travel", "Travel: 20-25%": the largest share named, from 25% up.
export function travelShare(text) {
  let best = 0;
  for (const m of String(text || '').matchAll(/\btravel\w*\b[^.\n%$]{0,60}?(\d{1,3})\s?%|(?<![\d$])(\d{1,3})\s?%\s+(?:\w+\s+){0,3}travel/gi)) { const n = Number(m[1] || m[2]); if (n >= 25 && n <= 100 && n > best) best = n; }
  return best || null;
}
export const onTrack = (s, family) => !s.track || (s.track === 'data' ? family !== 'pm' : s.track === family);
export const FAMILY_LABEL = { pm: 'project or program title', data: 'analyst, BI or data title (her family)', adjacent: 'adjacent title', other: 'title outside the analyst family' };
const fx = (x) => Math.round(x * 1000) / 1000;
const DATA_WORDS = /data|analy|insight|intelligence|scien|quant|report|metric|\bbi\b|statistic|tableau|sql/i;

export function makeAnalyzer(cfg) {
  const re = (p, f = 'i') => new RegExp(p, f);
  const model = scoreModelOf(cfg);
  const H = hireSettings(cfg);
  const FT = fitSettings(cfg);
  // The fit model reads postings the way the hire model does (the wider title gate, the gap catalog, the degree
  // parser); only the score and the sections differ. `wide` = either of them.
  const wide = model !== 'points';
  const gen = wide ? 'hire' : 'points';
  // Entries marked `model: "hire"` (both wide models) or `model: "points"` apply only under that model; disabled ones never.
  const inModel = (x) => !x.disabled && (!x.model || x.model === gen);
  const groups = cfg.titleGroups.filter(inModel).map((g) => ({ ...g, re: re(g.pattern) }));
  const outs = cfg.titleOut.filter(inModel).map((o) => ({ ...o, re: re(o.pattern) }));
  // Project roles in a trade she has no background in (construction): the title says so, or the posting uses enough of its words.
  const pmOuts = (cfg.pmOut || []).filter((o) => !o.disabled).map((o) => ({ ...o, titleRe: re(o.title), textRe: re(o.text, 'gi') }));
  const pmOutReasons = (job, snippet) => pmOuts.filter((o) => o.titleRe.test(job.title || '')
    || new Set((String(job.text || '').match(o.textRe) || []).map((x) => x.toLowerCase())).size + (o.titleRe.test(job.department || '') ? 1 : 0) >= (snippet ? 2 : o.min ?? 3)).map((o) => o.reason);
  const descOuts = (cfg.descriptionOut || []).map((o) => ({ ...o, re: re(o.pattern) }));
  const skillList = cfg.skills.filter((s) => !s.model || s.model === gen);
  const skills = skillList.map((s) => ({ ...s, re: re(s.pattern, s.caseSensitive ? '' : 'i') }));
  const senior = re(cfg.seniorPattern);
  const junior = re(cfg.juniorPattern);
  const staffing = re(cfg.staffingAgencies);
  const gig = re(cfg.gigPlatforms);
  const ghost = re(cfg.ghostPatterns);
  const phdRole = re(cfg.phdRolePattern);
  const ties = (cfg.pastTies || []).map((t) => ({ ...t, re: re(t.pattern) }));
  const prefInd = new Set((cfg.preferredIndustries || []).map((s) => s.toLowerCase()));
  const modelingTerms = (cfg.modelingTerms || []).map((p) => re(p));
  const clearance = cfg.clearancePattern ? re(cfg.clearancePattern) : null;
  const loc = makeLocator(cfg.places);
  // Years limits (defaults match the original hardcoded rules: drop 6+, stretch 4-5, senior titles up to 4).
  const Y = { dropFrom: 6, stretchFrom: 4, seniorMax: 4, ...(cfg.yearsLimits || {}) };
  const pen = (key) => cfg.penalties?.[key] ?? REACH[key] ?? 0;
  const AREA = { la: 'la', 'la-remote': 'la', sd: 'sd', oc: 'oc', 'remote-us': 'remote', 'remote-unclear': 'remote' };
  const AREA_OFF = { la: 'LA switched off', sd: 'San Diego switched off', oc: 'Orange County switched off', remote: 'remote switched off' };
  // Hire model: the gate's core skills, the gap catalog (Grow's skills plus the extra hard requirements), title words.
  const gateSkills = (H.gateSkills || []).map((s) => ({ key: s.key, re: re(s.pattern, s.caseSensitive ? '' : 'i') }));
  const gapNodes = wide ? jobGapNodes(cfg.skills) : [];
  const gapById = new Map(gapNodes.map((n) => [n.id, n]));
  const have = wide ? haveSkills(cfg.skills) : [];
  // Fit model: her skills (and the one her degree covers) as nodes for the same line reader, so what she has is
  // classed required / preferred exactly the way gaps are.
  const metNodes = model === 'fit' ? skills.filter((s) => s.has === true || s.has === 'adjacent').map((s) => ({ id: s.key, key: s.key, re: s.re, owned: false, adjacent: s.has === 'adjacent', track: s.track })) : [];
  const leadRe = re(H.leadPattern), managerRe = re(H.managerPattern);
  const levelRe = re(FT.levelPattern);
  const CORE = ['SQL', 'Tableau', 'Power BI', 'BigQuery', 'Python', 'R'];

  const titleGroup = (title) => groups.find((g) => g.re.test(title)) || null;
  // `wide` outs (other professions, for the wider gate) leave analyst / BI / data titles alone ("Clinical Data Analyst" stays).
  const outReasons = (title, fam) => outs.filter((o) => !(o.wide && fam === 'data') && o.re.test(title)).map((o) => o.reason);

  function skillMatch(text, reqText, family) {
    const matched = [], adjacent = [], gaps = [];
    for (const s of skills) {
      if (!onTrack(s, family)) continue;
      if (s.has === true && s.re.test(text)) matched.push(s.key);
      else if (s.has === 'adjacent' && s.re.test(text)) adjacent.push(s.key);
      else if (s.has === false && s.re.test(reqText)) gaps.push(s.key);
    }
    return { matched, adjacent, gaps };
  }

  // Gate rule 2: which of her core skills the title and requirements name.
  const gateHits = (title, reqText) => gateSkills.filter((s) => s.re.test(`${title}\n${reqText}`)).map((s) => s.key);
  const gatePasses = (hits) => (hits.length >= H.gateMinSkills && (!H.gateRequire || hits.includes(H.gateRequire))) || hits.length >= (H.gateMinWithout ?? Infinity);
  const gateNeed = () => `${H.gateMinSkills}${H.gateRequire ? ` including ${H.gateRequire}` : ''}${H.gateMinWithout ? `, or any ${H.gateMinWithout}` : ''}`;

  // The cheap part of the title gate, before duplicates are folded (lib/hunt-core.mjs). Points model: a data word
  // in the title. Hire model: a title not ruled out, and an analyst / BI / data title, or a posting whose title and
  // requirements name enough of her core skills, or an Adzuna skills search that found them.
  function candidate(job) {
    const title = job.title || '';
    if (model === 'points') return DATA_WORDS.test(title);
    const fam = familyOf(titleGroup(title), title, H);
    if (outReasons(title, fam).length) return false;
    if (fam === 'data' || fam === 'pm') return true;
    // A snippet shows neither the level nor the work, so only an adjacent title (ops, business, marketing… analyst,
    // associate, coordinator, specialist) found by an Adzuna skills search gets in on one.
    if (job.truncated && (job.text || '').length < 1500) return fam === 'adjacent' && !!job.foundBy;
    const text = job.text || '';
    if (!text) return false;
    return gatePasses(gateHits(title, roleText(text).text));
  }

  // Returns the analysis object; `drop` holds reasons (empty = kept).
  function analyze(raw, now = Date.now()) {
    // "Master\u2019s degree required" with a curly apostrophe is the same ask as "Master's" (Dec 27, 2026).
    const job = { ...raw, text: splitRunOn(raw.text).replace(/[\u2018\u2019]/g, "'") };
    const title = job.title || '';
    const text = job.text || '';
    const both = `${title}\n${text}`;
    const drop = [], tags = [];
    const a = { drop, tags, model };

    if (gig.test(job.company)) drop.push('AI training gig platform');
    a.group = titleGroup(title);
    a.family = familyOf(a.group, title, H);
    drop.push(...outReasons(title, a.family));
    if (model === 'points' && !a.group) drop.push('title not a target');
    a.titleMatched = !!a.group && !drop.some((r) => r === 'AI training gig platform');

    if (job.employment === 'intern') drop.push('fellowship, internship or program');
    if (job.employment === 'part-time' || fewHours(text)) drop.push('part-time or volunteer');
    if (job.employment === 'contract' || /\bcontract(or)?\b|\btemp(orary)?\b/i.test(title)) tags.push('contract');

    a.loc = loc.classify(job.locations || [], job.workplace, text);
    if (!a.loc) drop.push('outside LA, OC and remote-US');
    if (a.loc && cfg.areas && cfg.areas[AREA[a.loc]] === false) drop.push(AREA_OFF[AREA[a.loc]]);
    if (a.loc === 'remote-unclear') tags.push('remote, US eligibility unstated');

    const posted = job.postedAt ? Date.parse(job.postedAt) : null;
    const seen = job.firstSeen ? Date.parse(job.firstSeen) : now;
    a.ageBasis = posted ? 'posted' : 'first seen';
    a.ageHours = Math.max(0, (now - (posted ?? seen)) / 3.6e6);
    if (a.ageHours > cfg.maxAgeDays * 24) drop.push(`older than ${cfg.maxAgeDays} days`);

    const pay = job.pay;
    // Adzuna gives a 500-character snippet; rules that need the full posting soften for it.
    a.snippet = !!job.truncated && text.length < 1500;
    if (a.snippet) tags.push('snippet only: read the full posting');
    // How much of the posting the score rests on: 'snippet' = fit unverified (tier "check"), 'full' = the whole posting.
    a.evidence = a.snippet ? 'snippet' : 'full';
    a.textFrom = job.textFrom || null; // 'pasted' when she pasted the full posting for a snippet role
    if (pay?.annualMax && pay.annualMax < cfg.payFloorAnnual) {
      if (pay.predicted) tags.push(`estimated pay under $${Math.round(cfg.payFloorAnnual / 1000)}k`);
      else drop.push(`pay max under $${Math.round(cfg.payFloorAnnual / 1000)}k`);
    }
    if (tags.includes('contract') && cfg.contractRoles === 'drop') drop.push('contract role');
    if (tags.includes('contract') && pay?.period === 'hour' && pay.max < cfg.contractMinHourly) drop.push(`contract under $${cfg.contractMinHourly}/h`);

    // Reaches are graded (Alex, Dec 2: "senior" alone sank good matches). Each one costs its own points
    // (penalties.<key>, defaults in REACH); only a large total moves a role to the Stretch section.
    // The "stretch: …" tag texts stay as they were: the screens and Grow read them.
    a.reach = [];
    const reach = (tag, label, key) => { tags.push(tag); a.reach.push({ label, points: pen(key) }); };
    const yrs = parseYears(text);
    // The Adzuna search probe (lib/adzuna-probe-core.mjs): for a snippet role, which of her skills and gap items the
    // whole posting mentions, and the largest "N years" in it. Pasted text wins: a pasted role is no snippet.
    const est = model === 'fit' && a.snippet && job.probe?.status === 'done' && cfg.adzuna?.probe?.enabled !== false ? job.probe : null;
    // The years found count in the fit; they drop a role only with adzuna.probe.dropOnYears (off: "the largest N
    // years anywhere" can't tell "5-7 years" or "for over 10 years" from an ask; docs/adzuna-probe.md).
    const probeYears = est?.years != null && (yrs.min == null || est.years > yrs.min) ? est.years : null;
    if (probeYears != null && cfg.adzuna?.probe?.dropOnYears === true) { yrs.min = probeYears; a.yearsFrom = 'adzuna-search'; }
    const fromSearch = a.yearsFrom ? " (from Adzuna's search)" : '';
    a.years = yrs.min;
    a.yearsPreferred = yrs.preferred;
    a.senior = senior.test(title);
    if (yrs.min != null && yrs.min >= Y.dropFrom) drop.push(`asks ${yrs.min}+ years${fromSearch}`);
    else {
      if (a.senior) {
        if (yrs.min == null && cfg.seniorUnknownYears === 'drop' && !a.snippet) drop.push('senior or lead title, years not stated');
        else if (yrs.min != null && yrs.min > Y.seniorMax) drop.push(`senior or lead title asking ${yrs.min}+ years${fromSearch}`);
        else reach(yrs.min == null ? 'stretch: senior or lead title, years unknown' : 'stretch: senior or lead title', 'senior or lead title', 'senior');
      }
      if (yrs.min != null && yrs.min >= Y.stretchFrom) {
        // 4 years: the years points already drop from +10 to +2. 5 years: a reach of its own on top.
        if (yrs.min > Y.stretchFrom) reach(`stretch: asks ${yrs.min}+ years`, `asks ${yrs.min}+ years`, 'yearsFive');
        else tags.push(`stretch: asks ${yrs.min}+ years`);
      }
    }

    a.phd = parsePhD(text);
    if (a.phd === 'required' && phdRole.test(title)) drop.push('PhD required');
    if (a.phd === 'preferred' && phdRole.test(title)) reach('stretch: PhD preferred', 'PhD preferred', 'phdPreferred');
    a.masters = parseMasters(text);
    if (a.masters) reach("stretch: master's required", "master's required", 'mastersRequired');

    const req = requirementsText(text);
    a.reqFound = req.found;
    a.skills = skillMatch(both, `${title}\n${req.text}`, a.family);
    // Modeling-heavy: several distinct ML / experimentation methods in the requirements.
    a.modeling = modelingTerms.filter((m) => m.test(req.found ? req.text : text)).length;
    a.modelingHeavy = a.modeling >= cfg.modelingHeavyMin;
    a.modelingScience = a.modelingHeavy && phdRole.test(title);
    if (a.modelingScience) reach('stretch: modeling-heavy science role', 'modeling-heavy science role', 'modelingScience');
    else if (a.modelingHeavy) tags.push('modeling-heavy');
    a.noCoreTool = !a.snippet && !a.skills.matched.some((k) => CORE.includes(k));
    if (model === 'points') {
      if (a.noCoreTool) tags.push('no SQL, BI tool or Python named');
      if (a.group?.needsBI) {
        const m = new Set(a.skills.matched);
        const bi = ['Tableau', 'Power BI', 'BigQuery', 'Python', 'dashboards'].some((k) => m.has(k)) || a.skills.gaps.includes('Looker / LookML');
        if (!(m.has('SQL') && bi)) {
          // A 500-character snippet can't show the tools; keep analytics-titled ones and say so.
          if (a.snippet && /analytic|insight|data|reporting|intelligence/i.test(title)) tags.push('check: SQL and BI not confirmed');
          else drop.push('business or ops analyst without SQL plus BI');
        }
      }
    } else {
      // The title gate, rule 2 (needsBI folds into it): a title outside the analyst / BI / data family must name
      // enough of her core skills (gatePasses). Rule 3: a manager title asking more than her years + 1 is out.
      a.gate = gateHits(title, roleText(text).text);
      if (a.family === 'pm') drop.push(...pmOutReasons(job, a.snippet));
      else if (a.family !== 'data') {
        if (a.snippet) {
          if (a.family === 'adjacent' && job.foundBy) a.gateNote = `Adzuna's skills search found "${job.foundBy}" in the full posting`;
          else drop.push("title outside the analyst family, and a snippet can't show her skills");
        } else if (!text) drop.push('title outside the analyst family, and no posting text to check her skills');
        else if (!gatePasses(a.gate)) drop.push(`title outside the analyst family naming ${a.gate.length ? a.gate.join(', ') : 'none'} of her core skills (needs ${gateNeed()})`);
      }
      if (a.noCoreTool && a.family === 'data') tags.push('no SQL, BI tool or Python named');
      // A project or program manager runs the work, not a team, so the people-manager rules don't apply to that track.
      a.manager = managerRe.test(title) && a.family !== 'pm';
      // Fit model section holds (Dec 4, 2026; DECISIONS #24), shown as tags; tier() applies them. Not score factors.
      if (model === 'fit' && a.manager) tags.push('people-manager title: not Best or Good fit');
      // Senior, Sr or Lead (not level III: BRIEF lists Data Analyst III as a target). Alex, Dec 4: out of Best and Good
      // fit (DECISIONS #25, replacing #9's keep-where-the-score-puts-it); the existing "senior or lead title" tag shows it.
      a.seniorLead = model === 'fit' && (/\b(senior|sr)\b/i.test(title) || leadRe.test(title));
      if (model === 'fit' && a.family === 'other') tags.push('title outside the analyst family: fit covers only the data asks');
      if (a.manager && a.years != null && a.years > H.herYears + 1) drop.push(`people-manager title asking ${a.years}+ years${fromSearch}`);
      a.degree = parseDegree(text);
    }
    if (clearance && clearance.test(both)) reach('stretch: security clearance required', 'security clearance required', 'clearance');
    for (const o of descOuts) if (o.re.test(text)) drop.push(o.reason);
    // She lives in California and holds no clearance: postings that rule either out are dropped (DECISIONS #28).
    a.caBar = californiaBar(text);
    if (a.caBar) drop.push('bars California residents');
    a.activeClearance = activeClearance(text);
    if (a.activeClearance) drop.push('requires an active security clearance');
    // The posting itself places the job abroad ("Location: Remote In India"), whatever the feed said (DECISIONS #29).
    // The title counts too ("Product Analyst - Remote, Latin America", Dec 8, 2026).
    a.abroad = abroadOnly(text) || abroadOnly(title);
    if (a.abroad) drop.push('job located outside the US');
    // Work hours on a clock outside the US (Dec 17, 2026): a tag, not in the fit and not a section hold.
    a.overseasHours = overseasHours(text);
    if (a.overseasHours) tags.push(`overseas hours: ${a.overseasHours}`);

    a.staffing = staffing.test(job.company) || /\b(on behalf of our client|our client is (seeking|looking)|our client,)\b/i.test(text);
    // A quarter of the time or more on the road: worth knowing before she applies. It doesn't change the score.
    const trips = travelShare(text);
    if (trips) tags.push(`travel up to ${trips}%`);
    if (a.staffing) tags.push('staffing agency');
    a.ghost = ghost.test(both);
    if (a.ghost) tags.push('pipeline or evergreen wording');
    a.tie = ties.find((t) => t.re.test(`${job.company} ${text}`))?.name || null;
    if (a.tie) tags.push(`past tie: ${a.tie}`);
    if (job.repost) tags.push('repost');
    if (pay?.predicted) tags.push('pay is Adzuna estimate');
    if (!pay && (a.loc === 'la' || a.loc === 'la-remote' || a.loc === 'sd' || a.loc === 'oc')) tags.push('no pay range listed');

    if (probeYears != null && !a.yearsFrom) { a.years = probeYears; a.yearsFrom = 'adzuna-search'; }
    a.reachPoints = a.reach.reduce((t, r) => t + r.points, 0);
    // A snippet (Adzuna's first 500 characters, mostly "About us") can't show the requirements, so the
    // score rests on title, pay, place and freshness. Say which fit checks couldn't run.
    a.unchecked = a.snippet ? (est ? uncheckedOnEstimate(est) : uncheckedOnSnippet(a)) : [];
    if (model === 'hire') {
      a.stretch = false;
      a.score = hireScore(job, a, req);
      return a;
    }
    if (model === 'fit') {
      a.stretch = false;
      a.score = est ? estimatedFit(job, a, est) : fitScore(job, a, req);
      return a;
    }
    a.stretch = a.reach.length > 0 && a.reachPoints >= (cfg.tiers.stretchReachMin ?? REACH_STRETCH_MIN);
    a.score = score(job, a);
    if (a.snippet) a.score.parts.push({ label: `fit unverified: only ${text.length} characters of the posting, so ${a.unchecked.join(', ')} unknown`, points: 0 });
    return a;
  }

  function uncheckedOnSnippet(a) {
    const out = [];
    if (a.years == null) out.push('years asked');
    out.push('tools asked', 'skill gaps');
    if (!a.phd && !a.masters) out.push('degree asked');
    if (model === 'points' && a.group?.needsBI) out.push('SQL plus a BI tool');
    return out;
  }
  // What Adzuna's search can't tell about a probed snippet role.
  function uncheckedOnEstimate(p) {
    return ['which asks are required and which preferred', 'tools listed as alternatives ("Tableau or Looker")', ...(p.notProbed || []).map((x) => x.name)];
  }

  // ---------- hire model: Chance x Worth ----------
  // Each factor is its own line { side: 'chance' | 'worth', key, label, x }; a gap also carries gap (its id),
  // sev (R, P or A) and tree (a Grow skill, so Grow can plan it; false for SAP, CPA and the like).
  function hireScore(job, a, req) {
    const factors = [];
    const f = (side, key, label, x, extra = {}) => factors.push({ side, key, label, x: fx(x), ...extra });
    const title = job.title || '';
    const snip = a.snippet;

    // Chance: the title against her resume headline (recruiters and ATS screen titles), then its level.
    f('chance', 'title', `title: ${FAMILY_LABEL[a.family]}${a.group ? ` (${a.group.name})` : ''}`, H.titleFactor[a.family] ?? 1);
    if (leadRe.test(title)) f('chance', 'lead', 'lead title', H.lead);
    else if (a.senior) f('chance', 'senior', 'senior title', H.senior);
    if (a.manager) f('chance', 'manager', 'manager title', H.manager);

    // Gaps (full posting only), read line by line the way Grow reads them: required, next to a tool she has, preferred.
    a.gapSev = {};
    if (!snip && job.text) {
      const needs = jobNeeds(job, gapNodes.filter((n) => onTrack(n, a.family)), have) || {};
      const order = { R: 0, A: 1, P: 2, M: 3 };
      for (const [id, sev] of Object.entries(needs).sort((x, y) => order[x[1]] - order[y[1]])) {
        const n = gapById.get(id);
        const name = n.cfgKey || n.name;
        a.gapSev[name] = sev;
        if (sev === 'M') continue;
        // A required second language is disqualifying (she speaks none; Alex, Dec 2, #18). Preferred stays a gap.
        if (sev === 'R' && n.cfgKey === 'a second language') { a.drop.push('requires a second language'); continue; }
        const how = sev === 'R' ? 'required' : sev === 'P' ? 'preferred' : 'listed next to a tool she has';
        f('chance', 'gap', `missing ${name} (${how})`, H.gap[sev], { gap: id, sev, tree: !!n.tree });
      }
      // The card's "gap:" chips: required, preferred and alternative gaps (not mere mentions).
      a.skills.gaps = Object.entries(a.gapSev).filter(([, s]) => s !== 'M').map(([k]) => k);
      // Coverage is shown, never scored: asking for fewer things costs nothing.
      const reqLines = `${title}\n${req.text}`;
      const asked = skills.filter((s) => s.has === true && s.re.test(reqLines)).map((s) => s.key);
      const missing = Object.entries(a.gapSev).filter(([, s]) => s === 'R' || s === 'P').map(([k]) => k);
      a.coverage = { asked: asked.length + missing.length, has: asked.length, hasKeys: asked, missing };
    }

    // Years over hers, degrees, clearance (as far as the text shows them).
    if (a.years != null && a.years > H.herYears) {
      const over = a.years - H.herYears;
      const arr = H.yearsOver;
      const x = arr[over - 1] ?? arr[arr.length - 1] * 0.7 ** (over - arr.length);
      f('chance', 'years', `asks ${a.years}+ years (hers: ${H.herYears})`, x);
    }
    if (a.yearsPreferred != null && a.yearsPreferred > H.herYears && a.yearsPreferred > (a.years ?? 0)) f('chance', 'yearsPreferred', `prefers ${a.yearsPreferred}+ years (hers: ${H.herYears})`, H.yearsPreferredOver);
    if (a.degree?.masters) f('chance', 'masters', `master's ${a.degree.masters}`, H.masters[a.degree.masters]);
    else if (a.degree?.phd && !(a.degree.phd === 'required' && phdRole.test(title))) f('chance', 'phd', `PhD ${a.degree.phd}`, H.phd[a.degree.phd]);
    if (a.tags.includes('stretch: security clearance required')) f('chance', 'clearance', 'security clearance required', H.clearance);
    if (a.noCoreTool && a.family === 'data') f('chance', 'noCoreTool', 'no SQL, BI tool or Python named', H.noCoreTool);

    // Freshness, applicant pool, who posted it.
    const fr = H.freshness.find((s) => a.ageHours <= s.maxHours) || H.freshness[H.freshness.length - 1];
    f('chance', 'fresh', `fresh: ${fr.label} (${a.ageBasis})`, fr.x);
    if (String(a.loc).startsWith('remote')) f('chance', 'remote', 'remote: a national applicant pool', H.remote);
    if (a.staffing) f('chance', 'staffing', 'staffing agency', H.staffing);
    if (a.ghost) f('chance', 'ghost', 'talent-pipeline or evergreen wording', H.ghost);
    if (job.repost) f('chance', 'repost', 'repost of an older listing', H.repost);
    if (a.tags.includes('no pay range listed')) f('chance', 'noPayInCA', 'no pay range (California requires one)', H.noPayInCA);
    if (snip) f('chance', 'unverified', `fit unverified: only ${(job.text || '').length} characters of the posting, so ${a.unchecked.join(', ')} unknown`, 1);

    factors.push(...worthLines(job, a));
    return totals(factors, snip);
  }

  // Worth: pay, place, contract. The hire model scores with them; the fit model keeps them only as facts for Grow's
  // niceness and the Reach section's pay line, never in the score.
  function worthLines(job, a) {
    const out = [];
    const f = (key, label, x, extra = {}) => out.push({ side: 'worth', key, label, x: fx(x), ...extra });
    const p = job.pay;
    if (p?.annualMax) {
      const mid = p.annualMin ? (p.annualMin + p.annualMax) / 2 : p.annualMax;
      f('pay', `pay: midpoint $${Math.round(mid / 1000)}k${p.predicted ? ' (Adzuna estimate)' : ''}`, payFactor(mid), { mid, payKind: p.predicted ? 'estimate' : 'posted' });
    } else {
      // Filled in from the run's median for the same title class once every role is scored (imputePay).
      f('pay', 'pay: not listed (estimated)', H.pay.unknown, { payKind: 'none' });
    }
    if (a.loc) f('place', `place: ${a.loc}`, H.place[a.loc] ?? 1);
    if (a.tags.includes('contract')) f('contract', 'contract', H.contract);
    return out;
  }

  // ---------- fit model: the share of what the posting asks that she has ----------
  // Items { side: 'fit', key, label, req: 'required' | 'preferred', w, met (0-1) }; a gap item also carries gap (its
  // id), sev and tree, the same fields Grow reads on the hire model. Full posting only: a snippet has no fit.
  // Her years on a role's own track, and the words for it.
  const herYearsFor = (a) => (a.family === 'pm' ? { n: FT.pm?.herYears ?? FT.herYears, of: ' in project or program work' } : { n: FT.herYears, of: '' });
  // A project or program manager title with no years stated: of 127 such postings that did say (LA and remote, Dec 27, 2026), the
  // middle one asked 5, the same number the senior and people-manager rule assumes. Associate, assistant and coordinator titles aren't counted so.
  const PM_LEVEL = /\b(manager|mgr|scrum master)\b/i, PM_ENTRY = /\b(associate|assistant|asst|junior|jr|coordinator|specialist|analyst|administrator|entry[- ]level)\b/i;
  const pmMid = (a, title) => a.family === 'pm' && PM_LEVEL.test(title) && !PM_ENTRY.test(title);
  const BACHELOR_ASK = /\b(bachelor'?s?|b\.\s?[as]\.|b[as]\/b[as]|undergraduate degree|(4|four)[- ]year degree|degree in)\b/i;
  function fitScore(job, a, req) {
    const items = [];
    const add = (key, label, kind, met, extra = {}) => items.push({ side: 'fit', key, label, req: kind, w: FT.weight[kind], met: fx(met), ...extra });
    const title = job.title || '';
    a.gapSev = {};
    a.fitGate = [];
    const note = a.snippet ? `fit unknown: only ${(job.text || '').length} characters of the posting, so ${a.unchecked.join(', ')} unknown` : '';
    if (!a.snippet && job.text) {
      // Her skills the posting asks for: title and requirement lines, required unless the line or its heading says
      // preferred; a mention outside the requirements is not an ask. A narrower skill counts once with its parent.
      const rank = { R: 2, P: 1 };
      const hers = {};
      for (const [k, sev] of Object.entries(jobNeeds(job, metNodes.filter((n) => onTrack(n, a.family)), []) || {})) {
        if (sev === 'M') continue;
        const key = FT.mergeInto[k] || k;
        if (!hers[key] || rank[sev] > rank[hers[key]]) hers[key] = sev;
      }
      for (const [key, sev] of Object.entries(hers)) {
        if (FT.notItems.includes(key)) continue;
        const adj = metNodes.find((n) => n.key === key)?.adjacent;
        add('has', `${key}${adj ? ' (her Data Science degree covers it)' : ''}`, sev === 'P' ? 'preferred' : 'required', 1, { skill: key });
      }
      // What she doesn't have, from the same gap catalog the hire model and Grow use.
      for (const [id, sev] of Object.entries(jobNeeds(job, gapNodes.filter((n) => onTrack(n, a.family)), have) || {})) {
        const n = gapById.get(id);
        const name = n.cfgKey || n.name;
        a.gapSev[name] = sev;
        if (sev === 'M' || sev === 'A') continue; // a mention, or listed next to a tool she has ("Tableau or Looker")
        // A required second language is disqualifying (she speaks none; Alex, Dec 2, #18). Preferred stays a gap.
        if (sev === 'R' && n.cfgKey === 'a second language') { a.drop.push('requires a second language'); continue; }
        const kind = sev === 'R' ? 'required' : 'preferred';
        add('gap', `missing ${name} (${kind})`, kind, 0, { gap: id, sev, tree: !!n.tree });
        if (sev === 'R' && FT.credentials.includes(n.cfgKey)) a.fitGate.push(name);
      }
      a.skills.gaps = Object.entries(a.gapSev).filter(([, s]) => s !== 'M').map(([k]) => k);

      // Experience: the share of the asked years she has (3 of 4 = 0.75). A senior, lead or manager title with no
      // years stated counts as asking seniorAssumedYears, labelled as an assumption.
      const yrs = (n) => `${n}+ year${n === 1 ? '' : 's'}`;
      const hers2 = herYearsFor(a);
      const fy = a.family === 'pm' ? fieldYears(req.found ? req.text : job.text) : null;
      if (fy) {
        const ask = fy.n ? `${yrs(fy.n)} in ${fy.field}` : `${fy.field} experience`;
        add('years', `asks ${ask}: none on her resume`, 'required', 0);
        a.fitGate.push(ask);
      } else if (a.years != null) {
        add('years', a.years <= hers2.n ? `asks ${yrs(a.years)}: she has ${hers2.n}${hers2.of}` : `asks ${yrs(a.years)}: she has ${hers2.n}${hers2.of} (${hers2.n} of ${a.years})`, 'required', Math.min(1, hers2.n / a.years));
        if (FT.gateYears != null && a.years >= FT.gateYears) a.fitGate.push(yrs(a.years));
      } else if (a.senior || a.manager || leadRe.test(title) || levelRe.test(title) || pmMid(a, title)) {
        add('years', `${a.manager || pmMid(a, title) ? 'manager' : 'senior or lead'} title, no years stated: counted as asking ${FT.seniorAssumedYears} (an assumption; she has ${hers2.n}${hers2.of})`, 'required', Math.min(1, hers2.n / FT.seniorAssumedYears), { assumed: true });
      }
      if (a.yearsPreferred != null && a.yearsPreferred > (a.years ?? 0)) {
        add('yearsPreferred', `prefers ${yrs(a.yearsPreferred)}: she has ${hers2.n}${hers2.of}`, 'preferred', Math.min(1, hers2.n / a.yearsPreferred));
      }
      // Degree: hers is a B.A. in Data Science (UC Berkeley, 2022). A required master's or PhD is a minimum
      // qualification she can't meet, so it also keeps the role out of Best and Good fit.
      const d = a.degree || {};
      if (d.masters === 'required') { add('degree', "asks a master's degree: she has a B.A.", 'required', 0); a.fitGate.push("master's degree"); }
      else if (d.phd === 'required') { add('degree', 'asks a PhD: she has a B.A.', 'required', 0); a.fitGate.push('PhD'); }
      else if (BACHELOR_ASK.test(req.found ? req.text : job.text)) add('degree', "asks a bachelor's degree: she has a B.A. in Data Science", 'required', 1);
      if (d.masters === 'preferred') add('degree', "prefers a master's degree: she has a B.A.", 'preferred', 0);
      if (d.phd === 'preferred') add('degree', 'prefers a PhD: she has a B.A.', 'preferred', 0);
      if (a.tags.includes('stretch: security clearance required')) { add('clearance', 'asks a security clearance: she has none', 'required', 0); a.fitGate.push('security clearance'); }
    }
    // Required before preferred, unmet before met.
    const ord = (x) => (x.req === 'required' ? 0 : 2) + (x.met >= 1 ? 1 : 0);
    items.sort((x, y) => ord(x) - ord(y));
    const sw = items.reduce((t, x) => t + x.w, 0);
    const sm = items.reduce((t, x) => t + x.w * x.met, 0);
    const skillItems = items.filter((x) => x.key === 'has' || x.key === 'gap').length;
    const pmThin = a.family === 'pm' && skillItems + (items.some((x) => /^years/.test(x.key) && !x.assumed) ? 1 : 0) < (FT.pm?.minItems ?? 2);
    const thin = !a.snippet && (a.family === 'pm' ? pmThin : skillItems < FT.minSkillItems);
    const total = a.snippet || thin || !sw ? null : Math.round((100 * sm) / sw);
    const hasKeys = items.filter((x) => x.key === 'has').map((x) => x.skill);
    const missing = items.filter((x) => x.key === 'gap').map((x) => x.label.replace(/^missing /, '').replace(/ \((required|preferred)\)$/, ''));
    a.coverage = a.snippet ? null : { asked: hasKeys.length + missing.length, has: hasKeys.length, hasKeys, missing };
    const worth = worthLines(job, a);
    const pay = worth.find((x) => x.key === 'pay');
    return {
      model: 'fit', total, fit: total, met: fx(sm), of: fx(sw), gate: a.fitGate, payMid: pay?.mid ?? null,
      thin, note: note || (thin ? (a.family === 'pm' ? 'fit unknown: the posting names too little that her resume can be checked against' : 'fit unknown: the posting names none of the tools or methods her resume can be checked against') : ''),
      factors: [...items, ...worth], parts: [],
    };
  }

  // ---------- estimated fit: an Adzuna snippet role probed through Adzuna's search (docs/adzuna-probe.md) ----------
  // Same arithmetic as fitScore, from what the search found anywhere in the posting: each of her skills found is met,
  // each gap found unmet, every item weight adzuna.probe.weight.found (1: required vs preferred can't be seen through
  // search, a choice). A master's mention counts weight.masters (½: often "or" or preferred, a choice) and is no gate;
  // a PhD, clearance, CPA, PMP or Six Sigma found gates as on full text. Years: the largest "N years" found.
  const PW = { found: 1, masters: 0.5, ...(cfg.adzuna?.probe?.weight || {}) }; // defaults: lib/adzuna-probe-core.mjs PROBE.weight
  function estimatedFit(job, a, probe) {
    const hy = herYearsFor(a);
    const items = [];
    const add = (key, label, w, met, extra = {}) => items.push({ side: 'fit', key, label, req: 'unknown', w, met: fx(met), est: true, ...extra });
    const title = job.title || '';
    a.gapSev = {};
    a.fitGate = [];
    const found = probe.found || [];
    const hers = [];
    for (const f of found.filter((x) => x.side === 'has')) {
      const key = FT.mergeInto[f.key] || f.key;
      if (!FT.notItems.includes(key) && !hers.includes(key)) hers.push(key);
    }
    for (const key of hers) {
      const adj = metNodes.find((n) => n.key === key)?.adjacent;
      add('has', `${key}${adj ? ' (her Data Science degree covers it)' : ''}`, PW.found, 1, { skill: key });
      if (adj) { if (!a.skills.adjacent.includes(key)) a.skills.adjacent.push(key); } else if (!a.skills.matched.includes(key)) a.skills.matched.push(key);
    }
    for (const f of found.filter((x) => x.side === 'gap')) {
      const n = gapById.get(f.key);
      const name = n ? n.cfgKey || n.name : f.name;
      a.gapSev[name] = 'S'; // S: found by search, required or preferred unknown
      add('gap', `missing ${name}`, PW.found, 0, { gap: f.key, sev: 'S', tree: !!n?.tree });
      if (FT.credentials.includes(n?.cfgKey || name)) a.fitGate.push(name);
    }
    a.skills.gaps = Object.keys(a.gapSev);
    const yrs = (n) => `${n}+ year${n === 1 ? '' : 's'}`;
    const src = a.yearsFrom ? ' (from Adzuna\'s search: the largest "N years" in the posting)' : '';
    if (a.years != null) {
      add('years', a.years <= hy.n ? `asks ${yrs(a.years)}${src}: she has ${hy.n}${hy.of}` : `asks ${yrs(a.years)}${src}: she has ${hy.n}${hy.of} (${hy.n} of ${a.years})`, PW.found, Math.min(1, hy.n / a.years));
    } else if (a.senior || a.manager || leadRe.test(title) || levelRe.test(title) || pmMid(a, title)) {
      add('years', `${a.manager || pmMid(a, title) ? 'manager' : 'senior or lead'} title, no "N years" found: counted as asking ${FT.seniorAssumedYears} (an assumption; she has ${hy.n}${hy.of})`, PW.found, Math.min(1, hy.n / FT.seniorAssumedYears), { assumed: true });
    }
    const has = (side) => found.some((x) => x.side === side);
    if (has('bachelor')) add('degree', "mentions a bachelor's degree: she has a B.A. in Data Science", PW.found, 1);
    if (has('masters')) add('degree', "mentions a master's degree (often \"or\" or preferred, so it counts ½ and is no gate): she has a B.A.", PW.masters, 0);
    if (has('phd')) { add('degree', 'mentions a PhD: she has a B.A.', PW.found, 0); a.fitGate.push('PhD'); }
    if (has('clearance')) { add('clearance', 'mentions a security clearance: she has none', PW.found, 0); a.fitGate.push('security clearance'); }
    const ord = (x) => (x.met >= 1 ? 1 : 0);
    items.sort((x, y) => ord(x) - ord(y));
    const sw = items.reduce((t, x) => t + x.w, 0);
    const sm = items.reduce((t, x) => t + x.w * x.met, 0);
    const skillItems = items.filter((x) => x.key === 'has' || x.key === 'gap').length;
    const thin = skillItems < FT.minSkillItems;
    const total = thin || !sw ? null : Math.round((100 * sm) / sw);
    const hasKeys = items.filter((x) => x.key === 'has').map((x) => x.skill);
    const missing = items.filter((x) => x.key === 'gap').map((x) => x.label.replace(/^missing /, ''));
    a.coverage = { asked: hasKeys.length + missing.length, has: hasKeys.length, hasKeys, missing };
    const worth = worthLines(job, a);
    const pay = worth.find((x) => x.key === 'pay');
    return {
      model: 'fit', total, fit: total, met: fx(sm), of: fx(sw), gate: a.fitGate, payMid: pay?.mid ?? null,
      thin, note: thin ? "fit unknown: Adzuna's search found none of the tools or methods her resume can be checked against in the posting" : '',
      estimated: true, from: 'adzuna-search',
      probe: { found: found.map((x) => x.name), notFound: probe.notFound || [], notProbed: probe.notProbed || [], partly: probe.partly || [], years: probe.years ?? null, yearsChecked: probe.yearsChecked || [], calls: probe.calls ?? null, at: probe.at || null },
      factors: [...items, ...worth], parts: [],
    };
  }

  function payFactor(mid) {
    const { zero, full, min } = H.pay;
    return Math.max(min, Math.min(1, (mid - zero) / (full - zero)));
  }

  function totals(factors, snip) {
    const prod = (side) => factors.filter((x) => x.side === side).reduce((t, x) => t * x.x, 1);
    const chance = Math.round(100 * prod('chance'));
    const worth = Math.round(100 * prod('worth'));
    return { model: 'hire', total: Math.round((chance * worth) / 100), chance, worth, chanceAtMost: !!snip, factors, parts: [] };
  }

  // Unknown pay: the median posted (or Adzuna-estimated) pay of the kept roles in the same title class (Grow's
  // classes), else hire.pay.unknown. jobs: analyzed, kept roles ({ title, a }). `given`: a run's saved medians
  // (re-scoring one role later). Returns { classId: { median, n } }.
  function imputePay(jobs, given = null) {
    if (!wide) return null;
    let byClass = given;
    if (!byClass) {
      const lists = {};
      for (const j of jobs) {
        const pf = j.a.score.factors.find((x) => x.key === 'pay');
        if (pf?.mid) (lists[classOf(j.title)] ||= []).push(pf.mid);
      }
      byClass = Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, { median: median(v), n: v.length }]));
    }
    for (const j of jobs) {
      const pf = j.a.score.factors.find((x) => x.key === 'pay');
      if (!pf || pf.payKind !== 'none') continue;
      const m = byClass[classOf(j.title)];
      if (m?.median) {
        pf.x = fx(payFactor(m.median));
        pf.estMid = m.median;
        pf.label = `pay: not listed (estimated $${Math.round(m.median / 1000)}k, the median of ${m.n} kept roles in this title class)`;
      } else pf.label = `pay: not listed (estimated at x${H.pay.unknown}: no pay median for this title class)`;
      // The fit score doesn't use pay; only Grow's niceness reads the estimate.
      if (model === 'hire') j.a.score = totals(j.a.score.factors, j.a.score.chanceAtMost);
      if (j.score) j.score = j.a.score;
    }
    return byClass;
  }

  function score(job, a) {
    const parts = [];
    const add = (label, points) => { if (points) parts.push({ label, points: Math.round(points * 10) / 10 }); };
    if (a.group) add(`title: ${a.group.name}`, a.group.points);
    if (junior.test(job.title || '')) add('title: entry or associate level', cfg.juniorBonus);

    const sw = Object.fromEntries(skillList.map((s) => [s.key, s.weight]));
    let sp = a.skills.matched.reduce((t, k) => t + (sw[k] || 0), 0) + a.skills.adjacent.reduce((t, k) => t + (sw[k] || 0) / 2, 0);
    sp = Math.min(cfg.skillsPointsMax, sp);
    add(`skills: ${a.skills.matched.slice(0, 6).join(', ')}${a.skills.matched.length > 6 ? '…' : ''}`, sp);
    if (a.skills.gaps.length) add(`gaps: ${a.skills.gaps.join(', ')}`, -Math.min(cfg.gapPenaltyMax, a.skills.gaps.length * cfg.gapPenaltyEach));

    const p = job.pay;
    if (p?.annualMax) {
      const mid = p.annualMin ? (p.annualMin + p.annualMax) / 2 : p.annualMax;
      const f = Math.max(0, Math.min(1, (mid - cfg.payZeroScoreAnnual) / (cfg.payFullScoreAnnual - cfg.payZeroScoreAnnual)));
      add(`pay: midpoint $${Math.round(mid / 1000)}k${p.predicted ? ' (estimate)' : ''}`, f * cfg.payPointsMax * (p.predicted ? 0.5 : 1));
    }
    if (a.loc) add(`location: ${a.loc}`, cfg.locationPoints[a.loc] || 0);
    const fr = cfg.freshness.find((f) => a.ageHours <= f.maxHours);
    if (fr) add(`fresh: ${fr.label} (${a.ageBasis})`, fr.points);
    // "Not stated" earns points only when the whole posting was read; on a snippet the years are unseen.
    // A senior title that states no years likely wants more than she has: no points either way.
    if (a.years == null) { if (!a.snippet && !a.senior) add('years: not stated', cfg.yearsPoints.unknown); }
    else if (a.years < Y.stretchFrom) add(`years: asks ${a.years}+`, cfg.yearsPoints.le3);
    else if (a.years < Y.dropFrom) add(`years: asks ${a.years}+ (stretch)`, cfg.yearsPoints.stretch);

    const pen = cfg.penalties;
    for (const r of a.reach) add(`reach: ${r.label}`, -r.points);
    if (a.staffing) add('staffing agency', -pen.staffing);
    if (a.ghost) add('pipeline or evergreen wording', -pen.ghost);
    if (job.repost) add('repost of an older listing', -pen.repost);
    if (a.tags.includes('contract')) add('contract', -pen.contract);
    if (a.modelingHeavy && !a.modelingScience) add(`modeling-heavy (${a.modeling} methods asked)`, -pen.modelingHeavy);
    if (a.noCoreTool) add('no SQL, BI tool or Python named', -pen.noCoreTool);
    if (a.tags.some((t) => t.startsWith('estimated pay under'))) add('Adzuna pay estimate under the floor', -(pen.payEstimateUnderFloor || 0));
    if (a.tags.includes('no pay range listed')) add('no pay range (CA requires one)', -pen.noPayInCA);
    if (a.tie) add(`past tie: ${a.tie}`, cfg.bonuses.pastTie);
    if (job.industry && prefInd.has(String(job.industry).toLowerCase())) add(`preferred industry: ${job.industry}`, cfg.bonuses.preferredIndustry);

    const total = Math.round(parts.reduce((t, x) => t + x.points, 0));
    return { total, parts };
  }

  function tier(a) {
    const t = cfg.tiers;
    if (model === 'fit') {
      // OPM-style categories on fit alone. Keys stay apply / strong / check / stretch / more so the screens and
      // sync keep working; their names on fit runs: Best fit, Good fit, Read the posting first, Reach, More.
      const s = a.score;
      // Fit unknown (a snippet, or a posting naming none of the tools or methods her resume can be checked
      // against): she reads it and judges. A snippet role with a fit estimated from Adzuna's search is placed by the
      // same rules, unless adzuna.probe.placeInSections is false.
      if ((a.snippet && !s.estimated) || s.thin || s.total == null) return 'check';
      if (s.estimated && cfg.adzuna?.probe?.placeInSections === false) return 'check';
      // A credential she lacks, a people-manager title (BRIEF "Seniority"; DECISIONS #24) or a Senior / Lead title
      // (Alex, Dec 4; DECISIONS #25):
      // never Best or Good fit.
      const gated = (s.gate || []).length > 0 || !!a.manager || !!a.seniorLead;
      // A title outside the analyst family: the fit sees only the data asks, not the job's own work, so a high fit
      // there is unverified; she reads it (DECISIONS #24).
      if (!gated && a.family === 'other' && s.total >= FT.good) return 'check';
      if (!gated && s.total >= FT.best) return 'apply';
      if (!gated && s.total >= FT.good) return 'strong';
      if ((gated || s.total < FT.qualified) && (s.payMid ?? 0) >= FT.reachPayMin) return 'stretch';
      return 'more';
    }
    if (model === 'hire') {
      const s = a.score;
      // Snippet roles are never "apply" or "strong": their fit is unverified until the full posting is read.
      if (a.snippet) return s.total >= H.checkMinScore ? 'check' : 'more';
      // Long shots: low odds but well worth having, shown so she can choose.
      if (s.chance < H.stretchChanceBelow) return s.worth >= H.stretchWorthMin ? 'stretch' : 'more';
      if (s.total >= H.applyMinScore && a.ageHours <= t.applyTodayMaxAgeHours) return 'apply';
      if (s.total >= H.strongMinScore) return 'strong';
      return 'more';
    }
    // Snippet roles are never "apply" or "strong": their fit is unverified until the full posting is read.
    if (a.snippet) return a.score.total >= (t.checkMinScore ?? t.stretchMinScore) ? 'check' : 'more';
    if (a.stretch) return a.score.total >= t.stretchMinScore ? 'stretch' : 'more';
    if (a.score.total >= t.applyTodayMinScore && a.ageHours <= t.applyTodayMaxAgeHours) return 'apply';
    if (a.score.total >= t.strongMinScore) return 'strong';
    return 'more';
  }

  return { analyze, tier, titleGroup, titlePatterns: groups.map((g) => g.pattern), skillMatch, loc, candidate, imputePay, model, hire: H, fit: FT };
}

// The job score's gap catalog: Grow's skills she doesn't have (one source of gaps; statistics, which her degree
// covers, is not a gap) plus settings skills with has: false that Grow has no node for (SAP, CPA, a required
// language…: hard requirements no learning step fixes), marked tree: false.
export function jobGapNodes(cfgSkills = []) {
  const nodes = compileNodes(null, cfgSkills);
  const inTree = new Set(nodes.map((n) => n.cfgKey).filter(Boolean));
  const trackOf = new Map(cfgSkills.filter((s) => s.track).map((s) => [s.key, s.track]));
  const tree = nodes.filter((n) => !n.owned && !n.baseLevel).map((n) => ({ ...n, tree: true, ...(trackOf.has(n.cfgKey) ? { track: trackOf.get(n.cfgKey) } : {}) }));
  const extra = cfgSkills.filter((s) => s.has === false && !inTree.has(s.key)).map((s) => {
    let rx;
    try { rx = new RegExp(s.pattern, s.caseSensitive ? '' : 'i'); } catch { rx = /$^/; }
    return { id: `x-${s.key.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`, name: s.key, cfgKey: s.key, re: rx, altKeys: s.alt || [], owned: false, tree: false, ...(s.track ? { track: s.track } : {}) };
  });
  return [...tree, ...extra];
}

const median = (xs) => { const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
