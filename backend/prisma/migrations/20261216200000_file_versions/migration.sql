-- What a film was before a copy of it started, so a failure can put it back.
ALTER TABLE "Movie" ADD COLUMN "previousPlayback" TEXT;
-- Rises whenever the file served for a film changes.
ALTER TABLE "Movie" ADD COLUMN "fileVersion" INTEGER NOT NULL DEFAULT 0;
