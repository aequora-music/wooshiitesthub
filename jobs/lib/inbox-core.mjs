// Responses hub: what to look for in her Gmail and how to sort it (no node: imports).
// The page reads Gmail read-only in her own browser; nothing from her emails is saved anywhere.
// Only the ids of messages she marks "done" sync (inbox/done in Firestore).
import { normCompany } from './text.mjs';

// Applicant-tracking systems that send "thanks for applying", interview and decision emails.
export const ATS_SENDERS = ['greenhouse.io', 'greenhouse-mail.io', 'lever.co', 'hire.lever.co', 'ashbyhq.com', 'myworkday.com', 'workday.com', 'icims.com',
  'smartrecruiters.com', 'jobvite.com', 'successfactors.com', 'taleo.net', 'workable.com', 'breezy.hr', 'bamboohr.com', 'rippling.com', 'paylocity.com',
  'ultipro.com', 'dayforcehcm.com', 'adp.com', 'oraclecloud.com', 'eightfold.ai', 'gem.com', 'gohire.io', 'recruitee.com', 'teamtailor.com', 'pinpointhq.com'];
const SUBJECTS = ['application', 'applying', 'interview', 'candidacy', '"next steps"', '"your interest"', 'assessment', 'offer'];
const ACTIVE = ['interested', 'applied', 'interview', 'offer'];

// The Gmail search: mail from the systems above, or with job words in the subject, or naming a company
// she is pursuing (tracker status interested, applied, interview or offer, and roles she added).
export function inboxQuery(roles, { days = 60, maxCompanies = 40 } = {}) {
  const names = [...new Set(roles.filter((r) => ACTIVE.includes(r.status) || r.manual).map((r) => String(r.company || '').replace(/["()]/g, ' ').trim()).filter((n) => n.length > 1))].slice(0, maxCompanies);
  const parts = [`from:(${ATS_SENDERS.join(' OR ')})`, `subject:(${SUBJECTS.join(' OR ')})`, ...(names.length ? [`(${names.map((n) => `"${n}"`).join(' OR ')})`] : [])];
  return `newer_than:${days}d -in:chats -in:sent -in:drafts (${parts.join(' OR ')})`;
}

// The kind of reply, from the subject and Gmail's short preview. First match wins, in this order.
const KINDS = [
  ['offer', /\b(offer letter|pleased to (extend|offer)|extend(ing)? (you )?an offer|job offer)\b/i],
  ['rejected', /\b(unfortunately|not (be )?(moving|move) forward|decided (not )?to (move|pursue|proceed)[^.]{0,40}(other|another)|other candidates|not been selected|not selected|regret to inform|position has been filled|no longer (under )?consider|will not be (moving|proceeding))\b/i],
  ['interview', /\b(interview|phone screen|schedule (a|some) (time|call|chat)|your availability|availability for|next round|meet (with )?the team|calendly\.com|speak with you|set up (a )?(time|call))\b/i],
  ['assessment', /\b(assessment|take[- ]home|coding challenge|hackerrank|codesignal|codility|skills test|case study)\b/i],
  ['received', /\b(thank(s| you) for (applying|your application|your interest|submitting)|application (has been |was )?(received|submitted)|we('ve| have) received your application|received your application)\b/i],
];
export const KIND_LABEL = { offer: '🎉 Offers', interview: '🗣️ Interviews and next steps', assessment: '📝 Assessments', other: '💌 Other replies', received: '📨 Application received', rejected: '🙈 Not moving forward' };
export const KIND_ORDER = ['offer', 'interview', 'assessment', 'other', 'received', 'rejected'];
export const KIND_STATUS = { offer: 'offer', interview: 'interview', rejected: 'skip' };

export function classify({ subject = '', snippet = '' }) {
  const text = `${subject}\n${snippet}`;
  return KINDS.find(([, re]) => re.test(text))?.[0] || 'other';
}

// A Gmail API message (format=metadata) -> { id, threadId, from, fromName, subject, date, snippet }.
export function fromGmail(m) {
  const h = Object.fromEntries((m.payload?.headers || []).map((x) => [x.name.toLowerCase(), x.value]));
  const from = String(h.from || '');
  const snippet = String(m.snippet || '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  return {
    id: m.id, threadId: m.threadId, from, fromName: from.replace(/\s*<[^>]*>\s*$/, '').replace(/^"|"$/g, '') || from,
    subject: String(h.subject || '(no subject)'), date: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : h.date || '', snippet,
  };
}

// Her roles that a message is about: the company's name in the sender, subject or preview.
export function matchRoles(msg, roles) {
  const hay = ` ${normCompany(`${msg.fromName} ${msg.from.replace(/[@.]/g, ' ')} ${msg.subject} ${msg.snippet}`)} `;
  const seen = new Set();
  return roles.filter((r) => {
    const n = normCompany(r.company);
    if (!n || n.length < 3 || seen.has(r.id)) return false;
    const hit = hay.includes(` ${n} `);
    if (hit) seen.add(r.id);
    return hit;
  }).sort((a, b) => (ACTIVE.indexOf(b.status) - ACTIVE.indexOf(a.status))).slice(0, 3);
}

// Messages -> groups in display order, with the arithmetic.
export function sortInbox(messages, roles, done = new Set()) {
  const items = messages.map((m) => ({ ...m, kind: classify(m), roles: matchRoles(m, roles), done: done.has(m.id) }))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const groups = KIND_ORDER.map((k) => ({ kind: k, label: KIND_LABEL[k], items: items.filter((x) => x.kind === k) }));
  const open = items.filter((x) => !x.done);
  return { items, groups, total: items.length, open: open.length, counts: Object.fromEntries(KIND_ORDER.map((k) => [k, items.filter((x) => x.kind === k).length])) };
}
