"""Kunci tulis tingkat proses agar nomor ``batch_id``, ``order_id``, dan rencana tidak bentrok.

Nomor berikutnya dihitung "terbesar + 1". Dua permintaan bersamaan bisa membaca nomor
terbesar yang sama; ``@serialized`` membuat permintaan yang menulis antre satu per satu,
dari membaca sampai ``commit``. Cukup karena server hanya satu worker (jam simulasi juga
mensyaratkan itu). Dengan lebih dari satu worker, ini harus diganti sequence database.
"""

import threading
from collections.abc import Callable
from functools import wraps
from typing import Any

_WRITE_LOCK = threading.RLock()


def serialized[F: Callable[..., Any]](func: F) -> F:
    """Menjalankan fungsi service sambil memegang kunci tulis."""

    @wraps(func)
    def wrapper(*args: Any, **kwargs: Any) -> Any:
        with _WRITE_LOCK:
            return func(*args, **kwargs)

    return wrapper  # type: ignore[return-value]
