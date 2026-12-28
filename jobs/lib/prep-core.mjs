// Pure parts of the prep step (no node: imports), shared by Node and the browser build:
// work themes, requirement matching, bullet ranking, packet file names and prep-queue entries.
import { requirementsText, onTrack } from './analyze.mjs';
import { slugify } from './text.mjs';

const plain = (s) => String(s).replace(/\*\*/g, '');

// Her resume (content.mjs shape) as the evidence list the prep step quotes from.
export function evidenceFrom(resume) {
  const ev = [];
  for (const x of resume.experience) for (const b of x.bullets) ev.push({ where: `${x.title}, ${x.org.split(',')[0]} (${x.when})`, text: b });
  for (const p of resume.projects) ev.push({ where: 'Project', text: plain(p.text) });
  for (const e of resume.education) ev.push({ where: 'Education', text: plain(e.head) + (e.note ? ` ${e.note}` : '') + (e.when ? ` (${e.when})` : '') });
  for (const e of resume.extras) ev.push({ where: 'Extras', text: plain(e) });
  for (const s of resume.skills) ev.push({ where: 'Skills', text: plain(s) });
  return ev;
}

// Generic work themes beyond tool names; a requirement and a bullet sharing one counts as overlap.
export const THEMES = {
  dashboards: /dashboard|visuali[sz]/i, kpis: /\bkpis?\b|metric|key performance/i, stakeholders: /stakeholder|cross-functional|business partner|client/i,
  pipelines: /pipeline|etl|\belt\b|automat/i, validation: /validat|data quality|accura|audit|integrity|test/i, reporting: /report/i,
  communication: /communicat|present|storytell|explain|translate|non-technical/i, training: /train|teach|enable|workshop|document/i,
  finance: /financ|revenue|profit|budget/i, modeling: /data model|schema|normaliz|database/i, research: /research|analy[sz]/i,
  deadlines: /deadline|prioriti|fast-paced|ownership|independent/i, retention: /retention|engagement|conversion|growth/i,
};

export function matchRequirements(postingText, ev, skills) {
  const req = requirementsText(postingText);
  const lines = req.text.split('\n').map((l) => l.replace(/^[•\-*\d.)\s]+/, '').trim())
    .filter((l) => l.length >= 25 && l.length <= 400 && !/^(requirements|qualifications|what you|who you|about you|you have|nice to have|preferred)/i.test(l))
    .slice(0, 16);
  const skillRes = skills.map((s) => ({ ...s, re: new RegExp(s.pattern, s.caseSensitive ? '' : 'i') }));
  const tagsOf = (t) => ({
    skills: skillRes.filter((s) => s.re.test(t)),
    themes: Object.entries(THEMES).filter(([, re]) => re.test(t)).map(([k]) => k),
  });
  const evTags = ev.map((e) => ({ ...e, t: tagsOf(e.text) }));
  return lines.map((text) => {
    const t = tagsOf(text);
    const named = t.skills.map((s) => s.key);
    const lacking = t.skills.filter((s) => s.has === false).map((s) => s.key);
    const scored = evTags.map((e) => {
      const sk = e.t.skills.filter((s) => s.has !== false && named.includes(s.key)).length;
      const th = e.t.themes.filter((x) => t.themes.includes(x)).length;
      return { e, s: sk * 2 + th };
    }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 2);
    const status = lacking.length && !scored.length ? 'gap' : lacking.length ? 'partial' : scored.length ? 'match' : 'unclear';
    return { requirement: text, skillsNamed: named, lacking, status, evidence: scored.map((x) => ({ where: x.e.where, text: x.e.text })) };
  });
}

// Her experience and project bullets ranked by overlap with a posting (skills named, work themes).
// With little to match on, hands-on data work ranks above teaching unless the role is about training.
export function rankBullets(probe, ev, skills, n = 3) {
  const skillRes = skills.map((s) => ({ ...s, re: new RegExp(s.pattern, s.caseSensitive ? '' : 'i') }));
  const named = skillRes.filter((s) => s.has !== false && s.re.test(probe)).map((s) => s.key);
  const themes = Object.entries(THEMES).filter(([, re]) => re.test(probe)).map(([k]) => k);
  const pmRole = /\b(?:project|program)s? (?:manage|coordinat)|\bscrum master\b/i.test(probe);
  const ranked = ev.filter((e) => e.where !== 'Skills' && e.where !== 'Extras' && e.where !== 'Education').map((e) => {
    const sk = skillRes.filter((s) => named.includes(s.key) && s.re.test(e.text)).length;
    const th = Object.entries(THEMES).filter(([k, re]) => themes.includes(k) && re.test(e.text)).length;
    // A project or program role is the other way round: running the lab program and the workshops is the evidence.
    const handsOn = /Intelligence Engineer|Project/.test(e.where) && !pmRole ? 1.5 : 0;
    const teaching = !pmRole && /Instructor|Lab Manager/.test(e.where) && !/train|teach|enable|curriculum/i.test(probe) ? 1 : 0;
    return { e, s: sk * 2 + th + handsOn - teaching };
  }).sort((a, b) => b.s - a.s).slice(0, n);
  return { named, themes, ranked };
}

export function packetFileName(j) {
  return `${slugify(j.company, 30)}-${slugify(j.title, 50)}.md`;
}

// One prep-queue entry (also used by the app's "Queue for Claude" button).
export function queueEntry(j, ev, cfg) {
  return {
    id: j.id, file: packetFileName(j), company: j.company, title: j.title, pay: j.payText || 'not listed', location: `${j.locText} (${j.a.loc}, ${j.workplace})`,
    posted: j.postedAt ? j.postedAt.slice(0, 10) : `first seen ${j.firstSeen.slice(0, 10)}`, url: j.url, applyUrl: j.applyUrl, score: j.score.total, tier: j.tier,
    yearsAsked: j.a.years, matchedSkills: j.a.skills.matched, gapSkills: j.a.skills.gaps, tags: j.a.tags,
    requirements: matchRequirements(j.text, ev, cfg.skills.filter((s) => onTrack(s, j.a.family))),
    postingText: j.text.slice(0, 12000), // 6,000 cut requirements off 5 of 32 postings on Dec 27, 2026
  };
}
