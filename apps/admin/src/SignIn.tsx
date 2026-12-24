import { Button, Message, TextField } from "@tracex/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";

import type { Session } from "./api/session";
import { authFailureKey } from "./api/resultKeys";
import { t, type AnyMessageKey, type Language } from "./i18n";
import { SetPassword } from "./SetPassword";

interface SignInProps {
  session: Session;
  lang: Language;
  /** True after the session ended on its own (expired or refused), so the page says so. */
  sessionEnded: boolean;
  /** True when the address asks for a page other than the front page: the page says it opens after sign-in. */
  hasTarget?: boolean;
}

export function SignIn({ session, lang, sessionEnded, hasTarget = false }: SignInProps) {
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<AnyMessageKey | undefined>(undefined);
  const [view, setView] = useState<"signIn" | "setup">("signIn");
  const [passwordSet, setPasswordSet] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const switched = useRef(false);

  // Coming back from the set-password form removed the button that had focus: start on the heading.
  useEffect(() => {
    if (view === "signIn" && switched.current) headingRef.current?.focus();
  }, [view]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (userId.trim() === "" || password === "") {
      setProblem("signIn.missing");
      return;
    }
    setProblem(undefined);
    setWorking(true);
    const result = await session.signIn(userId.trim(), password);
    setWorking(false);
    if (result.kind === "ok") return;
    setPassword("");
    // A 429 on the sign-in call is the lockout; anywhere else it is a plain "busy" (see resultKeys).
    setProblem(result.kind === "badCredentials" ? "signIn.error" : authFailureKey(result));
  }

  const notice: AnyMessageKey | undefined =
    problem ?? (sessionEnded && !passwordSet ? "state.sessionEnded" : undefined);

  if (view === "setup") {
    return (
      <main className="admin-signin">
        <SetPassword
          session={session}
          lang={lang}
          initialUserId={userId}
          onDone={(name) => {
            setUserId(name);
            setPassword("");
            setProblem(undefined);
            setPasswordSet(true);
            switched.current = true;
            setView("signIn");
          }}
          onBack={() => {
            switched.current = true;
            setView("signIn");
          }}
        />
      </main>
    );
  }

  return (
    <main className="admin-signin">
      <h1 ref={headingRef} tabIndex={-1} className="admin-title">
        {t("signIn.title", lang)}
      </h1>
      {passwordSet && !problem ? <Message kind="success">{t("setup.done", lang)}</Message> : null}
      {hasTarget ? <p>{t("signIn.returnNote", lang)}</p> : null}
      <form onSubmit={(event) => void submit(event)} noValidate>
        {notice ? <Message kind="error">{t(notice, lang)}</Message> : null}
        <TextField
          label={t("signIn.userId", lang)}
          value={userId}
          autoComplete="username"
          onChange={setUserId}
        />
        <TextField
          label={t("signIn.password", lang)}
          type={shown ? "text" : "password"}
          value={password}
          autoComplete="current-password"
          onChange={setPassword}
        />
        <Button
          aria-label={t(shown ? "signIn.hideLabel" : "signIn.showLabel", lang)}
          onClick={() => setShown((value) => !value)}
        >
          {t(shown ? "signIn.hide" : "signIn.show", lang)}
        </Button>
        <Button type="submit" variant="primary" disabled={working}>
          {t(working ? "signIn.working" : "signIn.submit", lang)}
        </Button>
        <p>{t("signIn.forgot", lang)}</p>
        <Button
          onClick={() => {
            setProblem(undefined);
            setPasswordSet(false);
            setView("setup");
          }}
        >
          {t("signIn.setPassword", lang)}
        </Button>
      </form>
    </main>
  );
}
