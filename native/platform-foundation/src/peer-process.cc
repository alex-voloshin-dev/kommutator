#include "peer-process.h"
#include "profile-authority.h"
#include <array>
#include <cstdint>
#include <cerrno>
#include <cstring>
#include <regex>
#ifdef KOM_IPC_CONTROL
#include <fstream>
#include <sstream>
#endif
#ifdef _WIN32
#include <windows.h>
#include <sddl.h>
#include <bcrypt.h>
#else
#include <unistd.h>
#ifdef __APPLE__
#include <libproc.h>
#include <sys/sysctl.h>
#include <stdlib.h>
#endif
#endif
namespace n04 {
#ifdef _WIN32
std::string birth_of(HANDLE h) {
  FILETIME created{}, exited{}, kernel{}, user{};
  if (!GetProcessTimes(h, &created, &exited, &kernel, &user)) return {};
  return "windows-filetime-v1:" + std::to_string((static_cast<uint64_t>(created.dwHighDateTime) << 32) | created.dwLowDateTime);
}
#else
#ifdef __APPLE__
std::string birth_of(int pid, std::string* principal) {
  proc_bsdinfo info{};
  if (proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, static_cast<int>(sizeof(info))) != static_cast<int>(sizeof(info))) return {};
  char boot[128]{}; size_t length = sizeof(boot);
  if (sysctlbyname("kern.bootsessionuuid", boot, &length, nullptr, 0) != 0 ||
      length < 2 || length > sizeof(boot) || strnlen(boot, sizeof(boot)) == sizeof(boot)) return {};
  if (principal) *principal = std::to_string(info.pbi_uid);
  return std::string("darwin-v1:") + boot + ":" + std::to_string(info.pbi_start_tvsec) + ":" + std::to_string(info.pbi_start_tvusec);
}
#endif
#endif
bool canonical_birth(const std::string& value) {
#ifdef _WIN32
  static const std::regex grammar("windows-filetime-v1:[1-9][0-9]{0,19}");
#elif defined(__APPLE__)
  static const std::regex grammar("darwin-v1:[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}:(0|[1-9][0-9]{0,19}):(0|[1-9][0-9]{0,5})");
#else
#ifdef KOM_IPC_CONTROL
  static const std::regex grammar("linux-v1:[0-9a-f-]{36}:[1-9][0-9]{0,19}");
#else
  (void)value; return false;
#endif
#endif
#if defined(_WIN32) || defined(__APPLE__) || defined(KOM_IPC_CONTROL)
  if (value.size() > 256 || !std::regex_match(value, grammar)) return false;
#ifdef _WIN32
  const auto digits = value.substr(sizeof("windows-filetime-v1:") - 1);
  if (digits.size() == 20 && digits > "18446744073709551615") return false;
#endif
  return true;
#endif
}
std::shared_ptr<PeerProcess> observe_peer(int pid) {
  if (pid < 1) throw AuthorityError{"peer-unverified"};
  auto peer = std::make_shared<PeerProcess>(); peer->pid = pid;
#ifdef _WIN32
  peer->handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, FALSE, static_cast<DWORD>(pid));
  if (!peer->handle) throw AuthorityError{"peer-unverified"};
  peer->birth = birth_of(peer->handle);
  HANDLE token = nullptr;
  if (!OpenProcessToken(peer->handle, TOKEN_QUERY, &token)) throw AuthorityError{"peer-unverified"};
  struct TokenOwner { HANDLE h; ~TokenOwner() { CloseHandle(h); } } owner{token};
  alignas(TOKEN_USER) std::array<unsigned char, 4096> data{}; DWORD size = 0;
  if (!GetTokenInformation(token, TokenUser, data.data(), static_cast<DWORD>(data.size()), &size) || size > data.size() || size < sizeof(TOKEN_USER))
    throw AuthorityError{"peer-unverified"};
  LPSTR sid = nullptr;
  if (!ConvertSidToStringSidA(reinterpret_cast<TOKEN_USER*>(data.data())->User.Sid, &sid)) throw AuthorityError{"peer-unverified"};
  struct SidOwner { LPSTR p; ~SidOwner() { LocalFree(p); } } sid_owner{sid};
  peer->principal = sid;
#elif defined(__APPLE__)
  peer->birth = birth_of(pid, &peer->principal);
#elif defined(KOM_IPC_CONTROL)
  if (pid != own_pid()) throw AuthorityError{"peer-unverified"};
  std::ifstream stat("/proc/self/stat"), boot_file("/proc/sys/kernel/random/boot_id");
  std::string line, boot, field;
  if (!std::getline(stat, line) || !std::getline(boot_file, boot)) throw AuthorityError{"peer-unverified"};
  const auto end = line.rfind(')');
  if (end == std::string::npos || boot.size() != 36) throw AuthorityError{"peer-unverified"};
  std::istringstream fields(line.substr(end + 1));
  for (unsigned i = 0; i <= 19; ++i) if (!(fields >> field)) throw AuthorityError{"peer-unverified"};
  peer->birth = "linux-v1:" + boot + ":" + field; peer->principal = std::to_string(geteuid());
#else
  throw AuthorityError{"unsupported-platform"};
#endif
  if (!canonical_birth(peer->birth) || peer->principal.empty() || peer->principal.size() > 256 || peer->recheck() != "alive")
    throw AuthorityError{"peer-unverified"};
  return peer;
}
PeerProcess::~PeerProcess() {
#ifdef _WIN32
  if (handle) CloseHandle(handle);
#endif
}
std::string PeerProcess::recheck() const {
#ifdef _WIN32
  DWORD state = WaitForSingleObject(handle, 0);
  if (state == WAIT_OBJECT_0) return "dead";
  if (state == WAIT_TIMEOUT && birth_of(handle) == birth) return "alive";
#elif defined(__APPLE__)
  errno = 0; const auto current = birth_of(pid, nullptr);
  if (current.empty()) return errno == ESRCH ? "dead" : "unknown";
  return current == birth ? "alive" : "dead";
#elif defined(KOM_IPC_CONTROL)
  if (pid == own_pid()) return "alive";
#endif
  return "unknown";
}
std::string random_nonce() {
  std::array<unsigned char, 32> data{};
#ifdef _WIN32
  if (BCryptGenRandom(nullptr, data.data(), static_cast<ULONG>(data.size()), BCRYPT_USE_SYSTEM_PREFERRED_RNG) != 0)
    throw AuthorityError{"io-unavailable"};
#elif defined(__APPLE__)
  arc4random_buf(data.data(), data.size());
#elif defined(KOM_IPC_CONTROL)
  std::ifstream random("/dev/urandom", std::ios::binary);
  if (!random.read(reinterpret_cast<char*>(data.data()), data.size())) throw AuthorityError{"io-unavailable"};
#else
  throw AuthorityError{"unsupported-platform"};
#endif
  std::string result; result.reserve(64);
  for (auto byte : data) { result.push_back("0123456789abcdef"[byte >> 4]); result.push_back("0123456789abcdef"[byte & 15]); }
  return result;
}
int own_pid() {
#ifdef _WIN32
  return static_cast<int>(GetCurrentProcessId());
#else
  return static_cast<int>(getpid());
#endif
}
}
