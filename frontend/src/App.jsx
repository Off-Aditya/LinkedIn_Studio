import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, Check, ChevronDown, Copy, FileText, LoaderCircle, MessageCircle,
  Moon, PenLine, Plus, Repeat2, Send, Sun, ThumbsUp, Trash2, X,
} from "lucide-react";
import { streamGeneration } from "./api";

const steps = [
  { id: "writing", label: "Writing draft", detail: "Putting your idea into words" },
  { id: "research", label: "Checking information", detail: "Looking for relevant information" },
  { id: "review", label: "Reviewing post", detail: "Checking clarity and tone" },
  { id: "revision", label: "Making improvements", detail: "Applying review feedback" },
];

function getInitialTheme() {
  try {
    const preference = window.localStorage.getItem("linkedin-editor-theme");
    if (preference === "light" || preference === "dark") return preference;
  } catch { }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function PostText({ text }) {
  return text.split(/(https?:\/\/[^\s]+|#[\p{L}\p{N}_]+)/gu).map((part, index) => {
    if (/^https?:\/\//i.test(part)) return <a key={index} href={part} target="_blank" rel="noreferrer">{part}</a>;
    if (/^#[\p{L}\p{N}_]+$/u.test(part)) return <span className="post-hashtag" key={index}>{part}</span>;
    return <span key={index}>{part}</span>;
  });
}

function App() {
  const [theme, setTheme] = useState(getInitialTheme);
  const [topic, setTopic] = useState("");
  const [draft, setDraft] = useState("");
  const [feedback, setFeedback] = useState("");
  const [approved, setApproved] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [stage, setStage] = useState("idle");
  const [stageMessage, setStageMessage] = useState("Ready when you are");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);
  const [activeDraftId, setActiveDraftId] = useState(null);
  const [view, setView] = useState("editor");
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const abortRef = useRef(null);

  const wordCount = useMemo(() => draft.trim() ? draft.trim().split(/\s+/).length : 0, [draft]);
  const isDark = theme === "dark";
  const previewLimit = 500;
  const isLong = draft.length > previewLimit;
  const previewText = isLong && !expanded ? `${draft.slice(0, previewLimit).trimEnd()}…` : draft;
  const activeStep = stage === "revision" ? 0 : ({ writing: 0, research: 1, review: 2 }[stage] ?? -1);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#17191c" : "#f5f6f4");
    try {
      window.localStorage.setItem("linkedin-editor-theme", theme);
    } catch { }
  }, [theme]);

  function updateStage(nextStage, message) {
    setStage(nextStage);
    if (message) setStageMessage(message);
  }

  function updateSavedDraft(changes) {
    if (!activeDraftId) return;
    setHistory((items) => items.map((item) => item.id === activeDraftId
      ? { ...item, ...changes, modifiedAt: Date.now() }
      : item));
    setSaved(false);
  }

  async function generate() {
    if (topic.trim().length < 3 || busy) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError("");
    setDraft("");
    setEditing(false);
    setExpanded(false);
    setFeedback("");
    setApproved(false);
    setAttempt(0);
    setActivityOpen(true);
    updateStage("writing", "Writing your post");
    try {
      await streamGeneration(topic.trim(), {
        started: () => setStageMessage("Writing your post"),
        stage: (data) => {
          setAttempt(data.attempt || 0);
          updateStage(data.stage, data.message);
        },
        draft: (data) => {
          setDraft(data.draft || "");
          setAttempt(data.attempt || 0);
          updateStage("review", "Checking the draft");
        },
        review: (data) => {
          setFeedback(data.feedback || "");
          setApproved(Boolean(data.approved));
          setAttempt(data.attempt || 0);
          if (!data.approved && data.attempt < 3) updateStage("revision", "Making improvements from the review");
          else updateStage("review", data.approved ? "Review complete" : "Review complete; please check the draft");
        },
        completed: (data) => {
          const now = Date.now();
          const item = {
            id: now, topic: data.topic, draft: data.draft,
            approved: data.is_approved, feedback: data.review_feedback,
            attempt: data.attempt, createdAt: new Date(now).toLocaleString(), modifiedAt: now,
          };
          setDraft(data.draft || "");
          setFeedback(data.review_feedback || "");
          setApproved(Boolean(data.is_approved));
          setAttempt(data.attempt || 0);
          setHistory((items) => [item, ...items]);
          setActiveDraftId(item.id);
          setSaved(true);
          setStage("completed");
          setStageMessage(data.is_approved ? "Your post is ready to edit" : "Draft ready; please read the review notes");
        },
        error: (data) => {
          setError(data.message || "Something went wrong. Please try again.");
          setStage("error");
        },
      }, controller.signal);
    } catch (err) {
      if (err.name !== "AbortError") {
        setError(err.message || "Could not connect. Check that the writing service is running and try again.");
        setStage("error");
      }
    } finally {
      setBusy(false);
    }
  }

  function newDraft() {
    abortRef.current?.abort();
    setTopic(""); setDraft(""); setFeedback(""); setApproved(false); setAttempt(0);
    setStage("idle"); setStageMessage("Ready when you are"); setError(""); setView("editor");
    setActiveDraftId(null); setSaved(false); setEditing(false); setExpanded(false);
  }

  function cancelGeneration() {
    abortRef.current?.abort();
    setStage("cancelled");
    setStageMessage("Writing stopped");
  }

  async function copyText(text) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("Could not copy the post. Select the text and copy it instead.");
    }
  }

  function saveDraft() {
    if (!topic.trim() && !draft.trim()) return;
    const now = Date.now();
    const existing = history.find((item) => item.id === activeDraftId);
    const item = {
      ...(existing || {}), id: activeDraftId || now, topic: topic.trim(), draft,
      approved, feedback, attempt,
      createdAt: existing?.createdAt || new Date(now).toLocaleString(), modifiedAt: now,
    };
    setHistory((items) => activeDraftId ? items.map((entry) => entry.id === activeDraftId ? item : entry) : [item, ...items]);
    setActiveDraftId(item.id);
    setSaved(true);
  }

  function loadHistory(item) {
    setTopic(item.topic); setDraft(item.draft); setApproved(item.approved); setAttempt(item.attempt);
    setFeedback(item.feedback || ""); setActiveDraftId(item.id); setSaved(true);
    setView("editor"); setEditing(false); setExpanded(false);
    setStage("completed"); setStageMessage("Previous draft opened"); setError("");
  }

  function deleteHistory(id) {
    setHistory((items) => items.filter((item) => item.id !== id));
    if (activeDraftId === id) setActiveDraftId(null);
  }

  function updateTopic(value) {
    const nextTopic = value.slice(0, 1000);
    setTopic(nextTopic);
    updateSavedDraft({ topic: nextTopic });
  }

  function updatePost(value) {
    setDraft(value);
    updateSavedDraft({ draft: value });
  }

  return (
    <div className={`app-shell ${isDark ? "dark" : ""}`}>
      <header className="topbar">
        <button className="brand" onClick={() => setView("editor")} aria-label="LinkedIn-Studio home"><PenLine size={20} strokeWidth={1.8} /><span>LinkedIn Studio</span></button>
        <nav className="top-nav" aria-label="Main navigation">
          <button className={view === "editor" ? "selected" : ""} onClick={() => setView("editor")}>Editor</button>
          <button className={view === "history" ? "selected" : ""} onClick={() => setView("history")}>Recent Drafts{history.length > 0 && <span className="history-count">{history.length}</span>}</button>
        </nav>
        <div className="top-actions">
          <button className="icon-button" title={isDark ? "Use light theme" : "Use dark theme"} aria-label={isDark ? "Use light theme" : "Use dark theme"} onClick={() => setTheme(isDark ? "light" : "dark")}>{isDark ? <Sun size={17} /> : <Moon size={17} />}</button>
          <button className="new-button" onClick={newDraft}><Plus size={15} /> <span>New Post</span></button>
        </div>
      </header>

      {view === "history" ? (
        <main className="history-page">
          <div className="page-title"><div><p className="kicker">YOUR WRITING</p><h1>Recent Drafts</h1></div><button className="new-button" onClick={newDraft}><Plus size={15} /> New Post</button></div>
          {history.length === 0 ? <div className="history-empty"><FileText size={20} /><strong>No saved drafts</strong><span>Drafts you save will appear here for this session.</span><button className="text-button" onClick={() => setView("editor")}>Go to editor</button></div> : (
            <div className="history-list">{history.map((item) => <article className="history-item" key={item.id}>
              <button className="history-open" onClick={() => loadHistory(item)}><span className="history-item-date">Updated {new Date(item.modifiedAt || item.id).toLocaleString()}</span><strong>{item.topic || "Untitled draft"}</strong><span className="history-excerpt">{item.draft.slice(0, 220)}{item.draft.length > 220 ? "…" : ""}</span><span className="history-review">{item.approved ? "Review passed" : item.feedback ? "Review notes available" : "Draft"} · Open draft</span></button>
              <div className="history-actions"><button className="history-copy" onClick={() => copyText(item.draft)} aria-label={`Copy draft: ${item.topic}`}><Copy size={14} /> Copy</button><button className="history-delete" onClick={() => deleteHistory(item.id)} aria-label={`Delete draft: ${item.topic}`}><Trash2 size={14} /></button></div>
            </article>)}</div>
          )}
        </main>
      ) : (
        <main className="workspace-panels">
          <section className="create-panel" aria-labelledby="create-heading">
            <div className="section-heading"><h1 id="create-heading">Create your post</h1><p>Turn your idea into a professional LinkedIn post.</p></div>
            <label htmlFor="topic">Topic</label>
            <textarea id="topic" className="topic-input" value={topic} onChange={(e) => updateTopic(e.target.value)} placeholder="What would you like to share?" rows={5} disabled={busy} />
            <div className="field-meta"><span>A clear topic helps shape the post.</span><span>{topic.length}/1000</span></div>
            <button className="create-button" onClick={generate} disabled={busy || topic.trim().length < 3}>{busy ? <><LoaderCircle className="spin" size={16} /> Creating post…</> : "Create post"}</button>
            {busy && <button className="cancel-button" onClick={cancelGeneration}><X size={14} /> Stop writing</button>}
            {error && <div className="error-message" role="alert">{error}</div>}

            {(feedback || approved) && <section className="review-notes"><div className="review-heading"><h2>Review notes</h2><span className={approved ? "review-result passed" : "review-result"}>{approved ? "Passed" : "Needs a read"}</span></div><p>{feedback || "The draft passed the writing review."}</p>{attempt > 0 && <span className="attempt-note">Reviewed after {attempt} {attempt === 1 ? "attempt" : "attempts"}</span>}</section>}

            {(stage !== "idle" || busy) && <section className="activity-section"><button className="activity-toggle" onClick={() => setActivityOpen((open) => !open)} aria-expanded={activityOpen}><span className="activity-name"><Activity size={15} /> Activity</span><span className="activity-message">{stageMessage}</span>{busy && <LoaderCircle className="spin activity-spinner" size={14} />}<ChevronDown size={16} className={activityOpen ? "chevron open" : "chevron"} /></button>
              {activityOpen && <div className="activity-details"><ol>{steps.map((step, index) => {
                const done = stage === "completed" || (activeStep >= 0 && index < activeStep) || (stage === "revision" && index < 3);
                const current = busy && (index === activeStep || (stage === "revision" && index === 3));
                return <li key={step.id} className={done ? "done" : current ? "current" : ""}><span className="step-marker">{done ? <Check size={12} /> : current ? <LoaderCircle className="spin" size={12} /> : null}</span><span><strong>{step.label}</strong><small>{step.detail}</small></span></li>;
              })}</ol>{attempt > 0 && <p className="attempt-note">Review attempt {Math.min(attempt, 3)} of 3</p>}</div>}
            </section>}
          </section>

          <section className="preview-panel" aria-labelledby="preview-heading">
            <div className="preview-heading"><div><p className="kicker">LIVE PREVIEW</p><h2 id="preview-heading">Your post</h2></div>
              <div className="preview-actions">
                <button className="toolbar-button" onClick={() => copyText(draft)} disabled={!draft}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Copied" : "Copy"}</button>
                {draft && <button className={`toolbar-button ${editing ? "action-selected" : ""}`} onClick={() => setEditing((value) => !value)}>{editing ? <Check size={14} /> : <PenLine size={14} />}{editing ? "Done" : "Edit"}</button>}
                {draft && <button className="toolbar-button" onClick={generate} disabled={busy || topic.trim().length < 3}><Repeat2 size={14} /> Try again</button>}
                {draft && <button className="toolbar-button save-button" onClick={saveDraft} disabled={saved}>{saved ? <Check size={14} /> : <FileText size={14} />}{saved ? "Saved" : "Save draft"}</button>}
              </div>
            </div>

            <article className="linkedin-card" aria-label="LinkedIn post preview">
              <header className="linkedin-profile">
                <div className="profile-avatar" aria-hidden="true">YN</div>
                <div className="profile-copy"><strong>Your Name</strong><span>Your professional headline</span><span>Just now <i className="visibility-dot" aria-label="Visible to everyone">·</i> <span className="public-label">Public</span></span></div>
                <span className="linkedin-mark" aria-label="LinkedIn">in</span>
              </header>
              <div className="linkedin-content">
                {draft ? <>
                  {editing && <textarea className="inline-editor" aria-label="Edit post content" value={draft} onChange={(e) => updatePost(e.target.value)} />}
                  <div className={`post-copy ${isLong && !expanded ? "post-copy-collapsed" : ""}`} aria-live="polite"><PostText text={previewText} /></div>
                  {isLong && <button className="see-more" onClick={() => setExpanded((value) => !value)}>{expanded ? "See less" : "…see more"}</button>}
                </> : <div className="preview-empty"><span>{busy ? <LoaderCircle className="spin" size={17} /> : <PenLine size={17} />}</span><strong>{busy ? "Your draft is being written" : "Your draft will appear here"}</strong><p>{busy ? "The preview will update when the draft arrives." : "Add a topic on the left and choose Create post."}</p></div>}
              </div>
              {draft && <>
                <div className="linkedin-counts"><span>{wordCount} {wordCount === 1 ? "word" : "words"}</span><span>{draft.length} {draft.length === 1 ? "character" : "characters"}</span></div>
                <div className="linkedin-engagement" aria-label="LinkedIn actions preview"><button disabled><ThumbsUp size={17} /> Like</button><button disabled><MessageCircle size={17} /> Comment</button><button disabled><Repeat2 size={17} /> Repost</button><button disabled><Send size={17} /> Send</button></div>
              </>}
            </article>
            {approved && <p className="preview-status">This draft passed review. Read through it and make any edits before sharing.</p>}
          </section>
        </main>
      )}
    </div>
  );
}

export default App;
