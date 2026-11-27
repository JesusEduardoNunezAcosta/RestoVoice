-- Script opcional de inicialización para PostgreSQL en producción
-- Uso: psql -U postgres -f init_postgres.sql

CREATE DATABASE restovoice;

-- Las tablas se crean automáticamente al iniciar FastAPI (init_db)
-- o ejecutando: DATABASE_URL=postgresql://postgres:postgres@localhost:5432/restovoice python seed.py
