# مَكتوب | رسائل وأمنيات · Maktoub | Letters & Wishes

جدار رسائل وأمنيات سريع، عربي أولاً مع دعم إنجليزي، يعمل على Cloudflare Workers و Durable Objects. يكتب الزائر بلا حساب وبلا بريد، ويستطيع الرد والحذف من جهازه عبر رمز حذف يُحفظ محلياً.

A fast bilingual wishes wall on Cloudflare Workers. Visitors post anonymously or with a name, react with آمين, reply, bookmark, share a permalink, and download a story-ready card.

## المزايا · Features

- نشر مجهول أو بالاسم، مع تصنيف ولون للبطاقة، واسم مستلم اختياري ويوزر
- بحث بالاسم أو اليوزر، وعدّاد حي، وتصنيف وترتيب ومحفوظات
- رسائلي، المسودّات، الأرشيف الخاص، المحظورون، والحذف بالرمز
- ردود علنية وخاصة برمز، تلميح هوية، وسؤال «هل الرسالة لي؟»
- الترند، بطاقات VIP بالقسيمة، إبلاغ وحظر، وصفحات الخصوصية والدعم
- أمنية عشوائية، رابط دائم `/?wish=<id>`، وحفظ البطاقة كصورة
- تذييل المطوّر **ابو قحط** مع الصورة وزر المتابعة، ونافذة دعم بروابط دفع اختيارية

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

الـ Worker المنشور اسمه `saha-arcade`. الترحيلات `v1` و `v2` تبقيان كما هما (`GameRoom`, `Matchmaker`, `AccountHub`). الإصدار الثالث يضيف `WishWall` عبر الترحيل `v3` فقط.

```bash
npx wrangler login
npm run deploy
```

### روابط الدفع · Donation / payment links

لا تجمع أرقام بطاقات. اضبط الروابط الرسمية حتى تذهب الأموال مباشرة إلى المطوّر:

```bash
npx wrangler secret put STRIPE_PAYMENT_LINK
npx wrangler secret put PAYPAL_ME_URL
npx wrangler secret put MOYASAR_PAYMENT_URL
npx wrangler secret put BUYMEACOFFEE_URL
npx wrangler secret put STC_PAY_INFO
```

الواجهة تقرأ الروابط الآمنة فقط عبر `/api/config`. إذا لم يُضبط أي رابط، تظهر رسالة تفعيل مع رابط حساب المطوّر على إكس: [https://x.com/plhkla?s=11](https://x.com/plhkla?s=11).

## البنية · Architecture

- `src/client` — الواجهة الثنائية اللغة
- `src/shared` — التحقق المشترك للرسائل والردود
- `src/worker` — التوجيه و`WishWall` وتصدير صفوف Durable Objects السابقة
- `wrangler.jsonc` — الأصول، Durable Objects، وترحيلات SQLite `v1` + `v2` + `v3`
