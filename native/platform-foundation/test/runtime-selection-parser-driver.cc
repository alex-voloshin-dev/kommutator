#include "../src/runtime-selection-parser.h"

#include <iostream>
#include <string>

namespace {
int hex(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  return -1;
}
}

int main(int argc, char** argv) {
  if (argc != 2) return 2;
  std::string line;
  while (std::getline(std::cin, line)) {
    if (line.size() % 2 != 0 || line.size() > 8194) return 2;
    std::string bytes;
    bytes.reserve(line.size() / 2);
    for (std::size_t index = 0; index < line.size(); index += 2) {
      const int high = hex(line[index]);
      const int low = hex(line[index + 1]);
      if (high < 0 || low < 0) return 2;
      bytes.push_back(static_cast<char>((high << 4) | low));
    }
    const auto result = n05::parse_runtime_selection(bytes, argv[1]);
    switch (result.status) {
      case n05::SelectionParseStatus::accepted:
        if (!result.value) return 2;
        std::cout << "accepted\t" << result.value->profile_id << '\t' << result.value->digest << '\t'
          << result.value->runtime_contract << '\t' << result.value->daemon_schema << '\t'
          << result.value->activation_epoch << '\n';
        break;
      case n05::SelectionParseStatus::invalid_argument: std::cout << "invalid-argument\n"; break;
      case n05::SelectionParseStatus::selection_mismatch: std::cout << "selection-mismatch\n"; break;
    }
  }
  return std::cin.eof() ? 0 : 2;
}
