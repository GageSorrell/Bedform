// Minimal self-registering test harness for the launcher native tests; avoids another pinned dependency.
//
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include <nlohmann/json.hpp>

#include <atomic>
#include <filesystem>
#include <fstream>
#include <functional>
#include <iostream>
#include <random>
#include <sstream>
#include <string>
#include <string_view>
#include <vector>

namespace bedform::test
{
    struct Case
    {
        std::string_view name;
        std::function<void()> body;
    };

    inline std::vector<Case>& Registry()
    {
        static std::vector<Case> cases;
        return cases;
    }

    inline std::atomic<int>& Failures()
    {
        static std::atomic<int> failures { 0 };
        return failures;
    }

    struct Registration
    {
        Registration(std::string_view name, std::function<void()> body)
        {
            Registry().push_back(Case { name, std::move(body) });
        }
    };

    inline bool Check(bool condition, std::string_view expression, std::string_view file, int line)
    {
        if (!condition)
        {
            ++Failures();
            std::cerr << "  FAILED " << file << ':' << line << ": " << expression << '\n';
        }

        return condition;
    }

    /// A fresh directory under the system temporary directory, removed on destruction.
    class TemporaryDirectory
    {
    public:
        TemporaryDirectory()
        {
            std::random_device device;
            std::ostringstream name;
            name << "bedform-launcher-test-" << std::hex << device() << device();
            path_ = std::filesystem::temp_directory_path() / name.str();
            std::filesystem::create_directories(path_);
        }

        TemporaryDirectory(const TemporaryDirectory&) = delete;
        TemporaryDirectory& operator=(const TemporaryDirectory&) = delete;

        ~TemporaryDirectory()
        {
            std::error_code error;
            std::filesystem::remove_all(path_, error);
        }

        const std::filesystem::path& Path() const noexcept
        {
            return path_;
        }

    private:
        std::filesystem::path path_;
    };

    inline nlohmann::json ReadJson(const std::filesystem::path& file)
    {
        std::ifstream stream { file, std::ios::binary };
        return nlohmann::json::parse(stream);
    }

    inline std::filesystem::path ContractDirectory()
    {
        return std::filesystem::path { BEDFORM_LAUNCHER_CONTRACT_DIR };
    }
}

#define BEDFORM_TEST_CONCAT_INNER(left, right) left##right
#define BEDFORM_TEST_CONCAT(left, right) BEDFORM_TEST_CONCAT_INNER(left, right)

/// Defines and registers a test case.
#define BEDFORM_TEST(name)                                                                                   \
    static void BEDFORM_TEST_CONCAT(BedformTest, __LINE__)();                                                \
    static const ::bedform::test::Registration BEDFORM_TEST_CONCAT(BedformRegistration, __LINE__) {          \
        name, &BEDFORM_TEST_CONCAT(BedformTest, __LINE__) };                                                 \
    static void BEDFORM_TEST_CONCAT(BedformTest, __LINE__)()

#define CHECK(...) ::bedform::test::Check(static_cast<bool>(__VA_ARGS__), #__VA_ARGS__, __FILE__, __LINE__)

/// Checks and returns from the current test when the expression is false.
#define REQUIRE(...)                                                                                         \
    do                                                                                                       \
    {                                                                                                        \
        if (!CHECK(__VA_ARGS__))                                                                             \
        {                                                                                                    \
            return;                                                                                          \
        }                                                                                                    \
    } while (false)
