from pydantic import BaseModel


class ErrorResponse(BaseModel):
    """Format standar seluruh respons error backend."""

    detail: str
