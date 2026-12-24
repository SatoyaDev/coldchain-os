"""Tipe serialisasi bersama (kontrak §1): kg = angka float, waktu = ISO 8601 WITA."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BeforeValidator, Field, PlainSerializer

from app.core.clock import to_iso

Kg = Annotated[Decimal, PlainSerializer(float, return_type=float, when_used="json")]
WitaDateTime = Annotated[datetime, PlainSerializer(to_iso, return_type=str, when_used="json")]
Hours = Annotated[float, BeforeValidator(lambda v: None if v is None else round(v, 1))]

# Masukan: berat minimal 0,01 kg, maksimal 2 desimal (presisi kolom) dan uang rupiah bulat positif.
PositiveKg = Annotated[Decimal, Field(ge=Decimal("0.01"), le=Decimal("1000000"), decimal_places=2)]
Money = Annotated[int, Field(gt=0, le=1_000_000_000)]
