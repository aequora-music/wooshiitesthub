// The hunt without files (no node: imports), shared by Node (lib/pipeline.mjs) and the browser build:
// fetch boards -> fold duplicates -> seen-before bookkeeping -> filter -> score -> tier -> rank, then the
// run's arithmetic. Everything outside (stores, tracker, .env keys, reports) comes in and goes out as data.
import { ATS } from './sources/ats.mjs';
import { makeAnalyzer, fitOrder, isApplyToday } from './analyze.mjs';
import { observe, trackerIndex } from './store-core.mjs';
import { foldDuplicates } from './dedupe.mjs';
import { payText } from './report-core.mjs';
import { applyPasted } from './posting-text-core.mjs';

// The points model's title check (and the browser door's "read the posting text" check): a data word in the title.
// Project and program words joined on Dec 27, 2026 (the title groups still decide which of those titles stay).
export const DATAISH = /\bprojects?\b|\bprogram(?:me)?s?\b|\bpmo\b|\bscrum\b|\bimplementation\b|\bonboarding\b|\bdelivery manager\b|data|analy|insight|intelligence|scien|quant|report|metric|\bbi\b|statistic|tableau|sql/i;
export const DONE_STATUSES = ['applied', 'interview', 'offer'];
// "check" = snippet only (Adzuna's 500 characters): looks promising, fit unverified until the full posting is read.
export const TIERS = ['apply', 'strong', 'check', 'stretch', 'more'];

// options:
//   cfg, companies (enabled boards), sources (Set of names), limit, now (Date), getJSON(url, opts)
//   ats: adapters by name (default lib/sources/ats.mjs; the browser passes lighter Greenhouse ones)
//   fixtures: [{ ats, co, data }] instead of fetching (dry runs)
//   extraSources: [{ name, label, run: async () => ({ jobs, calls, failures, skipped }) }] (Adzuna, USAJobs)
//   store: { version, jobs, runs } seen-before memory (mutated); trackerRows: tracker rows (for statuses)
//   pasted: { byId } full postings she pasted for snippet roles (lib/posting-text-core.mjs), swapped in before scoring
//   prefetched: { all, sourceStats, okBoards } postings fetched earlier (the before/after check scores one fetch twice)
//   probe: async (snippetRoles, { an }) => stats. The Adzuna search probe (desktop, fit runs; lib/adzuna-probe.mjs):
//     attaches j.probe to kept Adzuna snippet roles, which are then scored again with an estimated fit.
//   onProgress(event), say(line), log(line)
export async function huntCore(options) {
  const { cfg, companies, sources, now, getJSON, store, trackerRows = [] } = options;
  const ats = options.ats || ATS;
  const onProgress = options.onProgress || (() => {});
  const log = options.log || (() => {});
  const say = options.say || log;
  const step = (stage, message, extra = {}) => onProgress({ type: 'progress', stage, message, ...extra });
  const an = makeAnalyzer(cfg);
  const runAt = now.toISOString();

  // ---------- 1. fetch ----------
  const started = Date.now();
  const all = [];
  const sourceStats = [];
  const okBoards = new Set();

  async function fetchBoards() {
    const byAts = {};
    let boards = companies.filter((c) => sources.has(c.ats) && ats[c.ats]);
    if (options.limit) boards = boards.slice(0, Number(options.limit));
    for (const c of boards) (byAts[c.ats] ||= []).push(c);
    let done = 0;
    const total = boards.length;
    step('boards', `Reading ${total} job boards…`, { done, total });
    await Promise.all(Object.entries(byAts).map(async ([name, list]) => {
      const st = { name, boards: list.length, jobs: 0, failures: 0, failed: [] };
      sourceStats.push(st);
      let i = 0;
      await Promise.all(Array.from({ length: cfg.concurrency }, async () => {
        while (i < list.length) {
          const co = list[i++];
          const r = await getJSON(ats[name].url(co.slug), { timeoutMs: 60000, retries: 2 });
          done++;
          step('boards', `Reading ${total} job boards…`, { done, total, board: co.name });
          if (!r.data) { st.failures++; st.failed.push(`${co.slug}:${r.status}`); log(`${name}:${co.slug} failed status=${r.status} ${r.error || ''}`); continue; }
          let data = r.data;
          if (ats[name].enrich) data = await ats[name].enrich(data, co, (t) => DATAISH.test(t) && !!an.titleGroup(t));
          const jobs = ats[name].normalize(data, co);
          okBoards.add(`${name}:${co.slug}`);
          st.jobs += jobs.length;
          all.push(...jobs);
        }
      }));
      st.note = st.failed.length ? `failed: ${st.failed.slice(0, 6).join(', ')}${st.failed.length > 6 ? '…' : ''}` : '';
    }));
  }

  if (options.prefetched) {
    all.push(...options.prefetched.all.map((j) => ({ ...j })));
    sourceStats.push(...(options.prefetched.sourceStats || []).map((x) => ({ ...x })));
    for (const b of options.prefetched.okBoards || []) okBoards.add(b);
  } else if (options.fixtures) {
    const st = { name: 'fixtures', boards: 0, jobs: 0, failures: 0 };
    sourceStats.push(st);
    step('boards', 'Reading the saved test boards…');
    for (const f of options.fixtures) {
      const jobs = ats[f.ats].normalize(f.data, f.co);
      st.boards++; st.jobs += jobs.length; all.push(...jobs);
    }
  } else {
    await fetchBoards();
    for (const x of options.extraSources || []) {
      step(x.name, x.label);
      const r = await x.run();
      sourceStats.push({ name: x.name, boards: r.calls ?? 0, jobs: r.jobs.length, failures: r.failures ?? 0, note: r.skipped ? `skipped: ${r.skipped}` : (r.note || '') });
      if (!r.skipped && !r.failures) okBoards.add(`${x.name}:${x.name}`); // lets vanished Adzuna/USAJobs roles close
      all.push(...r.jobs);
    }
  }
  const fetchSecs = Math.round((Date.now() - started) / 1000);
  say(`fetched ${all.length} postings in ${fetchSecs} s`);

  // ---------- 2. title gate, fold duplicates (same company + title) ----------
  // Points model: a data word in the title. Hire model: the wider gate (an analyst / BI / data title, or another
  // title not ruled out whose posting names enough of her core skills); see makeAnalyzer().candidate.
  step('fold', 'Folding duplicates…');
  const dataish = all.filter((j) => an.candidate(j));
  const reps = foldDuplicates(dataish, an.loc.classify);

  // ---------- 3. seen-before, filter, score ----------
  step('filter', 'Filtering…');
  const firstRun = !store.runs.length;
  const newIds = observe(store, reps, runAt, okBoards);
  const pastedUsed = applyPasted(reps, options.pasted);
  if (pastedUsed) say(`${pastedUsed} snippet roles scored from the full posting she pasted`);
  const statusOf = trackerIndex(trackerRows);

  const kept = [], dropped = [];
  let hiddenSkip = 0;
  for (const j of reps) {
    j.a = an.analyze(j, now.getTime());
    j.status = statusOf(j);
    j.payText = payText(j.pay);
    j.locText = j.locations.slice(0, 3).join(' · ') + (j.locations.length > 3 ? ` +${j.locations.length - 3}` : '');
    if (j.a.drop.length) { dropped.push(j); continue; }
    if (j.status === 'skip') { hiddenSkip++; continue; }
    j.firstThisRun = newIds.has(j.id);
    j.isNew = j.firstThisRun && !DONE_STATUSES.includes(j.status);
    kept.push(j);
  }
  // The Adzuna search probe: which of her skills and gaps each kept snippet role's whole posting mentions, asked
  // through Adzuna's own search; the role is scored again with an estimated fit. Pasted text wins (no snippet then).
  let probe = null;
  if (options.probe && an.model === 'fit') {
    const snips = kept.filter((j) => j.a.snippet && j.source === 'adzuna');
    probe = await options.probe(snips, { an, now });
    for (const j of snips) {
      if (!j.probe) continue;
      j.a = an.analyze(j, now.getTime());
      if (j.a.drop.length) { kept.splice(kept.indexOf(j), 1); dropped.push(j); if (probe) probe.dropped = (probe.dropped || 0) + 1; }
    }
  }
  // Hire model: unknown pay takes the median of the kept roles in the same title class; then the sections.
  const payByClass = an.imputePay(kept);
  for (const j of kept) { j.score = j.a.score; j.tier = an.tier(j.a); }
  step('rank', 'Ranking…');
  // Fit runs: by place (LA and San Diego first, remote last), then pay, then fit, then newest; a section's roles are
  // equals by fit. Other runs: by score.
  kept.sort(an.model === 'fit' ? fitOrder(an.fit.placeOrder, an.fit.payStep, an.fit.trackOrder) : (a, b) => b.score.total - a.score.total);
  // Apply today (fit runs): Best and Good fits posted within fit.applyTodayDays, as of the run. The app recounts at view time.
  const days = an.model === 'fit' ? an.fit.applyTodayDays : 0;
  const atMs = Date.parse(runAt) || Date.now();
  const applyToday = days ? { days, apply: kept.filter((j) => j.tier === 'apply' && isApplyToday(j, atMs, days)).length, strong: kept.filter((j) => j.tier === 'strong' && isApplyToday(j, atMs, days)).length } : null;
  return { all, dataish, reps, kept, dropped, hiddenSkip, firstRun, sourceStats, okBoards, started, runAt, ats, scoreModel: an.model, payByClass, probe, applyToday };
}

// What a run header keeps about its score: the model ("hire" or "points"; runs before Dec 2 have none, which means
// points) and, for the hire model, the pay medians by title class that unknown pay was estimated from, so a role
// re-scored later from a pasted posting uses the same numbers.
export const runModel = (hunt) => ({ scoreModel: hunt.scoreModel || 'points', ...(hunt.payByClass ? { payByClass: hunt.payByClass } : {}), ...(hunt.applyToday ? { applyToday: hunt.applyToday } : {}) });

// Hire model: how many kept roles sit in each title family (the wider gate adds the last two).
function familyLine(kept) {
  const n = (f) => kept.filter((j) => j.a?.family === f).length;
  const data = n('data'), adj = n('adjacent'), other = n('other');
  return `Score: Chance × Worth / 100. Title families kept: analyst, BI or data ${data} + adjacent ${adj} + other ${other} = ${data + adj + other}.`;
}

// Fit model: what the score is, and the fit bands of the roles it could measure.
function fitLine(kept) {
  const n = (f) => kept.filter(f).length;
  const scored = kept.filter((j) => j.score?.total != null && !j.score?.estimated);
  const b = (lo, hi) => scored.filter((j) => j.score.total >= lo && j.score.total < hi).length;
  const thin = n((j) => j.score?.thin && !j.score?.estimated);
  return `Score: fit = the share of what the posting asks that she has (each required item 1, each preferred item ½; years count as hers over the years asked: 3, or 2 on project and program titles). Fit measured on ${scored.length}: 90+ ${b(90, 101)}, 80–89 ${b(80, 90)}, 70–79 ${b(70, 80)}, under 70 ${b(0, 70)}. Not measured: snippets ${n((j) => j.a?.snippet)} (${n((j) => j.score?.estimated && j.score.total != null)} of them estimated from Adzuna's search)${thin ? ` + postings naming none of her checkable tools ${n((j) => j.score?.thin && !j.score?.estimated)}` : ''}.`;
}
// Where the kept roles are, per section (fit runs list local roles first inside each section).
function placeLine(kept, tiers) {
  const local = (j) => !String(j.a?.loc).startsWith('remote');
  const names = { apply: 'best fit', strong: 'good fit', check: 'read the posting first', stretch: 'reach', more: 'more' };
  return `Local (LA, San Diego, OC) vs remote by section: ${TIERS.map((t) => `${names[t]} ${kept.filter((j) => j.tier === t && local(j)).length} + ${kept.filter((j) => j.tier === t && !local(j)).length}`).join(', ')}. Remote roles from Himalayas: ${kept.filter((j) => j.source === 'himalayas').length} of ${kept.length}.`;
}

// How many kept roles rest on a snippet, and where they went.
function snippetLine(kept, tiers, scoreModel) {
  if (scoreModel === 'fit') {
    const snips = kept.filter((j) => j.a?.snippet);
    const est = snips.filter((j) => j.score?.estimated);
    const pasted = kept.filter((j) => j.a?.textFrom === 'pasted').length;
    if (!snips.length && !pasted) return '';
    const names = { apply: 'best fit', strong: 'good fit', check: 'read the posting first', stretch: 'reach', more: 'more' };
    const by = TIERS.map((t) => `${names[t]} ${est.filter((j) => j.tier === t).length}`).join(' + ');
    const rest = snips.length - est.length;
    return `Snippet only (Adzuna shares 500 characters): ${snips.length} = fit estimated from Adzuna's search ${est.length} + fit unknown ${rest} (all in "read the posting first").${est.length ? ` Estimated, by section: ${by} = ${est.length} (${est.filter((j) => j.score.total == null).length} named none of her checkable tools).` : ''}${pasted ? ` Scored from a pasted full posting: ${pasted}.` : ''}`;
  }
  const snip = kept.filter((j) => j.a?.snippet);
  const pasted = kept.filter((j) => j.a?.textFrom === 'pasted').length;
  if (!snip.length && !pasted) return '';
  const more = snip.length - tiers.check;
  return `Snippet only (Adzuna shares 500 characters, so years, tools and gaps are unknown): ${snip.length} kept = read the posting first ${tiers.check} + more ${more}; none can be apply or strong until the full posting is read.${pasted ? ` Scored from a pasted full posting: ${pasted}.` : ''}`;
}

// The run's arithmetic, in the words the report and the app show.
// queue: prep entries queued for Claude this run; stamp: the run's name.
// The Adzuna search probe's line: what it checked this run, what earlier runs checked, and what is left.
export function probeLine(p, kept) {
  if (!p || !p.roles) return '';
  const est = kept.filter((j) => j.score?.estimated && j.score.total != null).length;
  const mean = p.meanCalls ? Math.round(p.meanCalls * 10) / 10 : null;
  const perRole = p.now ? `, ${Math.round((p.callsRun / p.now) * 10) / 10} a role` : '';
  const left = p.left ? `; ${p.left} left for the next runs${mean ? ` (about ${p.left} × ${mean} = ${Math.round(p.left * mean)} calls at the measured mean)` : ''}` : '';
  return `Adzuna search probe: ${p.now} of ${p.roles} kept snippet roles checked this run (${p.callsRun} calls${perRole}; ${p.today} of ${p.dailyCap} probe calls used today, UTC ${p.day}), ${p.earlier} checked in earlier runs${p.notFound + p.notFoundEarlier ? `, ${p.notFound + p.notFoundEarlier} not found by a search for their own title` : ''}; estimated fit on ${est}${p.dropped ? `; ${p.dropped} dropped by the years found` : ''}${left}.${p.skipped ? ` Not probed: ${p.skipped}.` : ''}${p.stopped ? ` Stopped: ${p.stopped}.` : ''}`;
}

export function summarize({ all, dataish, reps, kept, dropped, hiddenSkip, firstRun, sourceStats, ats = ATS, scoreModel = 'points', probe = null, applyToday = null }, { queue = [], stamp = '' } = {}) {
  const count = (arr, f) => arr.filter(f).length;
  const tiers = Object.fromEntries(TIERS.map((t) => [t, count(kept, (j) => j.tier === t)]));
  const dropCounts = Object.entries(dropped.reduce((m, j) => ((m[j.a.drop[0]] = (m[j.a.drop[0]] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
  const atsBoards = sourceStats.filter((s) => ats[s.name]).reduce((t, s) => t + s.boards - s.failures, 0);
  const summary = [
    `Fetched ${all.length} postings: ${sourceStats.map((s) => `${s.name} ${s.jobs}`).join(' + ')}; ${atsBoards} employer boards answered.`,
    scoreModel !== 'points'
      ? `${dataish.length} pass the title gate (an analyst, BI or data title, or another title whose duties and requirements name SQL plus another of her core skills, or any 3); the other ${all.length} − ${dataish.length} = ${all.length - dataish.length} are counted, not logged.`
      : `${dataish.length} have data words in the title; the other ${all.length} − ${dataish.length} = ${all.length - dataish.length} are counted, not logged.`,
    `Same company and title folded: ${dataish.length} − ${reps.length} = ${dataish.length - reps.length} duplicates, leaving ${reps.length} distinct roles.`,
    `Filters dropped ${dropped.length}${hiddenSkip ? ` and ${hiddenSkip} are marked skip` : ''}; kept ${reps.length} − ${dropped.length}${hiddenSkip ? ` − ${hiddenSkip}` : ''} = ${kept.length}.`,
    scoreModel === 'fit'
      ? `Kept by section: best fit ${tiers.apply} + good fit ${tiers.strong} + read the posting first ${tiers.check} + reach ${tiers.stretch} + more ${tiers.more} = ${kept.length}.${applyToday ? ` Apply today (posted within ${applyToday.days} days, listed above Best fit): ${applyToday.apply} best + ${applyToday.strong} good = ${applyToday.apply + applyToday.strong}.` : ''}`
      : `Kept by tier: apply today ${tiers.apply} + strong ${tiers.strong} + read the posting first ${tiers.check} + stretch ${tiers.stretch} + more ${tiers.more} = ${kept.length}.`,
    snippetLine(kept, tiers, scoreModel),
    probeLine(probe, kept),
    scoreModel === 'hire' ? familyLine(kept) : scoreModel === 'fit' ? fitLine(kept) : '',
    scoreModel === 'fit' ? placeLine(kept, tiers) : '',
    `Location of kept roles: LA ${count(kept, (j) => j.a.loc === 'la' || j.a.loc === 'la-remote')}, San Diego ${count(kept, (j) => j.a.loc === 'sd')}, Orange County ${count(kept, (j) => j.a.loc === 'oc')}, remote ${count(kept, (j) => String(j.a.loc).startsWith('remote'))}. Pay listed on ${count(kept, (j) => j.pay)} of ${kept.length}.`,
    firstRun ? 'First run, so every role counts as new.' : `New since the last run: ${count(kept, (j) => j.isNew)} kept roles.`,
    queue.length ? `Prep: ${queue.length} roles queued for a Claude session (prep/${stamp}/queue.json). Snippet-only roles get no packet until the full posting is pasted.` : 'No prep queued.',
  ].filter(Boolean);
  return { tiers, dropCounts, summary, scoreModel, adzunaUsed: kept.some((j) => j.source === 'adzuna'), himalayasUsed: kept.some((j) => j.source === 'himalayas') };
}
