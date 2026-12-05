import { SITE_LINKS } from "@/lib/site-pages";

export function SiteMenu({
  lang,
  placement,
  currentPath,
  showLanguage = false,
  onLanguage,
  compact = false,
}: {
  lang: "en" | "fr";
  placement: "header" | "footer";
  currentPath?: string;
  showLanguage?: boolean;
  onLanguage?: (lang: "en" | "fr") => void;
  /** Compact links for the map layers panel. */
  compact?: boolean;
}) {
  return (
    <nav
      className={`flex flex-wrap items-center gap-y-1 whitespace-normal text-m-fg2 ${compact ? "gap-x-2.5 text-[11px]" : "gap-x-3 text-xs"} ${placement === "header" ? "bi-info-nav col-span-full" : ""}`}
      aria-label={lang === "fr" ? "Pages Blue Intelligence" : "Blue Intelligence pages"}
      data-testid={`site-menu-${placement}`}
    >
      {SITE_LINKS.map((link) => (
        <a
          key={link.path}
          href={link.path}
          aria-current={currentPath === link.path ? "page" : undefined}
          className={`inline-flex ${compact ? "min-h-6" : "min-h-11"} items-center hover:text-m-fg hover:underline`}
        >
          {link.label[lang]}
        </a>
      ))}
      {showLanguage && (
        <span className="inline-flex items-center gap-1" role="group" aria-label="Language">
          {(["en", "fr"] as const).map((code) => (
            <button
              key={code}
              type="button"
              className="inline-flex min-h-11 items-center px-2 uppercase hover:text-m-fg"
              aria-pressed={lang === code}
              lang={code}
              onClick={() => onLanguage?.(code)}
            >
              {code}
            </button>
          ))}
        </span>
      )}
    </nav>
  );
}

export function SiteFooter({ lang }: { lang: "en" | "fr" }) {
  return (
    <footer
      className="shrink-0 border-t border-m-line bg-m-shell px-4 py-2 text-[12px] text-m-fg2"
      data-testid="site-footer"
    >
      <p className="mb-1">
        {lang === "fr"
          ? "Blue Intelligence par Berry-Mappemonde. Ne pas utiliser pour la navigation."
          : "Blue Intelligence by Berry-Mappemonde. Not for navigation."}
      </p>
      <SiteMenu lang={lang} placement="footer" />
    </footer>
  );
}
