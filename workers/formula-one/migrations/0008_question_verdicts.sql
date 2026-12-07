CREATE TABLE IF NOT EXISTS f1_question_verdicts (
  year INTEGER NOT NULL,
  question_number INTEGER NOT NULL,
  source_json TEXT NOT NULL,
  verdict_json TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (year, question_number)
);
