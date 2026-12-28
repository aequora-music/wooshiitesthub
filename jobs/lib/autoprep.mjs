// Automatic prep, built by code on demand from her content.mjs when no Claude packet exists:
// requirements vs her evidence (her bullets quoted word for word), 3 lead bullets, her skills lines
// reordered for this posting (nothing added, nothing removed) and honest gaps. No model is called.
import { matchRequirements, rankBullets } from './prep-core.mjs';
import { requirementsText, onTrack } from './analyze.mjs';
import { cityForJob, findCityItem } from './resume-tailor.mjs';

const plain = (s) => String(s).replace(/\*\*/g, '');
// "a B.A. in Data Science" from her education lines (null when none says B.A./B.S./M.A./M.S.).
function degreeOf(resume) {
  for (const e of resume.education || []) {
    const m = plain(e.head).match(/\b([BM]\.[AS]\.)\s+([^;,]+)/);
    if (m) return `a ${m[1]} in ${m[2].trim()}`;
  }
  return null;
}
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Split "a, b (c, d), e" on commas outside parentheses.
function splitItems(s) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// Her skills lines with the items this posting names moved first, and the lines with most hits first.
export function reorderSkills(resumeSkills, postingText, skills) {
  const text = String(postingText || '');
  const skillRes = skills.filter((s) => s.has !== false).map((s) => ({ ...s, re: new RegExp(s.pattern, s.caseSensitive ? '' : 'i') }));
  const named = (item) => {
    const core = item.replace(/\s*\(.*\)\s*/g, ' ').replace(/^(basic|advanced)\s+/i, '').trim();
    if (core) {
      const short = core.length <= 2;
      if (new RegExp(`(^|[^A-Za-z0-9])${escRe(core)}($|[^A-Za-z0-9])`, short ? '' : 'i').test(text)) return true;
    }
    return skillRes.some((s) => s.re.test(item) && s.re.test(text));
  };
  const lines = resumeSkills.map((line, li) => {
    const groups = plain(line).split(/\s+·\s+/).map((g) => {
      const m = g.match(/^([^:]{1,40}):\s*(.*)$/);
      const items = splitItems(m ? m[2] : g).map((t, i) => ({ t, i, hit: named(t) }));
      items.sort((a, b) => (b.hit - a.hit) || (a.i - b.i));
      return { label: m ? m[1] : '', items: items.map((x) => x.t), hits: items.filter((x) => x.hit).map((x) => x.t) };
    });
    return { li, hits: groups.flatMap((g) => g.hits), groups };
  });
  lines.sort((a, b) => (b.hits.length - a.hits.length) || (a.li - b.li));
  return lines.map((l) => ({
    text: l.groups.map((g) => (g.label ? `${g.label}: ` : '') + g.items.join(', ')).join('  ·  '),
    hits: l.hits,
  }));
}

// job: the app's job record (text, title, years, gaps, loc, snippet, phd, masters, tags).
export function buildAutoPrep(job, { resume, ev }, cfg) {
  const text = String(job.text || '');
  const req = requirementsText(text);
  const requirements = text ? matchRequirements(text, ev, cfg.skills.filter((s) => onTrack(s, job.family))) : [];
  // Lead bullets: overlap with the requirements, plus a boost for bullets cited as evidence above.
  const cited = new Map();
  for (const r of requirements) r.evidence.forEach((e, k) => {
    if (/^(Skills|Extras|Education)$/.test(e.where)) return;
    cited.set(e.text, (cited.get(e.text) || 0) + (k ? 1 : 2));
  });
  const { ranked } = rankBullets(`${job.title}\n${req.text}`, ev, cfg.skills, 99);
  const lead = ranked.map((x) => ({ text: x.e.text, where: x.e.where, s: x.s + (cited.get(x.e.text) || 0) }))
    .sort((a, b) => b.s - a.s).slice(0, 3).map(({ text: t, where }) => ({ text: t, where }));

  const gaps = [];
  // Hire-model runs say how each gap is asked (gapSev: R required, P preferred, A next to a tool she has).
  const how = { R: 'the posting requires it', P: 'the posting prefers it', A: 'the posting lists it next to a tool you have' };
  for (const g of job.gaps || []) gaps.push(`${g}: ${how[job.gapSev?.[g]] || 'the posting asks for it'} and it isn't on your resume. Be ready to say you haven't used it, and point to the closest tool you have used.`);
  for (const r of requirements.filter((x) => x.status === 'gap')) gaps.push(`No line on your resume matches: "${r.requirement}"`);
  if (job.years != null) {
    const roles = resume.experience.map((x) => `${x.title} (${x.when})`).join('; ');
    gaps.push(`Asks ${job.years}+ years. Your dated roles: ${roles}. How an internship and teaching count is the employer's call.`);
  }
  const deg = degreeOf(resume);
  if (job.masters) gaps.push(deg ? `Asks for a master's degree; your degree is ${deg}.` : "Asks for a master's degree; check it against your education.");
  if (job.phd) gaps.push(deg ? `PhD ${job.phd}; your degree is ${deg}.` : `PhD ${job.phd}; check it against your education.`);
  // Her header city follows the job (DECISIONS.md #6); the tailor sets it, and she can undo it there.
  const home = findCityItem({ contact: (resume.contact || []).map((c) => (typeof c === 'string' ? { text: c } : c)) })?.text?.trim() || '';
  const city = cityForJob(job, cfg);
  if (home && city && home !== city.city) {
    gaps.push(`Resume city: the tailor sets your header to ${city.city} for this ${city.why} (your resume says ${home}). Keep yours with one click on the tailor page if you prefer.`);
  }
  if (job.snippet) gaps.push('Adzuna shares only the first 500 characters, so most requirements are unknown. Open the posting for the full text.');

  return {
    kind: 'auto',
    reqFound: req.found,
    requirements,
    lead,
    skillsLines: reorderSkills(resume.skills, `${job.title}\n${text}`, cfg.skills),
    gaps,
  };
}
