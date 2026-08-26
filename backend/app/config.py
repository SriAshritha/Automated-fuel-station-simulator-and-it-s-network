from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Central config, loaded from environment / .env at container boot."""

    database_url: str = "sqlite:///./data/smart_fuel.db"
    redis_url: str = "redis://redis:6379/0"
    celery_broker_url: str = "redis://redis:6379/1"
    celery_result_backend: str = "redis://redis:6379/2"
    cors_origins: str = "http://localhost:5173"

    station_id: str = "STN-001"
    station_name: str = "Demo Fuel Station"
    num_pumps: int = 10

    # --- gRPC Vehicle Registry (design doc section 4) ---
    grpc_vehicle_host: str = "localhost"
    grpc_vehicle_port: int = 50051

    # --- MQTT (design doc sections 5 & 8) ---
    mqtt_broker_host: str = "localhost"
    mqtt_broker_port: int = 8883  # mqtts default; 1883 for local plaintext dev
    mqtt_tls: bool = False  # flip on once the broker has a real cert (see docker-compose.yml note)

    # --- Fuel pricing, INR/litre — needed to turn amount_inr into a
    # target litre volume for phase 4 capacity validation and phase 6
    # dispense volume (previously a hardcoded 15.0L placeholder) ---
    price_petrol_inr_per_l: float = 106.5
    price_diesel_inr_per_l: float = 94.0
    price_power_petrol_inr_per_l: float = 112.0

    # --- Receipt "object storage" (local disk stand-in) ---
    receipts_dir: str = "./data/receipts"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @property
    def fuel_prices(self) -> dict[str, float]:
        return {
            "PETROL": self.price_petrol_inr_per_l,
            "DIESEL": self.price_diesel_inr_per_l,
            "POWER_PETROL": self.price_power_petrol_inr_per_l,
        }

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
