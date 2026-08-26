"""
Celery task stubs.

Week 1-2: proves the worker boots, connects to Redis, and can execute a
task end-to-end. Real background jobs land alongside their modules:

  - run_anpr_inference        -> Week 3-4  (heavy YOLOv8/EasyOCR work off the request thread)
  - expire_stale_queue_assignment -> Week 5-6  (Redis TTL-based pump release)
  - pump_authorize_timeout    -> Week 7-8  (60s no-show -> auto-revert to IDLE)
  - dispensing_progress_tick  -> Week 7-8  (500ms WebSocket litres-dispensed stream)
  - telemetry_tick            -> Week 9-10 (safety/fire/leakage simulated stream)
  - forecast_fuel_stock       -> Week 11-12 (Prophet model over historical mock data)
"""
from app.celery_app import celery_app


@celery_app.task(name="tasks.ping")
def ping() -> str:
    """Smoke-test task — confirms the worker + Redis broker are wired correctly."""
    return "pong"
