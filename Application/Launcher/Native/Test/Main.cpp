// Runs every registered native test, optionally filtered by a name substring argument.
//
// (c) 2026 Gage Sorrell. MIT License.

#include "Harness.hpp"

#include <exception>

int main(int argc, char** argv)
{
    const std::string_view filter = argc > 1 ? std::string_view { argv[1] } : std::string_view {};
    int ran = 0;
    int failed = 0;
    for (const auto& testCase : bedform::test::Registry())
    {
        if (!filter.empty() && !testCase.name.contains(filter))
        {
            continue;
        }

        const int before = bedform::test::Failures();
        std::cout << "[ RUN  ] " << testCase.name << '\n' << std::flush;
        try
        {
            testCase.body();
        }
        catch (const std::exception& exception)
        {
            ++bedform::test::Failures();
            std::cerr << "  FAILED with exception: " << exception.what() << '\n';
        }

        const bool passed = bedform::test::Failures() == before;
        failed += passed ? 0 : 1;
        ++ran;
        std::cout << (passed ? "[  OK  ] " : "[ FAIL ] ") << testCase.name << '\n' << std::flush;
    }

    std::cout << ran - failed << " of " << ran << " native tests passed.\n";
    return failed == 0 && ran > 0 ? 0 : 1;
}
