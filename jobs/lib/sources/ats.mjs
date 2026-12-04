// Greenhouse, Lever, Ashby and SmartRecruiters public job-board APIs (keyless, documented).
// Each adapter: url(slug), count(data), normalize(data, company) -> normalized jobs.
import { getJSON, pool } from '../http.mjs';
import { htmlToText } from '../text.mjs';
import { makePay, parsePayFromText } from '../pay.mjs';
import { workplaceFrom } from '../location.mjs';

const iso = (d) => {
  if (d == null || d === '') return null;
  const t = typeof d === 'number' ? new Date(d) : new Date(String(d));
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
};

const WT = { onsite: 'onsite', 'on-site': 'onsite', OnSite: 'onsite', hybrid: 'hybrid', Hybrid: 'hybrid', remote: 'remote', Remote: 'remote' };

const EMP = (s) => {
  const v = String(s || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!v) return 'unknown';
  if (v.includes('intern')) return 'intern';
  if (v.includes('parttime')) return 'part-time';
  if (v.includes('contract') || v.includes('temp') || v.includes('freelance')) return 'contract';
  if (v.includes('fulltime') || v.includes('permanent') || v.includes('regular')) return 'full-time';
  return 'unknown';
};

export const greenhouse = {
  name: 'greenhouse',
  url: (slug) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true&pay_transparency=true`,
  count: (d) => d?.jobs?.length ?? 0,
  normalize(data, co) {
    return (data?.jobs || []).map((j) => {
      const text = htmlToText(j.content);
      const locs = [j.location?.name, ...(j.offices || []).map((o) => o.location || o.name)].filter(Boolean);
      const r = (j.pay_input_ranges || []).filter((p) => p.currency_type === 'USD' || !p.currency_type)
        .map((p) => {
          // "Hourly" or "per hour", and an hourly-sized number: DoorDash's blurb says "40 hours/week" over a $124,100
          // range, which read as $124k an hour (Dec 3). Same limits as parsePayFromText.
          const max = p.max_cents / 100;
          const hourly = max < 300 || (/hourly|per hour|an hour|\/\s*(hour|hr)\b/i.test(`${p.title} ${p.blurb}`) && max <= 400);
          return makePay(p.min_cents / 100, p.max_cents / 100, hourly ? 'hour' : 'year', { from: 'api' });
        }).filter(Boolean).sort((a, b) => b.annualMax - a.annualMax)[0];
      const title = j.title?.trim();
      return {
        id: `gh:${co.slug}:${j.id}`,
        source: 'greenhouse',
        company: co.name || j.company_name,
        companySlug: co.slug,
        industry: co.industry || '',
        title,
        locations: [...new Set(locs)],
        workplace: workplaceFrom(locs, title, text),
        employment: /\bcontract(or)?\b/i.test(title) ? 'contract' : /\bpart[- ]time\b/i.test(title) ? 'part-time' : 'unknown',
        pay: r || parsePayFromText(text),
        postedAt: iso(j.first_published) || iso(j.updated_at),
        postedField: j.first_published ? 'first_published' : 'updated_at',
        url: j.absolute_url,
        applyUrl: j.absolute_url,
        department: j.departments?.[0]?.name || '',
        text,
      };
    });
  },
};

export const lever = {
  name: 'lever',
  url: (slug) => `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`,
  count: (d) => (Array.isArray(d) ? d.length : 0),
  normalize(data, co) {
    return (Array.isArray(data) ? data : []).map((j) => {
      const lists = (j.lists || []).map((l) => `${l.text}\n${htmlToText(l.content)}`).join('\n\n');
      const text = [j.openingPlain, j.descriptionBodyPlain || j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join('\n\n').trim();
      const c = j.categories || {};
      const locs = [...new Set([c.location, ...(c.allLocations || [])].filter(Boolean))];
      const sr = j.salaryRange;
      const per = /hour/.test(sr?.interval || '') ? 'hour' : /month/.test(sr?.interval || '') ? 'month' : 'year';
      const title = String(j.text || '').trim();
      return {
        id: `lv:${co.slug}:${j.id}`,
        source: 'lever',
        company: co.name,
        companySlug: co.slug,
        industry: co.industry || '',
        title,
        locations: locs,
        workplace: WT[j.workplaceType] || workplaceFrom(locs, title, text),
        employment: EMP(c.commitment),
        pay: (sr && makePay(sr.min, sr.max, per, { currency: sr.currency, from: 'api' })) || parsePayFromText(text),
        postedAt: iso(j.createdAt),
        postedField: 'createdAt',
        url: j.hostedUrl,
        applyUrl: j.applyUrl || j.hostedUrl,
        department: c.team || c.department || '',
        text,
      };
    });
  },
};

export const ashby = {
  name: 'ashby',
  url: (slug) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`,
  count: (d) => d?.jobs?.length ?? 0,
  normalize(data, co) {
    return (data?.jobs || []).filter((j) => j.isListed !== false).map((j) => {
      const text = j.descriptionPlain || htmlToText(j.descriptionHtml);
      const a = j.address?.postalAddress;
      const locs = [
        j.location,
        a && [a.addressLocality, a.addressRegion, a.addressCountry].filter(Boolean).join(', '),
        ...(j.secondaryLocations || []).map((s) => s.location || [s.address?.addressLocality, s.address?.addressRegion].filter(Boolean).join(', ')),
      ].filter(Boolean);
      const comp = (j.compensation?.summaryComponents || []).filter((c) => c.compensationType === 'Salary' && (c.minValue || c.maxValue));
      const pays = comp.map((c) => makePay(c.minValue, c.maxValue, /HOUR/i.test(c.interval) ? 'hour' : /MONTH/i.test(c.interval) ? 'month' : 'year', { currency: c.currencyCode, from: 'api' })).filter(Boolean);
      pays.sort((x, y) => y.annualMax - x.annualMax);
      const title = String(j.title || '').trim();
      let workplace = WT[j.workplaceType] || (j.isRemote ? 'remote' : null) || workplaceFrom(locs, title, text);
      return {
        id: `ab:${co.slug}:${j.id}`,
        source: 'ashby',
        company: co.name,
        companySlug: co.slug,
        industry: co.industry || '',
        title,
        locations: [...new Set(locs)],
        workplace,
        employment: EMP(j.employmentType),
        pay: pays[0] || parsePayFromText(text),
        postedAt: iso(j.publishedAt),
        postedField: 'publishedAt',
        url: j.jobUrl,
        applyUrl: j.applyUrl || j.jobUrl,
        department: j.team || j.department || '',
        text,
      };
    });
  },
};

// SmartRecruiters: the list has no description, so details are fetched only for titles that pass a prefilter.
export const smartrecruiters = {
  name: 'smartrecruiters',
  url: (slug) => `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(slug)}/postings?limit=100`,
  count: (d) => d?.content?.length ?? 0,
  async enrich(data, co, keepTitle) {
    // The list comes 100 at a time (offset); read up to 1,000 (NBCUniversal had 539 on Dec 4, 2026).
    for (let offset = 100; data?.content && offset < Math.min(data.totalFound || 0, 1000); offset += 100) {
      const r = await getJSON(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(co.slug)}/postings?limit=100&offset=${offset}`);
      if (!r.data?.content?.length) break;
      data.content.push(...r.data.content);
    }
    const list = (data?.content || []).filter((p) => keepTitle(p.name));
    await pool(list, 2, async (p) => {
      const r = await getJSON(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(co.slug)}/postings/${p.id}`);
      if (r.data) p._detail = r.data;
    });
    return data;
  },
  normalize(data, co) {
    return (data?.content || []).map((p) => {
      const d = p._detail || {};
      const sec = d.jobAd?.sections || {};
      const text = ['jobDescription', 'qualifications', 'additionalInformation', 'companyDescription']
        .map((k) => sec[k]?.text && `${sec[k].title || ''}\n${htmlToText(sec[k].text)}`).filter(Boolean).join('\n\n');
      const l = p.location || {};
      const loc = l.fullLocation || [l.city, l.region, l.country?.toUpperCase()].filter(Boolean).join(', ');
      const locs = [loc, l.remote ? 'Remote' : null].filter(Boolean);
      const title = String(p.name || '').trim();
      return {
        id: `sr:${co.slug}:${p.id}`,
        source: 'smartrecruiters',
        company: co.name || p.company?.name,
        companySlug: co.slug,
        industry: co.industry || '',
        title,
        locations: locs,
        workplace: l.remote ? 'remote' : l.hybrid ? 'hybrid' : workplaceFrom(locs, title, text),
        employment: EMP(p.typeOfEmployment?.label || p.typeOfEmployment?.id),
        pay: parsePayFromText(text),
        postedAt: iso(p.releasedDate),
        postedField: 'releasedDate',
        url: d.postingUrl || `https://jobs.smartrecruiters.com/${co.slug}/${p.id}`,
        applyUrl: d.applyUrl || d.postingUrl || `https://jobs.smartrecruiters.com/${co.slug}/${p.id}`,
        department: p.department?.label || '',
        text,
        _noDetail: !p._detail,
      };
    });
  },
};

export const ATS = { greenhouse, lever, ashby, smartrecruiters };
