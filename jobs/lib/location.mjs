// Location tiers: la, la-remote, sd, oc, remote-us, remote-unclear, or null (outside the search).
// sd (San Diego County) has no remote variant: a San Diego role marked remote is still sd.

const STATES = 'AL|AK|AZ|AR|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC';
const STATE_NAMES = 'Alabama|Alaska|Arizona|Arkansas|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming';
const OTHER_STATE = new RegExp(`,\\s*(${STATES})\\b|\\b(${STATE_NAMES})\\b`);
const CA = /\b(CA|California|Calif\.?)\b/;
const NON_US = /\b(canada|mexico|uk|united kingdom|england|london|ireland|dublin|germany|berlin|france|paris|spain|madrid|barcelona|italy|netherlands|amsterdam|poland|india|bangalore|bengaluru|hyderabad|pune|singapore|japan|tokyo|korea|seoul|china|shanghai|beijing|hong kong|taiwan|australia|sydney|melbourne|brazil|são paulo|sao paulo|argentina|colombia|chile|philippines|manila|israel|tel aviv|emea|apac|latam|europe|toronto|vancouver|montreal|ontario|british columbia|quebec|portugal|lisbon|sweden|stockholm|denmark|norway|finland|switzerland|zurich|austria|vienna|belgium|czech|prague|romania|ukraine|turkey|istanbul|dubai|uae|saudi|south africa|nigeria|kenya|egypt|vietnam|thailand|indonesia|malaysia|new zealand|costa rica|guatemala|peru|uruguay)\b/i;
const US = /\b(us|u\.s\.|usa|united states|u\.s\.a\.|north america|americas|nationwide|anywhere in the us)\b/i;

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

export function workplaceFrom(locations, title, text) {
  const s = `${locations.join(' ')} ${title}`.toLowerCase();
  if (/\bhybrid\b/.test(s)) return 'hybrid';
  if (/\bremote\b/.test(s)) return 'remote';
  if (/\b(on-?site|in[- ]office)\b/.test(s)) return 'onsite';
  const t = String(text || '').slice(0, 6000).toLowerCase();
  if (/\bhybrid\b|\b\d (days?|x) (a|per) week in (the )?office|in[- ]office \d days/.test(t)) return 'hybrid';
  if (/\b(this (role|position) is|fully|100%) remote\b/.test(t)) return 'remote';
  if (/\b(this (role|position) is|must be|fully) on-?site\b|\bin[- ]person\b/.test(t)) return 'onsite';
  return 'unknown';
}
