import { useEffect, useState } from "react";
import { limitationsFor } from "@/lib/ai-brief";
import { pageCopy, type PageId } from "@/lib/site-pages";
import { SiteFooter, SiteMenu } from "@/components/SiteMenu";

function storedLang(): "en" | "fr" {
  try {
    const value = localStorage.getItem("bi.lang");
    if (value === "fr" || value === "en") return value;
  } catch {
    /* storage disabled */
  }
  return "en";
}

export function InfoPage({ pageId }: { pageId: PageId }) {
  const [lang, setLang] = useState<"en" | "fr">("en");
  const copy = pageCopy(pageId, lang);
  const modules = copy.sections.filter((section) => section.anchor);
  const width = pageId === "methods" ? "max-w-4xl" : "max-w-3xl";
  useEffect(() => {
    const next = storedLang();
    setLang(next);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = copy.documentTitle;
  }, [lang, copy.documentTitle]);
  const choose = (next: "en" | "fr") => {
    setLang(next);
    try {
      localStorage.setItem("bi.lang", next);
    } catch {
      /* storage disabled */
    }
  };
  return (
    <div className="min-h-screen bg-m-canvas text-m-fg font-ui antialiased">
      <header className="border-b border-m-line bg-m-shell py-3">
        <div className={`mx-auto flex ${width} flex-wrap items-center justify-between gap-3 px-4`}>
          <a href="/" className="font-heading text-sm font-semibold">
            Blue Intelligence
            <span className="ml-2 font-normal text-m-fg3">
              {lang === "fr" ? "· Landfall Ledger" : "· Landfall Ledger"}
            </span>
          </a>
          <SiteMenu
            lang={lang}
            placement="header"
            currentPath={`/${pageId}`}
            showLanguage
            onLanguage={choose}
          />
        </div>
      </header>
      <main className={`mx-auto ${width} px-4 pt-12 pb-16`}>
        <h1
          className="text-[32px] leading-10 font-semibold tracking-[-0.02em]"
          data-testid={`page-${pageId}`}
        >
          {copy.title}
        </h1>
        <p className="mt-4 max-w-[65ch] text-[16px] leading-7 text-m-fg2">{copy.description}</p>
        {modules.length > 0 && (
          <nav
            aria-label={lang === "fr" ? "Modules scientifiques" : "Science modules"}
            className="mt-6 flex flex-wrap gap-2"
          >
            {modules.map(({ anchor, heading }) => (
              <a
                key={anchor}
                href={`#${anchor}`}
                aria-label={heading}
                title={heading}
                className="rounded border border-m-line px-2.5 py-1.5 text-sm text-m-accent-fg hover:bg-m-raised"
              >
                {anchor === "tsunami" ? "Tsunami" : anchor?.toUpperCase()}
              </a>
            ))}
          </nav>
        )}
        {copy.sections.map((section) => (
          <section
            id={section.anchor}
            key={section.anchor ?? section.heading}
            className="mt-10 scroll-mt-4"
          >
            <h2 className="text-[18px] leading-7 font-semibold tracking-[-0.01em]">
              {section.heading}
            </h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph} className="mt-3 max-w-[65ch] text-[15px] leading-7 text-m-fg2">
                {paragraph}
              </p>
            ))}
            {section.formula && (
              <div className="mt-4 rounded-md border border-m-line bg-m-shell p-4">
                <div className="space-y-2 border-b border-m-line pb-3">
                  {section.formula.equations.map((equation) => (
                    <code key={equation} className="block break-words font-mono text-sm">
                      {equation}
                    </code>
                  ))}
                </div>
                <dl className="mt-3 space-y-3 text-sm leading-6">
                  <div>
                    <dt className="font-semibold">
                      {lang === "fr" ? "Paramètres et unités" : "Parameters and units"}
                    </dt>
                    <dd className="text-m-fg2">{section.formula.parameters}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold">
                      {lang === "fr" ? "Limites et données manquantes" : "Limits and missing data"}
                    </dt>
                    <dd className="text-m-fg2">{section.formula.limits}</dd>
                  </div>
                </dl>
                {section.formula.manifest && (
                  <details className="mt-3 text-sm">
                    <summary className="cursor-pointer">
                      {lang === "fr" ? "Manifeste de l’archive" : "Archive manifest"}
                    </summary>
                    <ul className="mt-2 space-y-1 font-mono">
                      {section.formula.manifest.map((path) => (
                        <li key={path}>{path}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}
            {section.links && (
              <ul className="mt-3 space-y-1 text-sm">
                {section.links.map((link) => (
                  <li key={link.href}>
                    <a className="text-m-accent-fg hover:underline" href={link.href}>
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
        {pageId === "ai-disclosure" && (
          <section className="mt-8">
            <h2 className="font-heading text-xl font-semibold">
              {lang === "fr" ? "Limites affichées avec le résumé" : "Limits shown with the brief"}
            </h2>
            <ul
              className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-m-fg2"
              data-testid="ai-disclosure-limits"
            >
              {limitationsFor(lang).map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        )}
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
