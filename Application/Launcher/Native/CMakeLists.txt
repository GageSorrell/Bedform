# Bedform launcher native core: one C++23 static library linked into the Tauri host (through CXX) and
# into the headless management agent.
#
# (c) 2026 Gage Sorrell. MIT License.

cmake_minimum_required(VERSION 3.28)

# The release version comes from the workspace package.json so every layer reports the same one.
file(READ "${CMAKE_CURRENT_LIST_DIR}/../package.json" BEDFORM_LAUNCHER_PACKAGE_JSON)
string(JSON BEDFORM_LAUNCHER_VERSION GET "${BEDFORM_LAUNCHER_PACKAGE_JSON}" version)
string(REGEX MATCH "^[0-9]+\\.[0-9]+\\.[0-9]+" BEDFORM_LAUNCHER_NUMERIC_VERSION "${BEDFORM_LAUNCHER_VERSION}")

project(BedformLauncherNative
    VERSION "${BEDFORM_LAUNCHER_NUMERIC_VERSION}"
    DESCRIPTION "Bedform launcher native core"
    LANGUAGES C CXX)

option(BEDFORM_NATIVE_TESTS "Build the native test executable" ON)
option(BEDFORM_NATIVE_AGENT "Build the headless bedform-agent executable" ON)
option(BEDFORM_NATIVE_WERROR "Treat warnings in Bedform sources as errors" OFF)

set(CMAKE_CXX_STANDARD 23)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

# Executables live apart from test state: the core refuses state inside its executable's directory.
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bin")

# Rust links the release C runtime on MSVC regardless of profile; match it so the CXX bridge links.
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreadedDLL")

list(APPEND CMAKE_MODULE_PATH "${CMAKE_CURRENT_LIST_DIR}/Cmake")
include(CompilerCheck)
include(Dependencies)

set(BEDFORM_LAUNCHER_CONTRACT_DIR "${CMAKE_CURRENT_LIST_DIR}/../Contract")

function(bedform_launcher_warnings target)
    if(MSVC)
        target_compile_options(${target} PRIVATE /W4 /permissive- /utf-8 /Zc:__cplusplus /EHsc)
        if(BEDFORM_NATIVE_WERROR)
            target_compile_options(${target} PRIVATE /WX)
        endif()
    else()
        target_compile_options(${target} PRIVATE -Wall -Wextra -Wpedantic -Wconversion -Wno-sign-conversion)
        if(BEDFORM_NATIVE_WERROR)
            target_compile_options(${target} PRIVATE -Werror)
        endif()
    endif()
endfunction()

add_library(bedform_launcher_core STATIC
    Source/Core.cpp
    Source/Migrations.cpp
    Source/Paths.cpp
    Source/Protocol.cpp
    Source/StateStore.cpp)
target_include_directories(bedform_launcher_core PUBLIC "${CMAKE_CURRENT_LIST_DIR}/Include")
target_link_libraries(bedform_launcher_core PUBLIC nlohmann_json::nlohmann_json PRIVATE bedform_sqlite)
target_compile_definitions(bedform_launcher_core PRIVATE BEDFORM_LAUNCHER_VERSION="${BEDFORM_LAUNCHER_VERSION}")
target_compile_features(bedform_launcher_core PUBLIC cxx_std_23)
bedform_launcher_warnings(bedform_launcher_core)

if(BEDFORM_NATIVE_AGENT)
    add_executable(bedform-agent Agent/Main.cpp)
    target_link_libraries(bedform-agent PRIVATE bedform_launcher_core)
    bedform_launcher_warnings(bedform-agent)
endif()

if(BEDFORM_NATIVE_TESTS)
    enable_testing()
    add_executable(bedform-launcher-native-tests
        Test/Main.cpp
        Test/CoreTest.cpp
        Test/PathsTest.cpp
        Test/ProtocolTest.cpp
        Test/StateStoreTest.cpp)
    target_link_libraries(bedform-launcher-native-tests PRIVATE bedform_launcher_core bedform_sqlite)
    target_compile_definitions(bedform-launcher-native-tests PRIVATE
        BEDFORM_LAUNCHER_CONTRACT_DIR="${BEDFORM_LAUNCHER_CONTRACT_DIR}"
        BEDFORM_LAUNCHER_VERSION="${BEDFORM_LAUNCHER_VERSION}")
    bedform_launcher_warnings(bedform-launcher-native-tests)
    add_test(NAME bedform-launcher-native-tests COMMAND bedform-launcher-native-tests)

    if(BEDFORM_NATIVE_AGENT)
        add_test(NAME bedform-agent-describe
            COMMAND bedform-agent --state-dir "${CMAKE_CURRENT_BINARY_DIR}/AgentState" describe)
        set_tests_properties(bedform-agent-describe PROPERTIES
            PASS_REGULAR_EXPRESSION "\"database\":\"agent\".*\"stateSchemaVersion\":2")
        add_test(NAME bedform-agent-probe
            COMMAND bedform-agent --state-dir "${CMAKE_CURRENT_BINARY_DIR}/AgentState"
                request "{\"protocol\":1,\"operation\":\"diagnostics.probe\",\"input\":{\"steps\":2}}")
        set_tests_properties(bedform-agent-probe PROPERTIES
            PASS_REGULAR_EXPRESSION "\"type\":\"completed\"")
    endif()
endif()

# The Rust host's build script installs the static libraries and links them.
install(TARGETS bedform_launcher_core bedform_sqlite ARCHIVE DESTINATION lib)
if(BEDFORM_NATIVE_AGENT)
    install(TARGETS bedform-agent RUNTIME DESTINATION bin)
endif()
