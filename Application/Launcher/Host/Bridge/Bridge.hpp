// C++ side of the CXX bridge between the Tauri host and the launcher native core. Requests and events
// cross as protocol JSON text so that the contract has one wire form in every layer.
//
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include "Bedform/Launcher/Core.hpp"
#include "rust/cxx.h"

#include <cstdint>
#include <memory>

namespace bedform::launcher::bridge
{
    /// Rust-owned event subscriber; defined by the generated bridge header.
    struct EventSink;

    /// Owns one native core. Thread-safe: every method may be called from any thread.
    class CoreHandle
    {
    public:
        explicit CoreHandle(std::unique_ptr<Core> core) noexcept;

        rust::String handle(rust::Str request) const;
        void shutdown() const;
        rust::String state_directory() const;

    private:
        std::unique_ptr<Core> core_;
    };

    /// Opens the application or agent core. Throws `std::runtime_error` ("code: message") on failure,
    /// which CXX surfaces to Rust as an `Err`.
    std::unique_ptr<CoreHandle> open_core(
        rust::Str database, rust::Str state_directory, std::uint32_t probe_step_delay_ms, rust::Box<EventSink> sink);
}
