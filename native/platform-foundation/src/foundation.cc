#include <node_api.h>
#include <atomic>
#include <cerrno>
#include <cstdint>
#include <cstring>
#include <memory>
#include <string>
#include <vector>
#ifdef _WIN32
#include <windows.h>
#include <aclapi.h>
#include <sddl.h>
#else
#include <fcntl.h>
#include <signal.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <unistd.h>
#ifdef __APPLE__
#include <libproc.h>
#include <sys/sysctl.h>
#else
#include <fstream>
#include <sstream>
#endif
#endif

namespace {
constexpr napi_type_tag process_tag = {0x468c6ab430ca438cULL, 0x9b48dd4b0b1a11f2ULL};
constexpr napi_type_tag lease_tag = {0x8c14a02e6108458bULL, 0x9ba8e195942a101aULL};
std::atomic<unsigned> process_count{0};
std::atomic<unsigned> lease_count{0};

napi_value fail(napi_env env, const char* code) {
  bool pending = false;
  if (napi_is_exception_pending(env, &pending) == napi_ok && !pending) napi_throw_error(env, code, code);
  return nullptr;
}
struct NapiFailure {};
void checked(napi_status status) { if (status != napi_ok) throw NapiFailure{}; }
template<napi_value (*Callback)(napi_env, napi_callback_info)>
napi_value guarded(napi_env env, napi_callback_info info) noexcept {
  try { return Callback(env, info); }
  catch (...) { return fail(env, "native-resource-error"); }
}
napi_value text(napi_env env, const std::string& value) {
  napi_value result = nullptr;
  checked(napi_create_string_utf8(env, value.c_str(), value.size(), &result));
  return result;
}
void set(napi_env env, napi_value target, const char* key, napi_value value) {
  checked(napi_set_named_property(env, target, key, value));
}
std::string string_arg(napi_env env, napi_value arg) {
  napi_valuetype type;
  size_t length = 0;
  if (napi_typeof(env, arg, &type) != napi_ok || type != napi_string ||
      napi_get_value_string_utf8(env, arg, nullptr, 0, &length) != napi_ok || length == 0 || length > 16'384) return {};
  // Reject malformed UTF-16 instead of silently selecting a replacement-character path.
  size_t units = 0;
  if (napi_get_value_string_utf16(env, arg, nullptr, 0, &units) != napi_ok || units > 16'384) return {};
  std::vector<char16_t> utf16(units + 1);
  if (napi_get_value_string_utf16(env, arg, utf16.data(), utf16.size(), &units) != napi_ok) return {};
  for (size_t i = 0; i < units; ++i) {
    const auto c = utf16[i];
    if (c >= 0xD800 && c <= 0xDBFF) {
      if (++i >= units || utf16[i] < 0xDC00 || utf16[i] > 0xDFFF) return {};
    } else if (c >= 0xDC00 && c <= 0xDFFF) return {};
  }
  std::vector<char> buffer(length + 1);
  if (napi_get_value_string_utf8(env, arg, buffer.data(), buffer.size(), &length) != napi_ok) return {};
  std::string value(buffer.data(), length);
  return value.find('\0') == std::string::npos ? value : std::string{};
}
struct Observation { std::string state = "unknown"; std::string birth; };

#ifdef _WIN32
std::wstring wide(const std::string& s) {
  int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, s.data(), static_cast<int>(s.size()), nullptr, 0);
  if (size <= 0) return {};
  std::wstring out(static_cast<size_t>(size), L'\0');
  if (MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, s.data(), static_cast<int>(s.size()), out.data(), size) != size) return {};
  return out;
}
std::string windows_birth(HANDLE handle) {
  FILETIME created{}, exited{}, kernel{}, user{};
  if (!GetProcessTimes(handle, &created, &exited, &kernel, &user)) return {};
  const uint64_t ticks = (static_cast<uint64_t>(created.dwHighDateTime) << 32) | created.dwLowDateTime;
  return "windows-filetime-v1:" + std::to_string(ticks);
}
#else
Observation observe_pid(int pid) {
  Observation out;
#ifdef __APPLE__
  proc_bsdinfo info{};
  errno = 0;
  int bytes = proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, static_cast<int>(sizeof(info)));
  if (bytes != static_cast<int>(sizeof(info))) {
    if (bytes == 0 && errno == ESRCH) out.state = "dead";
    return out;
  }
  char boot[128]{};
  size_t length = sizeof(boot);
  if (sysctlbyname("kern.bootsessionuuid", boot, &length, nullptr, 0) != 0 || length < 2 || length > sizeof(boot)) return out;
  if (strnlen(boot, sizeof(boot)) >= sizeof(boot)) return out;
  out.birth = std::string("darwin-v1:") + boot + ":" + std::to_string(info.pbi_start_tvsec) + ":" + std::to_string(info.pbi_start_tvusec);
#else
  // Linux is a control harness only; production Linux does not use this addon.
  std::ifstream stat("/proc/" + std::to_string(pid) + "/stat");
  std::ifstream boot_file("/proc/sys/kernel/random/boot_id");
  std::string line, boot;
  if (!std::getline(stat, line) || !std::getline(boot_file, boot)) {
    if (kill(pid, 0) == -1 && errno == ESRCH) out.state = "dead";
    return out;
  }
  size_t end = line.rfind(')');
  if (end == std::string::npos || line.size() > 16'384 || boot.size() != 36) return out;
  std::istringstream fields(line.substr(end + 1));
  std::string field;
  if (!(fields >> field)) return out;
  if (field == "Z" || field == "X" || field == "x") return {"dead", {}};
  for (unsigned i = 1; i <= 19; ++i) if (!(fields >> field)) return out;
  if (field.find_first_not_of("0123456789") != std::string::npos) return out;
  out.birth = "linux-v1:" + boot + ":" + field;
#endif
  out.state = "alive";
  return out;
}
#endif

struct Process {
  bool closed = false;
  bool counted = false;
  int pid;
  Observation initial;
#ifdef _WIN32
  HANDLE handle = nullptr;
#endif
  explicit Process(int value) : pid(value) {}
  void initialize() {
#ifdef _WIN32
    handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, FALSE, static_cast<DWORD>(pid));
    if (handle == nullptr) {
      if (GetLastError() == ERROR_INVALID_PARAMETER) initial.state = "dead";
    } else {
      initial.birth = windows_birth(handle);
      if (!initial.birth.empty()) initial.state = "alive";
    }
#else
    initial = observe_pid(pid);
#endif
  }
  void close() {
    if (closed) return;
    closed = true;
#ifdef _WIN32
    if (handle != nullptr) { CloseHandle(handle); handle = nullptr; }
#endif
    if (counted) --process_count;
  }
  ~Process() { close(); }
  Observation snapshot() const {
    if (closed) return {"closed", {}};
    if (initial.birth.empty()) return initial; // Never adopt a process that appeared later.
#ifdef _WIN32
    DWORD state = WaitForSingleObject(handle, 0);
    if (state == WAIT_OBJECT_0) return {"dead", initial.birth};
    if (state == WAIT_TIMEOUT && windows_birth(handle) == initial.birth) return {"alive", initial.birth};
    return {"unknown", initial.birth};
#else
    Observation current = observe_pid(pid);
    if (current.state == "dead" || (!current.birth.empty() && current.birth != initial.birth)) return {"dead", initial.birth};
    return {current.birth == initial.birth ? "alive" : "unknown", initial.birth};
#endif
  }
};

struct Lease {
  bool closed = false;
  bool counted = false;
  std::string identity;
#ifdef _WIN32
  HANDLE file = INVALID_HANDLE_VALUE;
  std::vector<HANDLE> parents;
#else
  int file = -1;
  std::vector<int> parents;
#endif
  void close() {
    if (closed) return;
    closed = true;
#ifdef _WIN32
    if (file != INVALID_HANDLE_VALUE) CloseHandle(file);
    for (auto h : parents) CloseHandle(h);
#else
    if (file >= 0) ::close(file);
    for (auto fd : parents) ::close(fd);
#endif
    if (counted) --lease_count;
  }
  ~Lease() { close(); }
};

#ifdef _WIN32
struct LocalMemory { void* value = nullptr; ~LocalMemory() { if (value) LocalFree(value); } };
struct Token {
  HANDLE handle = nullptr;
  std::vector<unsigned char> data;
  ~Token() { if (handle) CloseHandle(handle); }
  PSID sid() {
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &handle)) return nullptr;
    DWORD size = 0;
    GetTokenInformation(handle, TokenUser, nullptr, 0, &size);
    if (size == 0 || size > 64 * 1024) return nullptr;
    data.resize(size);
    if (!GetTokenInformation(handle, TokenUser, data.data(), size, &size)) return nullptr;
    return reinterpret_cast<TOKEN_USER*>(data.data())->User.Sid;
  }
};
bool private_acl(HANDLE handle, PSID owner) {
  PSID actual = nullptr;
  PACL dacl = nullptr;
  PSECURITY_DESCRIPTOR descriptor = nullptr;
  if (GetSecurityInfo(handle, SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
      &actual, nullptr, &dacl, nullptr, &descriptor) != ERROR_SUCCESS) return false;
  LocalMemory memory{descriptor};
  if (!actual || !EqualSid(actual, owner) || !dacl) return false;
  SECURITY_DESCRIPTOR_CONTROL control = 0;
  DWORD revision = 0;
  if (!GetSecurityDescriptorControl(descriptor, &control, &revision) || !(control & SE_DACL_PROTECTED)) return false;
  BYTE system[SECURITY_MAX_SID_SIZE]{};
  DWORD bytes = sizeof(system);
  if (!CreateWellKnownSid(WinLocalSystemSid, nullptr, system, &bytes)) return false;
  bool owner_access = false;
  for (DWORD i = 0; i < dacl->AceCount; ++i) {
    void* raw = nullptr;
    if (!GetAce(dacl, i, &raw)) return false;
    auto ace = static_cast<ACCESS_ALLOWED_ACE*>(raw);
    if (ace->Header.AceType != ACCESS_ALLOWED_ACE_TYPE) return false;
    PSID sid = &ace->SidStart;
    if (!EqualSid(sid, owner) && !EqualSid(sid, system)) return false;
    if (EqualSid(sid, owner) && !(ace->Header.AceFlags & INHERIT_ONLY_ACE)) owner_access = true;
  }
  return owner_access;
}
const char* lock(Lease& lease, const std::string& input) {
  std::wstring path = wide(input);
  if (path.size() < 3 || path[1] != L':' || path[2] != L'\\' ||
      !((path[0] >= L'A' && path[0] <= L'Z') || (path[0] >= L'a' && path[0] <= L'z')) ||
      path.find(L'/', 0) != std::wstring::npos || path.find(L':', 2) != std::wstring::npos) return "invalid-directory";
  if (path.back() == L'\\') path.pop_back();
  // A volume root has no private final component; never skip the parent checks.
  if (path.size() < 4) return "invalid-directory";
  Token token;
  PSID sid = token.sid();
  if (!sid) return "ownership-unavailable";
  size_t start = 3;
  while (start <= path.size()) {
    size_t end = path.find(L'\\', start);
    if (end == std::wstring::npos) end = path.size();
    const auto component = path.substr(start, end - start);
    if (component.empty() || component == L"." || component == L".." || component.back() == L'.' || component.back() == L' ') return "invalid-directory";
    const auto prefix = path.substr(0, end);
    HANDLE directory = CreateFileW(prefix.c_str(), FILE_READ_ATTRIBUTES | READ_CONTROL,
      FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING,
      FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
    if (directory == INVALID_HANDLE_VALUE) return "directory-unavailable";
    try { lease.parents.push_back(directory); }
    catch (...) { CloseHandle(directory); throw; }
    BY_HANDLE_FILE_INFORMATION info{};
    if (!GetFileInformationByHandle(directory, &info) || !(info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) ||
        (info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT)) return "unsafe-directory";
    if (end == path.size() && !private_acl(directory, sid)) return "unsafe-directory";
    if (end == path.size()) break;
    start = end + 1;
  }
  LPWSTR sid_string = nullptr;
  if (!ConvertSidToStringSidW(sid, &sid_string)) return "ownership-unavailable";
  LocalMemory sid_memory{sid_string};
  std::wstring sddl = L"O:" + std::wstring(sid_string) + L"D:P(A;;FA;;;" + sid_string + L")(A;;FA;;;SY)";
  PSECURITY_DESCRIPTOR descriptor = nullptr;
  if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.c_str(), SDDL_REVISION_1, &descriptor, nullptr)) return "ownership-unavailable";
  LocalMemory security_memory{descriptor};
  SECURITY_ATTRIBUTES security{sizeof(SECURITY_ATTRIBUTES), descriptor, FALSE};
  const auto filename = path + L"\\daemon.lock";
  lease.file = CreateFileW(filename.c_str(), GENERIC_READ | GENERIC_WRITE | READ_CONTROL,
    FILE_SHARE_READ | FILE_SHARE_WRITE, &security, OPEN_ALWAYS, FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
  if (lease.file == INVALID_HANDLE_VALUE) return "lock-unavailable";
  BY_HANDLE_FILE_INFORMATION info{};
  if (!GetFileInformationByHandle(lease.file, &info) ||
      (info.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DIRECTORY)) ||
      info.nNumberOfLinks != 1 || !private_acl(lease.file, sid)) return "unsafe-lock";
  OVERLAPPED overlap{};
  if (!LockFileEx(lease.file, LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, &overlap)) {
    return GetLastError() == ERROR_LOCK_VIOLATION ? "lease-busy" : "lock-unavailable";
  }
  lease.identity = std::to_string(info.dwVolumeSerialNumber) + ":" + std::to_string(info.nFileIndexHigh) + ":" + std::to_string(info.nFileIndexLow);
  return nullptr;
}
#else
const char* lock(Lease& lease, const std::string& path) {
  if (path.empty() || path[0] != '/') return "invalid-directory";
  int directory = open("/", O_RDONLY | O_DIRECTORY | O_CLOEXEC);
  if (directory < 0) return "directory-unavailable";
  try { lease.parents.push_back(directory); }
  catch (...) { ::close(directory); throw; }
  size_t start = 1;
  while (start < path.size()) {
    size_t end = path.find('/', start);
    if (end == std::string::npos) end = path.size();
    std::string component = path.substr(start, end - start);
    if (component.empty() || component == "." || component == "..") return "invalid-directory";
    int next = openat(directory, component.c_str(), O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (next < 0) return "directory-unavailable";
    try { lease.parents.push_back(next); }
    catch (...) { ::close(next); throw; }
    directory = next;
    struct stat info{};
    if (fstat(directory, &info) != 0 || !S_ISDIR(info.st_mode) ||
        (info.st_uid != geteuid() && info.st_uid != 0) ||
        ((info.st_mode & 0022) && !(info.st_uid == 0 && (info.st_mode & S_ISVTX)))) return "unsafe-directory";
    if (end == path.size() && (info.st_uid != geteuid() || (info.st_mode & 0077))) return "unsafe-directory";
    start = end + 1;
  }
  // Do not let a trailing slash skip the final directory's stricter check.
  struct stat parent{};
  if (fstat(directory, &parent) != 0 || parent.st_uid != geteuid() || (parent.st_mode & 0077)) return "unsafe-directory";
  lease.file = openat(directory, "daemon.lock", O_CREAT | O_RDWR | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK, 0600);
  if (lease.file < 0) return "lock-unavailable";
  struct stat info{};
  if (fstat(lease.file, &info) != 0 || !S_ISREG(info.st_mode) || info.st_uid != geteuid() ||
      (info.st_mode & 0077) || info.st_nlink != 1) return "unsafe-lock";
  if (flock(lease.file, LOCK_EX | LOCK_NB) != 0) return errno == EWOULDBLOCK || errno == EAGAIN ? "lease-busy" : "lock-unavailable";
  lease.identity = std::to_string(info.st_dev) + ":" + std::to_string(info.st_ino);
  return nullptr;
}
#endif

template<typename T> T* unwrap(napi_env env, napi_callback_info info, const napi_type_tag& tag) {
  napi_value self;
  size_t count = 0;
  bool matches = false;
  void* pointer = nullptr;
  if (napi_get_cb_info(env, info, &count, nullptr, &self, nullptr) != napi_ok ||
      napi_check_object_type_tag(env, self, &tag, &matches) != napi_ok || !matches ||
      napi_unwrap(env, self, &pointer) != napi_ok || !pointer) { fail(env, "invalid-receiver"); return nullptr; }
  return static_cast<T*>(pointer);
}
napi_value close_process(napi_env env, napi_callback_info info) {
  Process* value = unwrap<Process>(env, info, process_tag);
  if (!value) return nullptr;
  value->close();
  napi_value result = nullptr; checked(napi_get_undefined(env, &result)); return result;
}
napi_value snapshot(napi_env env, napi_callback_info info) {
  Process* value = unwrap<Process>(env, info, process_tag);
  if (!value) return nullptr;
  const auto observation = value->snapshot();
  napi_value result = nullptr, birth = nullptr;
  checked(napi_create_object(env, &result)); checked(napi_get_null(env, &birth));
  if (!observation.birth.empty()) birth = text(env, observation.birth);
  set(env, result, "state", text(env, observation.state)); set(env, result, "birth", birth);
  return result;
}
napi_value close_lease(napi_env env, napi_callback_info info) {
  Lease* value = unwrap<Lease>(env, info, lease_tag);
  if (!value) return nullptr;
  value->close();
  napi_value result = nullptr; checked(napi_get_undefined(env, &result)); return result;
}
napi_value open_process(napi_env env, napi_callback_info info) {
  napi_value args[2]; size_t count = 2;
  if (napi_get_cb_info(env, info, &count, args, nullptr, nullptr) != napi_ok || count != 1) return fail(env, "invalid-pid");
  napi_valuetype type; double pid = 0;
  if (napi_typeof(env, args[0], &type) != napi_ok || type != napi_number ||
      napi_get_value_double(env, args[0], &pid) != napi_ok || !(pid > 0 && pid <= 2147483647.0) || pid != static_cast<int>(pid)) return fail(env, "invalid-pid");
  auto value = std::make_unique<Process>(static_cast<int>(pid));
  if (process_count.fetch_add(1) >= 256) { --process_count; return fail(env, "process-limit"); }
  value->counted = true;
  value->initialize();
  napi_value result = nullptr; checked(napi_create_object(env, &result));
  checked(napi_type_tag_object(env, result, &process_tag));
  napi_property_descriptor methods[] = {
    {"snapshot", nullptr, guarded<snapshot>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"close", nullptr, guarded<close_process>, nullptr, nullptr, nullptr, napi_default, nullptr}
  };
  checked(napi_define_properties(env, result, 2, methods));
  checked(napi_wrap(env, result, value.get(), [](napi_env, void* p, void*) { delete static_cast<Process*>(p); }, nullptr, nullptr));
  value.release();
  return result;
}
napi_value acquire_lease(napi_env env, napi_callback_info info) {
  napi_value args[2]; size_t count = 2;
  if (napi_get_cb_info(env, info, &count, args, nullptr, nullptr) != napi_ok || count != 1) return fail(env, "invalid-directory");
  const std::string path = string_arg(env, args[0]);
  if (path.empty()) return fail(env, "invalid-directory");
  auto value = std::make_unique<Lease>();
  if (lease_count.fetch_add(1) >= 64) { --lease_count; return fail(env, "lease-limit"); }
  value->counted = true;
  const char* error = lock(*value, path);
  if (error) return fail(env, error);
  napi_value result = nullptr; checked(napi_create_object(env, &result));
  checked(napi_type_tag_object(env, result, &lease_tag));
  napi_property_descriptor methods[] = {
    {"close", nullptr, guarded<close_lease>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"identity", nullptr, nullptr, nullptr, nullptr, text(env, value->identity), napi_enumerable, nullptr}
  };
  checked(napi_define_properties(env, result, 2, methods));
  checked(napi_wrap(env, result, value.get(), [](napi_env, void* p, void*) { delete static_cast<Lease*>(p); }, nullptr, nullptr));
  value.release();
  return result;
}
napi_value init(napi_env env, napi_value exports) {
  napi_property_descriptor methods[] = {
    {"openProcess", nullptr, guarded<open_process>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"acquireLease", nullptr, guarded<acquire_lease>, nullptr, nullptr, nullptr, napi_default, nullptr}
  };
  checked(napi_define_properties(env, exports, 2, methods));
  return exports;
}
napi_value guarded_init(napi_env env, napi_value exports) noexcept {
  try { return init(env, exports); }
  catch (...) { return fail(env, "native-resource-error"); }
}
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, guarded_init)
