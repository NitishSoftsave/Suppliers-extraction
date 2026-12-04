from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    openai_api_key: str = "your-openai-api-key-here"
    openai_model: str = "gpt-6-luna"
    openai_vision_model: str = ""  # empty = use openai_model (must accept image input)
    max_image_mb: float = 8.0
    serper_api_key: str = "your-serper-api-key-here"

    use_playwright: bool = True
    max_concurrency: int = 6
    max_pages_per_product: int = 40
    cors_origins: str = "http://localhost:5173"

    @property
    def openai_configured(self) -> bool:
        return not self.openai_api_key.startswith("your-")

    @property
    def serper_configured(self) -> bool:
        return not self.serper_api_key.startswith("your-")


settings = Settings()
