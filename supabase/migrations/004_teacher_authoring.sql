-- ECE AI Assistant — Teacher Self-Service Authoring Schema
-- Migration 004: teacher_probes table + audit columns on syllabus_topics
-- Run AFTER migrations 001, 002, and 003.

-- Track faculty edits on syllabus_topics
ALTER TABLE syllabus_topics
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

-- Faculty-authored Socratic probes served directly to students for matching topics
CREATE TABLE IF NOT EXISTS teacher_probes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_slug    TEXT NOT NULL,
  intent        TEXT NOT NULL DEFAULT 'any',
  probe_text    TEXT NOT NULL,
  attempt_stage SMALLINT NOT NULL DEFAULT 0 CHECK (attempt_stage BETWEEN 0 AND 2),
  is_active     BOOLEAN NOT NULL DEFAULT true,
  created_by    UUID REFERENCES users(id),
  created_at    TIMESTAMPTZ DEFAULT now(),
  updated_at    TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_teacher_probes_topic_active
  ON teacher_probes(topic_slug, is_active);

CREATE INDEX IF NOT EXISTS idx_teacher_probes_created_by
  ON teacher_probes(created_by);

-- Row Level Security: all reads/writes go through server-side API routes using service_role
ALTER TABLE teacher_probes ENABLE ROW LEVEL SECURITY;
