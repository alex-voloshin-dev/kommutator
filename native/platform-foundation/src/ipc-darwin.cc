#include "ipc-reactor.h"
#ifdef __APPLE__
#include <cstddef>
#include <cerrno>
#include <cstring>
#include <fcntl.h>
#include <sys/acl.h>
#include <sys/attr.h>
#include <sys/event.h>
#include <sys/mount.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>
#include <map>
namespace n04 {
struct NativeChannel {
  std::shared_ptr<NativeEndpoint> accepting;
  int watched_fd = -1;
  uint64_t id = 0;
  bool posted = false;
  bool connecting = false;
  Deadline accepted_at{};
  int fd = -1;
  explicit NativeChannel(int value) : fd(value) {}
  ~NativeChannel() { if (fd >= 0) ::close(fd); }
};
struct NativeEndpoint {
  std::shared_ptr<ProfileAuthority> authority;
  std::shared_ptr<NativeChannel> socket;
  dev_t device = 0; ino_t inode = 0;
  bool removed = false;
};
namespace {
constexpr const char* leaf = "agentd-native-v1.sock";
sockaddr_un address(const std::shared_ptr<ProfileAuthority>& profile) {
  const auto scope = scope_snapshot(profile);
  if (scope.environment != "macos" || scope.platform != "darwin") throw AuthorityError{"profile-unsafe"};
  const auto binding = endpoint_binding(profile);
  const auto path = binding.canonical_directory + "/" + leaf;
  sockaddr_un addr{};
  if (path.size() + 1 > sizeof(addr.sun_path)) throw AuthorityError{"profile-unsafe"};
  addr.sun_family = AF_UNIX; addr.sun_len = sizeof(addr);
  std::memcpy(addr.sun_path, path.c_str(), path.size() + 1);
  return addr;
}
std::shared_ptr<NativeChannel> socket_channel(int fd = -1) {
  if (fd < 0) fd = socket(AF_UNIX, SOCK_STREAM, 0);
  if (fd < 0) throw AuthorityError{"io-unavailable"};
  std::shared_ptr<NativeChannel> channel;
  try { channel = std::make_shared<NativeChannel>(fd); } catch (...) { ::close(fd); throw; }
  int one = 1, size = static_cast<int>(chunk_limit);
  if (fcntl(fd, F_SETFD, FD_CLOEXEC) < 0 || fcntl(fd, F_SETFL, O_NONBLOCK) < 0 ||
      setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof(one)) < 0 ||
      setsockopt(fd, SOL_SOCKET, SO_SNDBUF, &size, sizeof(size)) < 0 ||
      setsockopt(fd, SOL_SOCKET, SO_RCVBUF, &size, sizeof(size)) < 0) throw AuthorityError{"io-unavailable"};
  return channel;
}
bool supports_socket_acls(int directory_handle, dev_t device) {
  struct statfs filesystem{};
  struct stat mount{};
  if (fstatfs(directory_handle, &filesystem) != 0 ||
      stat(filesystem.f_mntonname, &mount) != 0 || mount.st_dev != device)
    return false;
  attrlist requested{};
  requested.bitmapcount = ATTR_BIT_MAP_COUNT;
  requested.volattr = ATTR_VOL_INFO | ATTR_VOL_CAPABILITIES;
  struct VolumeObservation {
    uint32_t length = 0;
    vol_capabilities_attr_t capabilities{};
  } observed;
  if (getattrlist(filesystem.f_mntonname, &requested, &observed, sizeof(observed), 0) != 0 ||
      observed.length != sizeof(observed)) return false;
  constexpr auto index = VOL_CAPABILITIES_INTERFACES;
  constexpr auto mask = VOL_CAP_INT_EXTENDED_SECURITY;
  return (observed.capabilities.valid[index] & mask) != 0 &&
    (observed.capabilities.capabilities[index] & mask) != 0;
}
void verify_socket(const std::shared_ptr<ProfileAuthority>& profile, struct stat& st) {
  auto binding = endpoint_binding(profile);
  if (fstatat(binding.directory_handle, leaf, &st, AT_SYMLINK_NOFOLLOW) != 0)
    throw AuthorityError{errno == ENOENT ? "io-unavailable" : "profile-unsafe"};
  if (!S_ISSOCK(st.st_mode) || st.st_uid != geteuid() || (st.st_mode & 0777) != 0600)
    throw AuthorityError{"profile-unsafe"};
  const auto path = binding.canonical_directory + "/" + leaf;
  errno = 0;
  acl_t acl = acl_get_link_np(path.c_str(), ACL_TYPE_EXTENDED);
  if (!acl) {
    if (errno != ENOENT || !supports_socket_acls(binding.directory_handle, st.st_dev))
      throw AuthorityError{"profile-unsafe"};
    // ENOENT alone cannot distinguish an absent ACL from a changed pathname.
    // Query the same leaf relative to the held directory, without following it.
    struct AttributeObservation {
      uint32_t length = 0;
      attribute_set_t returned{};
      std::array<unsigned char, ATTR_MAX_BUFFER - sizeof(uint32_t) - sizeof(attribute_set_t)> extra{};
    } observation;
    static_assert(sizeof(observation) == ATTR_MAX_BUFFER);
    attrlist requested{};
    requested.bitmapcount = ATTR_BIT_MAP_COUNT;
    requested.commonattr = ATTR_CMN_RETURNED_ATTRS | ATTR_CMN_EXTENDED_SECURITY;
    // Darwin retains the fixed attrreference_t slot even when the returned
    // bitmap reports no extended security; reject any additional data.
    if (getattrlistat(binding.directory_handle, leaf, &requested, &observation,
          sizeof(observation), FSOPT_NOFOLLOW | FSOPT_REPORT_FULLSIZE) != 0 ||
        observation.length != offsetof(AttributeObservation, extra) + sizeof(attrreference_t) ||
        (observation.returned.commonattr & ATTR_CMN_RETURNED_ATTRS) == 0 ||
        (observation.returned.commonattr & ATTR_CMN_EXTENDED_SECURITY) != 0 ||
        observation.returned.volattr != 0 || observation.returned.dirattr != 0 ||
        observation.returned.fileattr != 0 || observation.returned.forkattr != 0)
      throw AuthorityError{"profile-unsafe"};
    struct stat after{};
    if (fstatat(binding.directory_handle, leaf, &after, AT_SYMLINK_NOFOLLOW) != 0 ||
        !S_ISSOCK(after.st_mode) || after.st_uid != st.st_uid ||
        (after.st_mode & 0777) != 0600 || after.st_dev != st.st_dev || after.st_ino != st.st_ino)
      throw AuthorityError{"profile-unsafe"};
    return;
  }
  const ssize_t acl_bytes = acl_size(acl);
  const bool acl_validated = acl_bytes > 0 && acl_bytes <= 4096 && acl_valid(acl) == 0;
  // Darwin returns 0 for an entry, and -1/EINVAL when there is no entry.
  // Preserve errno before acl_free; any entry or other failure is unsafe.
  acl_entry_t entry{}; errno = 0;
  const int status = acl_get_entry(acl, ACL_FIRST_ENTRY, &entry);
  const int entry_error = errno;
  const int released = acl_free(acl);
  if (!acl_validated || status != -1 || entry_error != EINVAL || released != 0)
    throw AuthorityError{"profile-unsafe"};
}
class DarwinReactor final : public PlatformReactor {
  int queue_ = -1;
  std::map<int, uint64_t> registered_;
  void filter(int fd, int16_t kind, uint16_t flags, uint64_t id) {
    struct kevent event{}; EV_SET(&event, fd, kind, flags, 0, 0, reinterpret_cast<void*>(static_cast<uintptr_t>(id)));
    if (kevent(queue_, &event, 1, nullptr, 0, nullptr) != 0 && errno != ENOENT)
      throw AuthorityError{"io-unavailable"};
  }
 public:
  DarwinReactor() {
    queue_ = kqueue();
    if (queue_ < 0) throw AuthorityError{"io-unavailable"};
    if (fcntl(queue_, F_SETFD, FD_CLOEXEC) < 0) { ::close(queue_); queue_ = -1; throw AuthorityError{"io-unavailable"}; }
    struct kevent event{}; EV_SET(&event, 1, EVFILT_USER, EV_ADD | EV_CLEAR, 0, 0, nullptr);
    if (kevent(queue_, &event, 1, nullptr, 0, nullptr) != 0) { ::close(queue_); queue_ = -1; throw AuthorityError{"io-unavailable"}; }
  }
  ~DarwinReactor() override { if (queue_ >= 0) ::close(queue_); }
  void wake() noexcept override {
    struct kevent event{}; EV_SET(&event, 1, EVFILT_USER, 0, NOTE_TRIGGER, 0, nullptr);
    (void)kevent(queue_, &event, 1, nullptr, 0, nullptr);
  }
  std::vector<ReadyEvent> wait() override {
    std::array<struct kevent, 256> events{}; timespec timeout{0, 10'000'000};
    const int count = kevent(queue_, nullptr, 0, events.data(), static_cast<int>(events.size()), &timeout);
    if (count < 0 && errno != EINTR) throw AuthorityError{"io-unavailable"};
    std::vector<ReadyEvent> ready;
    for (int i = 0; i < count; ++i) {
      const auto& event = events[static_cast<size_t>(i)];
      if (event.filter == EVFILT_USER) continue;
      const auto id = static_cast<uint64_t>(reinterpret_cast<uintptr_t>(event.udata));
      ready.push_back({id, event.filter == EVFILT_READ, event.filter == EVFILT_WRITE,
        event.filter == EVFILT_READ && (event.flags & EV_EOF) != 0});
    }
    return ready;
  }
  void watch(const std::shared_ptr<NativeChannel>& channel, uint64_t id, bool read, bool write) override {
    channel->watched_fd = channel->fd; channel->id = id;
    registered_[channel->fd] = id;
    filter(channel->fd, EVFILT_READ, EV_ADD | (read ? EV_ENABLE : EV_DISABLE), id);
    filter(channel->fd, EVFILT_WRITE, EV_ADD | (write ? EV_ENABLE : EV_DISABLE), id);
  }
  void unwatch(const std::shared_ptr<NativeChannel>& channel) noexcept override {
    if (channel->watched_fd < 0) return;
    try { filter(channel->watched_fd, EVFILT_READ, EV_DELETE, 0); filter(channel->watched_fd, EVFILT_WRITE, EV_DELETE, 0); } catch (...) {}
    registered_.erase(channel->watched_fd); channel->watched_fd = -1;
  }
  IoResult connect_result(const std::shared_ptr<NativeChannel>& channel, bool ready) override {
    if (!channel->connecting) return {IoResult::complete};
    if (!ready) return {IoResult::pending};
    int error = 0; socklen_t size = sizeof(error);
    if (getsockopt(channel->fd, SOL_SOCKET, SO_ERROR, &error, &size) != 0 || size != sizeof(error))
      return {IoResult::failed};
    if (error == EINPROGRESS || error == EALREADY) return {IoResult::pending};
    if (error != 0) return {IoResult::failed};
    channel->connecting = false;
    return {IoResult::complete};
  }
  IoResult post_accept(const std::shared_ptr<NativeChannel>& channel, uint64_t id) override {
    if (!channel->accepting || channel->posted) return {IoResult::failed, 0};
    channel->id = id; channel->posted = true;
    channel->watched_fd = channel->accepting->socket->fd;
    filter(channel->watched_fd, EVFILT_READ, EV_ADD | EV_ENABLE, id);
    return accept_result(channel);
  }
  IoResult accept_result(const std::shared_ptr<NativeChannel>& channel) override {
    if (!channel->accepting || !channel->posted) return {IoResult::failed, 0};
    const int fd = accept(channel->accepting->socket->fd, nullptr, nullptr);
    if (fd < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR)) return {IoResult::pending, 0};
    if (fd < 0) return {IoResult::failed, 0};
    const auto observed = Clock::now();
    unwatch(channel);
    auto accepted = socket_channel(fd); channel->fd = accepted->fd; accepted->fd = -1;
    channel->accepting.reset(); channel->posted = false; channel->accepted_at = observed;
    return {IoResult::complete, 0, observed};
  }
  RetireResult retire(const std::shared_ptr<NativeChannel>& channel) noexcept override {
    cancel(channel); channel->accepting.reset(); channel->posted = false;
    const int fd = channel->fd; channel->fd = -1;
    if (fd >= 0 && ::close(fd) != 0) return RetireResult::failed;
    return RetireResult::closed;
  }
  IoResult read(const std::shared_ptr<NativeChannel>& channel, unsigned char* bytes, size_t size) override {
    iovec vector{bytes, size}; alignas(cmsghdr) std::array<unsigned char, CMSG_SPACE(sizeof(int) * 256)> control{};
    msghdr message{}; message.msg_iov = &vector; message.msg_iovlen = 1;
    message.msg_control = control.data(); message.msg_controllen = control.size();
    const ssize_t count = recvmsg(channel->fd, &message, 0);
    bool ancillary = (message.msg_flags & MSG_CTRUNC) != 0;
    if (count >= 0) for (auto* header = CMSG_FIRSTHDR(&message); header; header = CMSG_NXTHDR(&message, header)) {
      ancillary = true;
      if (header->cmsg_level == SOL_SOCKET && header->cmsg_type == SCM_RIGHTS && header->cmsg_len >= CMSG_LEN(0)) {
        const auto handles = (header->cmsg_len - CMSG_LEN(0)) / sizeof(int);
        for (size_t i = 0; i < handles; ++i) {
          int received = -1; std::memcpy(&received, CMSG_DATA(header) + i * sizeof(int), sizeof(int));
          if (received >= 0) ::close(received);
        }
      }
    }
    if (ancillary) return {IoResult::failed, 0};
    if (count > 0) return {IoResult::complete, static_cast<size_t>(count)};
    if (count == 0) return {IoResult::eof, 0};
    if (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR) return {IoResult::again, 0};
    return {IoResult::failed, 0};
  }
  IoResult write(const std::shared_ptr<NativeChannel>& channel, const unsigned char* bytes, size_t size) override {
    const ssize_t count = send(channel->fd, bytes, size, 0);
    if (count >= 0) return {IoResult::complete, static_cast<size_t>(count)};
    if (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR) return {IoResult::again, 0};
    return {IoResult::failed, 0};
  }
  void cancel(const std::shared_ptr<NativeChannel>& channel) noexcept override {
    unwatch(channel); if (channel->fd >= 0) (void)shutdown(channel->fd, SHUT_RDWR);
  }
  bool reaped(const std::shared_ptr<NativeChannel>&) const noexcept override { return true; }
};
}
std::unique_ptr<PlatformReactor> make_platform_reactor() { return std::make_unique<DarwinReactor>(); }
std::shared_ptr<NativeEndpoint> create_endpoint(const std::shared_ptr<ProfileAuthority>& profile) {
  revalidate(profile); const auto addr = address(profile); const auto binding = endpoint_binding(profile);
  struct stat existing{};
  if (fstatat(binding.directory_handle, leaf, &existing, AT_SYMLINK_NOFOLLOW) == 0 || errno != ENOENT)
    throw AuthorityError{"endpoint-in-use"};
  auto endpoint = std::make_shared<NativeEndpoint>(); endpoint->authority = profile; endpoint->socket = socket_channel();
  if (bind(endpoint->socket->fd, reinterpret_cast<const sockaddr*>(&addr), sizeof(addr)) != 0)
    throw AuthorityError{errno == EADDRINUSE ? "endpoint-in-use" : "io-unavailable"};
  // From this point failures retain the newly created path for explicit recovery;
  // never infer ownership from a failed connect and never unlink existing state.
  struct stat created{};
  if (fstatat(binding.directory_handle, leaf, &created, AT_SYMLINK_NOFOLLOW) != 0 || !S_ISSOCK(created.st_mode))
    throw AuthorityError{"profile-unsafe"};
  endpoint->device = created.st_dev; endpoint->inode = created.st_ino;
  if (fchmodat(binding.directory_handle, leaf, 0600, AT_SYMLINK_NOFOLLOW) != 0) throw AuthorityError{"profile-unsafe"};
  revalidate(profile); verify_socket(profile, created);
  if (created.st_dev != endpoint->device || created.st_ino != endpoint->inode) throw AuthorityError{"profile-unsafe"};
  if (listen(endpoint->socket->fd, 8) != 0) throw AuthorityError{"io-unavailable"};
  return endpoint;
}
std::shared_ptr<NativeChannel> connect_endpoint(const std::shared_ptr<ProfileAuthority>& profile) {
  revalidate(profile); auto addr = address(profile); struct stat before{}; verify_socket(profile, before);
  auto channel = socket_channel();
  if (connect(channel->fd, reinterpret_cast<const sockaddr*>(&addr), sizeof(addr)) != 0 && errno != EINPROGRESS)
    throw AuthorityError{"io-unavailable"};
  // Even an immediate connect must pass reactor readiness and SO_ERROR before
  // peer admission. This keeps one bounded completion path for all clients.
  channel->connecting = true;
  revalidate(profile); struct stat after{}; verify_socket(profile, after);
  if (before.st_dev != after.st_dev || before.st_ino != after.st_ino) throw AuthorityError{"profile-unsafe"};
  return channel;
}
bool endpoint_retains_first(const std::shared_ptr<NativeEndpoint>&) noexcept { return false; }
AcceptChannel prepare_accept(const std::shared_ptr<NativeEndpoint>& endpoint, bool allow_additional) {
  if (!allow_additional || !endpoint->socket) return {};
  auto channel = std::make_shared<NativeChannel>(-1); channel->accepting = endpoint;
  return {channel, false};
}
bool endpoint_reaped(const std::shared_ptr<NativeEndpoint>& endpoint) noexcept { return !endpoint->socket; }
void close_endpoint(const std::shared_ptr<NativeEndpoint>& endpoint) {
  endpoint->socket.reset();
  if (endpoint->removed) return;
  // Logical invalidation still permits cleanup of this exact created inode,
  // but a changed held chain never authorizes unlink.
  revalidate_for_cleanup(endpoint->authority); const auto binding = cleanup_endpoint_binding(endpoint->authority);
  struct stat current{};
  if (fstatat(binding.directory_handle, leaf, &current, AT_SYMLINK_NOFOLLOW) != 0 ||
      current.st_dev != endpoint->device || current.st_ino != endpoint->inode || !S_ISSOCK(current.st_mode))
    throw AuthorityError{"profile-unsafe"};
  if (unlinkat(binding.directory_handle, leaf, 0) != 0) throw AuthorityError{"io-unavailable"};
  endpoint->removed = true;
}
std::shared_ptr<PeerProcess> channel_peer(const std::shared_ptr<NativeChannel>& channel) {
  uid_t uid{}; gid_t gid{}; pid_t pid{}; socklen_t length = sizeof(pid);
  if (getpeereid(channel->fd, &uid, &gid) != 0 ||
      getsockopt(channel->fd, SOL_LOCAL, LOCAL_PEERPID, &pid, &length) != 0 || length != sizeof(pid) || pid < 1)
    throw AuthorityError{"peer-unverified"};
  auto peer = observe_peer(pid);
  if (peer->principal != std::to_string(uid)) throw AuthorityError{"peer-unverified"};
  return peer;
}
}
#endif
