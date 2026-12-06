#include "ipc-reactor.h"
#include <algorithm>
#include <limits>
namespace n04 {
namespace {
bool decimal(const std::string& value) {
  return !value.empty() && value.size() <= 10 && (value.size() == 1 || value[0] != '0') &&
    value.find_first_not_of("0123456789") == std::string::npos;
}
bool atom(const std::string& value) {
  return !value.empty() && value.size() <= 256 &&
    value.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:-") == std::string::npos;
}
}
std::vector<unsigned char> encode_prelude(const std::vector<std::string>& fields, int numeric_index) {
  if (fields.empty() || fields.size() > 7) throw AuthorityError{"peer-unverified"};
  std::string body = "[";
  for (size_t i = 0; i < fields.size(); ++i) {
    if (i != 0) body += ',';
    const auto& field = fields[i];
    if (static_cast<int>(i) == numeric_index) {
      if (!decimal(field)) throw AuthorityError{"peer-unverified"};
      body += field;
    } else {
      if (!atom(field)) throw AuthorityError{"peer-unverified"};
      body += '"'; body += field; body += '"';
    }
  }
  body += ']';
  if (body.size() > 512) throw AuthorityError{"peer-unverified"};
  std::vector<unsigned char> result{0, 0, static_cast<unsigned char>(body.size() >> 8), static_cast<unsigned char>(body.size() & 255)};
  result.insert(result.end(), body.begin(), body.end()); return result;
}
std::vector<std::string> parse_prelude(const std::string& body) {
  if (body.size() < 2 || body.size() > 512 || body.front() != '[' || body.back() != ']') throw AuthorityError{"peer-unverified"};
  std::vector<std::string> fields; int number = -1; size_t at = 1;
  while (at < body.size() - 1) {
    if (fields.size() >= 7) throw AuthorityError{"peer-unverified"};
    if (body[at] == '"') {
      const size_t begin = ++at; const size_t end = body.find('"', begin);
      if (end == std::string::npos) throw AuthorityError{"peer-unverified"};
      fields.push_back(body.substr(begin, end - begin)); at = end + 1;
      if (!atom(fields.back())) throw AuthorityError{"peer-unverified"};
    } else {
      const size_t begin = at;
      while (at < body.size() - 1 && body[at] >= '0' && body[at] <= '9') ++at;
      if (number != -1) throw AuthorityError{"peer-unverified"};
      number = static_cast<int>(fields.size()); fields.push_back(body.substr(begin, at - begin));
      if (!decimal(fields.back())) throw AuthorityError{"peer-unverified"};
    }
    if (at == body.size() - 1) break;
    if (body[at++] != ',' || at == body.size() - 1) throw AuthorityError{"peer-unverified"};
  }
  if (fields.size() < 3 || fields[0] != "kom-native-ipc-v1") throw AuthorityError{"peer-unverified"};
  const bool identity = fields[1] == "client" || fields[1] == "server";
  const size_t expected = fields[1] == "client" ? 6 : fields[1] == "server" ? 7 : fields[1] == "confirm" ? 3 : fields[1] == "ready" ? 4 : 0;
  if (!expected || fields.size() != expected || number != (identity ? 3 : -1)) throw AuthorityError{"peer-unverified"};
  if (identity) {
    const auto& id = fields[2];
    if (id.size() != 36) throw AuthorityError{"peer-unverified"};
    for (size_t i = 0; i < id.size(); ++i) {
      if (i == 8 || i == 13 || i == 18 || i == 23) { if (id[i] != '-') throw AuthorityError{"peer-unverified"}; }
      else if (!((id[i] >= '0' && id[i] <= '9') || (id[i] >= 'a' && id[i] <= 'f'))) throw AuthorityError{"peer-unverified"};
    }
    uint64_t pid = 0; for (char ch : fields[3]) pid = pid * 10 + static_cast<unsigned>(ch - '0');
    if (pid == 0 || pid > 2147483647 || !canonical_birth(fields[4])) throw AuthorityError{"peer-unverified"};
  }
  for (size_t i = identity ? 5 : 2; i < fields.size(); ++i) {
    if (fields[i].size() != 64 || fields[i].find_first_not_of("0123456789abcdef") != std::string::npos)
      throw AuthorityError{"peer-unverified"};
  }
  const auto canonical = encode_prelude(fields, number);
  if (std::string(canonical.begin() + 4, canonical.end()) != body) throw AuthorityError{"peer-unverified"};
  return fields;
}
#if !defined(_WIN32) && !defined(__APPLE__) && !defined(KOM_IPC_CONTROL)
// Explicit unsupported-platform behavior is a control harness only. The existing
// Linux/WSL transport remains entirely outside this dormant addon.
std::unique_ptr<PlatformReactor> make_platform_reactor() { throw AuthorityError{"unsupported-platform"}; }
std::shared_ptr<NativeEndpoint> create_endpoint(const std::shared_ptr<ProfileAuthority>&) { throw AuthorityError{"unsupported-platform"}; }
std::shared_ptr<NativeChannel> connect_endpoint(const std::shared_ptr<ProfileAuthority>&) { throw AuthorityError{"unsupported-platform"}; }
bool endpoint_retains_first(const std::shared_ptr<NativeEndpoint>&) noexcept { return false; }
AcceptChannel prepare_accept(const std::shared_ptr<NativeEndpoint>&, bool) { throw AuthorityError{"unsupported-platform"}; }
void close_endpoint(const std::shared_ptr<NativeEndpoint>&) { throw AuthorityError{"unsupported-platform"}; }
bool endpoint_reaped(const std::shared_ptr<NativeEndpoint>&) noexcept { return true; }
std::shared_ptr<PeerProcess> channel_peer(const std::shared_ptr<NativeChannel>&) { throw AuthorityError{"unsupported-platform"}; }
#endif
}

// Node-API ownership and reactor state. Only the reactor mutates OS-facing fields;
// JS publishes bounded commands and uses atomic cancellation/state flags.
#include <condition_variable>
#include <deque>
#include <functional>
#include <mutex>
#include <thread>
#include <cstring>
#include <cmath>
#include <uv.h>

namespace n04 {
namespace {
constexpr napi_type_tag binding_tag{0x184cdd9cbba91c44ULL, 0xb7c51d0b640816edULL};
struct BindingMarker { const void* image = &binding_tag; napi_env env; };
constexpr napi_type_tag connection_tag{0x91a42a1162d64302ULL, 0xa60a49d377e7ce1bULL};
constexpr napi_type_tag listener_tag{0x76be1547eb674ce3ULL, 0xb14bcde7114902faULL};
constexpr napi_type_tag ticket_tag{0xc17a6bdc41c449edULL, 0xa0a02f104e987ba7ULL};
constexpr napi_type_tag writer_tag{0x417da9202d6e44edULL, 0xac72e6b09bd49719ULL};
constexpr size_t per_direction_limit = 2 * 1024 * 1024;
constexpr size_t process_byte_limit = 32 * 1024 * 1024;
enum class StreamState { authenticating, open, draining, closed };
struct Runtime;
std::atomic<napi_env> runtime_environment{nullptr};
std::atomic<Runtime*> active_runtime{nullptr};
struct Connection;
struct Listener;
struct Operation;
struct Credit {
  Runtime* runtime;
  unsigned lane, slot;
  Credit(Runtime* owner, unsigned partition, unsigned index);
  ~Credit();
};
struct Operation {
  std::shared_ptr<Credit> credit;
  napi_deferred deferred = nullptr;
  std::atomic<bool> cancelled{false};
  std::atomic<bool> complete{false};
  // Bit 1: JS consumed the result; bit 2: the control worker was reaped.
  std::atomic<unsigned> control_completion{0};
  Deadline deadline;
  const char* error = nullptr;
  enum Kind { nothing, read_bytes, read_eof, witness, connected, listening } kind = nothing;
  std::vector<unsigned char> bytes;
  std::string text;
  std::shared_ptr<Connection> connection;
  std::shared_ptr<Listener> listener;
  size_t reserved_in = 0, reserved_out = 0;
  ~Operation();
};
struct Base {
  Runtime* runtime;
  uint64_t id = 0;
  std::atomic<StreamState> state{StreamState::authenticating};
  std::atomic<const char*> reason{nullptr};
  std::atomic<bool> terminal_dirty{false}, terminal_delivered{false}, reaped{false};
  napi_deferred closed_deferred = nullptr;
  explicit Base(Runtime* owner);
  virtual ~Base();
};
struct Writer {
  std::weak_ptr<Connection> connection;
  Deadline deadline;
  size_t expected = 0;
  std::atomic<size_t> submitted{0};
  std::atomic<bool> cancelled{false}, finished{false};
};
struct Connection : Base {
  std::shared_ptr<ProfileAuthority> profile;
  std::shared_ptr<DaemonLeaseAuthority> lease;
  std::shared_ptr<NativeChannel> channel;
  std::weak_ptr<Listener> owner;
  std::shared_ptr<PeerProcess> peer, own;
  std::shared_ptr<Operation> initial, read_op, write_op, recheck_op;
  std::shared_ptr<Credit> authentication_credit;
  std::shared_ptr<Writer> writer;
  std::atomic<bool> read_busy{false}, write_busy{false}, control_busy{false};
  std::atomic<bool> ready_dirty{false}, eof_dirty{false}, readable{false};
  std::atomic<bool> published{false};
  std::atomic<bool> framed{false}, eof_ack{false}, read_end{false};
  std::atomic<size_t> incoming{0}, outgoing{0}, facade_in{0}, facade_out{0};
  napi_ref readable_callback = nullptr, eof_callback = nullptr;
  bool server = false, retained_first = false, counted = false, accepted = false;
  bool control_running = false, retiring = false, read_pending = false, write_pending = false;
  bool connecting = false;
  int phase = 0;
  size_t sent = 0;
  Deadline admission_deadline{}, eof_deadline{};
  Prelude prelude;
  std::vector<unsigned char> scratch;
  size_t auth_in = 0, auth_out = 0, ahead_at = 0;
  std::vector<unsigned char> prelude_out, ahead;
  std::string own_nonce, peer_nonce, expected_birth;
  int expected_pid = 0;
  explicit Connection(Runtime* owner) : Base(owner) {}
  ~Connection();
};
struct Listener : Base {
  std::shared_ptr<ProfileAuthority> profile;
  std::shared_ptr<DaemonLeaseAuthority> lease;
  std::shared_ptr<NativeEndpoint> endpoint;
  std::shared_ptr<Credit> accept_credit;
  std::shared_ptr<Operation> initial, waiter;
  std::shared_ptr<Connection> accepting, ready;
  std::atomic<bool> accept_busy{false};
  int admission_ms = 0;
  bool retained_first = false, preparing = false, counted = false, first_recycled = false;
  explicit Listener(Runtime* owner) : Base(owner) {}
  ~Listener();
};
struct Job {
  Deadline deadline = Deadline::max();
  std::weak_ptr<Operation> operation;
  std::weak_ptr<Base> owner;
  std::shared_ptr<Credit> credit;
  std::function<void()> run;
  std::function<void(const char*)> finish;
  const char* error = nullptr;
};
struct Runtime {
  napi_env env;
  napi_threadsafe_function wake_function = nullptr;
  uv_async_t cleanup_async{};
  napi_async_cleanup_hook_handle cleanup_hook = nullptr;
  std::atomic<unsigned> lifetime_owners{1};
  std::atomic<bool> cleanup_complete{false};
  ~Runtime() {
    if (reactor.joinable()) reactor.join();
    Runtime* expected = this;
    if (active_runtime.compare_exchange_strong(expected, nullptr)) runtime_environment = nullptr;
  }
  void release_owner() { if (lifetime_owners.fetch_sub(1) == 1) delete this; }
  void cleanup() noexcept;
  bool referenced = false;
  std::atomic<bool> stopping{false};
  std::atomic<unsigned> lane_count[3]{};
  std::array<std::atomic<bool>, 64> slots{};
  std::atomic<unsigned> connection_count{0}, listener_count{0}, authentication_count{0};
  std::atomic<size_t> bytes{0};
  std::mutex queue_mutex, jobs_mutex, resources_mutex;
  std::condition_variable jobs_ready;
  bool stop_wake_complete = false; // Protected by jobs_mutex.
  std::deque<std::function<void()>> commands;
  std::deque<std::shared_ptr<Job>> jobs, finished_jobs;
  std::array<std::shared_ptr<Operation>, 64> completions{};
  std::array<std::shared_ptr<Connection>, 256> connections{};
  std::array<std::shared_ptr<Listener>, 8> listeners{};
  std::unique_ptr<PlatformReactor> platform;
  std::thread reactor;
  std::array<std::thread, 2> workers;
  uint64_t next_id = 1;
#ifdef KOM_PROFILE_TESTING
  std::atomic<unsigned> test_hold{0}, test_reached{0}, test_worker_entries{0}, test_worker_waiting{0};
  std::atomic<size_t> test_ready_ahead_bytes{0};
  std::atomic<bool> test_close_recheck{false};
  void test_pause(unsigned bit) {
    if ((test_hold.load() & bit) == 0) return;
    test_reached.fetch_or(bit);
    if (bit == 2) ++test_worker_waiting;
    while ((test_hold.load() & bit) != 0 && !stopping.load()) std::this_thread::sleep_for(std::chrono::milliseconds(1));
    if (bit == 2) --test_worker_waiting;
  }
#endif
  explicit Runtime(napi_env value) : env(value) {}
  void request_stop() noexcept {
    {
      std::lock_guard<std::mutex> lock(jobs_mutex);
      if (stopping.exchange(true)) return;
    }
    // Cleanup retains the transport until this wake has returned. Never hold the
    // worker-queue mutex across an OS wake, including on the JS cleanup thread.
    if (platform) platform->wake();
    {
      std::lock_guard<std::mutex> lock(jobs_mutex);
      stop_wake_complete = true;
    }
    jobs_ready.notify_all();
  }
  std::shared_ptr<Credit> credit(unsigned lane) {
    const unsigned limit = lane == 0 ? 8 : lane == 1 ? 8 : 48;
    if (lane_count[lane].fetch_add(1) >= limit) { --lane_count[lane]; throw AuthorityError{"resource-limit"}; }
    for (unsigned i = 0; i < slots.size(); ++i) {
      bool available = false;
      if (slots[i].compare_exchange_strong(available, true)) {
        try { return std::make_shared<Credit>(this, lane, i); }
        catch (...) { slots[i] = false; --lane_count[lane]; throw; }
      }
    }
    --lane_count[lane]; throw AuthorityError{"resource-limit"};
  }
  bool reserve(size_t amount, std::atomic<size_t>& local) {
    size_t old = bytes.load();
    do { if (amount > process_byte_limit - old) return false; } while (!bytes.compare_exchange_weak(old, old + amount));
    old = local.load();
    do { if (amount > per_direction_limit - old) { bytes -= amount; return false; } } while (!local.compare_exchange_weak(old, old + amount));
    return true;
  }
  void release(size_t amount, std::atomic<size_t>& local) { local -= amount; bytes -= amount; }
  void wake_js() noexcept { if (wake_function && !stopping.load()) (void)napi_call_threadsafe_function(wake_function, nullptr, napi_tsfn_nonblocking); }
  void enqueue(std::function<void()> command) {
    { std::lock_guard<std::mutex> lock(queue_mutex);
      if (commands.size() >= 64 || stopping.load()) throw AuthorityError{"resource-limit"};
      commands.push_back(std::move(command)); }
    platform->wake();
  }
  void enqueue_resource(const std::shared_ptr<Base>& owner, std::function<void()> command) {
    enqueue([this, owner, command = std::move(command)] {
      try { command(); }
      catch (const AuthorityError& error) { close(owner, error.code); }
      catch (...) { close(owner, "resource-limit"); }
    });
  }
  void submit(const std::shared_ptr<Job>& job) {
    { std::lock_guard<std::mutex> lock(jobs_mutex); jobs.push_back(job); }
    jobs_ready.notify_one();
  }
  void finish(const std::shared_ptr<Operation>& op, const char* error = nullptr) {
    if (!op || op->complete.exchange(true)) return;
    op->error = error;
    if (!op->deferred) return;
    { std::lock_guard<std::mutex> lock(queue_mutex); completions[op->credit->slot] = op; }
    wake_js();
  }
  void close(const std::shared_ptr<Base>& resource, const char* reason) {
    const char* empty = nullptr;
    if (resource->reason.compare_exchange_strong(empty, reason)) {
      resource->state = StreamState::closed; resource->terminal_dirty = true; wake_js();
    }
    resource->state = StreamState::closed;
    platform->wake();
  }
  void worker_loop() noexcept {
    for (;;) {
      std::shared_ptr<Job> job;
      { std::unique_lock<std::mutex> lock(jobs_mutex);
        jobs_ready.wait(lock, [&] { return stopping.load() || !jobs.empty(); });
        if (jobs.empty()) { if (stopping.load()) return; continue; }
        job = std::move(jobs.front()); jobs.pop_front(); }
#ifdef KOM_PROFILE_TESTING
      test_pause(2);
#endif
      try {
        const auto owner = job->owner.lock(); const auto op = job->operation.lock();
        if (stopping.load() || !owner || owner->state == StreamState::closed) job->error = "closed";
        else if (op && op->cancelled) job->error = "cancelled";
        else if (Clock::now() >= job->deadline) job->error = "timeout";
        else {
          if (auto c = std::dynamic_pointer_cast<Connection>(owner)) {
            if (!valid(std::atomic_load(&c->profile))) throw AuthorityError{"profile-closed"};
            auto lease = std::atomic_load(&c->lease); if (lease && !valid(lease)) throw AuthorityError{"lease-unheld"};
          } else if (auto l = std::dynamic_pointer_cast<Listener>(owner)) {
            if (!valid(std::atomic_load(&l->profile))) throw AuthorityError{"profile-closed"};
            if (!valid(std::atomic_load(&l->lease))) throw AuthorityError{"lease-unheld"};
          }
#ifdef KOM_PROFILE_TESTING
          ++test_worker_entries;
#endif
          job->run();
        }
      }
      catch (const AuthorityError& error) { job->error = error.code; }
      catch (...) { job->error = "io-unavailable"; }
      { std::lock_guard<std::mutex> lock(jobs_mutex); finished_jobs.push_back(job); }
      platform->wake();
    }
  }
  void allocate_auth(const std::shared_ptr<Connection>&);
  void release_auth(const std::shared_ptr<Connection>&);
  void verify(const std::shared_ptr<Connection>& connection, bool final);
  void prelude_step(const std::shared_ptr<Connection>& connection);
  void connection_step(const std::shared_ptr<Connection>& connection);
  void listener_step(const std::shared_ptr<Listener>& listener);
  void run() noexcept;
  void drain(napi_env);
};
Credit::Credit(Runtime* owner, unsigned partition, unsigned index) : runtime(owner), lane(partition), slot(index) {
  ++runtime->lifetime_owners;
}
Credit::~Credit() { runtime->slots[slot] = false; --runtime->lane_count[lane]; runtime->release_owner(); }
Base::Base(Runtime* owner) : runtime(owner) { ++runtime->lifetime_owners; }
Base::~Base() { runtime->release_owner(); }
Operation::~Operation() {
  if (connection) {
    if (reserved_in) connection->runtime->release(reserved_in, connection->incoming);
    if (reserved_out) connection->runtime->release(reserved_out, connection->outgoing);
  }
}
Connection::~Connection() {
  // Facade reservations remain charged through callback delivery and JS ownership.
  // An unreachable wrapper is the final fallback owner of any unreleased credits.
  if (const auto held = facade_in.exchange(0)) runtime->release(held, incoming);
  if (const auto held = facade_out.exchange(0)) runtime->release(held, outgoing);
  if (counted) --runtime->connection_count;
  if (authentication_credit) --runtime->authentication_count;
  if (!ahead.empty()) runtime->release(ahead.size(), incoming);
  if (auth_in) runtime->release(auth_in, incoming);
  if (auth_out) runtime->release(auth_out, outgoing);
}
Listener::~Listener() {
  if (counted) --runtime->listener_count;
  if (retained_first) --runtime->connection_count;
}
void Runtime::allocate_auth(const std::shared_ptr<Connection>& c) {
  if (!reserve(chunk_limit + 516, c->incoming)) throw AuthorityError{"resource-limit"};
  c->auth_in = chunk_limit + 516;
  if (!reserve(1024, c->outgoing)) throw AuthorityError{"resource-limit"};
  c->auth_out = 1024; c->scratch.resize(chunk_limit);
}
void Runtime::release_auth(const std::shared_ptr<Connection>& c) {
  std::vector<unsigned char>().swap(c->scratch);
  std::vector<unsigned char>().swap(c->prelude_out);
  if (c->auth_in) { release(c->auth_in, c->incoming); c->auth_in = 0; }
  if (c->auth_out) { release(c->auth_out, c->outgoing); c->auth_out = 0; }
}
void Runtime::verify(const std::shared_ptr<Connection>& connection, bool final) {
  auto job = std::make_shared<Job>(); job->owner = connection; job->credit = credit(1); job->deadline = connection->admission_deadline; job->operation = connection->initial;
  connection->control_running = true;
  job->run = [connection, final] {
    revalidate(connection->profile);
    if (connection->lease && !valid(connection->lease)) throw AuthorityError{"lease-unheld"};
    if (!final) {
      connection->peer = channel_peer(connection->channel);
      connection->own = observe_peer(own_pid());
      const auto scope = scope_snapshot(connection->profile);
      if (connection->peer->principal != scope.principal || connection->own->principal != scope.principal ||
          (!connection->server && (connection->peer->pid != connection->expected_pid || connection->peer->birth != connection->expected_birth)))
        throw AuthorityError{"peer-unverified"};
      connection->own_nonce = random_nonce();
    }
    if (connection->peer->recheck() != "alive") throw AuthorityError{"peer-unverified"};
    revalidate(connection->profile);
  };
  job->finish = [this, connection, final](const char* error) {
    connection->control_running = false;
    if (error || Clock::now() >= connection->admission_deadline) { close(connection, error ? error : "timeout"); return; }
    if (connection->state == StreamState::closed) return;
    if (final && !connection->server) {
      auto expected = StreamState::authenticating;
      if (!connection->state.compare_exchange_strong(expected, StreamState::open)) return;
      release_auth(connection); finish(connection->initial); connection->initial.reset();
    } else if (final) {
      connection->prelude_out = encode_prelude({"kom-native-ipc-v1", "ready", connection->peer_nonce, connection->own_nonce});
      connection->sent = 0; connection->phase = 3;
    } else if (!connection->server) {
      const auto scope = scope_snapshot(connection->profile);
      connection->prelude_out = encode_prelude({"kom-native-ipc-v1", "client", scope.profile_id,
        std::to_string(connection->own->pid), connection->own->birth, connection->own_nonce}, 3);
    }
  };
  try { submit(job); } catch (...) { connection->control_running = false; throw; }
}
void Runtime::prelude_step(const std::shared_ptr<Connection>& c) {
  if (c->control_running || !c->peer) return;
  if (Clock::now() >= c->admission_deadline) { close(c, "timeout"); return; }
  const bool sending = c->server ? (c->phase == 1 || c->phase == 3) : (c->phase == 0 || c->phase == 2);
  if (sending) {
    const auto result = platform->write(c->channel, c->prelude_out.data() + c->sent, c->prelude_out.size() - c->sent);
    if (result.kind == IoResult::pending || result.kind == IoResult::again) return;
    if (result.kind != IoResult::complete || result.size == 0) { close(c, "io-unavailable"); return; }
    c->sent += result.size;
    if (c->sent != c->prelude_out.size()) return;
    c->prelude_out.clear(); c->sent = 0; ++c->phase;
    if (c->server && c->phase == 4) {
      if (!valid(c->profile) || !valid(c->lease) || Clock::now() >= c->admission_deadline) { close(c, "peer-unverified"); return; }
      auto expected = StreamState::authenticating;
      if (!c->state.compare_exchange_strong(expected, StreamState::open)) return;
      release_auth(c);
      if (auto owner = c->owner.lock()) {
        if (owner->ready) { close(c, "resource-limit"); return; }
        owner->ready = c;
      } else close(c, "closed");
    }
    return;
  }
  const auto result = platform->read(c->channel, c->scratch.data(), c->scratch.size());
  if (result.kind == IoResult::pending || result.kind == IoResult::again) return;
  if (result.kind != IoResult::complete || !result.size) { close(c, "peer-unverified"); return; }
  const size_t consumed = c->prelude.consume(c->scratch.data(), result.size);
  if (consumed != result.size) {
    if (c->phase != (c->server ? 2 : 3)) throw AuthorityError{"peer-unverified"};
    if (!reserve(result.size - consumed, c->incoming)) { close(c, "resource-limit"); return; }
    try { c->ahead.insert(c->ahead.end(), c->scratch.begin() + static_cast<ptrdiff_t>(consumed), c->scratch.begin() + static_cast<ptrdiff_t>(result.size)); }
    catch (...) { release(result.size - consumed, c->incoming); throw; }
#ifdef KOM_PROFILE_TESTING
    if (!c->server && c->phase == 3) test_ready_ahead_bytes.fetch_add(result.size - consumed);
#endif
  }
  if (!c->prelude.complete()) return;
  const auto fields = parse_prelude(c->prelude.body()); c->prelude = Prelude{};
  const auto scope = scope_snapshot(c->profile);
  if (c->phase == (c->server ? 0 : 1)) {
    if (fields[1] != (c->server ? "client" : "server") || fields[2] != scope.profile_id ||
        fields[3] != std::to_string(c->peer->pid) || fields[4] != c->peer->birth)
      throw AuthorityError{"peer-unverified"};
    if (c->server) {
      c->peer_nonce = fields[5];
      c->prelude_out = encode_prelude({"kom-native-ipc-v1", "server", scope.profile_id,
        std::to_string(c->own->pid), c->own->birth, c->peer_nonce, c->own_nonce}, 3);
    } else {
      if (fields[5] != c->own_nonce) throw AuthorityError{"peer-unverified"};
      c->peer_nonce = fields[6];
      c->prelude_out = encode_prelude({"kom-native-ipc-v1", "confirm", c->peer_nonce});
    }
    ++c->phase;
  } else {
    if (c->server) {
      if (fields[1] != "confirm" || fields[2] != c->own_nonce) throw AuthorityError{"peer-unverified"};
    } else if (fields[1] != "ready" || fields[2] != c->own_nonce || fields[3] != c->peer_nonce) throw AuthorityError{"peer-unverified"};
    verify(c, true);
  }
}
void Runtime::connection_step(const std::shared_ptr<Connection>& c) {
  const auto now = Clock::now();
  const auto frame = std::atomic_load(&c->writer);
  if (!valid(c->profile)) close(c, "profile-closed");
  if (c->lease && !valid(c->lease)) close(c, "lease-unheld");
  if (c->initial && (c->initial->cancelled || now >= c->initial->deadline)) close(c, c->initial->cancelled ? "cancelled" : "timeout");
  if (c->state == StreamState::closed) {
    finish(c->initial, c->reason.load()); finish(c->read_op, c->reason.load()); finish(c->write_op, c->reason.load()); finish(c->recheck_op, c->reason.load());
    if (c->control_running) return;
    if (auto listener = c->owner.lock(); listener && listener->preparing) return;
    if (c->channel) {
      if (!c->retiring) { platform->cancel(c->channel); c->retiring = true; }
      if (!platform->reaped(c->channel)) return;
      const auto retired = platform->retire(c->channel);
      if (retired == RetireResult::pending || retired == RetireResult::failed) return;
      if (retired == RetireResult::recycled) if (auto owner = c->owner.lock()) owner->first_recycled = true;
      c->channel.reset();
    }
    c->initial.reset(); c->read_op.reset(); c->write_op.reset(); c->recheck_op.reset();
    release_auth(c);
    if (c->authentication_credit) { c->authentication_credit.reset(); --authentication_count; }
    if (!c->ahead.empty()) { release(c->ahead.size(), c->incoming); std::vector<unsigned char>().swap(c->ahead); }
    std::atomic_store(&c->peer, std::shared_ptr<PeerProcess>{}); c->own.reset();
    std::atomic_store(&c->lease, std::shared_ptr<DaemonLeaseAuthority>{});
    std::atomic_store(&c->profile, std::shared_ptr<ProfileAuthority>{});
    c->reaped = true; wake_js(); return;
  }
  if (c->connecting) return; // Original admission deadline is checked above.
  if (c->published && c->authentication_credit) { c->authentication_credit.reset(); --authentication_count; }
  if (c->recheck_op && (c->recheck_op->cancelled || now >= c->recheck_op->deadline))
    finish(c->recheck_op, c->recheck_op->cancelled ? "cancelled" : "timeout");
  if (c->state == StreamState::authenticating) { prelude_step(c); return; }
  if (!c->published && now >= c->admission_deadline) { close(c, "timeout"); return; }
  if (c->state == StreamState::draining && now >= c->eof_deadline) { close(c, "eof-drain-timeout"); return; }
  if (frame && !frame->finished && (frame->cancelled || (c->state == StreamState::open && now >= frame->deadline))) {
    if (frame->submitted.load() != 0) { close(c, frame->cancelled ? "cancelled" : "timeout"); return; }
    frame->finished = true;
  }
  if (c->read_op) {
    auto op = c->read_op;
    if (op->cancelled || now >= op->deadline) { close(c, op->cancelled ? "cancelled" : "timeout"); return; }
    IoResult result;
    if (!c->ahead.empty()) {
      const size_t count = std::min(op->bytes.size(), c->ahead.size() - c->ahead_at);
      std::copy_n(c->ahead.begin() + static_cast<ptrdiff_t>(c->ahead_at), count, op->bytes.begin());
      c->ahead_at += count;
      if (c->ahead_at == c->ahead.size()) { release(c->ahead.size(), c->incoming); std::vector<unsigned char>().swap(c->ahead); c->ahead_at = 0; }
      result = {IoResult::complete, count};
    } else if (c->read_end) result = {IoResult::eof, 0};
    else result = platform->read(c->channel, op->bytes.data(), op->bytes.size());
    if (result.kind == IoResult::failed) { close(c, "io-unavailable"); return; }
    if (result.kind != IoResult::pending) {
      if (result.kind == IoResult::eof) {
        c->read_end = true;
        if (c->state == StreamState::open) {
          auto expected = StreamState::open;
          c->eof_deadline = now + std::chrono::milliseconds(100);
          if (c->state.compare_exchange_strong(expected, StreamState::draining)) c->eof_dirty = true;
        }
        op->kind = Operation::read_eof; op->bytes.clear();
      } else {
        op->kind = Operation::read_bytes; op->bytes.resize(result.kind == IoResult::again ? 0 : result.size);
      }
      c->readable = false; finish(op); c->read_op.reset();
    }
  }
  if (c->write_op) {
    auto op = c->write_op;
    if (c->state == StreamState::draining) {
      // EOF alone does not revoke prior receive authority. Freeze any outgoing
      // remainder and leave response drainage intact.
      if (!c->write_pending) { finish(op, "eof"); c->write_op.reset(); }
      else {
        const auto completion = platform->write(c->channel, op->bytes.data() + c->sent, op->bytes.size() - c->sent);
        if (completion.kind != IoResult::pending) { c->write_pending = false; finish(op, "eof"); c->write_op.reset(); }
      }
    } else {
      if (op->cancelled || now >= op->deadline) { close(c, op->cancelled ? "cancelled" : "timeout"); return; }
      const auto result = platform->write(c->channel, op->bytes.data() + c->sent, op->bytes.size() - c->sent);
      c->write_pending = result.kind == IoResult::pending;
      if (result.kind == IoResult::failed || result.kind == IoResult::eof) { close(c, "io-unavailable"); return; }
      if (result.kind == IoResult::complete) {
        c->sent += result.size;
        if (c->sent == op->bytes.size()) {
          if (frame && !frame->finished) frame->submitted += c->sent;
          c->sent = 0; finish(op); c->write_op.reset();
        }
      }
    }
  }
  if (c->state == StreamState::draining && c->read_end && c->eof_ack) close(c, "eof");
  if (!c->ahead.empty() && !c->readable.exchange(true)) { c->ready_dirty = true; wake_js(); }
  platform->watch(c->channel, c->id, !c->readable.load() && !c->read_end.load(), c->write_op != nullptr);
}
void Runtime::listener_step(const std::shared_ptr<Listener>& listener) {
  if (!valid(listener->profile)) close(listener, "profile-closed");
  if (!valid(listener->lease)) close(listener, "lease-unheld");
  const auto now = Clock::now();
  if (listener->initial && (listener->initial->cancelled || now >= listener->initial->deadline)) close(listener, listener->initial->cancelled ? "cancelled" : "timeout");
  if (listener->state == StreamState::closed) {
    finish(listener->initial, listener->reason.load()); finish(listener->waiter, listener->reason.load());
    bool active = listener->preparing;
    for (const auto& connection : connections) if (connection && connection->owner.lock() == listener) {
      close(connection, listener->reason.load()); if (!connection->reaped) active = true;
    }
    if (active) return;
    if (listener->endpoint) { close_endpoint(listener->endpoint); if (!endpoint_reaped(listener->endpoint)) return; listener->endpoint.reset(); }
    listener->initial.reset(); listener->waiter.reset(); listener->accepting.reset(); listener->ready.reset();
    listener->accept_credit.reset();
    std::atomic_store(&listener->lease, std::shared_ptr<DaemonLeaseAuthority>{});
    std::atomic_store(&listener->profile, std::shared_ptr<ProfileAuthority>{});
    listener->reaped = true; wake_js(); return;
  }
  if (!listener->endpoint || listener->preparing) return;
  if (listener->waiter && (listener->waiter->cancelled || now >= listener->waiter->deadline)) {
    finish(listener->waiter, listener->waiter->cancelled ? "cancelled" : "timeout"); listener->waiter.reset();
  }
  if (listener->ready && listener->ready->state == StreamState::closed) listener->ready.reset();
  if (listener->ready && listener->waiter) {
    auto c = listener->ready;
    if (now >= c->admission_deadline) { close(c, "timeout"); listener->ready.reset(); }
    else {
      c->accepted = true;
      listener->waiter->kind = Operation::connected; listener->waiter->connection = c;
      finish(listener->waiter); listener->waiter.reset(); listener->ready.reset();
    }
  }
  if (listener->accepting && listener->first_recycled && !listener->accepting->retained_first)
    close(listener->accepting, "closed");
  if (listener->accepting && listener->accepting->state == StreamState::closed) {
    if (!listener->accepting->reaped) return;
    listener->accepting.reset();
  }
  if (listener->accepting) {
    auto c = listener->accepting;
    const auto result = platform->accept_result(c->channel);
    if (result.kind == IoResult::pending || result.kind == IoResult::again) return;
    listener->accepting.reset();
    if (result.kind != IoResult::complete) { close(c, "io-unavailable"); return; }
    c->admission_deadline = result.observed_at + std::chrono::milliseconds(listener->admission_ms);
    if (listener->ready) { close(c, "resource-limit"); return; }
    if (authentication_count.fetch_add(1) >= 8) { --authentication_count; close(c, "resource-limit"); return; }
    try { c->authentication_credit = credit(2); allocate_auth(c); }
    catch (...) { c->authentication_credit.reset(); --authentication_count; close(c, "resource-limit"); return; }
    verify(c, false); return;
  }
  if (listener->ready && !listener->first_recycled) return;
  for (const auto& old : connections) if (old && old->owner.lock() == listener && old->retained_first && old->reaped) return;
  bool extra = false;
  if (!listener->ready) {
    extra = connection_count.fetch_add(1) < 256;
    if (!extra) --connection_count;
  }
  if (!extra && !listener->retained_first) return;
  std::shared_ptr<Connection> c;
  try { c = std::make_shared<Connection>(this); } catch (...) { if (extra) --connection_count; throw; }
  c->counted = extra; c->id = next_id++;
  c->profile = listener->profile; c->lease = listener->lease; c->owner = listener; c->server = true;
  auto job = std::make_shared<Job>(); job->owner = listener;
  try { job->credit = credit(1); } catch (...) { return; }
  bool inserted = false;
  { std::lock_guard<std::mutex> lock(resources_mutex);
    for (auto& slot : connections) if (!slot) { slot = c; inserted = true; break; } }
  if (!inserted) return;
  listener->preparing = true; c->control_running = true;
  job->run = [listener, c, extra] {
    const auto result = prepare_accept(listener->endpoint, extra);
    c->channel = result.channel; c->retained_first = result.retained_first;
  };
  job->finish = [this, listener, c](const char* error) {
    listener->preparing = false; c->control_running = false;
    if (error || !c->channel) { close(c, error ? error : "closed"); if (error) close(listener, error); return; }
    if (c->retained_first) {
      listener->first_recycled = false;
      if (c->counted) { c->counted = false; --connection_count; }
    }
    if (listener->state == StreamState::closed) { close(c, "closed"); return; }
    const auto result = platform->post_accept(c->channel, c->id);
    if (result.kind == IoResult::complete) {
      c->admission_deadline = result.observed_at + std::chrono::milliseconds(listener->admission_ms);
      if (listener->ready) { close(c, "resource-limit"); return; }
      if (authentication_count.fetch_add(1) >= 8) { --authentication_count; close(c, "resource-limit"); return; }
      try { c->authentication_credit = credit(2); allocate_auth(c); } catch (...) { c->authentication_credit.reset(); --authentication_count; close(c, "resource-limit"); return; }
      verify(c, false);
    } else if (result.kind == IoResult::pending || result.kind == IoResult::again) listener->accepting = c;
    else close(c, "io-unavailable");
  };
  try { submit(job); } catch (...) { listener->preparing = false; c->control_running = false; throw; }
}
void Runtime::run() noexcept {
  while (!stopping.load()) {
#ifdef KOM_PROFILE_TESTING
    test_pause(4);
#endif
    try {
      std::deque<std::function<void()>> current;
      { std::lock_guard<std::mutex> lock(queue_mutex); current.swap(commands); }
      for (auto& command : current) command();
      std::deque<std::shared_ptr<Job>> done;
      { std::lock_guard<std::mutex> lock(jobs_mutex); done.swap(finished_jobs); }
      for (const auto& job : done) {
        job->credit.reset();
        try { job->finish(job->error); }
        catch (const AuthorityError& error) { if (auto owner = job->owner.lock()) close(owner, error.code); }
        catch (...) { if (auto owner = job->owner.lock()) close(owner, "resource-limit"); }
      }
      for (const auto& listener : listeners) if (listener && !listener->reaped) {
        try { listener_step(listener); } catch (const AuthorityError& error) { close(listener, error.code); } catch (...) { close(listener, "io-unavailable"); }
      }
      for (const auto& connection : connections) if (connection && !connection->reaped) {
        try { connection_step(connection); } catch (const AuthorityError& error) { close(connection, error.code); } catch (...) { close(connection, "io-unavailable"); }
      }
      { std::lock_guard<std::mutex> lock(resources_mutex);
        for (auto& connection : connections) if (connection && connection->reaped && connection->terminal_delivered) {
          if (connection->counted) { connection->counted = false; --connection_count; }
          connection.reset(); wake_js();
        }
        for (auto& listener : listeners) if (listener && listener->reaped && listener->terminal_delivered) {
          if (listener->counted) { listener->counted = false; --listener_count; }
          if (listener->retained_first) { listener->retained_first = false; --connection_count; }
          listener.reset(); wake_js();
        } }
      for (const auto& event : platform->wait()) for (const auto& connection : connections) {
        if (!connection || connection->id != event.id || connection->state == StreamState::closed) continue;
        if (connection->connecting) {
          try {
            if (event.writable || event.eof) {
              const auto result = platform->connect_result(connection->channel, true);
              if (result.kind == IoResult::failed) { close(connection, "io-unavailable"); continue; }
              if (result.kind == IoResult::complete) {
                connection->connecting = false;
                platform->watch(connection->channel, connection->id, false, false);
                verify(connection, false);
              }
            }
          } catch (const AuthorityError& error) { close(connection, error.code); }
          catch (...) { close(connection, "io-unavailable"); }
          continue;
        }
        if (event.eof && connection->state == StreamState::open) {
#ifdef KOM_PROFILE_TESTING
          test_pause(8);
#endif
          auto expected = StreamState::open;
          connection->eof_deadline = Clock::now() + std::chrono::milliseconds(100);
          if (connection->state.compare_exchange_strong(expected, StreamState::draining)) { connection->eof_dirty = true; wake_js(); }
        }
        if (event.readable && !connection->readable.exchange(true)) { connection->ready_dirty = true; wake_js(); }
      }
    } catch (...) {
      for (const auto& connection : connections) if (connection) close(connection, "io-unavailable");
      for (const auto& listener : listeners) if (listener) close(listener, "io-unavailable");
    }
  }
  cleanup();
}

void Runtime::cleanup() noexcept {
  // Only this dedicated reactor drains the kernel and joins the bounded control
  // workers. The JS cleanup hook merely wakes it and keeps its own uv_async alive.
  {
    std::unique_lock<std::mutex> lock(jobs_mutex);
    jobs_ready.wait(lock, [&] { return stop_wake_complete; });
  }
  std::deque<std::function<void()>> remaining;
  { std::lock_guard<std::mutex> lock(queue_mutex); remaining.swap(commands); }
  for (auto& command : remaining) { try { command(); } catch (...) {} }
  remaining.clear(); jobs_ready.notify_all();
  for (auto& worker : workers) if (worker.joinable()) worker.join();
  std::deque<std::shared_ptr<Job>> done;
  { std::lock_guard<std::mutex> lock(jobs_mutex); done.swap(finished_jobs); }
  for (const auto& job : done) { job->credit.reset(); try { job->finish("closed"); } catch (...) {} }
  done.clear();
  for (const auto& c : connections) if (c && c->channel) platform->cancel(c->channel);
  for (;;) {
    bool pending = false;
    for (const auto& c : connections) if (c && c->channel && !platform->reaped(c->channel)) pending = true;
    if (!pending) break;
    try { (void)platform->wait(); } catch (...) { std::this_thread::sleep_for(std::chrono::milliseconds(10)); }
  }
  for (const auto& c : connections) if (c) {
    if (c->channel) (void)platform->retire(c->channel);
    c->channel.reset(); c->initial.reset(); c->read_op.reset(); c->write_op.reset(); c->recheck_op.reset();
    release_auth(c);
    if (c->authentication_credit) { c->authentication_credit.reset(); --authentication_count; }
    if (!c->ahead.empty()) { release(c->ahead.size(), c->incoming); std::vector<unsigned char>().swap(c->ahead); }
    c->profile.reset(); c->lease.reset(); c->peer.reset(); c->own.reset();
    c->state = StreamState::closed; c->reaped = true;
  }
  for (const auto& l : listeners) if (l) {
    if (l->endpoint) { try { close_endpoint(l->endpoint); } catch (...) {} }
    l->endpoint.reset(); l->initial.reset(); l->waiter.reset(); l->accepting.reset(); l->ready.reset();
    l->accept_credit.reset(); l->profile.reset(); l->lease.reset();
    if (l->counted) { l->counted = false; --listener_count; }
    if (l->retained_first) { l->retained_first = false; --connection_count; }
    l->state = StreamState::closed; l->reaped = true;
  }
  for (auto& completion : completions) completion.reset();
  // Break runtime -> resource ownership before dropping uv/TSFN owners. Late JS
  // wrapper finalizers retain Runtime via Base/Credit and cannot access freed ledgers.
  for (auto& c : connections) c.reset();
  for (auto& l : listeners) l.reset();
  platform.reset(); // Defensive backend drainage also runs on this reactor thread.
  cleanup_complete = true;
  (void)uv_async_send(&cleanup_async);
}
void checked(napi_status status) { if (status != napi_ok) throw AuthorityError{"resource-limit"}; }
napi_value text(napi_env env, const std::string& value) { napi_value out; checked(napi_create_string_utf8(env, value.data(), value.size(), &out)); return out; }
napi_value undefined(napi_env env) { napi_value out; checked(napi_get_undefined(env, &out)); return out; }
void property(napi_env env, napi_value object, const char* name, napi_value value) {
  napi_property_descriptor item{name, nullptr, nullptr, nullptr, nullptr, value, napi_default, nullptr};
  checked(napi_define_properties(env, object, 1, &item));
}
std::vector<napi_value> arguments(napi_env env, napi_callback_info info, size_t expected) {
  std::vector<napi_value> values(expected + 1); size_t count = values.size();
  checked(napi_get_cb_info(env, info, &count, values.data(), nullptr, nullptr));
  if (count != expected) throw AuthorityError{"invalid-argument"};
  values.resize(count); return values;
}
unsigned integer(napi_env env, napi_value value, unsigned maximum) {
  napi_valuetype type; checked(napi_typeof(env, value, &type)); double number;
  if (type != napi_number || napi_get_value_double(env, value, &number) != napi_ok ||
      !std::isfinite(number) || number < 1 || number > maximum || std::floor(number) != number) throw AuthorityError{"invalid-argument"};
  return static_cast<unsigned>(number);
}
std::string string(napi_env env, napi_value value, size_t maximum) {
  napi_valuetype type; checked(napi_typeof(env, value, &type)); size_t size = 0;
  if (type != napi_string || napi_get_value_string_utf8(env, value, nullptr, 0, &size) != napi_ok || !size || size > maximum) throw AuthorityError{"invalid-argument"};
  std::vector<char> out(size + 1); checked(napi_get_value_string_utf8(env, value, out.data(), out.size(), &size));
  for (size_t i = 0; i < size; ++i) if (out[i] < 32 || out[i] > 126) throw AuthorityError{"invalid-argument"};
  return {out.data(), size};
}
void binding_receiver(napi_env env, napi_callback_info info) {
  napi_value self; size_t count = 0; checked(napi_get_cb_info(env, info, &count, nullptr, &self, nullptr));
  bool match = false; void* pointer = nullptr;
  if (napi_check_object_type_tag(env, self, &binding_tag, &match) != napi_ok || !match ||
      napi_unwrap(env, self, &pointer) != napi_ok || !pointer) throw AuthorityError{"invalid-argument"};
  auto* marker = static_cast<BindingMarker*>(pointer);
  if (marker->image != &binding_tag || marker->env != env) throw AuthorityError{"invalid-argument"};
}
template<typename T> struct Wrapper { const void* image; std::shared_ptr<T> value; };
template<typename T> std::shared_ptr<T> receiver(napi_env env, napi_callback_info info, const napi_type_tag& tag) {
  napi_value self; size_t count = 0; checked(napi_get_cb_info(env, info, &count, nullptr, &self, nullptr));
  bool match = false; void* pointer = nullptr;
  if (napi_check_object_type_tag(env, self, &tag, &match) != napi_ok || !match || napi_unwrap(env, self, &pointer) != napi_ok || !pointer)
    throw AuthorityError{"invalid-argument"};
  auto* wrapper = static_cast<Wrapper<T>*>(pointer);
  if (wrapper->image != &tag) throw AuthorityError{"invalid-argument"};
  return wrapper->value;
}
template<napi_value (*Function)(napi_env, napi_callback_info)> napi_value guard(napi_env env, napi_callback_info info) noexcept {
  try { return Function(env, info); }
  catch (const AuthorityError& error) { napi_throw_error(env, error.code, error.code); }
  catch (...) { napi_throw_error(env, "resource-limit", "resource-limit"); }
  return nullptr;
}
napi_value error_value(napi_env env, const char* code) {
  napi_value error; checked(napi_create_error(env, text(env, code), text(env, code), &error)); return error;
}
std::shared_ptr<Operation> operation(Runtime* runtime, unsigned timeout, unsigned lane = 2) {
  auto op = std::make_shared<Operation>(); op->credit = runtime->credit(lane);
  op->deadline = Clock::now() + std::chrono::milliseconds(timeout); return op;
}
struct Ticket { const void* image = &ticket_tag; std::weak_ptr<Operation> operation; };
napi_value ticket_cancel(napi_env env, napi_callback_info info) {
  arguments(env, info, 0); napi_value self; size_t count = 0; checked(napi_get_cb_info(env, info, &count, nullptr, &self, nullptr));
  bool match = false; void* pointer = nullptr;
  if (napi_check_object_type_tag(env, self, &ticket_tag, &match) != napi_ok || !match || napi_unwrap(env, self, &pointer) != napi_ok || !pointer)
    throw AuthorityError{"invalid-argument"};
  auto* ticket = static_cast<Ticket*>(pointer);
  if (ticket->image != &ticket_tag) throw AuthorityError{"invalid-argument"};
  if (auto op = ticket->operation.lock()) { op->cancelled = true; op->credit->runtime->platform->wake(); }
  return undefined(env);
}
napi_value ticket(napi_env env, const std::shared_ptr<Operation>& op) {
  napi_value promise, result; checked(napi_create_promise(env, &op->deferred, &promise)); checked(napi_create_object(env, &result));
  auto value = std::make_unique<Ticket>(); value->operation = op;
  checked(napi_type_tag_object(env, result, &ticket_tag));
  napi_property_descriptor method{"cancel", nullptr, guard<ticket_cancel>, nullptr, nullptr, nullptr, napi_default, nullptr};
  checked(napi_define_properties(env, result, 1, &method)); property(env, result, "promise", promise);
  checked(napi_wrap(env, result, value.get(), [](napi_env, void* p, void*) { delete static_cast<Ticket*>(p); }, nullptr, nullptr)); value.release();
  Runtime* runtime = op->credit->runtime;
  if (!runtime->referenced) { checked(napi_ref_threadsafe_function(env, runtime->wake_function)); runtime->referenced = true; }
  return result;
}
napi_value publish_connection(napi_env, const std::shared_ptr<Connection>&);
napi_value publish_listener(napi_env, const std::shared_ptr<Listener>&);
void Runtime::drain(napi_env callback_env) {
  if (!callback_env || stopping.load()) return;
#ifdef KOM_PROFILE_TESTING
  if (test_hold.load() & 1) { test_reached.fetch_or(1); return; }
#endif
  std::array<std::shared_ptr<Connection>, 256> current_connections;
  std::array<std::shared_ptr<Listener>, 8> current_listeners;
  { std::lock_guard<std::mutex> lock(resources_mutex); current_connections = connections; current_listeners = listeners; }
  auto terminal = [&](const std::shared_ptr<Base>& resource) {
    if (!resource || !resource->terminal_dirty.exchange(false)) return;
    if (!resource->terminal_delivered.exchange(true) && resource->closed_deferred)
      checked(napi_resolve_deferred(env, resource->closed_deferred, text(env, resource->reason.load())));
  };
  // Hard closure wins over queued success. Orderly EOF is not terminal until the
  // consumer acknowledges the receive barrier (or the native drain deadline).
  for (const auto& c : current_connections) terminal(c);
  for (const auto& l : current_listeners) terminal(l);
  unsigned drained = 0;
  for (size_t i = 0; i < completions.size() && drained < 16; ++i) {
    std::shared_ptr<Operation> op;
    { std::lock_guard<std::mutex> lock(queue_mutex); op.swap(completions[i]); }
    if (!op) continue;
    ++drained;
    const char* failure = op->error;
    if (!failure && op->cancelled) failure = "cancelled";
    if (!failure && Clock::now() >= op->deadline) failure = "timeout";
    if (!failure && op->kind == Operation::connected && Clock::now() >= op->connection->admission_deadline) failure = "timeout";
    if (!failure && op->connection && op->connection->state == StreamState::closed) failure = op->connection->reason.load();
    if (!failure && op->listener && op->listener->state == StreamState::closed) failure = op->listener->reason.load();
    if (!failure && op->connection) {
      const auto profile = std::atomic_load(&op->connection->profile);
      const auto lease = std::atomic_load(&op->connection->lease);
      if (!valid(profile)) failure = "profile-closed";
      else if (lease && !valid(lease)) failure = "lease-unheld";
    }
    if (!failure && op->listener) {
      if (!valid(std::atomic_load(&op->listener->profile))) failure = "profile-closed";
      else if (!valid(std::atomic_load(&op->listener->lease))) failure = "lease-unheld";
    }
    size_t copied_read = 0;
    try {
      if (failure) {
        if (op->connection && (op->kind == Operation::connected || (op->kind != Operation::witness && (std::strcmp(failure, "cancelled") == 0 || std::strcmp(failure, "timeout") == 0)))) close(op->connection, failure);
        if (op->listener && op->kind == Operation::listening) close(op->listener, failure);
        checked(napi_reject_deferred(env, op->deferred, error_value(env, failure)));
      }
      else {
        napi_value value = undefined(env);
        if (op->kind == Operation::connected) value = publish_connection(env, op->connection);
        else if (op->kind == Operation::listening) value = publish_listener(env, op->listener);
        else if (op->kind == Operation::witness) value = text(env, op->text);
        else if (op->kind == Operation::read_eof) checked(napi_get_null(env, &value));
        else if (op->kind == Operation::read_bytes) {
          auto c = op->connection;
          if (!reserve(op->bytes.size(), c->incoming)) throw AuthorityError{"resource-limit"};
          try {
            napi_value buffer; void* target = nullptr;
            checked(napi_create_arraybuffer(env, op->bytes.size(), &target, &buffer));
            if (!op->bytes.empty()) std::memcpy(target, op->bytes.data(), op->bytes.size());
            checked(napi_create_typedarray(env, napi_uint8_array, op->bytes.size(), buffer, 0, &value));
          } catch (...) { release(op->bytes.size(), c->incoming); throw; }
          if (c->framed) { c->facade_in += op->bytes.size(); copied_read = op->bytes.size(); } else release(op->bytes.size(), c->incoming);
        }
        const char* late = nullptr;
        if (op->cancelled) late = "cancelled";
        else if (Clock::now() >= op->deadline ||
                 (op->kind == Operation::connected && Clock::now() >= op->connection->admission_deadline)) late = "timeout";
        else if (op->connection && op->connection->state == StreamState::closed) late = op->connection->reason.load();
        else if (op->listener && op->listener->state == StreamState::closed) late = op->listener->reason.load();
        if (late) {
          if (op->connection && op->kind != Operation::witness) close(op->connection, late);
          if (copied_read) { op->connection->facade_in -= copied_read; release(copied_read, op->connection->incoming); copied_read = 0; }
          if (op->kind == Operation::listening) close(op->listener, late);
          checked(napi_reject_deferred(env, op->deferred, error_value(env, late)));
        } else {
          checked(napi_resolve_deferred(env, op->deferred, value));
          if (op->kind == Operation::connected) op->connection->published = true;
        }
      }
    } catch (...) {
      if (copied_read) { op->connection->facade_in -= copied_read; release(copied_read, op->connection->incoming); }
      if (op->connection) close(op->connection, "resource-limit");
      if (op->listener) close(op->listener, "resource-limit");
      (void)napi_reject_deferred(env, op->deferred, error_value(env, "resource-limit"));
    }
    if (op->connection) {
      if (op->kind == Operation::read_bytes || op->kind == Operation::read_eof) op->connection->read_busy = false;
      else if (op->kind == Operation::nothing) op->connection->write_busy = false;
      else if (op->kind == Operation::witness) {
        // A logical timeout does not release a still-running native query.
        if (op->control_completion.fetch_or(1) == 2) op->connection->control_busy = false;
      }
      if (op->kind == Operation::read_eof && !op->connection->framed) op->connection->eof_ack = true;
    }
    if (op->listener && op->kind == Operation::connected) op->listener->accept_busy = false;
  }
  auto callback = [&](const std::shared_ptr<Connection>& c, napi_ref reference) {
    if (!reference || c->state == StreamState::closed) return;
    if (!valid(std::atomic_load(&c->profile))) { close(c, "profile-closed"); return; }
    const auto lease = std::atomic_load(&c->lease);
    if (lease && !valid(lease)) { close(c, "lease-unheld"); return; }
    napi_value function, result; checked(napi_get_reference_value(env, reference, &function));
    if (napi_call_function(env, undefined(env), function, 0, nullptr, &result) != napi_ok) {
      bool pending = false; (void)napi_is_exception_pending(env, &pending);
      if (pending) { napi_value ignored; (void)napi_get_and_clear_last_exception(env, &ignored); }
      close(c, "io-unavailable");
    }
  };
  for (const auto& c : current_connections) if (c) {
    if (c->eof_dirty.exchange(false)) callback(c, c->eof_callback);
    if (c->ready_dirty.exchange(false)) callback(c, c->readable_callback);
    if (c->state == StreamState::closed) {
      if (c->readable_callback) { (void)napi_delete_reference(env, c->readable_callback); c->readable_callback = nullptr; }
      if (c->eof_callback) { (void)napi_delete_reference(env, c->eof_callback); c->eof_callback = nullptr; }
    }
  }
  bool pending = false;
  { std::lock_guard<std::mutex> lock(queue_mutex); for (const auto& completion : completions) if (completion) pending = true; }
  if (pending) wake_js();
  const bool live = connection_count.load() || listener_count.load() || lane_count[0].load() || lane_count[1].load() || lane_count[2].load();
  if (!live && referenced) { checked(napi_unref_threadsafe_function(env, wake_function)); referenced = false; }
  platform->wake();
}
#ifdef KOM_PROFILE_TESTING
std::atomic<unsigned> initialization_fault{0};
void initialization_point(unsigned stage) {
  unsigned expected = stage;
  if (initialization_fault.compare_exchange_strong(expected, 0)) throw AuthorityError{"resource-limit"};
}
napi_value test_control(napi_env env, napi_callback_info info) {
  binding_receiver(env, info); auto args = arguments(env, info, 2);
  auto* runtime = active_runtime.load();
  if (!runtime || runtime->env != env) throw AuthorityError{"invalid-argument"};
  const auto command = string(env, args[0], 32); const unsigned value = integer(env, args[1], 2) - 1;
  unsigned bit = command == "delivery" ? 1 : command == "workers" ? 2 : command == "reactor" ? 4 : command == "eof" ? 8 : command == "recheck-result" ? 32 : 0;
  if (command == "recheck-close") runtime->test_close_recheck = value != 0;
  else if (command == "reset") { runtime->test_hold = 0; runtime->test_reached = 0; runtime->test_close_recheck = false; }
  else if (bit) { if (value) runtime->test_hold.fetch_or(bit); else runtime->test_hold.fetch_and(~bit); }
  else throw AuthorityError{"invalid-argument"};
  runtime->platform->wake(); runtime->wake_js(); return undefined(env);
}
napi_value test_snapshot(napi_env env, napi_callback_info info) {
  binding_receiver(env, info); arguments(env, info, 0); auto* runtime = active_runtime.load();
  if (!runtime || runtime->env != env) throw AuthorityError{"invalid-argument"};
  napi_value out; checked(napi_create_object(env, &out));
  auto put = [&](const char* key, size_t number) { napi_value value; checked(napi_create_double(env, static_cast<double>(number), &value)); property(env, out, key, value); };
  put("bytes", runtime->bytes.load()); put("dataCredits", runtime->lane_count[2].load()); put("controlCredits", runtime->lane_count[1].load());
  put("reached", runtime->test_reached.load()); put("workerEntries", runtime->test_worker_entries.load());
  put("readyAheadBytes", runtime->test_ready_ahead_bytes.load());
  put("workerWaiting", runtime->test_worker_waiting.load()); put("authentication", runtime->authentication_count.load());
  put("connectionCredits", runtime->connection_count.load()); put("listenerCredits", runtime->listener_count.load());
  size_t registry = 0, reaped = 0, listeners = 0, reaped_listeners = 0, unpublished = 0, ready = 0;
  { std::lock_guard<std::mutex> lock(runtime->resources_mutex);
    for (const auto& c : runtime->connections) if (c) { ++registry; if (c->reaped) ++reaped; if (c->state == StreamState::open && !c->closed_deferred) ++unpublished; if (c->ready_dirty) ++ready; }
    for (const auto& l : runtime->listeners) if (l) { ++listeners; if (l->reaped) ++reaped_listeners; }
  }
  put("registry", registry); put("reaped", reaped); put("listeners", listeners); put("reapedListeners", reaped_listeners);
  put("unpublished", unpublished); put("ready", ready);
  size_t completed = 0; { std::lock_guard<std::mutex> lock(runtime->queue_mutex); for (const auto& op : runtime->completions) if (op) ++completed; }
  put("completed", completed); return out;
}
napi_value configure_initialization(napi_env env, napi_callback_info info) {
  binding_receiver(env, info);
  auto args = arguments(env, info, 1);
  if (active_runtime.load()) throw AuthorityError{"invalid-argument"};
  initialization_fault = integer(env, args[0], 4); return undefined(env);
}
#else
void initialization_point(unsigned) {}
#endif
Runtime* runtime_for(napi_env env) {
#if !defined(_WIN32) && !defined(__APPLE__) && !defined(KOM_IPC_CONTROL)
  throw AuthorityError{"unsupported-platform"};
#endif
  napi_env empty = nullptr;
  if (!runtime_environment.compare_exchange_strong(empty, env)) {
    auto* existing = active_runtime.load();
    if (empty != env || !existing) throw AuthorityError{"resource-limit"};
    return existing;
  }
  std::unique_ptr<Runtime> initializing;
  bool async_initialized = false, tsfn_initialized = false;
  try {
    initializing = std::make_unique<Runtime>(env);
    auto* owner = initializing.get(); owner->platform = make_platform_reactor();
    uv_loop_t* loop = nullptr; checked(napi_get_uv_event_loop(env, &loop));
    if (uv_async_init(loop, &owner->cleanup_async, [](uv_async_t* handle) {
      auto* runtime = static_cast<Runtime*>(handle->data);
      if (!runtime->cleanup_complete.load()) return;
      // Environment cleanup is already in progress: no JS calls or napi_env work.
      if (runtime->cleanup_hook) { (void)napi_remove_async_cleanup_hook(runtime->cleanup_hook); runtime->cleanup_hook = nullptr; }
      uv_close(reinterpret_cast<uv_handle_t*>(handle), [](uv_handle_t* closed) {
        static_cast<Runtime*>(closed->data)->release_owner();
      });
      (void)napi_release_threadsafe_function(runtime->wake_function, napi_tsfn_abort);
    }) != 0) throw AuthorityError{"io-unavailable"};
    async_initialized = true; owner->cleanup_async.data = owner;
    uv_unref(reinterpret_cast<uv_handle_t*>(&owner->cleanup_async));
    initialization_point(1);
    checked(napi_create_threadsafe_function(env, nullptr, nullptr, text(env, "native-private-ipc"), 1, 1,
      owner, [](napi_env, void* data, void*) { static_cast<Runtime*>(data)->release_owner(); }, owner,
      [](napi_env call_env, napi_value, void* context, void*) {
        if (!call_env) return;
        auto* runtime = static_cast<Runtime*>(context);
        try { runtime->drain(call_env); } catch (...) {
          std::lock_guard<std::mutex> lock(runtime->resources_mutex);
          for (const auto& c : runtime->connections) if (c) runtime->close(c, "resource-limit");
          for (const auto& l : runtime->listeners) if (l) runtime->close(l, "resource-limit");
        }
      }, &owner->wake_function));
    tsfn_initialized = true; owner->lifetime_owners = 2;
    checked(napi_unref_threadsafe_function(env, owner->wake_function));
    initialization_point(2);
    checked(napi_add_async_cleanup_hook(env, [](napi_async_cleanup_hook_handle, void* data) {
      auto* runtime = static_cast<Runtime*>(data);
      uv_ref(reinterpret_cast<uv_handle_t*>(&runtime->cleanup_async));
      runtime->request_stop();
    }, owner, &owner->cleanup_hook));
    initialization_point(3);
    owner->workers[0] = std::thread([owner] { owner->worker_loop(); });
    initialization_point(4);
    owner->workers[1] = std::thread([owner] { owner->worker_loop(); });
    owner->reactor = std::thread([owner] { owner->run(); });
    active_runtime = initializing.release(); return active_runtime.load();
  } catch (...) {
    auto* owner = initializing.get();
    if (owner) {
      owner->request_stop();
      for (auto& worker : owner->workers) if (worker.joinable()) worker.join();
      if (owner->cleanup_hook) { (void)napi_remove_async_cleanup_hook(owner->cleanup_hook); owner->cleanup_hook = nullptr; }
      // No operation can have been published before initialization succeeds.
      if (async_initialized) {
        initializing.release();
        uv_close(reinterpret_cast<uv_handle_t*>(&owner->cleanup_async), [](uv_handle_t* handle) { static_cast<Runtime*>(handle->data)->release_owner(); });
        if (tsfn_initialized) (void)napi_release_threadsafe_function(owner->wake_function, napi_tsfn_abort);
      }
    }
    runtime_environment = nullptr; throw;
  }
}

bool current(const std::shared_ptr<Connection>& c, bool allow_eof = false) {
  const auto profile = std::atomic_load(&c->profile);
  const auto lease = std::atomic_load(&c->lease);
  return valid(profile) && (!lease || valid(lease)) &&
    (c->state == StreamState::open || (allow_eof && c->state == StreamState::draining));
}
napi_value connection_state(napi_env env, napi_callback_info info) {
  arguments(env, info, 0); auto c = receiver<Connection>(env, info, connection_tag);
  const auto state = c->state.load();
  return text(env, state == StreamState::open ? "open" : state == StreamState::draining ? "eof-draining" : "closed");
}
napi_value connection_close(napi_env env, napi_callback_info info) {
  arguments(env, info, 0); auto c = receiver<Connection>(env, info, connection_tag); c->runtime->close(c, "closed");
  napi_value promise; napi_deferred deferred; checked(napi_create_promise(env, &deferred, &promise));
  checked(napi_resolve_deferred(env, deferred, text(env, c->reaped ? "closed" : "cleanup-pending"))); return promise;
}
napi_value listener_close(napi_env env, napi_callback_info info) {
  arguments(env, info, 0); auto l = receiver<Listener>(env, info, listener_tag); l->runtime->close(l, "closed");
  napi_value promise; napi_deferred deferred; checked(napi_create_promise(env, &deferred, &promise));
  checked(napi_resolve_deferred(env, deferred, text(env, l->reaped ? "closed" : "cleanup-pending"))); return promise;
}
napi_value connection_read(napi_env env, napi_callback_info info) {
  auto args = arguments(env, info, 2); auto c = receiver<Connection>(env, info, connection_tag);
  const unsigned size = integer(env, args[0], chunk_limit), timeout = integer(env, args[1], 5000);
  if (!current(c, true)) throw AuthorityError{"closed"};
  if (c->read_busy.exchange(true)) throw AuthorityError{"resource-limit"};
  try {
    auto op = operation(c->runtime, timeout); op->connection = c; op->kind = Operation::read_bytes;
    if (!c->runtime->reserve(size, c->incoming)) throw AuthorityError{"resource-limit"};
    op->reserved_in = size;
    op->bytes.resize(size); napi_value result = ticket(env, op);
    c->runtime->enqueue_resource(c, [c, op] {
      if (c->state == StreamState::closed) c->runtime->finish(op, c->reason.load());
      else c->read_op = op;
    }); return result;
  } catch (...) { c->read_busy = false; throw; }
}
std::vector<unsigned char> byte_argument(napi_env env, napi_value value) {
  bool typed = false; checked(napi_is_typedarray(env, value, &typed));
  if (!typed) throw AuthorityError{"invalid-argument"};
  napi_typedarray_type type; size_t size, offset; void* data; napi_value buffer;
  checked(napi_get_typedarray_info(env, value, &type, &size, &data, &buffer, &offset));
  if (type != napi_uint8_array || !size || size > chunk_limit || !data) throw AuthorityError{"invalid-argument"};
  const auto* first = static_cast<const unsigned char*>(data); return {first, first + size};
}
napi_value write_bytes(napi_env env, const std::shared_ptr<Connection>& c, napi_value bytes, unsigned timeout,
    const std::shared_ptr<Writer>& writer) {
  if (!current(c)) throw AuthorityError{c->state == StreamState::draining ? "eof" : "closed"};
  const auto owner = std::atomic_load(&c->writer);
  if (owner && !owner->finished && owner != writer) throw AuthorityError{"resource-limit"};
  if (c->write_busy.exchange(true)) throw AuthorityError{"resource-limit"};
  try {
    auto op = operation(c->runtime, timeout); op->connection = c;
    // Reserve a full chunk before copying caller-controlled ArrayBuffer memory.
    if (!c->runtime->reserve(chunk_limit, c->outgoing)) throw AuthorityError{"resource-limit"};
    op->reserved_out = chunk_limit;
    op->bytes = byte_argument(env, bytes);
    if (writer) {
      if (writer->finished || writer->cancelled || Clock::now() >= writer->deadline ||
          writer->submitted.load() + op->bytes.size() > writer->expected) throw AuthorityError{"closed"};
      if (writer->submitted.load() + op->bytes.size() == writer->expected && op->bytes.back() != '\n') throw AuthorityError{"invalid-argument"};
      op->deadline = std::min(op->deadline, writer->deadline);
    }
    napi_value result = ticket(env, op);
    c->runtime->enqueue_resource(c, [c, op] {
      if (c->state != StreamState::open) c->runtime->finish(op, c->state == StreamState::draining ? "eof" : "closed");
      else { c->write_op = op; c->sent = 0; }
    }); return result;
  } catch (...) {
    c->write_busy = false;
    if (writer && writer->submitted.load() != 0 && c->state != StreamState::draining) c->runtime->close(c, "io-unavailable");
    throw;
  }
}
napi_value connection_write(napi_env env, napi_callback_info info) {
  auto args = arguments(env, info, 2); auto c = receiver<Connection>(env, info, connection_tag);
  return write_bytes(env, c, args[0], integer(env, args[1], 5000), {});
}
napi_value connection_recheck(napi_env env, napi_callback_info info) {
  auto args = arguments(env, info, 1); auto c = receiver<Connection>(env, info, connection_tag);
  const unsigned timeout = integer(env, args[0], 5000);
  if (!current(c)) throw AuthorityError{"closed"};
#ifdef KOM_PROFILE_TESTING
  if (c->runtime->test_close_recheck.exchange(false)) {
    c->runtime->close(c, "closed");
    const auto until = Clock::now() + std::chrono::seconds(2);
    while (!c->reaped && Clock::now() < until) std::this_thread::sleep_for(std::chrono::milliseconds(1));
    if (!c->reaped) throw AuthorityError{"io-unavailable"};
    c->runtime->test_reached.fetch_or(16);
  }
#endif
  if (c->control_busy.exchange(true)) throw AuthorityError{"resource-limit"};
  try {
    auto op = operation(c->runtime, timeout); op->connection = c; op->kind = Operation::witness;
    auto job = std::make_shared<Job>(); job->owner = c; job->credit = c->runtime->credit(1);
    // Peer storage is retained independently; retirement waits for this query.
    auto peer = std::atomic_load(&c->peer);
    if (!peer || !current(c)) throw AuthorityError{"closed"};
    job->deadline = op->deadline; job->operation = op;
    job->run = [peer, op, runtime = c->runtime] {
      op->text = peer->recheck();
#ifdef KOM_PROFILE_TESTING
      runtime->test_pause(32);
#else
      (void)runtime;
#endif
    };
    job->finish = [c, op](const char* error) {
      if (c->recheck_op == op) {
        c->control_running = false;
        c->recheck_op.reset();
      }
      if (!error && (op->cancelled || Clock::now() >= op->deadline)) error = op->cancelled ? "cancelled" : "timeout";
      c->runtime->finish(op, error);
      // The last of JS consumption and physical completion releases admission.
      if (op->control_completion.fetch_or(2) == 1) c->control_busy = false;
    };
    napi_value result = ticket(env, op);
    c->runtime->enqueue_resource(c, [c, job, op] { c->control_running = true; c->recheck_op = op;
      try { c->runtime->submit(job); } catch (...) { c->control_running = false; throw; } }); return result;
  } catch (...) { c->control_busy = false; throw; }
}
napi_value listener_accept(napi_env env, napi_callback_info info) {
  auto args = arguments(env, info, 1); auto l = receiver<Listener>(env, info, listener_tag);
  const unsigned timeout = integer(env, args[0], 5000);
  if (l->state != StreamState::open || !valid(std::atomic_load(&l->profile)) || !valid(std::atomic_load(&l->lease))) throw AuthorityError{"closed"};
  if (l->accept_busy.exchange(true)) throw AuthorityError{"resource-limit"};
  try {
    // The waiter shares the listener's fixed accept reservation. It cannot add
    // another posted accept or an unbounded waiter queue.
    auto op = std::make_shared<Operation>(); op->credit = l->accept_credit; op->listener = l;
    op->deadline = Clock::now() + std::chrono::milliseconds(timeout); op->kind = Operation::connected;
    napi_value result = ticket(env, op); l->runtime->enqueue_resource(l, [l, op] { l->waiter = op; }); return result;
  } catch (...) { l->accept_busy = false; throw; }
}
void subscriber(napi_env env, napi_value value, napi_ref& slot) {
  napi_valuetype type; checked(napi_typeof(env, value, &type));
  if (type == napi_null) { if (slot) { checked(napi_delete_reference(env, slot)); slot = nullptr; } return; }
  if (type != napi_function) throw AuthorityError{"invalid-argument"};
  if (slot) throw AuthorityError{"resource-limit"};
  checked(napi_create_reference(env, value, 1, &slot));
}
napi_value connection_readable(napi_env env, napi_callback_info info) {
  auto args = arguments(env, info, 1); auto c = receiver<Connection>(env, info, connection_tag);
  subscriber(env, args[0], c->readable_callback);
  if (c->readable) { c->ready_dirty = true; c->runtime->wake_js(); } return undefined(env);
}
napi_value connection_eof(napi_env env, napi_callback_info info) {
  auto args = arguments(env, info, 1); auto c = receiver<Connection>(env, info, connection_tag);
  subscriber(env, args[0], c->eof_callback);
  if (c->state == StreamState::draining) { c->eof_dirty = true; c->runtime->wake_js(); } return undefined(env);
}
napi_value connection_adopt(napi_env env, napi_callback_info info) {
  arguments(env, info, 0); auto c = receiver<Connection>(env, info, connection_tag);
  if (!current(c) || c->read_busy || c->framed.exchange(true)) throw AuthorityError{"invalid-argument"};
  return undefined(env);
}
napi_value connection_ack(napi_env env, napi_callback_info info) {
  auto args = arguments(env, info, 1); auto c = receiver<Connection>(env, info, connection_tag);
  const auto reason = string(env, args[0], 32);
  if (reason != "eof" && reason != "truncated-frame") throw AuthorityError{"invalid-argument"};
  if (!c->framed || c->state != StreamState::draining || !c->read_end || c->read_busy) throw AuthorityError{"invalid-argument"};
  if (reason == "truncated-frame") c->runtime->close(c, "truncated-frame");
  else { c->eof_ack = true; c->runtime->platform->wake(); } return undefined(env);
}
const char* fixed_reason(const std::string& value) {
  static const std::array<const char*, 15> reasons{{"invalid-argument", "profile-closed", "profile-unsafe", "lease-unheld", "endpoint-in-use", "peer-unverified", "unsupported-platform", "resource-limit", "io-unavailable", "closed", "eof", "cancelled", "timeout", "truncated-frame", "eof-drain-timeout"}};
  for (const char* reason : reasons) if (value == reason) return reason;
  throw AuthorityError{"invalid-argument"};
}
napi_value connection_fail(napi_env env, napi_callback_info info) {
  auto args = arguments(env, info, 1); auto c = receiver<Connection>(env, info, connection_tag);
  c->runtime->close(c, fixed_reason(string(env, args[0], 32))); return undefined(env);
}
napi_value connection_claim(napi_env env, napi_callback_info info) {
  arguments(env, info, 0); auto c = receiver<Connection>(env, info, connection_tag);
  StreamState expected = StreamState::open;
  const bool claimed = current(c) && c->state.compare_exchange_strong(expected, StreamState::open);
  napi_value result; checked(napi_get_boolean(env, claimed, &result)); return result;
}
template<bool Reserve> napi_value connection_bytes(napi_env env, napi_callback_info info) {
  auto args = arguments(env, info, 2); auto c = receiver<Connection>(env, info, connection_tag);
  const auto direction = string(env, args[0], 3); const size_t count = integer(env, args[1], per_direction_limit);
  if (direction != "in" && direction != "out") throw AuthorityError{"invalid-argument"};
  auto& facade = direction == "in" ? c->facade_in : c->facade_out;
  auto& retained = direction == "in" ? c->incoming : c->outgoing;
  if constexpr (Reserve) {
    if (!current(c, direction == "in")) throw AuthorityError{"closed"};
    if (!c->runtime->reserve(count, retained)) throw AuthorityError{"resource-limit"};
    facade += count;
  } else {
    size_t old = facade.load();
    do { if (count > old) throw AuthorityError{"invalid-argument"}; } while (!facade.compare_exchange_weak(old, old - count));
    c->runtime->release(count, retained);
  }
  return undefined(env);
}
napi_value writer_write(napi_env env, napi_callback_info info) {
  auto args = arguments(env, info, 2); auto writer = receiver<Writer>(env, info, writer_tag);
  auto c = writer->connection.lock(); if (!c) throw AuthorityError{"closed"};
  return write_bytes(env, c, args[0], integer(env, args[1], 5000), writer);
}
napi_value writer_finish(napi_env env, napi_callback_info info) {
  arguments(env, info, 0); auto writer = receiver<Writer>(env, info, writer_tag);
  auto c = writer->connection.lock();
  if (!c || !current(c) || writer->cancelled || writer->finished || c->write_busy ||
      writer->submitted.load() != writer->expected || Clock::now() >= writer->deadline) {
    if (c && writer->submitted.load() != 0 && c->state != StreamState::draining) c->runtime->close(c, "io-unavailable");
    throw AuthorityError{"closed"};
  }
  writer->finished = true; return undefined(env);
}
napi_value writer_cancel(napi_env env, napi_callback_info info) {
  arguments(env, info, 0); auto writer = receiver<Writer>(env, info, writer_tag); writer->cancelled = true;
  if (auto c = writer->connection.lock()) {
    if (writer->submitted.load() != 0 || c->write_busy) c->runtime->close(c, "cancelled"); else writer->finished = true;
  }
  return undefined(env);
}
napi_value connection_writer(napi_env env, napi_callback_info info) {
  auto args = arguments(env, info, 2); auto c = receiver<Connection>(env, info, connection_tag);
  const size_t size = integer(env, args[0], 1048577); const unsigned timeout = integer(env, args[1], 5000);
  if (!current(c)) throw AuthorityError{"closed"};
  const auto owner = std::atomic_load(&c->writer);
  if (c->write_busy || (owner && !owner->finished)) throw AuthorityError{"resource-limit"};
  auto writer = std::make_shared<Writer>(); writer->connection = c; writer->expected = size;
  writer->deadline = Clock::now() + std::chrono::milliseconds(timeout);
  napi_value result; checked(napi_create_object(env, &result)); checked(napi_type_tag_object(env, result, &writer_tag));
  napi_property_descriptor methods[] = {
    {"write", nullptr, guard<writer_write>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"finish", nullptr, guard<writer_finish>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"cancel", nullptr, guard<writer_cancel>, nullptr, nullptr, nullptr, napi_default, nullptr}
  };
  checked(napi_define_properties(env, result, 3, methods));
  auto wrapper = std::make_unique<Wrapper<Writer>>(Wrapper<Writer>{&writer_tag, writer});
  checked(napi_wrap(env, result, wrapper.get(), [](napi_env, void* p, void*) { delete static_cast<Wrapper<Writer>*>(p); }, nullptr, nullptr)); wrapper.release();
  std::atomic_store(&c->writer, writer); return result;
}

napi_value publish_connection(napi_env env, const std::shared_ptr<Connection>& c) {
  const auto peer = std::atomic_load(&c->peer);
  const auto profile = std::atomic_load(&c->profile);
  if (!peer || !profile) throw AuthorityError{"closed"};
  napi_value result, closed, facts; checked(napi_create_object(env, &result)); checked(napi_create_object(env, &facts));
  checked(napi_type_tag_object(env, result, &connection_tag)); checked(napi_create_promise(env, &c->closed_deferred, &closed));
  property(env, result, "closed", closed);
  property(env, facts, "principal", text(env, peer->principal));
  property(env, facts, "birth", text(env, peer->birth)); property(env, facts, "profileId", text(env, scope_snapshot(profile).profile_id));
  napi_value pid; checked(napi_create_int32(env, peer->pid, &pid)); property(env, facts, "pid", pid);
  checked(napi_object_freeze(env, facts)); property(env, result, "facts", facts);
  napi_property_descriptor methods[] = {
    {"state", nullptr, nullptr, guard<connection_state>, nullptr, nullptr, napi_default, nullptr},
    {"read", nullptr, guard<connection_read>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"write", nullptr, guard<connection_write>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"recheck", nullptr, guard<connection_recheck>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"close", nullptr, guard<connection_close>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"setReadable", nullptr, guard<connection_readable>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"onEof", nullptr, guard<connection_eof>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"adoptFraming", nullptr, guard<connection_adopt>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"acknowledgeEof", nullptr, guard<connection_ack>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"fail", nullptr, guard<connection_fail>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"claimRequest", nullptr, guard<connection_claim>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"reserveBytes", nullptr, guard<connection_bytes<true>>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"releaseBytes", nullptr, guard<connection_bytes<false>>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"acquireWriter", nullptr, guard<connection_writer>, nullptr, nullptr, nullptr, napi_default, nullptr}
  };
  checked(napi_define_properties(env, result, sizeof(methods) / sizeof(methods[0]), methods));
  auto wrapper = std::make_unique<Wrapper<Connection>>(Wrapper<Connection>{&connection_tag, c});
  checked(napi_wrap(env, result, wrapper.get(), [](napi_env, void* p, void*) { delete static_cast<Wrapper<Connection>*>(p); }, nullptr, nullptr)); wrapper.release();
  if (c->readable) { c->ready_dirty = true; c->runtime->wake_js(); }
  return result;
}
napi_value publish_listener(napi_env env, const std::shared_ptr<Listener>& l) {
  napi_value result, closed; checked(napi_create_object(env, &result));
  checked(napi_type_tag_object(env, result, &listener_tag)); checked(napi_create_promise(env, &l->closed_deferred, &closed));
  property(env, result, "closed", closed);
  napi_property_descriptor methods[] = {
    {"accept", nullptr, guard<listener_accept>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"close", nullptr, guard<listener_close>, nullptr, nullptr, nullptr, napi_default, nullptr}
  };
  checked(napi_define_properties(env, result, 2, methods));
  auto wrapper = std::make_unique<Wrapper<Listener>>(Wrapper<Listener>{&listener_tag, l});
  checked(napi_wrap(env, result, wrapper.get(), [](napi_env, void* p, void*) { delete static_cast<Wrapper<Listener>*>(p); }, nullptr, nullptr)); wrapper.release();
  return result;
}
napi_value connect(napi_env env, napi_callback_info info) {
  binding_receiver(env, info);
  auto args = arguments(env, info, 4); const unsigned pid = integer(env, args[1], 2147483647);
  const auto birth = string(env, args[2], 256); const unsigned timeout = integer(env, args[3], 5000);
  auto profile = retain_profile(env, args[0]);
  if (!canonical_birth(birth)) throw AuthorityError{"invalid-argument"};
  auto* runtime = runtime_for(env);
  if (runtime->connection_count.fetch_add(1) >= 256) { --runtime->connection_count; throw AuthorityError{"resource-limit"}; }
  std::shared_ptr<Connection> c;
  try { c = std::make_shared<Connection>(runtime); } catch (...) { --runtime->connection_count; throw; }
  c->counted = true; c->profile = profile; c->expected_pid = static_cast<int>(pid); c->expected_birth = birth;
  auto op = operation(runtime, timeout); op->connection = c; op->kind = Operation::connected;
  c->admission_deadline = op->deadline;
  if (runtime->authentication_count.fetch_add(1) >= 8) { --runtime->authentication_count; c->initial.reset(); throw AuthorityError{"resource-limit"}; }
  try { c->authentication_credit = runtime->credit(2); runtime->allocate_auth(c); } catch (...) { c->authentication_credit.reset(); --runtime->authentication_count; c->initial.reset(); throw; }
  auto job = std::make_shared<Job>(); job->owner = c; job->credit = runtime->credit(1); job->deadline = op->deadline; job->operation = op; c->control_running = true;
  job->run = [c] { c->channel = connect_endpoint(c->profile); };
  job->finish = [runtime, c](const char* error) {
    c->control_running = false;
    if (error || c->state == StreamState::closed) { runtime->close(c, error ? error : "closed"); return; }
    try {
      const auto result = runtime->platform->connect_result(c->channel, false);
      if (result.kind == IoResult::failed) throw AuthorityError{"io-unavailable"};
      c->connecting = result.kind == IoResult::pending;
      runtime->platform->watch(c->channel, c->id, false, c->connecting);
      if (!c->connecting) runtime->verify(c, false);
    } catch (const AuthorityError& e) { runtime->close(c, e.code); }
  };
  napi_value result = ticket(env, op); c->initial = op;
  try { runtime->enqueue_resource(c, [runtime, c, job] {
    c->id = runtime->next_id++;
    bool inserted = false;
    { std::lock_guard<std::mutex> lock(runtime->resources_mutex);
      for (auto& slot : runtime->connections) if (!slot) { slot = c; inserted = true; break; } }
    if (!inserted) {
      c->control_running = false; runtime->close(c, "resource-limit"); runtime->finish(c->initial, "resource-limit"); c->initial.reset(); return;
    }
    try { runtime->submit(job); } catch (...) { c->control_running = false; throw; }
  }); } catch (...) { c->initial.reset(); throw; }
  return result;
}
napi_value listen(napi_env env, napi_callback_info info) {
  binding_receiver(env, info);
  auto args = arguments(env, info, 4); const unsigned timeout = integer(env, args[2], 5000);
  const unsigned admission = integer(env, args[3], 5000);
  auto profile = retain_profile(env, args[0]); auto lease = retain_daemon_lease(env, args[1], profile);
  auto* runtime = runtime_for(env);
  if (runtime->listener_count.fetch_add(1) >= 8) { --runtime->listener_count; throw AuthorityError{"resource-limit"}; }
  std::shared_ptr<Listener> l;
  try { l = std::make_shared<Listener>(runtime); } catch (...) { --runtime->listener_count; throw; }
  l->counted = true; l->profile = profile; l->lease = lease; l->admission_ms = static_cast<int>(admission);
  l->accept_credit = runtime->credit(0);
#ifdef _WIN32
  if (runtime->connection_count.fetch_add(1) >= 256) { --runtime->connection_count; throw AuthorityError{"resource-limit"}; }
  l->retained_first = true; l->first_recycled = true;
#endif
  auto op = operation(runtime, timeout); op->listener = l; op->kind = Operation::listening;
  auto job = std::make_shared<Job>(); job->owner = l; job->credit = runtime->credit(1); job->deadline = op->deadline; job->operation = op; l->preparing = true;
  job->run = [l] { revalidate(l->profile); if (!valid(l->lease)) throw AuthorityError{"lease-unheld"}; l->endpoint = create_endpoint(l->profile); };
  job->finish = [runtime, l](const char* error) {
    l->preparing = false;
    if (error || l->state == StreamState::closed || !valid(l->lease) || Clock::now() >= l->initial->deadline) {
      runtime->close(l, error ? error : "timeout"); return;
    }
    auto expected = StreamState::authenticating;
    if (!l->state.compare_exchange_strong(expected, StreamState::open)) return;
    runtime->finish(l->initial); l->initial.reset();
  };
  napi_value result = ticket(env, op); l->initial = op;
  try { runtime->enqueue_resource(l, [runtime, l, job] {
    l->id = runtime->next_id++;
    bool inserted = false;
    { std::lock_guard<std::mutex> lock(runtime->resources_mutex);
      for (const auto& existing : runtime->listeners) if (existing && !existing->reaped &&
          scope_snapshot(existing->profile).directory_identity == scope_snapshot(l->profile).directory_identity) {
        l->preparing = false; runtime->close(l, "endpoint-in-use"); runtime->finish(l->initial, "endpoint-in-use"); l->initial.reset(); return;
      }
      for (auto& slot : runtime->listeners) if (!slot) { slot = l; inserted = true; break; } }
    if (!inserted) {
      l->preparing = false; runtime->close(l, "resource-limit"); runtime->finish(l->initial, "resource-limit"); l->initial.reset(); return;
    }
    try { runtime->submit(job); } catch (...) { l->preparing = false; throw; }
  }); } catch (...) { l->initial.reset(); throw; }
  return result;
}
} // namespace
} // namespace n04
void initialize_ipc(napi_env env, napi_value exports) {
  napi_value object; n04::checked(napi_create_object(env, &object));
  auto marker = std::make_unique<n04::BindingMarker>(); marker->env = env;
  n04::checked(napi_type_tag_object(env, object, &n04::binding_tag));
  n04::checked(napi_wrap(env, object, marker.get(), [](napi_env, void* p, void*) { delete static_cast<n04::BindingMarker*>(p); }, nullptr, nullptr)); marker.release();
  napi_property_descriptor methods[] = {
#ifdef KOM_PROFILE_TESTING
    {"configureInitializationTest", nullptr, n04::guard<n04::configure_initialization>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"controlTest", nullptr, n04::guard<n04::test_control>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"snapshotTest", nullptr, n04::guard<n04::test_snapshot>, nullptr, nullptr, nullptr, napi_default, nullptr},
#endif
    {"listen", nullptr, n04::guard<n04::listen>, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"connect", nullptr, n04::guard<n04::connect>, nullptr, nullptr, nullptr, napi_default, nullptr}
  };
  n04::checked(napi_define_properties(env, object, sizeof(methods) / sizeof(methods[0]), methods)); n04::property(env, exports, "ipc", object);
}
