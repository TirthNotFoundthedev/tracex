import { Button, Loading, Message, SideNav, TopBar } from "@tracex/ui";
import { useCallback, useEffect, useRef, useState } from "react";

import type { AdminApi } from "./api";
import { messageKeyFor, type FailureResult } from "./api/resultKeys";
import type { components } from "./api/schema";
import { areaWords, type AreaNames } from "./areaWords";
import { t, type AnyMessageKey, type Language } from "./i18n";
import { entryForPath, graphEntryForPath, navFor, type PageId } from "./nav";
import { usePath } from "./router";

import { ApprovalsPage } from "./pages/ApprovalsPage";
import { AuditPage } from "./pages/AuditPage";
import { GraphPage } from "./pages/GraphPage";
import { MatchingPage } from "./pages/MatchingPage";
import { ReviewQueuePage } from "./pages/ReviewQueuePage";
import { ThresholdsPage } from "./pages/ThresholdsPage";
import { UsersPage } from "./pages/UsersPage";
import { UploadPage } from "./pages/UploadPage";

type User = components["schemas"]["User"];

type Me =
  | { state: "loading" }
  | { state: "ready"; user: User; names: AreaNames }
  | { state: "failed"; result: FailureResult };

/** The menu names a section in a word; the page says what it is for. Each page has this one title. */
const PAGE_TITLE: Record<PageId, AnyMessageKey> = {
  upload: "upload.title",
  matching: "matching.title",
  reviewQueue: "queue.title",
  approvals: "approvals.title",
  users: "users.title",
  audit: "audit.title",
  thresholds: "thresholds.title",
  graph: "graphPage.title",
};

interface ShellProps {
  api: AdminApi;
  lang: Language;
  onLanguageChange: (lang: Language) => void;
  /** Called before the session ends because the person chose Sign out. */
  onSignOutChosen?: () => void;
}

/**
 * Signed-in frame: header, role-based left navigation and the page area. The role comes from GET /me, not
 * from the sign-in answer. Hiding a menu item is a convenience only; each page still handles the API saying no.
 */
export function Shell({ api, lang, onLanguageChange, onSignOutChosen }: ShellProps) {
  const { path, search, navigate, replace } = usePath();
  const [me, setMe] = useState<Me>({ state: "loading" });
  // Only a phone uses this: below 40em the section list sits behind a "Menu" button.
  const [menuOpen, setMenuOpen] = useState(false);
  const toggleBox = useRef<HTMLDivElement>(null);
  // The list is hidden when the menu closes, so focus goes back to the Menu button instead of the page top.
  const closeMenu = () => {
    setMenuOpen(false);
    toggleBox.current?.querySelector("button")?.focus();
  };

  const load = useCallback(async () => {
    setMe({ state: "loading" });
    const result = await api.client.getMe();
    if (result.kind !== "ok") {
      // A dead session already moved the app back to sign-in; the rest show their message here.
      setMe({ state: "failed", result });
      return;
    }
    const user = result.data;
    // The area words come from the one helper the Users list and Approvals also use.
    const districts = new Map<string, string>();
    const states = new Map<string, string>();
    const coverage = user.coverage;
    const lists =
      (coverage?.state_ids.length ?? 0) + (coverage?.district_ids.length ?? 0) > 0 &&
      coverage?.all_states !== true;
    if (user.district_id || lists) {
      const places = await api.client.listJurisdictions();
      if (places.kind === "ok") {
        for (const state of places.data.items) {
          states.set(state.state_id, state.name);
          for (const district of state.districts)
            districts.set(district.district_id, district.name);
        }
      }
    }
    setMe({ state: "ready", user, names: { districts, states } });
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const user = me.state === "ready" ? me.user : undefined;
  const entries = user ? navFor(user.role) : [];
  // An administrator who opens the graph address gets a plain "not available" page, not a silent redirect.
  const current = user
    ? (entryForPath(user.role, path) ?? graphEntryForPath(user.role, path))
    : undefined;
  const first = entries[0];

  // A path this role has no menu item for goes to its first page.
  useEffect(() => {
    if (first && !current) replace(first.path);
  }, [first, current, replace]);

  const signOut = () => {
    onSignOutChosen?.();
    void api.session.signOut();
  };

  if (me.state !== "ready") {
    return (
      <>
        <TopBar brand={t("title", lang)} onLanguageChange={onLanguageChange} onSignOut={signOut} />
        <main className="admin-main">
          <h1 className="tx-sr-only">{t("title", lang)}</h1>
          {me.state === "loading" ? (
            <Loading label={t("shell.loadingUser", lang)} />
          ) : (
            <Message
              kind="error"
              action={<Button onClick={() => void load()}>{t("state.tryAgain", lang)}</Button>}
            >
              {t(messageKeyFor(me.result), lang)}
            </Message>
          )}
        </main>
      </>
    );
  }

  // The same words as the Users list and Approvals: they all call areaWords.
  const area = areaWords(
    { districtId: me.user.district_id, coverage: me.user.coverage },
    me.names,
    lang,
  ).text;
  const header = {
    userName: me.user.display_name,
    jurisdiction: area,
    onSignOut: signOut,
  };

  if (entries.length === 0 || !current) {
    return (
      <>
        <TopBar brand={t("title", lang)} onLanguageChange={onLanguageChange} {...header} />
        <main className="admin-main">
          <h1 className="tx-sr-only">{t("title", lang)}</h1>
          {entries.length === 0 ? (
            <Message kind="info">
              <span className="admin-block">{t("shell.notForRole", lang)}</span>
              <span className="admin-block">{t("shell.notForRole.next", lang)}</span>
            </Message>
          ) : null}
        </main>
      </>
    );
  }

  return (
    <>
      <TopBar brand={t("title", lang)} onLanguageChange={onLanguageChange} {...header} />
      <div className="admin-frame">
        <div
          className="admin-menu"
          data-open={menuOpen ? "true" : "false"}
          onKeyDown={(event) => {
            if (event.key === "Escape" && menuOpen) closeMenu();
          }}
        >
          <div className="admin-menu__toggle" ref={toggleBox}>
            <Button
              icon="list"
              aria-expanded={menuOpen}
              aria-controls="admin-menu-list"
              onClick={() => setMenuOpen((open) => !open)}
            >
              {t("shell.menu", lang)}
            </Button>
          </div>
          <div id="admin-menu-list">
            <SideNav
              items={entries.map((entry) => ({
                id: entry.id,
                label: t(entry.labelKey, lang),
                icon: entry.icon,
              }))}
              currentId={current.id}
              onSelect={(id) => {
                const target = entries.find((entry) => entry.id === id);
                // Only the phone has an open menu to close; on a wide screen focus stays on the item.
                if (menuOpen) closeMenu();
                if (target) navigate(target.path);
              }}
            />
          </div>
        </div>
        <main className="admin-main" data-page={current.id}>
          <h1 className="tx-title">{t(PAGE_TITLE[current.id], lang)}</h1>
          {current.id === "upload" ? <UploadPage api={api} lang={lang} /> : null}
          {current.id === "matching" ? <MatchingPage api={api} lang={lang} /> : null}
          {current.id === "reviewQueue" ? (
            <ReviewQueuePage
              api={api}
              lang={lang}
              path={path}
              search={search}
              navigate={navigate}
            />
          ) : null}
          {current.id === "approvals" ? (
            <ApprovalsPage api={api} lang={lang} role={me.user.role} userId={me.user.user_id} />
          ) : null}
          {current.id === "thresholds" ? (
            <ThresholdsPage api={api} lang={lang} role={me.user.role} />
          ) : null}
          {current.id === "users" ? <UsersPage api={api} lang={lang} role={me.user.role} /> : null}
          {current.id === "audit" ? (
            <AuditPage
              api={api}
              lang={lang}
              role={me.user.role}
              selfId={me.user.user_id}
              selfName={me.user.display_name}
            />
          ) : null}
          {current.id === "graph" ? <GraphPage api={api} lang={lang} role={me.user.role} /> : null}
        </main>
      </div>
    </>
  );
}
