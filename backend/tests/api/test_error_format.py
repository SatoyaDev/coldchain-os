from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.main import create_app


def test_404_error_format_is_single_indonesian_string(client: TestClient) -> None:
    """Endpoint tidak dikenal harus mengembalikan {"detail": "<string>"}."""
    response = client.get("/api/rute-yang-tidak-ada")

    assert response.status_code == 404
    body = response.json()
    assert list(body.keys()) == ["detail"]
    assert isinstance(body["detail"], str)
    assert len(body["detail"]) > 0


def test_422_validation_error_returns_string_not_list() -> None:
    """Error validasi 422 bawaan FastAPI harus diubah menjadi string Indonesia tunggal."""
    test_app = create_app()

    class _SamplePayload(BaseModel):
        weight_kg: int

    @test_app.post("/api/_test-validation")
    def _validate(payload: _SamplePayload) -> dict[str, int]:
        return {"weight_kg": payload.weight_kg}

    with TestClient(test_app) as test_client:
        response = test_client.post("/api/_test-validation", json={"weight_kg": "bukan-angka"})

    assert response.status_code == 422
    body = response.json()
    assert list(body.keys()) == ["detail"]
    assert isinstance(body["detail"], str)
    assert len(body["detail"]) > 0


def test_unhandled_exception_returns_500_detail_string() -> None:
    """Error tak terduga harus mengembalikan 500 dengan {"detail": "<string>"}."""
    test_app = create_app()

    @test_app.get("/api/_test-error")
    def _boom() -> None:
        raise RuntimeError("simulasi error internal")

    with TestClient(test_app, raise_server_exceptions=False) as test_client:
        response = test_client.get("/api/_test-error")

    assert response.status_code == 500
    body = response.json()
    assert list(body.keys()) == ["detail"]
    assert isinstance(body["detail"], str)
    assert len(body["detail"]) > 0
