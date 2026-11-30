// SQLite state tests: fresh creation, upgrades, refusal of newer or divergent schemas, rollback of a
// failed migration, database ownership and operation persistence with interrupted-operation recovery.
//
// (c) 2026 Gage Sorrell. MIT License.

#include "Harness.hpp"

#include "Bedform/Launcher/StateStore.hpp"

#include <array>

using namespace bedform::launcher;
using bedform::test::TemporaryDirectory;

namespace
{
    OperationRecord SampleOperation(OperationState state)
    {
        OperationRecord record;
        record.operationId = NewOperationId();
        record.operation = "diagnostics.probe";
        record.state = state;
        record.input = Json { { "steps", 2 } };
        return record;
    }
}

BEDFORM_TEST("state: a fresh application database reaches the newest schema")
{
    TemporaryDirectory directory;
    auto store = StateStore::Open(directory.Path() / "launcher.sqlite3", DatabaseKind::Application);
    REQUIRE(store.has_value());
    CHECK((*store)->SchemaVersion() == 2);
    const auto applied = (*store)->AppliedMigrations();
    REQUIRE(applied.has_value());
    REQUIRE(applied->size() == 2);
    CHECK((*applied)[0] == std::pair<std::int64_t, std::string> { 1, "foundation" });
    CHECK((*applied)[1] == std::pair<std::int64_t, std::string> { 2, "library" });
    CHECK((*store)->Execute("SELECT * FROM client_profiles; SELECT * FROM installation_journal; SELECT * FROM backups")
              .has_value());
}

BEDFORM_TEST("state: the agent database has its own schema and refuses to open as the application's")
{
    TemporaryDirectory directory;
    const auto file = directory.Path() / "agent.sqlite3";
    {
        auto agent = StateStore::Open(file, DatabaseKind::Agent);
        REQUIRE(agent.has_value());
        CHECK((*agent)->SchemaVersion() == 2);
        CHECK((*agent)->Execute("SELECT * FROM managed_servers; SELECT * FROM pairings").has_value());
        CHECK(!(*agent)->Execute("SELECT * FROM client_profiles").has_value());
    }

    auto wrong = StateStore::Open(file, DatabaseKind::Application);
    REQUIRE(!wrong.has_value());
    CHECK(wrong.error().code == ErrorCode::Conflict);
}

BEDFORM_TEST("state: an older database is upgraded in place and keeps its rows")
{
    TemporaryDirectory directory;
    const auto file = directory.Path() / "launcher.sqlite3";
    const auto all = MigrationsFor(DatabaseKind::Application);
    const auto record = SampleOperation(OperationState::Completed);
    {
        auto old = StateStore::Open(file, DatabaseKind::Application, all.first(1));
        REQUIRE(old.has_value());
        CHECK((*old)->SchemaVersion() == 1);
        CHECK(!(*old)->Execute("SELECT * FROM client_profiles").has_value());
        REQUIRE((*old)->InsertOperation(record).has_value());
    }

    auto upgraded = StateStore::Open(file, DatabaseKind::Application);
    REQUIRE(upgraded.has_value());
    CHECK((*upgraded)->SchemaVersion() == 2);
    const auto found = (*upgraded)->FindOperation(record.operationId);
    REQUIRE(found.has_value() && found->has_value());
    CHECK((*found)->state == OperationState::Completed);
    CHECK((*found)->input == record.input);
}

BEDFORM_TEST("state: a newer schema is refused instead of being downgraded")
{
    TemporaryDirectory directory;
    const auto file = directory.Path() / "launcher.sqlite3";
    {
        auto store = StateStore::Open(file, DatabaseKind::Application);
        REQUIRE(store.has_value());
        REQUIRE((*store)->Execute("PRAGMA user_version = 9").has_value());
    }

    auto reopened = StateStore::Open(file, DatabaseKind::Application);
    REQUIRE(!reopened.has_value());
    CHECK(reopened.error().code == ErrorCode::Storage);
    CHECK(reopened.error().details.at("schemaVersion") == 9);
}

BEDFORM_TEST("state: a failed migration rolls back completely")
{
    TemporaryDirectory directory;
    const auto file = directory.Path() / "launcher.sqlite3";
    const auto all = MigrationsFor(DatabaseKind::Application);
    const std::array broken {
        all[0],
        all[1],
        Migration { 3, "broken", "CREATE TABLE partial (value INTEGER) STRICT; SELECT * FROM missing_table;" }
    };

    auto failed = StateStore::Open(file, DatabaseKind::Application, broken);
    REQUIRE(!failed.has_value());
    CHECK(failed.error().code == ErrorCode::Storage);
    CHECK(failed.error().details.at("migration") == 3);

    auto store = StateStore::Open(file, DatabaseKind::Application);
    REQUIRE(store.has_value());
    CHECK((*store)->SchemaVersion() == 2);
    CHECK(!(*store)->Execute("SELECT * FROM partial").has_value());
}

BEDFORM_TEST("state: a divergent migration history is refused")
{
    TemporaryDirectory directory;
    const auto file = directory.Path() / "launcher.sqlite3";
    {
        auto store = StateStore::Open(file, DatabaseKind::Application);
        REQUIRE(store.has_value());
        REQUIRE((*store)->Execute("UPDATE schema_migrations SET name = 'renamed' WHERE version = 2").has_value());
    }

    auto reopened = StateStore::Open(file, DatabaseKind::Application);
    REQUIRE(!reopened.has_value());
    CHECK(reopened.error().code == ErrorCode::Storage);
}

BEDFORM_TEST("state: operations persist and unfinished ones are recovered as interrupted")
{
    TemporaryDirectory directory;
    const auto file = directory.Path() / "launcher.sqlite3";
    auto running = SampleOperation(OperationState::Running);
    running.progress = Progress { 1, 2, "Step 1 of 2" };
    running.sequence = 1;
    const auto queued = SampleOperation(OperationState::Queued);
    auto completed = SampleOperation(OperationState::Completed);
    completed.result = Json { { "steps", 2 } };
    {
        auto store = StateStore::Open(file, DatabaseKind::Application);
        REQUIRE(store.has_value());
        REQUIRE((*store)->InsertOperation(running).has_value());
        REQUIRE((*store)->InsertOperation(queued).has_value());
        REQUIRE((*store)->InsertOperation(completed).has_value());
        CHECK(!(*store)->InsertOperation(completed).has_value());

        auto missing = SampleOperation(OperationState::Failed);
        const auto update = (*store)->UpdateOperation(missing);
        REQUIRE(!update.has_value());
        CHECK(update.error().code == ErrorCode::NotFound);
    }

    auto store = StateStore::Open(file, DatabaseKind::Application);
    REQUIRE(store.has_value());
    const auto recovered = (*store)->RecoverInterruptedOperations();
    REQUIRE(recovered.has_value());
    CHECK(*recovered == 2);

    const auto record = (*store)->FindOperation(running.operationId);
    REQUIRE(record.has_value() && record->has_value());
    CHECK((*record)->state == OperationState::Interrupted);
    REQUIRE((*record)->error.has_value());
    CHECK((*record)->error->code == ErrorCode::Interrupted);
    CHECK((*record)->error->retryable);
    REQUIRE((*record)->progress.has_value());
    CHECK((*record)->progress->completed == 1);
    CHECK((*record)->sequence == 1);

    const std::array interrupted { OperationState::Interrupted };
    const auto listed = (*store)->ListOperations(interrupted);
    REQUIRE(listed.has_value());
    CHECK(listed->size() == 2);

    const auto everything = (*store)->ListOperations({});
    REQUIRE(everything.has_value());
    CHECK(everything->size() == 3);

    const auto again = (*store)->RecoverInterruptedOperations();
    REQUIRE(again.has_value());
    CHECK(*again == 0);
}
