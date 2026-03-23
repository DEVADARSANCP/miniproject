#!/usr/bin/env python3
"""
Minecraft Bot Web Dashboard — FastAPI Server
Wraps the MCP Middleware and serves the Minecraft-themed frontend.
"""

import json
import asyncio
import sys
import os
from pathlib import Path
from typing import Any, Dict

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
import uvicorn

# Import middleware classes from existing module
from middleware import Middleware


# ============================================================================
# Models
# ============================================================================

class CommandRequest(BaseModel):
    message: str


class InGameCommandRequest(BaseModel):
    prompt: str
    username: str = "UnknownPlayer"


class CommandResponse(BaseModel):
    status: str
    tool: str = None
    arguments: dict = None
    result: Any = None
    error: str = None
    message: str = None


# ============================================================================
# App Setup
# ============================================================================

app = FastAPI(title="Minecraft Bot Dashboard", version="1.0.0")

# CORS for development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Global middleware instance
middleware_instance: Middleware = None
is_initialized = False


# ============================================================================
# Lifecycle
# ============================================================================

@app.on_event("startup")
async def startup():
    global middleware_instance, is_initialized

    # Load environment
    env_path = Path(__file__).parent / '.env'
    load_dotenv(env_path)
    print(f"[Config] Loaded environment from: {env_path}")

    # Configuration
    default_server_path = (Path(__file__).resolve().parents[2] / "mcp-server.js")
    MCP_SERVER_PATH = os.getenv("MCP_SERVER_PATH", str(default_server_path))
    mcp_server_file = Path(MCP_SERVER_PATH).expanduser().resolve()
    GROQ_API_KEY = os.getenv("GROQ_API_KEY")
    MODEL = "llama-3.1-8b-instant"

    if not GROQ_API_KEY:
        print("\n⚠️  ERROR: GROQ_API_KEY not found in .env file!")
        print(f"\nPlease add your Groq API key to: {env_path}")
        sys.exit(1)

    if not mcp_server_file.exists():
        print("\n⚠️  ERROR: MCP server script not found!")
        print(f"Configured path: {mcp_server_file}")
        sys.exit(1)

    middleware_instance = Middleware(
        mcp_server_path=str(mcp_server_file),
        groq_api_key=GROQ_API_KEY,
        model=MODEL
    )

    try:
        await middleware_instance.initialize()
        is_initialized = True
        print("\n✅ Web dashboard ready at http://localhost:8080")
    except Exception as e:
        print(f"\n❌ Failed to initialize middleware: {e}")


@app.on_event("shutdown")
async def shutdown():
    global middleware_instance
    if middleware_instance:
        await middleware_instance.shutdown()


# ============================================================================
# API Routes
# ============================================================================

@app.post("/api/command", response_model=CommandResponse)
async def send_command(request: CommandRequest):
    """Send a natural language command to the bot via Groq → MCP pipeline."""
    if not is_initialized or not middleware_instance:
        raise HTTPException(status_code=503, detail="Middleware not initialized")

    if not request.message.strip():
        raise HTTPException(status_code=400, detail="Message cannot be empty")

    try:
        result = await middleware_instance.process_user_request(request.message)
        return CommandResponse(**result)
    except Exception as e:
        return CommandResponse(status="error", error=str(e))


@app.post("/api/ingame-command")
async def ingame_command(request: InGameCommandRequest):
    """Handle in-game .bot commands from bot.js.
    
    Formats the prompt as '[Player {username}]: {prompt}' so the LLM can
    intelligently resolve pronouns (e.g. 'follow me' → LLM knows 'me' = sender).
    """
    if not is_initialized or not middleware_instance:
        return {"status": "error", "error": "Middleware not initialized yet. Please wait."}

    prompt = request.prompt.strip()
    if not prompt:
        return {"status": "error", "error": "prompt is empty"}

    # Give the LLM context about who sent the command
    formatted_prompt = f"[Player {request.username}]: {prompt}"
    print(f"[InGame] {formatted_prompt}")

    try:
        result = await middleware_instance.process_user_request(formatted_prompt)
        return result
    except Exception as e:
        return {"status": "error", "error": str(e)}


@app.get("/api/tools")
async def get_tools():
    """Get the list of available MCP tools."""
    if not is_initialized or not middleware_instance:
        raise HTTPException(status_code=503, detail="Middleware not initialized")

    return {"tools": middleware_instance.tools_cache}


@app.get("/api/status")
async def get_status():
    """Get the current status of the dashboard."""
    return {
        "initialized": is_initialized,
        "mcp_connected": is_initialized and middleware_instance.mcp_client.session is not None,
        "tools_count": len(middleware_instance.tools_cache) if is_initialized else 0,
    }


# ============================================================================
# Static File Serving
# ============================================================================

# Serve frontend at the root
frontend_dir = Path(__file__).resolve().parents[2] / "frontend"


@app.get("/")
async def serve_index():
    index_path = frontend_dir / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="Frontend not found")
    return FileResponse(str(index_path))


# Mount static files (CSS, JS, images)
if frontend_dir.exists():
    app.mount("/", StaticFiles(directory=str(frontend_dir)), name="static")


# ============================================================================
# Entry Point
# ============================================================================

if __name__ == "__main__":
    uvicorn.run(
        "web_server:app",
        host="0.0.0.0",
        port=8080,
        reload=False,
        log_level="info",
    )
