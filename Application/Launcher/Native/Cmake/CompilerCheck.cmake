# Fails configuration early, with a readable message, when the compiler or standard library lacks the
# C++23 features the launcher core uses. Supported toolchains: MSVC 19.40+ (Visual Studio 2022 17.10+),
# GCC 14+, Clang 18+ with libc++ or libstdc++ 14+, and Apple Clang 16+ (Xcode 16+).
#
# (c) 2026 Gage Sorrell. MIT License.

include(CheckCXXSourceCompiles)

set(CMAKE_REQUIRED_QUIET ON)
check_cxx_source_compiles([=[
#include <expected>
#include <string>
#include <utility>
#include <version>

#if defined(_MSVC_LANG)
#  define BEDFORM_CHECK_CPLUSPLUS _MSVC_LANG
#else
#  define BEDFORM_CHECK_CPLUSPLUS __cplusplus
#endif
#if BEDFORM_CHECK_CPLUSPLUS <= 202002L
#  error "C++23 language mode is not active"
#endif
#if !defined(__cpp_lib_expected) || __cpp_lib_expected < 202202L
#  error "std::expected is unavailable"
#endif
#if !defined(__cpp_lib_to_underlying)
#  error "std::to_underlying is unavailable"
#endif
#if !defined(__cpp_lib_string_contains)
#  error "std::string::contains is unavailable"
#endif

enum class Probe { Value = 3 };

std::expected<int, std::string> Parse(bool ok)
{
    if (!ok)
    {
        return std::unexpected { std::string { "no" } };
    }
    return std::to_underlying(Probe::Value);
}

int main()
{
    const std::string text = "bedform";
    return Parse(true).value_or(0) == 3 && text.contains("form") && !Parse(false) ? 0 : 1;
}
]=] BEDFORM_LAUNCHER_HAS_CXX23)
unset(CMAKE_REQUIRED_QUIET)

if(NOT BEDFORM_LAUNCHER_HAS_CXX23)
    message(FATAL_ERROR
        "The Bedform launcher requires a C++23 compiler and standard library "
        "(std::expected, std::to_underlying, std::string::contains). Found "
        "${CMAKE_CXX_COMPILER_ID} ${CMAKE_CXX_COMPILER_VERSION}. Use MSVC 19.40+, GCC 14+, Clang 18+ or "
        "Apple Clang 16+.")
endif()

message(STATUS "Bedform launcher: C++23 check passed with ${CMAKE_CXX_COMPILER_ID} ${CMAKE_CXX_COMPILER_VERSION}")
