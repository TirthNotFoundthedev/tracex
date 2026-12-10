-- How many rows or lines of a DONE batch the reader could not use (TIR-139). The rest of the
-- file was published; the admin app shows this count instead of a silent partial read.
ALTER TABLE upload_batches ADD COLUMN skipped_row_count integer NOT NULL DEFAULT 0;
