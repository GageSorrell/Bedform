// Operation dispatcher: request validation, queries, worker-thread tasks with persisted progress and
// event publication.
//
// (c) 2026 Gage Sorrell. MIT License.

#include "Bedform/Launcher/Core.hpp"

#include "Bedform/Launcher/Paths.hpp"
#include "Bedform/Launcher/Protocol.hpp"
#include "Bedform/Launcher/StateStore.hpp"

#include <atomic>
#include <condition_variable>
#include <exception>
#include <mutex>
#include <thread>
#include <utility>
#include <vector>

#ifndef BEDFORM_LAUNCHER_VERSION
#    error "BEDFORM_LAUNCHER_VERSION must be defined by the build from package.json."
#endif

namespace bedform::launcher
{
    namespace
    {
        constexpr std::string_view PlatformName() noexcept
        {
            switch (CurrentPlatform())
            {
                case HostPlatform::Windows:
                    return "windows";
                case HostPlatform::MacOs:
                    return "macos";
                case HostPlatform::Linux:
                    return "linux";
            }

            return "unknown";
        }

        class CoreImpl final : public Core
        {
        public:
            CoreImpl(
                CoreOptions options,
                std::filesystem::path stateDirectory,
                std::unique_ptr<StateStore> store,
                std::int64_t recovered)
                : options_(std::move(options)),
                  stateDirectory_(std::move(stateDirectory)),
                  store_(std::move(store)),
                  recovered_(recovered)
            {
            }

            ~CoreImpl() override
            {
                Shutdown();
            }

            std::string Handle(std::string_view requestJson) override
            {
                try
                {
                    return EncodeResponse(Dispatch(requestJson)).dump();
                }
                catch (const std::exception& exception)
                {
                    return EncodeResponse(FailureResponse(
                        std::nullopt, MakeError(ErrorCode::Internal, std::string { "Internal error: " } + exception.what())))
                        .dump();
                }
            }

            void Shutdown() override
            {
                {
                    std::scoped_lock lock { workersMutex_ };
                    stopping_ = true;
                }

                stopSignal_.notify_all();
                std::vector<Worker> workers;
                {
                    std::scoped_lock lock { workersMutex_ };
                    workers.swap(workers_);
                }

                for (Worker& worker : workers)
                {
                    if (worker.thread.joinable())
                    {
                        worker.thread.join();
                    }
                }

                sinkOpen_ = false;
            }

            const std::filesystem::path& StateDirectory() const noexcept override
            {
                return stateDirectory_;
            }

            std::int64_t RecoveredOperations() const noexcept override
            {
                return recovered_;
            }

        private:
            struct Worker
            {
                std::thread thread;
                std::shared_ptr<std::atomic<bool>> finished;
            };

            Response Dispatch(std::string_view text)
            {
                const Json message = Json::parse(text, nullptr, false);
                std::optional<std::string> name;
                if (message.is_object())
                {
                    const auto operation = message.find("operation");
                    if (operation != message.end() && operation->is_string()
                        && FindOperation(operation->get_ref<const std::string&>()))
                    {
                        name = operation->get<std::string>();
                    }
                }

                auto request = message.is_discarded()
                    ? std::expected<Request, OperationError> {
                        std::unexpect, MakeError(ErrorCode::InvalidRequest, "The request is not valid JSON.") }
                    : DecodeRequest(message);
                if (!request)
                {
                    return FailureResponse(name, request.error());
                }

                const std::string_view id = request->operation.id;
                if (!request->operation.available)
                {
                    return FailureResponse(
                        name,
                        MakeError(
                            ErrorCode::Unsupported,
                            std::string { id } + " is not available in this build.",
                            Json { { "operation", id } }));
                }

                auto result = Run(*request);
                if (!result)
                {
                    return FailureResponse(name, std::move(result.error()));
                }

                return std::move(*result);
            }

            std::expected<Response, OperationError> Run(const Request& request)
            {
                const std::string_view id = request.operation.id;
                const Json& input = request.input;
                switch (request.operation.name)
                {
                    case OperationName::CoreDescribe:
                        return QueryResponse(id, Json {
                            { "protocol", ProtocolVersion },
                            { "coreVersion", CoreVersion() },
                            { "compiler", CompilerDescription() },
                            { "platform", PlatformName() },
                            { "database", ToString(store_->Kind()) },
                            { "stateSchemaVersion", store_->SchemaVersion() },
                            { "stateDirectory", PathText(stateDirectory_) },
                            { "recoveredOperations", recovered_ }
                        });

                    case OperationName::OperationsList:
                    {
                        std::vector<OperationState> states;
                        for (const Json& state : input.value("states", Json::array()))
                        {
                            states.push_back(*ParseOperationState(state.get_ref<const std::string&>()));
                        }

                        auto records = store_->ListOperations(states);
                        if (!records)
                        {
                            return std::unexpected { records.error() };
                        }

                        Json operations = Json::array();
                        for (const OperationRecord& record : *records)
                        {
                            operations.push_back(EncodeOperationRecord(record));
                        }

                        return QueryResponse(id, Json { { "operations", std::move(operations) } });
                    }

                    case OperationName::OperationsGet:
                    {
                        const auto& operationId = input.at("operationId").get_ref<const std::string&>();
                        auto record = store_->FindOperation(operationId);
                        if (!record)
                        {
                            return std::unexpected { record.error() };
                        }

                        if (!*record)
                        {
                            return std::unexpected { MakeError(
                                ErrorCode::NotFound, "Unknown operation.", Json { { "operationId", operationId } }) };
                        }

                        return QueryResponse(id, EncodeOperationRecord(**record));
                    }

                    case OperationName::ProfilesList:
                    {
                        auto rows = store_->ListClientProfiles();
                        if (!rows)
                        {
                            return std::unexpected { rows.error() };
                        }

                        Json profiles = Json::array();
                        for (const ClientProfileRow& row : *rows)
                        {
                            profiles.push_back(Json {
                                { "profileId", row.profileId },
                                { "name", row.name },
                                { "kind", row.kind },
                                { "platform", row.platform },
                                { "contentRoot", row.contentRoot }
                            });
                        }

                        return QueryResponse(id, Json { { "profiles", std::move(profiles) } });
                    }

                    case OperationName::WorldsList:
                    {
                        const auto& profileId = input.at("profileId").get_ref<const std::string&>();
                        auto known = store_->HasClientProfile(profileId);
                        if (!known)
                        {
                            return std::unexpected { known.error() };
                        }

                        if (!*known)
                        {
                            return std::unexpected { MakeError(
                                ErrorCode::NotFound, "Unknown client profile.", Json { { "profileId", profileId } }) };
                        }

                        return QueryResponse(id, Json { { "worlds", Json::array() } });
                    }

                    case OperationName::ServersList:
                    {
                        auto rows = store_->ListServers();
                        if (!rows)
                        {
                            return std::unexpected { rows.error() };
                        }

                        Json servers = Json::array();
                        for (const ServerRow& row : *rows)
                        {
                            servers.push_back(Json {
                                { "serverId", row.serverId },
                                { "name", row.name },
                                { "location", row.location },
                                { "state", row.state }
                            });
                        }

                        return QueryResponse(id, Json { { "servers", std::move(servers) } });
                    }

                    case OperationName::DiagnosticsProbe:
                        return StartTask(request, [this](OperationRecord& record) { return Probe(record); });

                    default:
                        return std::unexpected { MakeError(
                            ErrorCode::Unsupported,
                            std::string { id } + " is not available in this build.",
                            Json { { "operation", id } }) };
                }
            }

            using TaskBody = std::function<std::expected<Json, OperationError>(OperationRecord&)>;

            std::expected<Response, OperationError> StartTask(const Request& request, TaskBody body)
            {
                OperationRecord record;
                record.operationId = NewOperationId();
                record.operation = std::string { request.operation.id };
                record.state = OperationState::Queued;
                record.input = request.input;

                std::scoped_lock lock { workersMutex_ };
                if (stopping_)
                {
                    return std::unexpected { MakeError(ErrorCode::Cancelled, "The core is shutting down.") };
                }

                if (auto inserted = store_->InsertOperation(record); !inserted)
                {
                    return std::unexpected { inserted.error() };
                }

                std::erase_if(workers_, [](Worker& worker)
                {
                    if (!worker.finished->load())
                    {
                        return false;
                    }

                    worker.thread.join();
                    return true;
                });

                auto finished = std::make_shared<std::atomic<bool>>(false);
                const std::string operationId = record.operationId;
                workers_.push_back(Worker {
                    std::thread { [this, record = std::move(record), body = std::move(body), finished]() mutable
                    {
                        Execute(record, body);
                        finished->store(true);
                    } },
                    finished
                });
                return AcceptedResponse(request.operation.id, operationId);
            }

            void Execute(OperationRecord& record, const TaskBody& body)
            {
                record.state = OperationState::Running;
                record.sequence = 0;
                if (!Persist(record))
                {
                    return;
                }

                Emit(Event { record.operationId, record.operation, record.sequence, EventType::Started, {}, {}, {} });

                std::expected<Json, OperationError> outcome = std::unexpected {
                    MakeError(ErrorCode::Internal, "The task did not run.") };
                try
                {
                    outcome = body(record);
                }
                catch (const std::exception& exception)
                {
                    outcome = std::unexpected {
                        MakeError(ErrorCode::Internal, std::string { "Internal error: " } + exception.what()) };
                }

                ++record.sequence;
                if (outcome)
                {
                    record.state = OperationState::Completed;
                    record.result = *outcome;
                    record.error.reset();
                }
                else
                {
                    record.state = outcome.error().code == ErrorCode::Cancelled
                        ? OperationState::Interrupted
                        : OperationState::Failed;
                    record.error = outcome.error();
                }

                static_cast<void>(Persist(record));
                Emit(Event {
                    record.operationId,
                    record.operation,
                    record.sequence,
                    outcome ? EventType::Completed : EventType::Failed,
                    std::nullopt,
                    record.result,
                    record.error
                });
            }

            /// Persists `record`; on failure publishes a storage failure and returns false.
            bool Persist(OperationRecord& record)
            {
                auto updated = store_->UpdateOperation(record);
                if (updated)
                {
                    return true;
                }

                Emit(Event {
                    record.operationId, record.operation, record.sequence + 1, EventType::Failed, {}, {}, updated.error() });
                return false;
            }

            /// Waits for `delay` unless shutdown begins; returns false when the core is stopping.
            bool Pause(std::chrono::milliseconds delay)
            {
                std::unique_lock lock { workersMutex_ };
                return !stopSignal_.wait_for(lock, delay, [this] { return stopping_; });
            }

            std::expected<Json, OperationError> Probe(OperationRecord& record)
            {
                const auto steps = record.input.at("steps").get<std::uint64_t>();
                for (std::uint64_t step = 1; step <= steps; ++step)
                {
                    if (!Pause(options_.probeStepDelay))
                    {
                        return std::unexpected { MakeError(
                            ErrorCode::Cancelled, "The operation was cancelled because the core shut down.") };
                    }

                    ++record.sequence;
                    record.progress = Progress {
                        step, steps, "Step " + std::to_string(step) + " of " + std::to_string(steps) };
                    if (auto updated = store_->UpdateOperation(record); !updated)
                    {
                        return std::unexpected { updated.error() };
                    }

                    Emit(Event {
                        record.operationId, record.operation, record.sequence, EventType::Progress, record.progress, {}, {} });
                }

                return Json { { "steps", steps }, { "stateSchemaVersion", store_->SchemaVersion() } };
            }

            void Emit(const Event& event)
            {
                if (!sinkOpen_ || !options_.eventSink)
                {
                    return;
                }

                try
                {
                    options_.eventSink(EncodeEvent(event).dump());
                }
                catch (...)
                {
                    /* A failing subscriber must not take down the worker; state is already persisted. */
                }
            }

            CoreOptions options_;
            std::filesystem::path stateDirectory_;
            std::unique_ptr<StateStore> store_;
            std::int64_t recovered_;

            std::mutex workersMutex_;
            std::condition_variable stopSignal_;
            std::vector<Worker> workers_;
            bool stopping_ = false;
            std::atomic<bool> sinkOpen_ { true };
        };
    }

    std::expected<std::unique_ptr<Core>, OpenError> Core::Open(CoreOptions options)
    {
        auto toOpenError = [](const OperationError& error)
        {
            return OpenError { std::string { ToString(error.code) }, error.message };
        };

        const DatabaseKind kind = options.database;
        auto directory = options.stateDirectory.empty()
            ? ResolveStateDirectory(CurrentPathEnvironment(kind), kind)
            : ValidateStateDirectory(options.stateDirectory, ExecutableDirectory());
        if (!directory)
        {
            return std::unexpected { toOpenError(directory.error()) };
        }

        auto store = StateStore::Open(*directory / DatabaseFileName(kind), kind);
        if (!store)
        {
            return std::unexpected { toOpenError(store.error()) };
        }

        auto recovered = (*store)->RecoverInterruptedOperations();
        if (!recovered)
        {
            return std::unexpected { toOpenError(recovered.error()) };
        }

        return std::make_unique<CoreImpl>(std::move(options), std::move(*directory), std::move(*store), *recovered);
    }

    std::string_view CoreVersion() noexcept
    {
        return BEDFORM_LAUNCHER_VERSION;
    }

    std::string_view CompilerDescription() noexcept
    {
#if defined(__clang__)
        return "Clang " __clang_version__;
#elif defined(_MSC_VER)
#    define BEDFORM_STRINGIFY_INNER(value) #value
#    define BEDFORM_STRINGIFY(value) BEDFORM_STRINGIFY_INNER(value)
        return "MSVC " BEDFORM_STRINGIFY(_MSC_FULL_VER);
#elif defined(__GNUC__)
        return "GCC " __VERSION__;
#else
        return "unknown";
#endif
    }
}
