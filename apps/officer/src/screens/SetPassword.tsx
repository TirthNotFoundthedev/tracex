import { Button, Loading, Message, TextField } from "@tracex/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";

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
  const tt = (key: MessageKey) => t(key, lang);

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
    setProblem(result.kind === "badCredentials" ? "setup.error" : messageKeyFor(result));
  }

  return (
    <>
      <h2 className="officer-heading" ref={headingRef} tabIndex={-1}>
        {tt("setup.title")}
      </h2>
      <p className="tx-body">{tt("setup.intro")}</p>
      {problem ? <Message kind="error">{textForKey(problem, lang)}</Message> : null}
      <form
        className="officer-form"
        ref={formRef}
        onSubmit={(event) => void submit(event)}
        noValidate
      >
        <TextField
          label={tt("setup.userId")}
          name="username"
          error={missing.userId ? tt("setup.missingUserId") : undefined}
          value={userId}
          onChange={(value) => {
            setUserId(value);
            setMissing((m) => ({ ...m, userId: false }));
          }}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
        />
        <TextField
          label={tt("setup.code")}
          hint={tt("setup.codeHint")}
          name="setup-code"
          error={missing.code ? tt("setup.missingCode") : undefined}
          value={code}
          onChange={(value) => {
            setCode(value);
            setMissing((m) => ({ ...m, code: false }));
          }}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        <div className="officer-password">
          <TextField
            label={tt("setup.newPassword")}
            hint={tt("setup.passwordHint")}
            name="new-password"
            error={
              missing.password ? tt("setup.missingPassword") : weak ? tt("setup.weak") : undefined
            }
            type={shown ? "text" : "password"}
            value={password}
            onChange={(value) => {
              setPassword(value);
              setMissing((m) => ({ ...m, password: false }));
            }}
            autoComplete="new-password"
          />
          <Button
            variant="secondary"
            aria-label={tt(shown ? "signIn.hideLabel" : "signIn.showLabel")}
            onClick={() => setShown((value) => !value)}
          >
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
