# 🚀 Flashwise — Vercel Deployment Guide

> Complete guide to deploying the AI Flashcard Generator on Vercel with a secure backend.

---

## 📁 Project Structure

```
flashwise/
├── api/
│   └── generate.js          ← Vercel serverless function (hides API key)
├── src/
│   └── App.jsx              ← Main React app
├── index.html
├── vite.config.js
├── package.json
└── .env                     ← Local environment variables (never commit this)
```

---

## 📦 Step 1: Initialize the Project

```bash
npm create vite@latest flashwise -- --template react
cd flashwise
npm install
```

---

## 🔒 Step 2: Create the Secure Backend Function

Create the file `api/generate.js`. This runs on Vercel's servers, keeping your API key completely hidden from the browser.

```js
// api/generate.js
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();

  const { text } = req.body;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      messages: [{
        role: "user",
        content: `Generate 10 flashcards from these notes.
Return ONLY a JSON array: [{"question":"...","answer":"..."}]

NOTES: ${text.slice(0, 3000)}`
      }]
    })
  });

  const data = await response.json();
  const raw = data.content.map(b => b.text || "").join("");
  const cards = JSON.parse(raw.replace(/```json|```/g, "").trim());
  res.status(200).json({ cards });
}
```

---

## ⚙️ Step 3: Update vite.config.js

```js
// vite.config.js
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:3000'  // Proxy for local development
    }
  }
})
```

---

## 🔄 Step 4: Update API Call in App.jsx

Replace the `generateFlashcards` function to call your own secure backend instead of Anthropic directly:

```js
// src/App.jsx — update this function
async function generateFlashcards(text) {
  const response = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text })
  });
  const data = await response.json();
  return data.cards;
}
```

---

## 🌿 Step 5: Set Up Git & Push to GitHub

```bash
# Initialize git
git init

# Create a .gitignore file
echo ".env\nnode_modules/" > .gitignore

# Stage and commit all files
git add .
git commit -m "Initial commit — Flashwise app"

# Create a new repo on github.com, then connect it:
git remote add origin https://github.com/YOUR_USERNAME/flashwise.git
git push -u origin main
```

> ⚠️ Never commit your `.env` file. Add it to `.gitignore` as shown above.

---

## 🚀 Step 6: Deploy on Vercel

### Option A — Vercel Dashboard (Recommended for beginners)

```
1. Go to https://vercel.com and sign up for free
2. Click "Add New Project"
3. Click "Import" next to your GitHub repo
4. Leave all settings as default
5. Click "Deploy"
```

Vercel auto-detects Vite and configures everything. Done in ~60 seconds.

### Option B — Vercel CLI

```bash
# Install Vercel CLI globally
npm install -g vercel

# Deploy from your project folder
vercel

# Follow the prompts:
# ? Set up and deploy? → Yes
# ? Which scope? → Your account
# ? Link to existing project? → No
# ? Project name → flashwise
# ? Directory → ./
# ✅ Deployed!
```

---

## 🔑 Step 7: Add Your API Key on Vercel

This is the most important step — your API key must be added as an environment variable on Vercel, **not** in your code.

```
1. Go to https://vercel.com/dashboard
2. Click on your "flashwise" project
3. Go to Settings → Environment Variables
4. Click "Add New"
5. Fill in:
      Name:   ANTHROPIC_API_KEY
      Value:  sk-ant-xxxxxxxxxxxxxxxx
6. Set Environment: Production + Preview + Development
7. Click Save
8. Go to Deployments → click the 3-dot menu → Redeploy
```

---

## 🧪 Step 8: Test Locally Before Deploying

```bash
# Create local .env file
echo "ANTHROPIC_API_KEY=sk-ant-your-key-here" > .env

# Run local Vercel dev server (simulates serverless functions)
npx vercel dev

# App runs at:
# http://localhost:3000
```

> Use `vercel dev` instead of `npm run dev` locally — it simulates the serverless `/api` functions.

---

## ✅ Final Result

Once deployed, your app is live at:

```
https://flashwise.vercel.app
```

### Share URL Format

The deck is encoded directly into the URL hash — no backend needed for sharing:

```
https://flashwise.vercel.app/#share=eyJ0aXRsZSI6Ikds...
```

Anyone who opens this link:
- Sees all the flashcards instantly ✅
- No login required ✅
- No extra API calls ✅

---

## 🔁 Redeployment

Every time you push to GitHub, Vercel **auto-redeploys** your app:

```bash
git add .
git commit -m "Update: added new feature"
git push
# Vercel detects the push and redeploys automatically ✅
```

---

## 🗺️ Architecture Overview

```
User uploads notes
        ↓
Browser → POST /api/generate
        ↓
Vercel Serverless Function (api/generate.js)
        ↓  API key lives here — never exposed to browser
Anthropic Claude API
        ↓
Flashcards JSON returned to browser
        ↓
User studies cards & shares via URL hash
```

---

## 🛠️ Tech Stack Summary

| Layer | Technology |
|---|---|
| Frontend | React 18 + Vite |
| Styling | Inline CSS + Google Fonts |
| AI | Anthropic Claude API (`claude-sonnet-4-20250514`) |
| Backend | Vercel Serverless Functions |
| Hosting | Vercel (Free tier) |
| File Parsing | PDF.js, Mammoth.js (CDN) |

---

## ❓ Common Issues

**Build fails on Vercel**
```bash
# Make sure your package.json has the correct build script
"scripts": {
  "build": "vite build",
  "dev": "vite"
}
```

**API returns 401 Unauthorized**
```
→ Check your ANTHROPIC_API_KEY is set correctly in Vercel Environment Variables
→ Make sure you redeployed after adding the key
```

**Serverless function not found (404 on /api/generate)**
```
→ Make sure the file is at api/generate.js (not src/api/)
→ Vercel only picks up functions from the root /api folder
```

**`vercel dev` not working locally**
```bash
npm install -g vercel
vercel login
vercel dev
```

---

## 📄 License

MIT — free to use, modify, and deploy.
