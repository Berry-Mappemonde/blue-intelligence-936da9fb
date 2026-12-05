import { useEffect, useState } from "react";
import { limitationsFor } from "@/lib/ai-brief";
import { pageCopy, type PageId } from "@/lib/site-pages";
import { SiteFooter, SiteMenu } from "@/components/SiteMenu";

function storedLang(): "en" | "fr" {
  try {
    const value = localStorage.getItem("bi.lang");
    if (value === "fr" || value === "en") return value;
  } catch { /* storage disabled */ }
  return "en";
}

export function InfoPage({ pageId }: { pageId: PageId }) {
  const [lang, setLang] = useState<"en" | "fr">("en");
  const copy = pageCopy(pageId, lang);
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
    try { localStorage.setItem("bi.lang", next); } catch { /* storage disabled */ }
  };
  return (
    <div className="min-h-screen bg-m-canvas text-m-fg font-ui antialiased">
      <header className="border-b border-m-line bg-m-shell py-3">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4">
          <a href="/" className="font-heading text-sm font-semibold">
            Blue Intelligence
            <span className="ml-2 font-normal text-m-fg3">{lang === "fr" ? "· Landfall Ledger" : "· Landfall Ledger"}</span>
          </a>
          <SiteMenu lang={lang} placement="header" currentPath={`/${pageId}`} showLanguage onLanguage={choose} />
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 pt-12 pb-16">
        <h1 className="text-[32px] leading-10 font-semibold tracking-[-0.02em]" data-testid={`page-${pageId}`}>{copy.title}</h1>
        <p className="mt-4 max-w-[65ch] text-[16px] leading-7 text-m-fg2">{copy.description}</p>
        {copy.sections.map((section) => (
          <section key={section.heading} className="mt-10">
            <h2 className="text-[18px] leading-7 font-semibold tracking-[-0.01em]">{section.heading}</h2>
            {section.paragraphs.map((paragraph) => <p key={paragraph} className="mt-3 max-w-[65ch] text-[15px] leading-7 text-m-fg2">{paragraph}</p>)}
            {section.links && (
              <ul className="mt-3 space-y-1 text-sm">
                {section.links.map((link) => (
                  <li key={link.href}><a className="text-m-accent-fg hover:underline" href={link.href}>{link.label}</a></li>
                ))}
              </ul>
            )}
          </section>
        ))}
        {pageId === "ai-disclosure" && (
          <section className="mt-8">
            <h2 className="font-heading text-xl font-semibold">{lang === "fr" ? "Limites affichées avec le résumé" : "Limits shown with the brief"}</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-m-fg2" data-testid="ai-disclosure-limits">
              {limitationsFor(lang).map((item) => <li key={item}>{item}</li>)}
            </ul>
          </section>
        )}
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
