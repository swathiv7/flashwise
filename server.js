import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

if (!ANTHROPIC_API_KEY) {
  console.warn('⚠️  ANTHROPIC_API_KEY is not set. Flashcard generation will fail.');
  console.warn('Please set ANTHROPIC_API_KEY in your .env file');
}

app.post('/generate', async (req, res) => {
  try {
    const { text } = req.body;

    if (!text || !text.trim()) {
      return res.status(400).json({ error: 'No text provided' });
    }

    if (!ANTHROPIC_API_KEY) {
      return res.status(500).json({ 
        error: 'API key not configured. Set ANTHROPIC_API_KEY environment variable.' 
      });
    }

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1000,
        messages: [{
          role: 'user',
          content: `You are a study assistant. Read the following notes and generate exactly 10 flashcards.\nReturn ONLY a valid JSON array with no markdown, no backticks, no explanation.\nFormat: [{"question":"...","answer":"..."}]\nCover key concepts, definitions, and important facts.\n\nNOTES:\n${text.slice(0, 3000)}`
        }]
      })
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error?.message || `Anthropic API error: ${response.status}`);
    }

    const data = await response.json();
    
    if (!data.content || !Array.isArray(data.content)) {
      throw new Error('Invalid response format from Anthropic API');
    }

    const raw = data.content.map(b => b.text || '').join('');
    const cards = JSON.parse(raw.replace(/```json|```/g, '').trim());
    
    if (!Array.isArray(cards)) {
      throw new Error('Generated flashcards are not in array format');
    }

    res.json({ cards });
  } catch (err) {
    console.error('API Error:', err);
    res.status(500).json({ 
      error: err.message || 'Failed to generate flashcards' 
    });
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`🚀 Development API server running on http://localhost:${PORT}`);
});
