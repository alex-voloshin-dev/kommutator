#include "runtime-selection-parser.h"

#include <array>
#include <limits>
#include <string>
#include <utility>

namespace n05 {
namespace {

constexpr std::size_t max_selection_bytes = 4096;
constexpr std::array<std::string_view, 6> keys = {
  "format", "profileId", "digest", "runtimeContract", "daemonSchema", "activationEpoch"
};

bool lower_hex(char c) { return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'); }

bool uuid(std::string_view value) {
  if (value.size() != 36) return false;
  for (std::size_t index = 0; index < value.size(); ++index) {
    if (index == 8 || index == 13 || index == 18 || index == 23) {
      if (value[index] != '-') return false;
    } else if (!lower_hex(value[index])) return false;
  }
  return value[14] >= '1' && value[14] <= '8' &&
    (value[19] == '8' || value[19] == '9' || value[19] == 'a' || value[19] == 'b');
}

bool profile_uuid(std::string_view value) {
  return uuid(value) || value == "00000000-0000-0000-0000-000000000000" ||
    value == "ffffffff-ffff-ffff-ffff-ffffffffffff";
}

bool digest(std::string_view value) {
  if (value.size() != 64) return false;
  for (char c : value) if (!lower_hex(c)) return false;
  return true;
}

bool whitespace(char c) { return c == ' ' || c == '\t' || c == '\r' || c == '\n'; }

class Parser {
  std::string_view input_;
  std::size_t at_ = 0;

  void skip_whitespace() {
    while (at_ < input_.size() && whitespace(input_[at_])) ++at_;
  }

  bool take(char expected) {
    skip_whitespace();
    if (at_ >= input_.size() || input_[at_] != expected) return false;
    ++at_;
    return true;
  }

  static unsigned hex_value(char c) {
    if (c >= '0' && c <= '9') return static_cast<unsigned>(c - '0');
    if (c >= 'a' && c <= 'f') return static_cast<unsigned>(c - 'a' + 10);
    if (c >= 'A' && c <= 'F') return static_cast<unsigned>(c - 'A' + 10);
    return 16;
  }

  std::optional<std::string> parse_string() {
    if (!take('"')) return std::nullopt;
    std::string value;
    while (at_ < input_.size()) {
      unsigned char c = static_cast<unsigned char>(input_[at_++]);
      if (c == '"') return value;
      if (c == '\\') {
        if (at_ == input_.size()) return std::nullopt;
        c = static_cast<unsigned char>(input_[at_++]);
        if (c == 'u') {
          unsigned codepoint = 0;
          for (unsigned digit = 0; digit < 4; ++digit) {
            if (at_ == input_.size()) return std::nullopt;
            const unsigned nibble = hex_value(input_[at_++]);
            if (nibble == 16) return std::nullopt;
            codepoint = codepoint * 16 + nibble;
          }
          if (codepoint > 0x7f) return std::nullopt;
          c = static_cast<unsigned char>(codepoint);
        } else {
          switch (c) {
            case '"': case '\\': case '/': break;
            case 'b': c = '\b'; break;
            case 'f': c = '\f'; break;
            case 'n': c = '\n'; break;
            case 'r': c = '\r'; break;
            case 't': c = '\t'; break;
            default: return std::nullopt;
          }
        }
      } else if (c < 0x20 || c > 0x7f) return std::nullopt;
      if (value.size() >= max_selection_bytes) return std::nullopt;
      value.push_back(static_cast<char>(c));
    }
    return std::nullopt;
  }

  std::optional<std::uint32_t> parse_positive_u32() {
    skip_whitespace();
    std::string digits;
    if (at_ == input_.size() || input_[at_] < '0' || input_[at_] > '9') return std::nullopt;
    if (input_[at_] == '0') {
      digits.push_back('0'); ++at_;
      if (at_ < input_.size() && input_[at_] >= '0' && input_[at_] <= '9') return std::nullopt;
    } else {
      do { digits.push_back(input_[at_++]); }
      while (at_ < input_.size() && input_[at_] >= '0' && input_[at_] <= '9');
    }
    int fractional_digits = 0;
    if (at_ < input_.size() && input_[at_] == '.') {
      ++at_;
      if (at_ == input_.size() || input_[at_] < '0' || input_[at_] > '9') return std::nullopt;
      do { digits.push_back(input_[at_++]); ++fractional_digits; }
      while (at_ < input_.size() && input_[at_] >= '0' && input_[at_] <= '9');
    }
    int exponent = 0;
    if (at_ < input_.size() && (input_[at_] == 'e' || input_[at_] == 'E')) {
      ++at_;
      bool negative = false;
      if (at_ < input_.size() && (input_[at_] == '+' || input_[at_] == '-')) negative = input_[at_++] == '-';
      if (at_ == input_.size() || input_[at_] < '0' || input_[at_] > '9') return std::nullopt;
      do {
        const int digit = input_[at_++] - '0';
        if (exponent > 4096 / 10 || exponent * 10 + digit > 4096) return std::nullopt;
        exponent = exponent * 10 + digit;
      } while (at_ < input_.size() && input_[at_] >= '0' && input_[at_] <= '9');
      if (negative) exponent = -exponent;
    }
    const auto first_nonzero = digits.find_first_not_of('0');
    if (first_nonzero == std::string::npos) return std::nullopt;
    digits.erase(0, first_nonzero);
    const int shift = exponent - fractional_digits;
    if (shift < 0) {
      const auto trim = static_cast<std::size_t>(-shift);
      if (trim >= digits.size()) return std::nullopt;
      for (std::size_t i = digits.size() - trim; i < digits.size(); ++i)
        if (digits[i] != '0') return std::nullopt;
      digits.resize(digits.size() - trim);
    } else if (digits.size() + static_cast<std::size_t>(shift) > 10) return std::nullopt;
    std::uint64_t value = 0;
    for (char c : digits) {
      value = value * 10 + static_cast<unsigned>(c - '0');
      if (value > std::numeric_limits<std::uint32_t>::max()) return std::nullopt;
    }
    for (int i = 0; i < shift; ++i) {
      value *= 10;
      if (value > std::numeric_limits<std::uint32_t>::max()) return std::nullopt;
    }
    return static_cast<std::uint32_t>(value);
  }

 public:
  explicit Parser(std::string_view input) : input_(input) {}

  std::optional<SelectionRecord> parse() {
    if (!take('{')) return std::nullopt;
    SelectionRecord selected;
    unsigned present = 0;
    for (unsigned member = 0; member < keys.size(); ++member) {
      if (member && !take(',')) return std::nullopt;
      const auto key = parse_string();
      if (!key || !take(':')) return std::nullopt;
      unsigned slot = 0;
      while (slot < keys.size() && *key != keys[slot]) ++slot;
      if (slot == keys.size() || (present & (1u << slot))) return std::nullopt;
      present |= 1u << slot;
      if (slot == 3 || slot == 4) {
        const auto number = parse_positive_u32();
        if (!number) return std::nullopt;
        if (slot == 3) selected.runtime_contract = *number;
        else selected.daemon_schema = *number;
      } else {
        const auto value = parse_string();
        if (!value) return std::nullopt;
        if (slot == 0 && *value != "selected-runtime-v1") return std::nullopt;
        if (slot == 1) selected.profile_id = *value;
        if (slot == 2) selected.digest = *value;
        if (slot == 5) selected.activation_epoch = *value;
      }
    }
    if (!take('}')) return std::nullopt;
    skip_whitespace();
    if (at_ != input_.size() || present != 0x3f || !profile_uuid(selected.profile_id) ||
        !digest(selected.digest) || !uuid(selected.activation_epoch)) return std::nullopt;
    return selected;
  }
};

} // namespace

SelectionParseResult parse_runtime_selection(
  std::string_view bytes, std::string_view expected_profile_id) {
  if (!profile_uuid(expected_profile_id)) return {SelectionParseStatus::invalid_argument, std::nullopt};
  if (bytes.empty() || bytes.size() > max_selection_bytes)
    return {SelectionParseStatus::selection_mismatch, std::nullopt};
  auto value = Parser(bytes).parse();
  if (!value || value->profile_id != expected_profile_id)
    return {SelectionParseStatus::selection_mismatch, std::nullopt};
  return {SelectionParseStatus::accepted, std::move(value)};
}

} // namespace n05
