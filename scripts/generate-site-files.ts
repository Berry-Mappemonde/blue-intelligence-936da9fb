import { writeFileSync } from "node:fs";
import { SITE_ORIGIN } from "../src/lib/site-config";

// These static public files are derived from the same site-origin constant.
// No build-date lastmod: there is no authoritative page modification timestamp.
writeFileSync("public/robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`);
writeFileSync("public/sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${SITE_ORIGIN}/</loc>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n  </url>\n</urlset>\n`);