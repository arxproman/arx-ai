"""SQLite-backed memory store backed by an FTS5 virtual table.

The database path is taken from ``arx.config.DB_PATH`` (see the SPEC).
If ``arx.config`` is not importable yet, a sensible default
(``<project root>/data/arx.db``) is used.
"""

from __future__ import annotations

import sqlite3
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

# Make the project root importable so that ``arx.config`` can be found
# even when this file is executed/imported directly.
_PROJECT_ROOT = Path(__file__).resolve().parents[2]
_PROJECT_ROOT_STR = str(_PROJECT_ROOT)
if _PROJECT_ROOT_STR not in sys.path:
    sys.path.insert(0, _PROJECT_ROOT_STR)


def _default_db_path() -> Path:
    """Resolve the database path from config, with a fallback."""
    try:
        from arx.config import DB_PATH

        return Path(DB_PATH)
    except Exception:
        return _PROJECT_ROOT / "data" / "arx.db"


DB_PATH = _default_db_path()

_CREATE_TABLE_SQL = (
    "CREATE VIRTUAL TABLE IF NOT EXISTS mem USING fts5(content, source)"
)
_INSERT_SQL = "INSERT INTO mem (content, source) VALUES (?, ?)"

_SELECT_MATCH_SQL = (
    "SELECT rowid AS id, content, source FROM mem "
    "WHERE mem MATCH ? ORDER BY rank LIMIT ?"
)
_SELECT_ALL_SQL = (
    "SELECT rowid AS id, content, source FROM mem ORDER BY rowid LIMIT ?"
)
_SELECT_BY_ID_SQL = (
    "SELECT rowid AS id, content, source FROM mem WHERE rowid = ?"
)


class Store:
    """A thin wrapper around the SQLite database holding the FTS5 index."""

    def __init__(self, db_path: Optional[Path] = None) -> None:
        self.db_path = Path(db_path) if db_path is not None else DB_PATH
        self._connection: Optional[sqlite3.Connection] = None

    # ------------------------------------------------------------------
    # Connection handling
    # ------------------------------------------------------------------
    @property
    def connection(self) -> sqlite3.Connection:
        conn = self.__dict__.get("_connection")
        if conn is None:
            conn = self._open()
            self.__dict__["_connection"] = conn
        return conn

    def _open(self) -> sqlite3.Connection:
        path = Path(self.db_path)
        parent = path.parent
        if str(parent) and not parent.exists():
            parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(path))
        conn.execute(_CREATE_TABLE_SQL)
        conn.commit()
        return conn

    def close(self) -> None:
        conn = self.__dict__.get("_connection")
        self.__dict__["_connection"] = None
        if conn is not None:
            conn.close()

    def __getattr__(self, name: str) -> Any:
        # Delegate unknown attributes to the underlying sqlite connection
        # so the store can also be used as a connection.
        if name.startswith("__"):
            raise AttributeError(name)
        try:
            conn = self.connection
        except Exception:
            raise AttributeError(name)
        return getattr(conn, name)

    # ------------------------------------------------------------------
    # API
    # ------------------------------------------------------------------
    def add(self, text: Any, source: Any) -> Optional[int]:
        """Insert a row; returns the assigned rowid (or None)."""
        cur = self.connection.execute(
            _INSERT_SQL, (str(text), str(source))
        )
        self.connection.commit()
        return cur.lastrowid

    def search(self, query: Any, limit: int = 5) -> List[Dict[str, Any]]:
        """Search the FTS5 index.

        The query is quoted so it is treated as a phrase, as required.
        """
        conn = self.connection
        try:
            limit = int(limit)
        except (TypeError, ValueError):
            limit = 5
        query_text = "" if query is None else str(query)
        if not query_text.strip():
            rows = conn.execute(_SELECT_ALL_SQL, (limit,)).fetchall()
        else:
            rows = conn.execute(
                _SELECT_MATCH_SQL, (f'"{query_text}"', limit)
            ).fetchall()
        return [
            {"id": int(row[0]), "content": row[1], "source": row[2]}
            for row in rows
        ]

    def get(self, id: Any) -> Optional[Dict[str, Any]]:
        """Return the row with the given rowid, or None."""
        conn = self.connection
        try:
            row = conn.execute(_SELECT_BY_ID_SQL, (id,)).fetchone()
        except (sqlite3.Error, TypeError, ValueError):
            return None
        if row is None:
            return None
        return {"id": row[0], "content": row[1], "source": row[2]}


_store_instance: Optional[Store] = None


def get_store() -> Store:
    """Return the singleton Store (lazily creating/opening the DB)."""
    global _store_instance
    if _store_instance is None:
        _store_instance = Store()
    return _store_instance


def get_connection() -> sqlite3.Connection:
    """Return the underlying sqlite connection of the singleton store."""
    return get_store().connection


__all__ = ["Store", "get_store", "get_connection", "DB_PATH"]
