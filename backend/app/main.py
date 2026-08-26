import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.mqtt_client import get_publisher
from app.routers import anpr, monitor, orders, payment, pump, queue, receipt
from app.seed_data import run_seed

logger = logging.getLogger("main")

app = FastAPI(
    title="Smart Fuel Network API",
    description=(
        "Simulated smart fuel station backend. Modules 1-6 per the project "
        "roadmap, now implementing the System Design & API Contracts doc: "
        "HTTPS for ANPR/UI/payment, gRPC (TCP/HTTP2) for the internal "
        "vehicle registry lookup, and MQTT for pump wake + dispense "
        "control/telemetry. TLS itself is terminated by the reverse proxy "
        "in front of this service — see docker-compose.yml."
    ),
    version="0.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(anpr.router)
app.include_router(queue.router)
app.include_router(orders.router)
app.include_router(payment.router)
app.include_router(pump.router)
app.include_router(receipt.router)
app.include_router(monitor.router)


@app.on_event("startup")
def on_startup():
    run_seed()
    try:
        get_publisher()
    except Exception:
        logger.warning("MQTT publisher failed to initialize at startup", exc_info=True)


@app.get("/health", tags=["Health"])
async def health():
    return {
        "status": "ok",
        "station_id": settings.station_id,
        "protocols": {
            "anpr": "https",
            "vehicle_lookup": "grpc/tcp",
            "pump_control": "mqtt",
            "payment": "https+mtls",
            "receipt": "https",
        },
    }
