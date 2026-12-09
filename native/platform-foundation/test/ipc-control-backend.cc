// Synthetic in-memory transport for the unshipped Linux fault addon only. It
// exercises common ownership/TSFN logic, never native Windows/macOS isolation.
#if defined(KOM_IPC_CONTROL) && !defined(_WIN32) && !defined(__APPLE__)
#include "../src/ipc-reactor.h"
#include <condition_variable>
#include <deque>
#include <map>
#include <mutex>
namespace n04 {
namespace {
std::mutex control_mutex;
std::condition_variable control_ready;
std::atomic<bool> control_wake{false};
struct End {
  std::deque<unsigned char> bytes;
  std::weak_ptr<End> peer;
  std::atomic<bool> closed{false};
};
}
struct NativeChannel {
  std::shared_ptr<End> end;
  std::shared_ptr<NativeEndpoint> accepting;
  bool posted = false;
  ~NativeChannel() { if (end) end->closed = true; control_ready.notify_all(); }
};
struct NativeEndpoint {
  std::string identity;
  std::deque<std::shared_ptr<NativeChannel>> backlog;
  bool closed = false;
};
namespace {
std::map<std::string, std::weak_ptr<NativeEndpoint>> endpoints;
class ControlReactor final : public PlatformReactor {
  struct Interest { std::weak_ptr<NativeChannel> channel; uint64_t id = 0; bool read = false, write = false; };
  std::array<Interest, 256> interests_{};
  Interest& interest(const std::shared_ptr<NativeChannel>& channel) {
    for (auto& item : interests_) if (item.channel.lock() == channel) return item;
    for (auto& item : interests_) if (item.channel.expired()) { item.channel = channel; return item; }
    throw AuthorityError{"resource-limit"};
  }
 public:
  void wake() noexcept override { control_wake = true; control_ready.notify_all(); }
  std::vector<ReadyEvent> wait() override {
    std::unique_lock<std::mutex> lock(control_mutex);
    control_ready.wait_for(lock, std::chrono::milliseconds(10), [] { return control_wake.exchange(false); });
    std::vector<ReadyEvent> events; events.reserve(256);
    for (const auto& item : interests_) if (auto c = item.channel.lock()) {
      if (c->accepting) {
        if (!c->accepting->backlog.empty()) events.push_back({item.id, true, false, false, false, false, true});
      } else if (c->end) {
        auto peer = c->end->peer.lock(); const bool eof = !peer || peer->closed;
        if ((item.read && (!c->end->bytes.empty() || eof)) || (item.write && peer && peer->bytes.size() < chunk_limit))
          events.push_back({item.id, item.read && (!c->end->bytes.empty() || eof), item.write && peer && peer->bytes.size() < chunk_limit, eof});
      }
    }
    return events;
  }
  void watch(const std::shared_ptr<NativeChannel>& c, uint64_t id, bool read, bool write) override {
    auto& item = interest(c); item.id = id; item.read = read; item.write = write;
  }
  void unwatch(const std::shared_ptr<NativeChannel>& c) noexcept override {
    for (auto& item : interests_) if (item.channel.lock() == c) item = {};
  }
  IoResult connect_result(const std::shared_ptr<NativeChannel>&, bool) override { return {IoResult::complete}; }
  IoResult post_accept(const std::shared_ptr<NativeChannel>& c, uint64_t id) override {
    if (!c->accepting || c->posted) return {IoResult::failed};
    c->posted = true; watch(c, id, true, false); return accept_result(c);
  }
  IoResult accept_result(const std::shared_ptr<NativeChannel>& c) override {
    std::lock_guard<std::mutex> lock(control_mutex);
    if (!c->accepting || !c->posted) return {IoResult::failed};
    if (c->accepting->closed) return {IoResult::failed};
    if (c->accepting->backlog.empty()) return {IoResult::pending};
    auto accepted = c->accepting->backlog.front(); c->accepting->backlog.pop_front();
    c->end = std::move(accepted->end); c->accepting.reset(); c->posted = false;
    return {IoResult::complete, 0, Clock::now()};
  }
  RetireResult retire(const std::shared_ptr<NativeChannel>& c) noexcept override {
    cancel(c); c->end.reset(); c->accepting.reset(); c->posted = false; return RetireResult::closed;
  }
  IoResult read(const std::shared_ptr<NativeChannel>& c, unsigned char* bytes, size_t size) override {
    std::lock_guard<std::mutex> lock(control_mutex);
    if (!c->end || c->end->closed) return {IoResult::failed};
    const size_t count = std::min(size, c->end->bytes.size());
    for (size_t i = 0; i < count; ++i) { bytes[i] = c->end->bytes.front(); c->end->bytes.pop_front(); }
    if (count) return {IoResult::complete, count};
    auto peer = c->end->peer.lock(); return {(!peer || peer->closed) ? IoResult::eof : IoResult::again};
  }
  IoResult write(const std::shared_ptr<NativeChannel>& c, const unsigned char* bytes, size_t size) override {
    std::lock_guard<std::mutex> lock(control_mutex);
    if (!c->end || c->end->closed) return {IoResult::failed};
    auto peer = c->end->peer.lock(); if (!peer || peer->closed) return {IoResult::failed};
    const size_t count = std::min(size, chunk_limit - peer->bytes.size());
    if (!count) return {IoResult::again};
    peer->bytes.insert(peer->bytes.end(), bytes, bytes + count); control_ready.notify_all();
    return {IoResult::complete, count};
  }
  void cancel(const std::shared_ptr<NativeChannel>& c) noexcept override {
    unwatch(c); if (c->end) c->end->closed = true; wake();
  }
  bool reaped(const std::shared_ptr<NativeChannel>&) const noexcept override { return true; }
};
}
std::unique_ptr<PlatformReactor> make_platform_reactor() { return std::make_unique<ControlReactor>(); }
std::shared_ptr<NativeEndpoint> create_endpoint(const std::shared_ptr<ProfileAuthority>& profile) {
  revalidate(profile); const auto scope = scope_snapshot(profile);
  std::lock_guard<std::mutex> lock(control_mutex);
  if (!endpoints[scope.directory_identity].expired()) throw AuthorityError{"endpoint-in-use"};
  auto endpoint = std::make_shared<NativeEndpoint>(); endpoint->identity = scope.directory_identity;
  endpoints[endpoint->identity] = endpoint; return endpoint;
}
std::shared_ptr<NativeChannel> connect_endpoint(const std::shared_ptr<ProfileAuthority>& profile) {
  revalidate(profile); const auto scope = scope_snapshot(profile);
  std::lock_guard<std::mutex> lock(control_mutex);
  auto endpoint = endpoints[scope.directory_identity].lock();
  if (!endpoint || endpoint->closed) throw AuthorityError{"io-unavailable"};
  if (endpoint->backlog.size() >= 8) throw AuthorityError{"resource-limit"};
  auto client = std::make_shared<NativeChannel>(), server = std::make_shared<NativeChannel>();
  client->end = std::make_shared<End>(); server->end = std::make_shared<End>();
  client->end->peer = server->end; server->end->peer = client->end;
  endpoint->backlog.push_back(server); control_ready.notify_all(); return client;
}
bool endpoint_retains_first(const std::shared_ptr<NativeEndpoint>&) noexcept { return false; }
AcceptChannel prepare_accept(const std::shared_ptr<NativeEndpoint>& endpoint, bool allow_additional) {
  if (!allow_additional) return {};
  auto c = std::make_shared<NativeChannel>(); c->accepting = endpoint; return {c, false};
}
void close_endpoint(const std::shared_ptr<NativeEndpoint>& endpoint) {
  std::lock_guard<std::mutex> lock(control_mutex); endpoint->closed = true; endpoint->backlog.clear();
  if (endpoints[endpoint->identity].lock() == endpoint) endpoints.erase(endpoint->identity);
}
bool endpoint_reaped(const std::shared_ptr<NativeEndpoint>& endpoint) noexcept { return endpoint->closed; }
std::shared_ptr<PeerProcess> channel_peer(const std::shared_ptr<NativeChannel>& channel) {
  if (!channel->end || channel->end->closed) throw AuthorityError{"peer-unverified"};
  // Synthetic paired endpoints are in this process; this never claims remote OS
  // peer authentication. Only its exact actual self birth is used for controls.
  return observe_peer(own_pid());
}
}
#endif
