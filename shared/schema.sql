CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS issues (
  id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL, priority INTEGER NOT NULL CHECK (priority BETWEEN 1 AND 5),
  status TEXT NOT NULL CHECK (status IN ('open','in_progress','done'))
);
CREATE INDEX IF NOT EXISTS issues_by_project ON issues(projectId, status);
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY, issueId TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  userId TEXT NOT NULL REFERENCES users(id), body TEXT NOT NULL
);
CREATE VIEW IF NOT EXISTS commentFeed AS SELECT id, issueId, userId, body, rowid AS position FROM comments;
CREATE INDEX IF NOT EXISTS comments_by_issue ON comments(issueId);
INSERT OR IGNORE INTO users (id, name) VALUES ('local', 'Local maintainer');
