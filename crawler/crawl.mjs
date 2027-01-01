#!/usr/bin/env node
/**
 * زاحف «فرص» — بيجيب فرص من مصادر بتتكلم JSON/ICS، ويحطها في ملف مراجعة.
 *
 * مبدأ التصميم: **ماينشرش لوحده.** بيقترح، وإنت (أو الوكيل) بتراجع وتضيف
 * في feed.json. السبب: الحقول اللي بتفرق (نوع الفرصة، الموعد النهائي، المستوى)
 * محتاجة قراءة بشرية؛ الزاحف بيعرف يلاقي الفرصة ويجيب عنوانها ورابطها وتاريخها،
 * ومش بيعرف لو الموعد اتغير ولا لأ.
 *
 * التشغيل:
 *   node crawl.mjs --feed ../../feed.json --out candidates.json
 */
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const argOf = (name, def) => {
  const i = args.indexOf("--" + name);
  return i >= 0 ? args[i + 1] : def;
};
const FEED = argOf("feed", "feed.json");
const OUT = argOf("out", "candidates.json");
const SEEN_OUT = argOf("seen-out", "");   // كل اللي رجع من المصادر، مش الجديد بس
const SOURCES = JSON.parse(fs.readFileSync(new URL("./sources.json", import.meta.url), "utf8"));

const UA = "foras-crawler/1.0 (+https://seafkalifa.github.io/foras/)";

// وظايف بره مصر مش مفيدة له. الفلتر ده بيمنع الزاحف يقترح شغل في ميتشيغان
// لمجرد إن الشركة عندها مكتب في القاهرة.
const EGYPT = /egypt|مصر|cairo|القاهرة|giza|الجيزة|alexandria|الإسكندرية|smart village|6th of october|أكتوبر/i;

async function getText(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { "User-Agent": UA, ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

// ---------- Meetup ICS: إيفنتات، كل حاجة معروفة من الملف نفسه ----------
function parseIcs(text, src) {
  const out = [];
  // بنفك سطور ICS المطوية (بتبدأ بمسافة)
  const unfolded = text.replace(/\r?\n[ \t]/g, "");
  for (const block of unfolded.split("BEGIN:VEVENT").slice(1)) {
    const field = (name) => {
      const m = block.match(new RegExp(`^${name}[^:]*:(.*)$`, "m"));
      return m ? m[1].trim() : "";
    };
    const dt = field("DTSTART");
    const date = dt.length >= 8 ? `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}` : "";
    const title = field("SUMMARY").replace(/\\,/g, ",").replace(/\\n/g, " ").trim();
    const url = field("URL") || field("DESCRIPTION").match(/https?:\/\/\S+/)?.[0] || "";
    const location = field("LOCATION").replace(/\\,/g, ",").trim();
    if (!title || !date) continue;
    out.push({
      kind: "event",
      title,
      date,
      city: /online|أونلاين|عن بعد/i.test(location) ? "أونلاين" : (location || src.city || ""),
      url,
      remote: /online|أونلاين|عن بعد/i.test(location),
      tracks: src.tracks || [],
      costKind: "free",
      costLabel: "مجاني",
      source: src.id,
      sourceUrl: src.url,
    });
  }
  return out;
}

// ---------- Workday: وظايف شركة معينة في مصر ----------
async function parseWorkday(src) {
  const url = `https://${src.tenant}.wd3.myworkdayjobs.com/wday/cxs/${src.tenant}/${src.site}/jobs`;
  const body = JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: src.search || "Egypt" });
  const text = await getText(url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body });
  const data = JSON.parse(text);
  const keywords = (src.keywords || []).map((k) => k.toLowerCase());
  const out = [];
  for (const job of data.jobPostings || []) {
    const title = String(job.title || "").trim();
    if (!title) continue;
    if (!EGYPT.test(job.locationsText || "")) continue;
    const lower = title.toLowerCase();
    // فلتر الكلمات: بنسيب اللي ليها علاقة، ومش بنجيب أي وظيفة في الشركة.
    if (keywords.length && !keywords.some((k) => lower.includes(k))) continue;
    let level = "";
    for (const [k, v] of Object.entries(src.levelByKeyword || {})) {
      if (lower.includes(k)) { level = v; break; }
    }
    out.push({
      kind: "وظيفة",
      title,
      where: job.locationsText || "",
      url: `https://${src.tenant}.wd3.myworkdayjobs.com/en-US/${src.site}${job.externalPath || ""}`,
      level,
      deadline: "مفتوح",
      tracks: src.tracks || [],
      remote: /remote/i.test(job.locationsText || ""),
      posted: job.postedOn || "",
      source: src.id,
      sourceUrl: url,
    });
  }
  return out;
}

// ---------- Greenhouse / Lever: نفس الفكرة، شكل تاني ----------
async function parseGreenhouse(src) {
  const data = JSON.parse(await getText(`https://boards-api.greenhouse.io/v1/boards/${src.board}/jobs?content=false`));
  return (data.jobs || []).filter((j) => EGYPT.test(j.location?.name || "")).map((j) => ({
    kind: "وظيفة",
    title: j.title,
    where: j.location?.name || "",
    url: j.absolute_url,
    deadline: "مفتوح",
    tracks: src.tracks || [],
    source: src.id,
    sourceUrl: `https://boards-api.greenhouse.io/v1/boards/${src.board}/jobs`,
  }));
}

async function parseLever(src) {
  const data = JSON.parse(await getText(`https://api.lever.co/v0/postings/${src.company}?mode=json`));
  return (data || []).filter((j) => EGYPT.test(j.categories?.location || "")).map((j) => ({
    kind: "وظيفة",
    title: j.text,
    where: j.categories?.location || "",
    url: j.hostedUrl,
    deadline: "مفتوح",
    tracks: src.tracks || [],
    source: src.id,
    sourceUrl: `https://api.lever.co/v0/postings/${src.company}`,
  }));
}

// ---------- المطابقة مع اللي موجود ----------
const norm = (s) => String(s || "").toLowerCase().replace(/[\s\u0640\-_/.,،()]+/g, " ").trim();
const urlKey = (u) => String(u || "").toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "").split("?")[0];

function existingKeys(feed) {
  const urls = new Set();
  const titles = new Set();
  for (const x of [...(feed.items || []), ...(feed.events || [])]) {
    if (x.url) urls.add(urlKey(x.url));
    titles.add(norm(x.title));
  }
  return { urls, titles };
}

const feed = fs.existsSync(FEED) ? JSON.parse(fs.readFileSync(FEED, "utf8")) : { items: [], events: [] };
const known = existingKeys(feed);
const candidates = [];
const seen = [];
const report = [];

for (const src of SOURCES.sources || []) {
  if (src.enabled === false) { report.push(`⏭️  ${src.id}: متوقف (${src.why || "مش مفعّل"})`); continue; }
  let found = [];
  try {
    if (src.type === "meetup-ics") found = parseIcs(await getText(src.url), src);
    else if (src.type === "workday") found = await parseWorkday(src);
    else if (src.type === "greenhouse") found = await parseGreenhouse(src);
    else if (src.type === "lever") found = await parseLever(src);
    else { report.push(`⏭️  ${src.id}: نوع مش معروف ${src.type}`); continue; }
  } catch (e) {
    report.push(`❌ ${src.id}: ${e.message}`);
    continue;
  }
  seen.push(...found);
  let fresh = 0;
  for (const c of found) {
    if (c.url && known.urls.has(urlKey(c.url))) continue;
    if (known.titles.has(norm(c.title))) continue;
    candidates.push({ ...c, foundAt: new Date().toISOString() });
    known.urls.add(urlKey(c.url));
    known.titles.add(norm(c.title));
    fresh++;
  }
  report.push(`✅ ${src.id}: ${found.length} نتيجة من المصدر، ${fresh} جديدة`);
}

fs.writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), count: candidates.length, candidates }, null, 1) + "\n");
if (SEEN_OUT) {
  fs.writeFileSync(SEEN_OUT, JSON.stringify({ generatedAt: new Date().toISOString(), count: seen.length, seen }, null, 1) + "\n");
}
console.log(report.join("\n"));
console.log(`\n${candidates.length} مرشّح جداد في ${OUT} — محتاجين مراجعة قبل ما يدخلوا feed.json`);
process.exit(report.some((r) => r.startsWith("❌")) ? 1 : 0);
