import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { DEMO_VESSEL_LABEL } from "@/lib/demo-vessel";

// Repo-wide guard: the Leopard 46 demo label must be exact everywhere in src/**.
const ROOT = join(process.cwd(), "src");
const SELF = "lib/__guards__/leopard-label.test.ts";
const EXT = /\.(ts|tsx|js|jsx|json)$/;
const FORBIDDEN = ["demo preset", "exemple démo", "User input (demo"];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (EXT.test(name)) out.push(full);
  }
  return out;
}

const isTest = (path: string) => /\.test\.(ts|tsx|js|jsx)$/.test(path);

describe("Leopard 46 demo label guard", () => {
  const files = walk(ROOT)
    .map((full) => ({ path: relative(ROOT, full), text: readFileSync(full, "utf8") }))
    .filter((f) => f.path !== SELF);

  it("has the exact EN/FR labels", () => {
    expect(DEMO_VESSEL_LABEL.en).toBe("Demo user input — Leopard 46");
    expect(DEMO_VESSEL_LABEL.fr).toBe("Entrée utilisateur de démo — Leopard 46");
  });

  it("finds no forbidden demo wording in src/**", () => {
    const hits: string[] = [];
    for (const f of files) {
      // Tests may name forbidden strings only inside negative assertions.
      const text = isTest(f.path)
        ? f.text
            .split("\n")
            .filter((l) => !l.includes("not.toContain"))
            .join("\n")
        : f.text;
      for (const bad of FORBIDDEN) if (text.includes(bad)) hits.push(`${f.path}: ${bad}`);
      const re = /demo user input/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        const window = text.slice(m.index, m.index + DEMO_VESSEL_LABEL.en.length);
        if (window !== DEMO_VESSEL_LABEL.en)
          hits.push(`${f.path}@${m.index}: ${JSON.stringify(window)}`);
      }
    }
    expect(hits).toEqual([]);
  });
});
