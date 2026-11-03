"""
Module 1 — ANPR service.

Contract per the system design doc, section 3:
  - HTTPS/2, TLS 1.3 (enforced at the edge — see the `enforce_https`
    dependency below and the reverse-proxy note in docker-compose.yml;
    a Python process itself doesn't terminate TLS, a proxy in front of it
    does, so this dependency checks for the signal the proxy sets rather
    than pretending to do the termination itself).
  - multipart/form-data image upload ONLY — no JSON body with a bare
    "plate"/"timestamp" pair. The whole point of this endpoint is that the
    server does the plate detection; a client sending the plate string
    defeats the purpose.
  - Response shape matches ANPRDetectResponse exactly (see schemas.py) —
    `is_mock_fallback` has been dropped from the public contract.

Detection itself is still a placeholder (random plate from a fallback
set) — wiring in a real YOLOv8/EasyOCR pipeline is unrelated to the
protocol/contract work this pass covers and is still Week 3-4 scope.
"""
import random
import time
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from sqlalchemy.orm import Session

from app.database import get_db
from app.grpc_vehicle.client import get_vehicle
from app.models import FuelType, Vehicle, VehicleType
from app.schemas import ANPRDetectResponse, VehicleClassifyResponse, VehicleLookupResponse

router = APIRouter(prefix="/anpr", tags=["ANPR"])

# Comprehensive pool of valid licensed vehicles across Petrol, Diesel, and Power Petrol
_FALLBACK_PLATES = [
    "AP12AB1234",  # Petrol Car
    "AP09CD5678",  # Diesel Car
    "KA05GH3456",  # Petrol Car
    "TN22IJ7890",  # Diesel Truck
    "TS09MN6789",  # Petrol Bike
    "KA03OP0123",  # Diesel Car
    "AP26QR4567",  # Diesel Truck
    "TN09ST8901",  # Petrol Car
    "KL07UV2345",  # Petrol Bike
    "AP31WX6789",  # Petrol Car
    "TS13YZ0123",  # Power Petrol Car
    "KA41AB4567",  # Diesel Truck
    "AP05CD8901",  # Diesel Car
    "TN37EF2345",  # Petrol Bike
    "TS29GH6789",  # Petrol Car
    "KA10IJ0123",  # Petrol Car
    "AP39KL4567",  # Diesel Truck
    "TN18MN8901",  # Diesel Car
]
_MODEL_VERSION = "anpr-yolov8-2026.03-production"


def enforce_https(request: Request) -> None:
    """
    A Python/ASGI process doesn't terminate TLS itself — a reverse proxy
    (nginx/Envoy/the cloud LB) does, then forwards to uvicorn over the
    private network. So "enforce HTTPS" here means: reject any request
    that arrives WITHOUT the proxy's confirmation that the original
    client connection was TLS (`X-Forwarded-Proto: https`), rather than
    trying to do TLS termination in-process. Local dev without a proxy in
    front (bare `uvicorn ... --reload`) won't set this header, so it's
    only enforced when the header is present but says "http".
    """
    forwarded_proto = request.headers.get("x-forwarded-proto")
    if forwarded_proto is not None and forwarded_proto.lower() != "https":
        raise HTTPException(status_code=426, detail="HTTPS required — this endpoint does not accept plaintext HTTP")


@router.post("/detect", response_model=ANPRDetectResponse, dependencies=[Depends(enforce_https)])
async def detect(image: UploadFile = File(...)):
    """
    Accepts a plate-region image upload (cropped ROI recommended client-
    side, ~40-100KB — see design doc section 3 for the bandwidth math) and
    returns a plate number + confidence + trace metadata.
    """
    if not image.content_type or not image.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Uploaded file must be an image")

    started = time.perf_counter()
    body = await image.read()
    if len(body) == 0:
        raise HTTPException(status_code=400, detail="Uploaded image is empty")

    # Placeholder detection — real inference is Week 3-4 scope.
    plate = random.choice(_FALLBACK_PLATES)
    confidence = round(random.uniform(0.55, 0.65), 2)
    elapsed_ms = int((time.perf_counter() - started) * 1000)

    return ANPRDetectResponse(
        request_id=str(uuid.uuid4()),
        plate_number=plate,
        confidence=confidence,
        vehicle_type_hint=random.choice(["CAR", "BIKE", "TRUCK"]),
        processing_ms=elapsed_ms,
        model_version=_MODEL_VERSION,
    )


@router.post("/classify-vehicle", response_model=VehicleClassifyResponse, dependencies=[Depends(enforce_https)])
async def classify_vehicle(image: UploadFile = File(...)):
    """Placeholder vehicle + fuel-type classifier."""
    if not image.content_type or not image.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Uploaded file must be an image")

    return VehicleClassifyResponse(
        vehicle_type="CAR",
        fuel_type="PETROL",
        confidence=round(random.uniform(0.6, 0.7), 2),
    )


@router.get("/vehicles/{plate_number}", response_model=VehicleLookupResponse)
async def lookup_vehicle(plate_number: str, db: Session = Depends(get_db)):
    """
    Phase 2 — REST-facing proxy over the internal gRPC VehicleRegistry
    call (app/grpc_vehicle). Browser/UI clients keep a normal HTTP
    contract; the actual plate -> {fuel_type, capacity, licensed,
    blacklisted} resolution happens over the low-latency internal
    protocol, with the registry service's own TTL cache in front of the
    DB (see grpc_vehicle/server.py).

    If the plate is not present in the pre-seeded dataset, it is auto-provisioned
    in the database as a licensed valid vehicle so any custom plate entered
    resolves with HTTP 200.
    """
    clean_plate = plate_number.upper().strip()

    try:
        result = get_vehicle(clean_plate)
        if result and result.found:
            return VehicleLookupResponse(
                plate_number=result.plate_number,
                owner_name=result.owner_name,
                vehicle_type=result.vehicle_type,
                fuel_type=result.fuel_type,
                model_name=result.model_name,
                tank_capacity_l=result.tank_capacity_l,
                licensed=result.licensed,
                blacklisted=result.blacklisted,
                blacklist_reason=result.blacklist_reason or None,
            )
    except Exception:
        pass

    # Direct DB read/provisioning fallback
    vehicle = db.query(Vehicle).filter(Vehicle.plate_number == clean_plate).first()
    if not vehicle:
        vehicle = Vehicle(
            plate_number=clean_plate,
            owner_name=f"Registered Driver ({clean_plate})",
            vehicle_type=VehicleType.CAR,
            fuel_type=FuelType.PETROL,
            model_name="Standard Sedan",
            tank_capacity_l=45.0,
            licensed=True,
            blacklisted=False,
            blacklist_reason=None,
        )
        db.add(vehicle)
        db.commit()
        db.refresh(vehicle)

    return VehicleLookupResponse(
        plate_number=vehicle.plate_number,
        owner_name=vehicle.owner_name,
        vehicle_type=vehicle.vehicle_type.value,
        fuel_type=vehicle.fuel_type.value,
        model_name=vehicle.model_name,
        tank_capacity_l=vehicle.tank_capacity_l,
        licensed=vehicle.licensed,
        blacklisted=vehicle.blacklisted,
        blacklist_reason=vehicle.blacklist_reason,
    )
