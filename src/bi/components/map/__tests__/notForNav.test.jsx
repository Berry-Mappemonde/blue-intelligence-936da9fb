import {
  NOT_FOR_NAV_STORAGE_KEY,
  disclaimerFingerprint,
  notForNavAcceptanceText,
  readNotForNavAccepted,
  siteEntryNeedsAccept,
  writeNotForNavAccepted,
} from "../notForNav";
import { DICT, makeT } from "../../../i18n";

function memStore() {
  const bag = {};
  return {
    getItem: (k) => (k in bag ? bag[k] : null),
    setItem: (k, v) => {
      bag[k] = String(v);
    },
  };
}

describe("notForNav", () => {
  test("without acceptance, the site stays closed", () => {
    expect(siteEntryNeedsAccept(false)).toBe(true);
    expect(siteEntryNeedsAccept(true)).toBe(false);
  });

  test("persists version + fingerprint; a new text asks again", () => {
    const store = memStore();
    writeNotForNavAccepted(store, "This map is not for navigating", "body v1");
    expect(readNotForNavAccepted(store, "This map is not for navigating", "body v1")).toBe(true);
    expect(readNotForNavAccepted(store, "This map is not for navigating", "body v2")).toBe(false);
    expect(store.getItem(NOT_FOR_NAV_STORAGE_KEY)).toContain("textKey");
    expect(disclaimerFingerprint("a", "b")).not.toBe(disclaimerFingerprint("a", "c"));
  });

  test("one acceptance covers every UI language", () => {
    const store = memStore();
    const text = notForNavAcceptanceText(makeT);
    // Accepting in either language writes the same record, so switching
    // EN/FR and back never reopens the gate.
    writeNotForNavAccepted(store, text.title, text.body);
    expect(readNotForNavAccepted(store, text.title, text.body)).toBe(true);
    expect(text.title).toContain(makeT("en")("notForNavTitle"));
    expect(text.title).toContain(makeT("fr")("notForNavTitle"));
    expect(text.body).toContain(makeT("fr")("notForNavBody"));
    // The record is not the old single-language one, which reopened on every switch.
    const en = makeT("en");
    const fr = makeT("fr");
    const combined = disclaimerFingerprint(text.title, text.body);
    expect(combined).not.toBe(disclaimerFingerprint(en("notForNavTitle"), en("notForNavBody")));
    expect(combined).not.toBe(disclaimerFingerprint(fr("notForNavTitle"), fr("notForNavBody")));
    // Same record whichever language the user accepted in.
    expect(notForNavAcceptanceText(makeT)).toEqual(text);
  });

  test("changing the wording in any language still asks again", () => {
    const store = memStore();
    const before = notForNavAcceptanceText(makeT);
    writeNotForNavAccepted(store, before.title, before.body);
    const editedFr = (lang) => (key) =>
      lang === "fr" && key === "notForNavBody"
        ? `${DICT.fr.notForNavBody} (révisé)`
        : makeT(lang)(key);
    const after = notForNavAcceptanceText(editedFr);
    expect(readNotForNavAccepted(store, after.title, after.body)).toBe(false);
  });
});
