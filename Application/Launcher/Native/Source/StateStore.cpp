// SQLite-backed state store: connection setup, ownership checks, transactional migrations and the
// operation table.
//
// (c) 2026 Gage Sorrell. MIT License.

#include "Bedform/Launcher/StateStore.hpp"

#include "Bedform/Launcher/Paths.hpp"

#include <sqlite3.h>

#include <system_error>
#include <utility>

namespace bedform::launcher
{
    namespace
    {
        OperationError StorageError(sqlite3* database, std::string_view context)
        {
            const char* reason = database != nullptr ? sqlite3_errmsg(database) : "out of memory";
            return MakeError(
                ErrorCode::Storage,
                std::string { context } + ": " + reason,
                Json { { "sqlite", database != nullptr ? sqlite3_extended_errcode(database) : SQLITE_NOMEM } });
        }

        /// RAII prepared statement with positional binding helpers.
        class Statement
        {
        public:
            Statement(sqlite3* database, std::string_view sql)
                : database_(database)
            {
                status_ = sqlite3_prepare_v2(
                    database, sql.data(), static_cast<int>(sql.size()), &statement_, nullptr);
            }

            Statement(const Statement&) = delete;
            Statement& operator=(const Statement&) = delete;

            ~Statement()
            {
                sqlite3_finalize(statement_);
            }

            bool Ok() const noexcept
            {
                return status_ == SQLITE_OK || status_ == SQLITE_ROW || status_ == SQLITE_DONE;
            }

            Statement& Bind(int index, std::string_view text)
            {
                Track(sqlite3_bind_text(
                    statement_, index, text.data(), static_cast<int>(text.size()), SQLITE_TRANSIENT));
                return *this;
            }

            Statement& Bind(int index, std::int64_t value)
            {
                Track(sqlite3_bind_int64(statement_, index, value));
                return *this;
            }

            Statement& BindNull(int index)
            {
                Track(sqlite3_bind_null(statement_, index));
                return *this;
            }

            /// Steps once; true while a row is available.
            bool Step()
            {
                if (!Ok())
                {
                    return false;
                }

                status_ = sqlite3_step(statement_);
                return status_ == SQLITE_ROW;
            }

            std::string Text(int column) const
            {
                const auto* text = sqlite3_column_text(statement_, column);
                return text == nullptr ? std::string {} : std::string { reinterpret_cast<const char*>(text) };
            }

            bool IsNull(int column) const
            {
                return sqlite3_column_type(statement_, column) == SQLITE_NULL;
            }

            std::int64_t Integer(int column) const
            {
                return sqlite3_column_int64(statement_, column);
            }

            std::expected<void, OperationError> Run(std::string_view context)
            {
                while (Step())
                {
                }

                return Ok() ? std::expected<void, OperationError> {}
                            : std::unexpected { StorageError(database_, context) };
            }

        private:
            void Track(int status)
            {
                if (status != SQLITE_OK && Ok())
                {
                    status_ = status;
                }
            }

            sqlite3* database_;
            sqlite3_stmt* statement_ = nullptr;
            int status_ = SQLITE_OK;
        };

        std::expected<void, OperationError> ExecuteScript(sqlite3* database, std::string_view sql)
        {
            const std::string script { sql };
            char* message = nullptr;
            if (sqlite3_exec(database, script.c_str(), nullptr, nullptr, &message) != SQLITE_OK)
            {
                std::string reason = message != nullptr ? message : "unknown error";
                sqlite3_free(message);
                return std::unexpected { MakeError(
                    ErrorCode::Storage,
                    "SQLite statement failed: " + reason,
                    Json { { "sqlite", sqlite3_extended_errcode(database) } }) };
            }

            return {};
        }

        std::expected<std::int64_t, OperationError> PragmaInteger(sqlite3* database, std::string_view pragma)
        {
            Statement statement { database, "PRAGMA " + std::string { pragma } };
            if (!statement.Step())
            {
                return std::unexpected { StorageError(database, "Reading PRAGMA " + std::string { pragma }) };
            }

            return statement.Integer(0);
        }

        std::optional<Json> ParseStored(const Statement& statement, int column)
        {
            if (statement.IsNull(column))
            {
                return std::nullopt;
            }

            Json value = Json::parse(statement.Text(column), nullptr, false);
            return value.is_discarded() ? std::nullopt : std::optional { std::move(value) };
        }

        constexpr std::string_view OperationColumns =
            "operation_id, operation, state, input, result, error, progress_completed, progress_total, "
            "progress_message, sequence, created_at, updated_at";

        OperationRecord ReadOperation(const Statement& statement)
        {
            OperationRecord record;
            record.operationId = statement.Text(0);
            record.operation = statement.Text(1);
            record.state = ParseOperationState(statement.Text(2)).value_or(OperationState::Failed);
            record.input = ParseStored(statement, 3).value_or(Json::object());
            record.result = ParseStored(statement, 4);
            if (auto error = ParseStored(statement, 5))
            {
                if (auto decoded = DecodeError(*error))
                {
                    record.error = std::move(*decoded);
                }
            }

            if (!statement.IsNull(6) && !statement.IsNull(7))
            {
                record.progress = Progress {
                    static_cast<std::uint64_t>(statement.Integer(6)),
                    static_cast<std::uint64_t>(statement.Integer(7)),
                    statement.Text(8)
                };
            }

            record.sequence = static_cast<std::uint64_t>(statement.Integer(9));
            record.createdAt = statement.Text(10);
            record.updatedAt = statement.Text(11);
            return record;
        }

        void BindOptionalJson(Statement& statement, int index, const std::optional<Json>& value)
        {
            if (value)
            {
                statement.Bind(index, value->dump());
            }
            else
            {
                statement.BindNull(index);
            }
        }

        void BindOperationPayload(Statement& statement, const OperationRecord& record)
        {
            statement.Bind(1, record.operationId)
                .Bind(2, record.operation)
                .Bind(3, ToString(record.state))
                .Bind(4, record.input.dump());
            BindOptionalJson(statement, 5, record.result);
            BindOptionalJson(
                statement, 6, record.error ? std::optional { EncodeError(*record.error) } : std::nullopt);
            if (record.progress)
            {
                statement.Bind(7, static_cast<std::int64_t>(record.progress->completed))
                    .Bind(8, static_cast<std::int64_t>(record.progress->total))
                    .Bind(9, record.progress->message);
            }
            else
            {
                statement.BindNull(7).BindNull(8).BindNull(9);
            }

            statement.Bind(10, static_cast<std::int64_t>(record.sequence));
        }
    }

    Json EncodeOperationRecord(const OperationRecord& record)
    {
        Json encoded {
            { "operationId", record.operationId },
            { "operation", record.operation },
            { "state", ToString(record.state) },
            { "sequence", record.sequence },
            { "createdAt", record.createdAt },
            { "updatedAt", record.updatedAt },
            { "progress", nullptr },
            { "result", record.result.value_or(Json {}) },
            { "error", record.error ? EncodeError(*record.error) : Json {} }
        };
        if (record.progress)
        {
            encoded["progress"] = Json {
                { "completed", record.progress->completed },
                { "total", record.progress->total },
                { "message", record.progress->message }
            };
        }

        return encoded;
    }

    StateStore::StateStore(sqlite3* database, DatabaseKind kind) noexcept
        : database_(database), kind_(kind)
    {
    }

    StateStore::~StateStore()
    {
        sqlite3_close_v2(database_);
    }

    std::expected<std::unique_ptr<StateStore>, OperationError> StateStore::Open(
        const std::filesystem::path& file, DatabaseKind kind)
    {
        return Open(file, kind, MigrationsFor(kind));
    }

    std::expected<std::unique_ptr<StateStore>, OperationError> StateStore::Open(
        const std::filesystem::path& file, DatabaseKind kind, std::span<const Migration> migrations)
    {
        std::error_code error;
        std::filesystem::create_directories(file.parent_path(), error);
        if (error)
        {
            return std::unexpected { MakeError(
                ErrorCode::Storage,
                "Cannot create the state directory: " + error.message(),
                Json { { "path", PathText(file.parent_path()) } }) };
        }

        const auto utf8 = file.u8string();
        sqlite3* database = nullptr;
        const int status = sqlite3_open_v2(
            reinterpret_cast<const char*>(utf8.c_str()),
            &database,
            SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX | SQLITE_OPEN_EXRESCODE,
            nullptr);
        std::unique_ptr<StateStore> store { new StateStore(database, kind) };
        if (status != SQLITE_OK)
        {
            return std::unexpected { StorageError(database, "Opening the state database") };
        }

        sqlite3_busy_timeout(database, 5'000);
        if (auto configured = ExecuteScript(
                database, "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;");
            !configured)
        {
            return std::unexpected { configured.error() };
        }

        const auto owner = PragmaInteger(database, "application_id");
        if (!owner)
        {
            return std::unexpected { owner.error() };
        }

        if (*owner != 0 && *owner != ApplicationIdFor(kind))
        {
            return std::unexpected { MakeError(
                ErrorCode::Conflict,
                "The state database belongs to a different Bedform component.",
                Json {
                    { "expected", ToString(kind) },
                    { "applicationId", *owner },
                    { "path", PathText(file) } }) };
        }

        if (auto migrated = store->Migrate(migrations); !migrated)
        {
            return std::unexpected { migrated.error() };
        }

        return store;
    }

    StateStore::Result StateStore::Migrate(std::span<const Migration> migrations)
    {
        std::scoped_lock lock { mutex_ };
        const auto current = PragmaInteger(database_, "user_version");
        if (!current)
        {
            return std::unexpected { current.error() };
        }

        const auto known = static_cast<std::int64_t>(migrations.size());
        if (*current > known)
        {
            return std::unexpected { MakeError(
                ErrorCode::Storage,
                "The state database schema (version " + std::to_string(*current)
                    + ") is newer than this build supports (version " + std::to_string(known)
                    + "). Upgrade Bedform before opening it.",
                Json { { "schemaVersion", *current }, { "supportedVersion", known } }) };
        }

        for (std::size_t index = 0; index < migrations.size(); ++index)
        {
            if (migrations[index].version != static_cast<std::int64_t>(index) + 1)
            {
                return std::unexpected { MakeError(ErrorCode::Internal, "Migrations must be numbered from 1.") };
            }
        }

        if (*current > 0)
        {
            Statement applied { database_, "SELECT version, name FROM schema_migrations ORDER BY version" };
            std::int64_t expected = 1;
            while (applied.Step())
            {
                const auto version = applied.Integer(0);
                if (version != expected || version > known
                    || applied.Text(1) != migrations[static_cast<std::size_t>(version - 1)].name)
                {
                    return std::unexpected { MakeError(
                        ErrorCode::Storage,
                        "The state database migration history does not match this build.",
                        Json { { "version", version } }) };
                }

                ++expected;
            }

            if (!applied.Ok() || expected - 1 != *current)
            {
                return std::unexpected { MakeError(
                    ErrorCode::Storage,
                    "The state database migration history is incomplete.",
                    Json { { "schemaVersion", *current } }) };
            }
        }

        for (const Migration& migration : migrations.subspan(static_cast<std::size_t>(*current)))
        {
            if (auto begun = ExecuteScript(database_, "BEGIN IMMEDIATE"); !begun)
            {
                return begun;
            }

            auto applied = ExecuteScript(
                database_,
                "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, "
                "applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))) STRICT;");
            if (applied)
            {
                applied = ExecuteScript(database_, migration.sql);
            }

            if (applied)
            {
                Statement record { database_, "INSERT INTO schema_migrations (version, name) VALUES (?, ?)" };
                record.Bind(1, migration.version).Bind(2, migration.name);
                applied = record.Run("Recording the migration");
            }

            if (applied)
            {
                applied = ExecuteScript(
                    database_,
                    "PRAGMA user_version = " + std::to_string(migration.version) + "; PRAGMA application_id = "
                        + std::to_string(ApplicationIdFor(kind_)) + ";");
            }

            if (applied)
            {
                applied = ExecuteScript(database_, "COMMIT");
            }

            if (!applied)
            {
                static_cast<void>(ExecuteScript(database_, "ROLLBACK"));
                auto error = applied.error();
                error.message = "Migration " + std::to_string(migration.version) + " (" + std::string { migration.name }
                    + ") failed and was rolled back: " + error.message;
                error.details["migration"] = migration.version;
                return std::unexpected { std::move(error) };
            }
        }

        return {};
    }

    DatabaseKind StateStore::Kind() const noexcept
    {
        return kind_;
    }

    std::int64_t StateStore::SchemaVersion() const
    {
        std::scoped_lock lock { mutex_ };
        return PragmaInteger(database_, "user_version").value_or(-1);
    }

    std::expected<std::vector<std::pair<std::int64_t, std::string>>, OperationError> StateStore::AppliedMigrations() const
    {
        std::scoped_lock lock { mutex_ };
        Statement statement { database_, "SELECT version, name FROM schema_migrations ORDER BY version" };
        std::vector<std::pair<std::int64_t, std::string>> migrations;
        while (statement.Step())
        {
            migrations.emplace_back(statement.Integer(0), statement.Text(1));
        }

        if (!statement.Ok())
        {
            return std::unexpected { StorageError(database_, "Reading migrations") };
        }

        return migrations;
    }

    std::expected<std::int64_t, OperationError> StateStore::RecoverInterruptedOperations()
    {
        std::scoped_lock lock { mutex_ };
        const auto error = EncodeError(MakeError(
            ErrorCode::Interrupted, "The operation was interrupted before it finished; it can be retried."));
        Statement statement {
            database_,
            "UPDATE operations SET state = 'interrupted', error = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') "
            "WHERE state IN ('queued', 'running')"
        };
        statement.Bind(1, error.dump());
        if (auto ran = statement.Run("Recovering interrupted operations"); !ran)
        {
            return std::unexpected { ran.error() };
        }

        return sqlite3_changes64(database_);
    }

    StateStore::Result StateStore::InsertOperation(const OperationRecord& record)
    {
        std::scoped_lock lock { mutex_ };
        Statement statement {
            database_,
            "INSERT INTO operations (operation_id, operation, state, input, result, error, progress_completed, "
            "progress_total, progress_message, sequence) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        };
        BindOperationPayload(statement, record);
        return statement.Run("Recording the operation");
    }

    StateStore::Result StateStore::UpdateOperation(const OperationRecord& record)
    {
        std::scoped_lock lock { mutex_ };
        Statement statement {
            database_,
            "UPDATE operations SET operation = ?2, state = ?3, input = ?4, result = ?5, error = ?6, "
            "progress_completed = ?7, progress_total = ?8, progress_message = ?9, sequence = ?10, "
            "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE operation_id = ?1"
        };
        BindOperationPayload(statement, record);
        if (auto ran = statement.Run("Updating the operation"); !ran)
        {
            return ran;
        }

        if (sqlite3_changes64(database_) != 1)
        {
            return std::unexpected { MakeError(
                ErrorCode::NotFound, "Unknown operation.", Json { { "operationId", record.operationId } }) };
        }

        return {};
    }

    std::expected<std::optional<OperationRecord>, OperationError> StateStore::FindOperation(std::string_view id) const
    {
        std::scoped_lock lock { mutex_ };
        Statement statement {
            database_, "SELECT " + std::string { OperationColumns } + " FROM operations WHERE operation_id = ?" };
        statement.Bind(1, id);
        if (statement.Step())
        {
            return std::optional { ReadOperation(statement) };
        }

        if (!statement.Ok())
        {
            return std::unexpected { StorageError(database_, "Reading the operation") };
        }

        return std::optional<OperationRecord> {};
    }

    std::expected<std::vector<OperationRecord>, OperationError> StateStore::ListOperations(
        std::span<const OperationState> states) const
    {
        std::scoped_lock lock { mutex_ };
        std::string sql = "SELECT " + std::string { OperationColumns } + " FROM operations";
        if (!states.empty())
        {
            sql += " WHERE state IN (";
            for (std::size_t index = 0; index < states.size(); ++index)
            {
                sql += index == 0 ? "?" : ", ?";
            }

            sql += ")";
        }

        sql += " ORDER BY created_at, operation_id";
        Statement statement { database_, sql };
        for (std::size_t index = 0; index < states.size(); ++index)
        {
            statement.Bind(static_cast<int>(index) + 1, ToString(states[index]));
        }

        std::vector<OperationRecord> records;
        while (statement.Step())
        {
            records.push_back(ReadOperation(statement));
        }

        if (!statement.Ok())
        {
            return std::unexpected { StorageError(database_, "Listing operations") };
        }

        return records;
    }

    std::expected<std::vector<ClientProfileRow>, OperationError> StateStore::ListClientProfiles() const
    {
        if (kind_ != DatabaseKind::Application)
        {
            return std::vector<ClientProfileRow> {};
        }

        std::scoped_lock lock { mutex_ };
        Statement statement {
            database_,
            "SELECT profile_id, name, kind, platform, content_root FROM client_profiles ORDER BY name, profile_id"
        };
        std::vector<ClientProfileRow> rows;
        while (statement.Step())
        {
            rows.push_back(ClientProfileRow {
                statement.Text(0), statement.Text(1), statement.Text(2), statement.Text(3), statement.Text(4) });
        }

        if (!statement.Ok())
        {
            return std::unexpected { StorageError(database_, "Listing client profiles") };
        }

        return rows;
    }

    std::expected<bool, OperationError> StateStore::HasClientProfile(std::string_view profileId) const
    {
        if (kind_ != DatabaseKind::Application)
        {
            return false;
        }

        std::scoped_lock lock { mutex_ };
        Statement statement { database_, "SELECT 1 FROM client_profiles WHERE profile_id = ?" };
        statement.Bind(1, profileId);
        const bool found = statement.Step();
        if (!statement.Ok())
        {
            return std::unexpected { StorageError(database_, "Reading the client profile") };
        }

        return found;
    }

    std::expected<std::vector<ServerRow>, OperationError> StateStore::ListServers() const
    {
        std::scoped_lock lock { mutex_ };
        Statement statement {
            database_,
            kind_ == DatabaseKind::Application
                ? "SELECT server_id, name, location, 'unknown' FROM servers ORDER BY name, server_id"
                : "SELECT server_id, name, 'local', state FROM managed_servers ORDER BY name, server_id"
        };
        std::vector<ServerRow> rows;
        while (statement.Step())
        {
            rows.push_back(ServerRow { statement.Text(0), statement.Text(1), statement.Text(2), statement.Text(3) });
        }

        if (!statement.Ok())
        {
            return std::unexpected { StorageError(database_, "Listing servers") };
        }

        return rows;
    }

    StateStore::Result StateStore::Execute(std::string_view sql)
    {
        std::scoped_lock lock { mutex_ };
        return ExecuteScript(database_, sql);
    }
}
