-- ---------------------------------------------------------------- The file names of 3CX (13/12/2026)
-- 3CX names a recording `[Name%20Surname]_104-0612345678_20261113083631(12).mp3`: the brackets, the percent sign of its
-- encoding, and the apostrophe, comma, tilde and exclamation mark a name or an encoding may leave, are accepted too.
-- Still never a parent, an empty part, a slash at either end, nor more than 500 characters.
ALTER TABLE call_recordings DROP CONSTRAINT call_recordings_archive_path_check;
ALTER TABLE call_recordings
  ADD CONSTRAINT call_recordings_archive_path_check CHECK (
    char_length(archive_path) BETWEEN 1 AND 500 AND archive_path ~ '^[][A-Za-z0-9_.()+ %,''!~-]+(/[][A-Za-z0-9_.()+ %,''!~-]+)*$'
    AND archive_path !~ '(^|/)\.\.?(/|$)');
