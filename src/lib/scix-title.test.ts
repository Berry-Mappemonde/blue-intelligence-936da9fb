import { describe, expect, it } from "vitest";
import { scixTitlePieces, scixTitlePlain } from "./scix-title";

describe("SciX title text", () => {
  it("turns SUB and SUP into marks and leaves other tags as text", () => {
    expect(scixTitlePieces("PM <SUB>2.5</SUB> and CO<SUP>2</SUP>")).toEqual([
      { text: "PM ", mark: "plain" },
      { text: "2.5", mark: "sub" },
      { text: " and CO", mark: "plain" },
      { text: "2", mark: "sup" },
    ]);
    const hostile = 'PM <SUB>2.5</SUB> <img src=x onerror="alert(1)"><script>alert(1)</script>';
    const pieces = scixTitlePieces(hostile);
    expect(pieces.some((piece) => piece.mark === "sub" && piece.text === "2.5")).toBe(true);
    expect(scixTitlePlain(hostile)).toBe(
      'PM 2.5 <img src=x onerror="alert(1)"><script>alert(1)</script>',
    );
    expect(scixTitlePlain(hostile)).not.toContain("<SUB>");
    expect(scixTitlePlain("PM&amp; <sub>2.5</sub>")).toBe("PM& 2.5");
    expect(scixTitlePlain("&amp;lt;p&amp;gt;")).toBe("&lt;p&gt;");
    expect(scixTitlePlain("&amp;amp;lt;p&amp;amp;gt;")).toBe("&amp;lt;p&amp;gt;");
  });
});
