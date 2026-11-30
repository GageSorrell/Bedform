// State-location tests: per-platform defaults, overrides and separation from installation directories.
//
// (c) 2026 Gage Sorrell. MIT License.

#include "Harness.hpp"

#include "Bedform/Launcher/Paths.hpp"

using namespace bedform::launcher;
using bedform::test::TemporaryDirectory;

namespace
{
    std::filesystem::path Absolute(std::string_view tail)
    {
        return std::filesystem::temp_directory_path() / std::filesystem::path { tail };
    }
}

BEDFORM_TEST("paths: per-platform defaults separate application and agent state")
{
    PathEnvironment windows;
    windows.platform = HostPlatform::Windows;
    windows.localAppData = Absolute("LocalAppData");
    CHECK(ResolveStateDirectory(windows, DatabaseKind::Application).value()
        == Absolute("LocalAppData") / "Bedform" / "Launcher");
    CHECK(ResolveStateDirectory(windows, DatabaseKind::Agent).value()
        == Absolute("LocalAppData") / "Bedform" / "Agent");

    PathEnvironment mac;
    mac.platform = HostPlatform::MacOs;
    mac.home = Absolute("home");
    CHECK(ResolveStateDirectory(mac, DatabaseKind::Application).value()
        == Absolute("home") / "Library" / "Application Support" / "Bedform" / "Launcher");

    PathEnvironment linuxEnvironment;
    linuxEnvironment.platform = HostPlatform::Linux;
    linuxEnvironment.home = Absolute("home");
    CHECK(ResolveStateDirectory(linuxEnvironment, DatabaseKind::Agent).value()
        == Absolute("home") / ".local" / "share" / "bedform" / "agent");
    linuxEnvironment.xdgDataHome = Absolute("data");
    CHECK(ResolveStateDirectory(linuxEnvironment, DatabaseKind::Application).value()
        == Absolute("data") / "bedform" / "launcher");
    linuxEnvironment.xdgDataHome = std::filesystem::path { "relative" };
    CHECK(ResolveStateDirectory(linuxEnvironment, DatabaseKind::Application).value()
        == Absolute("home") / ".local" / "share" / "bedform" / "launcher");
}

BEDFORM_TEST("paths: overrides must be absolute and outside the installation directory")
{
    PathEnvironment environment;
    environment.platform = CurrentPlatform();
    environment.home = Absolute("home");
    environment.localAppData = Absolute("LocalAppData");
    environment.executableDirectory = Absolute("Program/Bedform");

    environment.overrideDirectory = Absolute("state");
    CHECK(ResolveStateDirectory(environment, DatabaseKind::Application).value() == Absolute("state"));

    environment.overrideDirectory = std::filesystem::path { "relative/state" };
    const auto relative = ResolveStateDirectory(environment, DatabaseKind::Application);
    REQUIRE(!relative.has_value());
    CHECK(relative.error().code == ErrorCode::InvalidRequest);

    environment.overrideDirectory = Absolute("Program/Bedform/state");
    CHECK(!ResolveStateDirectory(environment, DatabaseKind::Application).has_value());

    environment.overrideDirectory = Absolute("Program/Bedform");
    CHECK(!ResolveStateDirectory(environment, DatabaseKind::Application).has_value());

    environment.overrideDirectory = Absolute("Program/Bedform-state");
    CHECK(ResolveStateDirectory(environment, DatabaseKind::Application).has_value());

    environment.overrideDirectory = Absolute("Program/Bedform/../Bedform/state");
    CHECK(!ResolveStateDirectory(environment, DatabaseKind::Application).has_value());
}

BEDFORM_TEST("paths: missing environment is reported instead of guessed")
{
    PathEnvironment environment;
    environment.platform = HostPlatform::Windows;
    const auto resolved = ResolveStateDirectory(environment, DatabaseKind::Application);
    REQUIRE(!resolved.has_value());
    CHECK(resolved.error().message.contains(ApplicationStateVariable));
}

BEDFORM_TEST("paths: the running executable directory is discoverable")
{
    const auto directory = ExecutableDirectory();
    REQUIRE(directory.has_value());
    CHECK(std::filesystem::is_directory(*directory));
}

BEDFORM_TEST("paths: path text is generic UTF-8 that JSON writes as a string")
{
    const std::filesystem::path path { std::u8string { u8"state/Grün/状態" } };
    const std::string expected = "state/Gr\xC3\xBCn/\xE7\x8A\xB6\xE6\x85\x8B";
    CHECK(PathText(path) == expected);
    const Json encoded { { "path", PathText(path) } };
    CHECK(encoded.at("path").is_string());
    CHECK(encoded.at("path").get<std::string>() == expected);
}
