// The hunt in a browser (web door and phones). No node: imports.
// Company boards only: Greenhouse, Lever and Ashby send CORS headers; Adzuna doesn't (desktop runs fill it),
// and the USAJobs key stays in .env on Alex's PC. Same filters and scores as lib/pipeline.mjs (lib/hunt-core.mjs).
// Greenhouse is light here: the board lists come without posting text, then the text is fetched only for
// titles that pass the data-title check (277 boards with content=true is far too heavy for a phone).
import { greenhouse, lever, ashby } from './sources/ats.mjs';
import { huntCore, summarize, runModel } from './hunt-core.mjs';
import { pool } from './http.mjs';
import { appJob } from './report-core.mjs';

export const WEB_SOURCES = ['greenhouse', 'lever', 'ashby'];
export const WEB_NOTE = "Run in a browser: company boards only. Adzuna, which brings most roles, runs only from Alex's PC (browsers can't call it).";

const gh = (slug) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs`;

export function webAdapters(getJSON) {
  return {
    greenhouse: {
      ...greenhouse,
      url: (slug) => `${gh(slug)}?pay_transparency=true`,
      // Details (content, offices, departments, pay) only for data titles; the rest keep the list fields.
      async enrich(data, co, keepTitle) {
        const list = (data?.jobs || []).filter((j) => keepTitle(String(j.title || '').trim()));
        let failed = 0;
        await pool(list, 2, async (j) => {
          const r = await getJSON(`${gh(co.slug)}/${encodeURIComponent(j.id)}?pay_transparency=true`, { timeoutMs: 30000, retries: 2 });
          if (r.data) Object.assign(j, r.data); else failed++;
        });
        if (failed) data._detailFailures = failed;
        return data;
      },
    },
    lever,
    ashby,
  };
}

const pad = (n) => String(n).padStart(2, '0');
export const webStamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}-web`;

// A seen-before store for the browser, rebuilt from the roles in earlier runs (desktop and web).
// It knows only roles that were kept in those runs, so "new" means "not in the runs you can see".
export function storeFromRuns(runs) {
  const store = { version: 1, jobs: {}, runs: [] };
  for (const r of runs) {
    store.runs.push({ run: r.stamp, at: r.runAt });
    for (const j of r.jobs || []) {
      const prev = store.jobs[j.id];
      const firstSeen = j.firstSeen || r.runAt;
      if (!prev || Date.parse(firstSeen) < Date.parse(prev.firstSeen)) {
        store.jobs[j.id] = { id: j.id, key: j.key, company: j.company, title: j.title, source: j.source, board: j.companySlug, url: j.url, firstSeen };
      }
    }
  }
  return store;
}

// -> { header, jobs } ready to save as runs/{stamp} and runs/{stamp}/jobs/{id}.
export async function runWebHunt({ cfg, companies, getJSON, earlierRuns = [], trackerRows = [], pasted = null, now = new Date(), stamp, onProgress = () => {}, ats }) {
  const lines = [];
  const say = (s) => lines.push(s);
  const store = storeFromRuns(earlierRuns);
  const hunt = await huntCore({
    cfg, companies, sources: new Set(WEB_SOURCES), now, getJSON, ats: ats || webAdapters(getJSON),
    store, trackerRows, onProgress, say, log: say, pasted,
  });
  const { tiers, dropCounts, summary } = summarize(hunt, { queue: [], stamp });
  const runLabel = now.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const header = {
    version: 1, stamp: stamp || webStamp(now), runAt: hunt.runAt, runLabel, where: 'web', note: WEB_NOTE, dry: false, firstRun: hunt.firstRun,
    summary, sources: hunt.sourceStats.map(({ failed, ...s }) => s), tiers, dropCounts, hiddenSkip: hunt.hiddenSkip, adzunaUsed: false, queue: 0,
    ...runModel(hunt), kept: hunt.kept.length, secs: Math.round((Date.now() - hunt.started) / 1000), log: lines,
  };
  return { header, jobs: hunt.kept.map(appJob) };
}
