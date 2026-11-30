// CXX bridge implementation: adapts the native core's string interface to Rust types and forwards core
// events to the Rust sink.
//
// (c) 2026 Gage Sorrell. MIT License.

#include "Bridge.hpp"

#include "bedform-launcher/src/bridge.rs.h"

#include <stdexcept>
#include <string>
#include <string_view>

namespace bedform::launcher::bridge
{
    CoreHandle::CoreHandle(std::unique_ptr<Core> core) noexcept
        : core_(std::move(core))
    {
    }

    rust::String CoreHandle::handle(rust::Str request) const
    {
        return rust::String { core_->Handle(std::string_view { request.data(), request.size() }) };
    }

    void CoreHandle::shutdown() const
    {
        core_->Shutdown();
    }

    rust::String CoreHandle::state_directory() const
    {
        const auto path = core_->StateDirectory().u8string();
        return rust::String { reinterpret_cast<const char*>(path.data()), path.size() };
    }

    std::unique_ptr<CoreHandle> open_core(
        rust::Str database, rust::Str state_directory, std::uint32_t probe_step_delay_ms, rust::Box<EventSink> sink)
    {
        const std::string_view kind { database.data(), database.size() };
        if (kind != "application" && kind != "agent")
        {
            throw std::runtime_error { "invalid_request: unknown database kind" };
        }

        CoreOptions options;
        options.database = kind == "agent" ? DatabaseKind::Agent : DatabaseKind::Application;
        options.stateDirectory = std::filesystem::path { std::u8string {
            reinterpret_cast<const char8_t*>(state_directory.data()), state_directory.size() } };
        options.probeStepDelay = std::chrono::milliseconds { probe_step_delay_ms };

        // std::function needs a copyable target; the Rust box is shared by the copies.
        auto shared = std::make_shared<rust::Box<EventSink>>(std::move(sink));
        options.eventSink = [shared](std::string_view event)
        {
            (*shared)->publish(rust::Str { event.data(), event.size() });
        };

        auto core = Core::Open(std::move(options));
        if (!core)
        {
            throw std::runtime_error { core.error().code + ": " + core.error().message };
        }

        return std::make_unique<CoreHandle>(std::move(*core));
    }
}
