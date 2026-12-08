# LinkedIn Studio

A React + Vite workspace connected to a FastAPI and LangGraph backend. It generates LinkedIn posts, optionally researches current information with Tavily, reviews the draft against seven criteria, and revises rejected drafts up to three attempts.

## Requirements

- Python 3.10+
- Node.js 18+
- Groq API key
- Tavily API key

## Project structure

```text
linkedin-studio/
├── backend/
│   ├── app/
│   │   ├── __init__.py
│   │   ├── graph.py
│   │   ├── main.py
│   │   ├── prompts.py
│   │   └── state.py
│   ├── .env.example
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api.js
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── styles.css
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
└── README.md
```

## Backend setup

Open a terminal in `backend`:

```bash
python -m venv .venv
```

Windows PowerShell:

```powershell
.venv\Scripts\Activate.ps1
```

Install dependencies:

```bash
pip install -r requirements.txt
```

Copy `.env.example` to `.env` and add your keys:

```env
GROQ_API_KEY=your_groq_api_key
TAVILY_API_KEY=your_tavily_api_key
FRONTEND_ORIGIN=http://localhost:5173
```

Start FastAPI from the `backend` directory:

```bash
uvicorn app.main:app --reload --port 8000
```

API health check: http://localhost:8000/api/health

## Frontend setup

Open another terminal in `frontend`:

```bash
npm install
```

Copy `.env.example` to `.env`:

```env
VITE_API_URL=http://localhost:8000
```

Start Vite:

```bash
npm run dev
```

Open http://localhost:5173

## Workflow

1. React sends the topic to `POST /api/generate/stream`.
2. FastAPI streams named Server-Sent Events to the browser.
3. LangGraph runs the writer node.
4. If the writer calls Tavily, the tool node runs and returns its result to the writer.
5. The draft is extracted and sent to the reviewer.
6. Approved drafts finish the graph. Rejected drafts return to the writer with feedback until approval or three attempts.
7. The browser updates the workflow timeline, reviewer feedback, and editable post preview as events arrive.

## Notes

- The history list currently lives in frontend memory. It resets when the browser page is refreshed.
- The generated post is editable in the preview. Editing it does not rerun the reviewer automatically.
- The frontend streams with `fetch()` and reads the SSE response body because the standard browser `EventSource` API does not support POST request bodies.
- Do not expose API keys in frontend environment variables.
- The SSE endpoint reports workflow errors as an `error` event.

## Editor layout

The frontend uses a split editor workspace: the left panel contains the post brief and review feedback, while the main document area contains the editable LinkedIn post. Workflow activity is collapsed by default and can be expanded when you want to inspect Writer, Tavily Search, Reviewer, and revision progress. The layout supports both light and dark themes and stacks into one column on smaller screens.
