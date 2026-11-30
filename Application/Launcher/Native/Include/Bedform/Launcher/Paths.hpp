// Per-user state locations, kept apart from the system-wide directories that hold installed binaries.
//
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include "Bedform/Launcher/Core.hpp"
#include "Bedform/Launcher/Protocol.hpp"

#include <cstdint>
#include <expected>
#include <filesystem>
#include <optional>
#include <string>
#include <string_view>

namespace bedform::launcher
{
    enum class HostPlatform : std::uint8_t
    {
        Windows,
        MacOs,
        Linux
    };

    HostPlatform CurrentPlatform() noexcept;

    /// Overrides the application state directory; must be absolute.
    inline constexpr std::string_view ApplicationStateVariable = "BEDFORM_LAUNCHER_STATE_DIR";

    /// Overrides the agent state directory; must be absolute.
    inline constexpr std::string_view AgentStateVariable = "BEDFORM_AGENT_STATE_DIR";

    /// The inputs from which a state directory is resolved, captured so resolution is testable.
    struct PathEnvironment
    {
        HostPlatform platform = HostPlatform::Linux;
        std::optional<std::filesystem::path> overrideDirectory;
        std::optional<std::filesystem::path> localAppData;
        std::optional<std::filesystem::path> home;
        std::optional<std::filesystem::path> xdgDataHome;

        /// Directory of the running executable: the installation root that user state must avoid.
        std::optional<std::filesystem::path> executableDirectory;
    };

    PathEnvironment CurrentPathEnvironment(DatabaseKind kind);

    /// Resolves the state directory for `kind`:
    /// Windows `%LOCALAPPDATA%\Bedform\{Launcher,Agent}`,
    /// macOS `~/Library/Application Support/Bedform/{Launcher,Agent}`,
    /// Linux `${XDG_DATA_HOME:-~/.local/share}/bedform/{launcher,agent}`.
    /// Rejects relative directories and directories inside the executable's installation directory.
    std::expected<std::filesystem::path, OperationError> ResolveStateDirectory(
        const PathEnvironment& environment, DatabaseKind kind);

    /// Validates an explicitly chosen state directory against the same rules.
    std::expected<std::filesystem::path, OperationError> ValidateStateDirectory(
        const std::filesystem::path& directory, const std::optional<std::filesystem::path>& executableDirectory);

    std::optional<std::filesystem::path> ExecutableDirectory();

    /// The path in generic form as UTF-8 text. JSON needs this: nlohmann/json writes `std::u8string` as an
    /// array of code units, not as a string.
    std::string PathText(const std::filesystem::path& path);
}
