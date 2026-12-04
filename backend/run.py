"""Start the API. Use this instead of `uvicorn --reload` on Windows:
--reload forces a SelectorEventLoop, which cannot launch Playwright's browser subprocess."""
import asyncio
import sys

import uvicorn

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())

if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    uvicorn.run("app.main:app", host="127.0.0.1", port=port, log_level="info")
