// Standalone Windows transport control, never linked into or exported by the addon.
// Synthetic authority isolates pipe behavior; it does not test profile verification.
#ifdef _WIN32
#include "../src/ipc-windows.cc"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <initializer_list>

namespace n04 {
struct ProfileAuthority { ScopeSnapshot scope; bool live = true; };
void revalidate(const std::shared_ptr<ProfileAuthority>& profile) {
  if (!profile || !profile->live) throw AuthorityError{"profile-closed"};
}
ScopeSnapshot scope_snapshot(const std::shared_ptr<ProfileAuthority>& profile) {
  revalidate(profile);
  return profile->scope;
}
}
namespace {
using namespace n04;
void require(bool condition, const char* label) {
  if (!condition) {
    std::fprintf(stderr, "FAIL %s\n", label);
    // A failing control must not unwind OS-owned buffers before completion.
    std::_Exit(1);
  }
}
void marker(const char* text) { std::printf("PASS %s\n", text); std::fflush(stdout); }
IoResult await_accept(PlatformReactor& reactor, const std::shared_ptr<NativeChannel>& server, IoResult result) {
  const auto deadline = Clock::now() + std::chrono::seconds(3);
  while (result.kind == IoResult::pending && Clock::now() < deadline) {
    reactor.wait();
    result = reactor.accept_result(server);
  }
  require(result.kind == IoResult::complete && result.observed_at != Deadline{}, "accept completion observation");
  return result;
}
IoResult accepted(PlatformReactor& reactor, const std::shared_ptr<NativeChannel>& server, uint64_t id) {
  return await_accept(reactor, server, reactor.post_accept(server, id));
}
void retire(PlatformReactor& reactor, const std::shared_ptr<NativeChannel>& channel) {
  auto result = reactor.retire(channel);
  const auto deadline = Clock::now() + std::chrono::seconds(3);
  while (result == RetireResult::pending && Clock::now() < deadline) {
    reactor.wait();
    result = reactor.retire(channel);
  }
  require(result == (channel->first ? RetireResult::recycled : RetireResult::closed), "retirement drains");
  require(reactor.reaped(channel), "no remaining kernel ownership");
}
void transfer(PlatformReactor& reactor, const std::shared_ptr<NativeChannel>& client,
    const std::shared_ptr<NativeChannel>& server) {
  const std::array<unsigned char, 7> payload{'n', 'a', 't', 'i', 'v', 'e', '!'};
  auto written = reactor.write(client, payload.data(), payload.size());
  require(written.kind == IoResult::pending, "write waits for IOCP even synchronous success");
  const auto deadline = Clock::now() + std::chrono::seconds(3);
  while (written.kind == IoResult::pending && Clock::now() < deadline) {
    reactor.wait();
    written = reactor.write(client, payload.data(), payload.size());
  }
  require(written.kind == IoResult::complete && written.size == payload.size(), "write completion count");
  std::array<unsigned char, 7> received{};
  auto read = reactor.read(server, received.data(), received.size());
  while ((read.kind == IoResult::pending || read.kind == IoResult::again) && Clock::now() < deadline) {
    reactor.wait();
    read = reactor.read(server, received.data(), received.size());
  }
  require(read.kind == IoResult::complete && read.size == payload.size() && received == payload, "bounded byte transfer");
}
std::vector<unsigned char> raw_frame(const std::string& body) {
  require(!body.empty() && body.size() <= 512, "bounded raw server frame");
  std::vector<unsigned char> bytes{0, 0, static_cast<unsigned char>(body.size() >> 8),
    static_cast<unsigned char>(body.size() & 255)};
  bytes.insert(bytes.end(), body.begin(), body.end());
  return bytes;
}
bool raw_write(PlatformReactor& reactor, const std::shared_ptr<NativeChannel>& channel,
    const std::string& body, bool allow_closed = false, std::initializer_list<unsigned char> trailing = {}) {
  auto bytes = raw_frame(body);
  bytes.insert(bytes.end(), trailing.begin(), trailing.end());
  size_t sent = 0;
  const auto deadline = Clock::now() + std::chrono::seconds(3);
  while (sent < bytes.size() && Clock::now() < deadline) {
    const auto result = reactor.write(channel, bytes.data() + sent, bytes.size() - sent);
    if (result.kind == IoResult::pending || result.kind == IoResult::again) { reactor.wait(); continue; }
    if (result.kind != IoResult::complete || result.size == 0) {
      if (allow_closed) return false;
      require(false, "raw server write completion");
    }
    sent += result.size;
  }
  if (allow_closed && sent != bytes.size()) return false;
  require(sent == bytes.size(), "raw server write deadline");
  return true;
}
void raw_read_exact(PlatformReactor& reactor, const std::shared_ptr<NativeChannel>& channel,
    unsigned char* bytes, size_t length) {
  size_t received = 0;
  const auto deadline = Clock::now() + std::chrono::seconds(3);
  while (received < length && Clock::now() < deadline) {
    const auto result = reactor.read(channel, bytes + received, length - received);
    if (result.kind == IoResult::pending || result.kind == IoResult::again) { reactor.wait(); continue; }
    require(result.kind == IoResult::complete && result.size > 0, "raw server read completion");
    received += result.size;
  }
  require(received == length, "raw server read deadline");
}
std::string raw_read_frame(PlatformReactor& reactor, const std::shared_ptr<NativeChannel>& channel) {
  std::array<unsigned char, 4> prefix{};
  raw_read_exact(reactor, channel, prefix.data(), prefix.size());
  const size_t length = (static_cast<size_t>(prefix[0]) << 24) | (static_cast<size_t>(prefix[1]) << 16) |
    (static_cast<size_t>(prefix[2]) << 8) | prefix[3];
  require(length > 0 && length <= 512, "bounded raw client frame");
  std::array<unsigned char, 512> body{};
  raw_read_exact(reactor, channel, body.data(), length);
  return {reinterpret_cast<const char*>(body.data()), length};
}
void raw_server(const char* mode, const char* profile_id, const char* principal, const char* directory_identity) {
  require(std::strcmp(mode, "missing-ready") == 0 || std::strcmp(mode, "invalid-ready") == 0 ||
    std::strcmp(mode, "delayed-ready") == 0 || std::strcmp(mode, "ready-with-data") == 0,
    "raw server mode");
  auto own = observe_peer(own_pid());
  auto profile = std::make_shared<ProfileAuthority>();
  profile->scope = {"win32", "windows", principal, directory_identity, profile_id};
  auto reactor = make_platform_reactor();
  auto endpoint = create_endpoint(profile);
  auto first = prepare_accept(endpoint, false);
  const auto waiting = reactor->post_accept(first.channel, 1);
  require(waiting.kind == IoResult::pending, "raw server awaits native client");
  marker("raw-server-listening");
  await_accept(*reactor, first.channel, waiting);
  reactor->watch(first.channel, 1, true, false);
  const auto peer = channel_peer(first.channel);
  const auto hello = raw_read_frame(*reactor, first.channel);
  const std::string prefix = "[\"kom-native-ipc-v1\",\"client\",\"" + std::string(profile_id) + "\"," +
    std::to_string(peer->pid) + ",\"" + peer->birth + "\",\"";
  require(hello.size() == prefix.size() + 66 && hello.compare(0, prefix.size(), prefix) == 0 &&
    hello.compare(hello.size() - 2, 2, "\"]") == 0, "raw client hello identity");
  const auto client_nonce = hello.substr(prefix.size(), 64);
  require(client_nonce.find_first_not_of("0123456789abcdef") == std::string::npos, "raw client nonce");
  marker("raw-client-hello-verified");
  const auto server_nonce = random_nonce();
  raw_write(*reactor, first.channel, "[\"kom-native-ipc-v1\",\"server\",\"" + std::string(profile_id) +
    "\"," + std::to_string(own->pid) + ",\"" + own->birth + "\",\"" + client_nonce + "\",\"" + server_nonce + "\"]");
  require(raw_read_frame(*reactor, first.channel) ==
    "[\"kom-native-ipc-v1\",\"confirm\",\"" + server_nonce + "\"]", "raw client confirmation");
  marker("raw-client-confirmation-verified");
  if (std::strcmp(mode, "ready-with-data") == 0) {
    raw_write(*reactor, first.channel,
      "[\"kom-native-ipc-v1\",\"ready\",\"" + client_nonce + "\",\"" + server_nonce + "\"]",
      false, {17, 23});
    marker("ready-and-application-bytes-submitted-together");
    Sleep(1300);
  } else if (std::strcmp(mode, "invalid-ready") == 0) {
    auto wrong = client_nonce; wrong[0] = wrong[0] == '0' ? '1' : '0';
    raw_write(*reactor, first.channel, "[\"kom-native-ipc-v1\",\"ready\",\"" + wrong + "\",\"" + server_nonce + "\"]");
    marker("invalid-ready-sent");
    // Keep the pipe open beyond the client's original 1000-ms deadline. A
    // peer-unverified result can then only come from parsing bad READY, not
    // from this fixture closing the pipe before the client reads it.
    Sleep(1300);
  } else {
    marker("ready-withheld-after-confirmation");
    Sleep(std::strcmp(mode, "delayed-ready") == 0 ? 1300 : 1200);
    if (std::strcmp(mode, "delayed-ready") == 0) {
      marker("late-ready-attempted");
      // The client should have exhausted its original 1000-ms deadline. A
      // failed late write is expected and is not evidence of client receipt.
      try { (void)raw_write(*reactor, first.channel,
        "[\"kom-native-ipc-v1\",\"ready\",\"" + client_nonce + "\",\"" + server_nonce + "\"]", true); }
      catch (const AuthorityError&) {}
    }
  }
  reactor->cancel(first.channel);
  retire(*reactor, first.channel);
  close_endpoint(endpoint);
  require(endpoint_reaped(endpoint), "raw server endpoint reaped");
  marker("raw-server-closed");
}
void run() {
  auto own = observe_peer(own_pid());
  auto profile = std::make_shared<ProfileAuthority>();
  profile->scope = {"win32", "windows", own->principal, "fixture-" + random_nonce(),
    "00000000-0000-4000-8000-000000000001"};
  auto reactor = make_platform_reactor();
  auto endpoint = create_endpoint(profile);
  const auto first_handle = endpoint->first->handle;
  require(endpoint_retains_first(endpoint), "retained first reservation");
  DWORD flags = 0, out_buffer = 0, in_buffer = 0, instances = 0;
  require(GetNamedPipeInfo(first_handle, &flags, &out_buffer, &in_buffer, &instances) != FALSE,
    "effective pipe configuration");
  require((flags & PIPE_TYPE_MESSAGE) == 0 && instances == PIPE_UNLIMITED_INSTANCES, "byte mode and instance limit");
  std::printf("OBSERVED pipe-input=%lu pipe-output=%lu client-mask=%lu\n", in_buffer, out_buffer, client_access);
  verify_security(first_handle, own->principal);
  DWORD handle_flags = 0;
  require(GetHandleInformation(first_handle, &handle_flags) && !(handle_flags & HANDLE_FLAG_INHERIT), "noninherited server");
  marker("explicit protected pipe ACL and byte-mode configuration");

  auto first = prepare_accept(endpoint, false);
  require(first.channel && first.retained_first, "first prepare");
  auto client = connect_endpoint(profile); // Exercise the documented pre-post race.
  reactor->watch(client, 2, true, false);
  const auto race = reactor->post_accept(first.channel, 1);
  require(race.kind == IoResult::complete && race.observed_at != Deadline{}, "ERROR_PIPE_CONNECTED direct branch");
  require(reactor->reaped(first.channel), "direct connected has no ghost packet");
  require(channel_peer(first.channel)->pid == own_pid() && channel_peer(client)->pid == own_pid(), "both pipe PID queries");
  require(channel_peer(client)->birth == own->birth, "peer exact birth");
  require(GetHandleInformation(client->pipe->handle, &handle_flags) && !(handle_flags & HANDLE_FLAG_INHERIT), "noninherited client");
  transfer(*reactor, client, first.channel);
  retire(*reactor, client);
  retire(*reactor, first.channel);
  require(endpoint->first->handle == first_handle && endpoint->first_available, "first survives recycle");
  marker("client before posting, PID witnesses, transfer and first recycle");

  bool collided = false;
  try { auto collision = create_endpoint(profile); (void)collision; }
  catch (const AuthorityError& error) { collided = std::strcmp(error.code, "endpoint-in-use") == 0; }
  require(collided, "first name held between connections");
  first = prepare_accept(endpoint, false);
  require(reactor->post_accept(first.channel, 3).kind == IoResult::pending, "posted first accept");
  client = connect_endpoint(profile);
  reactor->watch(client, 4, true, false);
  IoResult completion{IoResult::pending};
  const auto deadline = Clock::now() + std::chrono::seconds(3);
  while (completion.kind == IoResult::pending && Clock::now() < deadline) {
    reactor->wait();
    completion = reactor->accept_result(first.channel);
  }
  require(completion.kind == IoResult::complete && completion.observed_at != Deadline{}, "client after posting");
  require(completion.observed_at <= Clock::now(), "accept clock fixed before harvest");
  auto extra = prepare_accept(endpoint, true);
  require(extra.channel && !extra.retained_first, "ordinary concurrent instance");
  auto second_client = connect_endpoint(profile);
  reactor->watch(second_client, 6, true, false);
  accepted(*reactor, extra.channel, 5);
  transfer(*reactor, second_client, extra.channel);
  retire(*reactor, extra.channel);
  retire(*reactor, second_client);
  retire(*reactor, client);
  retire(*reactor, first.channel);
  marker("posted accept, concurrent instance, first-instance collision and reuse");

  first = prepare_accept(endpoint, false);
  require(reactor->post_accept(first.channel, 7).kind == IoResult::pending, "cancel pending accept setup");
  reactor->cancel(first.channel);
  require(!reactor->reaped(first.channel), "CancelIoEx is not completion");
  retire(*reactor, first.channel);
  require(endpoint->first->handle == first_handle, "cancel preserves first handle");
  marker("pending accept cancellation drains before recycling");

  std::vector<std::shared_ptr<NativeChannel>> servers, clients;
  servers.reserve(128); clients.reserve(128);
  for (size_t i = 0; i < 128; ++i) {
    auto slot = prepare_accept(endpoint, true);
    // The retained first instance has just been disconnected. Post its accept
    // before connecting, as the common reactor does when recycling the instance.
    auto result = reactor->post_accept(slot.channel, 1001 + i * 2);
    require(result.kind == IoResult::pending, "post capacity instance before connecting");
    auto peer = connect_endpoint(profile);
    reactor->watch(peer, 1000 + i * 2, true, false);
    await_accept(*reactor, slot.channel, result);
    reactor->watch(slot.channel, 1001 + i * 2, true, false);
    servers.push_back(slot.channel);
    clients.push_back(peer);
  }
  require(pipe_count.load() == 256, "all handles including first charged");
  bool full = false;
  try { auto rejected = prepare_accept(endpoint, true); (void)rejected; }
  catch (const AuthorityError& error) { full = std::strcmp(error.code, "resource-limit") == 0; }
  require(full, "257th pipe reservation rejected");
  std::array<unsigned char, 1> idle{};
  for (const auto& server : servers) {
    require(reactor->read(server, idle.data(), idle.size()).kind == IoResult::again, "idle read does not submit");
    require(!server->input.pending, "idle no kernel read");
  }
  transfer(*reactor, clients[64], servers[64]);
  marker("256-handle ceiling and active peer behind 64 idle peers");

  std::array<unsigned char, chunk_limit> payload{};
  for (size_t i = 0; i < 64; ++i)
    require(reactor->write(clients[i], payload.data(), payload.size()).kind == IoResult::pending, "64 pending operations");
  full = false;
  try { reactor->write(clients[64], payload.data(), payload.size()); }
  catch (const AuthorityError& error) { full = std::strcmp(error.code, "resource-limit") == 0; }
  require(full && !clients[64]->output.pending, "65th operation rejected before submission");
  for (auto& peer : clients) reactor->cancel(peer);
  for (auto& peer : clients) retire(*reactor, peer);
  for (auto& server : servers) retire(*reactor, server);
  require(pipe_count.load() == 1, "only first retained after all peers reaped");
  close_endpoint(endpoint);
  require(endpoint_reaped(endpoint) && pipe_count.load() == 0, "first closes last");
  marker("64-operation ceiling, late cancellation completion and final first close");

  // The async cleanup owner must keep caller buffers alive while the defensive
  // destructor drains. Force pending IOCP ownership at destruction, then inspect
  // retained channel storage without invoking a callback or reusing a pipe.
  auto cleanup_reactor = make_platform_reactor();
  auto cleanup_endpoint = create_endpoint(profile);
  auto cleanup_server = prepare_accept(cleanup_endpoint, false).channel;
  auto cleanup_client = connect_endpoint(profile);
  cleanup_reactor->watch(cleanup_client, 2001, false, false);
  accepted(*cleanup_reactor, cleanup_server, 2002);
  require(cleanup_reactor->write(cleanup_client, payload.data(), payload.size()).kind == IoResult::pending,
    "cleanup has kernel-owned write before destructor");
  cleanup_reactor.reset();
  require(!cleanup_client->output.pending && cleanup_client->cancelled,
    "destructor drains before storage release");
  cleanup_client.reset();
  cleanup_server.reset();
  cleanup_endpoint.reset();
  require(pipe_count.load() == 0, "cleanup releases every pipe after reaping");
  marker("defensive cleanup drains pending completion with caller buffer retained");
}
}
int main(int argc, char** argv) {
  try {
    if (argc == 6 && std::strcmp(argv[1], "raw-server") == 0)
      raw_server(argv[2], argv[3], argv[4], argv[5]);
    else { require(argc == 1, "fixture arguments"); run(); }
    return 0;
  }
  catch (const n04::AuthorityError& error) { std::fprintf(stderr, "FAIL authority-category=%s\n", error.code); }
  catch (...) { std::fprintf(stderr, "FAIL unexpected native exception\n"); }
  std::_Exit(1);
}
#else
int main() { return 77; }
#endif
