require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const authRoutes = require('./routes/auth');
const projectRoutes = require('./routes/projects');
const messageRoutes = require('./routes/messages');

if (!process.env.JWT_SECRET || !process.env.ANTHROPIC_API_KEY) {
  console.warn(
    '\n⚠  Missing .env file or values. Copy .env.example to .env and fill in ANTHROPIC_API_KEY and JWT_SECRET.\n'
  );
}

const app = express();
app.use(cors());
app.use(express.json());

app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/threads', messageRoutes);

app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Claude Team Relay running at http://localhost:${PORT}`);
});
