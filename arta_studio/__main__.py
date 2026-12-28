"""Run Simorgh Studio: python -m arta_studio"""

from __future__ import annotations

import os

import uvicorn

if __name__ == "__main__":
    uvicorn.run(
        "arta_studio.app:app",
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "8000")),
        reload=bool(os.environ.get("ARTA_RELOAD")),
        log_level=os.environ.get("ARTA_LOG_LEVEL", "info"),
    )
