// Headless Bedform management agent entry point. It links the same native core as the desktop host and
// owns the separate agent state database. Persistent IPC and BDS supervision build on this executable.
//
// Usage:
//   bedform-agent --version
//   bedform-agent [--state-dir DIR] describe
//   bedform-agent [--state-dir DIR] request JSON
//
// `request` prints the response, then every event of an accepted task until it finishes, one JSON
// document per line.
//
// (c) 2026 Gage Sorrell. MIT License.

#include "Bedform/Launcher/Core.hpp"

#include <nlohmann/json.hpp>

#include <condition_variable>
#include <iostream>
#include <mutex>
#include <optional>
#include <string>
#include <vector>

namespace
{
    int Usage()
    {
        std::cerr << "usage: bedform-agent --version\n"
                     "       bedform-agent [--state-dir DIR] describe\n"
                     "       bedform-agent [--state-dir DIR] request JSON\n";
        return 2;
    }
}

int main(int argc, char** argv)
{
    using bedform::launcher::Core;
    using bedform::launcher::CoreOptions;
    using bedform::launcher::DatabaseKind;
    using nlohmann::json;

    std::vector<std::string> arguments { argv + 1, argv + argc };
    if (arguments.size() == 1 && arguments.front() == "--version")
    {
        std::cout << bedform::launcher::CoreVersion() << '\n';
        return 0;
    }

    CoreOptions options;
    options.database = DatabaseKind::Agent;
    if (arguments.size() >= 2 && arguments.front() == "--state-dir")
    {
        options.stateDirectory = std::filesystem::path { reinterpret_cast<const char8_t*>(arguments[1].c_str()) };
        arguments.erase(arguments.begin(), arguments.begin() + 2);
    }

    std::string request;
    if (arguments.size() == 1 && arguments.front() == "describe")
    {
        request = R"({"protocol":1,"operation":"core.describe","input":{}})";
    }
    else if (arguments.size() == 2 && arguments.front() == "request")
    {
        request = arguments[1];
    }
    else
    {
        return Usage();
    }

    std::mutex mutex;
    std::condition_variable finished;
    std::optional<std::string> awaited;
    bool done = false;
    options.eventSink = [&](std::string_view event)
    {
        std::scoped_lock lock { mutex };
        std::cout << event << '\n' << std::flush;
        const json parsed = json::parse(event, nullptr, false);
        if (awaited && parsed.is_object() && parsed.value("operationId", "") == *awaited)
        {
            const std::string type = parsed.value("type", "");
            done = type == "completed" || type == "failed";
            if (done)
            {
                finished.notify_all();
            }
        }
    };

    auto core = Core::Open(std::move(options));
    if (!core)
    {
        std::cerr << "bedform-agent: " << core.error().code << ": " << core.error().message << '\n';
        return 1;
    }

    std::unique_lock lock { mutex };
    const std::string responseText = (*core)->Handle(request);
    const json response = json::parse(responseText);
    std::cout << responseText << '\n' << std::flush;
    if (response.contains("operationId"))
    {
        awaited = response.at("operationId").get<std::string>();
        finished.wait(lock, [&] { return done; });
    }

    lock.unlock();
    (*core)->Shutdown();
    return response.at("ok").get<bool>() ? 0 : 1;
}
