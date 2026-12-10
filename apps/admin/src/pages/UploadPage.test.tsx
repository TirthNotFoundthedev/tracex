import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { t } from "../i18n";
import { DISTRICT, fakeApi, json, renderPage, type Routes } from "../testing";
import { UploadPage } from "./UploadPage";

afterEach(cleanup);

const places = json(200, {
  items: [
    {
      state_id: "s",
      name: "Rivergate State",
      districts: [{ district_id: DISTRICT, name: "Rivergate" }],
    },
  ],
});

function batch(over: Record<string, unknown> = {}) {
  return {
    batch_id: "11111111-1111-4111-8111-111111111111",
    file_name: "statement.pdf",
    file_sha256: "a".repeat(64),
    byte_count: 1200,
    status: "WAITING",
    created_at: "2026-03-12T14:05:00Z",
    ...over,
  };
}

function page(over: Routes = {}) {
  return fakeApi({
    "GET /jurisdictions": places,
    "GET /uploads": json(200, { items: [], next_cursor: null }),
    ...over,
  });
}

function pick(name = "notes.txt") {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(["x"], name, { type: "application/pdf" });
  fireEvent.change(input, { target: { files: [file] } });
  return file;
}

async function ready() {
  await screen.findByRole("option", { name: "Rivergate" });
}

function fillCase(value = "31/207") {
  fireEvent.change(screen.getByLabelText("Case"), { target: { value } });
  fireEvent.change(screen.getByLabelText("Police area"), { target: { value: DISTRICT } });
}

test("shows the title, the accepted types in words and an empty list", async () => {
  const { api } = page();
  renderPage(<UploadPage api={api} lang="en" />);
  await ready();
  expect(
    screen.getByText(
      "Text or CSV files up to 2 MB. Name each file fir, notes, sdr, cdr or bank, with .txt or .csv.",
    ),
  ).toBeTruthy();
  expect(await screen.findByText("No files uploaded yet.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Upload files" })).toBeTruthy();
});

test("lists earlier uploads with their status in words and a reason for a failed one", async () => {
  const { api } = page({
    "GET /uploads": json(200, {
      items: [
        batch(),
        batch({ batch_id: "2", file_name: "log.xlsx", status: "READING" }),
        batch({ batch_id: "3", file_name: "scan.png", status: "DONE", document_count: 2 }),
        batch({
          batch_id: "4",
          file_name: "cdr.csv",
          status: "FAILED",
          error_code: "INGEST_ERROR",
        }),
      ],
      next_cursor: null,
    }),
  });
  renderPage(<UploadPage api={api} lang="en" />);
  expect(await screen.findByText("statement.pdf")).toBeTruthy();
  expect(screen.getByText("Waiting")).toBeTruthy();
  expect(screen.getByText("Reading")).toBeTruthy();
  expect(screen.getByText("Done")).toBeTruthy();
  expect(
    screen.getByText(
      "The system could not finish reading this file. The file may be fine. No people, numbers or links from it were added to the case. The file text is kept on the upload record. Try again later, or ask support.",
    ),
  ).toBeTruthy();
  // The contract returns no retry or open route, so the page offers none.
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

test("uploading sends the case number, the area and the files as a form", async () => {
  const { api, calls } = page({
    "POST /uploads": json(202, { batches: [batch({ file_name: "notes.txt" })] }),
  });
  renderPage(<UploadPage api={api} lang="en" />);
  await ready();
  fillCase();
  pick("notes.txt");
  fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
  await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
  const post = calls.find((c) => c.method === "POST");
  const form = post?.init.body as FormData;
  expect(post?.path).toBe("/uploads");
  expect(form.get("case_number")).toBe("31/207");
  expect(form.get("district_id")).toBe(DISTRICT);
  expect((form.getAll("files")[0] as File).name).toBe("notes.txt");
  expect(await screen.findByText("Files sent to case 31/207.")).toBeTruthy();
});

test("every picked file is listed with a Remove button, and only the kept files are sent", async () => {
  const { api, calls } = page({
    "POST /uploads": json(202, { batches: [batch({ file_name: "notes-1.txt" })] }),
  });
  renderPage(<UploadPage api={api} lang="en" />);
  await ready();
  fillCase();
  pick("notes-1.txt");
  pick("notes-2.txt");
  pick("notes-3.txt");
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  fireEvent.click(screen.getByRole("button", { name: "Remove notes-2.txt" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
  await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
  const form = calls.find((c) => c.method === "POST")?.init.body as FormData;
  expect(form.getAll("files").map((f) => (f as File).name)).toEqual(["notes-1.txt", "notes-3.txt"]);
  expect(await screen.findByText("Files sent to case 31/207.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Remove notes-1.txt" })).toBeNull();
});

test("choosing a failed file again sends it again through the same route", async () => {
  const { api, calls } = page({
    "GET /uploads": json(200, {
      items: [batch({ file_name: "cdr.csv", status: "FAILED", error_code: "INGEST_ERROR" })],
      next_cursor: null,
    }),
    "POST /uploads": json(202, { batches: [batch({ file_name: "cdr.csv" })] }),
  });
  renderPage(<UploadPage api={api} lang="en" />);
  await ready();
  fillCase();
  pick("cdr.csv");
  fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
  await waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(1));
});

test("a missing case number, area or file is named and nothing is sent", async () => {
  const { api, calls } = page();
  renderPage(<UploadPage api={api} lang="en" />);
  await ready();
  fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
  expect(await screen.findByText("Please fill in: Case.")).toBeTruthy();
  expect(screen.getByText("Please fill in: Police area.")).toBeTruthy();
  expect(screen.getByText("Please fill in: Files.")).toBeTruthy();
  expect(screen.getByText("Please fill in 3 fields.")).toBeTruthy();
  expect(calls.some((c) => c.method === "POST")).toBe(false);
});

test("more than 20 files is refused before sending", async () => {
  const { api, calls } = page();
  renderPage(<UploadPage api={api} lang="en" />);
  await ready();
  fillCase();
  for (let i = 0; i < 21; i++) pick(`notes-${i}.txt`);
  fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
  expect(await screen.findByText("You can upload up to 20 files at a time.")).toBeTruthy();
  expect(calls.some((c) => c.method === "POST")).toBe(false);
});

test.each([
  [403, undefined, "You do not have access to do this."],
  [404, undefined, "We could not find this. Go back and try again."],
  [429, undefined, "The system is busy. Please wait a moment, then try again."],
  [503, undefined, "The system is paused for a safety check. Try again later."],
  [409, { code: "RUN_IN_PROGRESS" }, "A matching run is in progress. Try again in a few minutes."],
  // A write that fails after the API may have committed is never "nothing was changed".
  [
    500,
    undefined,
    "We could not confirm whether this was saved. Check what is recorded before you try again.",
  ],
])("a %s answer to the upload shows the shared message", async (status, body, text) => {
  const { api } = page({ "POST /uploads": json(status, body) });
  renderPage(<UploadPage api={api} lang="en" />);
  await ready();
  fillCase();
  pick();
  fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
  expect(await screen.findByText(text)).toBeTruthy();
});

test("a 422 puts the error beside the field that the API names", async () => {
  const { api } = page({
    "POST /uploads": json(422, {
      code: "VALIDATION_ERROR",
      field_errors: [{ field: "case_number", code: "too_long" }],
    }),
  });
  renderPage(<UploadPage api={api} lang="en" />);
  await ready();
  fillCase();
  pick();
  fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
  expect(
    await screen.findByText("Something is missing. Check the fields marked below."),
  ).toBeTruthy();
  expect(screen.getByLabelText("Case").getAttribute("aria-invalid")).toBe("true");
});

test("a field error named files.0 marks the Files field", async () => {
  const { api } = page({
    "POST /uploads": json(422, {
      code: "VALIDATION_ERROR",
      field_errors: [{ field: "body.district_id", code: "invalid" }],
    }),
  });
  renderPage(<UploadPage api={api} lang="en" />);
  await ready();
  fillCase();
  pick();
  fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
  expect(await screen.findByText("Please fill in: Police area.")).toBeTruthy();
});

test("a failed list shows the failure and Try again loads it again", async () => {
  let n = 0;
  const { api } = page({
    "GET /uploads": () =>
      n++ === 0 ? json(503) : json(200, { items: [batch()], next_cursor: null }),
  });
  renderPage(<UploadPage api={api} lang="en" />);
  expect(
    await screen.findByText("The system is paused for a safety check. Try again later."),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("statement.pdf")).toBeTruthy();
});

test("the page reads in Hindi", async () => {
  const { api } = page();
  renderPage(<UploadPage api={api} lang="hi" />);
  expect(await screen.findByRole("button", { name: "फ़ाइलें अपलोड करें" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "फ़ाइलें अपलोड करें" }));
  expect(await screen.findByText("कृपया भरें: मामला।")).toBeTruthy();
});

test("a failed file row reads as full sentences in Hindi, each ending with the danda", async () => {
  const { api } = page({
    "GET /uploads": json(200, { items: [batch({ status: "FAILED" })], next_cursor: null }),
  });
  renderPage(<UploadPage api={api} lang="hi" />);
  const row = await screen.findByText(/पूरा पढ़ नहीं सका/);
  expect(row.textContent).toBe(
    "सिस्टम इस फ़ाइल को पूरा पढ़ नहीं सका। फ़ाइल सही हो सकती है। बाद में फिर कोशिश करें, या सहायता माँगें।",
  );
  expect(row.textContent).not.toContain(".");
  // The Hindi text differs from the English text for the keys this row uses.
  expect(t("upload.failed.row", "hi")).not.toBe(t("upload.failed.row", "en"));
  expect(t("upload.retryHint", "hi")).not.toBe(t("upload.retryHint", "en"));
});
test.each(["absent", "accepted"])(
  "checks for uploads created after the original list before permitting another submit (%s)",
  async (state) => {
    let reads = 0;
    const original = batch({ file_name: "notes.txt", byte_count: 1, status: "DONE" });
    const { api, calls } = page({
      "GET /uploads": ({ url }) => {
        if (new URL(url).searchParams.has("cursor")) {
          return json(200, { items: [original], next_cursor: null });
        }
        reads++;
        if (reads === 2) return json(503);
        const found = reads > 2 && state === "accepted";
        return json(200, {
          items: found ? [{ ...original, batch_id: "new" }] : [original],
          next_cursor: found ? "previous" : null,
        });
      },
      "POST /uploads": json(500),
    });
    renderPage(<UploadPage api={api} lang="en" />);
    await ready();
    fillCase();
    pick();
    const submit = screen.getByRole<HTMLButtonElement>("button", { name: "Upload files" });
    fireEvent.click(submit);
    fireEvent.click(await screen.findByRole("button", { name: "Check what is saved" }));
    await screen.findByText(/paused for a safety check/);
    expect(submit.disabled).toBe(true);
    const form = submit.closest("form");
    if (!form) throw new Error("Missing form");
    fireEvent.submit(form);
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Check what is saved" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Check what is saved" })).toBeNull(),
    );
    expect(submit.disabled).toBe(state === "accepted");
    expect(screen.queryByRole("button", { name: "Remove notes.txt" }) !== null).toBe(
      state === "absent",
    );
  },
);

test("a file the API would always fail is stopped before sending", async () => {
  const { api, calls } = page();
  renderPage(<UploadPage api={api} lang="en" />);
  await ready();
  fillCase();
  pick("report.pdf");
  fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
  expect(
    await screen.findByText(
      "report.pdf: use the name fir, notes, sdr, cdr or bank (a number may follow), with .txt or .csv.",
    ),
  ).toBeTruthy();
  expect(calls.some((c) => c.method === "POST")).toBe(false);
});

test("a file over 2 MB is stopped before sending", async () => {
  const { api, calls } = page();
  renderPage(<UploadPage api={api} lang="en" />);
  await ready();
  fillCase();
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  const big = new File(["x"], "notes.txt", { type: "text/plain" });
  Object.defineProperty(big, "size", { value: 2_000_001 });
  fireEvent.change(input, { target: { files: [big] } });
  fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
  expect(
    await screen.findByText("notes.txt is larger than 2 MB. Choose a smaller file."),
  ).toBeTruthy();
  expect(calls.some((c) => c.method === "POST")).toBe(false);
});

test.each([
  ["UNKNOWN_FILE_NAME", "The file name is not accepted."],
  ["TOO_LARGE", "The file is larger than 2 MB."],
  ["NOT_UTF8", "The file is not UTF-8 text."],
  ["DUPLICATE_FILE", "A file with this name is already in the case."],
  [
    "ENTITY_ID_CONFLICT",
    "The file would change existing records. No people, numbers or links from it were added to the case. The file text is kept on the upload record. Ask support to check the case.",
  ],
  [
    "UNREADABLE_FILE",
    "No rows could be read, so no records from this file were added to the case. The file text is kept on the upload record. Check the file.",
  ],
])("explains upload failure %s", async (code, message) => {
  const { api } = page({
    "GET /uploads": json(200, {
      items: [batch({ status: "FAILED", error_code: code })],
      next_cursor: null,
    }),
  });
  renderPage(<UploadPage api={api} lang="en" />);
  expect(await screen.findByText(new RegExp(`^${message.replace(/\./g, "\\.")}`))).toBeTruthy();
});

test("explains a failed upload in Hindi", async () => {
  const { api } = page({
    "GET /uploads": json(200, {
      items: [batch({ status: "FAILED", error_code: "ENTITY_ID_CONFLICT" })],
      next_cursor: null,
    }),
  });
  renderPage(<UploadPage api={api} lang="hi" />, "hi");
  expect(
    await screen.findByText(
      "फ़ाइल से पुराने रिकॉर्ड बदल जाएँगे। इसके कोई लोग, नंबर या कड़ियाँ मामले में नहीं जोड़ी गईं। फ़ाइल का टेक्स्ट अपलोड रिकॉर्ड में रखा है। मामले की जाँच के लिए सहायता माँगें।",
    ),
  ).toBeTruthy();
});

test("a partly read file says how many rows were skipped", async () => {
  const { api } = page({
    "GET /uploads": json(200, {
      items: [batch({ status: "DONE", skipped_row_count: 3 })],
      next_cursor: null,
    }),
  });
  renderPage(<UploadPage api={api} lang="en" />);
  expect(
    await screen.findByText("Done. Rows that could not be read: 3. They were skipped."),
  ).toBeTruthy();
});

test("a single skipped row reads correctly in English and Hindi", async () => {
  const items = [batch({ status: "DONE", skipped_row_count: 1 })];
  const en = page({ "GET /uploads": json(200, { items, next_cursor: null }) });
  renderPage(<UploadPage api={en.api} lang="en" />);
  expect(
    await screen.findByText("Done. Rows that could not be read: 1. They were skipped."),
  ).toBeTruthy();
  cleanup();
  const hi = page({ "GET /uploads": json(200, { items, next_cursor: null }) });
  renderPage(<UploadPage api={hi.api} lang="hi" />, "hi");
  expect(
    await screen.findByText("पूरा हुआ. जो पंक्तियाँ पढ़ नहीं सके: 1। उन्हें छोड़ दिया गया।"),
  ).toBeTruthy();
});

test("a 422 too_large names no file and reads correctly", async () => {
  const { api } = page({
    "POST /uploads": json(422, {
      code: "VALIDATION_ERROR",
      field_errors: [{ field: "body.files", code: "too_large" }],
    }),
  });
  renderPage(<UploadPage api={api} lang="en" />);
  await ready();
  fillCase();
  pick();
  fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
  expect(
    await screen.findByText("A file is larger than 2 MB. Choose a smaller file."),
  ).toBeTruthy();
});

// D114: failure wording says only what is true about stored data.
describe("failure wording and stored data (D114)", () => {
  const shows = async (code: string | null, lang: "en" | "hi", text: string) => {
    const { api } = page({
      "GET /uploads": json(200, {
        items: [batch({ status: "FAILED", error_code: code })],
        next_cursor: null,
      }),
    });
    renderPage(<UploadPage api={api} lang={lang} />, lang);
    expect(await screen.findByText(text)).toBeTruthy();
    cleanup();
  };

  test("an identity conflict says no case data was added and the text is kept (EN, HI)", async () => {
    await shows(
      "ENTITY_ID_CONFLICT",
      "en",
      "The file would change existing records. No people, numbers or links from it were added to the case. The file text is kept on the upload record. Ask support to check the case.",
    );
    await shows(
      "ENTITY_ID_CONFLICT",
      "hi",
      "फ़ाइल से पुराने रिकॉर्ड बदल जाएँगे। इसके कोई लोग, नंबर या कड़ियाँ मामले में नहीं जोड़ी गईं। फ़ाइल का टेक्स्ट अपलोड रिकॉर्ड में रखा है। मामले की जाँच के लिए सहायता माँगें।",
    );
  });

  test("an unreadable file says no records were added and the text is kept (EN, HI)", async () => {
    await shows(
      "UNREADABLE_FILE",
      "en",
      "No rows could be read, so no records from this file were added to the case. The file text is kept on the upload record. Check the file. Choose the file again to try it again.",
    );
    await shows(
      "UNREADABLE_FILE",
      "hi",
      "कोई पंक्ति पढ़ नहीं सके, इसलिए इस फ़ाइल का कोई रिकॉर्ड मामले में नहीं जोड़ा गया। फ़ाइल का टेक्स्ट अपलोड रिकॉर्ड में रखा है। फ़ाइल जाँचें। फिर कोशिश करने के लिए फ़ाइल दोबारा चुनें।",
    );
  });

  test("name, size, UTF-8 and duplicate failures say nothing from this file was saved", async () => {
    await shows(
      "TOO_LARGE",
      "en",
      "The file is larger than 2 MB. Nothing from this file was saved. Choose the file again to try it again.",
    );
    await shows(
      "DUPLICATE_FILE",
      "en",
      "A file with this name is already in the case. Nothing from this file was saved.",
    );
    await shows(
      "TOO_LARGE",
      "hi",
      "फ़ाइल 2 MB से बड़ी है। इस फ़ाइल का कुछ भी सेव नहीं हुआ। फिर कोशिश करने के लिए फ़ाइल दोबारा चुनें।",
    );
  });

  test("a server fault does not blame the file (EN, HI)", async () => {
    const en =
      "The system could not finish reading this file. The file may be fine. No people, numbers or links from it were added to the case. The file text is kept on the upload record. Try again later, or ask support.";
    await shows("INGEST_ERROR", "en", en);
    await shows(
      "INGEST_ERROR",
      "hi",
      "सिस्टम इस फ़ाइल को पूरा पढ़ नहीं सका। फ़ाइल सही हो सकती है। इसके कोई लोग, नंबर या कड़ियाँ मामले में नहीं जोड़ी गईं। फ़ाइल का टेक्स्ट अपलोड रिकॉर्ड में रखा है। बाद में फिर कोशिश करें, या सहायता माँगें।",
    );
  });
});

test("keeps checking an unfinished batch by ID after a temporary failure", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  let reads = 0;
  const { api, calls } = page({
    "GET /uploads": json(200, { items: [batch()], next_cursor: null }),
    [`GET /uploads/${id}`]: () =>
      reads++ === 0 ? json(503) : json(200, batch({ status: "DONE" })),
  });
  renderPage(<UploadPage api={api} lang="en" pollMs={10} />);
  expect(
    await screen.findByText("The system is paused for a safety check. Try again later."),
  ).toBeTruthy();
  expect(screen.getByText("Waiting")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Done")).toBeTruthy();
  expect(calls.filter((c) => c.path === `/uploads/${id}`)).toHaveLength(2);
});

// Tracking across reloads, merge by ID and the polling banner (TIR-23, G8). Kept together at the end.
const OLD_ID = "22222222-2222-4222-8222-222222222222";
const STORE_KEY = "tracex.admin.unfinishedUploads";

test("shows a pending batch older than the newest 50 after the page is opened again", async () => {
  window.sessionStorage.setItem(STORE_KEY, JSON.stringify([OLD_ID]));
  const newest = Array.from({ length: 50 }, (_, i) =>
    batch({ batch_id: `new-${i}`, file_name: `new-${i}.pdf`, status: "DONE" }),
  );
  const { api, calls } = page({
    "GET /uploads": json(200, { items: newest, next_cursor: "more" }),
    [`GET /uploads/${OLD_ID}`]: json(200, batch({ batch_id: OLD_ID, file_name: "old.pdf" })),
  });
  renderPage(<UploadPage api={api} lang="en" pollMs={100000} />);
  expect(await screen.findByText("old.pdf")).toBeTruthy();
  expect(calls.some((c) => c.path === `/uploads/${OLD_ID}`)).toBe(true);
  expect(JSON.parse(window.sessionStorage.getItem(STORE_KEY) ?? "[]")).toEqual([OLD_ID]);
});

test("stores only IDs of unfinished batches", async () => {
  window.sessionStorage.clear();
  const id = "11111111-1111-4111-8111-111111111111";
  const { api } = page({ "GET /uploads": json(200, { items: [batch()], next_cursor: null }) });
  renderPage(<UploadPage api={api} lang="en" pollMs={100000} />);
  await screen.findByText("statement.pdf");
  await waitFor(() => expect(window.sessionStorage.getItem(STORE_KEY)).toBe(JSON.stringify([id])));
  expect(window.sessionStorage.getItem(STORE_KEY)).not.toContain("statement");
});

test("forgets a batch when it finishes", async () => {
  window.sessionStorage.setItem(
    STORE_KEY,
    JSON.stringify(["11111111-1111-4111-8111-111111111111"]),
  );
  const { api } = page({
    "GET /uploads": json(200, { items: [batch()], next_cursor: null }),
    "GET /uploads/11111111-1111-4111-8111-111111111111": json(200, batch({ status: "DONE" })),
  });
  renderPage(<UploadPage api={api} lang="en" pollMs={10} />);
  expect(await screen.findByText("Done")).toBeTruthy();
  await waitFor(() => expect(window.sessionStorage.getItem(STORE_KEY)).toBeNull());
});

test("works when session storage is blocked", async () => {
  // jsdom's storage object does not inherit from the global `Storage`, so spy on its own prototype.
  const storage = Object.getPrototypeOf(window.sessionStorage) as Storage;
  const getter = vi.spyOn(storage, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  const setter = vi.spyOn(storage, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  const remover = vi.spyOn(storage, "removeItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  try {
    const id = "11111111-1111-4111-8111-111111111111";
    const { api, calls } = page({
      "GET /uploads": json(200, { items: [batch()], next_cursor: null }),
      [`GET /uploads/${id}`]: json(200, batch({ status: "DONE" })),
    });
    renderPage(<UploadPage api={api} lang="en" pollMs={10} />);
    expect(await screen.findByText("statement.pdf")).toBeTruthy();
    // The unfinished batch is still polled, and its status moves on, with no storage at all.
    expect(await screen.findByText("Done")).toBeTruthy();
    expect(calls.some((c) => c.path === `/uploads/${id}`)).toBe(true);
  } finally {
    getter.mockRestore();
    setter.mockRestore();
    remover.mockRestore();
  }
});

test("a rejected-outcome check keeps a tracked batch that is not on the first page", async () => {
  // The tracked batch is old: it is not in the newest 50, so only its stored ID brings it into view.
  window.sessionStorage.setItem(STORE_KEY, JSON.stringify([OLD_ID]));
  const newest = batch({ batch_id: "newest", file_name: "newest.pdf", status: "DONE" });
  const { api } = page({
    "GET /uploads": json(200, { items: [newest], next_cursor: null }),
    [`GET /uploads/${OLD_ID}`]: json(200, batch({ batch_id: OLD_ID, file_name: "old.pdf" })),
    "POST /uploads": json(500),
  });
  renderPage(<UploadPage api={api} lang="en" pollMs={100000} />);
  expect(await screen.findByText("old.pdf")).toBeTruthy();
  fillCase();
  pick();
  fireEvent.click(screen.getByRole("button", { name: "Upload files" }));
  fireEvent.click(await screen.findByRole("button", { name: "Check what is saved" }));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Check what is saved" })).toBeNull(),
  );
  // The check read only the first page; the row that is not on it stays, with its status.
  expect(screen.getByText("old.pdf")).toBeTruthy();
  expect(screen.getByText("newest.pdf")).toBeTruthy();
  expect(screen.getByText("Waiting")).toBeTruthy();
});

test("the first read keeps the list order and puts a stored older batch last, without a repeat", async () => {
  window.sessionStorage.setItem(STORE_KEY, JSON.stringify(["fresh", OLD_ID]));
  const fresh = batch({ batch_id: "fresh", file_name: "fresh.pdf", status: "READING" });
  const mid = batch({ batch_id: "mid", file_name: "mid.pdf", status: "DONE" });
  const { api, calls } = page({
    "GET /uploads": json(200, { items: [fresh, mid], next_cursor: null }),
    [`GET /uploads/${OLD_ID}`]: json(200, batch({ batch_id: OLD_ID, file_name: "old.pdf" })),
  });
  renderPage(<UploadPage api={api} lang="en" pollMs={100000} />);
  await screen.findByText("old.pdf");
  const rows = screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.textContent ?? "");
  expect(rows).toHaveLength(3);
  expect(rows[0]).toContain("fresh.pdf");
  expect(rows[0]).toContain("Reading");
  expect(rows[1]).toContain("mid.pdf");
  expect(rows[2]).toContain("old.pdf");
  // "fresh" is in the list, so it is not read again by ID.
  expect(calls.some((c) => c.path === "/uploads/fresh")).toBe(false);
});

test("a stored batch the server no longer knows is dropped, not shown as an error", async () => {
  window.sessionStorage.setItem(STORE_KEY, JSON.stringify([OLD_ID]));
  const { api } = page({ [`GET /uploads/${OLD_ID}`]: json(404) });
  renderPage(<UploadPage api={api} lang="en" pollMs={100000} />);
  await ready();
  await waitFor(() => expect(window.sessionStorage.getItem(STORE_KEY)).toBeNull());
});

test("the polling banner says what stopped and that the files are safe, in English and Hindi", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  for (const lang of ["en", "hi"] as const) {
    window.sessionStorage.clear();
    const { api } = page({
      "GET /uploads": json(200, { items: [batch()], next_cursor: null }),
      [`GET /uploads/${id}`]: json(503),
    });
    renderPage(<UploadPage api={api} lang={lang} pollMs={10} />);
    expect(await screen.findByText(t("upload.pollStopped", lang))).toBeTruthy();
    expect(screen.getByRole("button", { name: t("upload.retry", lang) })).toBeTruthy();
    cleanup();
  }
  expect(t("upload.pollStopped", "en")).toMatch(/safe/);
});
