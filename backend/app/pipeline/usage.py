"""Per-job usage metering: OpenAI tokens per step and Serper API calls.

A job (or an image identification) binds a dict with `track(...)`; every LLM / Serper call made
inside that async context adds to it (asyncio tasks inherit the context).
"""
from contextlib import contextmanager
from contextvars import ContextVar

_current: ContextVar[dict | None] = ContextVar("usage", default=None)


def new_usage() -> dict:
    return {"llm_calls": 0, "input_tokens": 0, "cached_input_tokens": 0, "output_tokens": 0,
            "reasoning_tokens": 0, "by_step": {}, "serper_calls": {}}


@contextmanager
def track(usage: dict):
    token = _current.set(usage)
    try:
        yield usage
    finally:
        _current.reset(token)


def record_llm(step: str, u) -> None:
    usage = _current.get()
    if usage is None or u is None:
        return
    cached = getattr(getattr(u, "prompt_tokens_details", None), "cached_tokens", 0) or 0
    reasoning = getattr(getattr(u, "completion_tokens_details", None), "reasoning_tokens", 0) or 0
    usage["llm_calls"] += 1
    usage["input_tokens"] += u.prompt_tokens or 0
    usage["cached_input_tokens"] += cached
    usage["output_tokens"] += u.completion_tokens or 0
    usage["reasoning_tokens"] += reasoning
    s = usage["by_step"].setdefault(step, {"calls": 0, "input_tokens": 0, "output_tokens": 0})
    s["calls"] += 1
    s["input_tokens"] += u.prompt_tokens or 0
    s["output_tokens"] += u.completion_tokens or 0


def record_serper(kind: str) -> None:
    usage = _current.get()
    if usage is not None:
        usage["serper_calls"][kind] = usage["serper_calls"].get(kind, 0) + 1
