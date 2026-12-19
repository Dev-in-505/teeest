export const SITE_ORIGIN = "https://maktoub.pages.dev";
export const SITE_NAME = "مَكتوب";
export const OG_IMAGE_PATH = "/og-maktoub.png";
export const OG_IMAGE_URL = `${SITE_ORIGIN}${OG_IMAGE_PATH}`;
export const THEME_COLOR = "#0F4C5C";
export const PUBLIC_ROBOTS = "index, follow, max-image-preview:large, max-snippet:-1";
export const PRIVATE_ROBOTS = "noindex, nofollow";

export interface SeoPage {
  path: string;
  title: string;
  description: string;
  robots: string;
  noindex: boolean;
  jsonLd: boolean;
  canonical: string;
}

const PAGE_COPY: Record<string, { title: string; description: string }> = {
  "/": {
    title: "مَكتوب | جدار الرسائل والأمنيات — اكتب رسالتك أو أمنيتك بصمت أو باسمك",
    description: "مَكتوب جدار الرسائل والأمنيات: ابحث عن اسمك واقرأ ما كُتب لك، أو اكتب رسالتك أو أمنيتك بصمت أو باسمك بلا حساب.",
  },
  "/write": {
    title: "مَكتوب | اكتب رسالتك أو أمنيتك",
    description: "اكتب رسالة أو أمنية على جدار مَكتوب بلا حساب. انشر بصمت أو باسمك، واختر التصنيف واللون ولمن تصل الكلمة.",
  },
  "/trend": {
    title: "مَكتوب | الترند والأسماء الرائجة",
    description: "تابع الأسماء الأكثر تلقّياً للرسائل على جدار مَكتوب، مع حركة الصعود والهبوط وبطاقات VIP النشطة.",
  },
  "/store": {
    title: "مَكتوب | المتجر والمزايا المميزة",
    description: "متجر مزايا مَكتوب: تثبيت الرسالة ٧ أيام بـ 9 ر.س، البطاقة الملكية المذهّبة بـ 12 ر.س، ختم التوقيع الموثّق بـ 15 ر.س، وباقة VIP الشاملة بـ 29 ر.س.",
  },
  "/admin": {
    title: "مَكتوب | لوحة المالك",
    description: "لوحة إدارة مَكتوب الخاصة. هذه الصفحة غير مخصّصة للفهرسة في محركات البحث.",
  },
  "/about": {
    title: "مَكتوب | عن الموقع",
    description: "مَكتوب جدار هادئ تكتب فيه بلا حساب. ابحث عن اسمك، أو اكتب لمن في بالك، واحفظ ما يصلك.",
  },
  "/privacy": {
    title: "مَكتوب | الخصوصية والأمان",
    description: "لا نطلب حساباً أو بريداً. رموز الحذف والمسودّات تبقى على جهازك، وعنوان الشبكة يُستخدم فقط للحد من الإساءة.",
  },
  "/terms": {
    title: "مَكتوب | شروط الاستخدام",
    description: "المحتوى علني. تجنّب البيانات الشخصية والإساءة. الحذف يتم برمز يحفظه الكاتب على جهازه.",
  },
  "/contact": {
    title: "مَكتوب | الدعم",
    description: "تواصل مع دعم مَكتوب لاستفسار أو اقتراح أو ملاحظة، بلا جمع لبيانات الدفع.",
  },
  "/mine": {
    title: "مَكتوب | رسائلي",
    description: "راجع رسائلك ومسودّاتك وأرشيفك الخاص على هذا الجهاز في مَكتوب.",
  },
  "/my": {
    title: "مَكتوب | رسائلي",
    description: "راجع رسائلك ومسودّاتك وأرشيفك الخاص على هذا الجهاز في مَكتوب.",
  },
  "/name": {
    title: "مَكتوب | رسائل إلى اسم",
    description: "ابحث عن اسم واقرأ الرسائل والأمنيات المكتوبة له على جدار مَكتوب.",
  },
};

const SPA_EXACT_PATHS = new Set([
  "/",
  "/write",
  "/my",
  "/mine",
  "/drafts",
  "/archive",
  "/trend",
  "/store",
  "/admin",
  "/about",
  "/privacy",
  "/terms",
  "/contact",
  "/name",
  "/index.html",
]);

export function normalizePath(pathname: string): string {
  if (!pathname || pathname === "/index.html") return "/";
  const trimmed = pathname.replace(/\/+$/, "");
  if (!trimmed) return "/";
  if (trimmed.startsWith("/name/")) return "/name";
  if (trimmed.startsWith("/admin")) return "/admin";
  if (trimmed === "/mine" || trimmed === "/drafts" || trimmed === "/archive") return "/my";
  return trimmed;
}

export function isKnownSpaPath(pathname: string): boolean {
  if (!pathname) return false;
  if (pathname === "/index.html") return true;
  const trimmed = pathname.replace(/\/+$/, "") || "/";
  if (SPA_EXACT_PATHS.has(trimmed) || SPA_EXACT_PATHS.has(pathname)) return true;
  if (trimmed.startsWith("/name/") && trimmed.length > "/name/".length) return true;
  return trimmed === "/admin" || trimmed.startsWith("/admin/");
}

export function canonicalUrl(pathname: string): string {
  if (!pathname || pathname === "/" || pathname === "/index.html") return `${SITE_ORIGIN}/`;
  const path = pathname.replace(/\/+$/, "") || "/";
  return path === "/" ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`;
}

export function isPrivatePath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/") || pathname.startsWith("/api/");
}

export function seoForPath(pathname: string): SeoPage {
  const path = normalizePath(pathname);
  const known = PAGE_COPY[path];
  const copy = known ?? {
    title: "مَكتوب | الصفحة غير موجودة",
    description: "الصفحة المطلوبة غير موجودة على جدار مَكتوب.",
  };
  const noindex = path === "/admin" || !known;
  return {
    path,
    title: copy.title,
    description: copy.description,
    robots: noindex ? PRIVATE_ROBOTS : PUBLIC_ROBOTS,
    noindex,
    jsonLd: !noindex,
    canonical: canonicalUrl(pathname === "/index.html" ? "/" : pathname),
  };
}

export function webManifest(): string {
  return `${JSON.stringify(
    {
      name: "مَكتوب | رسائل وأمنيات",
      short_name: "مَكتوب",
      description: "جدار الرسائل والأمنيات — اكتب رسالتك أو أمنيتك بصمت أو باسمك",
      lang: "ar",
      dir: "rtl",
      start_url: "/",
      scope: "/",
      display: "standalone",
      theme_color: "#0F4C5C",
      background_color: "#FAF7F2",
      icons: [
        { src: "/favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
        { src: "/og-maktoub.png", sizes: "1200x630", type: "image/png", purpose: "any" },
      ],
    },
    null,
    2,
  )}\n`;
}

export function robotsTxt(): string {
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /admin",
    "Disallow: /api/",
    "Sitemap: https://maktoub.pages.dev/sitemap.xml",
    "",
  ].join("\n");
}

export function sitemapXml(lastmod = new Date().toISOString().slice(0, 10)): string {
  const urls = [
    { loc: `${SITE_ORIGIN}/`, changefreq: "hourly", priority: "1.0" },
    { loc: `${SITE_ORIGIN}/write`, changefreq: "daily", priority: "0.9" },
    { loc: `${SITE_ORIGIN}/trend`, changefreq: "hourly", priority: "0.9" },
    { loc: `${SITE_ORIGIN}/store`, changefreq: "weekly", priority: "0.9" },
    { loc: `${SITE_ORIGIN}/about`, changefreq: "monthly", priority: "0.6" },
    { loc: `${SITE_ORIGIN}/privacy`, changefreq: "monthly", priority: "0.5" },
    { loc: `${SITE_ORIGIN}/terms`, changefreq: "monthly", priority: "0.5" },
    { loc: `${SITE_ORIGIN}/contact`, changefreq: "monthly", priority: "0.5" },
  ];
  const body = urls
    .map(
      (url) => `  <url>
    <loc>${url.loc}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${url.changefreq}</changefreq>
    <priority>${url.priority}</priority>
  </url>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>
`;
}

export function jsonLdGraph(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${SITE_ORIGIN}/#website`,
        name: "مَكتوب",
        alternateName: "Maktoub",
        url: SITE_ORIGIN,
        inLanguage: ["ar", "en"],
        publisher: { "@id": `${SITE_ORIGIN}/#organization` },
        potentialAction: {
          "@type": "SearchAction",
          target: `${SITE_ORIGIN}/?q={search_term_string}`,
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "Organization",
        "@id": `${SITE_ORIGIN}/#organization`,
        name: "مَكتوب — تطوير ابو قحط",
        url: SITE_ORIGIN,
        sameAs: ["https://maktoub.rmz.gg", "https://x.com/plhkla?s=11"],
      },
      {
        "@type": "OnlineStore",
        "@id": "https://maktoub.rmz.gg/#store",
        name: "متجر مَكتوب",
        url: "https://maktoub.rmz.gg",
        parentOrganization: { "@id": `${SITE_ORIGIN}/#organization` },
        hasOfferCatalog: {
          "@type": "OfferCatalog",
          name: "مزايا مَكتوب الرقمية",
          itemListElement: [
            {
              "@type": "Offer",
              name: "تثبيت الرسالة ٧ أيام",
              price: "9",
              priceCurrency: "SAR",
              url: "https://maktoub.rmz.gg/product/tthbyt-alrsal-fy-alsdar-24-saaa-1",
              availability: "https://schema.org/InStock",
            },
            {
              "@type": "Offer",
              name: "البطاقة الملكية المذهّبة",
              price: "12",
              priceCurrency: "SAR",
              url: "https://maktoub.rmz.gg/product/albtak-almlky-almthhb-6",
              availability: "https://schema.org/InStock",
            },
            {
              "@type": "Offer",
              name: "ختم التوقيع الموثّق",
              price: "15",
              priceCurrency: "SAR",
              url: "https://maktoub.rmz.gg/product/khtm-altokyaa-almothk-1",
              availability: "https://schema.org/InStock",
            },
            {
              "@type": "Offer",
              name: "باقة VIP الشاملة",
              price: "29",
              priceCurrency: "SAR",
              url: "https://maktoub.rmz.gg/product/bak-mktob-vip-alshaml-6",
              availability: "https://schema.org/InStock",
            },
          ],
        },
      },
    ],
  };
}

export function jsonLdScript(): string {
  return JSON.stringify(jsonLdGraph()).replace(/</g, "\\u003c");
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function seoHeadMarkup(page: SeoPage): string {
  const title = escapeHtml(page.title);
  const description = escapeHtml(page.description);
  const canonical = escapeHtml(page.canonical);
  const robots = escapeHtml(page.robots);
  const imageAlt = escapeHtml("مَكتوب — جدار الرسائل والأمنيات");
  const jsonLd = page.jsonLd ? `\n    <script type="application/ld+json">${jsonLdScript()}</script>` : "";
  return `<!--seo-start-->
    <meta name="description" content="${description}" />
    <meta name="robots" content="${robots}" />
    <meta name="theme-color" content="${THEME_COLOR}" />
    <link rel="canonical" href="${canonical}" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${SITE_NAME}" />
    <meta property="og:locale" content="ar_SA" />
    <meta property="og:locale:alternate" content="en_US" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${OG_IMAGE_URL}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${imageAlt}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${OG_IMAGE_URL}" />
    <title>${title}</title>${jsonLd}
    <!--seo-end-->`;
}

export function applySeoToHtml(html: string, page: SeoPage): string {
  const block = seoHeadMarkup(page);
  if (html.includes("<!--seo-start-->") && html.includes("<!--seo-end-->")) {
    return html.replace(/<!--seo-start-->[\s\S]*?<!--seo-end-->/, block);
  }
  if (html.includes("</head>")) {
    return html.replace(/<title>[\s\S]*?<\/title>/i, "").replace("</head>", `    ${block}\n  </head>`);
  }
  return fallbackHtml(page);
}

export function fallbackHtml(page: SeoPage): string {
  return `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    ${seoHeadMarkup(page)}
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  </head>
  <body>
    <div id="app"></div>
  </body>
</html>
`;
}
