// Launcher operation protocol: identifiers, wire envelopes and their strict JSON codecs. Mirrors
// Contract/Protocol.json; the native contract tests compare the two.
//
// (c) 2026 Gage Sorrell. MIT License.

#pragma once

#include "Bedform/Launcher/Requirements.hpp"

#include <nlohmann/json.hpp>

#include <cstdint>
#include <expected>
#include <optional>
#include <span>
#include <string>
#include <string_view>

namespace bedform::launcher
{
    using Json = nlohmann::json;

    inline constexpr std::int64_t ProtocolVersion = 1;

    /// Tauri event name on which the desktop host republishes core events.
    inline constexpr std::string_view OperationEventName = "bedform:operation-event";

    enum class OperationMode : std::uint8_t
    {
        Query,
        Task
    };

    enum class OperationName : std::uint8_t
    {
        CoreDescribe,
        OperationsList,
        OperationsGet,
        DiagnosticsProbe,
        ProfilesList,
        WorldsList,
        ServersList,
        RegistrySearch,
        InstallationsPlan,
        InstallationsApply,
        BackupsCreate,
        BackupsRestore,
        PairingBegin,
        PairingConfirm
    };

    struct OperationDescriptor
    {
        OperationName name;
        std::string_view id;
        OperationMode mode;

        /// False for operations whose contract is fixed but whose implementation is not in this build.
        bool available;
    };

    std::span<const OperationDescriptor> Operations() noexcept;
    std::optional<OperationDescriptor> FindOperation(std::string_view id) noexcept;
    std::string_view ToString(OperationMode mode) noexcept;

    enum class ErrorCode : std::uint8_t
    {
        InvalidRequest,
        ProtocolMismatch,
        UnknownOperation,
        Unsupported,
        NotFound,
        Conflict,
        Storage,
        Cancelled,
        Interrupted,
        Internal
    };

    std::span<const ErrorCode> ErrorCodes() noexcept;
    std::string_view ToString(ErrorCode code) noexcept;
    std::optional<ErrorCode> ParseErrorCode(std::string_view text) noexcept;

    enum class EventType : std::uint8_t
    {
        Started,
        Progress,
        Completed,
        Failed
    };

    std::span<const EventType> EventTypes() noexcept;
    std::string_view ToString(EventType type) noexcept;
    std::optional<EventType> ParseEventType(std::string_view text) noexcept;

    enum class OperationState : std::uint8_t
    {
        Queued,
        Running,
        Completed,
        Failed,
        Interrupted
    };

    std::span<const OperationState> OperationStates() noexcept;
    std::string_view ToString(OperationState state) noexcept;
    std::optional<OperationState> ParseOperationState(std::string_view text) noexcept;

    /// A structured error as it appears on the wire and in persisted operation records.
    struct OperationError
    {
        ErrorCode code = ErrorCode::Internal;
        std::string message;
        bool retryable = false;
        Json details = Json::object();
    };

    OperationError MakeError(ErrorCode code, std::string message, Json details = Json::object());
    Json EncodeError(const OperationError& error);
    std::expected<OperationError, std::string> DecodeError(const Json& value);

    /// Operation identifiers are `op_` followed by 32 lowercase hexadecimal digits.
    bool IsOperationId(std::string_view text) noexcept;
    std::string NewOperationId();

    /// A request whose envelope and operation-specific input have been validated.
    struct Request
    {
        OperationDescriptor operation;
        Json input;
    };

    /// Parses and validates a request. Unknown input fields are rejected.
    std::expected<Request, OperationError> DecodeRequest(const Json& message);
    std::expected<Request, OperationError> ParseRequest(std::string_view text);
    Json EncodeRequest(const Request& request);

    /// Exactly one of `result` (query success), `operationId` (accepted task) or `error` is present.
    struct Response
    {
        std::optional<std::string> operation;
        std::optional<Json> result;
        std::optional<std::string> operationId;
        std::optional<OperationError> error;
    };

    Response QueryResponse(std::string_view operation, Json result);
    Response AcceptedResponse(std::string_view operation, std::string operationId);
    Response FailureResponse(std::optional<std::string> operation, OperationError error);
    Json EncodeResponse(const Response& response);
    std::expected<Response, std::string> DecodeResponse(const Json& message);

    struct Progress
    {
        std::uint64_t completed = 0;
        std::uint64_t total = 0;
        std::string message;
    };

    /// One lifecycle event of a task. `progress`, `result` and `error` accompany the matching type.
    struct Event
    {
        std::string operationId;
        std::string operation;
        std::uint64_t sequence = 0;
        EventType type = EventType::Started;
        std::optional<Progress> progress;
        std::optional<Json> result;
        std::optional<OperationError> error;
    };

    Json EncodeEvent(const Event& event);
    std::expected<Event, std::string> DecodeEvent(const Json& message);
}
