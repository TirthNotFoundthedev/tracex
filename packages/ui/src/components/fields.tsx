import {
  useId,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";

import { Button } from "./Button";
import { useUi } from "./context";
import { Icon } from "./Icon";

interface FieldShellProps {
  id: string;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  required?: boolean | undefined;
  children: ReactNode;
}

/** Label above, hint under it, the control, then the error beside the field in words. */
function FieldShell({ id, label, hint, error, required, children }: FieldShellProps) {
  const { t } = useUi();
  return (
    <div className="tx-field" data-invalid={error ? "true" : undefined}>
      <label className="tx-field__label" htmlFor={id}>
        {label}
        {required ? <span className="tx-field__mark"> {t("field.requiredMark")}</span> : null}
      </label>
      {hint ? (
        <p className="tx-field__hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
      {children}
      {error ? (
        <p className="tx-field__error" id={`${id}-error`}>
          <Icon name="problem" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

function describedBy(id: string, hint?: string, error?: string) {
  const ids = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean);
  return ids.length > 0 ? ids.join(" ") : undefined;
}

interface TextFieldBaseProps {
  label: string;
  hint?: string;
  /** Full sentence in words, e.g. "Please fill in: Reason." */
  error?: string;
  onChange?: (value: string) => void;
}

type OwnAttributes = "className" | "id" | "size" | "onChange";

/** A single line: every native input attribute works. */
export interface SingleLineTextFieldProps
  extends TextFieldBaseProps, Omit<InputHTMLAttributes<HTMLInputElement>, OwnAttributes> {
  multiline?: false;
}

/** Use for the access reason field only (a single, longer text). Takes the textarea's own attributes. */
export interface MultilineTextFieldProps
  extends TextFieldBaseProps, Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, OwnAttributes> {
  multiline: true;
}

export type TextFieldProps = SingleLineTextFieldProps | MultilineTextFieldProps;

export function TextField(props: TextFieldProps) {
  const id = useId();
  const { label, hint, error, onChange, multiline, ...rest } = props;
  const common = {
    id,
    className: "tx-input",
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy(id, hint, error),
  } as const;
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={rest.required}>
      {multiline ? (
        <textarea
          rows={4}
          {...(rest as Omit<MultilineTextFieldProps, keyof TextFieldBaseProps | "multiline">)}
          {...common}
          onChange={(event) => onChange?.(event.target.value)}
        />
      ) : (
        <input
          {...(rest as Omit<SingleLineTextFieldProps, keyof TextFieldBaseProps | "multiline">)}
          {...common}
          onChange={(event: ChangeEvent<HTMLInputElement>) => onChange?.(event.target.value)}
        />
      )}
    </FieldShell>
  );
}

export interface PasswordFieldProps
  extends TextFieldBaseProps, Omit<InputHTMLAttributes<HTMLInputElement>, OwnAttributes | "type"> {}

/** A password with its Show button inside the field: the two belong together, and the button is not a next step. */
export function PasswordField({ label, hint, error, onChange, ...rest }: PasswordFieldProps) {
  const { t } = useUi();
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={rest.required}>
      <span className="tx-password">
        <input
          {...rest}
          id={id}
          className="tx-input"
          type={shown ? "text" : "password"}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error)}
          onChange={(event) => onChange?.(event.target.value)}
        />
        <button
          type="button"
          className="tx-password__toggle"
          aria-label={t(shown ? "password.hideLabel" : "password.showLabel")}
          onClick={() => setShown((value) => !value)}
        >
          {t(shown ? "password.hide" : "password.show")}
        </button>
      </span>
    </FieldShell>
  );
}

export interface SearchFieldProps {
  label: string;
  onSearch: (query: string) => void;
  defaultValue?: string;
}

/** A labelled field with its own Search button, so the action is visible and not only Enter. */
export function SearchField({ label, onSearch, defaultValue = "" }: SearchFieldProps) {
  const { t } = useUi();
  const id = useId();
  const [query, setQuery] = useState(defaultValue);
  return (
    <form
      className="tx-search"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(query);
      }}
    >
      <div className="tx-field">
        <label className="tx-field__label" htmlFor={id}>
          {label}
        </label>
        <input
          id={id}
          className="tx-input"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <Button type="submit" variant="secondary" icon="search">
        {t("search.button")}
      </Button>
    </form>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  label: string;
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string;
}

/** Admin only: the officer app has no dropdowns (DESIGN_RULES section 4), so it renders nothing there. */
export function Select({ label, options, value, onChange, hint, error }: SelectProps) {
  const { app } = useUi();
  const id = useId();
  if (app !== "admin") return null;
  return (
    <FieldShell id={id} label={label} hint={hint} error={error}>
      <select
        id={id}
        className="tx-input tx-select"
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}

export interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** The whole row is the target, so the box is never the only thing to hit. */
export function Checkbox({ label, checked, onChange }: CheckboxProps) {
  const id = useId();
  return (
    <label className="tx-check" htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="tx-check__box" aria-hidden="true">
        {checked ? <Icon name="confirm" /> : null}
      </span>
      <span>{label}</span>
    </label>
  );
}

export interface FileDropProps {
  label: string;
  accept?: string;
  fileName?: string | undefined;
  onFile: (file: File) => void;
}

/**
 * Admin only. A real "Choose a file" button always works; dropping is an extra,
 * never the only way (DESIGN_RULES section 14).
 */
export function FileDrop({ label, accept, fileName, onFile }: FileDropProps) {
  const { app, t } = useUi();
  const id = useId();
  const [over, setOver] = useState(false);
  if (app !== "admin") return null;
  return (
    <div
      className="tx-filedrop"
      data-over={over ? "true" : undefined}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const file = event.dataTransfer.files[0];
        if (file) onFile(file);
      }}
    >
      <p className="tx-field__label">{label}</p>
      <input
        id={id}
        className="tx-filedrop__input"
        type="file"
        accept={accept}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Clear the picker so choosing the same file again (after a rejected upload) fires a change.
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
      <label className="tx-button" data-variant="secondary" htmlFor={id}>
        <Icon name="upload" />
        <span>{t("filedrop.choose")}</span>
      </label>
      <p className="tx-field__hint">{t("filedrop.drop")}</p>
      {fileName ? (
        <p className="tx-filedrop__chosen">{t("filedrop.chosen", { name: fileName })}</p>
      ) : null}
    </div>
  );
}
