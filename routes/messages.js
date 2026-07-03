const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// Confirm the current user can see this thread (i.e. is on the parent project).
function loadThreadForMember(req, res, threadId) {
  const thread = db.prepare('SELECT * FROM threads WHERE id = ?').get(threadId);
  if (!thread) {
    res.status(404).json({ error: 'Thread not found.' });
    return null;
  }
  const member = db
    .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
    .get(thread.project_id, req.user.id);
  if (!member) {
    res.status(403).json({ error: "You're not a member of this project." });
    return null;
  }
  return thread;
}

// Full message history for a thread, each one tagged with who sent it.
router.get('/:threadId/messages', (req, res) => {
  const threadId = Number(req.params.threadId);
  if (!loadThreadForMember(req, res, threadId)) return;

  const messages = db
    .prepare(
      `SELECT m.id, m.role, m.content, m.created_at, u.name AS user_name
       FROM messages m LEFT JOIN users u ON u.id = m.user_id
       WHERE m.thread_id = ? ORDER BY m.id ASC`
    )
    .all(threadId);

  res.json(messages);
});

// Post a message as the current user, then call Claude with the whole
// thread history so far (regardless of which teammate wrote each turn)
// and store the reply.
router.post('/:threadId/messages', async (req, res) => {
  const threadId = Number(req.params.threadId);
  const thread = loadThreadForMember(req, res, threadId);
  if (!thread) return;

  const { content } = req.body || {};
  if (!content || !content.trim()) {
    return res.status(400).json({ error: 'Message cannot be empty.' });
  }

  db.prepare(
    'INSERT INTO messages (thread_id, user_id, role, content) VALUES (?, ?, ?, ?)'
  ).run(threadId, req.user.id, 'user', content.trim());

  const history = db
    .prepare(
      `SELECT m.role, m.content, u.name AS user_name
       FROM messages m LEFT JOIN users u ON u.id = m.user_id
       WHERE m.thread_id = ? ORDER BY m.id ASC`
    )
    .all(threadId);

  // Prefix each user turn with who on the team said it, so Claude can
  // follow a conversation that hops between teammates.
  const apiMessages = history.map((m) => ({
    role: m.role,
    content: m.role === 'user' ? `[${m.user_name}]: ${m.content}` : m.content,
  }));

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: process.env.CLAUDE_MODEL || 'claude-sonnet-5',
        max_tokens: 2048,
        messages: apiMessages,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      const detail = data?.error?.message || 'Unknown error from Claude API.';
      return res.status(502).json({ error: `Claude API error: ${detail}` });
    }

    const replyText = (data.content || [])
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join('\n')
      .trim();

    const info = db
      .prepare('INSERT INTO messages (thread_id, user_id, role, content) VALUES (?, NULL, ?, ?)')
      .run(threadId, 'assistant', replyText);

    res.status(201).json({ id: info.lastInsertRowid, role: 'assistant', content: replyText });
  } catch (err) {
    res.status(502).json({ error: `Could not reach Claude API: ${err.message}` });
  }
});

module.exports = router;
