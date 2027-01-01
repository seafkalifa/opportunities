# البند ٥ — الزاحف

    node crawl.mjs --feed path/to/feed.json --out candidates.json

- `sources.json` — المصادر، وكل واحد ليه سبب مكتوب لو متوقف.
- `crawl.mjs` — بيجيب، بيفلتر، بيشيل المكرر، وبيكتب المرشحين.
- `BRIEF-5-crawler.md` — مين اتزحف فعلاً ومين لأ، وليه.

مابينشرش في `feed.json` لوحده. بيقترح وبس.

## تحديث «آخر تحقق» (stamp-checked.mjs)

    node crawl.mjs --feed ../feed.json --out candidates.json --seen-out seen.json
    node stamp-checked.mjs --feed ../feed.json --seen seen.json --in-place

- بيحط `checked = النهاردة` **بس** للبنود اللي ظهرت في مصدرها في نفس التشغيل.
- اللي متضاف بالإيد مايتلمسش: الرابط بيرد 200 مش دليل إن الفرصة لسه مفتوحة.
- بيقارن الـfeed قبل وبعد، ويقف لو اتغيّر أي حقل غير `checked`/`checked_at`.
- بيكتب `verify-list.md` بالبنود اللي لسه محتاجة عين بشر، الأقدم أولًا.
- محتاج `permissions: contents: write` في الوركفلو + خطوة commit، وده قرار صاحب الريبو.

جرّبته على الـfeed الحقيقي: بند واحد (إيفنت OWASP) اتأكد من مصدره واتحط، ٦١ بند ماتلمسوش، و٩ في قائمة المراجعة.
