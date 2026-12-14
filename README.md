# نسق ستوديو

منصة عربية لصناعة المحتوى بالذكاء الاصطناعي، لشركة نسق. الخطة الكاملة بـ [`docs/BUILD_PLAN.md`](docs/BUILD_PLAN.md).

## التشغيل على جهازك

تحتاج Node 22 وpnpm 10 (`corepack enable` ينزّله). بعدين أمر واحد:

```sh
pnpm install && pnpm dev
```

يفتح على `http://localhost:5173`. الصفحة الرئيسية تبين حالة قاعدة البيانات ومخزن الملفات، و`/design` يبين نظام التصميم. التشغيل المحلي ما يحتاج أي مفتاح: قاعدة البيانات ومخزن الملفات محاكاة على جهازك.

## الأوامر

| الأمر               | شنو يسوي                                                        |
| ------------------- | --------------------------------------------------------------- |
| `pnpm dev`          | يشغّل الواجهة والـ API سوا، ويطبّق تحديثات قاعدة البيانات المحلية |
| `pnpm check`        | كل الفحوصات اللي يسويها الـ CI قبل الدمج (عدا اختبارات التلفون) |
| `pnpm test`         | اختبارات الوحدات                                                |
| `pnpm e2e`          | اختبارات التلفون بعرض 360px واتجاه RTL، بعد `pnpm build`        |
| `pnpm lint`         | فحص الكود، وقاعدة اليمين واليسار بالـ CSS، وتباين الألوان       |
| `pnpm secrets:scan` | يدوّر على مفاتيح أو كلمات سر بالملفات                            |

إذا عندك Chrome منصّب وما تريد تنزّل متصفح ثاني للاختبارات: `CHROME_PATH=/path/to/chrome pnpm e2e`.

## شلون مرتّب المشروع

```
apps/studio        Worker واحد: واجهة React + Vite، والـ API بـ Hono تحت /api
  src/client       الواجهة
  src/worker       الـ API
  src/shared       أنواع مشتركة بين الثنين
  migrations       تحديثات قاعدة البيانات D1
  e2e              اختبارات التلفون (Playwright)
packages/ui        نظام التصميم: الألوان والخطوط والمكونات
packages/i18n      كل نصوص الواجهة (ar-IQ) وتنسيق الأرقام والتواريخ
scripts            فحوصات: CSS منطقي، تباين الألوان، الأسرار قبل كل commit
tooling/eslint     قواعد ESLint الخاصة بنسق
```

## قواعد ثابتة (الفحوصات تفرضها)

- **ماكو أسرار بالكود أو بالـ git.** فحص قبل كل commit يوقف أي مفتاح، والـ CI يفحص المستودع كله.
- **كل نص يشوفه المستخدم بملف الترجمة** `packages/i18n/src/locales/ar-IQ.json`. ESLint يرفض أي نص مكتوب مباشرة بالواجهة.
- **ماكو left ولا right بالـ CSS.** نستخدم الخصائص المنطقية (`inline-start` و`inline-end`)، والفحص يرفض غيرها.
- **الأرقام غربية (3)** والتواريخ بتوقيت بغداد وبأسماء الأشهر العراقية.

## البيئات والنشر

| البيئة     | Worker                    | قاعدة D1              | مخزن R2                  | النشر                     |
| ---------- | ------------------------- | --------------------- | ------------------------ | ------------------------- |
| staging    | `nasaq-studio-staging`    | `nasaq-db-staging`    | `nasaq-media-staging`    | تلقائي بعد كل دمج بـ main |
| production | `nasaq-studio-production` | `nasaq-db-production` | `nasaq-media-production` | يدوي من GitHub Actions    |

النشر اليدوي: GitHub ← Actions ← Deploy ← Run workflow ← اختار `production`.

**الأسرار (تحطها إنت، ولا تنكتب بأي ملف):**

1. بـ GitHub ← Settings ← Secrets and variables ← Actions: `CLOUDFLARE_API_TOKEN` (توكن بصلاحيات Workers وD1 وR2 بس) و`CLOUDFLARE_ACCOUNT_ID`.
2. بـ Cloudflare، لكل Worker من لوحة التحكم (Settings ← Variables and Secrets) أو بالأمر:

   ```sh
   cd apps/studio && pnpm exec wrangler secret put HF_API_KEY --env staging
   ```

   - `HF_API_KEY`: مفتاح Higgsfield كما نسخته من open.higgsfield.ai، بسطر واحد.
   - `STAGING_RUN_TOKEN`: رمز عشوائي طويل تولّده بنفسك (مثلاً `openssl rand -hex 32`)، وتحط نفس القيمة بأسرار GitHub. بيه تشتغل أدوات staging الداخلية، وهي ما موجودة بالإنتاج أصلاً.
   - الجايات: `FAL_KEY` و`ANTHROPIC_API_KEY` و`HIGGSFIELD_WEBHOOK_SECRET`.

**فحص الأسعار على staging:** GitHub ← Actions ← Staging price check ← Run workflow. يسأل Higgsfield عن سعر كل نموذج فيديو (`POST /estimate`)، بدون توليد وبدون أي كلفة، ويتأكد بنفس الوقت إن مسارات النماذج صحيحة. Higgsfield يجاوب بنص بيه سعر الثانية لكل دقة (السعر القياسي قبل خصم الحساب)، والفحص يحسب منه سعر لقطة 5 ثواني ويكتبه بجدول. إذا ما انقرا السعر بثقة يطلع خطأ `PRICE_UNCLEAR` ويا الجواب الخام، بدون تخمين.

حتى تحمي الإنتاج: GitHub ← Settings ← Environments ← production ← Required reviewers.

## طبقة النماذج (packages/gateway)

كل نداء لنموذج يمر من هنا: Higgsfield أساسي وfal بديل. القواعد المطبّقة والمختبرة:

- كل إرسال لـ Higgsfield ويّاه `Idempotency-Key`. إذا انقطع الاتصال بدون جواب، نعيد الإرسال بنفس المفتاح، وHiggsfield ما يحاسب مرتين.
- fal ما عنده هالمفتاح، فإذا انقطع الاتصال ما نعيد. الطلب يتسجل «غامض» حتى ما ندفع مرتين.
- إذا فشل التوليد أو وقف Higgsfield، يتحول تلقائياً للبديل. التوليد الفاشل ما ينحسب.
- المحتوى الممنوع (`nsfw`) ما يتحول لمزوّد ثاني أبداً.
- إذا خلص الوقت، نلغي الطلب عند المزوّد نفسه. وإذا ما ينلغى لأنه بدا، نخليه يكمّل.
- كل طلب ينحسب سعره من estimate مال Higgsfield (مبلغ، أو سعر الثانية من نصه × المدة)، وإذا ما جاوب أو ما انقرا جوابه بثقة ينسجل سعر قائمتنا ويتعلّم `registry`. ما نخمّن من نص ما نفهمه.
- أي نموذج مساره مو مؤكد ما ينادى أبداً. مصادر المسارات مكتوبة بـ `packages/gateway/src/registry.ts`.
