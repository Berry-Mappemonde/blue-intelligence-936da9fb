import { writeFileSync } from "node:fs";
import { robotsTxt, sitemapXml } from "../src/lib/site-files";

// These static public files are derived from the same site-origin constant.
// No build-date lastmod: there is no authoritative page modification timestamp.
writeFileSync("public/robots.txt", robotsTxt());
writeFileSync("public/sitemap.xml", sitemapXml());
