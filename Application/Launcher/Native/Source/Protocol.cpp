// Launcher protocol tables and strict JSON codecs.
//
// (c) 2026 Gage Sorrell. MIT License.

#include "Bedform/Launcher/Protocol.hpp"

#include <algorithm>
#include <array>
#include <initializer_list>
#include <limits>
#include <random>
#include <utility>

namespace bedform::launcher
{
    namespace
    {
        constexpr std::array OperationTable {
            OperationDescriptor { OperationName::CoreDescribe, "core.describe", OperationMode::Query, true },
            OperationDescriptor { OperationName::OperationsList, "operations.list", OperationMode::Query, true },
            OperationDescriptor { OperationName::OperationsGet, "operations.get", OperationMode::Query, true },
            OperationDescriptor { OperationName::DiagnosticsProbe, "diagnostics.probe", OperationMode::Task, true },
            OperationDescriptor { OperationName::ProfilesList, "profiles.list", OperationMode::Query, true },
            OperationDescriptor { OperationName::WorldsList, "worlds.list", OperationMode::Query, true },
            OperationDescriptor { OperationName::ServersList, "servers.list", OperationMode::Query, true },
            OperationDescriptor { OperationName::RegistrySearch, "registry.search", OperationMode::Task, false },
            OperationDescriptor {
                OperationName::InstallationsPlan, "installations.plan", OperationMode::Task, false },
            OperationDescriptor {
                OperationName::InstallationsApply, "installations.apply", OperationMode::Task, false },
            OperationDescriptor { OperationName::BackupsCreate, "backups.create", OperationMode::Task, false },
            OperationDescriptor { OperationName::BackupsRestore, "backups.restore", OperationMode::Task, false },
            OperationDescriptor { OperationName::PairingBegin, "pairing.begin", OperationMode::Task, false },
            OperationDescriptor { OperationName::PairingConfirm, "pairing.confirm", OperationMode::Task, false }
        };

        constexpr std::array ErrorCodeTable {
            std::pair { ErrorCode::InvalidRequest, std::string_view { "invalid_request" } },
            std::pair { ErrorCode::ProtocolMismatch, std::string_view { "protocol_mismatch" } },
            std::pair { ErrorCode::UnknownOperation, std::string_view { "unknown_operation" } },
            std::pair { ErrorCode::Unsupported, std::string_view { "unsupported" } },
            std::pair { ErrorCode::NotFound, std::string_view { "not_found" } },
            std::pair { ErrorCode::Conflict, std::string_view { "conflict" } },
            std::pair { ErrorCode::Storage, std::string_view { "storage" } },
            std::pair { ErrorCode::Cancelled, std::string_view { "cancelled" } },
            std::pair { ErrorCode::Interrupted, std::string_view { "interrupted" } },
            std::pair { ErrorCode::Internal, std::string_view { "internal" } }
        };

        constexpr std::array EventTypeTable {
            std::pair { EventType::Started, std::string_view { "started" } },
            std::pair { EventType::Progress, std::string_view { "progress" } },
            std::pair { EventType::Completed, std::string_view { "completed" } },
            std::pair { EventType::Failed, std::string_view { "failed" } }
        };

        constexpr std::array OperationStateTable {
            std::pair { OperationState::Queued, std::string_view { "queued" } },
            std::pair { OperationState::Running, std::string_view { "running" } },
            std::pair { OperationState::Completed, std::string_view { "completed" } },
            std::pair { OperationState::Failed, std::string_view { "failed" } },
            std::pair { OperationState::Interrupted, std::string_view { "interrupted" } }
        };

        template <typename Enum, std::size_t Size>
        std::string_view Lookup(const std::array<std::pair<Enum, std::string_view>, Size>& table, Enum value) noexcept
        {
            const auto found = std::ranges::find(table, value, &std::pair<Enum, std::string_view>::first);
            return found == table.end() ? std::string_view {} : found->second;
        }

        template <typename Enum, std::size_t Size>
        std::optional<Enum> Parse(
            const std::array<std::pair<Enum, std::string_view>, Size>& table, std::string_view text) noexcept
        {
            const auto found = std::ranges::find(table, text, &std::pair<Enum, std::string_view>::second);
            return found == table.end() ? std::nullopt : std::optional<Enum> { found->first };
        }

        template <typename Enum, std::size_t Size>
        consteval std::array<Enum, Size> Keys(const std::array<std::pair<Enum, std::string_view>, Size>& table)
        {
            std::array<Enum, Size> keys {};
            for (std::size_t index = 0; index < Size; ++index)
            {
                keys[index] = table[index].first;
            }

            return keys;
        }

        constexpr auto ErrorCodeKeys = Keys(ErrorCodeTable);
        constexpr auto EventTypeKeys = Keys(EventTypeTable);
        constexpr auto OperationStateKeys = Keys(OperationStateTable);

        OperationError Invalid(std::string message, Json details = Json::object())
        {
            return MakeError(ErrorCode::InvalidRequest, std::move(message), std::move(details));
        }

        /// Validates that `input` is an object containing only `allowed` keys and every `required` key.
        std::optional<OperationError> CheckFields(
            const Json& input,
            std::initializer_list<std::string_view> allowed,
            std::initializer_list<std::string_view> required)
        {
            if (!input.is_object())
            {
                return Invalid("The operation input must be a JSON object.");
            }

            for (const auto& [key, value] : input.items())
            {
                if (std::ranges::find(allowed, std::string_view { key }) == allowed.end())
                {
                    return Invalid("Unknown input field \"" + key + "\".", Json { { "field", key } });
                }
            }

            for (const std::string_view key : required)
            {
                if (!input.contains(key))
                {
                    return Invalid(
                        "Missing input field \"" + std::string { key } + "\".", Json { { "field", key } });
                }
            }

            return std::nullopt;
        }

        std::optional<OperationError> CheckInteger(
            const Json& input, std::string_view field, std::int64_t minimum, std::int64_t maximum)
        {
            const auto found = input.find(field);
            if (found == input.end())
            {
                return std::nullopt;
            }

            bool inRange = false;
            if (found->is_number_unsigned())
            {
                const auto value = found->get<std::uint64_t>();
                inRange = value <= static_cast<std::uint64_t>(maximum)
                    && static_cast<std::int64_t>(value) >= minimum;
            }
            else if (found->is_number_integer())
            {
                const auto value = found->get<std::int64_t>();
                inRange = value >= minimum && value <= maximum;
            }

            if (!inRange)
            {
                return Invalid(
                    "Input field \"" + std::string { field } + "\" must be an integer from "
                        + std::to_string(minimum) + " to " + std::to_string(maximum) + ".",
                    Json { { "field", field } });
            }

            return std::nullopt;
        }

        std::optional<OperationError> CheckString(
            const Json& input, std::string_view field, std::size_t maximumLength = 256)
        {
            const auto found = input.find(field);
            if (found == input.end())
            {
                return std::nullopt;
            }

            if (!found->is_string() || found->get_ref<const std::string&>().empty()
                || found->get_ref<const std::string&>().size() > maximumLength)
            {
                return Invalid(
                    "Input field \"" + std::string { field } + "\" must be a non-empty string of at most "
                        + std::to_string(maximumLength) + " bytes.",
                    Json { { "field", field } });
            }

            return std::nullopt;
        }

        std::optional<OperationError> CheckChoice(
            const Json& input, std::string_view field, std::initializer_list<std::string_view> choices)
        {
            const auto found = input.find(field);
            if (found == input.end())
            {
                return std::nullopt;
            }

            if (!found->is_string()
                || std::ranges::find(choices, std::string_view { found->get_ref<const std::string&>() })
                    == choices.end())
            {
                return Invalid(
                    "Input field \"" + std::string { field } + "\" has an unsupported value.",
                    Json { { "field", field } });
            }

            return std::nullopt;
        }

        template <typename... Checks>
        std::optional<OperationError> First(Checks&&... checks)
        {
            std::optional<OperationError> failure;
            ((failure = failure ? std::move(failure) : std::forward<Checks>(checks)()), ...);
            return failure;
        }

        std::optional<OperationError> ValidateInput(OperationName name, const Json& input)
        {
            switch (name)
            {
                case OperationName::CoreDescribe:
                case OperationName::ProfilesList:
                case OperationName::ServersList:
                    return CheckFields(input, {}, {});

                case OperationName::OperationsList:
                    return First(
                        [&] { return CheckFields(input, { "states" }, {}); },
                        [&]() -> std::optional<OperationError>
                        {
                            const auto states = input.find("states");
                            if (states == input.end())
                            {
                                return std::nullopt;
                            }

                            const bool valid = states->is_array()
                                && std::ranges::all_of(*states, [](const Json& state)
                                {
                                    return state.is_string()
                                        && ParseOperationState(state.get_ref<const std::string&>()).has_value();
                                });
                            return valid
                                ? std::nullopt
                                : std::optional { Invalid(
                                    "Input field \"states\" must list known operation states.",
                                    Json { { "field", "states" } }) };
                        });

                case OperationName::OperationsGet:
                    return First(
                        [&] { return CheckFields(input, { "operationId" }, { "operationId" }); },
                        [&]() -> std::optional<OperationError>
                        {
                            const Json& id = input.at("operationId");
                            return id.is_string() && IsOperationId(id.get_ref<const std::string&>())
                                ? std::nullopt
                                : std::optional { Invalid(
                                    "Input field \"operationId\" is not an operation identifier.",
                                    Json { { "field", "operationId" } }) };
                        });

                case OperationName::DiagnosticsProbe:
                    return First(
                        [&] { return CheckFields(input, { "steps" }, { "steps" }); },
                        [&] { return CheckInteger(input, "steps", 1, 16); });

                case OperationName::WorldsList:
                    return First(
                        [&] { return CheckFields(input, { "profileId" }, { "profileId" }); },
                        [&] { return CheckString(input, "profileId"); });

                case OperationName::RegistrySearch:
                    return First(
                        [&] { return CheckFields(input, { "from", "size", "text" }, { "from", "size", "text" }); },
                        [&] { return CheckString(input, "text", 214); },
                        [&] { return CheckInteger(input, "from", 0, 10'000); },
                        [&] { return CheckInteger(input, "size", 1, 250); });

                case OperationName::InstallationsPlan:
                {
                    return First(
                        [&]
                        {
                            return CheckFields(
                                input,
                                { "destinationId", "destinationKind", "packageName", "packageVersion" },
                                { "destinationId", "destinationKind", "packageName", "packageVersion" });
                        },
                        [&] { return CheckString(input, "packageName", 214); },
                        [&] { return CheckString(input, "packageVersion", 256); },
                        [&] { return CheckChoice(input, "destinationKind", { "client-library", "world", "server" }); },
                        [&] { return CheckString(input, "destinationId"); });
                }

                case OperationName::InstallationsApply:
                    return First(
                        [&] { return CheckFields(input, { "planId" }, { "planId" }); },
                        [&] { return CheckString(input, "planId"); });

                case OperationName::BackupsCreate:
                    return First(
                        [&] { return CheckFields(input, { "targetId", "targetKind" }, { "targetId", "targetKind" }); },
                        [&] { return CheckChoice(input, "targetKind", { "client-library", "world", "server" }); },
                        [&] { return CheckString(input, "targetId"); });

                case OperationName::BackupsRestore:
                    return First(
                        [&] { return CheckFields(input, { "backupId" }, { "backupId" }); },
                        [&] { return CheckString(input, "backupId"); });

                case OperationName::PairingBegin:
                    return First(
                        [&] { return CheckFields(input, { "host", "port" }, { "host", "port" }); },
                        [&] { return CheckString(input, "host", 253); },
                        [&] { return CheckInteger(input, "port", 1, 65'535); });

                case OperationName::PairingConfirm:
                    return First(
                        [&] { return CheckFields(input, { "code", "pairingId" }, { "code", "pairingId" }); },
                        [&] { return CheckString(input, "pairingId"); },
                        [&] { return CheckString(input, "code", 64); });
            }

            return MakeError(ErrorCode::Internal, "Unhandled operation.");
        }

        bool IsUnsigned(const Json& value) noexcept
        {
            return value.is_number_unsigned() || (value.is_number_integer() && value.get<std::int64_t>() >= 0);
        }

        std::optional<std::string> CheckProtocol(const Json& message)
        {
            const auto protocol = message.find("protocol");
            if (protocol == message.end() || !protocol->is_number_integer()
                || protocol->get<std::int64_t>() != ProtocolVersion)
            {
                return "unsupported protocol version";
            }

            return std::nullopt;
        }

        std::optional<std::string> CheckKeys(const Json& message, std::initializer_list<std::string_view> allowed)
        {
            for (const auto& [key, value] : message.items())
            {
                if (std::ranges::find(allowed, std::string_view { key }) == allowed.end())
                {
                    return "unexpected field \"" + key + "\"";
                }
            }

            return std::nullopt;
        }
    }

    std::span<const OperationDescriptor> Operations() noexcept
    {
        return OperationTable;
    }

    std::optional<OperationDescriptor> FindOperation(std::string_view id) noexcept
    {
        const auto found = std::ranges::find(OperationTable, id, &OperationDescriptor::id);
        return found == OperationTable.end() ? std::nullopt : std::optional { *found };
    }

    std::string_view ToString(OperationMode mode) noexcept
    {
        return mode == OperationMode::Query ? "query" : "task";
    }

    std::span<const ErrorCode> ErrorCodes() noexcept
    {
        return ErrorCodeKeys;
    }

    std::string_view ToString(ErrorCode code) noexcept
    {
        return Lookup(ErrorCodeTable, code);
    }

    std::optional<ErrorCode> ParseErrorCode(std::string_view text) noexcept
    {
        return Parse(ErrorCodeTable, text);
    }

    std::span<const EventType> EventTypes() noexcept
    {
        return EventTypeKeys;
    }

    std::string_view ToString(EventType type) noexcept
    {
        return Lookup(EventTypeTable, type);
    }

    std::optional<EventType> ParseEventType(std::string_view text) noexcept
    {
        return Parse(EventTypeTable, text);
    }

    std::span<const OperationState> OperationStates() noexcept
    {
        return OperationStateKeys;
    }

    std::string_view ToString(OperationState state) noexcept
    {
        return Lookup(OperationStateTable, state);
    }

    std::optional<OperationState> ParseOperationState(std::string_view text) noexcept
    {
        return Parse(OperationStateTable, text);
    }

    OperationError MakeError(ErrorCode code, std::string message, Json details)
    {
        const bool retryable = code == ErrorCode::Cancelled || code == ErrorCode::Interrupted
            || code == ErrorCode::Storage;
        return OperationError { code, std::move(message), retryable, std::move(details) };
    }

    Json EncodeError(const OperationError& error)
    {
        return Json {
            { "code", ToString(error.code) },
            { "message", error.message },
            { "retryable", error.retryable },
            { "details", error.details.is_object() ? error.details : Json::object() }
        };
    }

    std::expected<OperationError, std::string> DecodeError(const Json& value)
    {
        if (!value.is_object())
        {
            return std::unexpected { "error must be an object" };
        }

        if (auto failure = CheckKeys(value, { "code", "details", "message", "retryable" }))
        {
            return std::unexpected { *failure };
        }

        const auto code = value.find("code");
        const auto message = value.find("message");
        const auto retryable = value.find("retryable");
        const auto details = value.find("details");
        if (code == value.end() || !code->is_string() || message == value.end() || !message->is_string()
            || retryable == value.end() || !retryable->is_boolean() || details == value.end()
            || !details->is_object())
        {
            return std::unexpected { "error requires code, message, retryable and details" };
        }

        const auto parsed = ParseErrorCode(code->get_ref<const std::string&>());
        if (!parsed)
        {
            return std::unexpected { "unknown error code" };
        }

        return OperationError { *parsed, message->get<std::string>(), retryable->get<bool>(), *details };
    }

    bool IsOperationId(std::string_view text) noexcept
    {
        constexpr std::string_view Prefix = "op_";
        return text.size() == Prefix.size() + 32 && text.starts_with(Prefix)
            && std::ranges::all_of(text.substr(Prefix.size()), [](char character)
            {
                return (character >= '0' && character <= '9') || (character >= 'a' && character <= 'f');
            });
    }

    std::string NewOperationId()
    {
        thread_local std::mt19937_64 generator { [] {
            std::random_device device;
            std::seed_seq seed { device(), device(), device(), device(), device(), device(), device(), device() };
            return std::mt19937_64 { seed };
        }() };

        constexpr std::string_view Digits = "0123456789abcdef";
        std::string id = "op_";
        for (int half = 0; half < 2; ++half)
        {
            std::uint64_t bits = generator();
            for (int digit = 0; digit < 16; ++digit)
            {
                id.push_back(Digits[bits & 0xFU]);
                bits >>= 4U;
            }
        }

        return id;
    }

    std::expected<Request, OperationError> DecodeRequest(const Json& message)
    {
        if (!message.is_object())
        {
            return std::unexpected { Invalid("The request is not a JSON object.") };
        }

        const auto protocol = message.find("protocol");
        if (protocol == message.end() || !protocol->is_number_integer())
        {
            return std::unexpected { Invalid("The request has no integer \"protocol\" field.") };
        }

        if (protocol->get<std::int64_t>() != ProtocolVersion)
        {
            return std::unexpected { MakeError(
                ErrorCode::ProtocolMismatch,
                "The request uses protocol " + protocol->dump() + "; this core speaks protocol "
                    + std::to_string(ProtocolVersion) + ".",
                Json { { "expected", ProtocolVersion }, { "received", *protocol } }) };
        }

        if (auto failure = CheckKeys(message, { "input", "operation", "protocol" }))
        {
            return std::unexpected { Invalid("The request has an " + *failure + ".") };
        }

        const auto operation = message.find("operation");
        if (operation == message.end() || !operation->is_string())
        {
            return std::unexpected { Invalid("The request has no string \"operation\" field.") };
        }

        const auto descriptor = FindOperation(operation->get_ref<const std::string&>());
        if (!descriptor)
        {
            return std::unexpected { MakeError(
                ErrorCode::UnknownOperation,
                "Unknown operation \"" + operation->get<std::string>() + "\".",
                Json { { "operation", *operation } }) };
        }

        const auto input = message.find("input");
        if (input == message.end())
        {
            return std::unexpected { Invalid("The request has no \"input\" field.") };
        }

        if (auto failure = ValidateInput(descriptor->name, *input))
        {
            return std::unexpected { std::move(*failure) };
        }

        return Request { *descriptor, *input };
    }

    std::expected<Request, OperationError> ParseRequest(std::string_view text)
    {
        Json message = Json::parse(text, nullptr, false);
        if (message.is_discarded())
        {
            return std::unexpected { Invalid("The request is not valid JSON.") };
        }

        return DecodeRequest(message);
    }

    Json EncodeRequest(const Request& request)
    {
        return Json {
            { "protocol", ProtocolVersion },
            { "operation", request.operation.id },
            { "input", request.input }
        };
    }

    Response QueryResponse(std::string_view operation, Json result)
    {
        return Response { std::string { operation }, std::move(result), std::nullopt, std::nullopt };
    }

    Response AcceptedResponse(std::string_view operation, std::string operationId)
    {
        return Response { std::string { operation }, std::nullopt, std::move(operationId), std::nullopt };
    }

    Response FailureResponse(std::optional<std::string> operation, OperationError error)
    {
        return Response { std::move(operation), std::nullopt, std::nullopt, std::move(error) };
    }

    Json EncodeResponse(const Response& response)
    {
        Json message {
            { "protocol", ProtocolVersion },
            { "ok", !response.error.has_value() },
            { "operation", response.operation ? Json(*response.operation) : Json(nullptr) }
        };
        if (response.error)
        {
            message["error"] = EncodeError(*response.error);
        }
        else if (response.operationId)
        {
            message["operationId"] = *response.operationId;
        }
        else
        {
            message["result"] = response.result.value_or(Json::object());
        }

        return message;
    }

    std::expected<Response, std::string> DecodeResponse(const Json& message)
    {
        if (!message.is_object())
        {
            return std::unexpected { "response must be an object" };
        }

        if (auto failure = CheckProtocol(message))
        {
            return std::unexpected { *failure };
        }

        if (auto failure = CheckKeys(message, { "error", "ok", "operation", "operationId", "protocol", "result" }))
        {
            return std::unexpected { *failure };
        }

        const auto ok = message.find("ok");
        const auto operation = message.find("operation");
        if (ok == message.end() || !ok->is_boolean() || operation == message.end()
            || !(operation->is_string() || operation->is_null()))
        {
            return std::unexpected { "response requires ok and operation" };
        }

        Response response;
        if (operation->is_string())
        {
            response.operation = operation->get<std::string>();
        }

        const int payloads = static_cast<int>(message.contains("result")) + static_cast<int>(message.contains("operationId"))
            + static_cast<int>(message.contains("error"));
        if (payloads != 1)
        {
            return std::unexpected { "response must carry exactly one of result, operationId or error" };
        }

        if (!ok->get<bool>())
        {
            if (!message.contains("error"))
            {
                return std::unexpected { "failed response requires error" };
            }

            auto error = DecodeError(message.at("error"));
            if (!error)
            {
                return std::unexpected { error.error() };
            }

            response.error = std::move(*error);
            return response;
        }

        if (!response.operation)
        {
            return std::unexpected { "successful response requires its operation" };
        }

        if (message.contains("operationId"))
        {
            const Json& id = message.at("operationId");
            if (!id.is_string() || !IsOperationId(id.get_ref<const std::string&>()))
            {
                return std::unexpected { "operationId is malformed" };
            }

            response.operationId = id.get<std::string>();
            return response;
        }

        if (!message.contains("result"))
        {
            return std::unexpected { "successful response requires result or operationId" };
        }

        response.result = message.at("result");
        return response;
    }

    Json EncodeEvent(const Event& event)
    {
        Json message {
            { "protocol", ProtocolVersion },
            { "operationId", event.operationId },
            { "operation", event.operation },
            { "sequence", event.sequence },
            { "type", ToString(event.type) }
        };
        if (event.type == EventType::Progress && event.progress)
        {
            message["progress"] = Json {
                { "completed", event.progress->completed },
                { "total", event.progress->total },
                { "message", event.progress->message }
            };
        }
        else if (event.type == EventType::Completed)
        {
            message["result"] = event.result.value_or(Json::object());
        }
        else if (event.type == EventType::Failed && event.error)
        {
            message["error"] = EncodeError(*event.error);
        }

        return message;
    }

    std::expected<Event, std::string> DecodeEvent(const Json& message)
    {
        if (!message.is_object())
        {
            return std::unexpected { "event must be an object" };
        }

        if (auto failure = CheckProtocol(message))
        {
            return std::unexpected { *failure };
        }

        if (auto failure = CheckKeys(
                message,
                { "error", "operation", "operationId", "progress", "protocol", "result", "sequence", "type" }))
        {
            return std::unexpected { *failure };
        }

        const auto id = message.find("operationId");
        const auto operation = message.find("operation");
        const auto sequence = message.find("sequence");
        const auto type = message.find("type");
        if (id == message.end() || !id->is_string() || !IsOperationId(id->get_ref<const std::string&>())
            || operation == message.end() || !operation->is_string() || sequence == message.end()
            || !IsUnsigned(*sequence) || type == message.end() || !type->is_string())
        {
            return std::unexpected { "event requires operationId, operation, sequence and type" };
        }

        const auto parsedType = ParseEventType(type->get_ref<const std::string&>());
        if (!parsedType)
        {
            return std::unexpected { "unknown event type" };
        }

        Event event {
            id->get<std::string>(),
            operation->get<std::string>(),
            sequence->get<std::uint64_t>(),
            *parsedType,
            std::nullopt,
            std::nullopt,
            std::nullopt
        };

        const bool hasProgress = message.contains("progress");
        const bool hasResult = message.contains("result");
        const bool hasError = message.contains("error");
        switch (*parsedType)
        {
            case EventType::Started:
                if (hasProgress || hasResult || hasError)
                {
                    return std::unexpected { "started events carry no payload" };
                }

                break;

            case EventType::Progress:
            {
                if (!hasProgress || hasResult || hasError)
                {
                    return std::unexpected { "progress events carry only progress" };
                }

                const Json& progress = message.at("progress");
                if (!progress.is_object() || CheckKeys(progress, { "completed", "message", "total" })
                    || !progress.contains("completed") || !IsUnsigned(progress.at("completed"))
                    || !progress.contains("total") || !IsUnsigned(progress.at("total"))
                    || !progress.contains("message") || !progress.at("message").is_string())
                {
                    return std::unexpected { "progress requires completed, total and message" };
                }

                Progress parsed {
                    progress.at("completed").get<std::uint64_t>(),
                    progress.at("total").get<std::uint64_t>(),
                    progress.at("message").get<std::string>()
                };
                if (parsed.completed > parsed.total)
                {
                    return std::unexpected { "progress exceeds its total" };
                }

                event.progress = std::move(parsed);
                break;
            }

            case EventType::Completed:
                if (!hasResult || hasProgress || hasError)
                {
                    return std::unexpected { "completed events carry only a result" };
                }

                event.result = message.at("result");
                break;

            case EventType::Failed:
            {
                if (!hasError || hasProgress || hasResult)
                {
                    return std::unexpected { "failed events carry only an error" };
                }

                auto error = DecodeError(message.at("error"));
                if (!error)
                {
                    return std::unexpected { error.error() };
                }

                event.error = std::move(*error);
                break;
            }
        }

        return event;
    }
}
