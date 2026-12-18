.PHONY: dev test lint check seed openapi

dev:
	uv run uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

test:
	uv run pytest

lint:
	uv run ruff check .
	uv run ruff format --check .

check: lint test

seed:
	@echo "Seed data akan diimplementasikan pada irisan S1."

openapi:
	uv run python -c "import json; from pathlib import Path; from app.main import app; Path('openapi.json').write_text(json.dumps(app.openapi(), indent=2), encoding='utf-8')"
