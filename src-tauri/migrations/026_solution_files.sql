-- Solution Mode also works for ordinary .tex files outside collections.
-- One owner per solution. Titles and workflow state live here; TeX lives on disk.
CREATE TABLE IF NOT EXISTS solution_files (
    id TEXT PRIMARY KEY NOT NULL,
    source_path TEXT NOT NULL,
    path TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('solution', 'proof')),
    number INTEGER NOT NULL CHECK (number > 0),
    title TEXT NOT NULL DEFAULT '',
    finalized BOOLEAN NOT NULL DEFAULT FALSE,
    archived BOOLEAN NOT NULL DEFAULT FALSE,
    CHECK (source_path <> path),
    UNIQUE(source_path, kind, number)
);

-- Absence of a row preserves the legacy manual flag on unmanaged resources.
CREATE VIEW IF NOT EXISTS solution_completion AS
SELECT source_path, MAX(finalized AND NOT archived) AS solved
FROM solution_files GROUP BY source_path;

-- A standalone exercise may be registered in a collection much later.
CREATE TRIGGER IF NOT EXISTS register_solution_owner
AFTER INSERT ON resources
WHEN NEW.type = 'file' AND EXISTS (SELECT 1 FROM solution_files WHERE source_path = NEW.path)
BEGIN
    INSERT INTO resource_files(resource_id, solved_prooved)
    SELECT NEW.id, solved FROM solution_completion WHERE source_path = NEW.path
    ON CONFLICT(resource_id) DO UPDATE SET solved_prooved = excluded.solved_prooved;
    UPDATE resources SET metadata = json_set(
        CASE WHEN json_type(metadata) = 'object' THEN metadata ELSE '{}' END,
        '$.solvedProoved', json(CASE WHEN (SELECT solved FROM solution_completion WHERE source_path = NEW.path)
                                    THEN 'true' ELSE 'false' END),
        '$.solutionManaged', json('true'))
    WHERE id = NEW.id;
END;
