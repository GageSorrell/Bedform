// Public, dependency-free interface of the launcher native core. The desktop host reaches it through
// the CXX bridge and the headless agent links it directly; both exchange protocol JSON text.
//
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include "Bedform/Launcher/Requirements.hpp"

#include <chrono>
#include <cstdint>
#include <expected>
#include <filesystem>
#include <functional>
#include <memory>
#include <string>
#include <string_view>

namespace bedform::launcher
{
    /// Which versioned state database, and therefore which migration set, a core instance owns.
    enum class DatabaseKind : std::uint8_t
    {
        Application,
        Agent
    };

    /// Receives serialized operation events. Called from worker threads, possibly concurrently with
    /// requests, but never concurrently for the same operation.
    using EventSink = std::function<void(std::string_view eventJson)>;

    /// Settings for opening a core.
    struct CoreOptions
    {
        DatabaseKind database = DatabaseKind::Application;

        /// Directory holding user state. Empty selects the platform default for `database`.
        std::filesystem::path stateDirectory;

        EventSink eventSink;

        /// Delay between diagnostic probe steps; tests shorten it.
        std::chrono::milliseconds probeStepDelay { 40 };
    };

    /// Failure to open a core: an error code from the protocol and a readable message.
    struct OpenError
    {
        std::string code;
        std::string message;
    };

    /// The launcher core: validates protocol requests, answers queries, runs tasks on worker threads and
    /// persists operation state. All member functions are thread-safe.
    class Core
    {
    public:
        static std::expected<std::unique_ptr<Core>, OpenError> Open(CoreOptions options);

        Core(const Core&) = delete;
        Core& operator=(const Core&) = delete;
        virtual ~Core() = default;

        /// Handles one request message and returns its response message. Never throws.
        virtual std::string Handle(std::string_view requestJson) = 0;

        /// Cancels running tasks, waits for their workers and stops emitting events. Idempotent.
        virtual void Shutdown() = 0;

        virtual const std::filesystem::path& StateDirectory() const noexcept = 0;

        /// Number of operations found queued or running when the database was opened and marked
        /// interrupted.
        virtual std::int64_t RecoveredOperations() const noexcept = 0;

    protected:
        Core() = default;
    };

    /// The launcher release version, read from the workspace `package.json` at configure time.
    std::string_view CoreVersion() noexcept;

    /// The compiler that built the core, for diagnostics.
    std::string_view CompilerDescription() noexcept;
}
