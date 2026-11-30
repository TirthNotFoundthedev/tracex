import { Button, Loading, Message, TextField } from "@tracex/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";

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
  const [missing, setMissing] = useState({ userId: false, code: false, password: false });
  const headingRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const focusField = (name: string) =>
    formRef.current?.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.focus();

  // The form replaced the page that had focus, so focus starts on its heading.
  useEffect(() => headingRef.current?.focus(), []);
  // After a weak password the field was cleared; focus it so the error is read there.
  useEffect(() => {
    if (weak) focusField("new-password");
  }, [weak]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (working) return;
    const empty = {
      userId: userId.trim() === "",
      code: code.trim() === "",
      password: password === "",
    };
    setProblem(undefined);
    setWeak(false);
    setMissing(empty);
    if (empty.userId || empty.code || empty.password) {
      focusField(empty.userId ? "username" : empty.code ? "setup-code" : "new-password");
      return;
    }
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
      <h2 ref={headingRef} tabIndex={-1}>
        {t("setup.title", lang)}
      </h2>
      <p>{t("setup.intro", lang)}</p>
      <form ref={formRef} onSubmit={(event) => void submit(event)} noValidate>
        {problem ? <Message kind="error">{t(problem, lang)}</Message> : null}
        <TextField
          label={t("setup.userId", lang)}
          name="username"
          error={missing.userId ? t("setup.missingUserId", lang) : undefined}
          value={userId}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(value) => {
            setUserId(value);
            setMissing((m) => ({ ...m, userId: false }));
          }}
        />
        <TextField
          label={t("setup.code", lang)}
          hint={t("setup.codeHint", lang)}
          name="setup-code"
          error={missing.code ? t("setup.missingCode", lang) : undefined}
          value={code}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(value) => {
            setCode(value);
            setMissing((m) => ({ ...m, code: false }));
          }}
        />
        <TextField
          label={t("setup.newPassword", lang)}
          hint={t("setup.passwordHint", lang)}
          name="new-password"
          error={
            missing.password
              ? t("setup.missingPassword", lang)
              : weak
                ? t("setup.weak", lang)
                : undefined
          }
          type={shown ? "text" : "password"}
          value={password}
          autoComplete="new-password"
          onChange={(value) => {
            setPassword(value);
            setMissing((m) => ({ ...m, password: false }));
          }}
        />
        <Button
          aria-label={t(shown ? "signIn.hideLabel" : "signIn.showLabel", lang)}
          onClick={() => setShown((value) => !value)}
        >
          {t(shown ? "signIn.hide" : "signIn.show", lang)}
        </Button>
        {working ? <Loading label={t("setup.working", lang)} /> : null}
        <Button type="submit" variant="primary" disabled={working}>
          {t("setup.submit", lang)}
        </Button>
        <Button onClick={onBack}>{t("setup.back", lang)}</Button>
      </form>
    </>
  );
}
