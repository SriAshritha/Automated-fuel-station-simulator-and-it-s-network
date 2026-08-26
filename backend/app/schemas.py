from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


# ---------- Module 1: ANPR ----------

class ANPRDetectResponse(BaseModel):
    """
    Final contract per the system design doc, section 3. `is_mock_fallback`
    is gone from the public shape — it was a Week 1-2 skeleton artifact a
    real client shouldn't have to branch on. `request_id` is the
    correlation key carried through the rest of the flow (queue, payment,
    MQTT payloads) for end-to-end tracing across HTTPS/gRPC/MQTT.
    """

    model_config = ConfigDict(protected_namespaces=())

    request_id: str
    plate_number: str
    confidence: float = Field(ge=0, le=1)
    vehicle_type_hint: Literal["CAR", "BIKE", "TRUCK"]
    processing_ms: int
    model_version: str


class VehicleClassifyResponse(BaseModel):
    vehicle_type: Literal["CAR", "BIKE", "TRUCK"]
    fuel_type: Literal["PETROL", "DIESEL", "POWER_PETROL"]
    confidence: float = Field(ge=0, le=1)


class VehicleLookupResponse(BaseModel):
    """
    HTTP-facing shape returned by GET /anpr/vehicles/{plate} — this
    endpoint now proxies internally to the gRPC VehicleRegistry service
    (app/grpc_vehicle) rather than querying the DB directly, so browser/UI
    clients still get a normal REST call while the actual lookup happens
    over the low-latency internal protocol described in the design doc.
    """

    model_config = ConfigDict(protected_namespaces=())

    plate_number: str
    owner_name: str
    vehicle_type: str
    fuel_type: str
    model_name: str
    tank_capacity_l: float
    licensed: bool
    blacklisted: bool
    blacklist_reason: Optional[str] = None


# ---------- Module 2: Queue & assignment ----------

class QueueAssignRequest(BaseModel):
    plate_number: str = Field(examples=["AP12AB1234"])
    fuel_type: Literal["PETROL", "DIESEL", "POWER_PETROL"] = Field(examples=["PETROL"])


class QueueAssignResponse(BaseModel):
    order_id: str
    pump_number: int
    fuel_type: str
    estimated_wait_seconds: int
    ttl_seconds: int = 180


class PumpStatus(BaseModel):
    pump_number: int
    fuel_type: str
    state: str
    current_vehicle_plate: Optional[str] = None


class PumpsStatusResponse(BaseModel):
    station_id: str
    pumps: list[PumpStatus]


# ---------- Module 2b: Order amount entry (design doc section 6) ----------

class OrderAmountRequest(BaseModel):
    amount_inr: float = Field(gt=0, examples=[1000])
    fuel_req: Literal["PETROL", "DIESEL", "POWER_PETROL"] = Field(examples=["PETROL"])


class OrderAmountResponse(BaseModel):
    order_id: str
    amount_inr: float
    fuel_req: str
    estimated_litres: float
    remaining_capacity_l: float


# ---------- Module 3: Payment ----------

class FastagPaymentRequest(BaseModel):
    order_id: str = Field(examples=["<paste order_id from queue/assign response>"])
    amount_inr: float = Field(gt=0, examples=[500])
    # Leave as null for normal testing — only set this when deliberately
    # testing network-retry safety (same request sent twice). This is
    # SEPARATE from the order-level duplicate-payment protection below:
    # this key protects against the exact same HTTP request being resent;
    # order_id protects against two DIFFERENT payment methods both trying
    # to pay for the same fill-up.
    idempotency_key: Optional[str] = Field(default=None, examples=[None])


class UpiPaymentRequest(BaseModel):
    order_id: str = Field(examples=["<paste order_id from queue/assign response>"])
    amount_inr: float = Field(gt=0, examples=[500])
    idempotency_key: Optional[str] = Field(default=None, examples=[None])


class PaymentResponse(BaseModel):
    transaction_id: str
    order_id: Optional[str] = None
    status: Literal["AUTHORIZED", "FAILED", "BLOCKED_DUPLICATE"]
    amount_inr: float
    payment_method: str
    message: str


class RefundRequest(BaseModel):
    transaction_id: str = Field(examples=["<paste a transaction_id from a payment response>"])


class RefundResponse(BaseModel):
    transaction_id: str
    status: Literal["REFUNDED"]
    amount_inr: float


class ReconcileResponse(BaseModel):
    """
    What /payment/reconcile/{order_id} returns — the real fix for "I think
    my payment failed." A client should call this BEFORE trying a second
    payment method, instead of trusting a possibly-wrong local error state.
    """

    order_id: str
    order_status: str
    amount_inr: Optional[float] = None
    active_transaction_id: Optional[str] = None
    active_payment_method: Optional[str] = None
    all_transaction_ids: list[str] = []


# ---------- Module 4: Pump simulator ----------

class PumpAuthorizeRequest(BaseModel):
    plate_number: str = Field(examples=["AP12AB1234"])
    transaction_id: str = Field(examples=["<paste a transaction_id from a payment response>"])


class PumpAuthorizeResponse(BaseModel):
    pump_number: int
    state: Literal["AUTHORIZED"]
    timer_seconds: int = 60


class PumpStartResponse(BaseModel):
    pump_number: int
    state: Literal["DISPENSING"]
    target_litres: float


# ---------- Module 5: Receipt ----------

class ReceiptGenerateRequest(BaseModel):
    transaction_id: str = Field(examples=["<paste a transaction_id from a payment response>"])


class ReceiptGenerateResponse(BaseModel):
    receipt_id: str
    transaction_id: str
    plate_number: str
    fuel_type: str
    litres: float
    amount_inr: float
    timestamp: datetime
    pdf_url: str


# ---------- Module 6: Monitoring ----------

class MonitorEvent(BaseModel):
    event_id: str
    event_type: str
    message: str
    timestamp: datetime


class MonitorEventsResponse(BaseModel):
    events: list[MonitorEvent]


class MonitorAlertRequest(BaseModel):
    alert_type: Literal["PUMP_FAULT", "LOW_STOCK", "PAYMENT_FAILURE"] = Field(examples=["LOW_STOCK"])
    pump_number: Optional[int] = Field(default=None, examples=[1])
    message: Optional[str] = Field(default=None, examples=[None])
