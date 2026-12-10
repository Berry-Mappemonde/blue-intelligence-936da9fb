import { useState } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import RulesPanel from "./RulesPanel";

const rule = {
  id: "formalities.wpi_proximity_km",
  value: 1,
  interval: [0.5, 2],
  numeric: "float",
  vary: true,
  group: "budget",
  title: { en: "Proximity", fr: "Proximité" },
};

const catalog = {
  rules: [rule],
  groups: [{ id: "budget", en: "Budget", fr: "Budget" }],
  profiles: {
    cdc_default: { label: { en: "Default" }, hint: { en: "Hint" }, overrides: {} },
    strict: { label: { en: "Strict" }, hint: { en: "Hint" }, overrides: {} },
    recall: { label: { en: "Recall" }, hint: { en: "Hint" }, overrides: {} },
  },
};

const copy = {
  rulesOutOfInterval: "Stay within [{lo}, {hi}]",
  rulesProfileDefault: "Default",
  rulesProfileDefaultHint: "Hint",
  rulesProfileStrict: "Strict",
  rulesProfileStrictHint: "Hint",
  rulesProfileRecall: "Recall",
  rulesProfileRecallHint: "Hint",
  rulesCustom: "Custom",
};

function Panel() {
  const [values, setValues] = useState({ [rule.id]: rule.value });
  const [errors, setErrors] = useState({});
  const [profile, setProfile] = useState("cdc_default");
  return (
    <RulesPanel
      t={(key) => copy[key] ?? key}
      lang="en"
      mode="science"
      catalog={catalog}
      values={values}
      setValues={setValues}
      profile={profile}
      lastProfile="cdc_default"
      onSelectProfile={(next) => setProfile(next ?? "cdc_default")}
      errors={errors}
      setErrors={setErrors}
      onSaveDefaults={async () => {}}
    />
  );
}

describe("Rules number box", () => {
  afterEach(() => cleanup());

  it("keeps 0.5 and 0,5, flags a lone minus and an empty box, then blur restores the last number", async () => {
    const user = userEvent.setup({ delay: null });
    render(<Panel />);
    const box = screen.getByRole("spinbutton");
    expect(box).toHaveValue("1");

    async function typeKept(text) {
      await user.clear(box);
      let typed = "";
      for (const ch of text) {
        typed += ch;
        await user.type(box, ch);
        expect(box).toHaveValue(typed);
      }
    }

    await typeKept("0.5");
    expect(screen.queryByText("Stay within [0.5, 2]")).toBeNull();

    await typeKept("0,5");
    expect(box).toHaveValue("0,5");
    expect(screen.queryByText("Stay within [0.5, 2]")).toBeNull();

    await user.keyboard("{ArrowUp}");
    expect(box).toHaveValue("0.51");

    await user.clear(box);
    await user.type(box, "-");
    expect(box).toHaveValue("-");
    expect(screen.getByText("Stay within [0.5, 2]")).toBeInTheDocument();

    await user.clear(box);
    expect(box).toHaveValue("");
    expect(screen.getByText("Stay within [0.5, 2]")).toBeInTheDocument();

    await user.tab();
    expect(box).toHaveValue("0.51");
    expect(screen.queryByText("Stay within [0.5, 2]")).toBeNull();
  });
});

const textRule = {
  id: "note.label",
  value: "abc",
  vary: true,
  group: "budget",
  title: { en: "Note", fr: "Note" },
};

const textCatalog = {
  rules: [textRule],
  groups: [{ id: "budget", en: "Budget", fr: "Budget" }],
  profiles: {
    cdc_default: { label: { en: "Default" }, hint: { en: "Hint" }, overrides: {} },
    strict: { label: { en: "Strict" }, hint: { en: "Hint" }, overrides: {} },
    recall: { label: { en: "Recall" }, hint: { en: "Hint" }, overrides: {} },
  },
};

function TextPanel() {
  const [values, setValues] = useState({ [textRule.id]: textRule.value });
  const [errors, setErrors] = useState({});
  const [profile, setProfile] = useState("cdc_default");
  return (
    <RulesPanel
      t={(key) => copy[key] ?? key}
      lang="en"
      mode="science"
      catalog={textCatalog}
      values={values}
      setValues={setValues}
      profile={profile}
      lastProfile="cdc_default"
      onSelectProfile={(next) => setProfile(next ?? "cdc_default")}
      errors={errors}
      setErrors={setErrors}
      onSaveDefaults={async () => {}}
    />
  );
}

describe("Rules text box", () => {
  afterEach(() => cleanup());

  it("stores a typed string on a text rule", async () => {
    const user = userEvent.setup({ delay: null });
    render(<TextPanel />);
    const box = screen.getByRole("textbox");
    expect(box).toHaveValue("abc");

    await user.clear(box);
    await user.type(box, "xyz");
    expect(box).toHaveValue("xyz");
    expect(screen.queryByText(/Stay within/)).toBeNull();
  });
});
