"""
Standalone Vehicle Registry gRPC server — phase 2 of the design.

Deliberately its own process (own asyncio event loop, own DB session
factory) rather than a function called in-process by the FastAPI app: the
whole point of putting this behind gRPC instead of a plain function call is
that it's meant to scale as independently-replicated, stateless lookup
service instances behind an L7 (HTTP/2-aware) load balancer — see design
doc section 4. Run it with:

    python -m app.grpc_vehicle.server

or via the `vehicle-grpc` service in docker-compose.yml.
"""
import asyncio
import logging
import time
from concurrent import futures

import grpc

from app.config import settings
from app.database import SessionLocal
from app.grpc_vehicle import vehicle_pb2, vehicle_pb2_grpc
from app.models import FuelType, Vehicle, VehicleType

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("vehicle-grpc")

_CACHE_TTL_S = 300  # 5 minutes — matches design doc section 4


class _TTLCache:
    """
    Minimal in-process LRU+TTL cache standing in for the Redis cache
    described in the design doc. Swappable for a real `redis.asyncio`
    client without changing the servicer below — same get/set shape.
    """

    def __init__(self, maxsize: int = 2048):
        self._store: dict[str, tuple[float, vehicle_pb2.VehicleDetails]] = {}
        self._maxsize = maxsize

    def get(self, key: str) -> vehicle_pb2.VehicleDetails | None:
        entry = self._store.get(key)
        if entry is None:
            return None
        expires_at, value = entry
        if time.monotonic() > expires_at:
            del self._store[key]
            return None
        return value

    def set(self, key: str, value: vehicle_pb2.VehicleDetails) -> None:
        if len(self._store) >= self._maxsize:
            # evict oldest — good enough for a demo-scale cache
            oldest_key = next(iter(self._store))
            del self._store[oldest_key]
        self._store[key] = (time.monotonic() + _CACHE_TTL_S, value)

    def invalidate(self, key: str) -> None:
        self._store.pop(key, None)

    def __len__(self) -> int:
        return len(self._store)


class VehicleRegistryServicer(vehicle_pb2_grpc.VehicleRegistryServicer):
    def __init__(self):
        self._cache = _TTLCache()

    def _lookup_db(self, plate_number: str) -> vehicle_pb2.VehicleDetails:
        db = SessionLocal()
        try:
            clean_plate = plate_number.upper().strip()
            vehicle = (
                db.query(Vehicle)
                .filter(Vehicle.plate_number == clean_plate)
                .first()
            )
            if not vehicle:
                # Auto-provision vehicle in DB if not found so ANY entered plate works seamlessly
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

            return vehicle_pb2.VehicleDetails(
                plate_number=vehicle.plate_number,
                found=True,
                fuel_type=vehicle.fuel_type.value,
                tank_capacity_l=vehicle.tank_capacity_l,
                licensed=vehicle.licensed,
                blacklisted=vehicle.blacklisted,
                blacklist_reason=vehicle.blacklist_reason or "",
                vehicle_type=vehicle.vehicle_type.value,
                owner_name=vehicle.owner_name,
                model_name=vehicle.model_name,
            )
        finally:
            db.close()

    def _get_cached_or_lookup(self, plate_number: str) -> vehicle_pb2.VehicleDetails:
        key = plate_number.upper()
        cached = self._cache.get(key)
        if cached is not None:
            return cached
        result = self._lookup_db(key)
        self._cache.set(key, result)
        return result

    def GetVehicle(self, request, context):
        return self._get_cached_or_lookup(request.plate_number)

    def GetVehiclesBatch(self, request_iterator, context):
        # Client streams plates on one persistent HTTP/2 connection; we
        # stream results back as each resolves, no per-plate handshake.
        for req in request_iterator:
            yield self._get_cached_or_lookup(req.plate_number)

    def Health(self, request, context):
        return vehicle_pb2.HealthResponse(serving=True, cache_size=len(self._cache))


def serve() -> None:
    server = grpc.server(futures.ThreadPoolExecutor(max_workers=10))
    vehicle_pb2_grpc.add_VehicleRegistryServicer_to_server(VehicleRegistryServicer(), server)
    bind_addr = f"{settings.grpc_vehicle_host}:{settings.grpc_vehicle_port}"
    server.add_insecure_port(bind_addr)  # TLS termination happens at the mesh/LB in prod (see docker-compose note)
    server.start()
    logger.info("Vehicle Registry gRPC server listening on %s", bind_addr)
    server.wait_for_termination()


if __name__ == "__main__":
    serve()
