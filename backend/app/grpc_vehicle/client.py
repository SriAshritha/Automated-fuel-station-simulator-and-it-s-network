"""
Internal gRPC client for the Vehicle Registry service.

One module-level channel, reused across requests — this is the whole
point of gRPC over plain HTTP here: a single persistent HTTP/2 connection
multiplexes every lookup call the API makes, instead of paying a TCP+TLS
handshake per request the way a naive `requests.get()`-per-call REST
client would.
"""
import logging
from dataclasses import dataclass
from typing import Optional

import grpc

from app.config import settings
from app.grpc_vehicle import vehicle_pb2, vehicle_pb2_grpc

logger = logging.getLogger("vehicle-grpc-client")

_channel: Optional[grpc.Channel] = None
_stub: Optional[vehicle_pb2_grpc.VehicleRegistryStub] = None


@dataclass
class VehicleDetails:
    plate_number: str
    found: bool
    fuel_type: str = ""
    tank_capacity_l: float = 0.0
    licensed: bool = False
    blacklisted: bool = False
    blacklist_reason: str = ""
    vehicle_type: str = ""
    owner_name: str = ""
    model_name: str = ""


def _get_stub() -> vehicle_pb2_grpc.VehicleRegistryStub:
    global _channel, _stub
    if _stub is None:
        target = f"{settings.grpc_vehicle_host}:{settings.grpc_vehicle_port}"
        _channel = grpc.insecure_channel(
            target,
            options=[
                # Keep the connection warm rather than tearing it down
                # between the bursty request patterns typical of a
                # forecourt (idle between vehicles, then a lookup +
                # capacity-check pair back to back).
                ("grpc.keepalive_time_ms", 30000),
                ("grpc.keepalive_timeout_ms", 5000),
            ],
        )
        _stub = vehicle_pb2_grpc.VehicleRegistryStub(_channel)
    return _stub


def get_vehicle(plate_number: str, timeout_s: float = 2.0) -> VehicleDetails:
    stub = _get_stub()
    try:
        resp = stub.GetVehicle(vehicle_pb2.PlateRequest(plate_number=plate_number), timeout=timeout_s)
    except grpc.RpcError as exc:
        logger.error("Vehicle Registry gRPC call failed for %s: %s", plate_number, exc)
        raise

    return VehicleDetails(
        plate_number=resp.plate_number,
        found=resp.found,
        fuel_type=resp.fuel_type,
        tank_capacity_l=resp.tank_capacity_l,
        licensed=resp.licensed,
        blacklisted=resp.blacklisted,
        blacklist_reason=resp.blacklist_reason,
        vehicle_type=resp.vehicle_type,
        owner_name=resp.owner_name,
        model_name=resp.model_name,
    )
