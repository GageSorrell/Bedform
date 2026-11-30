// Core dispatcher tests: queries, structured failures, task lifecycle events, concurrency, shutdown
// cancellation and recovery of operations left unfinished by a previous process.
//
// (c) 2026 Gage Sorrell. MIT License.

#include "Harness.hpp"

#include "Bedform/Launcher/Core.hpp"
#include "Bedform/Launcher/Paths.hpp"
#include "Bedform/Launcher/Protocol.hpp"
#include "Bedform/Launcher/StateStore.hpp"

#include <array>
#include <chrono>
#include <set>
#include <condition_variable>
#include <map>
#include <mutex>
#include <thread>

using namespace bedform::launcher;
using bedform::test::TemporaryDirectory;

namespace
{
    /// Collects events by operation and lets a test wait for an operation to finish.
    class EventLog
    {
    public:
        EventSink Sink()
        {
            return [this](std::string_view text)
            {
                std::scoped_lock lock { mutex_ };
                const Json message = Json::parse(text);
                events_[message.at("operationId").get<std::string>()].push_back(message);
                changed_.notify_all();
            };
        }

        std::vector<Json> WaitForEnd(const std::string& operationId, std::chrono::seconds timeout = std::chrono::seconds { 20 })
        {
            std::unique_lock lock { mutex_ };
            changed_.wait_for(lock, timeout, [&]
            {
                const auto found = events_.find(operationId);
                if (found == events_.end() || found->second.empty())
                {
                    return false;
                }

                const auto type = found->second.back().at("type").get<std::string>();
                return type == "completed" || type == "failed";
            });
            return events_[operationId];
        }

    private:
        std::mutex mutex_;
        std::condition_variable changed_;
        std::map<std::string, std::vector<Json>> events_;
    };

    Json Send(Core& core, std::string_view operation, Json input = Json::object())
    {
        const Json message { { "protocol", ProtocolVersion }, { "operation", operation }, { "input", std::move(input) } };
        return Json::parse(core.Handle(message.dump()));
    }

    std::unique_ptr<Core> OpenCore(
        const std::filesystem::path& directory, EventLog& log, std::chrono::milliseconds delay = std::chrono::milliseconds { 5 })
    {
        CoreOptions options;
        options.database = DatabaseKind::Application;
        options.stateDirectory = directory;
        options.eventSink = log.Sink();
        options.probeStepDelay = delay;
        auto core = Core::Open(std::move(options));
        if (!core)
        {
            std::cerr << "    open failed: " << core.error().code << ": " << core.error().message << '\n';
            return nullptr;
        }

        return std::move(*core);
    }
}

BEDFORM_TEST("core: describe reports the protocol, version and migrated state")
{
    TemporaryDirectory directory;
    EventLog log;
    auto core = OpenCore(directory.Path(), log);
    REQUIRE(core != nullptr);

    const Json response = Send(*core, "core.describe");
    REQUIRE(DecodeResponse(response).has_value());
    REQUIRE(response.at("ok") == true);
    const Json& result = response.at("result");
    CHECK(result.at("protocol") == ProtocolVersion);
    CHECK(result.at("coreVersion") == std::string { CoreVersion() });
    CHECK(result.at("database") == "application");
    CHECK(result.at("stateSchemaVersion") == 2);
    CHECK(result.at("recoveredOperations") == 0);
    REQUIRE(result.at("stateDirectory").is_string());
    CHECK(result.at("stateDirectory").get<std::string>() == PathText(core->StateDirectory()));
    CHECK(std::filesystem::exists(directory.Path() / "launcher.sqlite3"));
}

BEDFORM_TEST("core: queries return typed, empty collections from a fresh state database")
{
    TemporaryDirectory directory;
    EventLog log;
    auto core = OpenCore(directory.Path(), log);
    REQUIRE(core != nullptr);

    CHECK(Send(*core, "profiles.list").at("result") == Json { { "profiles", Json::array() } });
    CHECK(Send(*core, "servers.list").at("result") == Json { { "servers", Json::array() } });
    CHECK(Send(*core, "operations.list").at("result") == Json { { "operations", Json::array() } });

    const Json missingProfile = Send(*core, "worlds.list", Json { { "profileId", "absent" } });
    CHECK(missingProfile.at("ok") == false);
    CHECK(missingProfile.at("error").at("code") == "not_found");

    const Json missingOperation = Send(
        *core, "operations.get", Json { { "operationId", "op_0123456789abcdef0123456789abcdef" } });
    CHECK(missingOperation.at("error").at("code") == "not_found");
}

BEDFORM_TEST("core: invalid and unavailable requests fail with structured errors")
{
    TemporaryDirectory directory;
    EventLog log;
    auto core = OpenCore(directory.Path(), log);
    REQUIRE(core != nullptr);

    const Json garbage = Json::parse(core->Handle("{not json"));
    REQUIRE(DecodeResponse(garbage).has_value());
    CHECK(garbage.at("error").at("code") == "invalid_request");
    CHECK(garbage.at("operation").is_null());

    const Json mismatch = Json::parse(core->Handle(R"({"protocol":7,"operation":"core.describe","input":{}})"));
    CHECK(mismatch.at("error").at("code") == "protocol_mismatch");
    CHECK(mismatch.at("operation") == "core.describe");

    const Json unsupported = Send(*core, "registry.search", Json { { "text", "canvas" }, { "from", 0 }, { "size", 5 } });
    REQUIRE(DecodeResponse(unsupported).has_value());
    CHECK(unsupported.at("error").at("code") == "unsupported");
    CHECK(unsupported.at("error").at("details").at("operation") == "registry.search");
    CHECK(unsupported.at("operation") == "registry.search");
}

BEDFORM_TEST("core: a task returns an operation ID, publishes ordered events and persists its result")
{
    TemporaryDirectory directory;
    EventLog log;
    auto core = OpenCore(directory.Path(), log);
    REQUIRE(core != nullptr);

    const Json accepted = Send(*core, "diagnostics.probe", Json { { "steps", 3 } });
    REQUIRE(DecodeResponse(accepted).has_value());
    REQUIRE(accepted.contains("operationId"));
    const auto operationId = accepted.at("operationId").get<std::string>();

    const auto events = log.WaitForEnd(operationId);
    REQUIRE(events.size() == 5);
    const std::array<std::string_view, 5> types { "started", "progress", "progress", "progress", "completed" };
    for (std::size_t index = 0; index < events.size(); ++index)
    {
        CHECK(DecodeEvent(events[index]).has_value());
        CHECK(events[index].at("sequence") == static_cast<std::uint64_t>(index));
        CHECK(events[index].at("type").get<std::string>() == types[index]);
        CHECK(events[index].at("operation") == "diagnostics.probe");
    }

    CHECK(events[2].at("progress").at("completed") == 2);
    CHECK(events[4].at("result") == Json { { "steps", 3 }, { "stateSchemaVersion", 2 } });

    const Json record = Send(*core, "operations.get", Json { { "operationId", operationId } });
    REQUIRE(record.at("ok") == true);
    CHECK(record.at("result").at("state") == "completed");
    CHECK(record.at("result").at("sequence") == 4);
    CHECK(record.at("result").at("result").at("steps") == 3);
}

BEDFORM_TEST("core: concurrent requests run independent tasks")
{
    TemporaryDirectory directory;
    EventLog log;
    auto core = OpenCore(directory.Path(), log);
    REQUIRE(core != nullptr);

    std::vector<std::string> ids(8);
    std::vector<std::thread> threads;
    for (std::size_t index = 0; index < ids.size(); ++index)
    {
        threads.emplace_back([&, index]
        {
            const Json accepted = Send(*core, "diagnostics.probe", Json { { "steps", 2 } });
            ids[index] = accepted.value("operationId", "");
            static_cast<void>(Send(*core, "core.describe"));
        });
    }

    for (auto& thread : threads)
    {
        thread.join();
    }

    std::set<std::string> unique { ids.begin(), ids.end() };
    CHECK(unique.size() == ids.size());
    for (const auto& id : ids)
    {
        REQUIRE(IsOperationId(id));
        const auto events = log.WaitForEnd(id);
        REQUIRE(!events.empty());
        CHECK(events.back().at("type") == "completed");
    }

    const Json listed = Send(*core, "operations.list", Json { { "states", Json::array({ "completed" }) } });
    CHECK(listed.at("result").at("operations").size() == ids.size());
}

BEDFORM_TEST("core: shutdown cancels running tasks and records them as interrupted")
{
    TemporaryDirectory directory;
    std::string operationId;
    {
        EventLog log;
        auto core = OpenCore(directory.Path(), log, std::chrono::milliseconds { 250 });
        REQUIRE(core != nullptr);
        operationId = Send(*core, "diagnostics.probe", Json { { "steps", 16 } }).at("operationId").get<std::string>();
        std::this_thread::sleep_for(std::chrono::milliseconds { 50 });
        core->Shutdown();

        const auto events = log.WaitForEnd(operationId, std::chrono::seconds { 1 });
        REQUIRE(!events.empty());
        CHECK(events.back().at("type") == "failed");
        CHECK(events.back().at("error").at("code") == "cancelled");
        CHECK(events.back().at("error").at("retryable") == true);

        const Json after = Send(*core, "diagnostics.probe", Json { { "steps", 1 } });
        CHECK(after.at("error").at("code") == "cancelled");
    }

    EventLog log;
    auto reopened = OpenCore(directory.Path(), log);
    REQUIRE(reopened != nullptr);
    CHECK(reopened->RecoveredOperations() == 0);
    const Json record = Send(*reopened, "operations.get", Json { { "operationId", operationId } });
    CHECK(record.at("result").at("state") == "interrupted");
    CHECK(record.at("result").at("error").at("code") == "cancelled");
}

BEDFORM_TEST("core: operations left running by a previous process are recovered on open")
{
    TemporaryDirectory directory;
    OperationRecord orphan;
    orphan.operationId = NewOperationId();
    orphan.operation = "diagnostics.probe";
    orphan.state = OperationState::Running;
    orphan.input = Json { { "steps", 4 } };
    orphan.progress = Progress { 2, 4, "Step 2 of 4" };
    orphan.sequence = 2;
    {
        auto store = StateStore::Open(directory.Path() / "launcher.sqlite3", DatabaseKind::Application);
        REQUIRE(store.has_value());
        REQUIRE((*store)->InsertOperation(orphan).has_value());
    }

    EventLog log;
    auto core = OpenCore(directory.Path(), log);
    REQUIRE(core != nullptr);
    CHECK(core->RecoveredOperations() == 1);
    CHECK(Send(*core, "core.describe").at("result").at("recoveredOperations") == 1);

    const Json listed = Send(*core, "operations.list", Json { { "states", Json::array({ "interrupted" }) } });
    REQUIRE(listed.at("result").at("operations").size() == 1);
    const Json& record = listed.at("result").at("operations").at(0);
    CHECK(record.at("operationId") == orphan.operationId);
    CHECK(record.at("error").at("code") == "interrupted");
    CHECK(record.at("progress").at("completed") == 2);
    CHECK(record.at("sequence") == 2);
}

BEDFORM_TEST("core: state directories inside the installation directory are refused")
{
    const auto executable = ExecutableDirectory();
    REQUIRE(executable.has_value());
    CoreOptions options;
    options.stateDirectory = *executable / "state";
    const auto core = Core::Open(std::move(options));
    REQUIRE(!core.has_value());
    CHECK(core.error().code == "invalid_request");
}
