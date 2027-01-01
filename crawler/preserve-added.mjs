#!/usr/bin/env node
/**
 * بيحرس حقل `added`: التاريخ اللي الفرصة دخلت بيه الفيد أول مرة، ومايتغيرش أبدًا.
 *
 *   node crawler/preserve-added.mjs            # يتأكد بس (يفشل لو فيه تغيير)
 *   node crawler/preserve-added.mjs --fix      # يرجّع القيم القديمة ويختم الجديد
 *
 * المقارنة بالـid لو موجود، وإلا بالـurl. المصدر هو نفس الملف المنشور، فمفيش
 * نسخة تانية من الحقيقة.
 */
import fs from "node:fs";

const PUBLISHED = "https://seafkalifa.github.io/opportunities/feed.json";
const LOCAL = "feed.json";
const args = process.argv.slice(2);
const FIX = args.includes("--fix");
const TODAY = new Date().toISOString().slice(0, 10);

const local = JSON.parse(fs.readFileSync(LOCAL, "utf8"));
let remote = null;
try {
  const r = await fetch(PUBLISHED, { cache: "no-store" });
  if (r.ok) remote = await r.json();
} catch (e) {
  console.error("مش قادر أجيب الفيد المنشور:", e.message);
  process.exit(2);
}
if (!remote) { console.error("الفيد المنشور مش موجود"); process.exit(2); }

const key = (x) => x.id || x.url;
const before = new Map((remote.items || []).map((x) => [key(x), x]));

const changed = [];
const stamped = [];
for (const item of local.items || []) {
  const old = before.get(key(item));
  if (!item.added) {
    item.added = old && old.added ? old.added : TODAY;
    stamped.push(key(item));
  } else if (old && old.added && old.added !== item.added) {
    changed.push({ key: key(item), was: old.added, now: item.added });
  }
}

if (changed.length) {
  console.log(`اتغيّر ${changed.length} تاريخ added:`);
  for (const c of changed.slice(0, 20)) console.log(`  ${c.key}: ${c.was} → ${c.now}`);
  if (FIX) {
    for (const item of local.items) {
      const old = before.get(key(item));
      if (old && old.added) item.added = old.added;
    }
    fs.writeFileSync(LOCAL, JSON.stringify(local, null, 2) + "\n");
    console.log("اتصلّح: القيم القديمة رجعت زي ما هي.");
    process.exit(0);
  }
  process.exit(1);
}

if (stamped.length && FIX) {
  fs.writeFileSync(LOCAL, JSON.stringify(local, null, 2) + "\n");
}
console.log(`تمام: مفيش تاريخ اتغيّر${stamped.length ? `، و${stamped.length} مدخل جديد اتختم بـ${TODAY}` : ""}.`);
