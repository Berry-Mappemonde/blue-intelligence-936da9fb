import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  CertifiedClearance,
  MarinaDetails,
  OfficeDetails,
  ProjectDetails,
  PublishedAiDisclosure,
} from "../CertifiedFields";

describe("BI V3 cards", () => {
  it("renders published official evidence, clearance points, formalities and the brief disclosure", () => {
    const properties = {
      confidence_level: "C4",
      official_evidence: {
        quote: "Report to the harbour office on arrival.",
        url: "https://authority.example/arrival",
        act_title: "Arrival notice",
        verified_at: "2026-11-30",
      },
      clearance_points: [
        {
          lat: 0,
          lon: -66,
          coord_source: "Survey",
          opening_hours: "08:00–16:00",
          quote: "Use the main desk.",
          source: "https://authority.example/desk",
        },
      ],
      formalities_details: {
        documents: ["Passport", "Registration"],
        fees: 0,
        opening_hours: "Mon–Fri",
        last_checked: "2026-11-29",
      },
      ai_disclosure: "AI assisted extraction. Checked by the publisher.",
      value_provenance: {
        clearance_points: "measured",
        formalities_details: { fees: { kind: "computed" } },
      },
    };
    render(
      <>
        <CertifiedClearance properties={properties} lang="en" />
        <PublishedAiDisclosure properties={properties} lang="en" />
      </>,
    );
    expect(screen.getByText("BI V3 · C4")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Arrival notice" })).toHaveAttribute(
      "href",
      properties.official_evidence.url,
    );
    expect(screen.getByText(properties.official_evidence.quote)).toBeInTheDocument();
    expect(screen.getByText(/Verified · 2026-11-30/)).toBeInTheDocument();
    expect(screen.getByText(/08:00–16:00/)).toBeInTheDocument();
    expect(screen.getByText(/Passport · Registration/)).toBeInTheDocument();
    expect(screen.getByText(/Mon–Fri/)).toBeInTheDocument();
    expect(screen.getByText(/2026-11-29/)).toBeInTheDocument();
    expect(screen.getByText(/AI assisted extraction/)).toBeInTheDocument();
    expect(screen.getByText("measured")).toBeInTheDocument();
    expect(screen.getByText("computed")).toBeInTheDocument();
  });

  it("pairs any published draft with a disclaimer and suppresses an explicitly unavailable draft", () => {
    const properties = {
      confidence_level: "M2",
      canal_vhf: 16,
      tirant_eau_max_metres: 3.2,
      places_visiteurs: 0,
      services_disponibles: ["Water"],
    };
    const { rerender } = render(<MarinaDetails properties={properties} lang="en" />);
    expect(screen.getByText(/3.2 m/)).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("This is not a hydrographic chart.");
    expect(screen.getByText(/Water/)).toBeInTheDocument();
    rerender(
      <MarinaDetails
        properties={{ ...properties, not_hydrographic_chart: "Check official charts." }}
        lang="en"
      />,
    );
    expect(screen.getByRole("note")).toHaveTextContent("Check official charts.");
    rerender(
      <MarinaDetails
        properties={{ ...properties, value_provenance: { tirant_eau_max_metres: "unavailable" } }}
        lang="en"
      />,
    );
    expect(screen.queryByText(/3.2 m/)).toBeNull();
    expect(screen.getByText("unavailable")).toBeInTheDocument();
  });

  it("renders office details and each project site, preserving a published false", () => {
    render(
      <>
        <OfficeDetails
          properties={{
            confidence_level: "O2",
            telephone: "+1 555 0100",
            canal_vhf: "16",
            opening_hours: "24/7",
            has_clearance_desk: false,
            official_site: "https://office.example/",
          }}
          lang="en"
          showContact
        />
        <ProjectDetails
          properties={{
            confidence_level: "P2",
            period: "2023–2026",
            sites: [
              { name: "North Bay", lat: 0 },
              { name: "South Bay", lon: 0 },
            ],
            value_provenance: { sites: "user_input" },
          }}
          lang="en"
        />
      </>,
    );
    expect(screen.getByText("BI V3 · O2")).toBeInTheDocument();
    expect(screen.getByText(/\+1 555 0100/)).toBeInTheDocument();
    expect(screen.getByText(/24\/7/)).toBeInTheDocument();
    expect(screen.getByText("Clearance desk").parentElement).toHaveTextContent(
      "Clearance desk · No",
    );
    expect(screen.getByRole("link", { name: "https://office.example/" })).toBeInTheDocument();
    expect(screen.getByText("BI V3 · P2")).toBeInTheDocument();
    expect(screen.getByText(/2023–2026/)).toBeInTheDocument();
    const sites = within(screen.getByText("Project sites").parentElement).getAllByRole("listitem");
    expect(sites[0]).toHaveTextContent("North Bay");
    expect(sites[1]).toHaveTextContent("South Bay");
  });

  it("adds no markup for legacy data without any V3 fields", () => {
    const properties = { name: "Legacy", confidence: 0.8, svc: { water: true } };
    const { container } = render(
      <>
        <CertifiedClearance properties={properties} lang="en" />
        <MarinaDetails properties={properties} lang="en" />
        <OfficeDetails properties={properties} lang="en" showContact />
        <ProjectDetails properties={properties} lang="en" />
        <PublishedAiDisclosure properties={properties} lang="en" />
      </>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("Project sites shown to visitors", () => {
  const properties = {
    confidence_level: "P2",
    sites: [
      {
        name: "Road Town reef",
        location: "Tortola",
        lat: 18.42,
        lon: -64.62,
        verdict: "site_ok",
        geo_source: "review",
        evidence: "operator review",
        site_ok: true,
        site_id: "s-1",
        description: "Seagrass restoration plot",
        country: "BVI",
      },
      { name: "Hope Spot", "geo source": "review", "Geo-Source": "manual" },
      { verdict: "site_ok", geo_source: "review", evidence: "operator review" },
      "Free-text site",
    ],
  };

  it("drops internal review keys and keeps every other published site key", () => {
    render(<ProjectDetails properties={properties} lang="en" />);
    const items = within(screen.getByText("Project sites").parentElement).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0].textContent).toBe(
      "Name — Road Town reef · Location — Tortola · Latitude — 18.42 · Longitude — -64.62 · description — Seagrass restoration plot · country — BVI",
    );
    expect(items[1].textContent).toBe("Name — Hope Spot");
    expect(items[2].textContent).toBe("Free-text site");
    const card = screen.getByText("Project sites").parentElement.textContent;
    expect(card).not.toMatch(
      /verdict|site_ok|geo source|geo-source|evidence|operator review|site id|s-1|manual/i,
    );
  });

  it("uses French labels for the same whitelist", () => {
    render(<ProjectDetails properties={properties} lang="fr" />);
    const items = within(screen.getByText("Sites du projet").parentElement).getAllByRole(
      "listitem",
    );
    expect(items[0].textContent).toBe(
      "Nom — Road Town reef · Lieu — Tortola · Latitude — 18.42 · Longitude — -64.62 · description — Seagrass restoration plot · country — BVI",
    );
    expect(screen.getByText("Sites du projet").parentElement.textContent).not.toMatch(
      /verdict|site_ok|geo source|evidence/i,
    );
  });
});
