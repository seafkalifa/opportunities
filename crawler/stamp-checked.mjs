#!/usr/bin/env node
/**
 * بيمشي على الـfeed ويحط «آخر تحقق» = النهاردة، **بس** للبنود اللي الزاحف
 * شافها بنفسه في مصدرها في نفس التشغيل.
 *
 * المبدأ: الحقل معناه «اتأكدنا». الزاحف بيعرف يتأكد من بند واحد بس لما يكون
 * هو اللي جايب البند من المصدر (Meetup، Workday…). البند اللي متضاف بالإيد
 * مايتأكدش من إن الرابط بيرد 200 — صفحة شغل بتفتح عادي وبتقول «اتقفلت».
 * فاللي مش متأكد منه بيفضل زي ما هو، وبيطلع في قائمة للمراجعة.
 *
 *   node stamp-checked.mjs --feed ../feed.json --seen seen.json --in-place
 *
 * الحماية: بيقارن قبل/بعد وبيقف لو اتغيّر أي حقل غير checked/checked_at.
 */
import fs from "node:fs";

const args = process.argv.slice(2);
const argOf = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] : d; };
const FEED = argOf("feed", "feed.json");
const SEEN = argOf("seen", "seen.json");
const IN_PLACE = args.includes("--in-place");
// سقف أمان: لو تشغيل واحد هيختم أكتر من كده، معناه حاجة غلط (مصدر رجّع
// الـfeed كله، أو مطابقة الروابط بقت واسعة) — بنقف بدل ما نختم الـfeed كله.
const MAX_STAMP = Number(argOf("max-stamp", process.env.MAX_STAMP || 15));
const TODAY = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });

const norm = (u) => String(u || "").toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "").split("?")[0];

const feed = JSON.parse(fs.readFileSync(FEED, "utf8"));
const seen = JSON.parse(fs.readFileSync(SEEN, "utf8"));
const seenUrls = new Set((seen.seen || []).map((x) => norm(x.url)).filter(Boolean));

let stamped = 0;
const touched = [];
for (const x of [...(feed.items || []), ...(feed.events || [])]) {
  if (x.checked === TODAY) continue;
  if (!x.url || !seenUrls.has(norm(x.url))) continue;
  x.checked = TODAY;
  stamped++;
  touched.push(x.title);
}
if (stamped > MAX_STAMP) {
  console.error(`❌ كان هيختم ${stamped} بند في تشغيل واحد (الحد ${MAX_STAMP}). وقفت، ومفيش أي كتابة.`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      `## ❌ الزاحف وقف\nكان هيحط «آخر تحقق» على ${stamped} بند في مرة واحدة (الحد ${MAX_STAMP}). مفيش commit.\nراجع seen.json: غالبًا مصدر رجّع حاجة مش متوقعة.\n`);
  }
  console.log("STAMPED=0\nABORT=1");
  process.exit(2);
}
feed.checked_at = TODAY;

// حماية: مفيش حقل تاني اتغيّر
const before = JSON.parse(fs.readFileSync(FEED, "utf8"));
const keysOf = (o) => Object.keys(o).sort().join(",");
const strip = (o) => JSON.stringify(o, (k, v) => (k === "checked" || k === "checked_at" ? undefined : v));
if (keysOf(before) !== keysOf(feed) || strip(before) !== strip(feed)) {
  console.error("❌ اتغيّر حقل غير checked — وقفت.");
  console.log("STAMPED=0\nABORT=1");
  process.exit(1);
}

const out = IN_PLACE ? FEED : FEED.replace(/\.json$/, "") + ".stamped.json";
fs.writeFileSync(out, JSON.stringify(feed, null, 1) + "\n");

// اللي لسه محتاج عين بشر
const stale = [...(feed.items || []), ...(feed.events || [])]
  .filter((x) => !x.checked || x.checked < TODAY)
  .sort((a, b) => String(a.checked).localeCompare(String(b.checked)));
const lines = ["# محتاج تأكيد بإيد", ""];
for (const x of stale.slice(0, 40)) {
  lines.push(`- [ ] \`${x.checked || "—"}\` ${x.title} — ${x.url}`);
}
fs.writeFileSync("verify-list.md", lines.join("\n") + "\n");
// نسخة للماكينة كمان، والملخص على صفحة الـrun عشان القايمة ما تضيعش في artifact.
fs.writeFileSync("verify-list.json", JSON.stringify({
  generatedAt: new Date().toISOString(),
  checkedToday: TODAY,
  needsHuman: stale.length,
  entries: stale.map((x) => ({ title: x.title, url: x.url, checked: x.checked || "", kind: x.kind || "إيفنت" })),
}, null, 1) + "\n");
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `## آخر تحقق: ${stamped} بند اتأكد من مصدره\n\n` +
    `**${stale.length} بند لسه محتاج تأكيد بشري** (الأقدم أولًا):\n\n` +
    lines.slice(2).join("\n") + "\n");
}

console.log(`${out}: ${stamped} بند اتأكد من مصدره النهاردة`);
if (touched.length) console.log(touched.map((t) => "  ✓ " + t).join("\n"));
console.log(`${stale.length} بند لسه محتاج تأكيد بشري — شوف verify-list.md`);
console.log(`STAMPED=${stamped}`);
console.log("ABORT=0");
