// Private pure-OS process logic shared by the addon and its isolated native tests.
// Include inside the caller's private namespace after defining process_count.
struct Observation { std::string state = "unknown"; std::string birth; };

#ifdef _WIN32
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

