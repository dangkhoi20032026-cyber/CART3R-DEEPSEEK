# CART3R AI — DeepSeek-powered chat clone

A responsive black/crimson chat UI built with HTML, CSS and vanilla JavaScript. A small Node/Express backend calls DeepSeek so the API key never reaches the browser.

## Requirements
- Node.js 18 or newer
- A DeepSeek API key from the official DeepSeek platform

## Setup
1. Extract the project folder.
2. Open a terminal in this folder.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Copy `.env.example` to `.env`.
   - macOS/Linux: `cp .env.example .env`
   - Windows PowerShell: `Copy-Item .env.example .env`
5. Open `.env` and set `DEEPSEEK_API_KEY` to your own key. Keep the key private.
6. Start:
   ```bash
   npm start
   ```
7. Open `http://localhost:3000`.

For development with automatic server restarts, run `npm run dev`.

## Project structure
```text
cart3r-deepseek-clone/
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── .env.example
├── .gitignore
├── package.json
├── README.md
└── server.js
```

## Security notes
- Do not put the API key in `public/`, HTML, or browser JavaScript.
- `.env` is ignored by Git. Never commit it or share screenshots containing the key.
- Use HTTPS when deploying. Add authentication and stricter per-user quotas before exposing a public instance.
- The included rate limit is a basic IP-level safeguard, not a complete abuse-prevention system.
- The app keeps chat history in memory only; refreshing the page clears it. No database or user accounts are included.
- The app forwards user/assistant messages to DeepSeek. Do not submit secrets or sensitive personal information.
- Rotate the key immediately if it is exposed.

## Configuration
- `DEEPSEEK_API_KEY`: required secret.
- `DEEPSEEK_MODEL`: optional model name; defaults to `deepseek-chat`.
- `PORT`: optional local server port; defaults to `3000`.

The backend uses DeepSeek's OpenAI-compatible chat completions endpoint at `https://api.deepseek.com/chat/completions`.
