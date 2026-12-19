# ساحة · SAHA v2

منصة ألعاب جماعية رسمية، عربية أولاً مع دعم إنجليزي كامل، تعمل على Cloudflare Workers و Durable Objects. الإصدار الثاني يضيف الحسابات، الأصدقاء، لوحة الصدارة، التحديات اليومية، ودعم المطوّر.

Official bilingual party-games platform on Cloudflare Workers. v2 adds accounts, Player IDs, friends and invites, cloud progress, a global leaderboard, daily quests, achievements, soundtrack controls, and a support page.

## الألعاب · Games

- **إكس أو اللانهائية** — وضع لانهائي بثلاث قطع، مع وضع كلاسيكي
- **أربعة في صف** — سقوط الأقراص وإبراز خط الفوز
- **حجر ورقة مقص** — أفضل من ٥ مع اختيار سرّي وعدّاد
- **تطابق الذاكرة** — مبارزة أزواج على شبكة ٤×٤
- **النقاط والمربعات** — أغلق المربع والعب مرة ثانية

كل لعبة تدعم: اللعب كضيف فوراً، غرفة خاصة، خصم عشوائي، ضد البوت، ودعوة صديق مسجّل.

## مزايا الإصدار الثاني · v2 features

- واجهة رسمية داكنة بلمسات زمردية وذهبية، مع Cairo للعربية و Inter/Outfit للإنجليزية
- حسابات حقيقية: تسجيل / دخول / خروج، معرّف لاعب مثل `SAHA-4829`، وتقدم محفوظ على السيرفر
- أصدقاء، طلبات، حالة الاتصال، ودعوة للعب داخل التطبيق
- لوحة صدارة حسب الخبرة أو الفوز أو السلسلة
- تحديات يومية وشارات إنجاز
- موسيقى خلفية ومؤثرات عبر Web Audio مع زرّين مستقلين
- تذييل رسمي للمطوّر **ابو قحط** وزر متابعة على إكس
- صفحة **دعم المطور** بروابط دفع حقيقية عند ضبط المتغيرات، بدون جمع أرقام البطاقات

## التشغيل محلياً · Run locally

```bash
npm install
npm run dev
```

ثم افتح [http://127.0.0.1:8787](http://127.0.0.1:8787).

## الفحص · Checks

```bash
npm run typecheck
npm test
npm run build
npx wrangler deploy --dry-run
```

## النشر على Cloudflare · Deploy

الـ Worker المنشور اسمه `saha-arcade`. الترحيل `v1` يبقى كما هو (`GameRoom`, `Matchmaker`). الإصدار الثاني يضيف `AccountHub` عبر الترحيل `v2` فقط، حتى يتم تحديث الـ Worker الحي بدون أخطاء ترحيل.

```bash
npx wrangler login
npm run deploy
```

أو من لوحة Cloudflare: **Build command** `npm run build` و **Deploy command** `npx wrangler deploy`.

### أسرار الجلسة · Session secret

الحسابات تعمل مباشرة حتى قبل ضبط سر يدوي، لأن `AccountHub` يولّد سراً عشوائياً ويحفظه في SQLite. للإنتاج يُفضّل:

```bash
npx wrangler secret put SESSION_SECRET
```

### روابط الدفع · Donation / payment links

لا تجمع أرقام بطاقات داخل ساحة. اضبط روابط الدفع الرسمية حتى تذهب الأموال مباشرة إلى المطوّر:

```bash
npx wrangler secret put STRIPE_PAYMENT_LINK
npx wrangler secret put PAYPAL_ME_URL
npx wrangler secret put MOYASAR_PAYMENT_URL
npx wrangler secret put BUYMEACOFFEE_URL
npx wrangler secret put STC_PAY_INFO
```

يمكن أيضاً وضع القيم غير السرية في `vars` داخل `wrangler.jsonc` أو في لوحة Cloudflare. الواجهة تقرأ الروابط الآمنة فقط عبر `/api/config`. إذا لم يُضبط أي رابط، تظهر رسالة تفعيل قريب مع رابط حساب المطوّر على إكس: [https://x.com/plhkla?s=11](https://x.com/plhkla?s=11).

أمثلة قيم:

- `STRIPE_PAYMENT_LINK=https://buy.stripe.com/...`
- `PAYPAL_ME_URL=https://paypal.me/...`
- `MOYASAR_PAYMENT_URL=https://...` صفحة دفع ميسر التي تدعم مدى / Apple Pay / Visa / Mastercard
- `BUYMEACOFFEE_URL=https://www.buymeacoffee.com/...`
- `STC_PAY_INFO` رقم أو معرّف STC Pay الظاهر للاعبين

## البنية · Architecture

- `src/client` — الواجهة الثنائية اللغة
- `src/shared` — منطق الألعاب والتحقق المشترك
- `src/worker` — التوجيه، الغرف، المطابقة، و`AccountHub`
- `wrangler.jsonc` — الأصول، Durable Objects، وترحيلات SQLite `v1` + `v2`

كلمات المرور تُجزأ بـ PBKDF2-SHA256 مع ملح عشوائي. الجلسات كوكيز `HttpOnly` موقّعة بـ HMAC-SHA256.
