// Compile-time C++23 requirements shared by the launcher core, its agent and the CXX bridge.
//
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include <version>

#if defined(_MSVC_LANG)
#    define BEDFORM_LAUNCHER_CPLUSPLUS _MSVC_LANG
#else
#    define BEDFORM_LAUNCHER_CPLUSPLUS __cplusplus
#endif

#if BEDFORM_LAUNCHER_CPLUSPLUS <= 202002L
#    error "The Bedform launcher native core requires C++23 (MSVC /std:c++latest, GCC/Clang -std=c++23)."
#endif

#if !defined(__cpp_lib_expected) || __cpp_lib_expected < 202202L
#    error "The Bedform launcher native core requires std::expected (C++23 <expected>)."
#endif

#if !defined(__cpp_lib_to_underlying) || __cpp_lib_to_underlying < 202102L
#    error "The Bedform launcher native core requires std::to_underlying (C++23 <utility>)."
#endif

#if !defined(__cpp_lib_string_contains) || __cpp_lib_string_contains < 202011L
#    error "The Bedform launcher native core requires std::string::contains (C++23 <string>)."
#endif
