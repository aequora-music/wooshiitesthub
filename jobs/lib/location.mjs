// Location tiers: la, la-remote, sd, oc, remote-us, remote-unclear, or null (outside the search).
// sd (San Diego County) has no remote variant: a San Diego role marked remote is still sd.

const STATES = 'AL|AK|AZ|AR|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC';
const STATE_NAMES = 'Alabama|Alaska|Arizona|Arkansas|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming';
const OTHER_STATE = new RegExp(`,\\s*(${STATES})\\b|\\b(${STATE_NAMES})\\b`);
const CA = /\b(CA|California|Calif\.?)\b/;
const NON_US = /\b(canada|mexico|uk|united kingdom|england|london|ireland|dublin|germany|berlin|france|paris|spain|madrid|barcelona|italy|netherlands|amsterdam|poland|india|bangalore|bengaluru|hyderabad|pune|singapore|japan|tokyo|korea|seoul|china|shanghai|beijing|hong kong|taiwan|australia|sydney|melbourne|brazil|são paulo|sao paulo|argentina|colombia|chile|philippines|manila|israel|tel aviv|emea|apac|latam|europe|toronto|vancouver|montreal|ontario|british columbia|quebec|portugal|lisbon|sweden|stockholm|denmark|norway|finland|switzerland|zurich|austria|vienna|belgium|czech|prague|romania|ukraine|turkey|istanbul|dubai|uae|saudi|south africa|nigeria|kenya|egypt|vietnam|thailand|indonesia|malaysia|new zealand|costa rica|guatemala|peru|uruguay)\b/i;
const US = /\b(us|u\.s\.|usa|united states|u\.s\.a\.|north america|americas|nationwide|anywhere in the us)\b/i;
// The same checks as regex sources, for the Workday browser read (lib/sources/workday.mjs browserPlan). OTHER and CA are case-sensitive, NON_US is not.
export const PLACE_RX = { other: OTHER_STATE.source, nonus: NON_US.source, ca: CA.source };

// Which tier wins when a job lists several places (and which copy of a duplicate is kept).
export const TIER_RANK = { la: 6, sd: 5, 'la-remote': 4, oc: 3, 'remote-us': 2, 'remote-unclear': 1 };

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function makeLocator(places) {
  const amb = new Set(places.ambiguous || []);
  const build = (list) => {
    const clear = list.filter((p) => !amb.has(p));
    const fuzzy = list.filter((p) => amb.has(p));
    return {
      clear: clear.length ? new RegExp(`\\b(${clear.map(escRe).join('|')})\\b`, 'i') : null,
      fuzzy: fuzzy.length ? new RegExp(`\\b(${fuzzy.map(escRe).join('|')})\\b`, 'i') : null,
    };
  };
  const la = build(places.la);
  const oc = build(places.oc);
  const sd = build(places.sd || []);
  const laAbbrev = /(?<!,\s*)\bLA\b(?!\s*,?\s*\d)/; // "LA" as Los Angeles, not ", LA" (Louisiana)

  function inArea(s, area) {
    if (area.clear && area.clear.test(s) && !OTHER_STATE.test(s.replace(/,\s*LA\b(?=\s*$)/, ''))) return true;
    if (area.fuzzy && area.fuzzy.test(s)) {
      // Glendale AZ, Pasadena TX, Long Beach NY, Venice Italy...: need California or no other state/country.
      if (CA.test(s)) return true;
      if (!OTHER_STATE.test(s) && !NON_US.test(s)) return true;
    }
    return false;
  }

  // One location string -> 'la' | 'la-remote' | 'sd' | 'oc' | 'remote-us' | 'remote-unclear' | null
  function classifyOne(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    const isLA = inArea(s, la) || (laAbbrev.test(s) && !OTHER_STATE.test(s.replace(/\bLA\b/g, '')));
    const remote = /\bremote\b|work from home|\bwfh\b|anywhere/i.test(s);
    if (isLA) return remote ? 'la-remote' : 'la';
    if (inArea(s, sd)) return 'sd';
    if (inArea(s, oc)) return 'oc';
    if (remote) {
      if (NON_US.test(s) && !US.test(s)) return null;
      if (US.test(s) || CA.test(s)) return 'remote-us';
      if (OTHER_STATE.test(s)) return null; // "Remote - Texas" style: state-restricted
      return 'remote-unclear';
    }
    return null;
  }

  const RANK = TIER_RANK;

  // Best tier across all of a job's locations, plus the workplace type.
  function classify(locations, workplace, text = '') {
    let best = null;
    for (const l of locations) {
      for (const part of String(l).split(/\s*(?:;|\||\/(?!\s*hybrid)| or |\n)\s*/i)) {
        const t = classifyOne(part) ?? classifyOne(l);
        if (t && (!best || RANK[t] > RANK[best])) best = t;
      }
    }
    // A bare "United States" location usually means a US-wide (remote) role; on-site ones stay out.
    if (!best && workplace !== 'onsite' && locations.some((l) => /^\s*(united states( of america)?|usa|us|u\.s\.)\s*$/i.test(String(l)))) {
      best = workplace === 'remote' ? 'remote-us' : 'remote-unclear';
    }
    if (!best && workplace === 'remote') {
      const joined = locations.join(' ');
      if (NON_US.test(joined) && !US.test(joined)) return null;
      if (OTHER_STATE.test(joined) && !CA.test(joined)) return null;
      best = US.test(joined) || US.test(text.slice(0, 3000)) ? 'remote-us' : 'remote-unclear';
    }
    if (best === 'remote-unclear' && /\b(united states|u\.s\.|us-based|within the us|anywhere in the us|eligible to work in the us)\b/i.test(text)) best = 'remote-us';
    if (best === 'la' && workplace === 'remote') best = 'la-remote';
    return best;
  }

  return { classify, classifyOne };
}

// Does the posting bar California residents? She lives in California, so such a role can never be hers
// (Alex, Dec 5, 2026: "Yes, add filters"; DECISIONS #28). Returns the clause that bars her, or null.
// - Deny clause: "cannot consider applicants from these states: Alaska, California…", "remote work is NOT
//   permitted in: CA, CO…", "anywhere in the US except California" → barred.
// - Allow list: "must reside in one of the following states: AL, AZ…" or "Fully Remote Role from these states: …"
//   with 3 or more states and no California → barred, unless another allow list in the posting includes California
//   (Kin lists one set for sales agents and another, with CA, for everyone else).
// - A preference ("preference for candidates located in…") is not a rule and is ignored.
const STATE_ABBR = new RegExp(`\\b(?:${STATES}|CA)\\b`, 'g'); // capitals only: "in", "or", "me" are words
const STATE_NAME = new RegExp(`\\b(?:${STATE_NAMES}|California)\\b`, 'gi');
const calIn = (s) => /\bCA\b/.test(s) || /\bcalif(?:ornia\b|\.)/i.test(s);
const DENY = /\b(?:not|cannot|can't|unable to|ineligible)\b\s+(?:\w+\s+){0,5}?(?:hire|hiring|employ|employing|consider|considering|accept|accepting|permitted|allowed|eligible|open|available)\b|\b(?:excluding|except(?: for)?|other than|with the exception of)\b/i;
const DENY_CONTEXT = /\b(?:hire|hiring|employ|candidates?|applicants?|residents?|reside|residing|located|remote|states?|work)\b/i;
const ALLOW = /\b(?:must|required to|need to|only|able to)\b[^.•]{0,60}\b(?:reside|residing|live|living|located|based|work from|sit|resident)\b[^.•]{0,40}\b(?:following|these)\b|\b(?:remote|role|position)s?\b[^.•]{0,30}\bfrom (?:these|the following) states\b|\b(?:residency|eligibility) is limited to\b|\bsit in any of the following\b|\bhiring (?:in|from) the following states\b/i;

export function californiaBar(text) {
  const t = String(text || '');
  // Clauses: a list stays inside one clause ("AL, AZ, and WI."), so cut at sentence ends, bullets and line breaks.
  const clauses = t.split(/(?<=[a-z)][.!?])\s+(?=[A-Z])|\s*[•\n]\s*/);
  let allowWithCA = false, allowWithout = null;
  for (const c of clauses) {
    if (/\bprefer/i.test(c)) continue;
    const m = c.match(DENY);
    if (m && DENY_CONTEXT.test(c) && calIn(c.slice(m.index))) {
      // "California residents: we will not ask about salary history" style notices name CA before the verb; skip
      // a clause whose only California mention is a privacy or pay-law notice.
      if (!/privacy|consumer|salary history|fair chance|pay (?:transparency|range|scale)|ccpa|cpra|labor code/i.test(c)) return c.trim().slice(0, 240);
    }
    if (ALLOW.test(c)) {
      const states = (c.match(STATE_ABBR) || []).length + (c.match(STATE_NAME) || []).length;
      if (states < 3) continue;
      if (calIn(c)) allowWithCA = true;
      else allowWithout ||= c.trim().slice(0, 240);
    }
  }
  return !allowWithCA && allowWithout ? allowWithout : null;
}

// Does the posting place the job outside the US, whatever the feed's location says? ("Location: Remote In India"
// on an Adzuna role filed under San Diego.) Alex, Dec 5, 2026: "Yes, drop those"; DECISIONS #29. Reads the first
// 2,000 characters, line by line; a line that also names the US doesn't count. Returns the line, or null.
const COUNTRY = 'india|philippines|pakistan|bangladesh|sri lanka|nepal|canada|mexico|united kingdom|uk|england|ireland|germany|france|spain|portugal|poland|romania|ukraine|netherlands|brazil|argentina|colombia|chile|peru|costa rica|south africa|nigeria|kenya|egypt|vietnam|thailand|indonesia|malaysia|singapore|australia|new zealand|israel|turkey|uae|europe|emea|latam|latin america|south america|central america|apac';
// Not "based in" alone: "a company based in Canada" says where the employer sits, not the job.
const ABROAD = new RegExp(`\\b(?:(?:job |work )?location|must (?:be )?(?:based|located|resid(?:e|ing)) in)\\s*[:\\-–]?\\s*(?:the\\s+)?(?:remote\\s*(?:[-–,(]\\s*|in\\s+)?)?(?:${COUNTRY})\\b|\\bremote\\s*(?:[-–,(:]\\s*|in\\s+)(?:${COUNTRY})\\b`, 'i');
const US_TOO = /\b(?:us|u\.s\.a?\.?|usa|united states|america|anywhere)\b/i;
export function abroadOnly(text) {
  for (const line of String(text || '').slice(0, 2000).split(/\n|\s{2,}|\\n/)) {
    // "Latin America", "South America" and "Central America" are not the US (Dec 8: "Remote, Latin America" passed).
    if (ABROAD.test(line) && !US_TOO.test(line.replace(/\bU\.?K\.?\b/g, '').replace(/\b(?:latin|south|central)\s+america\b/gi, ''))) return line.trim().slice(0, 200);
  }
  return null;
}

// Work hours set in a time zone outside the US ("Monday – Friday from 11 am – 8 pm Singapore Standard Time",
// Michelman, Dec 17, 2026). Alex, Dec 17: "Yes, add them" to flagging these. A tag on the card, not in the fit and
// not a section hold. A zone (or region) right before "time", "time zone", "hours" or "shift", or a GMT/UTC
// offset east of London. Plain GMT and UTC are left out: data postings name UTC timestamps. US zones aren't listed.
// Returns the phrase, with an hour range from the same sentence when there is one ("11 am – 8 pm Singapore
// Standard Time"), or null.
const ABROAD_ZONE = 'singapore|sgt|india|indian|ist|manila|philippines?|pht|bst|uk|british|london|cet|cest|central european|eet|eastern european|western european|aest|aedt|australian eastern|australia|australian|sydney|melbourne|hong kong|hkt|china|beijing|shanghai|jst|japan|tokyo|kst|korea|seoul|dubai|gst|gulf|israel|nzst|nzdt|new zealand|apac|asia[- ]pacific|asia|asian|emea|europe|european';
const ABROAD_HOURS = new RegExp(`\\b(?:${ABROAD_ZONE})\\b(?:[- ](?:standard|daylight|business|working|work|office))?[- ](?:time ?zones?|time|hours|shifts?)\\b|\\b(?:gmt|utc) ?\\+ ?(?:1[0-4]|[1-9])(?::?[0-5]\\d)?\\b`, 'i');
const HOUR_RANGE = /\b\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?\s*(?:-|–|—|to)\s*\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?/i;
// Or an hour range followed straight by the zone ("9:00 am to 6:00 pm IST").
const RANGE_ZONE = new RegExp(`${HOUR_RANGE.source}\\s*\\(?(?:${ABROAD_ZONE})\\b(?:[- ](?:standard|daylight|business|working|work|office))?(?:[- ](?:time ?zones?|time|hours)\\b)?`, 'i');
export function overseasHours(text) {
  const t = String(text || '');
  const r = RANGE_ZONE.exec(t);
  if (r) return r[0].replace(/\s+/g, ' ').replace(/\(/, '').trim();
  const m = ABROAD_HOURS.exec(t);
  if (!m) return null;
  const start = Math.max(t.lastIndexOf('.', m.index), t.lastIndexOf('\n', m.index)) + 1;
  const range = HOUR_RANGE.exec(t.slice(start, m.index));
  return `${range ? `${range[0].replace(/\s+/g, ' ')} ` : ''}${m[0].replace(/\s+/g, ' ')}`.trim();
}

export function workplaceFrom(locations, title, text) {
  const s = `${locations.join(' ')} ${title}`.toLowerCase();
  if (/\bhybrid\b/.test(s)) return 'hybrid';
  if (/\b(?:no|non|not)[- ]remote\b(?!-)/.test(s)) return 'onsite'; // "Data Analyst-No Remote" (Dec 27, 2026)
  if (/\bremote\b/.test(s)) return 'remote';
  if (/\b(on-?site|in[- ]office)\b/.test(s)) return 'onsite';
  const t = String(text || '').slice(0, 6000).toLowerCase();
  if (/\bhybrid\b|\b\d (days?|x) (a|per) week in (the )?office|in[- ]office \d days/.test(t)) return 'hybrid';
  if (/\b(this (role|position) is|fully|100%) remote\b/.test(t)) return 'remote';
  if (/\b(this (role|position) is|must be|fully) on-?site\b|\bin[- ]person\b/.test(t)) return 'onsite';
  return 'unknown';
}
