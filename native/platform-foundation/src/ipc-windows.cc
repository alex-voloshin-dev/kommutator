#ifdef _WIN32
#include "ipc-reactor.h"
#include <windows.h>
#include <aclapi.h>
#include <sddl.h>
#include <bcrypt.h>
#include <algorithm>
#include <limits>
#include <utility>

namespace n04 {
namespace {
constexpr size_t channel_cap = 256, operation_cap = 64;
constexpr DWORD client_access = FILE_READ_DATA | FILE_READ_ATTRIBUTES | FILE_READ_EA |
  READ_CONTROL | SYNCHRONIZE | FILE_WRITE_DATA | FILE_WRITE_ATTRIBUTES;
constexpr DWORD server_access = FILE_GENERIC_READ | FILE_GENERIC_WRITE;
static_assert((client_access & (FILE_CREATE_PIPE_INSTANCE | WRITE_DAC | WRITE_OWNER | GENERIC_WRITE)) == 0);
std::atomic<size_t> pipe_count{0};
struct Local {
  void* value = nullptr;
  ~Local() { if (value) LocalFree(value); }
};
struct Pipe {
  HANDLE handle = INVALID_HANDLE_VALUE;
  HANDLE port = nullptr;
  uint64_t generation = 1;
  bool reserved = true;
  Pipe() {
    size_t count = pipe_count.load();
    do { if (count >= channel_cap) throw AuthorityError{"resource-limit"}; }
    while (!pipe_count.compare_exchange_weak(count, count + 1));
  }
  ~Pipe() {
    if (handle != INVALID_HANDLE_VALUE) CloseHandle(handle);
    if (reserved) --pipe_count;
  }
  bool close() noexcept {
    if (handle == INVALID_HANDLE_VALUE) return true;
    if (!CloseHandle(handle)) return false;
    handle = INVALID_HANDLE_VALUE;
    if (reserved) { --pipe_count; reserved = false; }
    return true;
  }
};
std::wstring wide_ascii(const std::string& input) {
  if (input.size() > 16384) throw AuthorityError{"profile-unsafe"};
  std::wstring output;
  for (unsigned char c : input) {
    if (c < 32 || c > 126) throw AuthorityError{"profile-unsafe"};
    output.push_back(static_cast<wchar_t>(c));
  }
  return output;
}
std::string sid_text(PSID sid) {
  LPWSTR text = nullptr;
  if (!sid || !IsValidSid(sid) || !ConvertSidToStringSidW(sid, &text)) throw AuthorityError{"peer-unverified"};
  Local memory{text};
  std::string result;
  for (size_t i = 0; text[i]; ++i) {
    if (i >= 256 || text[i] > 127) throw AuthorityError{"peer-unverified"};
    result.push_back(static_cast<char>(text[i]));
  }
  return result;
}
void verify_security(HANDLE handle, const std::string& principal) {
  PSID owner = nullptr;
  PACL acl = nullptr;
  PSECURITY_DESCRIPTOR descriptor = nullptr;
  if (GetSecurityInfo(handle, SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
      &owner, nullptr, &acl, nullptr, &descriptor) != ERROR_SUCCESS) throw AuthorityError{"peer-unverified"};
  Local memory{descriptor};
  SECURITY_DESCRIPTOR_CONTROL control{};
  DWORD revision = 0;
  if (!owner || !acl || !IsValidAcl(acl) || sid_text(owner) != principal ||
      !GetSecurityDescriptorControl(descriptor, &control, &revision) ||
      !(control & SE_DACL_PROTECTED) || acl->AceCount != 2) throw AuthorityError{"peer-unverified"};
  bool user = false, system = false;
  for (DWORD i = 0; i < acl->AceCount; ++i) {
    void* raw = nullptr;
    if (!GetAce(acl, i, &raw)) throw AuthorityError{"peer-unverified"};
    auto* header = static_cast<ACE_HEADER*>(raw);
    if (header->AceType != ACCESS_ALLOWED_ACE_TYPE || header->AceFlags != 0 ||
        header->AceSize < sizeof(ACCESS_ALLOWED_ACE)) throw AuthorityError{"peer-unverified"};
    auto* ace = static_cast<ACCESS_ALLOWED_ACE*>(raw);
    const auto sid = sid_text(&ace->SidStart);
    if (!user && sid == principal && ace->Mask == server_access) user = true;
    else if (!system && sid == "S-1-5-18" && ace->Mask == FILE_ALL_ACCESS) system = true;
    else throw AuthorityError{"peer-unverified"};
  }
  if (!user || !system) throw AuthorityError{"peer-unverified"};
}
std::string json_string(const std::string& input) {
  if (input.empty() || input.size() > 16384) throw AuthorityError{"profile-unsafe"};
  std::string output = "\"";
  for (unsigned char c : input) {
    if (c < 32 || c > 126) throw AuthorityError{"profile-unsafe"};
    if (c == '"' || c == '\\') output.push_back('\\');
    output.push_back(static_cast<char>(c));
  }
  return output + '"';
}
std::wstring pipe_name(const ScopeSnapshot& scope) {
  if (scope.platform != "win32" || scope.environment != "windows") throw AuthorityError{"profile-unsafe"};
  const auto body = "[\"native-ipc-v1\"," + json_string(scope.environment) + "," +
    json_string(scope.principal) + "," + json_string(scope.profile_id) + "," + json_string(scope.directory_identity) + "]";
  struct Algorithm {
    BCRYPT_ALG_HANDLE handle = nullptr;
    ~Algorithm() { if (handle) BCryptCloseAlgorithmProvider(handle, 0); }
  } algorithm;
  if (BCryptOpenAlgorithmProvider(&algorithm.handle, BCRYPT_SHA256_ALGORITHM, nullptr, 0) != 0)
    throw AuthorityError{"io-unavailable"};
  std::array<unsigned char, 32> digest{};
  if (BCryptHash(algorithm.handle, nullptr, 0,
      reinterpret_cast<PUCHAR>(const_cast<char*>(body.data())), static_cast<ULONG>(body.size()),
      digest.data(), static_cast<ULONG>(digest.size())) != 0) throw AuthorityError{"io-unavailable"};
  std::wstring name = L"\\\\.\\pipe\\kommutator-native-v1-";
  constexpr wchar_t hex[] = L"0123456789abcdef";
  for (auto byte : digest) { name.push_back(hex[byte >> 4]); name.push_back(hex[byte & 15]); }
  return name;
}
std::shared_ptr<Pipe> server_pipe(const std::wstring& name, const std::string& principal, bool first) {
  auto pipe = std::make_shared<Pipe>();
  Local security;
  const auto sid = wide_ascii(principal);
  const auto sddl = L"O:" + sid + L"D:P(A;;0x12019f;;;" + sid + L")(A;;FA;;;SY)";
  if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.c_str(), SDDL_REVISION_1,
      reinterpret_cast<PSECURITY_DESCRIPTOR*>(&security.value), nullptr)) throw AuthorityError{"profile-unsafe"};
  SECURITY_ATTRIBUTES attributes{sizeof(SECURITY_ATTRIBUTES), security.value, FALSE};
  pipe->handle = CreateNamedPipeW(name.c_str(), PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED |
    (first ? FILE_FLAG_FIRST_PIPE_INSTANCE : 0), PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT |
    PIPE_REJECT_REMOTE_CLIENTS, PIPE_UNLIMITED_INSTANCES, static_cast<DWORD>(chunk_limit),
    static_cast<DWORD>(chunk_limit), 0, &attributes);
  if (pipe->handle == INVALID_HANDLE_VALUE) {
    const auto error = GetLastError();
    throw AuthorityError{first && error == ERROR_ACCESS_DENIED ? "endpoint-in-use" : "io-unavailable"};
  }
  verify_security(pipe->handle, principal);
  return pipe;
}
bool disconnected(DWORD error) {
  return error == ERROR_BROKEN_PIPE || error == ERROR_PIPE_NOT_CONNECTED || error == ERROR_NO_DATA;
}
}

struct NativeEndpoint {
  std::shared_ptr<ProfileAuthority> profile;
  std::shared_ptr<Pipe> first;
  std::wstring name;
  std::string principal;
  size_t channels = 0;
  bool first_available = true, closing = false, failed = false;
};
struct NativeChannel {
  struct Operation {
    OVERLAPPED overlapped{};
    bool pending = false, done = false;
    IoResult result{};
    const void* buffer = nullptr;
    size_t size = 0;
  } accept, input, output;
  std::shared_ptr<Pipe> pipe;
  std::shared_ptr<NativeEndpoint> endpoint;
  uint64_t id = 0, generation = 0;
  bool first = false, server = false, connected = false;
  bool read_interest = false, write_interest = false, retired = false, cleanup_failed = false;
  std::atomic<bool> cancelled{false};
  RetireResult retirement = RetireResult::pending;
};

namespace {
class WindowsReactor final : public PlatformReactor {
  HANDLE port_ = nullptr;
  std::array<std::shared_ptr<NativeChannel>, channel_cap> channels_{};
  size_t pending_ = 0, cursor_ = 0;
  Deadline scan_at_{};
  std::atomic<bool> wake_pending_{false};
  bool completion_yielded_ = false;
  void attach(const std::shared_ptr<NativeChannel>& channel, uint64_t id) {
    if (!channel || !channel->pipe || channel->retired || channel->cancelled ||
        channel->pipe->handle == INVALID_HANDLE_VALUE ||
        channel->generation != channel->pipe->generation) throw AuthorityError{"closed"};
    if (channel->id && channel->id != id) throw AuthorityError{"closed"};
    bool known = false;
    size_t vacant = channel_cap;
    for (size_t i = 0; i < channel_cap; ++i) {
      if (channels_[i] == channel) known = true;
      if (!channels_[i] && vacant == channel_cap) vacant = i;
    }
    if (!known && vacant == channel_cap) throw AuthorityError{"resource-limit"};
    if (channel->pipe->port && channel->pipe->port != port_) throw AuthorityError{"closed"};
    if (!channel->pipe->port) {
      if (!CreateIoCompletionPort(channel->pipe->handle, port_, 0, 0)) throw AuthorityError{"io-unavailable"};
      channel->pipe->port = port_;
    }
    channel->id = id;
    if (!known) channels_[vacant] = channel;
  }
  bool begin(NativeChannel::Operation& operation, const void* buffer, size_t size) {
    if (pending_ == operation_cap) return false;
    operation.overlapped = {};
    operation.buffer = buffer;
    operation.size = size;
    operation.pending = true;
    operation.done = false;
    ++pending_;
    return true;
  }
  void finish(NativeChannel::Operation& operation, IoResult result) noexcept {
    operation.pending = false;
    operation.done = true;
    operation.result = result;
    --pending_;
  }
  static IoResult harvest(NativeChannel::Operation& operation) noexcept {
    if (operation.pending) return {IoResult::pending};
    if (!operation.done) return {IoResult::again};
    operation.done = false;
    operation.buffer = nullptr;
    return operation.result;
  }
  static ReadyEvent& event(std::vector<ReadyEvent>& events, uint64_t id) {
    for (auto& item : events) if (item.id == id) return item;
    events.push_back(ReadyEvent{id});
    return events.back();
  }
  void completion(OVERLAPPED* overlapped, DWORD bytes, DWORD error, Deadline observed_at, std::vector<ReadyEvent>& events) {
    for (const auto& channel : channels_) {
      if (!channel) continue;
      NativeChannel::Operation* operation = nullptr;
      if (&channel->accept.overlapped == overlapped) operation = &channel->accept;
      else if (&channel->input.overlapped == overlapped) operation = &channel->input;
      else if (&channel->output.overlapped == overlapped) operation = &channel->output;
      if (!operation) continue;
      // A stable slot is never reused before its one actual IOCP packet is drained.
      if (!operation->pending) throw AuthorityError{"io-unavailable"};
      IoResult result{error == ERROR_SUCCESS ? IoResult::complete : IoResult::failed,
        static_cast<size_t>(bytes)};
      if (operation == &channel->input && disconnected(error)) result.kind = IoResult::eof;
      if (operation == &channel->accept && error == ERROR_SUCCESS) {
        channel->connected = true;
        result.observed_at = observed_at;
      }
      finish(*operation, result);
      if (!channel->cancelled) {
        auto& ready = event(events, channel->id);
        if (operation == &channel->accept) ready.accept_done = true;
        else if (operation == &channel->input) ready.read_done = true;
        else ready.write_done = true;
      }
      return;
    }
    throw AuthorityError{"io-unavailable"};
  }
 public:
  WindowsReactor() {
    port_ = CreateIoCompletionPort(INVALID_HANDLE_VALUE, nullptr, 0, 1);
    if (!port_) throw AuthorityError{"io-unavailable"};
  }
  ~WindowsReactor() override {
    // Common owns this reactor AND caller buffers on its asynchronous cleanup
    // thread until all work is reaped. This allocation-free defensive drain also
    // handles unwinding on that thread: no callback, host termination, timeout
    // release or reuse of kernel-reachable storage. A stalled kernel can keep
    // cleanup pending indefinitely; destruction must never run on the JS thread.
    for (const auto& channel : channels_) if (channel) cancel(channel);
    while (pending_) {
      DWORD bytes = 0;
      ULONG_PTR key = 0;
      OVERLAPPED* overlapped = nullptr;
      GetQueuedCompletionStatus(port_, &bytes, &key, &overlapped, 10);
      if (!overlapped) { Sleep(10); continue; }
      for (const auto& channel : channels_) {
        if (!channel) continue;
        for (auto* operation : {&channel->accept, &channel->input, &channel->output}) {
          if (&operation->overlapped == overlapped && operation->pending)
            finish(*operation, {IoResult::failed});
        }
      }
    }
    CloseHandle(port_);
  }
  void wake() noexcept override {
    if (!wake_pending_.exchange(true) && !PostQueuedCompletionStatus(port_, 0, 0, nullptr))
      wake_pending_.store(false);
  }
  std::vector<ReadyEvent> wait() override {
    std::vector<ReadyEvent> events;
    events.reserve(channel_cap);
    const auto now = Clock::now();
    const auto remaining = scan_at_ > now ? std::chrono::duration_cast<std::chrono::milliseconds>(scan_at_ - now).count() + 1 : 0;
    DWORD delay = static_cast<DWORD>(std::min<int64_t>(10, remaining));
    for (size_t i = 0; i < operation_cap; ++i) {
      DWORD bytes = 0;
      ULONG_PTR key = 0;
      OVERLAPPED* overlapped = nullptr;
      const auto success = GetQueuedCompletionStatus(port_, &bytes, &key, &overlapped, i == 0 ? delay : 0);
      const auto error = success ? ERROR_SUCCESS : GetLastError();
      if (!overlapped) {
        if (!success && error != WAIT_TIMEOUT) throw AuthorityError{"io-unavailable"};
        if (!success) break;
        wake_pending_.store(false);
        continue;
      }
      completion(overlapped, bytes, error, Clock::now(), events);
    }
    // Yield a completion batch to common before scanning. On the following
    // pass drain IOCP first, then permit the due scan even under continuous
    // completions, so busy writers cannot indefinitely starve idle-peer reads.
    if (!events.empty() && !completion_yielded_) {
      completion_yielded_ = true;
      return events;
    }
    if (Clock::now() >= scan_at_) {
      completion_yielded_ = false;
      scan_at_ = Clock::now() + std::chrono::milliseconds(10);
      for (size_t i = 0; i < channel_cap; ++i) {
        const auto& channel = channels_[(cursor_ + i) % channel_cap];
        if (!channel || channel->cancelled || !channel->connected) continue;
        if (channel->write_interest && !channel->output.pending)
          event(events, channel->id).writable = true;
        if (!channel->read_interest || channel->input.pending) continue;
        DWORD available = 0;
        if (PeekNamedPipe(channel->pipe->handle, nullptr, 0, nullptr, &available, nullptr)) {
          if (available) event(events, channel->id).readable = true;
        } else {
          const auto error = GetLastError();
          auto& ready = event(events, channel->id);
          ready.readable = true;
          ready.eof = disconnected(error);
        }
      }
      cursor_ = (cursor_ + 1) % channel_cap;
    }
    return events;
  }
  void watch(const std::shared_ptr<NativeChannel>& channel, uint64_t id, bool read, bool write) override {
    attach(channel, id);
    channel->read_interest = read;
    channel->write_interest = write;
  }
  void unwatch(const std::shared_ptr<NativeChannel>& channel) noexcept override {
    channel->read_interest = channel->write_interest = false;
  }
  IoResult connect_result(const std::shared_ptr<NativeChannel>&, bool) override { return {IoResult::complete}; }
  IoResult post_accept(const std::shared_ptr<NativeChannel>& channel, uint64_t id) override {
    attach(channel, id);
    if (!channel->server || channel->connected || channel->accept.pending || channel->accept.done)
      return {IoResult::failed};
    if (!begin(channel->accept, nullptr, 0)) throw AuthorityError{"resource-limit"};
    if (ConnectNamedPipe(channel->pipe->handle, &channel->accept.overlapped)) return {IoResult::pending};
    const auto error = GetLastError();
    if (error == ERROR_IO_PENDING) return {IoResult::pending};
    IoResult result{IoResult::failed};
    if (error == ERROR_PIPE_CONNECTED) {
      channel->connected = true;
      result = {IoResult::complete, 0, Clock::now()};
    }
    // PIPE_CONNECTED means no pending ConnectNamedPipe request and no IOCP packet.
    finish(channel->accept, result);
    return harvest(channel->accept);
  }
  IoResult accept_result(const std::shared_ptr<NativeChannel>& channel) override {
    return harvest(channel->accept);
  }
  IoResult read(const std::shared_ptr<NativeChannel>& channel, unsigned char* bytes, size_t size) override {
    auto& operation = channel->input;
    if (operation.pending || operation.done) {
      if (operation.buffer != bytes || operation.size != size) throw AuthorityError{"invalid-argument"};
      return harvest(operation);
    }
    if (!bytes || size == 0 || size > chunk_limit) throw AuthorityError{"invalid-argument"};
    if (channel->cancelled || !channel->connected || channel->retired) return {IoResult::failed};
    attach(channel, channel->id);
    DWORD available = 0;
    if (!PeekNamedPipe(channel->pipe->handle, nullptr, 0, nullptr, &available, nullptr))
      return {disconnected(GetLastError()) ? IoResult::eof : IoResult::failed};
    if (!available) return {IoResult::again};
    if (!begin(operation, bytes, size)) throw AuthorityError{"resource-limit"};
    DWORD count = 0;
    if (ReadFile(channel->pipe->handle, bytes, static_cast<DWORD>(std::min<size_t>(available, size)),
        &count, &operation.overlapped)) return {IoResult::pending};
    const auto error = GetLastError();
    if (error == ERROR_IO_PENDING) return {IoResult::pending};
    finish(operation, {disconnected(error) ? IoResult::eof : IoResult::failed});
    return harvest(operation);
  }
  IoResult write(const std::shared_ptr<NativeChannel>& channel, const unsigned char* bytes, size_t size) override {
    auto& operation = channel->output;
    if (operation.pending || operation.done) {
      if (operation.buffer != bytes || operation.size != size) throw AuthorityError{"invalid-argument"};
      return harvest(operation);
    }
    if (!bytes || size == 0 || size > chunk_limit) throw AuthorityError{"invalid-argument"};
    if (channel->cancelled || !channel->connected || channel->retired) return {IoResult::failed};
    attach(channel, channel->id);
    if (!begin(operation, bytes, size)) throw AuthorityError{"resource-limit"};
    DWORD count = 0;
    if (WriteFile(channel->pipe->handle, bytes, static_cast<DWORD>(size), &count, &operation.overlapped))
      return {IoResult::pending};
    const auto error = GetLastError();
    if (error == ERROR_IO_PENDING) return {IoResult::pending};
    finish(operation, {IoResult::failed});
    return harvest(operation);
  }
  void cancel(const std::shared_ptr<NativeChannel>& channel) noexcept override {
    channel->cancelled = true;
    unwatch(channel);
    for (auto* operation : {&channel->accept, &channel->input, &channel->output}) {
      if (operation->pending) CancelIoEx(channel->pipe->handle, &operation->overlapped);
    }
  }
  bool reaped(const std::shared_ptr<NativeChannel>& channel) const noexcept override {
    return !channel->accept.pending && !channel->input.pending && !channel->output.pending;
  }
  RetireResult retire(const std::shared_ptr<NativeChannel>& channel) noexcept override {
    if (channel->cleanup_failed) return RetireResult::failed;
    if (channel->retired) return channel->retirement;
    cancel(channel);
    if (!reaped(channel)) return RetireResult::pending;
    auto endpoint = channel->endpoint;
    if (channel->first) {
      if (!DisconnectNamedPipe(channel->pipe->handle) && GetLastError() != ERROR_PIPE_NOT_CONNECTED) {
        endpoint->failed = endpoint->closing = true;
        channel->cleanup_failed = true;
        return RetireResult::failed;
      }
      ++channel->pipe->generation;
      endpoint->first_available = true;
      channel->retirement = RetireResult::recycled;
    } else {
      if (!channel->pipe->close()) {
        if (endpoint) endpoint->failed = endpoint->closing = true;
        channel->cleanup_failed = true;
        return RetireResult::failed;
      }
      channel->retirement = RetireResult::closed;
    }
    if (endpoint) --endpoint->channels;
    channel->retired = true;
    channel->connected = false;
    for (auto& item : channels_) if (item == channel) item.reset();
    return channel->retirement;
  }
};
}
std::unique_ptr<PlatformReactor> make_platform_reactor() { return std::make_unique<WindowsReactor>(); }
std::shared_ptr<NativeEndpoint> create_endpoint(const std::shared_ptr<ProfileAuthority>& profile) {
  revalidate(profile);
  const auto scope = scope_snapshot(profile);
  auto endpoint = std::make_shared<NativeEndpoint>();
  endpoint->profile = profile;
  endpoint->name = pipe_name(scope);
  endpoint->principal = scope.principal;
  endpoint->first = server_pipe(endpoint->name, endpoint->principal, true);
  revalidate(profile);
  return endpoint;
}
bool endpoint_retains_first(const std::shared_ptr<NativeEndpoint>&) noexcept { return true; }
AcceptChannel prepare_accept(const std::shared_ptr<NativeEndpoint>& endpoint, bool allow_additional) {
  if (endpoint->closing || endpoint->failed) throw AuthorityError{"closed"};
  revalidate(endpoint->profile);
  const bool first = endpoint->first_available;
  if (!first && !allow_additional) return {};
  auto channel = std::make_shared<NativeChannel>();
  channel->pipe = first ? endpoint->first : server_pipe(endpoint->name, endpoint->principal, false);
  revalidate(endpoint->profile);
  channel->generation = channel->pipe->generation;
  channel->endpoint = endpoint;
  channel->first = first;
  channel->server = true;
  ++endpoint->channels;
  if (first) endpoint->first_available = false;
  return {channel, first};
}
std::shared_ptr<NativeChannel> connect_endpoint(const std::shared_ptr<ProfileAuthority>& profile) {
  revalidate(profile);
  const auto scope = scope_snapshot(profile);
  auto channel = std::make_shared<NativeChannel>();
  channel->pipe = std::make_shared<Pipe>();
  channel->pipe->handle = CreateFileW(pipe_name(scope).c_str(), client_access, 0, nullptr,
    OPEN_EXISTING, FILE_FLAG_OVERLAPPED | SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION, nullptr);
  if (channel->pipe->handle == INVALID_HANDLE_VALUE) throw AuthorityError{"io-unavailable"};
  verify_security(channel->pipe->handle, scope.principal);
  revalidate(profile);
  channel->generation = channel->pipe->generation;
  channel->connected = true;
  return channel;
}
void close_endpoint(const std::shared_ptr<NativeEndpoint>& endpoint) {
  endpoint->closing = true;
  if (endpoint->channels) return;
  if (endpoint->first && !endpoint->first->close()) {
    endpoint->failed = true;
    throw AuthorityError{"io-unavailable"};
  }
}
bool endpoint_reaped(const std::shared_ptr<NativeEndpoint>& endpoint) noexcept {
  return endpoint->closing && endpoint->channels == 0 &&
    (!endpoint->first || endpoint->first->handle == INVALID_HANDLE_VALUE);
}
std::shared_ptr<PeerProcess> channel_peer(const std::shared_ptr<NativeChannel>& channel) {
  if (!channel->connected || channel->retired || channel->cancelled) throw AuthorityError{"peer-unverified"};
  ULONG pid = 0;
  const auto success = channel->server ? GetNamedPipeClientProcessId(channel->pipe->handle, &pid) :
    GetNamedPipeServerProcessId(channel->pipe->handle, &pid);
  if (!success || pid == 0 || pid > static_cast<ULONG>(std::numeric_limits<int>::max()))
    throw AuthorityError{"peer-unverified"};
  return observe_peer(static_cast<int>(pid));
}
}
#endif
