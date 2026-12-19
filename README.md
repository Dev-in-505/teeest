# مَكتوب | رسائل وأمنيات · Maktoub | Letters & Wishes

جدار رسائل وأمنيات سريع، عربي أولاً مع دعم إنجليزي، يعمل على Cloudflare Workers و Durable Objects. يكتب الزائر بلا حساب وبلا بريد، ويستطيع الرد والحذف من جهازه عبر رمز حذف يُحفظ محلياً.

A fast bilingual wishes wall on Cloudflare Workers. Visitors post anonymously or with a name, react with آمين, reply, bookmark, share a permalink, and download a story-ready card.

## المزايا · Features

- نشر مجهول أو بالاسم، مع تصنيف ولون للبطاقة، واسم مستلم اختياري ويوزر
- بحث بالاسم أو اليوزر، وعدّاد حي، وتصنيف وترتيب ومحفوظات
- رسائلي، المسودّات، الأرشيف الخاص، المحظورون، والحذف بالرمز
- ردود علنية وخاصة برمز، تلميح هوية، وسؤال «هل الرسالة لي؟»
- الترند، بطاقات VIP بالقسيمة، إبلاغ وحظر، وصفحات الخصوصية والدعم
- متجر المزايا الرقمية عبر منصة رمز (`rmz.gg`): تثبيت، بطاقة ملكية، VIP، وختم شمعي
- تفعيل رمز الشراء `MKT-…` من `/store` أو من قائمة الرسالة، مع ويب هوك رمز وتوليد الأكواد من `/admin`
- أمنية عشوائية، رابط دائم `/?wish=<id>`، ومشاركة الرسالة كصورة قرطاسية
- رابط بايو شخصي `/write?to=` أو `/write?user=` ليكتب الأصدقاء رسالة مباشرة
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

### متجر رمز · RMZ store

اربط متجر رمز بعد استلام الرابط. الروابط يجب أن تكون `https`:

```bash
npx wrangler secret put STORE_URL
npx wrangler secret put STORE_PIN_URL
npx wrangler secret put STORE_ROYAL_URL
npx wrangler secret put STORE_VIP_URL
npx wrangler secret put STORE_SEAL_URL
npx wrangler secret put STORE_WEBHOOK_SECRET
npx wrangler secret put ADMIN_SECRET
```

`STORE_URL` يكون عادة `https://<store>.rmz.gg`. على الباقة العادية: ولّد الأكواد من `/admin` ثم **نسخ/تحميل أكواد جاهزة لمنصة رمز (TXT)** والصقها في «البطاقات والأكواد». على رمز بلس يمكن توجيه الويب هوك إلى `https://<worker>/api/webhooks/rmz` مع تفعيل التوقيع.

## البنية · Architecture

- `src/client` — الواجهة الثنائية اللغة
- `src/shared` — التحقق المشترك للرسائل والردود
- `src/worker` — التوجيه و`WishWall` وتصدير صفوف Durable Objects السابقة
- `wrangler.jsonc` — الأصول، Durable Objects، وترحيلات SQLite `v1` + `v2` + `v3`
