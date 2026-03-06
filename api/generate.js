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
          content: `Generate 10 flashcards. Return ONLY JSON array: [{"question":"...","answer":"..."}]\n\nNOTES: ${text.slice(0, 3000)}`
        }]
      })
    });
  
    const data = await response.json();
    const raw = data.content.map(b => b.text || "").join("");
    res.status(200).json({ cards: JSON.parse(raw.replace(/```json|```/g, "").trim()) });
  }