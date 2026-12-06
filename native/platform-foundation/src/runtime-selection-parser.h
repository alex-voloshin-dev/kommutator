#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <string_view>

namespace n05 {

struct SelectionRecord {
  std::string profile_id;
  std::string digest;
  std::uint32_t runtime_contract = 0;
  std::uint32_t daemon_schema = 0;
  std::string activation_epoch;
};

enum class SelectionParseStatus { accepted, invalid_argument, selection_mismatch };

struct SelectionParseResult {
  SelectionParseStatus status = SelectionParseStatus::selection_mismatch;
  std::optional<SelectionRecord> value;
};

// Pure bounded parsing. A caller must still read under retained profile
// authority and verify the selected runtime image before using this value.
SelectionParseResult parse_runtime_selection(
  std::string_view bytes, std::string_view expected_profile_id);

} // namespace n05
