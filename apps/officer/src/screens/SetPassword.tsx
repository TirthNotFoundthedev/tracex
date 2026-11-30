import { Button, Loading, Message, TextField } from "@tracex/ui";
import { useState, type FormEvent } from "react";

import type { Session } from "../api/session";
import { messageKeyFor, textForKey, type FailureKey } from "../api/resultKeys";
import { t, type Language, type MessageKey } from "../i18n";

/**
 * First password with a setup code (TIR-115). The code and the password live only in this form's state: they
 * are sent once to POST /auth/setup, then cleared. They are never put in storage, in the address or in a log.
 */
export function SetPassword({
  session,
  lang,
  initialUserId,
  onDone,
  onBack,
}: {
  session: Session;
  lang: Language;
  initialUserId: string;
  /** Called after success with the user ID only, so sign-in can show it. */
  onDone: (userId: string) => void;
  onBack: () => void;
}) {
  const [userId, setUserId] = useState(initialUserId);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<FailureKey>();
  const [weak, setWeak] = useState(false);
  const tt = (key: MessageKey) => t(key, lang);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (working) return;
    if (userId.trim() === "" || code.trim() === "" || password === "") {
      setWeak(false);
      setProblem("setup.missing");
      return;
    }
    setProblem(undefined);
    setWeak(false);
    setWorking(true);
    const result = await session.setupPassword(userId.trim(), code.trim(), password);
    setWorking(false);
    if (result.kind === "ok") {
      setCode("");
      setPassword("");
      onDone(userId.trim());
      return;
    }
    setPassword("");
    if (result.kind === "invalid" && result.fieldErrors.some((e) => e.field === "new_password")) {
      // The code was accepted and is still good, so only the password is cleared.
      setWeak(true);
      return;
    }
    setCode("");
    setProblem(result.kind === "badCredentials" ? "setup.error" : messageKeyFor(result));
  }

  return (
    <>
      <h2 className="officer-heading">{tt("setup.title")}</h2>
      <p className="tx-body">{tt("setup.intro")}</p>
      {problem ? <Message kind="error">{textForKey(problem, lang)}</Message> : null}
      <form className="officer-form" onSubmit={(event) => void submit(event)} noValidate>
        <TextField
          label={tt("setup.userId")}
          value={userId}
          onChange={setUserId}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
        />
        <TextField
          label={tt("setup.code")}
          hint={tt("setup.codeHint")}
          value={code}
          onChange={setCode}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        <div className="officer-password">
          <TextField
            label={tt("setup.newPassword")}
            hint={tt("setup.passwordHint")}
            error={weak ? tt("setup.weak") : undefined}
            type={shown ? "text" : "password"}
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
          />
          <Button variant="secondary" onClick={() => setShown((value) => !value)}>
            {tt(shown ? "signIn.hide" : "signIn.show")}
          </Button>
        </div>
        {working ? <Loading label={tt("setup.working")} /> : null}
        <Button type="submit" variant="primary" disabled={working}>
          {tt("setup.submit")}
        </Button>
        <Button variant="secondary" onClick={onBack}>
          {tt("setup.back")}
        </Button>
      </form>
    </>
  );
}
