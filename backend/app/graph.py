import os
import re

from dotenv import load_dotenv
from langchain_core.messages import ToolMessage
from langchain_groq import ChatGroq
from langchain_tavily import TavilySearch
from langgraph.graph import END, START, StateGraph
from langgraph.prebuilt import ToolNode

from app.prompts import REVIEWER_SYSTEM_PROMPT, WRITER_SYSTEM_PROMPT
from app.state import State

load_dotenv()

required_keys = ["GROQ_API_KEY", "TAVILY_API_KEY"]
missing_keys = [key for key in required_keys if not os.getenv(key)]
if missing_keys:
    raise RuntimeError(
        "Missing environment variables: " + ", ".join(missing_keys)
    )

search_tool = TavilySearch(max_results=3)
tools = [search_tool]

writer_llm = ChatGroq(
    model=os.getenv("WRITER_MODEL", "openai/gpt-oss-120b"),
    temperature=0.7,
)
writer_llm_with_tools = writer_llm.bind_tools(tools)

review_llm = ChatGroq(
    model=os.getenv("REVIEWER_MODEL", "openai/gpt-oss-120b"),
    temperature=0.2,
)

tool_node = ToolNode(tools)


def writer_node(state: State) -> dict:
    last_message = state["messages"][-1] if state["messages"] else None
    continuing_after_tool = isinstance(last_message, ToolMessage)

    if continuing_after_tool:
        attempt = state["attempt"]
        conversation = [
            ("system", WRITER_SYSTEM_PROMPT),
            *state["messages"],
        ]
        response = writer_llm_with_tools.invoke(conversation)
        return {"messages": [response]}

    attempt = state.get("attempt", 0) + 1

    if attempt == 1:
        user_message = (
            f"Write a LinkedIn post on this topic: {state['topic']}. "
            "If you need current information, search the web first."
        )
    else:
        user_message = (
            f"Your previous draft on '{state['topic']}' was rejected.\n\n"
            f"Reviewer's feedback:\n{state['review_feedback']}\n\n"
            "Write a new improved draft that fixes every issue. "
            "Do not repeat the same mistakes."
        )

    conversation = [
        ("system", WRITER_SYSTEM_PROMPT),
        *state["messages"],
        ("human", user_message),
    ]
    response = writer_llm_with_tools.invoke(conversation)

    return {
        "messages": [("human", user_message), response],
        "attempt": attempt,
    }


def extract_draft_node(state: State) -> dict:
    content = state["messages"][-1].content
    if isinstance(content, str):
        draft = content.strip()
    elif isinstance(content, list):
        draft = "\n".join(
            item if isinstance(item, str) else item.get("text", "")
            for item in content
            if isinstance(item, (str, dict))
        ).strip()
    else:
        draft = str(content)
    return {"draft": draft}


def reviewer_node(state: State) -> dict:
    prompt = (
        "Review this LinkedIn post draft:\n\n"
        f"{state['draft']}\n\n"
        "Evaluate it against all the specified criteria."
    )
    response = review_llm.invoke(
        [
            ("system", REVIEWER_SYSTEM_PROMPT),
            ("human", prompt),
        ]
    )

    content = response.content
    if isinstance(content, str):
        review_text = content.strip()
    elif isinstance(content, list):
        review_text = "\n".join(
            item if isinstance(item, str) else item.get("text", "")
            for item in content
            if isinstance(item, (str, dict))
        ).strip()
    else:
        review_text = str(content)

    verdict_section = review_text.upper().split("FEEDBACK:", 1)[0]
    is_approved = bool(re.search(r"VERDICT\s*:\s*APPROVED\b", verdict_section))

    feedback_match = re.search(
        r"FEEDBACK\s*:\s*(.*)",
        review_text,
        flags=re.IGNORECASE | re.DOTALL,
    )
    feedback = feedback_match.group(1).strip() if feedback_match else review_text

    return {
        "review_feedback": feedback,
        "is_approved": is_approved,
    }


def should_use_tool(state: State) -> str:
    last_message = state["messages"][-1]
    if getattr(last_message, "tool_calls", None):
        return "tools"
    return "extract_draft"


def should_stop_looping(state: State) -> str:
    if state["is_approved"] or state["attempt"] >= 3:
        return END
    return "writer"


builder = StateGraph(State)
builder.add_node("writer", writer_node)
builder.add_node("tools", tool_node)
builder.add_node("extract_draft", extract_draft_node)
builder.add_node("reviewer", reviewer_node)

builder.add_edge(START, "writer")
builder.add_conditional_edges("writer", should_use_tool)
builder.add_edge("tools", "writer")
builder.add_edge("extract_draft", "reviewer")
builder.add_conditional_edges("reviewer", should_stop_looping)

graph = builder.compile()


def create_initial_state(topic: str) -> State:
    return {
        "topic": topic,
        "messages": [],
        "draft": "",
        "review_feedback": "",
        "is_approved": False,
        "attempt": 0,
    }
