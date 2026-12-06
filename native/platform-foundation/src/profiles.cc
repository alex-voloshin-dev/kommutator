#include <node_api.h>
#include "profile-authority.h"
#include <algorithm>
#include <array>
#include <atomic>
#include <cerrno>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <map>
#include <memory>
#include <sstream>
#include <string>
#include <vector>
#ifdef _WIN32
#include <windows.h>
#include <aclapi.h>
#include <sddl.h>
#include <bcrypt.h>
#else
#include <dirent.h>
#include <fcntl.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <unistd.h>
#ifdef __APPLE__
#include <sys/acl.h>
#include <sys/mount.h>
#include <stdlib.h>
#else
#include <sys/random.h>
#include <sys/statfs.h>
#include <sys/xattr.h>
#endif
#endif

extern std::atomic<unsigned> native_lease_count;

namespace n03 {
constexpr size_t max_payload = 1'048'576;
constexpr size_t header_size = 28;
constexpr napi_type_tag profile_tag{0xf516e341ca554051ULL, 0xb6a216aa54dd2787ULL};
constexpr napi_type_tag lease_tag{0xd58ee4d1eb974f98ULL, 0x87f87e18b9538264ULL};
std::atomic<unsigned> profiles{0};
auto& leases = native_lease_count;
struct Error { const char* code; };
#ifdef KOM_PROFILE_TESTING
// 1: initial revalidation, 2: lock open, 3: lock validation,
// 4: lock acquisition, 5: post-lock revalidation.
thread_local unsigned acquire_diagnostic_phase = 0;
thread_local unsigned acquire_diagnostic_count = 0;
struct AcquireDiagnostic {
  const unsigned previous = acquire_diagnostic_phase;
  explicit AcquireDiagnostic(unsigned phase) { acquire_diagnostic_phase = phase; }
  ~AcquireDiagnostic() { acquire_diagnostic_phase = previous; }
  void phase(unsigned value) { acquire_diagnostic_phase = value; }
};
#endif
[[noreturn]] void reject(const char* code) {
#ifdef KOM_PROFILE_TESTING
  if (acquire_diagnostic_phase != 0 && std::strcmp(code, "io-unavailable") == 0 && acquire_diagnostic_count < 8) {
    const int observed_errno = errno;
    ++acquire_diagnostic_count;
    std::fprintf(stderr, "n03-acquire phase=%u errno-at-reject=%d\n", acquire_diagnostic_phase, observed_errno);
    errno = observed_errno;
  }
#endif
  throw Error{code};
}
void check(napi_status status) { if (status != napi_ok) reject("resource-limit"); }
napi_value str(napi_env env, const std::string& input) {
  napi_value value; check(napi_create_string_utf8(env, input.data(), input.size(), &value)); return value;
}
void set(napi_env env, napi_value object, const char* name, napi_value value) {
  // Define an own data property: ordinary assignment can invoke a prototype setter.
  napi_property_descriptor property{name, nullptr, nullptr, nullptr, nullptr, value, napi_default_jsproperty, nullptr};
  check(napi_define_properties(env, object, 1, &property));
}
napi_value result(napi_env env, const char* kind) {
  napi_value out; check(napi_create_object(env, &out)); set(env, out, "kind", str(env, kind)); return out;
}
std::string string(napi_env env, napi_value value, size_t maximum = 16'384) {
  napi_valuetype type; size_t size = 0;
  check(napi_typeof(env, value, &type));
  if (type != napi_string) reject("invalid-argument");
  check(napi_get_value_string_utf8(env, value, nullptr, 0, &size));
  if (size == 0 || size > maximum) reject("invalid-argument");
  size_t units = 0; check(napi_get_value_string_utf16(env, value, nullptr, 0, &units));
  std::vector<char16_t> u(units + 1);
  check(napi_get_value_string_utf16(env, value, u.data(), u.size(), &units));
  for (size_t i = 0; i < units; ++i) {
    if (u[i] >= 0xd800 && u[i] <= 0xdbff) {
      if (++i == units || u[i] < 0xdc00 || u[i] > 0xdfff) reject("invalid-argument");
    } else if (u[i] >= 0xdc00 && u[i] <= 0xdfff) reject("invalid-argument");
  }
  std::vector<char> bytes(size + 1);
  check(napi_get_value_string_utf8(env, value, bytes.data(), bytes.size(), &size));
  std::string out(bytes.data(), size);
  if (out.find('\0') != std::string::npos) reject("invalid-argument");
  return out;
}
std::vector<unsigned char> bytes(napi_env env, napi_value value) {
  bool typed = false; check(napi_is_typedarray(env, value, &typed));
  if (!typed) reject("invalid-argument");
  napi_typedarray_type type; size_t count, offset; void* data; napi_value buffer;
  check(napi_get_typedarray_info(env, value, &type, &count, &data, &buffer, &offset));
  if (type != napi_uint8_array || count > max_payload) reject("invalid-argument");
  if (!count) return {};
  if (!data) reject("invalid-argument");
  const auto* begin = static_cast<const unsigned char*>(data);
  return {begin, begin + count};
}
std::vector<napi_value> args(napi_env env, napi_callback_info info, size_t expected) {
  std::vector<napi_value> out(expected + 1); size_t count = out.size();
  check(napi_get_cb_info(env, info, &count, out.data(), nullptr, nullptr));
  if (count != expected) reject("invalid-argument");
  out.resize(count); return out;
}
template<typename T> T* receiver(napi_env env, napi_callback_info info, const napi_type_tag& tag) {
  napi_value self; size_t count = 0; bool matches = false; void* pointer = nullptr;
  check(napi_get_cb_info(env, info, &count, nullptr, &self, nullptr));
  if (napi_check_object_type_tag(env, self, &tag, &matches) != napi_ok || !matches ||
      napi_unwrap(env, self, &pointer) != napi_ok || !pointer) reject("invalid-receiver");
  return static_cast<T*>(pointer);
}
template<napi_value (*Fn)(napi_env, napi_callback_info)>
napi_value guard(napi_env env, napi_callback_info info) noexcept {
  try { return Fn(env, info); }
  catch (const Error& e) { napi_throw_error(env, e.code, e.code); }
  catch (...) { napi_throw_error(env, "resource-limit", "resource-limit"); }
  return nullptr;
}
bool alpha(char c) { return c >= 'a' && c <= 'z'; }
bool digit(char c) { return c >= '0' && c <= '9'; }
bool hex(char c) { return digit(c) || (c >= 'a' && c <= 'f'); }
bool ident(const std::string& s, size_t maximum) {
  return !s.empty() && s.size() <= maximum && (alpha(s[0]) || digit(s[0])) &&
    std::all_of(s.begin(), s.end(), [](char c) { return alpha(c) || digit(c) || c == '-' || c == '_'; });
}
bool revision(const std::string& s) {
  return s.size() == 32 && std::all_of(s.begin(), s.end(), hex);
}
std::string record_name(const std::string& space, const std::string& key) {
  const auto valid = [](const std::string& s) {
    return std::all_of(s.begin(), s.end(), [](char c) { return alpha(c) || digit(c) || c == '-'; });
  };
  if (space.empty() || space.size() > 32 || !alpha(space[0]) || !valid(space) ||
      space == "profile" || space == "system" || space == "lease" ||
      key.empty() || key.size() > 64 || !(alpha(key[0]) || digit(key[0])) || !valid(key)) reject("invalid-argument");
  return "record-" + std::to_string(space.size()) + "-" + space + "-" + key + ".bin";
}
std::string lock_name(const std::string& purpose) {
  if (purpose != "bootstrap" && purpose != "writer" && purpose != "daemon") reject("invalid-argument");
  return purpose + ".lock";
}
constexpr const char* descriptor_name = "native-profile-v1.bin";

// A deliberately small JSON grammar: the descriptor has exactly seven string fields.
// Decode JSON escapes natively; no JS parser or callback can decide filesystem authority.
class DescriptorParser {
  const std::vector<unsigned char>& input; size_t at = 0;
  void ws() { while (at < input.size() && (input[at] == ' ' || input[at] == '\t' || input[at] == '\n' || input[at] == '\r')) ++at; }
  void take(char c) { ws(); if (at == input.size() || input[at++] != c) reject("invalid-record"); }
  std::string word() {
    take('"'); std::string out;
    while (at < input.size()) {
      unsigned c = input[at++];
      if (c == '"') return out;
      if (c == '\\') {
        if (at == input.size()) reject("invalid-record");
        c = input[at++];
        if (c == 'u') {
          c = 0;
          for (int n = 0; n < 4; ++n) {
            if (at == input.size()) reject("invalid-record");
            unsigned h = input[at++];
            if (h >= 'A' && h <= 'F') h += 'a' - 'A';
            if (!hex(static_cast<char>(h))) reject("invalid-record");
            c = c * 16 + (h <= '9' ? h - '0' : h - 'a' + 10);
          }
        } else if (c != '"' && c != '\\' && c != '/') reject("invalid-record");
      }
      // All supported descriptor identities, enums, UUIDs and hosts are ASCII.
      if (c < 0x20 || c > 0x7e || out.size() >= 512) reject("invalid-record");
      out += static_cast<char>(c);
    }
    reject("invalid-record");
  }
 public:
  explicit DescriptorParser(const std::vector<unsigned char>& value) : input(value) {}
  std::map<std::string, std::string> parse() {
    if (input.size() > 4096) reject("invalid-record");
    std::map<std::string, std::string> fields; take('{');
    for (int i = 0; i < 7; ++i) {
      if (i) take(',');
      auto key = word(); take(':'); auto value = word();
      if (!fields.emplace(key, value).second) reject("invalid-record");
    }
    take('}'); ws(); if (at != input.size()) reject("invalid-record"); return fields;
  }
};
bool uuid(const std::string& s) {
  if (s.size() != 36) return false;
  for (size_t i = 0; i < s.size(); ++i) {
    if (i == 8 || i == 13 || i == 18 || i == 23) { if (s[i] != '-') return false; }
    else if (!hex(s[i])) return false;
  }
  return s == "00000000-0000-0000-0000-000000000000" || s == "ffffffff-ffff-ffff-ffff-ffffffffffff" ||
    (s[14] >= '1' && s[14] <= '8' && (s[19] == '8' || s[19] == '9' || s[19] == 'a' || s[19] == 'b'));
}
bool fresh_host(const std::string& s) {
  if (s.size() < 34 || s.size() > 63 || s[s.size() - 33] != '-') return false;
  return ident(s.substr(0, s.size() - 33), 30) && revision(s.substr(s.size() - 32));
}
std::string encode_hex(const unsigned char* data, size_t size) {
  constexpr char digits[] = "0123456789abcdef"; std::string out;
  for (size_t i = 0; i < size; ++i) { out += digits[data[i] >> 4]; out += digits[data[i] & 15]; }
  return out;
}
std::array<unsigned char, 16> random_revision() {
  std::array<unsigned char, 16> out{};
#ifdef _WIN32
  if (BCryptGenRandom(nullptr, out.data(), static_cast<ULONG>(out.size()), BCRYPT_USE_SYSTEM_PREFERRED_RNG) != 0) reject("io-unavailable");
#elif defined(__APPLE__)
  arc4random_buf(out.data(), out.size());
#else
  size_t done = 0;
  while (done < out.size()) {
    ssize_t size = getrandom(out.data() + done, out.size() - done, 0);
    if (size < 0 && errno == EINTR) continue;
    if (size <= 0) reject("io-unavailable");
    done += static_cast<size_t>(size);
  }
#endif
  return out;
}

#ifdef KOM_PROFILE_TESTING
std::string test_point, test_action, test_directory_identity;
void point(const char* name, const std::string& directory_identity = {}) {
  if (test_point != name || (!test_directory_identity.empty() && test_directory_identity != directory_identity)) return;
  const std::string action = test_action;
  const std::string suffix = test_directory_identity.empty() ? "" : ":" + test_directory_identity;
  test_point.clear(); test_action.clear(); test_directory_identity.clear();
  if (action == "fail") reject("io-unavailable");
  const std::string message = std::string("pause:") + name + suffix + "\n";
  char c = 0;
#ifdef _WIN32
  DWORD count = 0;
  if (!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), message.data(), static_cast<DWORD>(message.size()), &count, nullptr) ||
      !ReadFile(GetStdHandle(STD_INPUT_HANDLE), &c, 1, &count, nullptr) || count != 1) reject("io-unavailable");
#else
  if (::write(STDOUT_FILENO, message.data(), message.size()) != static_cast<ssize_t>(message.size()) ||
      ::read(STDIN_FILENO, &c, 1) != 1) reject("io-unavailable");
#endif
}
#else
void point(const char*) {}
#endif

#ifdef _WIN32
using Handle = HANDLE;
const Handle invalid = INVALID_HANDLE_VALUE;
bool release_status(Handle h) noexcept { return h == invalid || CloseHandle(h) != 0; }
#else
using Handle = int;
constexpr Handle invalid = -1;
bool release_status(Handle h) noexcept { return h == invalid || ::close(h) == 0; }
#endif
struct Owned {
  Handle h = invalid;
  explicit Owned(Handle value = invalid) : h(value) {}
  Owned(const Owned&) = delete; Owned& operator=(const Owned&) = delete;
  Owned(Owned&& other) noexcept : h(other.h) { other.h = invalid; }
  bool close_status() noexcept {
    const Handle previous = h; h = invalid;
    // Never retry close after EINTR: descriptor ownership may already be consumed.
    return release_status(previous);
  }
  void close_checked(const char* fault = nullptr) {
    const bool good = close_status();
    if (fault) point(fault);
    if (!good) reject("io-unavailable");
  }
  ~Owned() { (void)close_status(); }
};
struct Directory {
  std::string path, principal, platform, environment, identity;
  std::string bound_revision;
  std::vector<unsigned char> bound_payload;
  std::shared_ptr<Directory> held_chain_owner;
  std::vector<Owned> chain;
  std::vector<std::string> identities;
  Handle leaf() const { return held_chain_owner ? held_chain_owner->leaf() : chain.back().h; }
  bool close_status() noexcept {
    bool good = true;
    for (auto it = chain.rbegin(); it != chain.rend(); ++it) if (!it->close_status()) good = false;
    return good;
  }
  void close_checked() { if (!close_status()) reject("io-unavailable"); }
};

#ifdef _WIN32
std::wstring wide(const std::string& s) {
  int length = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, s.data(), static_cast<int>(s.size()), nullptr, 0);
  if (length <= 0) reject("invalid-argument");
  std::wstring out(static_cast<size_t>(length), 0);
  if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, s.data(), static_cast<int>(s.size()), out.data(), length)) reject("invalid-argument");
  return out;
}
std::string narrow(const std::wstring& s) {
  int length = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, s.data(), static_cast<int>(s.size()), nullptr, 0, nullptr, nullptr);
  if (length <= 0) reject("unsafe-profile");
  std::string out(static_cast<size_t>(length), 0);
  if (!WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, s.data(), static_cast<int>(s.size()), out.data(), length, nullptr, nullptr)) reject("unsafe-profile");
  return out;
}
struct Local { void* p = nullptr; ~Local() { if (p) LocalFree(p); } };
std::string sid_text(PSID sid) {
  LPWSTR s = nullptr; if (!sid || !ConvertSidToStringSidW(sid, &s)) reject("unsafe-profile");
  Local memory{s}; return narrow(s);
}
std::string current_principal() {
  HANDLE token = nullptr; if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) reject("unsafe-profile");
  Owned owner(token); DWORD size = 0; GetTokenInformation(token, TokenUser, nullptr, 0, &size);
  if (!size || size > 65536) reject("unsafe-profile");
  std::vector<unsigned char> data(size);
  if (!GetTokenInformation(token, TokenUser, data.data(), size, &size)) reject("unsafe-profile");
  auto principal = sid_text(reinterpret_cast<TOKEN_USER*>(data.data())->User.Sid);
  owner.close_checked();
  return principal;
}
bool trusted(const std::string& sid, const std::string& principal) {
  return sid == principal || sid == "S-1-5-18" || sid == "S-1-5-32-544" ||
    sid == "S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464";
}
void acl(Handle h, const std::string& principal, bool final) {
  PSID owner = nullptr; PACL dacl = nullptr; PSECURITY_DESCRIPTOR sd = nullptr;
  if (GetSecurityInfo(h, SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
      &owner, nullptr, &dacl, nullptr, &sd) != ERROR_SUCCESS) reject("unsafe-profile");
  Local memory{sd};
  if (!owner || !dacl || (final ? sid_text(owner) != principal : !trusted(sid_text(owner), principal))) reject("unsafe-profile");
  SECURITY_DESCRIPTOR_CONTROL control = 0; DWORD version = 0;
  if (!GetSecurityDescriptorControl(sd, &control, &version) || (final && !(control & SE_DACL_PROTECTED))) reject("unsafe-profile");
  bool owner_access = false;
  for (DWORD i = 0; i < dacl->AceCount; ++i) {
    void* raw = nullptr; if (!GetAce(dacl, i, &raw)) reject("unsafe-profile");
    auto* header = static_cast<ACE_HEADER*>(raw);
    if (header->AceType != ACCESS_ALLOWED_ACE_TYPE && (!final && header->AceType != ACCESS_DENIED_ACE_TYPE)) reject("unsafe-profile");
    if (final && header->AceType != ACCESS_ALLOWED_ACE_TYPE) reject("unsafe-profile");
    auto* ace = static_cast<ACCESS_ALLOWED_ACE*>(raw);
    std::string sid = sid_text(&ace->SidStart);
    if (final && sid != principal && sid != "S-1-5-18") reject("unsafe-profile");
    if (header->AceFlags & INHERIT_ONLY_ACE) continue;
    if (header->AceType == ACCESS_DENIED_ACE_TYPE) continue;
    if (sid == principal) owner_access = true;
    if (!final && !trusted(sid, principal)) {
      DWORD mask = ace->Mask; GENERIC_MAPPING mapping{FILE_GENERIC_READ, FILE_GENERIC_WRITE, FILE_GENERIC_EXECUTE, FILE_ALL_ACCESS};
      MapGenericMask(&mask, &mapping);
      const DWORD allowed = FILE_LIST_DIRECTORY | FILE_ADD_FILE | FILE_ADD_SUBDIRECTORY |
        FILE_READ_EA | FILE_TRAVERSE | FILE_READ_ATTRIBUTES | READ_CONTROL | SYNCHRONIZE;
      if (mask & ~allowed) reject("unsafe-profile");
    }
  }
  if (final && !owner_access) reject("unsafe-profile");
}
BY_HANDLE_FILE_INFORMATION metadata(Handle h) {
  BY_HANDLE_FILE_INFORMATION info{};
  if (!GetFileInformationByHandle(h, &info)) reject("io-unavailable");
  return info;
}
std::string identity(Handle h) {
  auto info = metadata(h);
  return std::to_string(info.dwVolumeSerialNumber) + ":" + std::to_string(info.nFileIndexHigh) + ":" + std::to_string(info.nFileIndexLow);
}
void filesystem(Handle h) {
  wchar_t name[64]{};
  if (!GetVolumeInformationByHandleW(h, nullptr, 0, nullptr, nullptr, nullptr, name, 64) || std::wstring(name) != L"NTFS") reject("unsupported-filesystem");
  FILE_REMOTE_PROTOCOL_INFO remote{};
  if (GetFileInformationByHandleEx(h, FileRemoteProtocolInfo, &remote, sizeof(remote))) reject("unsupported-filesystem");
  if (GetLastError() != ERROR_INVALID_PARAMETER) reject("unsupported-filesystem");
}
void private_file(Handle h, const Directory& dir) {
  auto info = metadata(h);
  if ((info.dwFileAttributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)) || info.nNumberOfLinks != 1) reject("unsafe-record");
  acl(h, dir.principal, true); filesystem(h);
}
std::wstring full(const Directory& dir, const std::string& name) { return wide(dir.path) + L"\\" + wide(name); }
Owned open_file(const Directory& dir, const std::string& name, bool create, bool lock = false) {
  Local security;
  SECURITY_ATTRIBUTES attributes{sizeof(SECURITY_ATTRIBUTES), nullptr, FALSE};
  if (create) {
    std::wstring s = L"O:" + wide(dir.principal) + L"D:P(A;;FA;;;" + wide(dir.principal) + L")(A;;FA;;;SY)";
    if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(s.c_str(), SDDL_REVISION_1,
        reinterpret_cast<PSECURITY_DESCRIPTOR*>(&security.p), nullptr)) reject("unsafe-profile");
    attributes.lpSecurityDescriptor = security.p;
  }
  Handle h = CreateFileW(full(dir, name).c_str(), GENERIC_READ | READ_CONTROL | (create || lock ? GENERIC_WRITE : 0),
    FILE_SHARE_READ | FILE_SHARE_WRITE | (lock ? 0 : FILE_SHARE_DELETE), create ? &attributes : nullptr,
    create ? (lock ? OPEN_ALWAYS : CREATE_NEW) : OPEN_EXISTING, FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
  if (h == invalid && GetLastError() != ERROR_FILE_NOT_FOUND) reject("io-unavailable");
  return Owned(h);
}
std::shared_ptr<Directory> open_directory(const std::string& input) {
  auto dir = std::make_shared<Directory>(); dir->path = input; dir->principal = current_principal();
  dir->platform = "win32"; dir->environment = "windows";
  std::wstring path = wide(input);
  if (path.size() < 4 || path[1] != L':' || path[2] != L'\\' ||
      !((path[0] >= L'A' && path[0] <= L'Z') || (path[0] >= L'a' && path[0] <= L'z')) ||
      path.find(L'/', 0) != std::wstring::npos || path.find(L':', 2) != std::wstring::npos || path.back() == L'\\') reject("invalid-argument");
  if (GetDriveTypeW(path.substr(0, 3).c_str()) != DRIVE_FIXED) reject("unsupported-filesystem");
  std::vector<std::wstring> prefixes{path.substr(0, 3)};
  for (size_t start = 3; start < path.size();) {
    auto end = path.find(L'\\', start); if (end == std::wstring::npos) end = path.size();
    auto part = path.substr(start, end - start);
    if (part.empty() || part == L"." || part == L".." || part.back() == L'.' || part.back() == L' ' ||
        part.find_first_of(L"<>\"|?*") != std::wstring::npos) reject("invalid-argument");
    std::wstring base = part.substr(0, part.find(L'.'));
    for (auto& c : base) if (c >= L'a' && c <= L'z') c = static_cast<wchar_t>(c - (L'a' - L'A'));
    if (base == L"CON" || base == L"PRN" || base == L"AUX" || base == L"NUL" ||
        (base.size() == 4 && (base.substr(0, 3) == L"COM" || base.substr(0, 3) == L"LPT") && base[3] >= L'0' && base[3] <= L'9')) reject("invalid-argument");
    prefixes.push_back(path.substr(0, end)); start = end + 1;
    if (prefixes.size() > 256) reject("invalid-argument");
  }
  for (size_t i = 0; i < prefixes.size(); ++i) {
    Owned handle(CreateFileW(prefixes[i].c_str(), FILE_READ_ATTRIBUTES | READ_CONTROL | FILE_LIST_DIRECTORY,
      FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, nullptr));
    if (handle.h == invalid) reject("unsafe-profile");
    auto info = metadata(handle.h);
    if (!(info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) || (info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT)) reject("unsafe-profile");
    acl(handle.h, dir->principal, i + 1 == prefixes.size()); filesystem(handle.h);
    dir->identities.push_back(identity(handle.h)); dir->chain.push_back(std::move(handle));
  }
  dir->identity = dir->identities.back();
  std::vector<wchar_t> canonical(32768);
  DWORD length = GetFinalPathNameByHandleW(dir->leaf(), canonical.data(), static_cast<DWORD>(canonical.size()), FILE_NAME_NORMALIZED | VOLUME_NAME_DOS);
  if (!length || length >= canonical.size()) reject("unsafe-profile");
  std::wstring resolved(canonical.data(), length);
  if (resolved.rfind(L"\\\\?\\", 0) != 0 || resolved.size() < 7 || resolved[5] != L':') reject("unsafe-profile");
  dir->path = narrow(resolved.substr(4)); return dir;
}
#else
#ifdef __APPLE__
struct AclStorage {
  acl_t value;
  explicit AclStorage(acl_t input) : value(input) { if (!value) reject("unsafe-profile"); }
  ~AclStorage() { if (value) acl_free(value); }
  AclStorage(const AclStorage&) = delete;
  void close() { auto old = value; value = nullptr; if (acl_free(old) != 0) reject("unsafe-profile"); }
};
constexpr std::array<unsigned char, 16> everyone_guid{
  0xab, 0xcd, 0xef, 0xab, 0xcd, 0xef, 0xab, 0xcd, 0xef, 0xab, 0xcd, 0xef, 0, 0, 0, 0x0c};
void clear_acl_flags(void* object) {
  acl_flagset_t flags = nullptr;
  if (acl_get_flagset_np(object, &flags) != 0 || acl_clear_flags_np(flags) != 0) reject("unsafe-profile");
}
void make_deny_reference(acl_t& value) {
  acl_entry_t entry = nullptr; acl_permset_t permissions = nullptr;
  if (acl_create_entry(&value, &entry) != 0 || acl_set_tag_type(entry, ACL_EXTENDED_DENY) != 0 ||
      acl_set_qualifier(entry, everyone_guid.data()) != 0 || acl_get_permset(entry, &permissions) != 0 ||
      acl_clear_perms(permissions) != 0 || acl_add_perm(permissions, ACL_DELETE) != 0 ||
      acl_set_permset(entry, permissions) != 0) reject("unsafe-profile");
  clear_acl_flags(value); clear_acl_flags(entry);
}
std::vector<unsigned char> serialize_acl(acl_t value) {
  const ssize_t size = acl_size(value);
  if (size <= 0 || size > 4096) reject("unsafe-profile");
  std::vector<unsigned char> out(static_cast<size_t>(size), 0);
  if (acl_copy_ext(out.data(), value, size) != size) reject("unsafe-profile");
  return out;
}
void exact_delete_mask(acl_permset_mask_t mask) {
  if (mask != static_cast<acl_permset_mask_t>(ACL_DELETE)) reject("unsafe-profile");
}
void classify_acl(acl_t value, bool ancestor) {
  if (acl_size(value) <= 0 || acl_size(value) > 4096 || acl_valid(value) != 0) reject("unsafe-profile");
  acl_entry_t entry = nullptr; errno = 0;
  const int first = acl_get_entry(value, ACL_FIRST_ENTRY, &entry); const int error = errno;
  AclStorage reference(acl_init(1)); clear_acl_flags(reference.value);
  if (first == 0) {
    if (!ancestor) reject("unsafe-profile");
    acl_tag_t tag; acl_permset_mask_t permissions = 0;
    if (acl_get_tag_type(entry, &tag) != 0 || tag != ACL_EXTENDED_DENY ||
        acl_get_permset_mask_np(entry, &permissions) != 0) reject("unsafe-profile");
    exact_delete_mask(permissions);
    void* qualifier = acl_get_qualifier(entry);
    if (!qualifier) reject("unsafe-profile");
    const bool everyone = std::memcmp(qualifier, everyone_guid.data(), everyone_guid.size()) == 0;
    const int freed = acl_free(qualifier);
    if (!everyone || freed != 0) reject("unsafe-profile");
    errno = 0;
    if (acl_get_entry(value, ACL_NEXT_ENTRY, &entry) != -1 || errno != EINVAL) reject("unsafe-profile");
    make_deny_reference(reference.value);
  } else if (first != -1 || error != EINVAL) reject("unsafe-profile");
  if (serialize_acl(value) != serialize_acl(reference.value)) reject("unsafe-profile");
  reference.close();
}
#else
uint32_t acl_le(const unsigned char* value, size_t width) {
  uint32_t out = 0; for (size_t i = 0; i < width; ++i) out |= static_cast<uint32_t>(value[i]) << (8 * i);
  return out;
}
void classify_default_acl(const std::vector<unsigned char>& value) {
  if (value.size() < 28 || value.size() > 4096 || (value.size() - 4) % 8 != 0 ||
      (value.size() - 4) / 8 > 64 || acl_le(value.data(), 4) != 2) reject("unsafe-profile");
  uint32_t previous_tag = 0, previous_id = 0; bool owner = false, group = false, other = false, mask = false, named = false;
  for (size_t offset = 4; offset < value.size(); offset += 8) {
    const auto* entry = value.data() + offset;
    const uint32_t tag = acl_le(entry, 2), permissions = acl_le(entry + 2, 2), id = acl_le(entry + 4, 4);
    if (permissions > 7 || tag < previous_tag || (tag == previous_tag && (tag != 2 || id <= previous_id))) reject("unsafe-profile");
    if (tag == 2) {
      if (id == UINT32_MAX || (id != 0 && id != static_cast<uint32_t>(geteuid()))) reject("unsafe-profile");
      named = true;
    } else {
      if (id != UINT32_MAX) reject("unsafe-profile");
      switch (tag) {
        case 1: owner = true; break;
        case 4: group = true; if (permissions & 2) reject("unsafe-profile"); break;
        case 16: mask = true; break;
        case 32: other = true; if (permissions & 2) reject("unsafe-profile"); break;
        default: reject("unsafe-profile");
      }
    }
    previous_tag = tag; previous_id = id;
  }
  if (!owner || !group || !other || (named && !mask)) reject("unsafe-profile");
}
#endif

#ifdef KOM_PROFILE_TESTING
std::string identity(Handle h);
#endif
void acl(Handle h, bool directory, bool ancestor = false) {
#ifdef __APPLE__
  errno = 0;
  acl_t value = acl_get_fd_np(h, ACL_TYPE_EXTENDED);
  if (!value) {
    if (errno != ENOENT) reject("unsafe-profile");
    // Darwin represents an absent ACL as ENOENT. Require independent absence
    // metadata from the same held descriptor; ENOENT alone grants no authority.
    struct Security {
      filesec_t value = filesec_init();
      ~Security() { if (value) filesec_free(value); }
    } security;
    if (!security.value) reject("unsafe-profile");
    struct stat info{};
    point("acl-stat-query");
    if (fstatx_np(h, &info, security.value) != 0) reject("unsafe-profile");
    int present = -1;
    point("acl-property-query");
    if (filesec_query_property(security.value, FILESEC_ACL, &present) != 0 || present != 0)
      reject("unsafe-profile");
    return;
  }
  AclStorage observed(value);
  classify_acl(observed.value, ancestor); observed.close();
  (void)directory;
#else
  (void)directory;
  errno = 0;
  if (fgetxattr(h, "system.posix_acl_access", nullptr, 0) >= 0 || errno != ENODATA) reject("unsafe-profile");
  errno = 0;
  point("acl-default-size");
  const ssize_t size = fgetxattr(h, "system.posix_acl_default", nullptr, 0);
  if (size < 0) { if (errno != ENODATA) reject("unsafe-profile"); return; }
  if (!ancestor || size <= 0 || size > 4096) reject("unsafe-profile");
  std::vector<unsigned char> value(static_cast<size_t>(size));
#ifdef KOM_PROFILE_TESTING
  point("acl-default-read", identity(h));
#endif
  const ssize_t read = fgetxattr(h, "system.posix_acl_default", value.data(), value.size());
  if (read != size) reject("unsafe-profile");
  classify_default_acl(value);
#endif
}
struct stat metadata(Handle h) {
  struct stat info{}; if (fstat(h, &info) != 0) reject("io-unavailable");
  return info;
}
std::string identity(Handle h) {
  auto info = metadata(h); return std::to_string(info.st_dev) + ":" + std::to_string(info.st_ino);
}
void filesystem(Handle h) {
#ifdef __APPLE__
  struct statfs info{};
  if (fstatfs(h, &info) != 0 || !(info.f_flags & MNT_LOCAL) || std::string(info.f_fstypename) != "apfs") reject("unsupported-filesystem");
#else
  // f_type alone cannot distinguish ext2/3/4. Bind the held descriptor's mount ID
  // to its kernel mountinfo filesystem name, never a guessed path-prefix mount.
  struct statx info{};
  if (statx(h, "", AT_EMPTY_PATH | AT_NO_AUTOMOUNT, STATX_MNT_ID, &info) != 0 || !(info.stx_mask & STATX_MNT_ID)) reject("unsupported-filesystem");
  std::ifstream mounts("/proc/self/mountinfo"); std::string line; size_t total = 0;
  while (std::getline(mounts, line)) {
    total += line.size(); if (total > max_payload) reject("unsupported-filesystem");
    std::istringstream fields(line); uint64_t mount = 0;
    if (!(fields >> mount)) reject("unsupported-filesystem");
    if (mount != info.stx_mnt_id) continue;
    auto separator = line.find(" - "); if (separator == std::string::npos) reject("unsupported-filesystem");
    std::istringstream tail(line.substr(separator + 3)); std::string type; tail >> type;
    if (type != "ext4" && type != "xfs") reject("unsupported-filesystem");
    return;
  }
  reject("unsupported-filesystem");
#endif
}
void private_file(Handle h, const Directory&) {
  auto info = metadata(h);
  if (!S_ISREG(info.st_mode) || info.st_uid != geteuid() || (info.st_mode & 0077) || info.st_nlink != 1) reject("unsafe-record");
  acl(h, false); filesystem(h);
}
Owned open_file(const Directory& dir, const std::string& name, bool create, bool lock = false) {
  int flags = O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK | (create || lock ? O_RDWR : O_RDONLY);
  if (create) flags |= O_CREAT | (lock ? 0 : O_EXCL);
  int h = openat(dir.leaf(), name.c_str(), flags, 0600);
  if (h < 0 && errno != ENOENT) reject("io-unavailable");
  return Owned(h);
}
std::shared_ptr<Directory> open_directory(const std::string& path) {
  if (path.size() < 2 || path[0] != '/' || path.back() == '/') reject("invalid-argument");
  auto dir = std::make_shared<Directory>(); dir->path = path; dir->principal = std::to_string(geteuid());
#ifdef __APPLE__
  dir->platform = "darwin"; dir->environment = "macos";
#else
  dir->platform = "linux";
  std::ifstream kernel("/proc/sys/kernel/osrelease"); std::string release;
  if (!std::getline(kernel, release) || release.empty() || release.size() > 4096) reject("environment-unavailable");
  for (char& c : release) if (c >= 'A' && c <= 'Z') c += 'a' - 'A';
  dir->environment = release.find("microsoft") == std::string::npos ? "linux" : "wsl";
#endif
  Owned root(::open("/", O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW));
  if (root.h < 0) reject("unsafe-profile");
  dir->chain.push_back(std::move(root));
  for (size_t start = 1; start < path.size();) {
    size_t end = path.find('/', start); if (end == std::string::npos) end = path.size();
    std::string component = path.substr(start, end - start);
    if (component.empty() || component == "." || component == ".." || dir->chain.size() >= 256) reject("invalid-argument");
    Owned next(openat(dir->leaf(), component.c_str(), O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC));
    if (next.h < 0) reject("unsafe-profile");
    dir->chain.push_back(std::move(next)); start = end + 1;
  }
  for (size_t i = 0; i < dir->chain.size(); ++i) {
    auto h = dir->chain[i].h; auto info = metadata(h); const bool final = i + 1 == dir->chain.size();
    if (!S_ISDIR(info.st_mode) || (info.st_uid != geteuid() && info.st_uid != 0) ||
        ((info.st_mode & 0022) && !(info.st_uid == 0 && (info.st_mode & S_ISVTX))) ||
        (final && (info.st_uid != geteuid() || (info.st_mode & 0077)))) reject("unsafe-profile");
    acl(h, true, !final); filesystem(h); dir->identities.push_back(identity(h));
  }
  dir->identity = dir->identities.back(); return dir;
}
#endif

void revalidate(const Directory& dir) {
  auto current = open_directory(dir.path);
  if (current->identities != dir.identities || current->principal != dir.principal || current->environment != dir.environment) reject("unsafe-profile");
  current->close_checked();
}
void descriptor(const Directory& dir, const std::vector<unsigned char>& payload, bool fresh = false) {
  auto fields = DescriptorParser(payload).parse();
  if (fields.size() != 7 || fields["format"] != "native-profile-v1" || !uuid(fields["profile_id"]) ||
      fields["platform"] != dir.platform || fields["environment"] != dir.environment ||
      fields["principal"] != dir.principal || fields["directory_identity"] != dir.identity ||
      !ident(fields["host"], 63) || (fresh && !fresh_host(fields["host"]))) reject("invalid-record");
}
struct ProfileCount {
  bool active = false;
  ~ProfileCount() { if (active) --profiles; }
};
struct Profile {
  const void* image = &profile_tag;
  std::shared_ptr<ProfileCount> count = std::make_shared<ProfileCount>();
  std::shared_ptr<std::atomic<bool>> live = std::make_shared<std::atomic<bool>>(true);
  std::shared_ptr<Directory> dir;
  explicit Profile(std::shared_ptr<Directory> value) : dir(std::move(value)) { count->active = true; }
  bool close_status() noexcept {
    live->store(false);
    if (!dir) return true;
    const bool good = dir.use_count() != 1 || dir->close_status();
    dir.reset(); count.reset(); return good;
  }
  void close_checked() { if (!close_status()) reject("io-unavailable"); }
  ~Profile() { (void)close_status(); }
};
struct LeaseStorage {
  Owned file;
  explicit LeaseStorage(Owned handle) : file(std::move(handle)) {}
  ~LeaseStorage() { (void)file.close_status(); --leases; }
};
struct Lease {
  const void* image = &lease_tag;
  std::shared_ptr<std::atomic<bool>> live = std::make_shared<std::atomic<bool>>(true);
  std::string purpose;
  std::shared_ptr<Directory> dir; std::shared_ptr<LeaseStorage> storage; bool counted = false;
  Lease(std::shared_ptr<Directory> value, Owned handle, std::string kind)
    : purpose(std::move(kind)), dir(std::move(value)), storage(std::make_shared<LeaseStorage>(std::move(handle))), counted(true) {}
  bool close_status() noexcept {
    live->store(false);
    bool good = !storage || storage.use_count() != 1 || storage->file.close_status();
    storage.reset();
    if (dir && dir.use_count() == 1 && !dir->close_status()) good = false;
    dir.reset();
    counted = false;
    return good;
  }
  void close_checked() {
    const bool good = close_status(); point("lease-close");
    if (!good) reject("io-unavailable");
  }
  ~Lease() { (void)close_status(); }
};
struct ReadControl {
  std::chrono::steady_clock::time_point deadline;
  const std::atomic_bool& cancelled;
  void check() const {
    if (cancelled.load()) reject("cancelled");
    if (std::chrono::steady_clock::now() >= deadline) reject("deadline-expired");
  }
};
std::unique_ptr<Lease> acquire(const std::shared_ptr<Directory>& dir, const std::string& purpose,
                               const ReadControl* control = nullptr) {
#ifdef KOM_PROFILE_TESTING
  AcquireDiagnostic diagnostic(1);
#endif
  if (control) control->check();
  if (leases.fetch_add(1) >= 64) { --leases; reject("resource-limit"); }
  struct Slot { bool transferred = false; ~Slot() { if (!transferred) --leases; } } slot;
  revalidate(*dir);
  if (control) control->check();
#ifdef KOM_PROFILE_TESTING
  diagnostic.phase(2);
#endif
  Owned file = open_file(*dir, lock_name(purpose), true, true);
  if (file.h == invalid) reject("io-unavailable");
  if (control) control->check();
#ifdef KOM_PROFILE_TESTING
  diagnostic.phase(3);
#endif
  private_file(file.h, *dir);
  if (control) control->check();
#ifdef KOM_PROFILE_TESTING
  diagnostic.phase(4);
#endif
#ifdef _WIN32
  OVERLAPPED overlap{};
  if (!LockFileEx(file.h, LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, &overlap)) {
    if (GetLastError() == ERROR_LOCK_VIOLATION) { file.close_checked(); return nullptr; }
    reject("io-unavailable");
  }
#else
  if (flock(file.h, LOCK_EX | LOCK_NB) != 0) {
    if (errno == EWOULDBLOCK || errno == EAGAIN) { file.close_checked(); return nullptr; }
    reject("io-unavailable");
  }
#endif
  if (control) control->check();
#ifdef KOM_PROFILE_TESTING
  diagnostic.phase(5);
#endif
  revalidate(*dir);
  if (control) control->check();
  auto lease = std::make_unique<Lease>(dir, std::move(file), purpose);
  slot.transferred = true;
  return lease;
}
struct Record { bool present = false; std::string revision; std::vector<unsigned char> payload; };
Record read(const Directory& dir, const std::string& name, const char* close_fault = "record-close",
            size_t payload_limit = max_payload, const ReadControl* control = nullptr) {
  if (payload_limit > max_payload) reject("invalid-argument");
  if (control) control->check();
  Owned file = open_file(dir, name, false);
  if (file.h == invalid) { revalidate(dir); return {}; }
  if (control) control->check();
  private_file(file.h, dir); const auto before = identity(file.h); const auto before_metadata = metadata(file.h);
  if (name.rfind("record-", 0) == 0) point("reader-open");
  std::vector<unsigned char> data(payload_limit + header_size + 1); size_t count = 0;
  while (count < data.size()) {
    if (control) control->check();
#ifdef _WIN32
    DWORD n = 0;
    if (!ReadFile(file.h, data.data() + count, static_cast<DWORD>(data.size() - count), &n, nullptr)) reject("io-unavailable");
#else
    ssize_t n = ::read(file.h, data.data() + count, data.size() - count);
    if (n < 0 && errno == EINTR) continue;
    if (n < 0) reject("io-unavailable");
#endif
    if (!n) break;
    count += static_cast<size_t>(n);
  }
  if (control) control->check();
  if (count > payload_limit + header_size) reject("record-too-large");
  if (count < header_size || std::memcmp(data.data(), "KOMREC01", 8) != 0) reject("invalid-record");
  uint32_t length = 0; for (size_t i = 24; i < 28; ++i) length = (length << 8) | data[i];
  if (length > payload_limit) reject(payload_limit == max_payload ? "invalid-record" : "record-too-large");
  if (count != header_size + length) reject("invalid-record");
  private_file(file.h, dir);
  if (identity(file.h) != before) reject("unsafe-record");
  const auto after_metadata = metadata(file.h);
#ifdef _WIN32
  if (before_metadata.nFileSizeHigh != after_metadata.nFileSizeHigh || before_metadata.nFileSizeLow != after_metadata.nFileSizeLow ||
      CompareFileTime(&before_metadata.ftLastWriteTime, &after_metadata.ftLastWriteTime) != 0) reject("unsafe-record");
#else
#ifdef __APPLE__
  const auto bm = before_metadata.st_mtimespec, am = after_metadata.st_mtimespec;
  const auto bc = before_metadata.st_ctimespec, ac = after_metadata.st_ctimespec;
#else
  const auto bm = before_metadata.st_mtim, am = after_metadata.st_mtim;
  const auto bc = before_metadata.st_ctim, ac = after_metadata.st_ctim;
#endif
  if (before_metadata.st_size != after_metadata.st_size || bm.tv_sec != am.tv_sec || bm.tv_nsec != am.tv_nsec ||
      bc.tv_sec != ac.tv_sec || bc.tv_nsec != ac.tv_nsec) reject("unsafe-record");
#endif
  if (control) control->check();
  revalidate(dir);
  Record out{true, encode_hex(data.data() + 8, 16), {data.begin() + header_size, data.begin() + count}};
  file.close_checked(close_fault);
  return out;
}
void bind_descriptor(Directory& dir, const Record& record) {
  if (!record.present) reject("invalid-record");
  descriptor(dir, record.payload);
  if (!dir.bound_revision.empty() && (dir.bound_revision != record.revision || dir.bound_payload != record.payload)) reject("invalid-record");
  dir.bound_revision = record.revision; dir.bound_payload = record.payload;
}
void require_descriptor(Directory& dir) {
  Record record = read(dir, descriptor_name);
  bind_descriptor(dir, record);
}
void empty_profile(const Directory& dir) {
#ifdef _WIN32
  WIN32_FIND_DATAW entry{}; HANDLE search = FindFirstFileW(full(dir, "*").c_str(), &entry);
  if (search == INVALID_HANDLE_VALUE) reject("io-unavailable");
  struct Search { HANDLE h; ~Search() { if (h != INVALID_HANDLE_VALUE) FindClose(h); } } owner{search};
  for (;;) {
    std::string name = narrow(entry.cFileName);
    if (name != "." && name != ".." && name != "bootstrap.lock" && name != "writer.lock") reject("unsafe-profile");
    if (!FindNextFileW(search, &entry)) { if (GetLastError() != ERROR_NO_MORE_FILES) reject("io-unavailable"); break; }
  }
  const bool closed = FindClose(search) != 0; owner.h = INVALID_HANDLE_VALUE;
  if (!closed) reject("io-unavailable");
#else
  int copy = openat(dir.leaf(), ".", O_RDONLY | O_DIRECTORY | O_CLOEXEC);
  if (copy < 0) reject("io-unavailable");
  DIR* stream = fdopendir(copy); if (!stream) { ::close(copy); reject("io-unavailable"); }
  struct Stream { DIR* p; ~Stream() { if (p) closedir(p); } } owner{stream};
  for (;;) {
    errno = 0; dirent* entry = readdir(stream);
    if (!entry) { if (errno) reject("io-unavailable"); break; }
    std::string name(entry->d_name);
    if (name != "." && name != ".." && name != "bootstrap.lock" && name != "writer.lock") reject("unsafe-profile");
  }
  const bool closed = closedir(stream) == 0; owner.p = nullptr;
  if (!closed) reject("io-unavailable");
#endif
  // Both allowed leaves are held and verified by the caller's bootstrap/writer leases.
}
void flush(Handle h) {
#ifdef _WIN32
  if (!FlushFileBuffers(h)) reject("io-unavailable");
#elif defined(__APPLE__)
  if (fsync(h) != 0 || fcntl(h, F_FULLFSYNC) != 0) reject("io-unavailable");
#else
  if (fsync(h) != 0) reject("io-unavailable");
#endif
}
enum class Publication { published, conflict, conflict_after_attempt, uncertain };
struct PreparedPublication {
  std::array<unsigned char, 16> entropy = random_revision();
  std::string token = encode_hex(entropy.data(), entropy.size());
  napi_value published, conflict, uncertain;
  explicit PreparedPublication(napi_env env) {
    point("result-prepare");
    published = result(env, "published");
    conflict = result(env, "conflict");
    uncertain = result(env, "uncertain");
    const napi_value value = str(env, token);
    point("result-property");
    set(env, published, "revision", value);
    set(env, uncertain, "attemptedRevision", value);
  }
  napi_value select(Publication outcome) const noexcept {
    return outcome == Publication::published ? published :
      (outcome == Publication::conflict || outcome == Publication::conflict_after_attempt) ? conflict : uncertain;
  }
};
Publication finish(Publication outcome, Lease* writer, Lease* bootstrap = nullptr) {
  bool good = true;
  try { if (writer) writer->close_checked(); } catch (...) { good = false; }
  try { if (bootstrap) bootstrap->close_checked(); } catch (...) { good = false; }
  if (good) return outcome;
  if (outcome == Publication::conflict) reject("io-unavailable");
  return Publication::uncertain;
}
Publication publish(const Directory& dir, const std::string& name, const std::string& expected,
                    const std::vector<unsigned char>& payload, const PreparedPublication& prepared) {
  Record before = read(dir, name);
  if ((expected.empty() && before.present) || (!expected.empty() && (!before.present || before.revision != expected))) return Publication::conflict;
  const auto& random = prepared.entropy;
  const auto& token = prepared.token;
  if (token == expected) reject("io-unavailable");
  std::vector<unsigned char> data{'K','O','M','R','E','C','0','1'};
  data.insert(data.end(), random.begin(), random.end());
  for (int shift = 24; shift >= 0; shift -= 8) data.push_back(static_cast<unsigned char>((payload.size() >> shift) & 255));
  data.insert(data.end(), payload.begin(), payload.end());
  const std::string temporary = ".native-temp-" + token;
  bool attempted = false, created = false; std::string temporary_identity;
  const auto cleanup = [&]() {
    Owned check_file = open_file(dir, temporary, false);
    if (check_file.h == invalid || identity(check_file.h) != temporary_identity) reject("unsafe-record");
    private_file(check_file.h, dir);
#ifdef _WIN32
    if (!DeleteFileW(full(dir, temporary).c_str())) reject("io-unavailable");
#else
    if (unlinkat(dir.leaf(), temporary.c_str(), 0) != 0) reject("io-unavailable");
#endif
    created = false;
    check_file.close_checked();
  };
  try {
    {
      Owned temp = open_file(dir, temporary, true);
      if (temp.h == invalid) reject("io-unavailable");
      created = true; temporary_identity = identity(temp.h); private_file(temp.h, dir);
      point("prewrite"); size_t done = 0;
      while (done < data.size()) {
#ifdef _WIN32
        DWORD n = 0;
        if (!WriteFile(temp.h, data.data() + done, static_cast<DWORD>(data.size() - done), &n, nullptr)) reject("io-unavailable");
#else
        ssize_t n = ::write(temp.h, data.data() + done, data.size() - done);
        if (n < 0 && errno == EINTR) continue;
#endif
        if (n <= 0) reject("io-unavailable");
        done += static_cast<size_t>(n);
      }
      point("preflush"); flush(temp.h);
      temp.close_checked("temp-close");
    }
    Record staged = read(dir, temporary);
    if (staged.revision != token || staged.payload != payload) reject("unsafe-record");
    Record current = read(dir, name);
    if (current.present != before.present || current.revision != before.revision) { cleanup(); return Publication::conflict; }
    revalidate(dir); point("prepublish"); attempted = true;
#ifdef _WIN32
    BOOL moved = before.present ? ReplaceFileW(full(dir, name).c_str(), full(dir, temporary).c_str(), nullptr, 0, nullptr, nullptr)
                                : MoveFileExW(full(dir, temporary).c_str(), full(dir, name).c_str(), MOVEFILE_WRITE_THROUGH);
    if (!moved) {
      if (!before.present && (GetLastError() == ERROR_ALREADY_EXISTS || GetLastError() == ERROR_FILE_EXISTS)) { cleanup(); return Publication::conflict_after_attempt; }
      return Publication::uncertain;
    }
#else
    int moved;
    if (before.present) moved = renameat(dir.leaf(), temporary.c_str(), dir.leaf(), name.c_str());
#ifdef __APPLE__
    else moved = renameatx_np(dir.leaf(), temporary.c_str(), dir.leaf(), name.c_str(), RENAME_EXCL);
#else
    else moved = renameat2(dir.leaf(), temporary.c_str(), dir.leaf(), name.c_str(), RENAME_NOREPLACE);
#endif
    if (moved != 0) {
      if (!before.present && errno == EEXIST) { cleanup(); return Publication::conflict_after_attempt; }
      return Publication::uncertain;
    }
#endif
    point("postpublish");
#ifdef _WIN32
    {
      Owned target = open_file(dir, name, false, true);
      if (target.h == invalid) reject("io-unavailable");
      private_file(target.h, dir); flush(target.h);
      target.close_checked("target-close");
    }
#else
    if (fsync(dir.leaf()) != 0) reject("io-unavailable");
#endif
    Record after = read(dir, name, "postrecord-close");
    if (!after.present || after.revision != token || after.payload != payload) reject("unsafe-record");
    revalidate(dir); return Publication::published;
  } catch (...) {
    if (attempted) return Publication::uncertain;
    if (created) cleanup();
    throw;
  }
}

std::shared_ptr<Directory> profile(napi_env env, napi_callback_info info) {
  auto* value = receiver<Profile>(env, info, profile_tag);
  if (!value->dir) reject("profile-closed");
  return value->dir;
}
napi_value observation(napi_env env, const Record& record) {
  if (!record.present) return result(env, "missing");
  napi_value out = result(env, "present"); set(env, out, "revision", str(env, record.revision));
  napi_value buffer, array; void* data = nullptr;
  check(napi_create_arraybuffer(env, record.payload.size(), &data, &buffer));
  if (!record.payload.empty()) std::memcpy(data, record.payload.data(), record.payload.size());
  check(napi_create_typedarray(env, napi_uint8_array, record.payload.size(), buffer, 0, &array));
  set(env, out, "bytes", array); return out;
}
napi_value inspect(napi_env env, napi_callback_info info) {
  args(env, info, 0); auto dir = profile(env, info); revalidate(*dir);
  napi_value out; check(napi_create_object(env, &out));
  set(env, out, "platform", str(env, dir->platform)); set(env, out, "environment", str(env, dir->environment));
  set(env, out, "principal", str(env, dir->principal)); set(env, out, "directoryIdentity", str(env, dir->identity));
  set(env, out, "canonicalDirectory", str(env, dir->path)); return out;
}
napi_value close_profile(napi_env env, napi_callback_info info) {
  args(env, info, 0); receiver<Profile>(env, info, profile_tag)->close_checked(); napi_value out; check(napi_get_undefined(env, &out)); return out;
}
napi_value close_lease(napi_env env, napi_callback_info info) {
  args(env, info, 0); receiver<Lease>(env, info, lease_tag)->close_checked(); napi_value out; check(napi_get_undefined(env, &out)); return out;
}
napi_value try_acquire(napi_env env, napi_callback_info info) {
  auto values = args(env, info, 1); auto dir = profile(env, info); std::string purpose = string(env, values[0], 16); lock_name(purpose);
  std::unique_ptr<Lease> lease;
  try { lease = acquire(dir, purpose); } catch (const Error& e) {
    if (std::strcmp(e.code, "unsafe-profile") == 0 || std::strcmp(e.code, "unsafe-record") == 0) return result(env, "unsafe");
    throw;
  }
  if (!lease) return result(env, "busy");
  napi_value object; check(napi_create_object(env, &object)); check(napi_type_tag_object(env, object, &lease_tag));
  napi_property_descriptor methods[] = {{"close", nullptr, guard<close_lease>, nullptr, nullptr, nullptr, napi_default, nullptr}};
  check(napi_define_properties(env, object, 1, methods));
  check(napi_wrap(env, object, lease.get(), [](napi_env, void* p, void*) { delete static_cast<Lease*>(p); }, nullptr, nullptr)); lease.release();
  napi_value out = result(env, "held"); set(env, out, "lease", object); return out;
}
napi_value read_record(napi_env env, napi_callback_info info) {
  auto values = args(env, info, 2); auto dir = profile(env, info);
  auto name = record_name(string(env, values[0], 32), string(env, values[1], 64));
  auto lease = acquire(dir, "writer"); if (!lease) return result(env, "busy");
  require_descriptor(*dir);
  auto value = read(*dir, name); lease->close_checked();
  return observation(env, value);
}
napi_value read_descriptor(napi_env env, napi_callback_info info) {
#ifdef KOM_PROFILE_TESTING
  const char* phase = "acquire";
  try {
#endif
    args(env, info, 0); auto dir = profile(env, info); auto lease = acquire(dir, "writer");
    if (!lease) return result(env, "busy");
#ifdef KOM_PROFILE_TESTING
    phase = "read";
#endif
    auto value = read(*dir, descriptor_name);
#ifdef KOM_PROFILE_TESTING
    phase = "bind";
#endif
    if (value.present) bind_descriptor(*dir, value);
    else if (!dir->bound_revision.empty()) reject("invalid-record");
#ifdef KOM_PROFILE_TESTING
    phase = "close";
#endif
    lease->close_checked();
#ifdef KOM_PROFILE_TESTING
    phase = "result";
#endif
    return observation(env, value);
#ifdef KOM_PROFILE_TESTING
  } catch (const Error& error) {
    if (std::strcmp(error.code, "io-unavailable") == 0)
      std::fprintf(stderr, "n03-read-descriptor phase=%s\n", phase);
    throw;
  }
#endif
}
napi_value replace_record(napi_env env, napi_callback_info info) {
  auto values = args(env, info, 4); auto dir = profile(env, info);
  auto name = record_name(string(env, values[0], 32), string(env, values[1], 64));
  napi_valuetype type; check(napi_typeof(env, values[2], &type)); std::string expected;
  if (type != napi_null) { expected = string(env, values[2], 32); if (!revision(expected)) reject("invalid-argument"); }
  auto payload = bytes(env, values[3]); auto lease = acquire(dir, "writer");
  if (!lease) return result(env, "busy");
  require_descriptor(*dir);
  PreparedPublication prepared(env);
  const auto outcome = publish(*dir, name, expected, payload, prepared);
  return prepared.select(finish(outcome, lease.get()));
}
napi_value initialize_descriptor(napi_env env, napi_callback_info info) {
  auto values = args(env, info, 1); auto dir = profile(env, info); auto payload = bytes(env, values[0]);
  descriptor(*dir, payload, true);
  auto bootstrap = acquire(dir, "bootstrap"); if (!bootstrap) return result(env, "busy");
  auto writer = acquire(dir, "writer");
  if (!writer) { bootstrap->close_checked(); return result(env, "busy"); }
  auto existing = read(*dir, descriptor_name);
  if (existing.present) {
    bind_descriptor(*dir, existing);
    finish(Publication::conflict, writer.get(), bootstrap.get());
    return result(env, "conflict");
  }
  point("preempty"); empty_profile(*dir);
  PreparedPublication prepared(env);
  // Allocate immutable binding storage before publication too. Swap is nonthrowing.
  auto bound_revision = prepared.token;
  auto bound_payload = payload;
  const auto outcome = publish(*dir, descriptor_name, {}, payload, prepared);
  if (outcome == Publication::published) {
    dir->bound_revision.swap(bound_revision); dir->bound_payload.swap(bound_payload);
  }
  return prepared.select(finish(outcome, writer.get(), bootstrap.get()));
}
napi_value open(napi_env env, napi_callback_info info) {
  auto values = args(env, info, 1); auto path = string(env, values[0]);
  if (profiles.fetch_add(1) >= 64) { --profiles; reject("resource-limit"); }
  struct Slot { bool transferred = false; ~Slot() { if (!transferred) --profiles; } } slot;
  auto dir = open_directory(path);
  auto value = std::make_unique<Profile>(std::move(dir));
  slot.transferred = true;
  napi_value out; check(napi_create_object(env, &out)); check(napi_type_tag_object(env, out, &profile_tag));
  napi_property_descriptor methods[] = {
    {"inspect", nullptr, guard<inspect>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"close", nullptr, guard<close_profile>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"tryAcquire", nullptr, guard<try_acquire>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"readRecord", nullptr, guard<read_record>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"replaceRecord", nullptr, guard<replace_record>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"readDescriptor", nullptr, guard<read_descriptor>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"initializeDescriptor", nullptr, guard<initialize_descriptor>, nullptr, nullptr, nullptr, napi_default, nullptr}
  };
  check(napi_define_properties(env, out, sizeof(methods) / sizeof(methods[0]), methods));
  check(napi_wrap(env, out, value.get(), [](napi_env, void* p, void*) { delete static_cast<Profile*>(p); }, nullptr, nullptr)); value.release(); return out;
}
#ifdef KOM_PROFILE_TESTING
#ifdef __APPLE__
napi_value inspect_test_acl(napi_env env, napi_callback_info info) {
  auto values = args(env, info, 1); const auto path = string(env, values[0]);
  if (path[0] != '/') reject("invalid-argument");
  Owned file(::open(path.c_str(), O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK));
  if (file.h == invalid) reject("io-unavailable");
  acl(file.h, S_ISDIR(metadata(file.h).st_mode)); file.close_checked();
  return result(env, "accepted");
}
#endif
#if defined(__APPLE__)
napi_value test_acl_unknown(napi_env env, napi_callback_info info) {
  auto values = args(env, info, 1); const auto target = string(env, values[0]);
  if (target == "permission") { exact_delete_mask(static_cast<acl_permset_mask_t>(ACL_DELETE) | (uint64_t{1} << 63)); reject("invalid-argument"); }
  const bool acl_level = target == "acl" || target == "defer" || target == "no-inherit";
  acl_flag_t flag = static_cast<acl_flag_t>(uint32_t{1} << 30);
  if (target == "inherited") flag = ACL_ENTRY_INHERITED;
  else if (target == "defer") flag = ACL_FLAG_DEFER_INHERIT;
  else if (target == "no-inherit") flag = ACL_FLAG_NO_INHERIT;
  else if (target != "acl" && target != "entry") reject("invalid-argument");
  AclStorage value(acl_init(1)); make_deny_reference(value.value);
  const auto before = serialize_acl(value.value);
  acl_entry_t entry = nullptr;
  if (acl_get_entry(value.value, ACL_FIRST_ENTRY, &entry) != 0) reject("io-unavailable");
  acl_flagset_t flags = nullptr;
  if (acl_get_flagset_np(acl_level ? static_cast<void*>(value.value) : static_cast<void*>(entry), &flags) != 0 ||
      acl_add_flag_np(flags, flag) != 0) reject("io-unavailable");
  if (serialize_acl(value.value) == before) reject("io-unavailable");
  bool refused = false;
  try { classify_acl(value.value, true); } catch (const Error& error) {
    if (std::strcmp(error.code, "unsafe-profile") != 0) throw;
    refused = true;
  }
  value.close();
  if (!refused) reject("io-unavailable");
  return result(env, "mutated-and-refused");
}
#elif !defined(_WIN32)
napi_value configure_test_directory(napi_env env, napi_callback_info info) {
  auto values = args(env, info, 1); const auto path = string(env, values[0]);
  if (path[0] != '/') reject("invalid-argument");
  Owned directory(::open(path.c_str(), O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC));
  if (directory.h == invalid || metadata(directory.h).st_uid != geteuid()) reject("io-unavailable");
  const auto selected_identity = identity(directory.h); directory.close_checked();
  test_point = "acl-default-read"; test_action = "pause"; test_directory_identity = selected_identity;
  return result(env, "configured");
}
napi_value inspect_default_acl(napi_env env, napi_callback_info info) {
  auto values = args(env, info, 1); classify_default_acl(bytes(env, values[0])); return result(env, "accepted");
}
napi_value test_acl_fixture(napi_env env, napi_callback_info info) {
  auto values = args(env, info, 3); const auto path = string(env, values[0]), name = string(env, values[1]);
  if (path[0] != '/' || (name != "default" && name != "access")) reject("invalid-argument");
  const auto payload = bytes(env, values[2]); if (payload.size() > 4096) reject("invalid-argument");
  Owned file(::open(path.c_str(), O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK));
  if (file.h == invalid || metadata(file.h).st_uid != geteuid()) reject("io-unavailable");
  const std::string attribute = "system.posix_acl_" + name;
  if (payload.empty()) {
    if (fremovexattr(file.h, attribute.c_str()) != 0 && errno != ENODATA) reject("io-unavailable");
  } else if (fsetxattr(file.h, attribute.c_str(), payload.data(), payload.size(), 0) != 0) reject("io-unavailable");
  file.close_checked(); return result(env, "set");
}
napi_value read_test_acl(napi_env env, napi_callback_info info) {
  auto values = args(env, info, 2); const auto path = string(env, values[0]), name = string(env, values[1]);
  if (path[0] != '/' || (name != "default" && name != "access")) reject("invalid-argument");
  Owned file(::open(path.c_str(), O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK));
  if (file.h == invalid || metadata(file.h).st_uid != geteuid()) reject("io-unavailable");
  std::array<unsigned char, 4096> value{};
  const ssize_t size = fgetxattr(file.h, ("system.posix_acl_" + name).c_str(), value.data(), value.size());
  if (size < 0) reject("io-unavailable");
  file.close_checked();
  napi_value buffer, array; void* data = nullptr;
  check(napi_create_arraybuffer(env, static_cast<size_t>(size), &data, &buffer));
  if (size) std::memcpy(data, value.data(), static_cast<size_t>(size));
  check(napi_create_typedarray(env, napi_uint8_array, static_cast<size_t>(size), buffer, 0, &array)); return array;
}
#endif

napi_value configure_test(napi_env env, napi_callback_info info) {
  auto values = args(env, info, 2); std::string name = string(env, values[0], 32), action = string(env, values[1], 8);
  if (name != "prewrite" && name != "preflush" && name != "prepublish" && name != "postpublish" && name != "reader-open" && name != "preempty" &&
      name != "result-prepare" && name != "result-property" && name != "temp-close" &&
      name != "record-close" && name != "postrecord-close" && name != "target-close" && name != "lease-close" && name != "acl-stat-query" && name != "acl-property-query" && name != "acl-default-size" && name != "acl-default-read") reject("invalid-argument");
  if (action != "fail" && action != "pause") reject("invalid-argument");
  test_point = name; test_action = action; test_directory_identity.clear();
  napi_value out; check(napi_get_undefined(env, &out)); return out;
}
#endif
} // namespace n03

#ifdef KOM_PROFILE_TESTING
void initialize_authority_tests(napi_env, napi_value);
#endif
void initialize_profiles(napi_env env, napi_value exports) {
  napi_value object; n03::check(napi_create_object(env, &object));
  napi_property_descriptor methods[] = {
    {"openDirectory", nullptr, n03::guard<n03::open>, nullptr, nullptr, nullptr, napi_default, nullptr},
#ifdef KOM_PROFILE_TESTING
    {"configureTest", nullptr, n03::guard<n03::configure_test>, nullptr, nullptr, nullptr, napi_default, nullptr},
#ifdef __APPLE__
    {"inspectTestAcl", nullptr, n03::guard<n03::inspect_test_acl>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"testAclUnknown", nullptr, n03::guard<n03::test_acl_unknown>, nullptr, nullptr, nullptr, napi_default, nullptr},
#elif !defined(_WIN32)
    {"configureTestDirectory", nullptr, n03::guard<n03::configure_test_directory>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"inspectDefaultAcl", nullptr, n03::guard<n03::inspect_default_acl>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"testAclFixture", nullptr, n03::guard<n03::test_acl_fixture>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"readTestAcl", nullptr, n03::guard<n03::read_test_acl>, nullptr, nullptr, nullptr, napi_default, nullptr},
#endif
#endif
  };
  n03::check(napi_define_properties(env, object, sizeof(methods) / sizeof(methods[0]), methods));
  n03::set(env, exports, "profiles", object);
#ifdef KOM_PROFILE_TESTING
  initialize_authority_tests(env, exports);
#endif
}

namespace n04 {
struct ProfileAuthority {
  std::shared_ptr<n03::ProfileCount> count;
  std::shared_ptr<std::atomic<bool>> live;
  std::shared_ptr<n03::Directory> original;
  std::shared_ptr<n03::Directory> snapshot;
  ScopeSnapshot scope;
};
struct DaemonLeaseAuthority {
  std::shared_ptr<std::atomic<bool>> live;
  std::shared_ptr<n03::LeaseStorage> storage;
  std::shared_ptr<ProfileAuthority> profile;
};
template<typename T> T* capability(napi_env env, napi_value object, const napi_type_tag& tag) {
  bool tagged = false; void* pointer = nullptr;
  if (napi_check_object_type_tag(env, object, &tag, &tagged) != napi_ok || !tagged ||
      napi_unwrap(env, object, &pointer) != napi_ok || !pointer) throw AuthorityError{"invalid-argument"};
  auto* value = static_cast<T*>(pointer);
  if (value->image != &tag) throw AuthorityError{"invalid-argument"};
  return value;
}
std::shared_ptr<ProfileAuthority> retain_profile(napi_env env, napi_value object) {
  auto* profile = capability<n03::Profile>(env, object, n03::profile_tag);
  if (!profile->dir || !profile->live->load()) throw AuthorityError{"profile-closed"};
  const auto& source = *profile->dir;
  if (source.bound_revision.empty()) throw AuthorityError{"profile-unsafe"};
  auto copy = std::make_shared<n03::Directory>();
  copy->path = source.path; copy->principal = source.principal;
  copy->platform = source.platform; copy->environment = source.environment;
  copy->identity = source.identity; copy->identities = source.identities;
  copy->bound_revision = source.bound_revision; copy->bound_payload = source.bound_payload;
  // Pin the immutable held chain without any OS query on the JS thread. Worker
  // snapshots never read the original's mutable descriptor revision/payload.
  copy->held_chain_owner = profile->dir;
  std::string id;
  try { id = n03::DescriptorParser(copy->bound_payload).parse().at("profile_id"); }
  catch (...) { throw AuthorityError{"profile-unsafe"}; }
  auto result = std::make_shared<ProfileAuthority>();
  result->count = profile->count; result->live = profile->live; result->original = profile->dir; result->snapshot = std::move(copy);
  result->scope = {source.platform, source.environment, source.principal, source.identity, id};
  return result;
}
std::size_t selection_read_handle_reservation(const std::shared_ptr<ProfileAuthority>& authority) {
  if (!valid(authority)) throw AuthorityError{"profile-closed"};
  const auto depth = authority->snapshot->identities.size();
  // The retained original chain and a fresh revalidation chain can overlap.
  // Writer lock, descriptor and selected-record handles add four more.
  if (depth > (8192 - 4) / 2) throw AuthorityError{"resource-limit"};
  return depth * 2 + 4;
}
std::shared_ptr<DaemonLeaseAuthority> retain_daemon_lease(napi_env env, napi_value object,
    const std::shared_ptr<ProfileAuthority>& profile) {
  auto* lease = capability<n03::Lease>(env, object, n03::lease_tag);
  if (!valid(profile)) throw AuthorityError{"profile-closed"};
  if (!lease->live->load() || !lease->storage || lease->purpose != "daemon" ||
      !lease->dir || lease->dir->identity != profile->scope.directory_identity ||
      lease->dir->principal != profile->scope.principal ||
      lease->dir->environment != profile->scope.environment)
    throw AuthorityError{"lease-unheld"};
  auto result = std::make_shared<DaemonLeaseAuthority>();
  result->live = lease->live; result->storage = lease->storage; result->profile = profile;
  return result;
}
bool valid(const std::shared_ptr<ProfileAuthority>& authority) noexcept {
  return authority && authority->live->load();
}
std::shared_ptr<std::atomic_bool> liveness_signal(const std::shared_ptr<ProfileAuthority>& authority) {
  if (!valid(authority)) throw AuthorityError{"profile-closed"};
  return authority->live;
}
bool valid(const std::shared_ptr<DaemonLeaseAuthority>& authority) noexcept {
  return authority && authority->live->load() && valid(authority->profile);
}
void revalidate_controlled(const std::shared_ptr<ProfileAuthority>& authority,
    const n03::ReadControl* control) {
  if (!valid(authority)) throw AuthorityError{"profile-closed"};
  try {
    if (control) control->check();
    n03::revalidate(*authority->snapshot);
    if (control) control->check();
    // N03's descriptor grammar is capped at 4 KiB. A retained read must not
    // allocate the generic 1 MiB record buffer just to verify this binding.
    const auto current = n03::read(*authority->snapshot, n03::descriptor_name,
      "record-close", 4096, control);
    if (control) control->check();
    if (!current.present || current.revision != authority->snapshot->bound_revision ||
        current.payload != authority->snapshot->bound_payload) throw AuthorityError{"profile-unsafe"};
  } catch (const n03::Error& error) {
    if (std::strcmp(error.code, "cancelled") == 0 || std::strcmp(error.code, "deadline-expired") == 0)
      throw AuthorityError{error.code};
    throw AuthorityError{"profile-unsafe"};
  }
  if (!valid(authority)) throw AuthorityError{"profile-closed"};
}
void revalidate(const std::shared_ptr<ProfileAuthority>& authority) {
  revalidate_controlled(authority, nullptr);
}
ProfileRecordRead read_record_retained(const std::shared_ptr<ProfileAuthority>& authority,
    std::string_view record_namespace, std::string_view record_key,
    std::size_t max_payload_bytes, std::chrono::steady_clock::time_point deadline,
    const std::atomic_bool& cancelled) {
  // This is intentionally narrower than the N03 public record API. The caller
  // cannot turn a retained profile into an arbitrary path or larger payload.
  if (record_namespace != "runtime" || record_key != "selected" || max_payload_bytes != 4096)
    throw AuthorityError{"invalid-argument"};
  const n03::ReadControl control{deadline, cancelled};
  auto check = [&]() {
    if (!valid(authority)) throw AuthorityError{"profile-closed"};
    try { control.check(); } catch (const n03::Error& error) { throw AuthorityError{error.code}; }
  };
  check();
  try {
    // Retain the held directory chain and the writer lock until the worker
    // actually completes, including after a public timeout or profile close.
    const auto dir = authority->snapshot;
    auto lease = n03::acquire(dir, "writer", &control);
    check();
    if (!lease) return {ProfileRecordRead::Kind::busy, {}, {}};
    revalidate_controlled(authority, &control);
    check();
    const auto name = n03::record_name("runtime", "selected");
    auto record = n03::read(*dir, name, "record-close", max_payload_bytes, &control);
    check();
    revalidate_controlled(authority, &control);
    check();
    lease->close_checked();
    check();
    if (!record.present) return {ProfileRecordRead::Kind::missing, {}, {}};
    return {ProfileRecordRead::Kind::present, std::move(record.revision), std::move(record.payload)};
  } catch (const n03::Error& error) {
    if (std::strcmp(error.code, "unsafe-profile") == 0) throw AuthorityError{"profile-unsafe"};
    if (std::strcmp(error.code, "unsafe-record") == 0) throw AuthorityError{"unsafe-path"};
    throw AuthorityError{error.code};
  }
}
ScopeSnapshot scope_snapshot(const std::shared_ptr<ProfileAuthority>& authority) {
  if (!valid(authority)) throw AuthorityError{"profile-closed"};
  return authority->scope;
}
void revalidate_for_cleanup(const std::shared_ptr<ProfileAuthority>& authority) {
  if (!authority) throw AuthorityError{"profile-closed"};
  try { n03::revalidate(*authority->snapshot); }
  catch (const n03::Error&) { throw AuthorityError{"profile-unsafe"}; }
}
EndpointBinding cleanup_endpoint_binding(const std::shared_ptr<ProfileAuthority>& authority) {
  if (!authority) throw AuthorityError{"profile-closed"};
  return {authority->snapshot->path, authority->snapshot->leaf()};
}
EndpointBinding endpoint_binding(const std::shared_ptr<ProfileAuthority>& authority) {
  if (!valid(authority)) throw AuthorityError{"profile-closed"};
  return {authority->snapshot->path, authority->snapshot->leaf()};
}
}

#ifdef KOM_PROFILE_TESTING
namespace {
constexpr napi_type_tag authority_test_tag{0x72b10aaf468d14e3ULL, 0x6166abc93bc33a56ULL};
struct AuthorityFixture {
  std::shared_ptr<n04::ProfileAuthority> profile;
  std::shared_ptr<n04::DaemonLeaseAuthority> lease;
};
struct RetainedReadTestJob {
  napi_deferred deferred = nullptr;
  napi_async_work work = nullptr;
  std::shared_ptr<n04::ProfileAuthority> profile;
  std::atomic_bool cancelled{false};
  std::chrono::steady_clock::time_point deadline;
  n04::ProfileRecordRead result{};
  const char* error = nullptr;
};
void retained_read_test_execute(napi_env, void* data) noexcept {
  auto& job = *static_cast<RetainedReadTestJob*>(data);
  try {
    job.result = n04::read_record_retained(job.profile, "runtime", "selected", 4096,
      job.deadline, job.cancelled);
  } catch (const n04::AuthorityError& error) { job.error = error.code; }
  catch (...) { job.error = "resource-limit"; }
}
void retained_read_test_complete(napi_env env, napi_status status, void* data) noexcept {
  std::unique_ptr<RetainedReadTestJob> job(static_cast<RetainedReadTestJob*>(data));
  try {
    if (status != napi_ok && !job->error) job->error = "resource-limit";
    if (!job->error && !n04::valid(job->profile)) job->error = "profile-closed";
    if (!job->error && job->cancelled.load()) job->error = "cancelled";
    if (!job->error && std::chrono::steady_clock::now() >= job->deadline) job->error = "deadline-expired";
    if (job->error) {
      napi_value message = n03::str(env, job->error), error;
      n03::check(napi_create_error(env, nullptr, message, &error));
      n03::check(napi_reject_deferred(env, job->deferred, error));
    } else {
      const char* kind = job->result.kind == n04::ProfileRecordRead::Kind::present ? "present" :
        job->result.kind == n04::ProfileRecordRead::Kind::busy ? "busy" : "missing";
      napi_value out = n03::result(env, kind);
      if (job->result.kind == n04::ProfileRecordRead::Kind::present) {
        n03::set(env, out, "revision", n03::str(env, job->result.revision));
        napi_value buffer, bytes; void* destination = nullptr;
        n03::check(napi_create_arraybuffer(env, job->result.bytes.size(), &destination, &buffer));
        if (!job->result.bytes.empty()) std::memcpy(destination, job->result.bytes.data(), job->result.bytes.size());
        n03::check(napi_create_typedarray(env, napi_uint8_array, job->result.bytes.size(), buffer, 0, &bytes));
        n03::set(env, out, "bytes", bytes);
      }
      n03::check(napi_resolve_deferred(env, job->deferred, out));
    }
  } catch (...) {
    napi_value message, error;
    if (napi_create_string_utf8(env, "resource-limit", NAPI_AUTO_LENGTH, &message) == napi_ok &&
        napi_create_error(env, nullptr, message, &error) == napi_ok)
      (void)napi_reject_deferred(env, job->deferred, error);
  }
  (void)napi_delete_async_work(env, job->work);
}
napi_value authority_test_read_retained(napi_env env, napi_callback_info info) {
  const auto values = n03::args(env, info, 2);
  auto* fixture = n03::receiver<AuthorityFixture>(env, info, authority_test_tag);
  napi_valuetype first, second;
  n03::check(napi_typeof(env, values[0], &first)); n03::check(napi_typeof(env, values[1], &second));
  if (first != napi_boolean || second != napi_number) n03::reject("invalid-argument");
  bool cancelled = false; double raw_budget = 0;
  n03::check(napi_get_value_bool(env, values[0], &cancelled));
  n03::check(napi_get_value_double(env, values[1], &raw_budget));
  // The test-only harness uses a wider positive budget to avoid treating
  // machine load as a failed filesystem contract; N05 will cap public reads.
  if (!std::isfinite(raw_budget) || raw_budget < 0 || raw_budget > 5000 ||
      std::trunc(raw_budget) != raw_budget || !fixture->profile) n03::reject("invalid-argument");
  const auto budget = static_cast<std::uint32_t>(raw_budget);
  auto job = std::make_unique<RetainedReadTestJob>();
  job->profile = fixture->profile;
  job->cancelled.store(cancelled);
  job->deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(budget);
  napi_value promise;
  n03::check(napi_create_promise(env, &job->deferred, &promise));
  n03::check(napi_create_async_work(env, nullptr, n03::str(env, "retained-record-test"),
    retained_read_test_execute, retained_read_test_complete, job.get(), &job->work));
  const napi_status queued = napi_queue_async_work(env, job->work);
  if (queued != napi_ok) { (void)napi_delete_async_work(env, job->work); n03::reject("resource-limit"); }
  job.release();
  return promise;
}
napi_value authority_test_close(napi_env env, napi_callback_info info) {
  n03::args(env, info, 0);
  auto* value = n03::receiver<AuthorityFixture>(env, info, authority_test_tag);
  value->lease.reset(); value->profile.reset();
  napi_value result; n03::check(napi_get_undefined(env, &result)); return result;
}
napi_value authority_test_valid(napi_env env, napi_callback_info info) {
  n03::args(env, info, 0);
  auto* value = n03::receiver<AuthorityFixture>(env, info, authority_test_tag);
  napi_value result; n03::check(napi_create_object(env, &result));
  napi_value profile, lease;
  n03::check(napi_get_boolean(env, n04::valid(value->profile), &profile));
  n03::check(napi_get_boolean(env, n04::valid(value->lease), &lease));
  n03::set(env, result, "profile", profile); n03::set(env, result, "lease", lease); return result;
}
napi_value authority_test_revalidate(napi_env env, napi_callback_info info) {
  n03::args(env, info, 0);
  auto* value = n03::receiver<AuthorityFixture>(env, info, authority_test_tag);
  try { n04::revalidate(value->profile); }
  catch (const n04::AuthorityError& error) { n03::reject(error.code); }
  napi_value result; n03::check(napi_get_undefined(env, &result)); return result;
}
napi_value authority_test_retain(napi_env env, napi_callback_info info) {
  auto args = n03::args(env, info, 2);
  auto value = std::make_unique<AuthorityFixture>();
  try {
    value->profile = n04::retain_profile(env, args[0]);
    value->lease = n04::retain_daemon_lease(env, args[1], value->profile);
  } catch (const n04::AuthorityError& error) { n03::reject(error.code); }
  napi_value result; n03::check(napi_create_object(env, &result));
  n03::check(napi_type_tag_object(env, result, &authority_test_tag));
  napi_property_descriptor methods[] = {
    {"close", nullptr, n03::guard<authority_test_close>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"valid", nullptr, n03::guard<authority_test_valid>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"revalidate", nullptr, n03::guard<authority_test_revalidate>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"readRetainedTest", nullptr, n03::guard<authority_test_read_retained>, nullptr, nullptr, nullptr, napi_default, nullptr}
  };
  n03::check(napi_define_properties(env, result, 4, methods));
  n03::check(napi_wrap(env, result, value.get(), [](napi_env, void* p, void*) { delete static_cast<AuthorityFixture*>(p); }, nullptr, nullptr));
  value.release(); return result;
}
}
void initialize_authority_tests(napi_env env, napi_value exports) {
  napi_value function; n03::check(napi_create_function(env, "retainIpcAuthorityTest", NAPI_AUTO_LENGTH,
    n03::guard<authority_test_retain>, nullptr, &function));
  n03::set(env, exports, "retainIpcAuthorityTest", function);
}
#endif
