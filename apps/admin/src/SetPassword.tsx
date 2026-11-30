import { Button, Message, TextField } from "@tracex/ui";
import { useState, type FormEvent } from "react";

import { authFailureKey } from "./api/resultKeys";
import type { Session } from "./api/session";
import { t, type AnyMessageKey, type Language } from "./i18n";

interface SetPasswordProps {
  session: Session;
  lang: Language;
  initialUserId: string;
  /** Called after success with the user ID only, so sign-in can show it. */
  onDone: (userId: string) => void;
  onBack: () => void;
}

/**
 * First password with a setup code (TIR-115). The code and the password live only in this form's state: they
 * are sent once to POST /auth/setup, then cleared. They are never put in storage, in the address or in a log.
 */
export function SetPassword({ session, lang, initialUserId, onDone, onBack }: SetPasswordProps) {
  const [userId, setUserId] = useState(initialUserId);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<AnyMessageKey | undefined>(undefined);
  const [weak, setWeak] = useState(false);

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
    setProblem(result.kind === "badCredentials" ? "setup.error" : authFailureKey(result));
  }

  return (
    <>
      <h2>{t("setup.title", lang)}</h2>
      <p>{t("setup.intro", lang)}</p>
      <form onSubmit={(event) => void submit(event)} noValidate>
        {problem ? <Message kind="error">{t(problem, lang)}</Message> : null}
        <TextField
          label={t("setup.userId", lang)}
          value={userId}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          onChange={setUserId}
        />
        <TextField
          label={t("setup.code", lang)}
          hint={t("setup.codeHint", lang)}
          value={code}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={setCode}
        />
        <TextField
          label={t("setup.newPassword", lang)}
          hint={t("setup.passwordHint", lang)}
          error={weak ? t("setup.weak", lang) : undefined}
          type={shown ? "text" : "password"}
          value={password}
          autoComplete="new-password"
          onChange={setPassword}
        />
        <Button onClick={() => setShown((value) => !value)}>
          {t(shown ? "signIn.hide" : "signIn.show", lang)}
        </Button>
        <Button type="submit" variant="primary" disabled={working}>
          {t(working ? "setup.working" : "setup.submit", lang)}
        </Button>
        <Button onClick={onBack}>{t("setup.back", lang)}</Button>
      </form>
    </>
  );
}
