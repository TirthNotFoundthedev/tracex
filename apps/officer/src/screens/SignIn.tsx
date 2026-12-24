import { Button, Loading, Message, TextField, TopBar } from "@tracex/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";

import type { Session } from "../api/session";
import { messageKeyFor, textForKey, type FailureKey } from "../api/resultKeys";
import { t, type Language, type MessageKey } from "../i18n";
import { SetPassword } from "./SetPassword";

/** O1. On success the session publishes the user and the app shows the next screen. */
export function SignIn({
  session,
  lang,
  setLang,
  sessionEnded,
  needed = false,
}: {
  session: Session;
  lang: Language;
  setLang: (lang: Language) => void;
  sessionEnded: boolean;
  /** The address asks for a page behind sign-in: say so, and that sign-in returns to it. */
  needed?: boolean;
}) {
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<FailureKey>();
  const [view, setView] = useState<"signIn" | "setup">("signIn");
  const [passwordSet, setPasswordSet] = useState(false);
  const tt = (key: MessageKey) => t(key, lang);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const switched = useRef(false);

  // Coming back from the set-password form removed the button that had focus: start on the heading.
  useEffect(() => {
    if (view === "signIn" && switched.current) headingRef.current?.focus();
  }, [view]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (working) return;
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
    setProblem(result.kind === "badCredentials" ? "signIn.error" : messageKeyFor(result));
  }

  if (view === "setup") {
    return (
      <>
        <TopBar brand={tt("title")} onLanguageChange={setLang} />
        <main className="officer-page officer-page--form">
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
      </>
    );
  }

  return (
    <>
      <TopBar brand={tt("title")} onLanguageChange={setLang} />
      <main className="officer-page officer-page--form">
        <h1 className="officer-heading" ref={headingRef} tabIndex={-1}>
          {tt("signIn.title")}
        </h1>
        {passwordSet && !problem ? <Message kind="success">{tt("setup.done")}</Message> : null}
        {sessionEnded && !problem && !passwordSet ? (
          <Message kind="info">{tt("state.sessionEnded")}</Message>
        ) : null}
        {needed && !sessionEnded && !problem && !passwordSet ? (
          <Message kind="info">{tt("signIn.needed")}</Message>
        ) : null}
        {problem ? <Message kind="error">{textForKey(problem, lang)}</Message> : null}
        <form className="officer-form" onSubmit={(event) => void submit(event)} noValidate>
          <TextField
            label={tt("signIn.userId")}
            value={userId}
            onChange={setUserId}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
          />
          <div className="officer-password">
            <TextField
              label={tt("signIn.password")}
              type={shown ? "text" : "password"}
              value={password}
              onChange={setPassword}
              autoComplete="current-password"
            />
            <Button
              variant="secondary"
              aria-label={tt(shown ? "signIn.hideLabel" : "signIn.showLabel")}
              onClick={() => setShown((value) => !value)}
            >
              {tt(shown ? "signIn.hide" : "signIn.show")}
            </Button>
          </div>
          {working ? <Loading label={tt("signIn.working")} /> : null}
          <Button type="submit" variant="primary" disabled={working}>
            {tt("signIn.submit")}
          </Button>
        </form>
        <p className="tx-body">{tt("signIn.forgot")}</p>
        <Button
          variant="secondary"
          onClick={() => {
            setProblem(undefined);
            setPasswordSet(false);
            setView("setup");
          }}
        >
          {tt("signIn.setPassword")}
        </Button>
      </main>
    </>
  );
}
