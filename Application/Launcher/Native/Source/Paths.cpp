// State directory resolution and validation.
//
// (c) 2026 Gage Sorrell. MIT License.

#include "Bedform/Launcher/Paths.hpp"

#include <algorithm>
#include <cwctype>
#include <system_error>

#if defined(_WIN32)
#    ifndef NOMINMAX
#        define NOMINMAX
#    endif
#    ifndef WIN32_LEAN_AND_MEAN
#        define WIN32_LEAN_AND_MEAN
#    endif
#    include <windows.h>
#elif defined(__APPLE__)
#    include <cstdlib>
#    include <mach-o/dyld.h>
#else
#    include <cstdlib>
#endif

namespace bedform::launcher
{
    namespace
    {
        std::optional<std::filesystem::path> ReadVariable(std::string_view name)
        {
#if defined(_WIN32)
            const std::wstring wide { name.begin(), name.end() };
            const DWORD length = GetEnvironmentVariableW(wide.c_str(), nullptr, 0);
            if (length <= 1)
            {
                return std::nullopt;
            }

            std::wstring value(length, L'\0');
            const DWORD written = GetEnvironmentVariableW(wide.c_str(), value.data(), length);
            value.resize(written);
            return value.empty() ? std::nullopt : std::optional { std::filesystem::path { value } };
#else
            const std::string key { name };
            const char* value = std::getenv(key.c_str());
            return value == nullptr || *value == '\0' ? std::nullopt
                                                      : std::optional { std::filesystem::path { value } };
#endif
        }

        std::filesystem::path Normalize(const std::filesystem::path& path)
        {
            std::error_code error;
            auto normalized = std::filesystem::weakly_canonical(path, error);
            return (error ? path : normalized).lexically_normal();
        }

        bool IsWithin(const std::filesystem::path& child, const std::filesystem::path& parent, bool ignoreCase)
        {
            auto fold = [ignoreCase](const std::filesystem::path& path)
            {
                auto text = Normalize(path).generic_wstring();
                while (text.size() > 1 && text.back() == L'/')
                {
                    text.pop_back();
                }

                if (ignoreCase)
                {
                    std::ranges::transform(text, text.begin(), [](wchar_t character)
                    {
                        return static_cast<wchar_t>(std::towlower(static_cast<std::wint_t>(character)));
                    });
                }

                return text;
            };

            const auto childText = fold(child);
            const auto parentText = fold(parent);
            return childText == parentText
                || (childText.starts_with(parentText)
                    && (parentText.ends_with(L'/') || childText[parentText.size()] == L'/'));
        }

        OperationError InvalidDirectory(std::string message, const std::filesystem::path& directory)
        {
            return MakeError(
                ErrorCode::InvalidRequest, std::move(message), Json { { "path", PathText(directory) } });
        }
    }

    std::string PathText(const std::filesystem::path& path)
    {
        const auto text = path.generic_u8string();
        return std::string { reinterpret_cast<const char*>(text.data()), text.size() };
    }

    HostPlatform CurrentPlatform() noexcept
    {
#if defined(_WIN32)
        return HostPlatform::Windows;
#elif defined(__APPLE__)
        return HostPlatform::MacOs;
#else
        return HostPlatform::Linux;
#endif
    }

    std::optional<std::filesystem::path> ExecutableDirectory()
    {
#if defined(_WIN32)
        std::wstring buffer(MAX_PATH, L'\0');
        for (;;)
        {
            const DWORD length = GetModuleFileNameW(nullptr, buffer.data(), static_cast<DWORD>(buffer.size()));
            if (length == 0)
            {
                return std::nullopt;
            }

            if (length < buffer.size())
            {
                buffer.resize(length);
                return std::filesystem::path { buffer }.parent_path();
            }

            buffer.resize(buffer.size() * 2);
        }
#elif defined(__APPLE__)
        std::uint32_t size = 0;
        _NSGetExecutablePath(nullptr, &size);
        std::string buffer(size, '\0');
        if (_NSGetExecutablePath(buffer.data(), &size) != 0)
        {
            return std::nullopt;
        }

        buffer.resize(std::char_traits<char>::length(buffer.c_str()));
        return Normalize(buffer).parent_path();
#else
        std::error_code error;
        const auto executable = std::filesystem::read_symlink("/proc/self/exe", error);
        return error ? std::nullopt : std::optional { executable.parent_path() };
#endif
    }

    PathEnvironment CurrentPathEnvironment(DatabaseKind kind)
    {
        return PathEnvironment {
            CurrentPlatform(),
            ReadVariable(kind == DatabaseKind::Application ? ApplicationStateVariable : AgentStateVariable),
            ReadVariable("LOCALAPPDATA"),
            ReadVariable(CurrentPlatform() == HostPlatform::Windows ? "USERPROFILE" : "HOME"),
            ReadVariable("XDG_DATA_HOME"),
            ExecutableDirectory()
        };
    }

    std::expected<std::filesystem::path, OperationError> ValidateStateDirectory(
        const std::filesystem::path& directory, const std::optional<std::filesystem::path>& executableDirectory)
    {
        if (directory.empty() || !directory.is_absolute())
        {
            return std::unexpected { InvalidDirectory("The state directory must be an absolute path.", directory) };
        }

        const bool ignoreCase = CurrentPlatform() != HostPlatform::Linux;
        if (executableDirectory && !executableDirectory->empty() && IsWithin(directory, *executableDirectory, ignoreCase))
        {
            return std::unexpected { InvalidDirectory(
                "User state must not be stored in the application's installation directory.", directory) };
        }

        return directory.lexically_normal();
    }

    std::expected<std::filesystem::path, OperationError> ResolveStateDirectory(
        const PathEnvironment& environment, DatabaseKind kind)
    {
        if (environment.overrideDirectory)
        {
            return ValidateStateDirectory(*environment.overrideDirectory, environment.executableDirectory);
        }

        const bool application = kind == DatabaseKind::Application;
        std::optional<std::filesystem::path> directory;
        switch (environment.platform)
        {
            case HostPlatform::Windows:
                if (environment.localAppData)
                {
                    directory = *environment.localAppData / "Bedform" / (application ? "Launcher" : "Agent");
                }

                break;

            case HostPlatform::MacOs:
                if (environment.home)
                {
                    directory = *environment.home / "Library" / "Application Support" / "Bedform"
                        / (application ? "Launcher" : "Agent");
                }

                break;

            case HostPlatform::Linux:
                if (environment.xdgDataHome && environment.xdgDataHome->is_absolute())
                {
                    directory = *environment.xdgDataHome / "bedform" / (application ? "launcher" : "agent");
                }
                else if (environment.home)
                {
                    directory = *environment.home / ".local" / "share" / "bedform"
                        / (application ? "launcher" : "agent");
                }

                break;
        }

        if (!directory)
        {
            return std::unexpected { MakeError(
                ErrorCode::InvalidRequest,
                "Cannot determine the per-user state directory; set "
                    + std::string { application ? ApplicationStateVariable : AgentStateVariable } + ".") };
        }

        return ValidateStateDirectory(*directory, environment.executableDirectory);
    }
}
