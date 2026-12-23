/**
 * Says that a database file is one of Fairuz's: "Fair" in ASCII, as SQLite's `application_id`. It is
 * looked at before anything else in the file, so it never changes.
 */
export const APPLICATION_ID = 0x46616972;

/**
 * The database as Fairuz first went public with it. Never change what is here once it is on `main`:
 * databases that have it will not get the change. Add a step instead (`steps.ts`).
 *
 * All tables are `STRICT`, so a value of another type is an error where it is written, and each
 * foreign key has an index, or deleting a row and asking for what belongs to one reads a whole table.
 * What search needs is made by `SearchIndex`, since not every SQLite has FTS5.
 */
export const FIRST_VERSION = `
  CREATE TABLE app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT;

  CREATE TABLE plugins (
    id TEXT PRIMARY KEY,
    is_on INTEGER NOT NULL DEFAULT 0,
    -- The files that were there when the learner said yes. None when they never did.
    agreed_files TEXT,
    -- The files that they were told are not the ones they said yes to.
    told_files TEXT,
    -- The learner lets its files change. Whatever is in it by now, nobody has to be asked.
    is_own INTEGER NOT NULL DEFAULT 0,
    -- The files that one of their own had when its folder went away. None while it is there.
    away TEXT,
    -- The files that ran last, to know what is new, and when there was a copy of the data before that.
    ran TEXT,
    backed_up_at TEXT,
    -- plugin.json as it was read last: its items are named with it once the folder is gone.
    json TEXT NOT NULL
  ) STRICT;

  CREATE TABLE free_days (
    day TEXT PRIMARY KEY,
    -- The plan or item it came with, until the learner keeps it free themselves or says so elsewhere.
    came_with TEXT
  ) STRICT;

  CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT '',
    tutor_note TEXT NOT NULL DEFAULT '',
    starts_json TEXT NOT NULL DEFAULT '[]',
    setup_reply_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_opened_at TEXT
  ) STRICT;

  -- Paths of files in the library are relative to the data folder.
  CREATE TABLE resources (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'pdf',
    title TEXT NOT NULL,
    title_is_own INTEGER NOT NULL DEFAULT 0,
    sha256 TEXT NOT NULL,
    file_path TEXT NOT NULL,
    -- The file that a PDF was made from.
    original_path TEXT,
    -- The text of a file that has its own, as it was read, and where its pages begin.
    text_path TEXT,
    page_starts_json TEXT,
    web_address TEXT,
    came_from TEXT,
    capture_profile TEXT NOT NULL DEFAULT 'vision_first',
    script_direction TEXT NOT NULL DEFAULT 'unknown',
    is_scanned INTEGER NOT NULL DEFAULT 0,
    page_count INTEGER NOT NULL,
    page_labels_json TEXT NOT NULL DEFAULT '[]',
    toc_json TEXT NOT NULL DEFAULT '[]',
    -- The text of the pages up to this one is in page_texts, and the rest is still to be read.
    pages_read INTEGER NOT NULL DEFAULT 0,
    -- It was looked through for pages to read from their picture.
    pictures_planned INTEGER NOT NULL DEFAULT 0,
    about_own TEXT,
    about_noted TEXT NOT NULL DEFAULT '',
    -- The message with which the tutor heard of it.
    told_in TEXT,
    last_page INTEGER,
    last_viewed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_resources_project ON resources(project_id);

  CREATE TABLE page_texts (
    resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    page_num INTEGER NOT NULL,
    content TEXT NOT NULL,
    PRIMARY KEY (resource_id, page_num)
  ) STRICT;

  -- Pages whose text is read from their picture, each from when that was decided.
  CREATE TABLE read_pages (
    resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    page_num INTEGER NOT NULL,
    -- The file's own text of the page is right, and is kept with what its pictures have.
    adds INTEGER NOT NULL,
    tries INTEGER NOT NULL DEFAULT 0,
    -- 'waits', 'read', or 'nothing' when there is nothing to read or it could not be read.
    state TEXT NOT NULL DEFAULT 'waits',
    -- What was read, with its places: JSON, compressed. It is long, so it comes last.
    lines BLOB,
    PRIMARY KEY (resource_id, page_num)
  ) STRICT;
  CREATE INDEX idx_read_pages_waiting
    ON read_pages(resource_id, tries, page_num) WHERE state = 'waits';

  -- The time spent with each page by day.
  CREATE TABLE reading_time (
    resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    page_num INTEGER NOT NULL,
    day TEXT NOT NULL,
    seconds INTEGER NOT NULL,
    PRIMARY KEY (resource_id, page_num, day)
  ) STRICT;

  CREATE TABLE threads (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    scope TEXT NOT NULL,
    title TEXT NOT NULL,
    resource_id TEXT REFERENCES resources(id) ON DELETE SET NULL,
    page_num INTEGER,
    pinned INTEGER NOT NULL DEFAULT 0,
    -- The session of a provider that goes on with the chat, and whose it is.
    provider_session_id TEXT,
    provider_id TEXT,
    -- The provider, the model and the effort that the chat goes on with.
    ai_json TEXT,
    -- Where a side chat branched off, and the passage it is about.
    parent_thread_id TEXT REFERENCES threads(id) ON DELETE SET NULL,
    parent_message_id TEXT,
    quote TEXT,
    -- Up to when it was read for what it is about, and at how many messages of the learner's.
    topics_read_at TEXT,
    topics_read_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_threads_project ON threads(project_id, updated_at);
  CREATE INDEX idx_threads_resource ON threads(resource_id);
  CREATE INDEX idx_threads_parent ON threads(parent_thread_id);

  CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    capture_ids_json TEXT NOT NULL DEFAULT '[]',
    drawing_ids_json TEXT NOT NULL DEFAULT '[]',
    artifact_ids_json TEXT NOT NULL DEFAULT '[]',
    steps_json TEXT NOT NULL DEFAULT '[]',
    quiz_ref_json TEXT,
    answer_ref_json TEXT,
    work_ref_json TEXT,
    reports_json TEXT NOT NULL DEFAULT '[]',
    tutor_changes_json TEXT NOT NULL DEFAULT '[]',
    skill_id TEXT,
    -- The file can be gone.
    cited_resource_id TEXT,
    -- What was open when it was sent. Nothing reads it yet: it cannot be found out afterwards.
    view_json TEXT,
    -- The provider, the model and the effort a reply was asked of, null for what the provider uses by
    -- itself. Nothing reads it yet, as above.
    ai_json TEXT,
    turn_id TEXT,
    stop_reason TEXT,
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_messages_thread ON messages(thread_id, created_at);

  -- What the tutor and its helpers were sent from each file, kept as long as the chat.
  -- Search excerpts have no page: they only count in tokens.
  CREATE TABLE page_reads (
    id INTEGER PRIMARY KEY,
    sha256 TEXT,
    page_num INTEGER,
    thread_id TEXT NOT NULL,
    turn_id TEXT,
    tokens INTEGER NOT NULL,
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_page_reads_thread ON page_reads(thread_id);
  CREATE INDEX idx_page_reads_pdf ON page_reads(sha256, created_at);
  CREATE TRIGGER page_reads_go_with_chat AFTER DELETE ON threads
  BEGIN
    DELETE FROM page_reads WHERE thread_id = OLD.id;
  END;

  -- Passages and areas of a file. For source, see CropSource.
  CREATE TABLE crops (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    thread_id TEXT REFERENCES threads(id) ON DELETE SET NULL,
    page_num INTEGER NOT NULL,
    spot_json TEXT NOT NULL,
    dpi INTEGER NOT NULL,
    capture_kind TEXT NOT NULL DEFAULT 'crop',
    image_path TEXT,
    extracted_text TEXT NOT NULL DEFAULT '',
    written TEXT,
    source TEXT NOT NULL DEFAULT 'learner',
    margin_note_json TEXT,
    -- The plugin whose items have a note there.
    plugin_id TEXT,
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_crops_page ON crops(resource_id, page_num);
  CREATE INDEX idx_crops_project ON crops(project_id);
  CREATE INDEX idx_crops_thread ON crops(thread_id);

  CREATE TABLE thread_captures (
    thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    crop_id TEXT NOT NULL REFERENCES crops(id) ON DELETE CASCADE,
    added_at TEXT NOT NULL,
    -- It waits in the chat's message box.
    queued INTEGER NOT NULL DEFAULT 0,
    -- Whether it goes with its picture, and whether the learner said so themselves.
    picture INTEGER NOT NULL DEFAULT 1,
    picture_chosen INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (thread_id, crop_id)
  ) STRICT;
  CREATE INDEX idx_thread_captures_crop ON thread_captures(crop_id);

  -- The picture each passage of a message went out with, or null when it went as text. A passage
  -- gets another picture when something is drawn over it, and an old message keeps its own.
  CREATE TABLE sent_pictures (
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    crop_id TEXT NOT NULL REFERENCES crops(id) ON DELETE CASCADE,
    image_path TEXT,
    PRIMARY KEY (message_id, crop_id)
  ) STRICT;
  CREATE INDEX idx_sent_pictures_crop ON sent_pictures(crop_id);

  CREATE TABLE guided_readings (
    thread_id TEXT PRIMARY KEY REFERENCES threads(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    reading_json TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_guided_readings_project ON guided_readings(project_id);
  CREATE INDEX idx_guided_readings_resource ON guided_readings(resource_id);

  -- What the learner drew on the pages of their files, a row for each stroke.
  CREATE TABLE ink_strokes (
    id TEXT PRIMARY KEY,
    resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    page_num INTEGER NOT NULL,
    kind TEXT NOT NULL,
    color TEXT NOT NULL,
    size REAL NOT NULL,
    felt INTEGER NOT NULL,
    points_json TEXT NOT NULL,
    -- What it is on in running text, where it can go over several pages.
    on_json TEXT,
    first_page INTEGER NOT NULL,
    last_page INTEGER NOT NULL,
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_ink_strokes_page ON ink_strokes(resource_id, page_num);

  CREATE TABLE tutor_drawings (
    id TEXT PRIMARY KEY,
    resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
    page_num INTEGER NOT NULL,
    -- What only points goes with its chat, and what was kept stays: see forgetChat.
    thread_id TEXT REFERENCES threads(id) ON DELETE SET NULL,
    turn_id TEXT,
    state TEXT NOT NULL,
    -- The drawing that this one took the place of, and what that was before.
    replaces TEXT,
    state_before TEXT,
    items_json TEXT NOT NULL,
    papers_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_tutor_drawings_page ON tutor_drawings(resource_id, page_num);
  CREATE INDEX idx_tutor_drawings_thread ON tutor_drawings(thread_id);

  CREATE TABLE note_pages (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    crop_id TEXT REFERENCES crops(id) ON DELETE CASCADE,
    -- None until it was opened in the editor, which makes it from the Markdown.
    content_json TEXT,
    markdown TEXT NOT NULL DEFAULT '',
    -- What was open when it was made. Nothing reads it yet, as in messages.
    view_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    learner_updated_at TEXT
  ) STRICT;
  CREATE INDEX idx_note_pages_project ON note_pages(project_id, updated_at);
  CREATE UNIQUE INDEX idx_note_pages_crop ON note_pages(crop_id) WHERE crop_id IS NOT NULL;

  -- What the tutor adds to a note, or changes in it.
  CREATE TABLE note_additions (
    id TEXT PRIMARY KEY,
    note_page_id TEXT NOT NULL REFERENCES note_pages(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    thread_id TEXT REFERENCES threads(id) ON DELETE SET NULL,
    turn_id TEXT,
    -- The learner's message that this reply answers.
    message_id TEXT,
    made_note INTEGER NOT NULL DEFAULT 0,
    caption TEXT,
    markdown TEXT NOT NULL,
    replaces TEXT,
    or_at_end INTEGER NOT NULL DEFAULT 0,
    swap_json TEXT,
    -- The note from before, for a week, whatever is undone or kept.
    before_json TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    error TEXT,
    created_at TEXT NOT NULL,
    resolved_at TEXT
  ) STRICT;
  CREATE INDEX idx_note_additions_page ON note_additions(note_page_id, status, created_at);
  CREATE INDEX idx_note_additions_project ON note_additions(project_id);
  CREATE INDEX idx_note_additions_thread ON note_additions(thread_id);

  CREATE TABLE drawings (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    image_path TEXT NOT NULL,
    width INTEGER,
    height INTEGER,
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_drawings_project_id ON drawings(project_id);

  CREATE TABLE artifacts (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    primitive TEXT NOT NULL,
    title TEXT NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0,
    skill_id TEXT,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_artifacts_project_id ON artifacts(project_id);

  -- One row is one name; same_as is the name it was merged into.
  CREATE TABLE topics (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    key TEXT NOT NULL,
    same_as TEXT REFERENCES topics(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    UNIQUE (project_id, key)
  ) STRICT;
  CREATE INDEX idx_topics_same_as ON topics(same_as);
  -- The topic each name belongs to, through any number of merges.
  CREATE VIEW topic_names AS
    WITH RECURSIVE names (id, topic_id, topic) AS (
      SELECT id, id, name FROM topics WHERE same_as IS NULL
      UNION ALL
      SELECT t.id, n.topic_id, n.topic FROM topics t JOIN names n ON t.same_as = n.id
    )
    SELECT id, topic_id, topic FROM names;

  -- What a chat is about.
  CREATE TABLE thread_topics (
    thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    PRIMARY KEY (thread_id, topic_id)
  ) STRICT;
  CREATE INDEX idx_thread_topics_topic ON thread_topics(topic_id);

  -- The questions of quizzes in the words they were asked in, which outlive their quiz.
  CREATE TABLE asked_questions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    item_json TEXT NOT NULL,
    topic_id TEXT REFERENCES topics(id) ON DELETE SET NULL,
    resource_id TEXT REFERENCES resources(id) ON DELETE SET NULL,
    page_num INTEGER,
    first_asked_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_asked_questions_project ON asked_questions(project_id);
  CREATE INDEX idx_asked_questions_page ON asked_questions(resource_id, page_num);
  CREATE INDEX idx_asked_questions_topic ON asked_questions(topic_id);

  -- One sitting of a quiz, with its questions as they are asked. Answers autosave here; each
  -- becomes an attempt once it is checked or handed in.
  CREATE TABLE assessment_runs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'in_progress',
    item_ids_json TEXT,
    asked_json TEXT NOT NULL,
    answers_json TEXT NOT NULL DEFAULT '{}',
    elapsed_seconds INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    submitted_at TEXT
  ) STRICT;
  CREATE INDEX idx_assessment_runs_artifact ON assessment_runs(artifact_id, status, created_at);
  CREATE INDEX idx_assessment_runs_project ON assessment_runs(project_id);

  -- artifact_id and run_id can name a quiz that was deleted: its answers stay.
  CREATE TABLE attempts (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL REFERENCES asked_questions(id),
    artifact_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    response_text TEXT NOT NULL DEFAULT '',
    drawing_id TEXT REFERENCES drawings(id) ON DELETE SET NULL,
    said_unknown INTEGER NOT NULL DEFAULT 0,
    confidence TEXT,
    hints_used INTEGER NOT NULL DEFAULT 0,
    asked_tutor INTEGER NOT NULL DEFAULT 0,
    seconds INTEGER,
    is_correct INTEGER,
    score REAL,
    error_type TEXT,
    feedback TEXT NOT NULL DEFAULT '',
    grading_json TEXT,
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_attempts_project_id ON attempts(project_id, created_at);
  CREATE INDEX idx_attempts_artifact_id ON attempts(artifact_id, item_id);
  CREATE INDEX idx_attempts_question_id ON attempts(question_id);
  CREATE INDEX idx_attempts_run_id ON attempts(run_id);
  CREATE INDEX idx_attempts_drawing ON attempts(drawing_id) WHERE drawing_id IS NOT NULL;

  -- Each has a page, which is an artifact and goes with it.
  CREATE TABLE mistakes (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    artifact_id TEXT NOT NULL UNIQUE REFERENCES artifacts(id) ON DELETE CASCADE,
    thread_id TEXT REFERENCES threads(id) ON DELETE SET NULL,
    error_type TEXT NOT NULL,
    topic TEXT NOT NULL,
    topic_id TEXT REFERENCES topics(id) ON DELETE SET NULL,
    resolved INTEGER NOT NULL DEFAULT 0,
    resolved_at TEXT,
    resolved_by TEXT,
    times_reopened INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX idx_mistakes_project_id ON mistakes(project_id, resolved);
  CREATE INDEX idx_mistakes_topic ON mistakes(topic_id);
  CREATE INDEX idx_mistakes_thread ON mistakes(thread_id);

  -- Whatever plugins save.
  CREATE TABLE plugin_items (
    id TEXT PRIMARY KEY,
    plugin_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    -- None for what belongs to no project.
    project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    -- Made inside a note, for good. Its note can be gone.
    in_note INTEGER NOT NULL DEFAULT 0,
    note_page_id TEXT REFERENCES note_pages(id) ON DELETE SET NULL,
    orphaned_at TEXT,
    -- The plugin's own JSON and the number of its format; what its toMarkdown and toImage made.
    data TEXT,
    data_version INTEGER,
    markdown TEXT,
    -- As JSON, and going where the data goes: the ideas it is about, what it has in the margins of
    -- files (PluginMarginNote), and what of it can be worked on with the tutor (WorkPart).
    topics TEXT,
    notes TEXT,
    parts TEXT,
    -- When data was saved last: a picture of it stays right when only the title changed since.
    data_updated_at TEXT NOT NULL,
    image_drawing_id TEXT REFERENCES drawings(id) ON DELETE SET NULL,
    image_stale INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    -- None while only the tutor has changed it.
    learner_updated_at TEXT,
    -- The reply that made it, if one did. It outlives its chat.
    made_thread_id TEXT,
    made_turn_id TEXT
  ) STRICT;
  CREATE INDEX idx_plugin_items_project ON plugin_items(project_id, updated_at);
  CREATE INDEX idx_plugin_items_note ON plugin_items(note_page_id);
  CREATE INDEX idx_plugin_items_image
    ON plugin_items(image_drawing_id) WHERE image_drawing_id IS NOT NULL;

  -- The other version of an item that the tutor changed, for undo. What is long comes last: the
  -- rest is read often.
  CREATE TABLE plugin_item_versions (
    item_id TEXT PRIMARY KEY REFERENCES plugin_items(id) ON DELETE CASCADE,
    -- Whether the tutor's change is in this version, and so not in the item.
    has_change INTEGER NOT NULL,
    -- Certain that this version and the item differ by the tutor's change and by nothing else.
    is_alike INTEGER NOT NULL DEFAULT 0,
    -- The reply the change came from, and with which message the tutor heard last where it is.
    thread_id TEXT REFERENCES threads(id) ON DELETE SET NULL,
    turn_id TEXT,
    told_out INTEGER NOT NULL DEFAULT 0,
    told_with TEXT,
    kept_at TEXT NOT NULL,
    size INTEGER NOT NULL,
    data TEXT,
    data_version INTEGER,
    markdown TEXT,
    topics TEXT,
    notes TEXT,
    parts TEXT,
    -- What the learner went on from in the item, while that and this version are alike. Its data is
    -- JSON null when there was nothing, and NULL when it is not known.
    since TEXT,
    since_version INTEGER,
    since_markdown TEXT,
    since_topics TEXT,
    since_notes TEXT,
    since_parts TEXT
  ) STRICT;
  CREATE INDEX idx_plugin_item_versions_thread ON plugin_item_versions(thread_id);

  -- Where each note of an item stands in the margin, and what the learner did with it.
  CREATE TABLE margin_notes (
    item_id TEXT NOT NULL REFERENCES plugin_items(id) ON DELETE CASCADE,
    note_id TEXT NOT NULL,
    -- What was looked for, to know when that has to be done again.
    place TEXT NOT NULL,
    -- The mark in the file, which other notes can share. None where there is no such page. The mark
    -- can be gone: one that is taken off is deleted when Fairuz starts.
    crop_id TEXT,
    -- It stands at the top of its page, since its place was not found there.
    is_lost INTEGER NOT NULL DEFAULT 0,
    -- Not 0 once the learner took it off, and it stays off, whatever it says from then on. For each
    -- mark it counts how often they did that, so that Undo brings back what went last.
    taken_off INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (item_id, note_id)
  ) STRICT;
  CREATE INDEX idx_margin_notes_crop ON margin_notes(crop_id);

  -- Where the learner is with what they work on in a chat of its own.
  CREATE TABLE work_places (
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL REFERENCES plugin_items(id) ON DELETE CASCADE,
    part_id TEXT NOT NULL,
    thread_id TEXT REFERENCES threads(id) ON DELETE SET NULL,
    state_json TEXT NOT NULL,
    PRIMARY KEY (item_id, part_id)
  ) STRICT;
  CREATE UNIQUE INDEX idx_work_places_thread ON work_places(thread_id);
  CREATE INDEX idx_work_places_project ON work_places(project_id);

  -- Which sittings of a quiz have counted for what is worked on in an item.
  CREATE TABLE counted_quizzes (
    item_id TEXT NOT NULL REFERENCES plugin_items(id) ON DELETE CASCADE,
    part_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    score_json TEXT NOT NULL,
    PRIMARY KEY (item_id, part_id)
  ) STRICT;
`;
