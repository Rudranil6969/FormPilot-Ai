from fastapi import FastAPI
from config import Settings, load_settings
from health import get_health_status


def create_app(settings: Settings | None = None) -> FastAPI:
    active_settings = settings or load_settings()
    api = FastAPI(title="FormPilot-AI Server", version="0.1.0")

    @api.get("/health")
    async def health():
        return await get_health_status(active_settings)

    return api


app = create_app()
