# راهنمای لانچ سایت رستوران (فقط Cloudflare: Workers + D1)

این نسخه‌ی تبدیل‌شده‌ی همان بسته است: **Supabase کامل حذف شده.** دیتابیس روی **Cloudflare D1** است و کل بک‌اند (منو، سفارش، ورود مدیر/آشپز، پرداخت) داخل یک Worker (`public/_worker.js`). ظاهر و صفحه‌ها همان قبلی‌اند.

| فایل/پوشه | کار |
|---|---|
| `public/` | خود سایت: مشتری (`/`)، آشپزخانه (`/kitchen/`)، مدیر (`/admin/`) + بک‌اند (`_worker.js`) |
| `schema.sql` | ساخت جدول‌های دیتابیس D1 |
| `seed.sql` | منوی نمونه و ۶ میز (اختیاری) |
| `wrangler.jsonc` | تنظیم دیپلوی |
| `iran-relay/` | رله‌ی اختیاری برای زرین‌پال (بخش ۷) |
| `tests/api_test.mjs` | تست خودکار API (برای دیپلوی لازم نیست) |

**جریان کار:** مشتری QR میز را اسکن می‌کند ← منو ← سفارش (قیمت از دیتابیس) ← درگاه ← سرور خودش پرداخت را تأیید می‌کند ← سفارش به آشپزخانه می‌رسد.

---

## ۰. پیش‌نیازها

- حساب رایگان [Cloudflare](https://dash.cloudflare.com).
- **دامنه‌ی اختصاصی روی Cloudflare** (مثلاً `menu.example.com`). آدرس `*.workers.dev` در ایران قابل‌اتکا نیست.
- Node.js نسخه‌ی ۲۰ یا بالاتر.

## ۱. نصب و ورود

داخل همین پوشه:

```bash
npm install
npx wrangler login
```

## ۲. ساخت دیتابیس D1

```bash
npx wrangler d1 create restaurant-db
```

خروجی یک `database_id` می‌دهد. آن را در `wrangler.jsonc` جای `REPLACE-WITH-ID-FROM-wrangler-d1-create` بگذار. بعد:

```bash
npm run db:init      # ساخت جدول‌ها
npm run db:seed      # (اختیاری) منوی نمونه + میزهای ۱ تا ۶
```

هر دو را می‌شود دوباره اجرا کرد؛ چیزی پاک نمی‌شود.

## ۳. دیپلوی

```bash
npx wrangler deploy
```

بعد رمزهای مدیر و آشپزخانه را بگذار (هر کدام را می‌پرسد):

```bash
npx wrangler secret put ADMIN_PASSWORD      # حداقل ۸ حرف؛ بهتر ۱۴+
npx wrangler secret put KITCHEN_PASSWORD    # باید با رمز مدیر فرق داشته باشد
```

> ورود فقط با رمز است (فیلد ایمیل لازم نیست؛ ایمیل‌های `config.js` دیگر استفاده نمی‌شوند).
> عوض کردن رمز = همان دستور `secret put` دوباره. همه‌ی دستگاه‌هایی که با رمز قبلی وارد شده بودند خودکار خارج می‌شوند.

در داشبورد Cloudflare: **Workers & Pages → restaurant-site → Settings → Domains & Routes → Add → Custom domain** و دامنه‌ی خودت را بده.

## ۴. اولین تست (حالت `mock`)

`PAYMENT_MODE` در `wrangler.jsonc` اول `mock` است: **هر کسی بدون پرداخت سفارش ثبت می‌کند** و بالای صفحه‌ی مشتری نوار قرمز «پرداخت آزمایشی» می‌آید.

1. `https://دامنه-تو/admin/` ← رمز مدیر ← تب «میزها و QR» ← لینک میز ۱ را در تب جدید باز کن.
2. یک غذا سفارش بده ← پرداخت ← رسید می‌آید.
3. `https://دامنه-تو/kitchen/` ← رمز آشپز ← سفارش تا ~۴ ثانیه دیده می‌شود ← «تحویل شد».

QR ها را با هر QR‌ساز از لینک میز بساز و در کارت میز آپلود کن (PNG/JPG/WebP، تا ۱MB). «تعویض کلید» لینک قدیمی میز را همان لحظه باطل می‌کند.

## ۵. فونت

فایل variable وزیرمتن (`woff2`) را از [github.com/rastikerdar/vazirmatn](https://github.com/rastikerdar/vazirmatn) بگیر و با اسم **`Vazirmatn.woff2`** در `public/assets/fonts/` بگذار، بعد دوباره `npx wrangler deploy`. بدون آن سایت با فونت سیستم کار می‌کند.

## ۶. تست روی کامپیوتر خودت (اختیاری)

```bash
npx wrangler d1 execute restaurant-db --local --file=schema.sql
npx wrangler d1 execute restaurant-db --local --file=seed.sql
```

یک فایل `.dev.vars` کنار `wrangler.jsonc` بساز:

```
ADMIN_PASSWORD="admin-test-pass-123"
KITCHEN_PASSWORD="kitchen-1234"
```

بعد `npx wrangler dev` و سایت روی `http://localhost:8787` بالا می‌آید. تست خودکار:
`node tests/api_test.mjs <access_key میز ۱>` (کلید را از پنل مدیر یا با `npx wrangler d1 execute restaurant-db --local --command "select access_key from dining_tables where number=1"` بگیر).

## ۷. پرداخت واقعی زرین‌پال ⚠️

1. در `wrangler.jsonc` مقدار `PAYMENT_MODE` را `zarinpal` کن.
2. `npx wrangler secret put ZARINPAL_MERCHANT_ID`
3. برای تست اول سندباکس: در `vars` اضافه کن `"ZARINPAL_SANDBOX": "true"`، یک پرداخت کامل تست کن، بعد حذفش کن.
4. `npx wrangler deploy`

**مشکل IP:** زرین‌پال در حالت واقعی فقط از IP های ثبت‌شده در پنلت درخواست می‌پذیرد. Worker های کلادفلر IP ثابت ندارند، پس **احتمال زیاد خطای IP می‌گیری**. راه‌حل: روی یک VPS با IP ثابت `iran-relay/relay.js` را اجرا کن (پشت HTTPS)، IP آن را در پنل زرین‌پال ثبت کن و بعد:

```bash
npx wrangler secret put ZARINPAL_RELAY_URL   # مثلاً https://relay.example.com
npx wrangler secret put RELAY_SECRET         # همان رمز رله (۲۴+ حرف)
```

آدرس برگشت از درگاه خودکار همان دامنه‌ای است که مشتری با آن سایت را باز کرده. اگر خواستی ثابتش کنی، `"SITE_URL": "https://menu.example.com"` را به `vars` اضافه کن.
اگر یک سفارش دو بار پرداخت شود، پرداخت دوم در جدول `payments` با وضعیت `duplicate` ثبت می‌شود تا دستی برگردانی:
`npx wrangler d1 execute restaurant-db --remote --command "select * from payments where status='duplicate'"`

## ۸. سهمیه‌ی رایگان و بکاپ

- پلن رایگان Workers: ۱۰۰ هزار درخواست در روز. هر تبلت آشپزخانه هر ۴ ثانیه یک درخواست می‌زند (~۱۱ هزار در ۱۲ ساعت). برای یک رستوران کافی است.
- پلن رایگان D1: ۵ میلیون ردیف خواندن و ۱۰۰ هزار نوشتن در روز، ۵GB فضا.
- D1 پروژه را مثل Supabase بعد از چند روز بی‌کاری Pause **نمی‌کند**.
- **بکاپ:** D1 خودش تا چند روز قبل را نگه می‌دارد (Time Travel؛ `npx wrangler d1 time-travel info restaurant-db`). برای اطمینان هر چند وقت یک بار خروجی بگیر:
  `npx wrangler d1 export restaurant-db --remote --output=backup.sql`

## ۹. فهرست امنیتی قبل از باز کردن سایت

- [ ] `PAYMENT_MODE` = `zarinpal` (نه mock) و یک پرداخت واقعی کم‌مبلغ تست شده
- [ ] رمز مدیر قوی و فقط دست خودت؛ رمز آشپزخانه با آن فرق دارد
- [ ] رمزها فقط با `wrangler secret put` گذاشته شده‌اند، نه داخل فایل‌ها
- [ ] Cloudflare → Security → WAF → یک **Rate limiting rule** روی `/api/*` (مثلاً ۶۰ درخواست در دقیقه برای هر IP). خود سایت هم بعد از ۱۰ رمز اشتباه در ۱۵ دقیقه آن IP را موقتاً می‌بندد.
- [ ] هدرهای امنیتی (`public/_headers`) سر جایشان‌اند
- [ ] هر بار لینک میز لو رفت: «تعویض کلید»

## ۱۰. عیب‌یابی

| نشانه | علت/راه‌حل |
|---|---|
| منو بالا نمی‌آید / `SERVER_NOT_CONFIGURED` | `database_id` در `wrangler.jsonc` درست نیست یا `npm run db:init` اجرا نشده |
| ورود «اشتباه است» | رمز درست؟ `ADMIN_PASSWORD`/`KITCHEN_PASSWORD` ست شده‌اند و با هم فرق دارند؟ (لاگ: `npx wrangler tail`) |
| «تلاش بیش از حد» در ورود | ۱۰ رمز اشتباه؛ ۱۵ دقیقه صبر کن |
| پرداخت «خطایی رخ داد» | `npx wrangler tail` و لاگ را ببین: معمولاً `PAYMENT_NOT_CONFIGURED` یا خطای IP زرین‌پال (بخش ۷) |
| «لینک QR نامعتبر» | کلید میز عوض شده یا میز غیرفعال است؛ لینک جدید از پنل مدیر |

## ساختار امنیت در یک نگاه

- مرورگر هیچ‌وقت مستقیم به دیتابیس دسترسی ندارد؛ فقط Worker، و Worker فقط عملیات مشخص (`pub_*`، `k_*`، `a_*`) را قبول می‌کند و نقش را برای هرکدام چک می‌کند.
- قیمت/هزینه/نام غذا هنگام سفارش از دیتابیس خوانده و داخل سفارش ذخیره می‌شود؛ آمار از همین ساخته می‌شود.
- آشپزخانه هرگز قیمت یا هزینه نمی‌بیند؛ سفارش پرداخت‌نشده را هم نمی‌بیند.
- پرداخت را فقط سرور با درگاه تأیید می‌کند؛ ثبت پرداخت و شماره‌ی رسید در یک عملیات اتمیک انجام می‌شود.
- توکن‌های ورود فقط به‌صورت هش در دیتابیس‌اند.
- سفارش تکراری با `clientRequestId` جلوگیری می‌شود؛ حداکثر ۱۵ سفارش پرداخت‌نشده در ۱۰ دقیقه برای هر میز.
