// Target-only transport controls; never linked into either addon. Synthetic
// held-directory authority isolates the backend, not N03 profile qualification.
#ifdef __APPLE__
#include "../src/ipc-darwin.cc"
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <limits.h>
#include <membership.h>

namespace n04 {
struct ProfileAuthority {
  ScopeSnapshot scope;
  std::string path;
  int directory = -1;
  dev_t device = 0;
  ino_t inode = 0;
  bool live = true;
  ~ProfileAuthority() { if (directory >= 0) ::close(directory); }
};
void revalidate_for_cleanup(const std::shared_ptr<ProfileAuthority>& profile) {
  struct stat held{}, named{};
  if (!profile || fstat(profile->directory, &held) != 0 || lstat(profile->path.c_str(), &named) != 0 ||
      !S_ISDIR(named.st_mode) || held.st_dev != profile->device || held.st_ino != profile->inode ||
      named.st_dev != profile->device || named.st_ino != profile->inode) throw AuthorityError{"profile-unsafe"};
}
void revalidate(const std::shared_ptr<ProfileAuthority>& profile) {
  if (!profile || !profile->live) throw AuthorityError{"profile-closed"};
  revalidate_for_cleanup(profile);
}
ScopeSnapshot scope_snapshot(const std::shared_ptr<ProfileAuthority>& profile) {
  revalidate(profile); return profile->scope;
}
EndpointBinding cleanup_endpoint_binding(const std::shared_ptr<ProfileAuthority>& profile) {
  revalidate_for_cleanup(profile); return {profile->path, profile->directory};
}
EndpointBinding endpoint_binding(const std::shared_ptr<ProfileAuthority>& profile) {
  revalidate(profile); return {profile->path, profile->directory};
}
}
namespace {
using namespace n04;
void require(bool condition, const char* label) {
  if (!condition) { std::fprintf(stderr, "FAIL %s (errno=%d)\n", label, errno); std::exit(1); }
}
void marker(const char* label) { std::printf("PASS %s\n", label); std::fflush(stdout); }
void phase(const char* label) { std::printf("OBSERVED phase=%s\n", label); std::fflush(stdout); }
template<class Function> void rejects(Function action, const char* expected, const char* label) {
  try { action(); } catch (const AuthorityError& error) { require(std::strcmp(error.code, expected) == 0, label); return; }
  require(false, label);
}
std::shared_ptr<ProfileAuthority> profile(const std::string& path) {
  auto value = std::make_shared<ProfileAuthority>(); value->path = path;
  value->directory = open(path.c_str(), O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW);
  require(value->directory >= 0, "open fixture directory");
  struct stat st{}; require(fstat(value->directory, &st) == 0, "stat fixture directory");
  value->device = st.st_dev; value->inode = st.st_ino;
  value->scope = {"darwin", "macos", std::to_string(geteuid()), std::to_string(st.st_ino),
    "00000000-0000-4000-8000-000000000001"};
  return value;
}
struct Fixture {
  std::string path;
  Fixture() {
    char name[] = "/tmp/kom-ipc-darwin-XXXXXX";
    char* made = mkdtemp(name); require(made != nullptr, "private test directory");
    char canonical[PATH_MAX]{}; require(realpath(made, canonical) != nullptr, "canonical test path"); path = canonical;
    require(chmod(path.c_str(), 0700) == 0, "private test mode");
    acl_t empty = acl_init(0); require(empty != nullptr, "empty directory ACL");
    const int applied = acl_set_file(path.c_str(), ACL_TYPE_EXTENDED, empty);
    const int freed = acl_free(empty); require(applied == 0 && freed == 0, "remove inherited fixture ACL");
  }
  ~Fixture() { std::error_code error; std::filesystem::remove_all(path, error); }
};
void observe_fresh_socket(const std::shared_ptr<ProfileAuthority>& p) {
  auto channel = socket_channel();
  const auto addr = address(p);
  require(bind(channel->fd, reinterpret_cast<const sockaddr*>(&addr), sizeof(addr)) == 0,
    "bind socket for metadata observation");
  struct stat initial{}, updated{};
  require(fstatat(p->directory, leaf, &initial, AT_SYMLINK_NOFOLLOW) == 0, "stat freshly bound socket");
  require(fchmodat(p->directory, leaf, 0600, AT_SYMLINK_NOFOLLOW) == 0,
    "restrict freshly bound socket");
  require(fstatat(p->directory, leaf, &updated, AT_SYMLINK_NOFOLLOW) == 0, "stat socket after mode request");
  require(initial.st_dev == updated.st_dev && initial.st_ino == updated.st_ino,
    "mode change leaves freshly bound socket inode unchanged");
  struct stat checked{};
  verify_socket(p, checked);
  require(checked.st_dev == updated.st_dev && checked.st_ino == updated.st_ino,
    "fresh socket with absent ACL remains the verified inode");
  require(unlinkat(p->directory, leaf, 0) == 0, "remove observation socket");
  phase("fresh-absent-acl-verified");
}
void acl_controls(const std::shared_ptr<ProfileAuthority>& p) {
  auto endpoint = create_endpoint(p);
  struct stat st{}; verify_socket(p, st);
  require((st.st_mode & 0777) == 0600, "socket private mode");
  const auto owned_device = st.st_dev;
  const auto owned_inode = st.st_ino;
  const auto path = p->path + "/agentd-native-v1.sock";
  acl_t acl = acl_init(1); require(acl != nullptr, "create ACL");
  acl_entry_t entry{}; uuid_t user{}; acl_permset_t permissions{};
  require(mbr_uid_to_uuid(geteuid(), user) == 0 && acl_create_entry(&acl, &entry) == 0 &&
    acl_set_tag_type(entry, ACL_EXTENDED_ALLOW) == 0 && acl_set_qualifier(entry, user) == 0 &&
    acl_get_permset(entry, &permissions) == 0 && acl_clear_perms(permissions) == 0 &&
    acl_add_perm(permissions, ACL_READ_DATA) == 0 && acl_set_permset(entry, permissions) == 0 &&
    acl_valid(acl) == 0, "one explicit socket ACL grant");
  require(acl_set_link_np(path.c_str(), ACL_TYPE_EXTENDED, acl) == 0, "set socket ACL grant");
  require(acl_free(acl) == 0, "free grant ACL");
  rejects([&] { verify_socket(p, st); }, "profile-unsafe", "reject even same-user socket ACL grant");
  phase("explicit-grant-rejected");
  acl = acl_init(0); require(acl != nullptr, "empty ACL allocation");
  require(acl_set_link_np(path.c_str(), ACL_TYPE_EXTENDED, acl) == 0 && acl_free(acl) == 0,
    "store zero-entry ACL");
  struct stat stored_zero{};
  require(fstatat(p->directory, leaf, &stored_zero, AT_SYMLINK_NOFOLLOW) == 0 &&
    S_ISSOCK(stored_zero.st_mode) && stored_zero.st_uid == geteuid() &&
    (stored_zero.st_mode & 0777) == 0600 &&
    stored_zero.st_dev == owned_device && stored_zero.st_ino == owned_inode,
    "stored zero-entry ACL retains the same private socket");
  rejects([&] { verify_socket(p, st); }, "profile-unsafe", "reject stored zero-entry ACL marker");
  phase("stored-zero-acl-rejected");
  close_endpoint(endpoint);
  require(access(path.c_str(), F_OK) != 0 && errno == ENOENT,
    "owned socket with stored zero-entry ACL removed");
  auto fresh_endpoint = create_endpoint(p);
  struct stat fresh{}; verify_socket(p, fresh);
  phase("new-absent-acl-verified");
  require(chmod(path.c_str(), 0644) == 0, "change socket mode");
  rejects([&] { verify_socket(p, fresh); }, "profile-unsafe", "reject permissive socket mode");
  require(chmod(path.c_str(), 0600) == 0, "restore socket mode");
  close_endpoint(fresh_endpoint); require(access(path.c_str(), F_OK) != 0 && errno == ENOENT,
    "fresh owned socket removed");
  marker("absent ACL accepted; explicit grant, stored zero ACL and permissive mode refused");
}
void path_controls(const std::shared_ptr<ProfileAuthority>& p) {
  const auto path = p->path + "/agentd-native-v1.sock";
  int occupied = open(path.c_str(), O_CREAT | O_EXCL | O_WRONLY | O_CLOEXEC, 0600);
  require(occupied >= 0 && write(occupied, "keep", 4) == 4, "occupied ordinary file");
  struct stat before{}, after{}; require(fstat(occupied, &before) == 0, "occupied identity");
  rejects([&] { (void)create_endpoint(p); }, "endpoint-in-use", "refuse ordinary occupied file");
  require(lstat(path.c_str(), &after) == 0 && before.st_ino == after.st_ino && after.st_size == 4, "ordinary file preserved");
  require(::close(occupied) == 0 && unlink(path.c_str()) == 0, "remove fixture ordinary file");
  auto endpoint = create_endpoint(p);
  rejects([&] { (void)create_endpoint(p); }, "endpoint-in-use", "refuse occupied socket");
  const auto saved = p->path + "/saved-owned.sock";
  require(rename(path.c_str(), saved.c_str()) == 0, "retain owned inode");
  auto foreign = socket_channel(); const auto addr = address(p);
  require(bind(foreign->fd, reinterpret_cast<const sockaddr*>(&addr), sizeof(addr)) == 0, "replacement foreign socket");
  require(lstat(path.c_str(), &before) == 0, "foreign inode identity");
  rejects([&] { close_endpoint(endpoint); }, "profile-unsafe", "foreign inode cleanup refused");
  require(lstat(path.c_str(), &after) == 0 && before.st_ino == after.st_ino && access(saved.c_str(), F_OK) == 0,
    "both replacement and saved owned inode preserved");
  require(unlink(path.c_str()) == 0 && unlink(saved.c_str()) == 0, "remove fixture sockets");
  marker("occupied paths and foreign inode are never unlinked");

  const auto moved = p->path + "-moved";
  require(rename(p->path.c_str(), moved.c_str()) == 0 && mkdir(p->path.c_str(), 0700) == 0, "substitute parent pathname");
  rejects([&] { (void)connect_endpoint(p); }, "profile-unsafe", "substituted parent rejected");
  require(rmdir(p->path.c_str()) == 0 && rename(moved.c_str(), p->path.c_str()) == 0, "restore fixture parent");
  // Exercise the fixed sockaddr_un bound using a real held directory.
  const auto long_path = p->path + "/" + std::string(100, 'x');
  require(mkdir(long_path.c_str(), 0700) == 0, "create long fixture directory");
  auto long_profile = profile(long_path);
  rejects([&] { (void)create_endpoint(long_profile); }, "profile-unsafe", "overlong endpoint rejected");
  require(access((long_path + "/agentd-native-v1.sock").c_str(), F_OK) != 0, "no long endpoint created");
  marker("held-directory substitution and overlong socket pathname refused");
}
size_t descriptors() {
  size_t count = 0; for (int fd = 0; fd < 256; ++fd) if (fcntl(fd, F_GETFD) != -1) ++count;
  return count;
}
void ancillary_control() {
  auto reactor = make_platform_reactor(); int pair[2]{};
  require(socketpair(AF_UNIX, SOCK_STREAM, 0, pair) == 0 && pair[0] < 256 && pair[1] < 256, "SCM socket pair");
  auto sender = socket_channel(pair[0]), receiver = socket_channel(pair[1]);
  int descriptor = open("/dev/null", O_RDONLY | O_CLOEXEC);
  require(descriptor >= 0 && descriptor < 256, "SCM source descriptor");
  const auto before = descriptors(); require(before < 255, "SCM counter covers received descriptor");
  char byte = 'x'; iovec vector{&byte, 1};
  alignas(cmsghdr) std::array<unsigned char, CMSG_SPACE(sizeof(int))> control{};
  msghdr message{}; message.msg_iov = &vector; message.msg_iovlen = 1;
  message.msg_control = control.data(); message.msg_controllen = control.size();
  auto* header = CMSG_FIRSTHDR(&message); require(header != nullptr, "SCM header");
  header->cmsg_level = SOL_SOCKET; header->cmsg_type = SCM_RIGHTS; header->cmsg_len = CMSG_LEN(sizeof(int));
  std::memcpy(CMSG_DATA(header), &descriptor, sizeof(descriptor));
  require(sendmsg(sender->fd, &message, 0) == 1, "send SCM_RIGHTS");
  unsigned char received = 0; const auto result = reactor->read(receiver, &received, 1);
  require(result.kind == IoResult::failed && descriptors() == before, "reject and close received SCM_RIGHTS descriptor");
  require(::close(descriptor) == 0, "close source descriptor");
  marker("SCM_RIGHTS refused without retaining the received descriptor");
}
void connect_completion_control(const std::shared_ptr<ProfileAuthority>& p) {
  auto endpoint = create_endpoint(p);
  auto channel = connect_endpoint(p);
  auto reactor = make_platform_reactor();
  auto result = reactor->connect_result(channel, false);
  require(result.kind == IoResult::pending, "connect waits for reactor readiness even after immediate syscall success");
  reactor->watch(channel, 41, false, true);
  const auto deadline = Clock::now() + std::chrono::seconds(1);
  bool observed_writable = false;
  while (result.kind == IoResult::pending && Clock::now() < deadline) {
    for (const auto& event : reactor->wait()) if (event.id == 41 && (event.writable || event.eof)) {
      observed_writable = true;
      result = reactor->connect_result(channel, true);
    }
  }
  require(observed_writable && result.kind == IoResult::complete,
    "connect completes through writable SO_ERROR within original deadline");
  reactor->unwatch(channel);
  require(channel_peer(channel)->pid == own_pid(), "completed connect has verified peer");
  close_endpoint(endpoint);

  auto invalid = std::make_shared<NativeChannel>(-1);
  invalid->connecting = true; // Model a pending connect whose descriptor failed before readiness.
  require(reactor->connect_result(invalid, false).kind == IoResult::pending,
    "pending connect cannot be accepted before writable observation");
  require(reactor->connect_result(invalid, true).kind == IoResult::failed,
    "failed pending connect is never authenticated");
  marker("nonblocking connect waits for writable SO_ERROR before peer verification");
}
}
int main() {
  try {
    Fixture fixture;
    auto p = profile(fixture.path);
    observe_fresh_socket(p);
    acl_controls(p);
    path_controls(p);
    connect_completion_control(p);
    ancillary_control();
  }
  catch (const n04::AuthorityError& error) { std::fprintf(stderr, "FAIL unexpected authority %s\n", error.code); return 1; }
  catch (...) { std::fprintf(stderr, "FAIL unexpected exception\n"); return 1; }
  return 0;
}
#endif
