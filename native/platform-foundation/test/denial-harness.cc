// Test-only executable. Never linked into or exported by the production addon.
#include <windows.h>
#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>
namespace {
std::atomic<unsigned> process_count{0};
#include "../src/process.h"
bool cleanup_failed = false;
struct Handle {
  HANDLE value = nullptr;
  Handle() = default;
  Handle(const Handle&) = delete;
  Handle& operator=(const Handle&) = delete;
  ~Handle() { if (value && !CloseHandle(value)) cleanup_failed = true; }
};
void check(bool ok) { if (!ok) throw std::runtime_error("native-denial-control-failed"); }
std::vector<unsigned char> info(HANDLE token, TOKEN_INFORMATION_CLASS kind) {
  DWORD size = 0;
  GetTokenInformation(token, kind, nullptr, 0, &size);
  check(size >= sizeof(DWORD) && size <= 65536);
  std::vector<unsigned char> data(size);
  check(GetTokenInformation(token, kind, data.data(), size, &size) != FALSE);
  check(size <= data.size());
  data.resize(size);
  return data;
}
LUID token_id(HANDLE token) {
  auto data = info(token, TokenStatistics);
  check(data.size() >= sizeof(TOKEN_STATISTICS));
  TOKEN_STATISTICS value{};
  std::memcpy(&value, data.data(), sizeof(value));
  return value.TokenId;
}
bool equal(LUID a, LUID b) { return a.LowPart == b.LowPart && a.HighPart == b.HighPart; }
bool has_debug(HANDLE token, LUID debug) {
  auto data = info(token, TokenPrivileges);
  DWORD count = 0; std::memcpy(&count, data.data(), sizeof(count));
  check(count <= (data.size() - sizeof(DWORD)) / sizeof(LUID_AND_ATTRIBUTES));
  for (DWORD i = 0; i < count; ++i) {
    LUID_AND_ATTRIBUTES value{};
    std::memcpy(&value, data.data() + sizeof(DWORD) + i * sizeof(value), sizeof(value));
    if (equal(value.Luid, debug)) return true;
  }
  return false;
}
void read_thread(Handle& out) {
  if (OpenThreadToken(GetCurrentThread(), TOKEN_QUERY | TOKEN_IMPERSONATE, TRUE, &out.value)) return;
  check(GetLastError() == ERROR_NO_TOKEN);
}
[[noreturn]] void fatal_restore() noexcept {
  TerminateProcess(GetCurrentProcess(), 126);
  std::_Exit(126);
}
struct ThreadScope {
  Handle prior;
  LUID prior_id{};
  bool active = false;
  ThreadScope() { read_thread(prior); if (prior.value) prior_id = token_id(prior.value); }
  void restore() noexcept {
    if (!active) return;
    if (!SetThreadToken(nullptr, prior.value)) fatal_restore();
    try {
      Handle actual; read_thread(actual);
      if ((actual.value == nullptr) != (prior.value == nullptr) ||
          (actual.value && !equal(token_id(actual.value), prior_id))) fatal_restore();
    } catch (...) { fatal_restore(); }
    active = false;
  }
  ~ThreadScope() { restore(); }
};
struct Captured { Observation first; Observation second; };
Captured exercise(int pid) {
  ThreadScope thread;
  Handle primary, restricted;
  check(OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY | TOKEN_DUPLICATE, &primary.value) != FALSE);
  const LUID primary_id = token_id(primary.value);
  const auto primary_privileges = info(primary.value, TokenPrivileges);
  LUID debug{}; check(LookupPrivilegeValueW(nullptr, L"SeDebugPrivilege", &debug) != FALSE);
  LUID_AND_ATTRIBUTES deletion{debug, 0};
  check(CreateRestrictedToken(primary.value, 0, 0, nullptr, 1, &deletion, 0, nullptr, &restricted.value) != FALSE);
  check(!has_debug(restricted.value, debug));
  Captured captured;
  check(ImpersonateLoggedOnUser(restricted.value) != FALSE);
  thread.active = true;
  try {
    // No NAPI, JavaScript, callbacks, logging or serialization in this scope.
    Handle effective; read_thread(effective);
    check(effective.value != nullptr && !has_debug(effective.value, debug));
    Handle independent;
    independent.value = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, FALSE, static_cast<DWORD>(pid));
    const DWORD error = GetLastError();
    check(independent.value == nullptr && error == ERROR_ACCESS_DENIED);
    Process witness(pid);
    witness.initialize();
    captured.first = witness.snapshot();
    captured.second = witness.snapshot();
  } catch (...) { thread.restore(); throw; }
  thread.restore();
  check(equal(primary_id, token_id(primary.value)) && primary_privileges == info(primary.value, TokenPrivileges));
  check(captured.first.state == "unknown" && captured.first.birth.empty() &&
        captured.second.state == "unknown" && captured.second.birth.empty());
  return captured;
}
}
int main(int argc, char** argv) {
  try {
    check(argc == 2);
    const std::string input(argv[1]);
    check(!input.empty() && input.size() <= 10 && input.find_first_not_of("0123456789") == std::string::npos);
    const unsigned long long pid = std::stoull(input);
    check(pid > 0 && pid <= 2147483647ULL && pid != GetCurrentProcessId());
    const Captured captured = exercise(static_cast<int>(pid));
    check(!cleanup_failed);
    // All token scopes and native resources are closed before output.
    std::cout << "{\"fresh_open_error\":5,\"snapshots\":[{\"state\":\"" << captured.first.state
      << "\",\"birth\":null},{\"state\":\"" << captured.second.state
      << "\",\"birth\":null}],\"primary_unchanged\":true,\"thread_restored\":true}\n";
    return 0;
  } catch (...) {
    std::cerr << "native-denial-control-failed\n";
    return 1;
  }
}
