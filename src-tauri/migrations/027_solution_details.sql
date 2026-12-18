-- Physical numbering never depends on display order. Standalone files keep
-- their own snapshot until the source belongs to a collection.
CREATE TABLE IF NOT EXISTS solution_details (
    solution_id TEXT PRIMARY KEY REFERENCES solution_files(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    preferred BOOLEAN NOT NULL DEFAULT 0,
    linked BOOLEAN NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    metadata JSON,
    resource_id TEXT REFERENCES resources(id) ON DELETE SET NULL
);

INSERT OR IGNORE INTO solution_details(solution_id, position)
SELECT id, rowid FROM solution_files;

CREATE UNIQUE INDEX IF NOT EXISTS idx_solution_resource ON solution_details(resource_id);
CREATE INDEX IF NOT EXISTS idx_linked_solution ON resource_file_solutions(solution_id);

INSERT OR IGNORE INTO file_types(id, name, folder_name, solvable)
VALUES ('solution', 'Solution', 'Solutions', 0), ('proof', 'Proof', 'Proofs', 0);

-- Typed hierarchy and Tag Studio edits can outlive the JSON snapshot.
CREATE VIEW IF NOT EXISTS solution_resource_metadata AS
SELECT r.id, r.path, r.collection, r.type,
    json_set(CASE WHEN json_type(r.metadata)='object' THEN r.metadata ELSE '{}' END,
        '$.fieldId', COALESCE(f.field_id,json_extract(r.metadata,'$.fieldId')),
        '$.preambleId', COALESCE(f.preamble_id,json_extract(r.metadata,'$.preambleId'),json_extract(r.metadata,'$.preamble')),
        '$.buildCommand', COALESCE(f.build_command,json_extract(r.metadata,'$.buildCommand')),
        '$.fileTypeId', COALESCE(f.file_type_id,json_extract(r.metadata,'$.fileTypeId')),
        '$.fileDescription', COALESCE(f.file_description,json_extract(r.metadata,'$.fileDescription')),
        '$.difficulty', COALESCE(f.difficulty,json_extract(r.metadata,'$.difficulty')),
        '$.solvedProoved', json(CASE WHEN f.solved_prooved IS NULL THEN COALESCE(r.metadata -> '$.solvedProoved','null')
                                     WHEN f.solved_prooved THEN 'true' ELSE 'false' END),
        '$.date', COALESCE(f.date,json_extract(r.metadata,'$.date')),
        '$.chapters', json(COALESCE((SELECT json_group_array(chapter_id) FROM resource_file_chapters WHERE resource_id=r.id HAVING count(*)>0),json_extract(r.metadata,'$.chapters'),'[]')),
        '$.sections', json(COALESCE((SELECT json_group_array(section_id) FROM resource_file_sections WHERE resource_id=r.id HAVING count(*)>0),json_extract(r.metadata,'$.sections'),'[]')),
        '$.subsections', json(COALESCE((SELECT json_group_array(subsection_id) FROM resource_file_subsections WHERE resource_id=r.id HAVING count(*)>0),json_extract(r.metadata,'$.subsections'),'[]')),
        '$.exerciseTypes', json(COALESCE((SELECT json_group_array(exercise_type_id) FROM resource_file_exercise_types WHERE resource_id=r.id HAVING count(*)>0),json_extract(r.metadata,'$.exerciseTypes'),'[]')),
        '$.customTags', json((SELECT json_group_array(t.name) FROM resource_tags rt JOIN tags t ON t.id=rt.tag_id WHERE rt.resource_id=r.id))
    ) AS metadata
FROM resources r LEFT JOIN resource_files f ON f.resource_id=r.id;

CREATE VIEW IF NOT EXISTS solution_catalog AS
SELECT s.*, d.position, d.preferred, d.linked, d.created_at, d.resource_id,
       r.collection, COALESCE(r.metadata, d.metadata, '{}') AS metadata
FROM solution_files s JOIN solution_details d ON d.solution_id=s.id
LEFT JOIN solution_resource_metadata r ON r.id=d.resource_id;
