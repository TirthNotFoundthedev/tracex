import { Button, FileDrop, Loading, Message, Select, Table, TextField } from "@tracex/ui";
import { useCallback, useEffect, useState } from "react";

import type { AdminApi } from "../api";
import type { FailureResult } from "../api/resultKeys";
import type { components } from "../api/schema";
import { FailureView } from "../components/FailureView";
import { dateTime } from "../format";
import { t, type Language, type MessageKey } from "../i18n";

import { readTrackedUploads, writeTrackedUploads } from "./uploadTracking";
import { useOutcomeCheck } from "./useOutcomeCheck";

type Batch = components["schemas"]["UploadBatch"];
const isUnfinished = (batch: Batch) => batch.status === "WAITING" || batch.status === "READING";

/** Known rows keep their place and their newer status; rows only seen in `incoming` are added after them. */
function mergeById(known: Batch[], incoming: Batch[]): Batch[] {
  const ids = new Set(known.map((batch) => batch.batch_id));
  const added: Batch[] = [];
  for (const batch of incoming) {
    if (ids.has(batch.batch_id)) continue;
    ids.add(batch.batch_id);
    added.push(batch);
  }
  return [...known, ...added];
}

type Place = { id: string; name: string };
type Field = "case" | "district" | "files";

/** The contract allows 1 to 20 files in one upload. */
const MAX_FILES = 20;
/** The API reads only text and CSV (contract `UploadRequest.files`). Other formats would fail after upload. */
const ACCEPT = ".txt,.csv";
const MAX_FILE_BYTES = 2_000_000;
const FILE_NAME = /^(?:fir|notes|sdr|cdr|bank)(?:-\d+)?\.(?:txt|csv)$/;

const FAILED_KEY: Record<string, { key: MessageKey; retry: boolean }> = {
  UNKNOWN_FILE_NAME: { key: "upload.failed.name", retry: true },
  TOO_LARGE: { key: "upload.failed.large", retry: true },
  NOT_UTF8: { key: "upload.failed.utf8", retry: true },
  DUPLICATE_FILE: { key: "upload.failed.duplicate", retry: false },
  ENTITY_ID_CONFLICT: { key: "upload.failed.identity", retry: false },
  UNREADABLE_FILE: { key: "upload.failed.unreadable", retry: true },
  INGEST_ERROR: { key: "upload.failed.ingest", retry: false },
};

const STATUS_KEY: Record<Exclude<Batch["status"], "FAILED">, MessageKey> = {
  WAITING: "upload.status.waiting",
  READING: "upload.status.reading",
  DONE: "upload.status.done",
};

const FIELD_OF: Record<string, Field> = {
  case_number: "case",
  district_id: "district",
  files: "files",
};

const FIELD_LABEL: Record<Field, MessageKey> = {
  case: "upload.case",
  district: "upload.district",
  files: "upload.files",
};

function failedText(batch: Batch, lang: Language): string {
  const known = batch.error_code ? FAILED_KEY[batch.error_code] : undefined;
  if (!known) return t("upload.failed.row", lang);
  return known.retry ? `${t(known.key, lang)} ${t("upload.retryHint", lang)}` : t(known.key, lang);
}

type Load =
  | { state: "loading" }
  | { state: "failed"; result: FailureResult }
  | { state: "ready"; places: Place[] };

interface UploadPageProps {
  api: AdminApi;
  lang: Language;
  /** How often unfinished files are checked again. Tests may pass a small number. */
  pollMs?: number;
}

/**
 * A1 Upload case material. The contract takes a case number (existing or new, the Administrator cannot list
 * cases), a police area and 1 to 20 files, and returns one batch per file. There is no retry or open route,
 * so a failed row shows its reason in words and nothing more.
 */
export function UploadPage({ api, lang, pollMs = 3000 }: UploadPageProps) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [batches, setBatches] = useState<Batch[]>([]);
  const [caseNumber, setCaseNumber] = useState("");
  const [district, setDistrict] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [missing, setMissing] = useState<Field[]>([]);
  const [tooMany, setTooMany] = useState(false);
  const [badFiles, setBadFiles] = useState<{ name: string; key: MessageKey }[]>([]);
  const [problem, setProblem] = useState<FailureResult | undefined>();
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | undefined>();
  const [pollFailure, setPollFailure] = useState<FailureResult | undefined>();
  const [pollTick, setPollTick] = useState(0);

  const [attempted, setAttempted] = useState<{ head: string | undefined; files: File[] }>();
  const [possibleUpload, setPossibleUpload] = useState(false);
  const { checking, checkFailure, check } = useOutcomeCheck();
  const unknown = problem?.kind === "outcomeUnknown";

  const reconcile = () =>
    check(async () => {
      if (!attempted) return { kind: "serverError" };
      let cursor: string | undefined;
      let firstPage: Batch[] | undefined;
      const matches: Batch[] = [];
      for (let page = 0; page < 100; page++) {
        const result = await api.client.listUploads({ limit: 50, ...(cursor ? { cursor } : {}) });
        if (result.kind !== "ok") return result;
        firstPage ??= result.data.items;
        const boundary = result.data.items.findIndex((batch) => batch.batch_id === attempted.head);
        const newer = boundary < 0 ? result.data.items : result.data.items.slice(0, boundary);
        // The list omits case and uploader. Treat a matching name and size as a possible acceptance.
        matches.push(
          ...newer.filter((batch) =>
            attempted.files.some(
              (file) => file.name === batch.file_name && file.size === batch.byte_count,
            ),
          ),
        );
        cursor = result.data.next_cursor ?? undefined;
        if (boundary >= 0 || !cursor) {
          if (boundary < 0 && attempted.head) return { kind: "serverError" };
          const found = firstPage;
          setBatches((old) => mergeById(old, [...found, ...matches]));
          if (matches.length > 0) {
            setFiles([]);
            setPossibleUpload(true);
          }
          setProblem(undefined);
          return;
        }
      }
      return { kind: "serverError" };
    });

  const refresh = useCallback(async () => {
    const [places, uploads] = await Promise.all([
      api.client.listJurisdictions(),
      api.client.listUploads({ limit: 50 }),
    ]);
    if (places.kind !== "ok") return setLoad({ state: "failed", result: places });
    if (uploads.kind !== "ok") return setLoad({ state: "failed", result: uploads });
    // Unfinished batches from earlier in this session may be older than the newest 50: read them by ID.
    const listed = new Set(uploads.data.items.map((batch) => batch.batch_id));
    const remembered = await Promise.all(
      readTrackedUploads()
        .filter((id) => !listed.has(id))
        .map((id) => api.client.getUpload(id)),
    );
    for (const result of remembered) {
      if (result.kind !== "ok" && result.kind !== "notFound") {
        return setLoad({ state: "failed", result });
      }
    }
    const older = remembered.flatMap((result) => (result.kind === "ok" ? [result.data] : []));
    setBatches((old) => mergeById(mergeById(old, uploads.data.items), older));
    setLoad({
      state: "ready",
      places: places.data.items.flatMap((state) =>
        state.districts.map((d) => ({ id: d.district_id, name: d.name })),
      ),
    });
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const unfinished = batches.some(isUnfinished);
  useEffect(() => {
    // Only batches this page has loaded replace the stored list, so a failed load never erases it.
    if (load.state !== "ready") return;
    writeTrackedUploads(batches.filter(isUnfinished).map((batch) => batch.batch_id));
  }, [batches, load.state]);
  useEffect(() => {
    if (!unfinished || unknown || pollFailure) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void Promise.all(
        batches.filter(isUnfinished).map((batch) => api.client.getUpload(batch.batch_id)),
      ).then((results) => {
        if (cancelled) return;
        const failure = results.find((result) => result.kind !== "ok");
        if (failure) setPollFailure(failure);
        const updated = new Map(
          results.flatMap((result) =>
            result.kind === "ok" ? [[result.data.batch_id, result.data] as const] : [],
          ),
        );
        setBatches((old) => old.map((batch) => updated.get(batch.batch_id) ?? batch));
      });
    }, pollMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, unfinished, batches, pollMs, unknown, pollFailure, pollTick]);

  const submit = async () => {
    if (sending || unknown) return;
    setPossibleUpload(false);
    setProblem(undefined);
    setSentTo(undefined);
    const absent: Field[] = [];
    if (caseNumber.trim() === "") absent.push("case");
    if (district === "") absent.push("district");
    if (files.length === 0) absent.push("files");
    setMissing(absent);
    setTooMany(false);
    setBadFiles([]);
    if (absent.length > 0) return;
    if (files.length > MAX_FILES) return setTooMany(true);
    const bad = files.flatMap((file) =>
      !FILE_NAME.test(file.name)
        ? [{ name: file.name, key: "upload.badName" as MessageKey }]
        : file.size > MAX_FILE_BYTES
          ? [{ name: file.name, key: "upload.badSize" as MessageKey }]
          : [],
    );
    if (bad.length > 0) return setBadFiles(bad);

    setAttempted({ head: batches[0]?.batch_id, files });
    setSending(true);
    const result = await api.client.uploadFiles({
      case_number: caseNumber.trim(),
      district_id: district,
      files,
    });
    setSending(false);
    if (result.kind === "invalid") {
      const code = result.fieldErrors.find((e) => e.field.split(".").at(-1) === "files")?.code;
      if (code === "too_large" || code === "too_many") {
        setBadFiles([
          { name: "", key: code === "too_large" ? "upload.badSizeAny" : "upload.tooMany" },
        ]);
        return;
      }
      const named = result.fieldErrors
        .map((error) => FIELD_OF[error.field.split(".").at(-1) ?? ""])
        .filter((field): field is Field => field !== undefined);
      setMissing(named);
      setProblem(result);
      return;
    }
    if (result.kind !== "ok") return setProblem(result);
    const accepted = new Set(result.data.batches.map((batch) => batch.batch_id));
    setBatches((old) => [
      ...result.data.batches,
      ...old.filter((batch) => !accepted.has(batch.batch_id)),
    ]);
    setFiles([]);
    setSentTo(caseNumber.trim());
  };

  if (load.state === "loading") return <Loading label={t("loading.default", lang)} />;
  if (load.state === "failed") {
    return (
      <FailureView
        result={load.result}
        lang={lang}
        onRetry={() => {
          setLoad({ state: "loading" });
          void refresh();
        }}
      />
    );
  }

  const error = (field: Field) =>
    missing.includes(field)
      ? t("common.fillIn", lang, { field: t(FIELD_LABEL[field], lang) })
      : undefined;
  const places = load.places;

  return (
    <div className="admin-page">
      <h2>{t("upload.title", lang)}</h2>
      {missing.length > 1 ? (
        <Message kind="error">{t("common.fillInCount", lang, { n: missing.length })}</Message>
      ) : null}
      {problem ? (
        <FailureView
          result={problem}
          lang={lang}
          {...(unknown && !checking ? { onRetry: () => void reconcile() } : {})}
        />
      ) : null}
      {checking ? <Loading label={t("loading.default", lang)} /> : null}
      {pollFailure ? (
        <>
          <Message kind="error">{t("upload.pollStopped", lang)}</Message>
          <FailureView
            result={pollFailure}
            lang={lang}
            onRetry={() => {
              setPollFailure(undefined);
              setPollTick((tick) => tick + 1);
            }}
          />
        </>
      ) : null}
      {unknown && checkFailure ? <FailureView result={checkFailure} lang={lang} /> : null}
      {possibleUpload ? (
        <Message kind="info">{t("upload.possibleAcceptance", lang)}</Message>
      ) : null}
      {sentTo ? <Message kind="success">{t("upload.sent", lang, { case: sentTo })}</Message> : null}
      {tooMany ? <Message kind="error">{t("upload.tooMany", lang)}</Message> : null}
      {badFiles.map((bad, index) => (
        <Message key={`${bad.name}-${index}`} kind="error">
          {t(bad.key, lang, { name: bad.name })}
        </Message>
      ))}
      <form
        className="admin-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <TextField
          label={t("upload.case", lang)}
          hint={t("upload.case.hint", lang)}
          value={caseNumber}
          maxLength={64}
          error={error("case")}
          onChange={setCaseNumber}
        />
        <Select
          label={t("upload.district", lang)}
          value={district}
          options={[
            { value: "", label: "" },
            ...places.map((place) => ({ value: place.id, label: place.name })),
          ]}
          error={error("district")}
          onChange={setDistrict}
        />
        <FileDrop
          label={t("upload.files", lang)}
          accept={ACCEPT}
          onFile={(file) => setFiles((old) => [...old, file])}
        />
        {files.length > 0 ? (
          <ul className="admin-files">
            {files.map((file, index) => (
              <li key={`${file.name}-${index}`}>
                <span>{file.name}</span>
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => setFiles((old) => old.filter((_, i) => i !== index))}
                >
                  {t("upload.remove", lang, { name: file.name })}
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="admin-hint">{t("upload.types", lang)}</p>
        {error("files") ? <p className="admin-error">{error("files")}</p> : null}
        <div className="admin-actions">
          <Button
            variant="primary"
            type="submit"
            icon="upload"
            disabled={sending || unknown || (possibleUpload && files.length === 0)}
          >
            {t("upload.submit", lang)}
          </Button>
        </div>
      </form>
      {batches.length === 0 ? (
        <p>{t("upload.empty", lang)}</p>
      ) : (
        <Table
          caption={t("upload.title", lang)}
          rows={batches}
          rowKey={(batch) => batch.batch_id}
          columns={[
            { id: "file", header: t("upload.col.file", lang), cell: (b) => b.file_name },
            {
              id: "status",
              header: t("common.status", lang),
              cell: (b) =>
                b.status === "FAILED"
                  ? failedText(b, lang)
                  : b.status === "DONE" && (b.skipped_row_count ?? 0) > 0
                    ? `${t("upload.status.done", lang)}. ${t("upload.skipped", lang, { n: b.skipped_row_count ?? 0 })}`
                    : t(STATUS_KEY[b.status], lang),
            },
            {
              id: "date",
              header: t("common.date", lang),
              numeric: true,
              cell: (b) => dateTime(b.created_at, lang),
            },
          ]}
        />
      )}
    </div>
  );
}
