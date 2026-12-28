// Grow catalog: the skills she lacks, the steps that fill each one, and where to learn. Browser-safe data.
// Sources: reports/skilltree-research-2026-12-01/part-a.json and part-b.json (checked Dec 1, 2026). Hours are author
// estimates unless a quest says "stated"; `check` marks a fact the research could not open on the vendor page.
// A level's `quests` entry is a quest id, or a list of ids meaning "any one of these" (a shared project can serve two
// skills, so it counts once when both are planned). Transfer: how much an existing skill shortens a node (estimates).

export const PROFILES = {
  // Share of a gap's lost odds each level restores (priors; Built is close to Proven on purpose, see docs/skill-tree.md).
  tool: [0, 0.3, 0.65, 0.75],
  platform: [0, 0.2, 0.6, 0.72],
  craft: [0, 0.2, 0.6, 0.7],
  method: [0, 0.15, 0.55, 0.65],
};
export const PROFILE_LABEL = { tool: 'a tool: a course already counts as a keyword', platform: 'a platform: interviews ask how it works', craft: 'a craft: people check your project', method: 'a method: shown by analysis you publish' };
export const LEVEL_NAMES = ['Gap', 'Learned', 'Built', 'Proven'];

export const BRANCHES = [
  { id: 'stack', name: 'Warehouse and pipelines', icon: '🧱' },
  { id: 'bi', name: 'BI tools', icon: '📊' },
  { id: 'product', name: 'Product and experiments', icon: '🧪' },
  { id: 'stats', name: 'Statistics and modeling', icon: '📐' },
  { id: 'habits', name: 'Engineering habits and AI', icon: '🛠️' },
  { id: 'cloud', name: 'Cloud', icon: '☁️' },
  { id: 'biz', name: 'Business systems', icon: '💼' },
  { id: 'mine', name: 'Your own', icon: '⭐' },
];

// Career classes, by title. First match wins; the last one catches everything.
export const CLASSES = [
  { id: 'pm', name: 'Project / Program', icon: '📋', re: /\b(projects?|programs?) (manage(r|ment)|coordinator|specialist|associate|administrator|analyst|lead)\b|scrum master|\bpmo\b|implementation (manager|specialist|consultant|coordinator)/i },
  { id: 'ae', name: 'Analytics Engineer', icon: '🧱', re: /analytics engineer|data engineer|data platform|dbt developer/i },
  { id: 'ds', name: 'Data Scientist', icon: '🔬', re: /scien|machine learning|\bml\b/i },
  { id: 'product', name: 'Product / Growth Analyst', icon: '🧪', re: /\bproduct\b|growth|experimentation/i },
  { id: 'marketing', name: 'Marketing / Customer Analyst', icon: '📣', re: /marketing|campaign|customer|consumer|\bcrm\b|media|digital analy|e-?commerce|insights/i },
  { id: 'bi', name: 'BI Analyst / Developer', icon: '📊', re: /\bbi\b|business intelligence|reporting|dashboard|visuali|tableau|power bi|looker/i },
  { id: 'finance', name: 'Finance / Revenue Analyst', icon: '💵', re: /financ|fp&a|revenue|pricing|actuar|quant|credit|risk/i },
  { id: 'ops', name: 'Business / Ops Analyst', icon: '⚙️', re: /business analy|operations|\bops\b|strategy|systems analy|supply|logistics|people analy|\bhr\b|workforce/i },
  { id: 'analyst', name: 'Data Analyst', icon: '📈', re: /[\s\S]/ },
];

const SB = 'https://www.skills.google/course_templates/327';
export const QUESTS = {
  // ---- Looker / LookML
  'q-looker-course': { kind: 'learn', title: 'Developing Data Models with LookML', provider: 'Google Cloud Skills Boost', url: SB, hours: 7, cost: 0, src: 'stated', what: 'Views, dimensions, measures, joins and Explores, derived tables. Its labs give you a temporary Looker instance.', check: 'The page does not say whether labs need credits.' },
  'q-looker-project': { kind: 'build', title: 'LookML model on the thelook_ecommerce data, inside a lab instance', provider: 'Your project', url: 'https://www.skills.google/paths/28', hours: 15, cost: 0, what: 'Model, two Explores and a dashboard; copy the LookML files to GitHub with screenshots. Looker has no free tier, so build it inside a Skills Boost lab.' },
  'q-looker-badge': { kind: 'exam', title: 'Earn the Looker skill badge (challenge lab)', provider: 'Google Cloud Skills Boost', url: SB, hours: 10, cost: 0, what: 'A shareable Google skill badge from a graded hands-on lab.', check: 'No current Google LookML certification was found; the badge is the strongest proof found.' },
  // ---- dbt
  'q-dbt-fund': { kind: 'learn', title: 'dbt Fundamentals', provider: 'dbt Labs', url: 'https://learn.getdbt.com/courses/dbt-fundamentals', hours: 5, cost: 0, src: 'stated', what: 'Build, test and document a first dbt project; quiz and badge.' },
  'q-dbt-project': { kind: 'build', title: 'dbt project: staging, marts, tests and docs on a public dataset', provider: 'Your project', url: 'https://docs.getdbt.com/guides/duckdb', hours: 15, cost: 0, what: 'Start from the free DuckDB quickstart, then model thelook_ecommerce (BigQuery sandbox) into marts with not_null, unique and relationships tests and a README. Public GitHub repo.' },
  'q-dbt-cert': { kind: 'exam', title: 'dbt Analytics Engineering Certification', provider: 'dbt Labs', url: 'https://www.getdbt.com/dbt-certification', hours: 40, cost: 200, what: 'Proctored online (Talview), valid 2 years. dbt Labs suggests 6 months of dbt use first.' },
  // ---- shared: one stack project proves both dbt and Snowflake
  'q-stack-project': { kind: 'build', title: 'Stack project: load public data into a Snowflake trial and model it with dbt', provider: 'Your project', url: 'https://docs.snowflake.com/en/user-guide/admin-trial-account', hours: 22, cost: 0, what: 'Stage and load NYC taxi trips (or thelook) into Snowflake, model it with dbt (staging, marts, tests), connect Tableau. Counts for both dbt and Snowflake. The trial lasts 30 days, so start it when you are ready to build.' },
  // ---- Snowflake
  'q-snow-dww': { kind: 'learn', title: 'Hands-On Essentials: Data Warehousing Workshop (badge)', provider: 'Snowflake University', url: 'https://learn.snowflake.com/en/courses/OD-ESS-DWW', hours: 10, cost: 0, src: 'stated', what: 'Load, query, share and manage data in Snowflake with graded labs. Uses a free trial account you create yourself.' },
  'q-snow-project': { kind: 'build', title: 'Snowflake analytics project on public data', provider: 'Your project', url: 'https://www.nyc.gov/site/tlc/about/tlc-trip-record-data.page', hours: 12, cost: 0, what: 'Stage, COPY INTO, SQL views, a window-function analysis and a short cost note; scripts on GitHub.' },
  'q-snow-core': { kind: 'exam', title: 'SnowPro Core Certification (COF-C03)', provider: 'Snowflake', url: 'https://learn.snowflake.com/en/certifications/', hours: 40, cost: 175, what: 'The broad Snowflake credential. Snowflake lists no analyst-specific exam.', check: 'Question count, length and validity came from third-party pages.' },
  // ---- Databricks / Spark
  'q-dbx-path': { kind: 'learn', title: 'Databricks Fundamentals badge + Data Analysts learning pathway', provider: 'Databricks Academy', url: 'https://www.databricks.com/learn/training/home', hours: 13, cost: 0, src: 'stated', what: 'Queries, SQL warehouses, dashboards and alerts. Practice in Databricks Free Edition (free, personal use).' },
  'q-dbx-project': { kind: 'build', title: 'Lakehouse project in Databricks Free Edition', provider: 'Your project', url: 'https://www.databricks.com/learn/free-edition', hours: 15, cost: 0, what: 'Ingest a public CSV, SQL transformations, a little PySpark and an AI/BI dashboard; notebooks and screenshots on GitHub.' },
  'q-dbx-cert': { kind: 'exam', title: 'Databricks Certified Data Analyst Associate', provider: 'Databricks', url: 'https://www.databricks.com/learn/certification/data-analyst-associate', hours: 30, cost: 200, what: '45 questions, 90 minutes, proctored, valid 2 years. Mostly SQL, dashboards and query analysis.' },
  // ---- Airflow
  'q-af-101': { kind: 'learn', title: 'Airflow 101 learning path', provider: 'Astronomer Academy', url: 'https://academy.astronomer.io/path/airflow-101', hours: 6, cost: 0, what: 'DAGs, the UI, scheduling, connections, XComs, debugging.', check: 'The Academy page blocked the research tool; hours are an estimate.' },
  'q-af-project': { kind: 'build', title: 'Local Airflow DAG: public API → DuckDB → SQL transform, scheduled', provider: 'Your project', url: 'https://www.astronomer.io/docs/astro/cli/get-started-cli', hours: 15, cost: 0, what: 'Astro CLI with Docker (on Windows use Docker Desktop or WSL 2); retries and a README with the DAG graph. Open-Meteo is a good free API.' },
  'q-af-cert': { kind: 'exam', title: 'Apache Airflow 3 Fundamentals certification', provider: 'Astronomer', url: 'https://www.astronomer.io/certification/', hours: 25, cost: 150, what: '75 questions, 60 minutes, pass at 70%.' },
  // ---- Git
  'q-git-intro': { kind: 'learn', title: 'Introduction to GitHub (GitHub Skills)', provider: 'GitHub', url: 'https://github.com/skills/introduction-to-github', hours: 1, cost: 0, what: 'Branch, commit, open and merge a pull request in your own repo.' },
  'q-git-progit': { kind: 'learn', title: 'Pro Git, chapters 1 to 3', provider: 'git-scm.com (free book)', url: 'https://git-scm.com/book/en/v2', hours: 4, cost: 0, what: 'Staging, history, branches, merge conflicts, undoing mistakes.' },
  'q-git-portfolio': { kind: 'build', title: 'Every project in a repo with branches, pull requests and a README', provider: 'Your project', url: 'https://github.com', hours: 8, cost: 0, what: '10+ real commits, feature branches merged by pull request, a .gitignore that keeps data and secrets out.' },
  // ---- Sigma / Hex / Mode
  'q-hex-first': { kind: 'learn', title: 'Hex Community plan: build a first app from the docs and templates', provider: 'Hex', url: 'https://hex.tech/pricing/', hours: 5, cost: 0, what: 'SQL and Python cells in one notebook, input parameters, a published app. The Community plan is free.' },
  'q-hex-project': { kind: 'build', title: 'Public-dataset analysis published as a Hex app', provider: 'Your project', url: 'https://hex.tech/pricing/', hours: 12, cost: 0, what: 'App link plus the exported notebook on GitHub. Sigma has only a 7-day trial; Mode\'s free plan is unclear.' },
  // ---- Alteryx
  'q-ayx-lessons': { kind: 'learn', title: 'Designer Core exam prep guide and interactive lessons', provider: 'Alteryx Community', url: 'https://community.alteryx.com/t5/Exam-Prep/Core-Certification-Exam-Prep-Guide/ta-p/409403', hours: 20, cost: 0, what: 'Input, preparation, blend, parse, transform and reporting tools.' },
  'q-ayx-project': { kind: 'build', title: 'Alteryx workflow that cleans and blends two public datasets', provider: 'Your project', url: 'https://data.lacity.org/', hours: 12, cost: 0, what: 'Needs the 30-day trial (there is no free license). Workflow file, canvas screenshot and output on GitHub.' },
  'q-ayx-core': { kind: 'exam', title: 'Alteryx Designer Core Certification', provider: 'Alteryx', url: 'https://www.datacamp.com/certification/alteryx-fundamentals', hours: 25, cost: 0, what: 'Reported free: 80 questions, 2.5 hours, online.', check: 'Price and format came from DataCamp and search snippets; confirm on Alteryx.' },
  // ---- A/B testing
  'q-ab-udacity': { kind: 'learn', title: 'A/B Testing by Google', provider: 'Udacity (free)', url: 'https://www.udacity.com/course/ab-testing--ud257', hours: 20, cost: 0, what: 'Choosing metrics, sizing an experiment, sanity checks, analyzing results.' },
  'q-ab-kohavi': { kind: 'learn', title: 'Trustworthy Online Controlled Experiments, chapter 1 (free)', provider: 'Kohavi, Tang & Xu', url: 'https://experimentguide.com/', hours: 3, cost: 0, what: 'The vocabulary interviewers use: sample ratio mismatch, novelty effects, peeking.' },
  'q-ab-cookie': { kind: 'build', title: 'Analyze the Cookie Cats mobile-game A/B test', provider: 'Your project', url: 'https://www.kaggle.com/datasets/yufengsui/mobile-games-ab-testing', hours: 15, cost: 0, what: 'Sample-ratio check, retention by arm, bootstrap confidence intervals and a one-page decision memo. Notebook on GitHub.' },
  'q-ab-writeup': { kind: 'build', title: 'Published experiment write-up with a pre-registered plan and power analysis', provider: 'Your project', url: 'https://experimentguide.com/', hours: 20, cost: 0, what: 'Plan first, then analyze; shows you can design an experiment, not only run a t-test. There is no exam for this skill.' },
  // ---- Product analytics
  'q-pa-ga4': { kind: 'learn', title: 'Google Analytics 4 learning path', provider: 'Google Skillshop', url: 'https://skillshop.withgoogle.com/', hours: 5, cost: 0, what: 'Events, reports, explorations, attribution basics.' },
  'q-pa-mixpanel': { kind: 'learn', title: 'Mixpanel Fundamentals path', provider: 'Mixpanel University', url: 'https://university.mixpanel.com/student/path/3411742-mixpanel-fundamentals-certification', hours: 4, cost: 0, what: 'Boards, Flows, Funnels, Insights, Retention.' },
  'q-pa-amp': { kind: 'learn', title: 'Getting Started with Amplitude Analytics', provider: 'Amplitude Academy', url: 'https://academy.amplitude.com', hours: 2, cost: 0, what: 'Events, funnels and retention in Amplitude.', check: 'The Academy page blocked the research tool.' },
  'q-pa-funnel': { kind: 'build', title: 'Funnel and retention analysis of the GA4 demo store', provider: 'Your project', url: 'https://support.google.com/analytics/answer/6367342', hours: 12, cost: 0, what: 'Funnel definition, drop-off findings, three hypotheses to test and an event-tracking plan. The demo account is view-only, so it\'s screenshots plus a write-up.' },
  'q-pa-mixcert': { kind: 'exam', title: 'Mixpanel Fundamentals Certification', provider: 'Mixpanel University', url: 'https://university.mixpanel.com/student/path/3411742-mixpanel-fundamentals-certification', hours: 2, cost: 0, what: 'Assessment, 70% to pass.', check: 'The page shows no price; believed free.' },
  'q-pa-ga4cert': { kind: 'exam', title: 'Google Analytics Certification', provider: 'Google Skillshop', url: 'https://support.google.com/analytics/answer/3424287', hours: 4, cost: 0, what: 'Free Google certificate.' },
  // ---- Statistics
  'q-stat-data8': { kind: 'learn', title: 'Computational and Inferential Thinking (the Data 8 textbook)', provider: 'UC Berkeley', url: 'https://data8.org/', hours: 20, cost: 0, what: 'Bootstrap, permutation tests and confidence intervals by simulation.' },
  'q-stat-refresh': { kind: 'learn', title: 'OpenIntro Statistics: inference and regression chapters', provider: 'OpenIntro (free PDF)', url: 'https://www.openintro.org/book/os/', hours: 15, cost: 0, what: 'Tests for proportions and means, multiple and logistic regression, with exercises. Set the price to $0 when downloading.' },
  'q-stat-project': { kind: 'build', title: 'Regression and inference write-up on LA open data', provider: 'Your project', url: 'https://data.lacity.org/', hours: 15, cost: 0, what: 'Assumptions checked (residuals, multicollinearity), confidence intervals reported, a one-page summary. Notebook on GitHub.' },
  'q-stat-report': { kind: 'build', title: 'A published statistical report with reproducible code', provider: 'Your project', url: 'https://www.openintro.org/book/os/', hours: 15, cost: 0, what: 'No exam carries weight for analyst statistics; a clear public report does.' },
  // ---- Forecasting / ML
  'q-fc-fpp3': { kind: 'learn', title: 'Forecasting: Principles and Practice, chapters 1 to 9 (R)', provider: 'Hyndman & Athanasopoulos (free online)', url: 'https://otexts.com/fpp3/', hours: 25, cost: 0, what: 'Decomposition, ETS and ARIMA, accuracy measures, time-series splits. Examples are in R.' },
  'q-fc-kaggle': { kind: 'learn', title: 'Kaggle Learn: Time Series, Intro and Intermediate Machine Learning (Python)', provider: 'Kaggle Learn', url: 'https://www.kaggle.com/learn/time-series', hours: 13, cost: 0, what: 'Trend, seasonality, lag features, validation and pipelines with scikit-learn.' },
  'q-fc-project': { kind: 'build', title: 'Store-sales forecast that beats a seasonal-naive baseline', provider: 'Your project', url: 'https://www.kaggle.com/competitions/store-sales-time-series-forecasting', hours: 20, cost: 0, what: 'ETS or ARIMA plus a gradient-boosting model on a time-based holdout; Tableau Public view of forecast vs actual with intervals.' },
  'q-fc-publish': { kind: 'build', title: 'Published forecasting study with rolling-origin evaluation', provider: 'Your project', url: 'https://otexts.com/fpp3/', hours: 10, cost: 0, what: 'Shows you evaluate forecasts honestly (no leakage, stated error).' },
  // ---- CRM
  'q-crm-trail': { kind: 'learn', title: 'Trailhead: reports and dashboards (Admin Beginner trail)', provider: 'Salesforce Trailhead', url: 'https://trailhead.salesforce.com/credentials/administrator', hours: 15, cost: 0, what: 'Reports, report types, dashboards and the basic data model, in free Trailhead playgrounds.' },
  'q-crm-project': { kind: 'build', title: 'Sales pipeline dashboard: Salesforce Developer Edition + Tableau', provider: 'Your project', url: 'https://developer.salesforce.com/signup', hours: 12, cost: 0, what: 'Win rate, stage conversion, pipeline coverage and cycle time on sample opportunities; screenshots and a Tableau Public workbook.' },
  'q-crm-admin': { kind: 'exam', title: 'Salesforce Certified Administrator', provider: 'Salesforce', url: 'https://trailhead.salesforce.com/credentials/administrator', hours: 40, cost: 200, what: 'The best-known Salesforce credential for reporting-heavy roles.', check: 'The $200 fee came from a third-party page.' },
  // ---- AWS
  'q-aws-cpe': { kind: 'learn', title: 'AWS Cloud Practitioner Essentials', provider: 'AWS Skill Builder', url: 'https://skillbuilder.aws/', hours: 10, cost: 0, what: 'Cloud concepts, core services, pricing and security basics.' },
  'q-aws-project': { kind: 'build', title: 'S3 → Glue → Athena → QuickSight on a public dataset', provider: 'Your project', url: 'https://aws.amazon.com/free/', hours: 18, cost: 0, what: 'Includes the Skill Builder data analytics plan. Architecture diagram, queries, a cost note and teardown steps on GitHub. Free plan: up to $200 in credits for 6 months.' },
  'q-aws-clf': { kind: 'exam', title: 'AWS Certified Cloud Practitioner (CLF-C02)', provider: 'AWS', url: 'https://aws.amazon.com/certification/certified-cloud-practitioner/', hours: 15, cost: 100, what: '65 questions, 90 minutes. The cheapest AWS credential.' },
  // ---- Azure / Fabric
  'q-az-learn': { kind: 'learn', title: 'Microsoft Learn: PL-300 learning paths', provider: 'Microsoft Learn', url: 'https://learn.microsoft.com/en-us/credentials/certifications/data-analyst-associate/', hours: 25, cost: 0, what: 'Power Query, DAX, modeling, report design and workspace security; your Power BI use makes it faster.' },
  'q-az-project': { kind: 'build', title: 'Power BI star schema with DAX on a Fabric lakehouse', provider: 'Your project', url: 'https://learn.microsoft.com/en-us/fabric/fundamentals/fabric-trial', hours: 18, cost: 0, what: 'PBIX on GitHub, model diagram, documented measures. The Fabric trial is 60 days and not guaranteed for every new account.' },
  'q-az-pl300': { kind: 'exam', title: 'PL-300: Power BI Data Analyst Associate', provider: 'Microsoft', url: 'https://learn.microsoft.com/en-us/credentials/certifications/data-analyst-associate/', hours: 30, cost: 165, what: '100 minutes, proctored. The credential job posts name most.', check: 'Microsoft shows no US price on the page; $165 is from third-party pages (one says $200).' },
  'q-az-dp900': { kind: 'exam', title: 'DP-900: Azure Data Fundamentals', provider: 'Microsoft', url: 'https://learn.microsoft.com/en-us/credentials/certifications/azure-data-fundamentals/', hours: 15, cost: 99, what: 'Azure data services at a fundamentals level.', check: 'Price from third-party pages.' },
  // ---- Generative AI
  'q-ai-everyone': { kind: 'learn', title: 'Generative AI for Everyone', provider: 'DeepLearning.AI', url: 'https://www.deeplearning.ai/short-courses/', hours: 5, cost: 0, what: 'What LLMs can and cannot do, prompting, framing a project.', check: 'Free status not confirmed.' },
  'q-ai-google': { kind: 'learn', title: 'Introduction to Generative AI learning path', provider: 'Google Cloud Skills Boost', url: 'https://www.skills.google/paths/118', hours: 2, cost: 0, what: 'Core generative AI and LLM concepts.' },
  'q-ai-project': { kind: 'build', title: 'Classify public consumer complaints with an LLM and measure it', provider: 'Your project', url: 'https://www.consumerfinance.gov/data-research/consumer-complaints/', hours: 15, cost: 5, what: 'Prompt versions, structured output, precision and recall per class against a labeled sample, failure cases. Public data only; about $5 of API use with a key Alex creates.' },
  'q-ai-publish': { kind: 'build', title: 'Published LLM evaluation write-up with error analysis', provider: 'Your project', url: 'https://github.com', hours: 10, cost: 0, what: 'Shows you can judge model output, not only prompt.' },
  // ---- SAS / SPSS / Stata
  'q-sas-p1': { kind: 'learn', title: 'SAS Programming 1: Essentials (free)', provider: 'SAS', url: 'https://www.sas.com/en_us/learn.html', hours: 16, cost: 0, what: 'DATA steps, PROC steps and reports.' },
  'q-sas-project': { kind: 'build', title: 'Re-do a pandas analysis in SAS on CMS public data', provider: 'Your project', url: 'https://data.cms.gov/', hours: 12, cost: 0, what: 'DATA step, PROC SQL, PROC MEANS and PROC REG; programs and logs on GitHub.', check: 'Free SAS access for non-students was not confirmed.' },
  'q-sas-base': { kind: 'exam', title: 'SAS Certified Specialist: Base Programming', provider: 'SAS', url: 'https://www.sas.com/en_us/certification.html', hours: 40, cost: 180, what: 'Worth it only for roles that require SAS.', check: '$180 is the headline price on the page, not confirmed per exam.' },
};

export const NODES = [
  {
    id: 'looker', name: 'Looker / LookML', icon: '🔭', branch: 'bi', cfgKey: 'Looker / LookML', profile: 'tool',
    pattern: '\\blooker\\b(?! studio)|lookml', altKeys: ['Tableau', 'Power BI'],
    transfer: { Tableau: 0.35, 'Power BI': 0.3, SQL: 0.3, 'data modeling': 0.25 }, prereqs: [{ id: 'git', level: 1, forLevel: 2 }],
    summary: 'Google\'s BI platform where metrics are defined once in LookML, a modeling layer over SQL.',
    practice: { env: 'Google Cloud Skills Boost labs start a temporary Looker instance; Looker itself has no free tier.', url: SB },
    levels: [{ quests: ['q-looker-course'] }, { quests: ['q-looker-project'] }, { quests: ['q-looker-badge'] }],
    resume: ['Coursework: Developing Data Models with LookML (Google Cloud Skills Boost), with the month.', 'Projects: built a LookML model with Explores over the thelook_ecommerce data in a Google lab (link).', 'Google Cloud skill badge: Looker (only once earned).'],
    interview: 'LookML vs a Tableau data source; dimension vs measure; joins and fan-out; derived tables; defining one metric for everyone.',
    alsoGood: [{ title: 'BI and Analytics with Looker learning path', url: 'https://www.skills.google/paths/28' }],
  },
  {
    id: 'dbt', name: 'dbt', icon: '🧩', branch: 'stack', cfgKey: 'dbt', profile: 'craft',
    pattern: '\\bdbt\\b', altKeys: [],
    transfer: { SQL: 0.45, 'data modeling': 0.3, 'data pipelines / ETL': 0.25 }, prereqs: [{ id: 'git', level: 1, forLevel: 2 }],
    summary: 'The standard tool for writing, testing and documenting SQL transformations as version-controlled models.',
    practice: { env: 'Free: dbt Developer plan (1 seat, 1 project) or dbt Core with DuckDB on this PC.', url: 'https://docs.getdbt.com/docs/get-started-dbt' },
    levels: [{ quests: ['q-dbt-fund'] }, { quests: [['q-dbt-project', 'q-stack-project']] }, { quests: ['q-dbt-cert'] }],
    resume: ['Coursework: dbt Fundamentals (dbt Labs), with the month.', 'Projects: modeled [dataset] into tested, documented marts with dbt (link).', 'dbt Analytics Engineering Certification (only once passed).'],
    interview: 'ref vs source, materializations, generic vs singular tests, staging/intermediate/marts, incremental models.',
    alsoGood: [],
  },
  {
    id: 'snowflake', name: 'Snowflake', icon: '❄️', branch: 'stack', cfgKey: 'Snowflake', profile: 'platform',
    pattern: '\\bsnowflake\\b', altKeys: ['BigQuery'],
    transfer: { SQL: 0.45, BigQuery: 0.45 }, prereqs: [],
    summary: 'A cloud data warehouse many companies use as their SQL backend; analysts query it every day.',
    practice: { env: 'Snowflake free trial: 30 days or until the free credit runs out. Create it yourself when you are ready to use it.', url: 'https://docs.snowflake.com/en/user-guide/admin-trial-account' },
    levels: [{ quests: ['q-snow-dww'] }, { quests: [['q-snow-project', 'q-stack-project']] }, { quests: ['q-snow-core'] }],
    resume: ['Coursework: Snowflake Hands-On Essentials, Data Warehousing Workshop badge.', 'Projects: loaded and modeled [dataset] in Snowflake with SQL views and a BI connection (link).', 'SnowPro Core Certified (only once passed).'],
    interview: 'Compute vs storage, micro-partitions, time travel and zero-copy clone, VARIANT/FLATTEN, QUALIFY and window functions, cost control.',
    alsoGood: [{ title: 'Snowflake-published sample questions', url: 'https://learn.snowflake.com/en/certifications/' }],
  },
  {
    id: 'databricks', name: 'Databricks / Spark', icon: '🔥', branch: 'stack', cfgKey: 'Databricks / Spark', profile: 'platform',
    pattern: '\\bdatabricks\\b|\\bspark\\b|pyspark|delta lake', altKeys: ['BigQuery'],
    transfer: { Python: 0.35, SQL: 0.3, BigQuery: 0.2, snowflake: 0.2 }, prereqs: [],
    summary: 'A lakehouse platform (Spark underneath, SQL warehouses, notebooks, dashboards) at data-heavy companies.',
    practice: { env: 'Databricks Free Edition: free for personal learning, smaller compute.', url: 'https://www.databricks.com/learn/free-edition' },
    levels: [{ quests: ['q-dbx-path'] }, { quests: ['q-dbx-project'] }, { quests: ['q-dbx-cert'] }],
    resume: ['Coursework: Databricks Academy Data Analysts pathway; Fundamentals badge.', 'Projects: SQL transformations and an AI/BI dashboard in Databricks Free Edition (link).', 'Databricks Certified Data Analyst Associate (only once passed).'],
    interview: 'Delta tables vs files, SQL warehouse vs cluster, basic PySpark DataFrames; mostly SQL with window functions.',
    alsoGood: [],
  },
  {
    id: 'airflow', name: 'Airflow (orchestration)', icon: '🌬️', branch: 'stack', cfgKey: 'Airflow', profile: 'craft',
    pattern: '\\bairflow\\b|\\bdagster\\b', altKeys: [],
    transfer: { Python: 0.3, 'data pipelines / ETL': 0.25, dbt: 0.15 }, prereqs: [{ id: 'git', level: 1, forLevel: 2 }],
    summary: 'The common open-source scheduler for data pipelines; analyst postings name it mostly as a nice-to-have.',
    practice: { env: 'Astro CLI on this PC with Docker (Windows needs Docker Desktop or WSL 2).', url: 'https://www.astronomer.io/docs/astro/cli/get-started-cli' },
    levels: [{ quests: ['q-af-101'] }, { quests: ['q-af-project'] }, { quests: ['q-af-cert'] }],
    resume: ['Coursework: Airflow 101 (Astronomer Academy).', 'Projects: built and scheduled an Airflow DAG (extract, load, SQL transform) with retries (link).', 'Apache Airflow Fundamentals certification (only once passed).'],
    interview: 'What a DAG is, schedule vs logical date, retries, idempotent tasks, Airflow vs dbt. Usually awareness only for analysts.',
    alsoGood: [],
  },
  {
    id: 'git', name: 'Git and GitHub', icon: '🌿', branch: 'habits', profile: 'tool',
    pattern: '\\bgit\\b|github|gitlab|bitbucket|version control', altKeys: [],
    transfer: { Python: 0.15 }, prereqs: [],
    summary: 'Version control; where analysts share SQL and where every portfolio project lives.',
    practice: { env: 'Your free GitHub account and Git on this PC (or the GitHub web editor).', url: 'https://github.com/skills/introduction-to-github' },
    levels: [{ quests: ['q-git-intro', 'q-git-progit'] }, { quests: ['q-git-portfolio'] }],
    resume: ['Skills: Git, GitHub (branching, pull requests).', 'All projects version-controlled with branches and pull requests: github.com/<you>.'],
    interview: 'Commit vs push, branch and merge, resolving a conflict, what goes in .gitignore. Often just "send me your GitHub".',
    alsoGood: [{ title: 'GitHub Foundations certification (price not confirmed)', url: 'https://examregistration.github.com/' }],
  },
  {
    id: 'modernbi', name: 'Sigma / Hex / Mode', icon: '🧮', branch: 'bi', cfgKey: 'Mode / Sigma / Hex', profile: 'tool',
    pattern: '\\bsigma computing\\b|(?<!six )\\bsigma\\b|\\bhex\\b|\\bmode analytics\\b', altKeys: ['Tableau', 'Power BI'],
    transfer: { Tableau: 0.4, 'Power BI': 0.35, SQL: 0.3, Python: 0.2 }, prereqs: [],
    summary: 'Cloud-native BI and notebook tools that query the warehouse live.',
    practice: { env: 'Hex Community plan (free). Sigma: 7-day trial. Mode: free plan unclear.', url: 'https://hex.tech/pricing/' },
    levels: [{ quests: ['q-hex-first'] }, { quests: ['q-hex-project'] }],
    resume: ['Familiar with Hex notebooks (SQL and Python cells, published apps).', 'Projects: analysis published as a Hex app (link).'],
    interview: 'Why a team picks Sigma or Hex over Tableau, live queries vs extracts, parameters, governance.',
    alsoGood: [],
  },
  {
    id: 'alteryx', name: 'Alteryx', icon: '🔀', branch: 'bi', cfgKey: 'Alteryx', profile: 'tool',
    pattern: '\\balteryx\\b', altKeys: ['Python', 'Power Query'],
    transfer: { 'Power Query': 0.4, Excel: 0.3, 'data pipelines / ETL': 0.25 }, prereqs: [],
    summary: 'Drag-and-drop data prep and blending, common in finance, consulting and large corporates.',
    practice: { env: '30-day trial only; there is no free license.', url: 'https://community.alteryx.com/t5/Exam-Prep/Core-Certification-Exam-Prep-Guide/ta-p/409403' },
    levels: [{ quests: ['q-ayx-lessons'] }, { quests: ['q-ayx-project'] }, { quests: ['q-ayx-core'] }],
    resume: ['Coursework: Alteryx Designer Core preparation.', 'Projects: Alteryx workflow cleaning and blending [datasets] (link).', 'Alteryx Designer Core Certified (only once passed).'],
    interview: 'Join vs Union, Summarize, Multi-Row Formula, Cross Tab and Transpose, when Alteryx beats SQL or Python.',
    alsoGood: [],
  },
  {
    id: 'abtesting', name: 'A/B testing', icon: '🧪', branch: 'product', cfgKey: 'A/B testing', profile: 'method',
    pattern: 'a\\/b test|\\bab test|split test|experimentation|experiment design|controlled experiment|causal inference|multivariate test', altKeys: [],
    transfer: { statistics: 0.35, R: 0.2, Python: 0.15, KPIs: 0.15 }, prereqs: [{ id: 'statistics', level: 1 }],
    summary: 'Designing and analyzing controlled experiments; product, growth and marketing roles ask for it.',
    practice: { env: 'No platform needed: a public experiment dataset in Python or R.', url: 'https://www.kaggle.com/datasets/yufengsui/mobile-games-ab-testing' },
    levels: [{ quests: ['q-ab-udacity', 'q-ab-kohavi'] }, { quests: ['q-ab-cookie'] }, { quests: ['q-ab-writeup'] }],
    resume: ['Coursework: A/B Testing (Udacity, by Google): metric design, power, analysis.', 'Projects: analyzed a 90k-player mobile-game A/B test with sample-ratio checks and bootstrap intervals (link).', 'Projects: published experiment analysis with a pre-registered plan (link).'],
    interview: 'Size a sample, pick guardrail metrics, explain p-values and intervals plainly, spot sample-ratio mismatch and peeking, handle a flat result.',
    alsoGood: [{ title: 'Criteo uplift dataset (for a bigger write-up)', url: 'https://ailab.criteo.com/criteo-uplift-prediction-dataset/' }],
  },
  {
    id: 'productanalytics', name: 'Amplitude / Mixpanel / GA4', icon: '📱', branch: 'product', cfgKey: 'Amplitude / Mixpanel', profile: 'tool',
    pattern: '\\bamplitude\\b|\\bmixpanel\\b|\\bpendo\\b|heap analytics|google analytics|\\bga4\\b|adobe analytics|product analytics tools?', altKeys: [],
    transfer: { KPIs: 0.35, dashboards: 0.3, SQL: 0.2 }, prereqs: [],
    summary: 'Event analytics: funnels, retention and user behavior for product, growth and marketing teams.',
    practice: { env: 'GA4 public demo account (view-only); Mixpanel and Amplitude free plans and demo projects.', url: 'https://support.google.com/analytics/answer/6367342' },
    levels: [{ quests: ['q-pa-ga4', ['q-pa-mixpanel', 'q-pa-amp']] }, { quests: ['q-pa-funnel'] }, { quests: [['q-pa-mixcert', 'q-pa-ga4cert']] }],
    resume: ['Coursework: Google Analytics 4 (Skillshop); Mixpanel Fundamentals.', 'Projects: GA4 funnel and drop-off analysis of Google\'s demo store (link).', 'Certifications: Mixpanel Fundamentals or Google Analytics (with date).'],
    interview: 'Define activation, build and read a funnel, retention vs engagement, an event taxonomy, GA4 sampling and attribution.',
    alsoGood: [{ title: 'Amplitude Academy badges', url: 'https://www.amplitude.com/blog/amplitude-academy-badges' }],
  },
  {
    id: 'statistics', name: 'Statistics for analysts', icon: '📐', branch: 'stats', cfgKey: 'statistics', profile: 'method',
    pattern: '\\bstatistic(s|al)\\b|regression|hypothesis test|significance test|confidence interval', altKeys: [],
    // A plain statistics ask is met by her degree (never a gap, in the job score and in Grow); the levels are for going deeper.
    // "Degree in Statistics, CS or a related field" is a degree ask her Data Science degree meets, not a skill gap.
    skip: '\\b(degree|bachelor|master|ba/bs|bs/ms|ms/phd|ph\\.?d|major in|quantitative field|related field)\\b',
    transfer: { R: 0.3, Python: 0.2, 'scikit-learn': 0.15 }, prereqs: [],
    summary: 'Tests, intervals and regression: the reasoning behind experiments, forecasts and any claim with numbers.',
    practice: { env: 'Python (SciPy, statsmodels) or R on this PC with public data.', url: 'https://www.openintro.org/book/os/' },
    levels: [{ quests: ['q-stat-data8'] }, { quests: ['q-stat-refresh', 'q-stat-project'] }, { quests: ['q-stat-report'] }],
    resume: ['Already covered by the B.A. in Data Science.', 'Projects: regression and inference analysis of [dataset] with diagnostics (link).', 'Projects: published statistical report with reproducible code (link).'],
    interview: 'A p-value and an interval without jargon, choosing a test, reading coefficients, assumptions, multiple comparisons.',
    alsoGood: [{ title: 'Khan Academy statistics (topic review)', url: 'https://www.khanacademy.org/math/statistics-probability' }],
  },
  {
    id: 'forecasting', name: 'Forecasting and ML basics', icon: '🔮', branch: 'stats', cfgKey: 'forecasting / ML modeling', profile: 'method',
    pattern: 'forecast|machine learning|predictive model|time[- ]series', altKeys: [],
    transfer: { 'scikit-learn': 0.35, Python: 0.3, R: 0.25, statistics: 0.2 }, prereqs: [{ id: 'statistics', level: 1 }],
    summary: 'Predicting demand, revenue or churn with honest error bars.',
    practice: { env: 'Python (scikit-learn, statsmodels) or R (fable) on this PC, or Kaggle notebooks.', url: 'https://www.kaggle.com/learn' },
    levels: [{ quests: [['q-fc-kaggle', 'q-fc-fpp3']] }, { quests: ['q-fc-project'] }, { quests: ['q-fc-publish'] }],
    resume: ['Coursework: Kaggle Learn Time Series and Machine Learning (or Forecasting: Principles and Practice).', 'Projects: retail demand forecast vs a seasonal-naive baseline (link).', 'Projects: published forecasting study with rolling-origin evaluation (link).'],
    interview: 'Time-series train/test splits, leakage, MAE vs MAPE, seasonality and promotions, when a baseline is enough.',
    alsoGood: [{ title: 'scikit-learn tutorials', url: 'https://scikit-learn.org/stable/' }],
  },
  {
    id: 'crm', name: 'Salesforce / HubSpot', icon: '🤝', branch: 'biz', cfgKey: 'Salesforce', profile: 'platform',
    pattern: '\\bsalesforce\\b|\\bsfdc\\b|\\bhubspot\\b|\\bmarketo\\b', altKeys: [],
    transfer: { dashboards: 0.25, Excel: 0.2, stakeholders: 0.15 }, prereqs: [],
    summary: 'The main CRMs; sales, marketing and revenue-operations analysts report out of them.',
    practice: { env: 'Free Salesforce Developer Edition org and Trailhead playgrounds; HubSpot free CRM.', url: 'https://trailhead.salesforce.com/' },
    levels: [{ quests: ['q-crm-trail'] }, { quests: ['q-crm-project'] }, { quests: ['q-crm-admin'] }],
    resume: ['Coursework: Salesforce Trailhead reports and dashboards.', 'Projects: sales pipeline dashboards in Salesforce and Tableau (link).', 'Salesforce Certified Administrator (only once passed).'],
    interview: 'Objects, fields and opportunity stages; critique a pipeline report; duplicates and missing close dates; win rate.',
    alsoGood: [{ title: 'HubSpot Academy free certifications (Reporting, RevOps)', url: 'https://academy.hubspot.com/certification' }],
  },
  {
    id: 'aws', name: 'AWS for analysts', icon: '🟧', branch: 'cloud', cfgKey: 'AWS', profile: 'platform',
    pattern: '\\baws\\b|amazon web services|\\bathena\\b|\\bquicksight\\b', altKeys: ['BigQuery'],
    transfer: { BigQuery: 0.3, SQL: 0.2, Python: 0.15 }, prereqs: [],
    summary: 'The most common cloud under data stacks (S3, Athena, Redshift, Glue, QuickSight).',
    practice: { env: 'AWS Free plan: up to $200 in credits for 6 months; tear things down after.', url: 'https://aws.amazon.com/free/' },
    levels: [{ quests: ['q-aws-cpe'] }, { quests: ['q-aws-project'] }, { quests: ['q-aws-clf'] }],
    resume: ['Coursework: AWS Cloud Practitioner Essentials.', 'Projects: S3, Athena and QuickSight pipeline on public data (link).', 'AWS Certified Cloud Practitioner (only once passed).'],
    interview: 'Which services store, query and show data; cost control; IAM basics. Analysts are rarely tested deeply.',
    alsoGood: [{ title: 'AWS Certified Data Engineer Associate ($150)', url: 'https://aws.amazon.com/certification/certified-data-engineer-associate/' }],
  },
  {
    id: 'azure', name: 'Azure / Microsoft Fabric', icon: '🔷', branch: 'cloud', profile: 'platform',
    pattern: '\\bazure\\b|microsoft fabric|\\bsynapse\\b|\\bpl-300\\b|\\bdp-600\\b', altKeys: ['BigQuery'],
    transfer: { 'Power BI': 0.45, 'Power Query': 0.25, SQL: 0.2 }, prereqs: [],
    summary: 'The Microsoft data stack in enterprise analyst jobs; PL-300 is the Power BI credential postings name.',
    practice: { env: 'Power BI Desktop (free) and a 60-day Fabric trial.', url: 'https://learn.microsoft.com/en-us/fabric/fundamentals/fabric-trial' },
    levels: [{ quests: ['q-az-learn'] }, { quests: ['q-az-project'] }, { quests: [['q-az-pl300', 'q-az-dp900']] }],
    resume: ['Coursework: Microsoft Learn PL-300 learning paths.', 'Projects: Power BI star-schema report with DAX on a Fabric lakehouse (link).', 'Microsoft Certified: Power BI Data Analyst Associate (PL-300) or Azure Data Fundamentals (only once passed).'],
    interview: 'Star schema, relationships and filter context, CALCULATE and time intelligence, import vs DirectQuery, row-level security.',
    alsoGood: [{ title: 'Fabric Analyst in a Day (free workshop)', url: 'https://aka.ms/LearnFAIAD' }],
  },
  {
    id: 'genai', name: 'AI and LLMs for analysis', icon: '✨', branch: 'habits', profile: 'craft',
    pattern: '\\bllms?\\b|generative ai|\\bgen ?ai\\b|large language model|prompt engineering|\\bchatgpt\\b|\\bai tools\\b', altKeys: [],
    transfer: { Python: 0.35 }, prereqs: [],
    summary: 'Using LLMs to classify, summarize and extract from text, and measuring whether they got it right.',
    practice: { env: 'A Python notebook calling an LLM API (key created by Alex), on public text only.', url: 'https://www.consumerfinance.gov/data-research/consumer-complaints/' },
    levels: [{ quests: [['q-ai-google', 'q-ai-everyone']] }, { quests: ['q-ai-project'] }, { quests: ['q-ai-publish'] }],
    resume: ['Coursework: Introduction to Generative AI (Google) or Generative AI for Everyone.', 'Projects: LLM classification of public consumer complaints, evaluated against a labeled sample (link).', 'Projects: published LLM evaluation with error analysis (link).'],
    interview: 'How you would use an LLM on messy text, how you measure it, hallucination and privacy risks, cost per row.',
    alsoGood: [],
  },
  {
    id: 'sas', name: 'SAS / SPSS / Stata', icon: '🏛️', branch: 'stats', cfgKey: 'SAS / SPSS / Stata', profile: 'tool',
    pattern: '\\bsas\\b|\\bspss\\b|\\bstata\\b', altKeys: ['Python', 'R'],
    transfer: { R: 0.35, Python: 0.25, SQL: 0.2 }, prereqs: [],
    summary: 'Older statistics packages still named in healthcare, pharma, insurance, government and research roles.',
    practice: { env: 'Free SAS courses; free SAS software access for non-students is not confirmed.', url: 'https://www.sas.com/en_us/learn.html' },
    levels: [{ quests: ['q-sas-p1'] }, { quests: ['q-sas-project'] }, { quests: ['q-sas-base'] }],
    resume: ['Coursework: SAS Programming 1 (SAS).', 'Projects: SAS reproduction of a Python analysis on public health data (link).', 'SAS Certified Specialist: Base Programming (only once passed).'],
    interview: 'A small DATA step or PROC SQL task, merges and BY-group processing.',
    alsoGood: [],
  },
];
