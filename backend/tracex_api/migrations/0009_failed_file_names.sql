-- A FAILED batch keeps its documents (the app role cannot delete them), so its file name must
-- not block a corrected upload (TIR-130). Uniqueness among live documents moves to the API,
-- which checks it under a per-case lock; every reader of documents by name skips FAILED batches.
ALTER TABLE documents DROP CONSTRAINT documents_case_id_file_name_key;
CREATE INDEX documents_case_file_idx ON documents (case_id, file_name);
