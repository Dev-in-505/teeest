# ساحة · SAHA

منصة ألعاب جماعية عربية أولاً، تعمل بالكامل على Cloudflare Workers مع Durable Objects. الواجهة واللعب المباشر يُنشران كـ Worker واحد بدون قاعدة بيانات خارجية.

An Arabic-first multiplayer party-games hub that deploys as a single Cloudflare Worker with Static Assets and Durable Objects. No external database is required.

## الألعاب · Games

- **إكس أو اللانهائية** — وضع لانهائي بثلاث قطع، مع وضع كلاسيكي
- **أربعة في صف** — سقوط الأقراص وإبراز خط الفوز
- **حجر ورقة مقص** — أفضل من ٥ مع اختيار سرّي وعدّاد
- **تطابق الذاكرة** — مبارزة أزواج على شبكة ٤×٤
- **النقاط والمربعات** — أغلق المربع والعب مرة ثانية

كل لعبة تدعم: اللعب مع خويك برمز غرفة، خصم عشوائي، وضد البوت.

Each game supports a private friend room, random matchmaking, and instant bot play.

## مزايا إضافية · Extra features

- أسماء مستعارة وصور رمزية
- سلسلة انتصارات وإحصائيات محلية
- احتفال كونفيتي عند الفوز
- تفاعلات إيموجي وعبارات عربية/إنجليزية
- واجهة عربية RTL مع تبديل English
- أصوات مولّدة عبر Web Audio مع زر كتم

## التشغيل محلياً · Run locally

```bash
npm install
npm run dev
```

ثم افتح [http://127.0.0.1:8787](http://127.0.0.1:8787).

`npm run dev` يبني الواجهة ثم يشغّل `wrangler dev` محلياً مع Durable Objects.

## الفحص · Checks

```bash
npm run typecheck
npm test
npm run build
```

## النشر على Cloudflare · Deploy

### من الجهاز

```bash
npx wrangler login
npm run deploy
```

أو:

```bash
npm run build
npx wrangler deploy
```

### من GitHub عبر لوحة Cloudflare

1. ارفع المشروع إلى GitHub.
2. في Cloudflare Dashboard افتح **Workers & Pages**.
3. اختر **Create** ثم اربط المستودع.
4. إعدادات البناء:
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
   - **Root directory:** `/`
5. بعد أول نشر ستحصل على رابط `*.workers.dev`.

الـ Worker يخدم الملفات الثابتة من `dist/` ويحوّل `/api/*` و `/ws/*` إلى منطق الغرف والمطابقة. Durable Objects تحفظ حالة الغرف وطوابير الخصم العشوائي.

## البنية · Architecture

- `src/client` — الواجهة
- `src/shared` — منطق الألعاب المشترك بين المتصفح والـ Worker
- `src/worker` — نقطة الدخول، غرف اللعب، والمطابقة
- `wrangler.jsonc` — ربط الأصول و Durable Objects والترحيلات

رموز الغرف من ٦ خانات، ورابط الدعوة يكون بالشكل `/?room=CODE`.
