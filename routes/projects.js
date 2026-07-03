const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// Confirm the current user belongs to a project, or send 403/404.
function assertMember(req, res, projectId) {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return null;
  }
  const member = db
    .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
    .get(projectId, req.user.id);
  if (!member) {
    res.status(403).json({ error: "You're not a member of this project." });
    return null;
  }
  return project;
}

// List every project the current user belongs to, with teammate roster.
router.get('/', (req, res) => {
  const projects = db
    .prepare(
      `SELECT p.* FROM projects p
       JOIN project_members pm ON pm.project_id = p.id
       WHERE pm.user_id = ?
       ORDER BY p.created_at DESC`
    )
    .all(req.user.id);

  const withMembers = projects.map((p) => ({
    ...p,
    members: db
      .prepare(
        `SELECT u.id, u.name, u.email FROM users u
         JOIN project_members pm ON pm.user_id = u.id
         WHERE pm.project_id = ?`
      )
      .all(p.id),
  }));

  res.json(withMembers);
});

// Create a project. Creator is automatically the first member.
router.post('/', (req, res) => {
  const { name } = req.body || {};
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Give the project a name.' });
  }

  const info = db
    .prepare('INSERT INTO projects (name, created_by) VALUES (?, ?)')
    .run(name.trim(), req.user.id);
  db.prepare('INSERT INTO project_members (project_id, user_id) VALUES (?, ?)').run(
    info.lastInsertRowid,
    req.user.id
  );

  res.status(201).json({ id: info.lastInsertRowid, name: name.trim() });
});

// Invite a teammate by email. They must already have an account.
router.post('/:id/members', (req, res) => {
  const projectId = Number(req.params.id);
  if (!assertMember(req, res, projectId)) return;

  const { email } = req.body || {};
  if (!email) return res.status(400).json({ error: 'Enter a teammate email.' });

  const user = db.prepare('SELECT id, name, email FROM users WHERE email = ?').get(email.toLowerCase());
  if (!user) {
    return res.status(404).json({ error: 'No account exists with that email yet. Ask them to sign up first.' });
  }

  const already = db
    .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
    .get(projectId, user.id);
  if (already) {
    return res.status(409).json({ error: `${user.name} is already on this project.` });
  }

  db.prepare('INSERT INTO project_members (project_id, user_id) VALUES (?, ?)').run(projectId, user.id);
  res.status(201).json(user);
});

// List threads within a project, with a preview of who spoke last.
router.get('/:id/threads', (req, res) => {
  const projectId = Number(req.params.id);
  if (!assertMember(req, res, projectId)) return;

  const threads = db
    .prepare('SELECT * FROM threads WHERE project_id = ? ORDER BY created_at DESC')
    .all(projectId);

  const withPreview = threads.map((t) => {
    const last = db
      .prepare(
        `SELECT m.role, m.content, m.created_at, u.name AS user_name
         FROM messages m LEFT JOIN users u ON u.id = m.user_id
         WHERE m.thread_id = ? ORDER BY m.id DESC LIMIT 1`
      )
      .get(t.id);
    return { ...t, last };
  });

  res.json(withPreview);
});

// Create a new thread inside a project.
router.post('/:id/threads', (req, res) => {
  const projectId = Number(req.params.id);
  if (!assertMember(req, res, projectId)) return;

  const { title } = req.body || {};
  const info = db
    .prepare('INSERT INTO threads (project_id, title, created_by) VALUES (?, ?, ?)')
    .run(projectId, (title || 'Untitled thread').trim(), req.user.id);

  res.status(201).json({ id: info.lastInsertRowid, title: title || 'Untitled thread' });
});

module.exports = router;
