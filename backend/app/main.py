import json
import os
from typing import AsyncIterator

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.graph import create_initial_state, graph

app = FastAPI(title="LinkedIn Studio API", version="1.0.0")

origins = os.getenv(
    "FRONTEND_ORIGIN",
    "http://localhost:5173",
).split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in origins],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class GenerateRequest(BaseModel):
    topic: str = Field(min_length=3, max_length=1000)


def sse_event(event: str, data: dict) -> str:
    payload = json.dumps(data, ensure_ascii=False)
    return f"event: {event}\ndata: {payload}\n\n"


@app.get("/api/health")
async def health():
    return {"status": "ok", "service": "linkedin-studio"}


@app.post("/api/generate/stream")
async def generate_stream(request: GenerateRequest):
    topic = request.topic.strip()
    if len(topic) < 3:
        raise HTTPException(status_code=422, detail="Topic is too short.")

    async def event_stream() -> AsyncIterator[str]:
        latest = {
            "topic": topic,
            "attempt": 0,
            "draft": "",
            "review_feedback": "",
            "is_approved": False,
        }

        yield sse_event("started", {"topic": topic})

        try:
            async for update in graph.astream(
                create_initial_state(topic),
                stream_mode="updates",
            ):
                for node_name, node_update in update.items():
                    if node_name == "writer":
                        if "attempt" in node_update:
                            latest["attempt"] = node_update["attempt"]
                            yield sse_event(
                                "stage",
                                {
                                    "stage": "writing",
                                    "attempt": latest["attempt"],
                                    "message": (
                                        f"Writing draft {latest['attempt']} of 3"
                                    ),
                                },
                            )
                        else:
                            yield sse_event(
                                "stage",
                                {
                                    "stage": "writing",
                                    "attempt": latest["attempt"],
                                    "message": "Using research to finish the draft",
                                },
                            )

                        messages = node_update.get("messages", [])
                        if messages:
                            last_message = messages[-1]
                            tool_calls = getattr(last_message, "tool_calls", [])
                            if tool_calls:
                                yield sse_event(
                                    "stage",
                                    {
                                        "stage": "research",
                                        "attempt": latest["attempt"],
                                        "message": "Searching for current information",
                                    },
                                )

                    elif node_name == "tools":
                        yield sse_event(
                            "stage",
                            {
                                "stage": "research",
                                "attempt": latest["attempt"],
                                "message": "Research results received",
                            },
                        )

                    elif node_name == "extract_draft":
                        latest["draft"] = node_update.get("draft", "")
                        yield sse_event(
                            "draft",
                            {
                                "draft": latest["draft"],
                                "attempt": latest["attempt"],
                            },
                        )

                    elif node_name == "reviewer":
                        latest["review_feedback"] = node_update.get(
                            "review_feedback", ""
                        )
                        latest["is_approved"] = node_update.get(
                            "is_approved", False
                        )
                        yield sse_event(
                            "review",
                            {
                                "approved": latest["is_approved"],
                                "feedback": latest["review_feedback"],
                                "attempt": latest["attempt"],
                            },
                        )

            yield sse_event(
                "completed",
                {
                    "topic": topic,
                    "attempt": latest["attempt"],
                    "draft": latest["draft"],
                    "review_feedback": latest["review_feedback"],
                    "is_approved": latest["is_approved"],
                },
            )

        except Exception as exc:
            yield sse_event(
                "error",
                {
                    "message": str(exc),
                    "error_type": type(exc).__name__,
                },
            )

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
