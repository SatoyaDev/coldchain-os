from enum import StrEnum

from sqlalchemy import Enum as SaEnum


def enum_type(enum_cls: type[StrEnum], name: str) -> SaEnum:
    """Membuat tipe Enum SQLAlchemy portabel (SQLite/PostgreSQL) dengan CHECK constraint."""
    return SaEnum(
        enum_cls,
        name=name,
        native_enum=False,
        create_constraint=True,
        length=40,
        validate_strings=True,
    )


class Grade(StrEnum):
    A = "A"
    B = "B"


class MaturityLevel(StrEnum):
    SANGAT_MATANG = "SANGAT_MATANG"
    CUKUP_MATANG = "CUKUP_MATANG"
    SIAP_EKSPOR = "SIAP_EKSPOR"


class StorageRoute(StrEnum):
    COLD_STORAGE = "COLD_STORAGE"
    LANGSUNG_JUAL = "LANGSUNG_JUAL"
    EKSPOR = "EKSPOR"


class ProductCategory(StrEnum):
    PREMIUM = "PREMIUM"
    FLASH_SALE = "FLASH_SALE"


class BatchStatus(StrEnum):
    MENUNGGU_KEPUTUSAN_ALOKASI = "MENUNGGU_KEPUTUSAN_ALOKASI"
    MENUNGGU_LOGISTIK = "MENUNGGU_LOGISTIK"
    DALAM_PENGIRIMAN_KE_COLD_STORAGE = "DALAM_PENGIRIMAN_KE_COLD_STORAGE"
    TERSEDIA_DI_KATALOG = "TERSEDIA_DI_KATALOG"
    HABIS_TERJUAL = "HABIS_TERJUAL"
    DIALOKASIKAN_EKSPOR = "DIALOKASIKAN_EKSPOR"
    DALAM_PENGIRIMAN_KE_ARMADA_EKSPOR = "DALAM_PENGIRIMAN_KE_ARMADA_EKSPOR"
    DISERAHKAN_KE_ARMADA_EKSPOR = "DISERAHKAN_KE_ARMADA_EKSPOR"


class BatchLocation(StrEnum):
    HUB = "HUB"
    DALAM_PERJALANAN = "DALAM_PERJALANAN"
    COLD_STORAGE = "COLD_STORAGE"
    ARMADA_EKSPOR = "ARMADA_EKSPOR"
    PEMBELI = "PEMBELI"


class PriceSource(StrEnum):
    AUTO = "AUTO"
    MANUAL = "MANUAL"


class WeatherSource(StrEnum):
    BMKG_API = "BMKG_API"
    STATIC_FALLBACK = "STATIC_FALLBACK"


class PredictionMethod(StrEnum):
    RANDOM_FOREST = "RANDOM_FOREST"
    Q10_FORMULA = "Q10_FORMULA"


class RecommendationStatus(StrEnum):
    MENUNGGU_PERSETUJUAN = "MENUNGGU_PERSETUJUAN"
    DIREVISI_AI = "DIREVISI_AI"
    DISETUJUI = "DISETUJUI"
    BERJALAN = "BERJALAN"
    SELESAI = "SELESAI"
    DITOLAK = "DITOLAK"


class TripLeg(StrEnum):
    OUTBOUND = "OUTBOUND"
    RETURN = "RETURN"


class LocationType(StrEnum):
    HUB = "HUB"
    PEMBELI = "PEMBELI"
    COLD_STORAGE = "COLD_STORAGE"
    ARMADA_EKSPOR = "ARMADA_EKSPOR"


class StopStatus(StrEnum):
    MENUNGGU = "MENUNGGU"
    SELESAI = "SELESAI"


class CargoType(StrEnum):
    KE_PEMBELI = "KE_PEMBELI"
    KE_COLD_STORAGE = "KE_COLD_STORAGE"
    KE_ARMADA_EKSPOR = "KE_ARMADA_EKSPOR"
    DARI_COLD_STORAGE_KE_PEMBELI = "DARI_COLD_STORAGE_KE_PEMBELI"


class CargoAction(StrEnum):
    LOAD = "LOAD"
    UNLOAD = "UNLOAD"


class ToolCallStatus(StrEnum):
    OK = "OK"
    FALLBACK = "FALLBACK"
    ERROR = "ERROR"


class BuyerType(StrEnum):
    HOTEL_RITEL = "HOTEL_RITEL"
    KAFE_BAKERY = "KAFE_BAKERY"
    DAPUR_MBG = "DAPUR_MBG"
    LAINNYA = "LAINNYA"


class OrderType(StrEnum):
    REGULER = "REGULER"
    PRE_ORDER = "PRE_ORDER"


class PaymentStatus(StrEnum):
    LUNAS = "LUNAS"
    MENUNGGU_KESEPAKATAN = "MENUNGGU_KESEPAKATAN"


class DeliveryStatus(StrEnum):
    MENUNGGU_NEGOSIASI = "MENUNGGU_NEGOSIASI"
    SEDANG_DISIAPKAN = "SEDANG_DISIAPKAN"
    SIAP_DIKIRIM = "SIAP_DIKIRIM"
    SEDANG_DIKIRIM = "SEDANG_DIKIRIM"
    SELESAI = "SELESAI"
    DIBATALKAN = "DIBATALKAN"


class CategoryCode(StrEnum):
    PREMIUM_GRADE_A = "PREMIUM_GRADE_A"
    PREMIUM_GRADE_B = "PREMIUM_GRADE_B"
    FLASH_SALE_GRADE_A = "FLASH_SALE_GRADE_A"
    FLASH_SALE_GRADE_B = "FLASH_SALE_GRADE_B"


class RecordedLocation(StrEnum):
    HUB = "HUB"
    COLD_STORAGE = "COLD_STORAGE"


class ShrinkageReason(StrEnum):
    PENYUSUTAN_ALAMI = "PENYUSUTAN_ALAMI"
    RUSAK_SORTIR = "RUSAK_SORTIR"
    KOREKSI_TIMBANG = "KOREKSI_TIMBANG"


class RoutingDecisionStatus(StrEnum):
    MENUNGGU_KEPUTUSAN = "MENUNGGU_KEPUTUSAN"
    DISETUJUI = "DISETUJUI"
    DIUBAH = "DIUBAH"


class RecommendationCreatedBy(StrEnum):
    SISTEM = "SISTEM"
    PENGELOLA = "PENGELOLA"


class RecommendationTrigger(StrEnum):
    ALOKASI_BATCH = "ALOKASI_BATCH"
    PESANAN = "PESANAN"
    WAKTU = "WAKTU"
    MANUAL = "MANUAL"
