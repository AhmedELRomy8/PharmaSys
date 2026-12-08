from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "PharmaSys API"
    secret_key: str = "local-development-key-change-before-deployment"
    database_url: str = "sqlite+aiosqlite:///./pharmasys.db"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    seed_demo_data: bool = True
    preload_inventory: bool = False
    allow_initial_admin_setup: bool = False
    allow_local_backup: bool = False
    access_token_minutes: int = 480
    tax_rate_percent: float = 0
    default_pharmacy_id: str = "damanhour-university-hospital"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_prefix="PHARMASYS_",
        extra="ignore",
    )

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
