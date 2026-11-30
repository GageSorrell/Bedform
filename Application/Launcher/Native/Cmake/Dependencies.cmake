# Pinned third-party sources, verified by hash. Point FETCHCONTENT_SOURCE_DIR_<NAME> at an extracted
# copy of the same release to build offline.
#
# (c) 2026 Gage Sorrell. MIT License.

include(FetchContent)

# SQLite 3.54.1 amalgamation (public domain). The SHA3-256 matches the value sqlite.org publishes.
FetchContent_Declare(sqlite
    URL "https://sqlite.org/2026/sqlite-amalgamation-3540100.zip"
    URL_HASH SHA3_256=92281c86e2957f9b9305890f9ac04204caa7b677cc868dc326d942689df28e30
    DOWNLOAD_EXTRACT_TIMESTAMP TRUE
    SYSTEM)

# nlohmann/json 3.12.0 (MIT).
set(JSON_BuildTests OFF CACHE INTERNAL "")
set(JSON_Install OFF CACHE INTERNAL "")
FetchContent_Declare(nlohmann_json
    URL "https://github.com/nlohmann/json/releases/download/v3.12.0/json.tar.xz"
    URL_HASH SHA256=42f6e95cad6ec532fd372391373363b62a14af6d771056dbfc86160e6dfff7aa
    DOWNLOAD_EXTRACT_TIMESTAMP TRUE
    SYSTEM)

FetchContent_MakeAvailable(sqlite nlohmann_json)

add_library(bedform_sqlite STATIC "${sqlite_SOURCE_DIR}/sqlite3.c")
target_include_directories(bedform_sqlite SYSTEM PUBLIC "${sqlite_SOURCE_DIR}")
target_compile_definitions(bedform_sqlite PRIVATE
    SQLITE_DQS=0
    SQLITE_THREADSAFE=1
    SQLITE_DEFAULT_FOREIGN_KEYS=1
    SQLITE_DEFAULT_WAL_SYNCHRONOUS=1
    SQLITE_OMIT_DEPRECATED
    SQLITE_OMIT_LOAD_EXTENSION
    SQLITE_OMIT_SHARED_CACHE
    SQLITE_USE_ALLOCA)
if(NOT WIN32)
    find_package(Threads REQUIRED)
    target_link_libraries(bedform_sqlite PUBLIC Threads::Threads)
    if(NOT APPLE)
        target_link_libraries(bedform_sqlite PUBLIC m)
    endif()
endif()
