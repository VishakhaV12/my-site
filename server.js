require('dotenv').config();
const express = require('express');
const path    = require('path');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Route /api/:fn  →  api/:fn.js
// Clears require cache on each request so edits are picked up without restart.
app.all('/api/:fn', async (req, res) => {
  const fnPath = path.resolve(__dirname, 'api', `${req.params.fn}.js`);
  try {
    delete require.cache[require.resolve(fnPath)];
    const handler = require(fnPath);
    await handler(req, res);
  } catch (err) {
    console.error(`[api/${req.params.fn}]`, err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Serve static site files from this directory
app.use(express.static(__dirname));

// Fallback — serve index.html for any unmatched path
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`\n  ✦  Site running at http://localhost:${PORT}\n`);
});
