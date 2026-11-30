// Contract tests: native protocol tables against Contract/Protocol.json and wire round trips of the
// shared fixtures in Contract/Fixture/Messages.json.
//
// (c) 2026 Gage Sorrell. MIT License.

#include "Harness.hpp"

#include "Bedform/Launcher/Core.hpp"
#include "Bedform/Launcher/Protocol.hpp"
#include "Bedform/Launcher/StateStore.hpp"

#include <set>

using namespace bedform::launcher;
using bedform::test::ContractDirectory;
using bedform::test::ReadJson;

BEDFORM_TEST("protocol: native tables match the contract manifest")
{
    const Json manifest = ReadJson(ContractDirectory() / "Protocol.json");
    CHECK(manifest.at("protocol").get<std::int64_t>() == ProtocolVersion);
    CHECK(manifest.at("event").get<std::string>() == OperationEventName);

    const Json& operations = manifest.at("operations");
    CHECK(operations.size() == Operations().size());
    for (const OperationDescriptor& descriptor : Operations())
    {
        const std::string id { descriptor.id };
        REQUIRE(operations.contains(id));
        CHECK(operations.at(id).at("mode").get<std::string>() == ToString(descriptor.mode));
        CHECK(operations.at(id).at("available").get<bool>() == descriptor.available);
    }

    auto names = [](const auto& values)
    {
        std::vector<std::string> result;
        for (const auto value : values)
        {
            result.emplace_back(ToString(value));
        }

        return result;
    };
    CHECK(manifest.at("errorCodes").get<std::vector<std::string>>() == names(ErrorCodes()));
    CHECK(manifest.at("eventTypes").get<std::vector<std::string>>() == names(EventTypes()));
    CHECK(manifest.at("operationStates").get<std::vector<std::string>>() == names(OperationStates()));

    for (const DatabaseKind kind : { DatabaseKind::Application, DatabaseKind::Agent })
    {
        const Json& database = manifest.at("databases").at(std::string { ToString(kind) });
        CHECK(database.at("file").get<std::string>() == DatabaseFileName(kind));
        CHECK(database.at("schemaVersion").get<std::size_t>() == MigrationsFor(kind).size());
    }
}

BEDFORM_TEST("protocol: core version matches package.json")
{
    const Json package = ReadJson(ContractDirectory() / ".." / "package.json");
    CHECK(package.at("version").get<std::string>() == CoreVersion());
    CHECK(!CompilerDescription().empty());
}

BEDFORM_TEST("protocol: request fixtures decode, re-encode and report expected errors")
{
    const Json fixtures = ReadJson(ContractDirectory() / "Fixture" / "Messages.json");
    for (const Json& fixture : fixtures.at("requests"))
    {
        const auto name = fixture.at("name").get<std::string>();
        const auto decoded = ParseRequest(fixture.at("message").dump());
        if (fixture.at("valid").get<bool>())
        {
            if (!CHECK(decoded.has_value()))
            {
                std::cerr << "    request fixture: " << name << " -> " << decoded.error().message << '\n';
                continue;
            }

            CHECK(EncodeRequest(*decoded) == fixture.at("message"));
        }
        else if (CHECK(!decoded.has_value()))
        {
            const bool matches = ToString(decoded.error().code) == fixture.at("code").get<std::string>();
            if (!CHECK(matches))
            {
                std::cerr << "    request fixture: " << name << " -> " << ToString(decoded.error().code) << '\n';
            }
        }
    }
}

BEDFORM_TEST("protocol: response fixtures round-trip and malformed responses are rejected")
{
    const Json fixtures = ReadJson(ContractDirectory() / "Fixture" / "Messages.json");
    for (const Json& fixture : fixtures.at("responses"))
    {
        const auto decoded = DecodeResponse(fixture.at("message"));
        if (fixture.at("valid").get<bool>())
        {
            if (CHECK(decoded.has_value()))
            {
                CHECK(EncodeResponse(*decoded) == fixture.at("message"));
            }
            else
            {
                std::cerr << "    response fixture: " << fixture.at("name") << " -> " << decoded.error() << '\n';
            }
        }
        else
        {
            CHECK(!decoded.has_value());
        }
    }
}

BEDFORM_TEST("protocol: event fixtures round-trip and malformed events are rejected")
{
    const Json fixtures = ReadJson(ContractDirectory() / "Fixture" / "Messages.json");
    for (const Json& fixture : fixtures.at("events"))
    {
        const auto decoded = DecodeEvent(fixture.at("message"));
        if (fixture.at("valid").get<bool>())
        {
            if (CHECK(decoded.has_value()))
            {
                CHECK(EncodeEvent(*decoded) == fixture.at("message"));
            }
            else
            {
                std::cerr << "    event fixture: " << fixture.at("name") << " -> " << decoded.error() << '\n';
            }
        }
        else
        {
            CHECK(!decoded.has_value());
        }
    }
}

BEDFORM_TEST("protocol: operation identifiers are well formed and unique")
{
    std::set<std::string> seen;
    for (int index = 0; index < 2'000; ++index)
    {
        const std::string id = NewOperationId();
        CHECK(IsOperationId(id));
        seen.insert(id);
    }

    CHECK(seen.size() == 2'000);
    CHECK(!IsOperationId("op_0123456789ABCDEF0123456789abcdef"));
    CHECK(!IsOperationId("op_0123"));
    CHECK(!IsOperationId("../0123456789abcdef0123456789abcdef"));
}

BEDFORM_TEST("protocol: strict input validation rejects unknown fields and wrong types")
{
    auto code = [](std::string_view text)
    {
        const auto decoded = ParseRequest(text);
        return decoded ? std::string { "ok" } : std::string { ToString(decoded.error().code) };
    };

    CHECK(code(R"({"protocol":1,"operation":"core.describe","input":{"extra":true}})") == "invalid_request");
    CHECK(code(R"({"protocol":1,"operation":"diagnostics.probe","input":{"steps":1.5}})") == "invalid_request");
    CHECK(code(R"({"protocol":1,"operation":"diagnostics.probe","input":{"steps":"3"}})") == "invalid_request");
    CHECK(code(R"({"protocol":1,"operation":"diagnostics.probe","input":{"steps":0}})") == "invalid_request");
    CHECK(code(R"({"protocol":1,"operation":"diagnostics.probe","input":{"steps":16}})") == "ok");
    CHECK(code(R"({"protocol":1,"operation":"pairing.begin","input":{"host":"h","port":65536}})")
        == "invalid_request");
    CHECK(code(R"({"protocol":1,"operation":"installations.plan","input":{"packageName":"a","packageVersion":"1.0.0",)"
               R"("destinationKind":"desktop","destinationId":"x"}})")
        == "invalid_request");
    CHECK(code(R"({"protocol":1,"operation":"core.describe","input":{},"extra":1})") == "invalid_request");
    CHECK(code(R"([1,2,3])") == "invalid_request");
    CHECK(code(R"({"protocol":"1","operation":"core.describe","input":{}})") == "invalid_request");
    CHECK(code("not json") == "invalid_request");
}
