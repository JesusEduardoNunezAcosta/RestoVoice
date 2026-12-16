import os
from typing import Generator

from dotenv import load_dotenv
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

load_dotenv()

DEFAULT_SQLITE_URL = "sqlite:///./restovoice.db"
DATABASE_URL = os.getenv("DATABASE_URL", DEFAULT_SQLITE_URL).strip() or DEFAULT_SQLITE_URL


def _build_engine(url: str):
    if url.startswith("sqlite"):
        return create_engine(
            url,
            connect_args={"check_same_thread": False},
            future=True,
        )
    return create_engine(
        url,
        pool_pre_ping=True,
        pool_size=10,
        max_overflow=20,
        future=True,
    )


engine = _build_engine(DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _apply_safe_migrations() -> None:
    """Agrega columnas nuevas de forma idempotente en instalaciones SQLite / PostgreSQL existentes."""
    is_pg = DATABASE_URL.startswith("postgresql")
    json_type = "JSONB" if is_pg else "JSON"
    bool_false = "FALSE" if is_pg else "0"

    migrations: dict[str, list[tuple[str, str]]] = {
        "configuracion_restaurante": [
            ("sugerencias_upsell", f"{json_type} NOT NULL DEFAULT '[]'"),
            ("public_base_url", "VARCHAR(255) NOT NULL DEFAULT 'https://restovoice-ai-pos.onrender.com'"),
            ("zona_horaria", "VARCHAR(60) NOT NULL DEFAULT 'America/Hermosillo'"),
            ("aceptar_pedidos_fuera_horario", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
            ("costo_envio_domicilio", "NUMERIC(10, 2) NOT NULL DEFAULT 0.00"),
            ("envio_gratis_desde", "NUMERIC(10, 2) NULL"),
        ],
        "productos": [
            ("controlar_stock", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
            ("stock_disponible", "INTEGER NULL"),
            ("modificadores", f"{json_type} NOT NULL DEFAULT '[]'"),
        ],
        "reservaciones": [
            ("recordatorio_enviado", f"BOOLEAN NOT NULL DEFAULT {bool_false}"),
            ("recordatorio_enviado_at", "TIMESTAMP NULL"),
        ],
        "ordenes": [
            ("descuento", "NUMERIC(10, 2) NOT NULL DEFAULT 0.00"),
            ("codigo_cupon", "VARCHAR(40) NULL"),
            ("costo_envio", "NUMERIC(10, 2) NOT NULL DEFAULT 0.00"),
            ("propina", "NUMERIC(10, 2) NOT NULL DEFAULT 0.00"),
            ("pago_con_efectivo", "NUMERIC(10, 2) NULL"),
            ("cambio_efectivo", "NUMERIC(10, 2) NULL"),
            ("notas_generales", "VARCHAR(280) NULL"),
            ("empleado_nombre", "VARCHAR(100) NULL"),
            ("empleado_rol", "VARCHAR(30) NULL"),
            ("cancelado_por", "VARCHAR(100) NULL"),
            ("motivo_cancelacion", "VARCHAR(255) NULL"),
        ],
        "detalles_orden": [
            ("modificadores", f"{json_type} NOT NULL DEFAULT '[]'"),
        ],
        "registros_llamada": [
            ("resumen_llamada", "TEXT NULL"),
            ("sentimiento", "VARCHAR(30) NULL"),
            ("grabacion_url", "TEXT NULL"),
            ("vapi_call_id", "VARCHAR(80) NULL"),
            ("motivo_fin", "VARCHAR(80) NULL"),
        ],
    }

    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    with engine.begin() as conn:
        for table_name, cols in migrations.items():
            if table_name not in existing_tables:
                continue
            existing_cols = {c["name"] for c in inspector.get_columns(table_name)}
            for col_name, col_def in cols:
                if col_name not in existing_cols:
                    conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_def}"))


def init_db() -> None:
    import models  # noqa: F401

    Base.metadata.create_all(bind=engine)
    _apply_safe_migrations()
