BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE assistant_workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title varchar(200) NOT NULL CHECK (length(btrim(title)) > 0),
  updated_at timestamptz(6) NOT NULL DEFAULT now()
);
CREATE INDEX idx_assistant_workspaces_owner ON assistant_workspaces(owner_id, updated_at, id);

-- Tombstones retain opaque IDs when a release is replaced or removed. Authorization
-- and the current revision are checked on each read, including report export.
CREATE TABLE assistant_pins (
  workspace_id uuid NOT NULL REFERENCES assistant_workspaces(id) ON DELETE CASCADE,
  output_id uuid NOT NULL,
  revision_id uuid NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, output_id)
);
CREATE TABLE assistant_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES assistant_workspaces(id) ON DELETE CASCADE,
  output_id uuid,
  file_id uuid,
  extraction uuid,
  stamp char(32),
  page integer,
  text varchar(4000) NOT NULL CHECK (length(btrim(text)) > 0),
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, output_id) REFERENCES assistant_pins(workspace_id, output_id) ON DELETE CASCADE,
  CHECK ((page IS NULL AND file_id IS NULL AND extraction IS NULL AND stamp IS NULL)
    OR (page IS NOT NULL AND page > 0 AND output_id IS NOT NULL AND file_id IS NOT NULL AND extraction IS NOT NULL AND stamp IS NOT NULL))
);
CREATE INDEX assistant_notes_workspace_id_output_id_idx ON assistant_notes(workspace_id,output_id);

-- Store verified paraphrases and source fingerprints only. No raw passages.
CREATE TABLE assistant_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES assistant_workspaces(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  question varchar(2000) NOT NULL CHECK (length(btrim(question)) > 0),
  locale varchar(8) NOT NULL CHECK (locale IN ('vi','en')),
  status varchar(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','complete','failed','cancelled','unavailable')),
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object'),
  created_at timestamptz(6) NOT NULL DEFAULT now(),
  updated_at timestamptz(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX assistant_runs_workspace_id_request_id_key ON assistant_runs(workspace_id,request_id);
CREATE INDEX assistant_runs_workspace_id_created_at_idx ON assistant_runs(workspace_id,created_at);
COMMIT;
