import { SITE_ORIGIN } from "./site-config";
import { PUBLIC_PATHS } from "./site-pages";

export function robotsTxt(origin = SITE_ORIGIN): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`;
}

export function sitemapXml(origin = SITE_ORIGIN): string {
  const urls = PUBLIC_PATHS.map(
    (path, index) =>
      `  <url>\n    <loc>${origin}${path === "/" ? "/" : path}</loc>\n    <changefreq>${index === 0 ? "weekly" : "monthly"}</changefreq>\n    <priority>${index === 0 ? "1.0" : "0.6"}</priority>\n  </url>`,
  ).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
