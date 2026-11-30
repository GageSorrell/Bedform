// Ordered schema migrations for the application and agent state databases. Never edit an applied
// migration; append a new one and bump `schemaVersion` in Contract/Protocol.json.
//
// (c) 2026 Gage Sorrell. MIT License.

#include "Bedform/Launcher/StateStore.hpp"

#include <array>

namespace bedform::launcher
{
    namespace
    {
        constexpr std::string_view Foundation = R"sql(
CREATE TABLE metadata
(
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
) STRICT;

CREATE TABLE operations
(
    operation_id       TEXT PRIMARY KEY CHECK (length(operation_id) = 35 AND operation_id GLOB 'op_*'),
    operation          TEXT NOT NULL,
    state              TEXT NOT NULL
        CHECK (state IN ('queued', 'running', 'completed', 'failed', 'interrupted')),
    input              TEXT NOT NULL,
    result             TEXT,
    error              TEXT,
    progress_completed INTEGER,
    progress_total     INTEGER,
    progress_message   TEXT,
    sequence           INTEGER NOT NULL DEFAULT 0,
    created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE INDEX operations_by_state ON operations (state);
)sql";

        constexpr std::string_view ApplicationLibrary = R"sql(
CREATE TABLE client_profiles
(
    profile_id   TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    kind         TEXT NOT NULL CHECK (kind IN ('gdk', 'uwp', 'external', 'override')),
    platform     TEXT NOT NULL,
    content_root TEXT NOT NULL,
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE servers
(
    server_id      TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    location       TEXT NOT NULL CHECK (location IN ('local', 'remote')),
    agent_endpoint TEXT,
    created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE installation_journal
(
    entry_id     INTEGER PRIMARY KEY,
    operation_id TEXT NOT NULL REFERENCES operations (operation_id) ON DELETE CASCADE,
    step         INTEGER NOT NULL,
    action       TEXT NOT NULL,
    state        TEXT NOT NULL CHECK (state IN ('pending', 'applied', 'rolled_back')),
    payload      TEXT NOT NULL,
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (operation_id, step)
) STRICT;

CREATE TABLE backups
(
    backup_id    TEXT PRIMARY KEY,
    target_kind  TEXT NOT NULL CHECK (target_kind IN ('client-library', 'world', 'server')),
    target_id    TEXT NOT NULL,
    location     TEXT NOT NULL,
    operation_id TEXT REFERENCES operations (operation_id) ON DELETE SET NULL,
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;
)sql";

        constexpr std::string_view AgentServers = R"sql(
CREATE TABLE managed_servers
(
    server_id  TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    root       TEXT NOT NULL UNIQUE,
    executable TEXT NOT NULL,
    state      TEXT NOT NULL DEFAULT 'stopped'
        CHECK (state IN ('stopped', 'starting', 'running', 'stopping')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE TABLE pairings
(
    pairing_id  TEXT PRIMARY KEY,
    client_name TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    state       TEXT NOT NULL CHECK (state IN ('pending', 'active', 'revoked')),
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    revoked_at  TEXT
) STRICT;
)sql";

        constexpr std::array ApplicationMigrations {
            Migration { 1, "foundation", Foundation },
            Migration { 2, "library", ApplicationLibrary }
        };

        constexpr std::array AgentMigrations {
            Migration { 1, "foundation", Foundation },
            Migration { 2, "managed-servers", AgentServers }
        };
    }

    std::span<const Migration> MigrationsFor(DatabaseKind kind) noexcept
    {
        return kind == DatabaseKind::Application
            ? std::span<const Migration> { ApplicationMigrations }
            : std::span<const Migration> { AgentMigrations };
    }

    std::string_view DatabaseFileName(DatabaseKind kind) noexcept
    {
        return kind == DatabaseKind::Application ? "launcher.sqlite3" : "agent.sqlite3";
    }

    std::string_view ToString(DatabaseKind kind) noexcept
    {
        return kind == DatabaseKind::Application ? "application" : "agent";
    }

    std::int32_t ApplicationIdFor(DatabaseKind kind) noexcept
    {
        /* ASCII "BFLA" and "BFAG". */
        return kind == DatabaseKind::Application ? 0x42'46'4C'41 : 0x42'46'41'47;
    }
}
