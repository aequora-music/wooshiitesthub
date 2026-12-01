// Suggestions for tailoring a resume version to one posting. Each suggestion is a list of ops she can
// apply or undo with one click; the editor shows the result at once.
// Code suggestions only reorder or hide her own lines: no text is written or changed by code.
// Claude suggestions come from a Claude-written prep packet (lead bullets, skills line, summary variant,
// optional bullet rewrites) and are checked against her resume before they're offered.
import { THEMES } from './prep-core.mjs';
import { requirementsText } from './analyze.mjs';

const plain = (s) => String(s ?? '').replace(/\*\*/g, '');
const norm = (s) => plain(s).replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
const short = (s, n = 110) => { const t = plain(s); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const list = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

// ---------- ops: "set this target to this value" (app.js has the same small set) ----------
// order:<roleId>|projects|skills = ids in order · tools = array · text:summary|role|<itemId> · hidden:<itemId>
export function findItem(doc, id) {
  for (const x of doc.experience) {
    if (x.id === id) return x;
    const b = x.bullets.find((y) => y.id === id);
    if (b) return b;
  }
  return [...doc.contact, ...doc.projects, ...doc.skills, ...doc.education, ...doc.extras].find((i) => i.id === id) || null;
}
function listFor(doc, key) {
  if (key === 'projects') return doc.projects;
  if (key === 'skills') return doc.skills;
  return doc.experience.find((x) => x.id === key)?.bullets || null;
}
export function getTarget(doc, target) {
  const i = target.indexOf(':');
  const kind = i < 0 ? target : target.slice(0, i), key = i < 0 ? '' : target.slice(i + 1);
  if (kind === 'order') return listFor(doc, key)?.map((x) => x.id) ?? null;
  if (kind === 'tools') return [...doc.tools];
  if (kind === 'text') return key === 'summary' || key === 'role' ? doc[key] : findItem(doc, key)?.text ?? null;
  if (kind === 'hidden') return !!findItem(doc, key)?.hidden;
  return null;
}
export function setTarget(doc, target, value) {
  const i = target.indexOf(':');
  const kind = i < 0 ? target : target.slice(0, i), key = i < 0 ? '' : target.slice(i + 1);
  if (kind === 'order') {
    const arr = listFor(doc, key);
    if (!arr) return;
    const by = new Map(arr.map((x) => [x.id, x]));
    const next = value.filter((id) => by.has(id)).map((id) => by.get(id));
    for (const x of arr) if (!next.includes(x)) next.push(x);
    arr.splice(0, arr.length, ...next);
  } else if (kind === 'tools') doc.tools = [...value];
  else if (kind === 'text') {
    if (key === 'summary' || key === 'role') doc[key] = String(value);
    else { const it = findItem(doc, key); if (it) it.text = String(value); }
  } else if (kind === 'hidden') {
    const it = findItem(doc, key);
    if (it) { if (value) it.hidden = true; else delete it.hidden; }
  }
}
export function applyOps(doc, ops) {
  const d = structuredClone(doc);
  for (const o of ops) setTarget(d, o.target, o.value);
  return d;
}
export const isApplied = (doc, ops) => ops.every((o) => same(getTarget(doc, o.target), o.value));

// ---------- scoring her lines against the posting ----------
function makeScorer(probe, skills) {
  const res = skills.filter((s) => s.has !== false).map((s) => ({ ...s, re: new RegExp(s.pattern, s.caseSensitive ? '' : 'i') }));
  const named = res.filter((s) => s.re.test(probe));
  const themes = Object.entries(THEMES).filter(([k, re]) => k !== 'research' && re.test(probe)); // "analysis" is in every posting
  return (text) => {
    const t = plain(text);
    const sk = named.filter((s) => s.re.test(t)).map((s) => s.key);
    const th = themes.filter(([, re]) => re.test(t)).map(([k]) => k);
    return { s: sk.length * 2 + th.length, sk, th };
  };
}
const reason = (z) => [z.sk.length ? `names ${list(z.sk)}` : '', z.th.length ? `is about ${list(z.th)}` : ''].filter(Boolean).join(' and ');

// A worthwhile reorder: some line sits below a line that matches at least 2 points less.
function reorderWorth(scored) {
  for (let a = 0; a < scored.length; a++) for (let b = a + 1; b < scored.length; b++) if (scored[b].s - scored[a].s >= 2) return true;
  return false;
}

// ---------- skills lines: labels kept, items this posting names first ----------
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
export function parseSkillLine(text) {
  const parts = String(text).split(/(\s+·\s+)/);
  const groups = parts.filter((_, i) => i % 2 === 0).map((g) => {
    const m = g.match(/^(\*\*[^*]+?\*\*\s*|[^:*]{1,40}:\s+)([\s\S]*)$/);
    return { label: m ? m[1] : '', items: splitItems(m ? m[2] : g) };
  });
  return { groups, seps: parts.filter((_, i) => i % 2 === 1) };
}
const joinSkillLine = ({ groups, seps }) => groups.map((g, i) => `${g.label}${g.items.join(', ')}${i < seps.length ? seps[i] : ''}`).join('');
const labelKey = (l) => norm(l).replace(/[:\s]+$/, '');

function itemNamed(item, probe, skillRes) {
  const core = plain(item).replace(/\s*\(.*\)\s*/g, ' ').replace(/^(basic|advanced)\s+/i, '').trim();
  if (core && new RegExp(`(^|[^A-Za-z0-9])${escRe(core)}($|[^A-Za-z0-9])`, core.length <= 2 ? '' : 'i').test(probe)) return true;
  return skillRes.some((s) => s.re.test(item) && s.re.test(probe));
}

// ---------- the suggestions ----------
const NOT_TOOLS = /dashboards|KPIs|validation|stakeholders|pipelines|modeling|statistics|forecasting|testing/i;
const LA_OC = /los angeles|\bL\.?A\.?\b|orange county|irvine|santa monica|pasadena|long beach|burbank|glendale|culver city|anaheim|costa mesa|newport beach|el segundo|torrance|santa ana|hollywood|playa vista|venice/i;

export function buildSuggestions({ job, doc, cfg, packetMd = null, sourceText = '', check = null }) {
  const text = String(job.text || '');
  const req = requirementsText(text);
  const probe = `${job.title}\n${req.found ? req.text : text}`;
  const score = makeScorer(probe, cfg.skills);
  const skillRes = cfg.skills.filter((s) => s.has !== false).map((s) => ({ ...s, re: new RegExp(s.pattern, s.caseSensitive ? '' : 'i') }));
  const out = [];
  const notes = [];

  // 1. Each role: bullets this posting asks about first.
  for (const x of doc.experience) {
    if (x.hidden || x.bullets.length < 2) continue;
    const scored = x.bullets.map((b, i) => ({ b, i, ...score(b.text) }));
    const sorted = [...scored].sort((a, b) => b.s - a.s || a.i - b.i);
    if (!reorderWorth(scored)) continue;
    const org = x.org.split(',')[0];
    out.push({
      id: `order-${x.id}`, source: 'code', kind: 'order',
      title: `${org}: lead with what this job asks about`,
      why: `Your "${short(sorted[0].b.text, 60)}" ${reason(sorted[0]) || 'matches best'}.`,
      ops: [{ target: `order:${x.id}`, value: sorted.map((z) => z.b.id) }],
      show: { type: 'order', items: sorted.map((z, k) => ({ text: short(z.b.text), up: k < z.i, tags: [...z.sk, ...z.th] })) },
    });
  }

  // 2. Projects in the same way.
  if (doc.projects.length >= 2) {
    const scored = doc.projects.map((b, i) => ({ b, i, ...score(b.text) }));
    const sorted = [...scored].sort((a, b) => b.s - a.s || a.i - b.i);
    if (reorderWorth(scored)) {
      out.push({
        id: 'order-projects', source: 'code', kind: 'order', title: 'Projects: the closer match first',
        why: `"${short(sorted[0].b.text, 60)}" ${reason(sorted[0]) || 'matches best'}.`,
        ops: [{ target: 'order:projects', value: sorted.map((z) => z.b.id) }],
        show: { type: 'order', items: sorted.map((z, k) => ({ text: short(z.b.text), up: k < z.i, tags: [...z.sk, ...z.th] })) },
      });
    }
  }

  // 3. Skills: within each line the items this posting names first; lines with most hits first.
  const lines = doc.skills.map((s, li) => {
    const p = parseSkillLine(s.text);
    const hits = [];
    for (const g of p.groups) {
      const items = g.items.map((t, i) => ({ t, i, hit: itemNamed(t, probe, skillRes) }));
      items.sort((a, b) => (b.hit - a.hit) || (a.i - b.i));
      g.items = items.map((z) => z.t);
      hits.push(...items.filter((z) => z.hit).map((z) => plain(z.t).replace(/\s*\(.*\)/, '')));
    }
    return { s, li, hits, text: joinSkillLine(p) };
  });
  const sortedLines = [...lines].sort((a, b) => (b.hits.length - a.hits.length) || (a.li - b.li));
  const skillOps = [{ target: 'order:skills', value: sortedLines.map((l) => l.s.id) }, ...lines.filter((l) => l.text !== l.s.text).map((l) => ({ target: `text:${l.s.id}`, value: l.text }))];
  const allHits = sortedLines.flatMap((l) => l.hits);
  if (allHits.length && !isApplied(doc, skillOps)) {
    out.push({
      id: 'skills', source: 'code', kind: 'skills', title: "Skills: this posting's words first",
      why: `What this posting asks for moves first (${list([...new Set(allHits)].slice(0, 8))}). Same skills, nothing added or removed.`,
      ops: skillOps,
      show: { type: 'lines', before: doc.skills.map((s) => plain(s.text)), after: sortedLines.map((l) => plain(l.text)) },
    });
  }

  // 4. Header tools: the ones this posting names first; a named skill from her own skills list can
  //    take the place of an unnamed one (same count, nothing that isn't already on her resume).
  if (doc.tools.length) {
    const skillsText = doc.skills.filter((s) => !s.hidden).map((s) => plain(s.text)).join(' · ');
    const reOf = (name) => {
      const sk = cfg.skills.find((s) => s.key.toLowerCase() === name.toLowerCase());
      return sk ? new RegExp(sk.pattern, sk.caseSensitive ? '' : 'i') : new RegExp(`(^|[^A-Za-z0-9])${escRe(name)}($|[^A-Za-z0-9])`, name.length <= 2 ? '' : 'i');
    };
    const inPosting = (name) => reOf(name).test(probe);
    const onResume = (name) => new RegExp(`(^|[^A-Za-z0-9])${escRe(name)}($|[^A-Za-z0-9])`, name.length <= 2 ? '' : 'i').test(skillsText);
    const named = doc.tools.filter(inPosting);
    const extra = cfg.skills.filter((s) => s.has === true && !NOT_TOOLS.test(s.key) && !doc.tools.some((t) => t.toLowerCase() === s.key.toLowerCase()) && onResume(s.key) && inPosting(s.key))
      .sort((a, b) => (b.weight || 0) - (a.weight || 0)).map((s) => s.key);
    const next = [...named, ...extra, ...doc.tools.filter((t) => !named.includes(t))].slice(0, doc.tools.length);
    if (named.length + extra.length && !same(next, doc.tools)) {
      const added = next.filter((t) => !doc.tools.includes(t)), dropped = doc.tools.filter((t) => !next.includes(t));
      out.push({
        id: 'tools', source: 'code', kind: 'tools', title: 'Headline tools: the ones this posting names first',
        why: `${added.length ? `${list(added)} ${added.length > 1 ? 'are' : 'is'} in your skills and this posting asks for ${added.length > 1 ? 'them' : 'it'}; ${list(dropped)} make${dropped.length > 1 ? '' : 's'} room (still in your skills). ` : ''}Same tools you already list.`,
        ops: [{ target: 'tools', value: next }],
        show: { type: 'text', before: doc.tools.join(' · '), after: next.join(' · ') },
      });
    }
  }

  // 5. Optional: hide bullets this posting doesn't touch, in roles with 4 or more (3 always stay).
  for (const x of doc.experience) {
    const vis = x.bullets.filter((b) => !b.hidden);
    if (x.hidden || vis.length < 4) continue;
    const weak = vis.map((b) => ({ b, ...score(b.text) })).filter((z) => z.s === 0).slice(0, vis.length - 3);
    if (!weak.length) continue;
    out.push({
      id: `hide-${x.id}`, source: 'code', kind: 'hide', optional: true,
      title: `Only if you need room: hide ${weak.length} ${x.org.split(',')[0]} bullet${weak.length > 1 ? 's' : ''} this posting doesn't touch`,
      why: 'Hidden lines stay in this version; show them again any time.',
      ops: weak.map((z) => ({ target: `hidden:${z.b.id}`, value: true })),
      show: { type: 'list', items: weak.map((z) => short(z.b.text)) },
    });
  }

  // 6. Location line in the header vs an LA or Orange County role: her and Alex's call.
  const city = doc.contact.find((c) => !c.hidden && /^[A-Z][A-Za-z .'-]+,\s*[A-Z]{2}$/.test(c.text.trim()));
  if (city && ['la', 'la-remote', 'oc'].includes(job.loc) && !LA_OC.test(city.text)) {
    out.push({
      id: 'city', source: 'code', kind: 'contact', optional: true,
      title: `Your header says ${city.text}; this job is in ${job.loc === 'oc' ? 'Orange County' : 'the LA area'}`,
      why: "Your and Alex's call. This hides the city in this version only; to change it instead, edit it in the header.",
      ops: [{ target: `hidden:${city.id}`, value: true }],
      show: { type: 'text', before: city.text, after: '(no city shown)' },
    });
  }

  // ---------- from a Claude packet ----------
  let gaps = (job.gaps || []).map((g) => `${g}: asked for, not on your resume.`);
  if (packetMd) {
    const pk = parsePacket(packetMd);
    const items = [
      ...doc.experience.flatMap((x) => x.bullets.map((b) => ({ id: b.id, list: x.id, text: b.text }))),
      ...doc.projects.map((p) => ({ id: p.id, list: 'projects', text: p.text })),
    ];
    const match = (q) => {
      const n = norm(q);
      return n.length >= 20 ? items.find((i) => norm(i.text) === n) || items.find((i) => norm(i.text).startsWith(n) || n.startsWith(norm(i.text))) : null;
    };

    // Lead bullets: to the top of their role (or of Projects), in the packet's order.
    const leads = pk.lead.map(match).filter(Boolean);
    if (pk.lead.length && leads.length < pk.lead.length) notes.push(`${pk.lead.length - leads.length} of Claude's lead bullets didn't match a line in this version word for word, so they aren't offered.`);
    if (leads.length) {
      const byList = new Map();
      for (const l of leads) byList.set(l.list, [...(byList.get(l.list) || []), l.id]);
      const ops = [...byList].map(([key, ids]) => {
        const cur = getTarget(doc, `order:${key}`);
        return { target: `order:${key}`, value: [...ids, ...cur.filter((id) => !ids.includes(id))] };
      });
      out.push({
        id: 'claude-lead', source: 'claude', kind: 'order', title: "Claude's lead bullets at the top of their sections",
        why: 'From the prep packet: the lines that fit this posting best.',
        ops, show: { type: 'list', items: leads.map((l) => short(l.text)) },
      });
    }

    // Skills line: offered only when every group and item is hers, word for word.
    if (pk.skills) {
      const ops = skillsFromPacket(doc, pk.skills);
      if (ops === null) notes.push("Claude's skills line didn't match your skills lines word for word, so it isn't offered.");
      else if (!isApplied(doc, ops)) {
        const after = applyOps(doc, ops);
        out.push({
          id: 'claude-skills', source: 'claude', kind: 'skills', title: "Claude's skills order",
          why: 'The same skills, in the order the prep packet chose for this posting.',
          ops, show: { type: 'lines', before: doc.skills.map((s) => plain(s.text)), after: after.skills.map((s) => plain(s.text)) },
        });
      }
    }

    // Summary variant: Claude's words, so the fact check runs on it.
    if (pk.summary && norm(pk.summary) !== norm(doc.summary)) {
      const flags = check ? check({ ...doc, summary: pk.summary }).filter((f) => f.where === 'Summary') : [];
      out.push({
        id: 'claude-summary', source: 'claude', kind: 'text', title: "Claude's summary for this job",
        why: flags.length ? `Check before using: ${flags.map((f) => f.token).join(', ')} isn't in your resume.` : 'Built from facts already on your resume.',
        ops: [{ target: 'text:summary', value: pk.summary }],
        show: { type: 'text', before: plain(doc.summary), after: plain(pk.summary) }, flags,
      });
    }

    // Optional rewrites: same facts in the posting's words.
    pk.rewrites.forEach((rw, k) => {
      const it = match(rw.from);
      if (!it) { notes.push(`A rewrite from Claude ("${short(rw.from, 50)}") didn't match a line, so it isn't offered.`); return; }
      if (norm(rw.to) === norm(it.text)) return;
      const flags = check ? check({ ...doc, summary: rw.to }).filter((f) => f.where === 'Summary').map((f) => ({ ...f, where: 'Rewrite' })) : [];
      out.push({
        id: `claude-rewrite-${k}`, source: 'claude', kind: 'text', title: 'Claude: same fact, closer to the posting\'s words',
        why: [rw.why, flags.length ? `Check: ${flags.map((f) => f.token).join(', ')} isn't in your resume.` : ''].filter(Boolean).join(' '),
        ops: [{ target: `text:${it.id}`, value: rw.to }],
        show: { type: 'text', before: plain(it.text), after: plain(rw.to) }, flags,
      });
    });
    if (pk.gaps.length) gaps = pk.gaps;
  }

  for (const s of out) s.applied = isApplied(doc, s.ops);
  out.sort((a, b) => (a.source === 'claude' ? 0 : 1) - (b.source === 'claude' ? 0 : 1) || (a.optional ? 1 : 0) - (b.optional ? 1 : 0));
  return { suggestions: out, gaps, notes };
}

// Claude's "Skills line for this posting": "**SQL:** a, b · **BI and visualization:** c, d · …"
function skillsFromPacket(doc, line) {
  const want = String(line).split(/\s+·\s+/).map((g) => {
    const m = g.match(/^(\*\*[^*]+?\*\*\s*|[^:*]{1,40}:\s+)([\s\S]*)$/);
    return m ? { key: labelKey(m[1]), items: splitItems(m[2]) } : null;
  });
  if (want.some((w) => !w)) return null;
  const mine = doc.skills.map((s) => ({ s, p: parseSkillLine(s.text) }));
  const where = new Map(); // label key -> [line index, group index]
  mine.forEach((m, li) => m.p.groups.forEach((g, gi) => where.set(labelKey(g.label), [li, gi])));
  if (want.length !== where.size) return null;
  const rank = new Map();
  for (const [k, w] of want.entries()) {
    const at = where.get(w.key);
    if (!at) return null;
    const g = mine[at[0]].p.groups[at[1]];
    const a = g.items.map(norm).sort(), b = w.items.map(norm).sort();
    if (!same(a, b)) return null;
    const byNorm = new Map(g.items.map((t) => [norm(t), t]));
    g.items = w.items.map((t) => byNorm.get(norm(t)));
    rank.set(`${at[0]}:${at[1]}`, k);
  }
  const ops = [];
  const order = mine.map((m, li) => {
    const idx = m.p.groups.map((g, gi) => ({ g, r: rank.get(`${li}:${gi}`) }));
    idx.sort((a, b) => a.r - b.r);
    const text = joinSkillLine({ groups: idx.map((z) => z.g), seps: m.p.seps });
    if (text !== m.s.text) ops.push({ target: `text:${m.s.id}`, value: text });
    return { id: m.s.id, r: Math.min(...idx.map((z) => z.r)) };
  }).sort((a, b) => a.r - b.r);
  return [{ target: 'order:skills', value: order.map((o) => o.id) }, ...ops];
}

// The parts of a Claude packet the tailor can use.
export function parsePacket(md) {
  const sections = new Map();
  for (const chunk of String(md).replace(/\r/g, '').split(/^## /m).slice(1)) {
    const nl = chunk.indexOf('\n');
    sections.set(chunk.slice(0, nl < 0 ? undefined : nl).trim().toLowerCase(), nl < 0 ? '' : chunk.slice(nl + 1).trim());
  }
  const sec = (start) => [...sections].find(([h]) => h.startsWith(start))?.[1] || '';
  const firstPara = (s) => s.split(/\n\s*\n/)[0].replace(/\n/g, ' ').trim();
  const lead = [...sec('lead with').matchAll(/^\s*\d+\.\s*["“](.+?)["”]/gm)].map((m) => m[1]);
  const rewrites = sec('bullet rewrites').split(/^\s*-\s*From:\s*/m).slice(1).map((b) => {
    const from = b.match(/^["“](.+?)["”]/)?.[1];
    const to = b.match(/^\s*To:\s*["“](.+?)["”]/m)?.[1];
    const why = b.match(/^\s*Why:\s*(.+)$/m)?.[1] || '';
    return from && to ? { from, to, why: why.trim() } : null;
  }).filter(Boolean);
  const gaps = sec('honest gaps').split('\n').filter((l) => /^\s*-\s+/.test(l)).map((l) => plain(l.replace(/^\s*-\s+/, '')).trim());
  return { lead, skills: firstPara(sec('skills line')), summary: firstPara(sec('summary line')), rewrites, gaps };
}
