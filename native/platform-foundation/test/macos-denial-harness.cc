// Test-only diagnostic: no sandbox API is linked into the addon or this executable.
#include <atomic>
#include <cerrno>
#include <cstdint>
#include <cstring>
#include <iostream>
#include <stdexcept>
#include <string>
#include <signal.h>
#include <unistd.h>
#ifdef __APPLE__
#include <libproc.h>
#include <sys/sysctl.h>
#else
#include <fstream>
#include <sstream>
#endif
namespace {
std::atomic<unsigned> process_count{0};
#include "../src/process.h"
void check(bool ok) { if (!ok) throw std::runtime_error("macos-denial-diagnostic-failed"); }
}
int main(int argc, char** argv) {
  try {
    check(argc == 3);
    const std::string mode(argv[1]), input(argv[2]);
    check(mode == "baseline" || mode == "denied");
    check(!input.empty() && input.size() <= 10 && input.find_first_not_of("0123456789") == std::string::npos);
    const auto parsed = std::stoull(input);
    check(parsed > 0 && parsed <= 2147483647ULL && parsed != static_cast<unsigned long long>(getpid()));
    const int pid = static_cast<int>(parsed);
    int raw_bytes = 0, raw_error = 0;
#ifdef __APPLE__
    proc_bsdinfo info{};
    errno = 0;
    raw_bytes = proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, static_cast<int>(sizeof(info)));
    raw_error = errno;
    std::cerr << "raw proc_pidinfo bytes=" << raw_bytes << " errno=" << raw_error << "\n";
    if (mode == "denied") check(raw_bytes == 0 && (raw_error == EPERM || raw_error == EACCES));
    else check(raw_bytes == static_cast<int>(sizeof(info)) && raw_error == 0);
#else
    // Local control can verify shared native baseline logic only, never macOS denial.
    check(mode == "baseline");
#endif
    Process witness(pid);
    witness.initialize();
    const auto first = witness.snapshot(), second = witness.snapshot();
    if (mode == "denied") {
      check(first.state == "unknown" && first.birth.empty() && second.state == "unknown" && second.birth.empty());
      std::cout << "{\"mode\":\"denied\",\"raw_bytes\":" << raw_bytes << ",\"raw_errno\":" << raw_error
        << ",\"snapshots\":[{\"state\":\"unknown\",\"birth\":null},{\"state\":\"unknown\",\"birth\":null}]}\n";
    } else {
      check(first.state == "alive" && !first.birth.empty() && first.state == second.state && first.birth == second.birth);
      check(first.birth.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:-") == std::string::npos);
      std::cout << "{\"mode\":\"baseline\",\"birth\":\"" << first.birth << "\",\"raw_bytes\":" << raw_bytes
        << ",\"raw_errno\":" << raw_error << "}\n";
    }
    return 0;
  } catch (...) {
    std::cerr << "macos-denial-diagnostic-failed\n";
    return 1;
  }
}
