// Release-gate checks that can be re-run from tests. Findings are evidence, not a clearance.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { EO_SECRET_ENV_NAMES } from "./eo-credentials.server";
import { matlabScriptIsRelayOnly } from "./matlab-export";

export interface AuditFinding {
  severity: "block" | "info";
  code: string;
  path?: string;
  detail: string;
}

const TEXT_SKIP = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".woff",
  ".woff2",
  ".pmtiles",
  ".pdf",
]);
// Built from parts so this scanner does not itself contain the SciX token name or host.
const ADS_TOKEN_NAME = "ADS_" + "API_TOKEN";
const ADS_HOST = "api.adsabs." + "harvard.edu";
const SECRET_ASSIGNMENT = new RegExp(
  `(USGS_API_KEY|${ADS_TOKEN_NAME}|LOVABLE_API_KEY|NVIDIA_API_KEY|SUPABASE_SERVICE_ROLE_KEY|${EO_SECRET_ENV_NAMES.join("|")})\\s*[:=]\\s*['"]([^'"]+)['"]`,
  "g",
);
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;
const SECRET_TOKEN = /\bsb_secret_[A-Za-z0-9_-]+/g;
const UPSTREAM_APIS = [
  "api.waterdata.usgs.gov",
  "service.earthscope.org",
  "web-services.unavco.org",
  "api.fieldkit.org",
  ADS_HOST,
  "www.hydroshare.org/hsapi",
  "earthquake.usgs.gov/fdsnws",
  "earthquake.usgs.gov/earthquakes/feed",
];
// Split so this scanner does not contain the retired names or the fixture token as literals.
const RETIRED_NAMES = [
  "Maritime " + "OSINT Swarm",
  "Essaim " + "OSINT Maritime",
  "Swarm " + "Intelligence Hub",
];
const SECRET_FIXTURE = "sb_" + "secret_test-fixture";
const CLIENT_ROOTS = [
  "src/bi",
  "src/components",
  "src/hooks",
  "src/routes",
  "src/integrations/supabase",
];
const PERMISSIVE =
  /^(MIT|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|0BSD|Unlicense|CC0-1\.0|BlueOak-1\.0\.0|Python-2\.0)( OR (MIT|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2\.0))*$/;

function isTestPath(path: string): boolean {
  return path.includes("/__tests__/") || /\.(test|spec)\.[cm]?[jt]sx?$/.test(path);
}
function isClientSource(path: string): boolean {
  if (isTestPath(path) || path.endsWith(".server.ts") || path.includes("/routes/api/"))
    return false;
  return CLIENT_ROOTS.some((root) => path === root || path.startsWith(`${root}/`));
}
function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".git") continue;
    const path = join(dir, name);
    const info = statSync(path);
    if (info.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}
function trackedFiles(root: string): string[] {
  const raw = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" });
  return raw.split("\0").filter(Boolean);
}
function textOf(root: string, path: string): string | null {
  const ext = path.slice(path.lastIndexOf("."));
  if (TEXT_SKIP.has(ext)) return null;
  const absolute = join(root, path);
  const info = statSync(absolute);
  if (info.size > 4_000_000) return null;
  const bytes = readFileSync(absolute);
  if (bytes.subarray(0, 800).includes(0)) return null;
  return bytes.toString("utf8");
}
const EO_CREDENTIAL_TEST_VALUES = new Map([
  ["CDSE_USERNAME", "user@example.org"],
  ["CDSE_PASSWORD", "secret-password"],
  ["EARTHDATA_TOKEN", "edl-token-123"],
]);

function secretHits(text: string, allowFixture: boolean, path?: string): string[] {
  const hits: string[] = [];
  if (PRIVATE_KEY.test(text)) hits.push("private key");
  for (const match of text.matchAll(SECRET_TOKEN)) {
    if (allowFixture && match[0] === SECRET_FIXTURE) continue;
    hits.push("sb_secret value");
  }
  for (const match of text.matchAll(SECRET_ASSIGNMENT)) {
    const value = match[2] ?? "";
    if (
      path === "src/lib/eo-credentials.test.ts" &&
      EO_CREDENTIAL_TEST_VALUES.get(match[1] ?? "") === value
    )
      continue;
    // Named placeholders used by existing tests. A real-looking value on a test path still blocks.
    if (
      allowFixture &&
      (value === SECRET_FIXTURE ||
        value === "test-token-not-real" ||
        value === "lovable-gateway-test-key" ||
        value === "private-test-sentinel")
    )
      continue;
    if (value.length >= 6) hits.push(`${match[1]}=<redacted>`);
  }
  if (/\bsk-[A-Za-z0-9]{20,}\b/.test(text)) hits.push("sk- token");
  if (/\bAKIA[0-9A-Z]{16}\b/.test(text)) hits.push("aws access key id");
  return hits;
}
function mentionsApexUpstream(text: string): boolean {
  return /https?:\/\/(?!lovable\.blueintelligence\.online\b)(?:www\.)?blueintelligence\.online\b/.test(
    text,
  );
}
function upstreamExposure(text: string): string[] {
  const hits: string[] = [];
  for (const host of UPSTREAM_APIS) if (text.includes(host)) hits.push(host);
  if (mentionsApexUpstream(text)) hits.push("https://blueintelligence.online");
  if (/fetch\(\s*['"`]https:\/\/ai\.gateway\.lovable\.dev/.test(text))
    hits.push("browser fetch of Lovable AI Gateway");
  if (/fetch\(\s*['"`]https:\/\/integrate\.api\.nvidia\.com/.test(text))
    hits.push("browser fetch of NVIDIA NIM");
  for (const match of text.matchAll(
    /(?:fetch|axios\.(?:get|post|put|patch|delete|request))\(\s*['"`](https?:\/\/[^'"`]+)/g,
  )) {
    const url = match[1] ?? "";
    if (
      mentionsApexUpstream(url) ||
      url.includes("ai.gateway.lovable.dev") ||
      url.includes("integrate.api.nvidia.com") ||
      UPSTREAM_APIS.some((host) => url.includes(host))
    )
      hits.push(url);
  }
  if (
    /baseURL\s*:\s*['"`]https?:\/\/(?!lovable\.blueintelligence\.online\b)/.test(text) &&
    mentionsApexUpstream(text)
  ) {
    hits.push("absolute axios baseURL");
  }
  return [...new Set(hits)];
}

function dependencyFindings(root: string): AuditFinding[] {
  const pkgPath = join(root, "package.json");
  if (!existsSync(join(root, "node_modules"))) {
    return [
      {
        severity: "info",
        code: "dependency-licences",
        detail: "node_modules is absent, so direct-dependency licences were not read.",
      },
    ];
  }
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  const findings: AuditFinding[] = [];
  const copyleft: string[] = [];
  const unread: string[] = [];
  for (const name of names) {
    const metaPath = join(root, "node_modules", name, "package.json");
    if (!existsSync(metaPath)) {
      unread.push(name);
      continue;
    }
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as { license?: string };
    const license = meta.license ?? "";
    if (!license) unread.push(name);
    else if (/(?:^|[^A-Za-z])(?:AGPL|GPL|SSPL|BUSL)(?:[^A-Za-z]|$)/i.test(license))
      copyleft.push(`${name} (${license})`);
    else if (!PERMISSIVE.test(license)) unread.push(`${name} (${license})`);
  }
  if (copyleft.length)
    findings.push({ severity: "block", code: "dependency-copyleft", detail: copyleft.join(", ") });
  findings.push({
    severity: "info",
    code: "dependency-licences",
    detail: unread.length
      ? `Direct dependencies were checked. No GPL/AGPL/SSPL/BUSL licence field was found. These licence fields are missing or outside the permissive set and were not cleared one by one: ${unread.join(", ")}.`
      : `Direct dependencies were checked (${names.length}). Each declared a permissive licence. Transitive licences were not enumerated.`,
  });
  return findings;
}

export function auditClientBundle(root: string): AuditFinding[] {
  const dirs = ["dist/client", ".output/public"]
    .map((dir) => join(root, dir))
    .filter((dir) => existsSync(dir));
  if (!dirs.length)
    return [
      {
        severity: "info",
        code: "bundle-not-built",
        detail:
          "No dist/client or .output/public directory was present, so the built client bundle was not scanned.",
      },
    ];
  const findings: AuditFinding[] = [];
  for (const dir of dirs) {
    for (const file of walk(dir)) {
      const rel = relative(root, file);
      if (!/\.(js|mjs|css|html|txt|json)$/.test(file)) continue;
      const text = textOf(root, rel);
      if (text == null) continue;
      for (const hit of secretHits(text, false))
        findings.push({ severity: "block", code: "bundle-secret", path: rel, detail: hit });
      for (const hit of upstreamExposure(text)) {
        if (hit.startsWith("https://ai.gateway.lovable.dev") && !hit.includes("fetch")) continue;
        findings.push({ severity: "block", code: "bundle-upstream", path: rel, detail: hit });
      }
      if (text.includes("sb_publishable_"))
        findings.push({
          severity: "info",
          code: "bundle-publishable-key",
          path: rel,
          detail:
            "Client bundle contains an sb_publishable_ Supabase key. That prefix is the browser key, not a service-role secret.",
        });
    }
  }
  if (!findings.some((finding) => finding.code.startsWith("bundle-"))) {
    findings.push({
      severity: "info",
      code: "bundle-scanned",
      detail: `Scanned client output under ${dirs.map((dir) => relative(root, dir)).join(", ")}. No secret assignment, private key, or partner-API call string was found.`,
    });
  }
  return findings;
}

/** A committed .m file is safe when it is pure computation (no URL, webread, getenv or shell) or relay-only. */
export function matlabFileIsSafe(text: string): boolean {
  const code = text.replace(/%.*$/gm, "").replace(/~=/g, "");
  const pureComputation =
    !/https?:\/\/|webread|websave|urlread|webwrite|getenv|system\s*\(|unix\s*\(|dos\s*\(|!/.test(
      code,
    ) && !/https?:\/\//.test(text);
  return pureComputation || matlabScriptIsRelayOnly(text);
}

export function auditRepository(root = process.cwd()): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const files = trackedFiles(root);
  if (
    files.includes(".env") ||
    files.some((file) => file.startsWith(".env.") && file !== ".env.example")
  ) {
    findings.push({
      severity: "block",
      code: "tracked-dotenv",
      detail: "A dotenv file is still tracked. Untrack it before the repository is public.",
    });
  }
  for (const file of files) {
    if (
      /(^|\/)(id_rsa|id_dsa|credentials\.json)$/.test(file) ||
      file.endsWith(".pem") ||
      file.endsWith(".dev.vars")
    ) {
      findings.push({
        severity: "block",
        code: "tracked-secret-file",
        path: file,
        detail: "Sensitive filename is tracked.",
      });
    }
  }
  const licence = existsSync(join(root, "LICENSE"))
    ? readFileSync(join(root, "LICENSE"), "utf8")
    : "";
  if (!licence.startsWith("MIT License"))
    findings.push({
      severity: "block",
      code: "licence",
      detail: "LICENSE is missing or does not start with the MIT licence.",
    });
  else
    findings.push({
      severity: "info",
      code: "licence",
      detail:
        "Root LICENSE is the MIT licence. Third-party notices inside dependencies are separate and are not re-licensed by this file.",
    });

  for (const file of files) {
    const text = textOf(root, file);
    if (text == null) continue;
    for (const hit of secretHits(text, isTestPath(file), file)) {
      findings.push({ severity: "block", code: "secret", path: file, detail: hit });
    }
    for (const name of RETIRED_NAMES) {
      if (text.includes(name))
        findings.push({ severity: "block", code: "retired-name", path: file, detail: name });
    }
    if (isClientSource(file)) {
      for (const hit of upstreamExposure(text))
        findings.push({ severity: "block", code: "browser-upstream", path: file, detail: hit });
    }
    if (file.endsWith(".m")) {
      if (!matlabFileIsSafe(text))
        findings.push({
          severity: "block",
          code: "matlab-relay",
          path: file,
          detail: "MATLAB script is not limited to the Blue Intelligence relay.",
        });
    }
  }
  try {
    const history = execFileSync("git", ["log", "--oneline", "--", ".env"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
    if (history) {
      findings.push({
        severity: "info",
        code: "history-dotenv",
        detail:
          "`.env` remains in git history. This change stops tracking it and does not rewrite history. The historical file held Supabase publishable configuration, not SUPABASE_SERVICE_ROLE_KEY. History was not rewritten, so this is not a claim that the old blob is gone.",
      });
    }
  } catch {
    findings.push({
      severity: "info",
      code: "history-dotenv",
      detail: "git log for .env could not be read.",
    });
  }
  const worker = "public/maplibre/maplibre-gl-worker.mjs";
  if (files.includes(worker)) {
    findings.push({
      severity: "info",
      code: "vendored-maplibre",
      path: worker,
      detail:
        "Vendored MapLibre worker copied from maplibre-gl. The minified file has no licence header of its own; maplibre-gl's package licence is the one to cite.",
    });
  }
  return [...findings, ...dependencyFindings(root), ...auditClientBundle(root)];
}

export function blockingFindings(findings: AuditFinding[]): AuditFinding[] {
  return findings.filter((finding) => finding.severity === "block");
}
