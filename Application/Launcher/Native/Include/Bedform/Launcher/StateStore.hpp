// Versioned SQLite state for the desktop application and the management agent: ordered migrations,
// persisted operation records and interrupted-operation recovery.
//
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include "Bedform/Launcher/Core.hpp"
#include "Bedform/Launcher/Protocol.hpp"

#include <cstdint>
#include <expected>
#include <filesystem>
#include <memory>
#include <mutex>
#include <optional>
#include <span>
#include <string>
#include <string_view>
#include <vector>

struct sqlite3;

namespace bedform::launcher
{
    /// One forward-only schema step. Versions start at 1 and increase by one.
    struct Migration
    {
        std::int64_t version;
        std::string_view name;
        std::string_view sql;
    };

    std::span<const Migration> MigrationsFor(DatabaseKind kind) noexcept;
    std::string_view DatabaseFileName(DatabaseKind kind) noexcept;
    std::string_view ToString(DatabaseKind kind) noexcept;

    /// `PRAGMA application_id` values that keep the two databases from being opened as each other.
    std::int32_t ApplicationIdFor(DatabaseKind kind) noexcept;

    struct OperationRecord
    {
        std::string operationId;
        std::string operation;
        OperationState state = OperationState::Queued;
        Json input = Json::object();
        std::optional<Json> result;
        std::optional<OperationError> error;
        std::optional<Progress> progress;
        std::uint64_t sequence = 0;
        std::string createdAt;
        std::string updatedAt;
    };

    Json EncodeOperationRecord(const OperationRecord& record);

    struct ClientProfileRow
    {
        std::string profileId;
        std::string name;
        std::string kind;
        std::string platform;
        std::string contentRoot;
    };

    struct ServerRow
    {
        std::string serverId;
        std::string name;
        std::string location;
        std::string state;
    };

    /// A thread-safe SQLite connection that owns one state database.
    class StateStore
    {
    public:
        using Result = std::expected<void, OperationError>;

        /// Opens or creates `file`, verifies its owner and migrates it to the newest known version.
        static std::expected<std::unique_ptr<StateStore>, OperationError> Open(
            const std::filesystem::path& file, DatabaseKind kind);

        /// As `Open`, with an explicit migration list; used by tests to stage older or broken schemas.
        static std::expected<std::unique_ptr<StateStore>, OperationError> Open(
            const std::filesystem::path& file, DatabaseKind kind, std::span<const Migration> migrations);

        StateStore(const StateStore&) = delete;
        StateStore& operator=(const StateStore&) = delete;
        ~StateStore();

        DatabaseKind Kind() const noexcept;
        std::int64_t SchemaVersion() const;

        /// Applied migrations as (version, name) pairs, oldest first.
        std::expected<std::vector<std::pair<std::int64_t, std::string>>, OperationError> AppliedMigrations() const;

        /// Marks queued or running operations interrupted and returns how many changed.
        std::expected<std::int64_t, OperationError> RecoverInterruptedOperations();

        Result InsertOperation(const OperationRecord& record);
        Result UpdateOperation(const OperationRecord& record);
        std::expected<std::optional<OperationRecord>, OperationError> FindOperation(std::string_view id) const;
        std::expected<std::vector<OperationRecord>, OperationError> ListOperations(
            std::span<const OperationState> states) const;

        std::expected<std::vector<ClientProfileRow>, OperationError> ListClientProfiles() const;
        std::expected<bool, OperationError> HasClientProfile(std::string_view profileId) const;
        std::expected<std::vector<ServerRow>, OperationError> ListServers() const;

        /// Runs `sql` directly; for tests that need to stage rows.
        Result Execute(std::string_view sql);

    private:
        StateStore(sqlite3* database, DatabaseKind kind) noexcept;

        Result Migrate(std::span<const Migration> migrations);

        sqlite3* database_;
        DatabaseKind kind_;
        mutable std::mutex mutex_;
    };
}
