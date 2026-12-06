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
void observe_acl_evidence(const std::shared_ptr<ProfileAuthority>& p, const struct stat& socket) {
  struct statfs filesystem{};
  errno = 0;
  const int filesystem_status = fstatfs(p->directory, &filesystem);
  const int filesystem_error = errno;
  struct stat mount{};
  errno = 0;
  const int mount_status = filesystem_status == 0 ? stat(filesystem.f_mntonname, &mount) : -2;
  const int mount_error = errno;
  attrlist volume_request{};
  volume_request.bitmapcount = ATTR_BIT_MAP_COUNT;
  volume_request.volattr = ATTR_VOL_INFO | ATTR_VOL_CAPABILITIES;
  struct VolumeObservation {
    uint32_t length = 0;
    vol_capabilities_attr_t capabilities{};
  } volume;
  errno = 0;
  const int volume_status = mount_status == 0 ?
    getattrlist(filesystem.f_mntonname, &volume_request, &volume, sizeof(volume), 0) : -2;
  const int volume_error = errno;
  attrlist leaf_request{};
  leaf_request.bitmapcount = ATTR_BIT_MAP_COUNT;
  leaf_request.commonattr = ATTR_CMN_RETURNED_ATTRS | ATTR_CMN_EXTENDED_SECURITY;
  struct LeafObservation {
    uint32_t length = 0;
    attribute_set_t returned{};
    std::array<unsigned char, ATTR_MAX_BUFFER - sizeof(uint32_t) - sizeof(attribute_set_t)> extra{};
  } leaf_observation;
  static_assert(sizeof(leaf_observation) == ATTR_MAX_BUFFER);
  errno = 0;
  const int leaf_status = getattrlistat(p->directory, leaf, &leaf_request, &leaf_observation,
    sizeof(leaf_observation), FSOPT_NOFOLLOW | FSOPT_REPORT_FULLSIZE);
  const int leaf_error = errno;
  constexpr auto index = VOL_CAPABILITIES_INTERFACES;
  constexpr auto mask = VOL_CAP_INT_EXTENDED_SECURITY;
  std::printf("OBSERVED ACL evidence fs=%d/%d mount=%d/%d device=%d volume=%d/%d length=%u/%zu valid=%d support=%d leaf=%d/%d length=%u/%zu returned=%x\n",
    filesystem_status, filesystem_error, mount_status, mount_error,
    mount_status == 0 && mount.st_dev == socket.st_dev, volume_status, volume_error,
    volume.length, sizeof(volume), volume_status == 0 && (volume.capabilities.valid[index] & mask) != 0,
    volume_status == 0 && (volume.capabilities.capabilities[index] & mask) != 0,
    leaf_status, leaf_error, leaf_observation.length, offsetof(LeafObservation, extra),
    leaf_observation.returned.commonattr);
  struct stat after{};
  errno = 0;
  const int after_status = fstatat(p->directory, leaf, &after, AT_SYMLINK_NOFOLLOW);
  const int after_error = errno;
  std::printf("OBSERVED ACL predicates length=%u/%zu groups=%x,%x,%x,%x,%x returned=%d security=%d after=%d/%d type=%d owner=%d mode=%o identity=%d\n",
    leaf_observation.length, offsetof(LeafObservation, extra) + sizeof(attrreference_t),
    leaf_observation.returned.commonattr, leaf_observation.returned.volattr,
    leaf_observation.returned.dirattr, leaf_observation.returned.fileattr,
    leaf_observation.returned.forkattr,
    (leaf_observation.returned.commonattr & ATTR_CMN_RETURNED_ATTRS) != 0,
    (leaf_observation.returned.commonattr & ATTR_CMN_EXTENDED_SECURITY) != 0,
    after_status, after_error, after_status == 0 && S_ISSOCK(after.st_mode),
    after_status == 0 && after.st_uid == socket.st_uid,
    static_cast<unsigned>(after.st_mode & 0777),
    after_status == 0 && after.st_dev == socket.st_dev && after.st_ino == socket.st_ino);
  std::fflush(stdout);
}
void observe_fresh_socket(const std::shared_ptr<ProfileAuthority>& p) {
  auto channel = socket_channel();
  const auto addr = address(p);
  require(bind(channel->fd, reinterpret_cast<const sockaddr*>(&addr), sizeof(addr)) == 0,
    "bind socket for metadata observation");
  struct stat initial{}, updated{};
  require(fstatat(p->directory, leaf, &initial, AT_SYMLINK_NOFOLLOW) == 0, "stat freshly bound socket");
  errno = 0;
  const int chmod_status = fchmodat(p->directory, leaf, 0600, AT_SYMLINK_NOFOLLOW);
  const int chmod_error = errno;
  require(fstatat(p->directory, leaf, &updated, AT_SYMLINK_NOFOLLOW) == 0, "stat socket after mode request");
  const auto path = p->path + "/" + leaf;
  errno = 0;
  acl_t acl = acl_get_link_np(path.c_str(), ACL_TYPE_EXTENDED);
  const bool has_acl = acl != nullptr;
  const int acl_error = errno;
  const auto bytes = acl ? acl_size(acl) : -1;
  const int validated = acl ? acl_valid(acl) : -1;
  acl_entry_t entry{};
  errno = 0;
  const int first = acl ? acl_get_entry(acl, ACL_FIRST_ENTRY, &entry) : -2;
  const int first_error = errno;
  if (acl) require(acl_free(acl) == 0, "free observed socket ACL");
  std::printf("OBSERVED socket mode=%o after=%o chmod=%d/%d ACL=%s/%d bytes=%lld valid=%d first=%d/%d\n",
    static_cast<unsigned>(initial.st_mode & 0777), static_cast<unsigned>(updated.st_mode & 0777),
    chmod_status, chmod_error, has_acl ? "present" : "absent", acl_error, static_cast<long long>(bytes),
    validated, first, first_error);
  std::fflush(stdout);
  observe_acl_evidence(p, updated);
  phase("fresh-verify-start");
  struct stat checked{};
  verify_socket(p, checked);
  phase("fresh-verify-complete");
  require(checked.st_dev == updated.st_dev && checked.st_ino == updated.st_ino,
    "fresh socket with absent or empty ACL remains the verified inode");
  require(unlinkat(p->directory, leaf, 0) == 0, "remove observation socket");
  phase("fresh-unlink-complete");
}
void acl_controls(const std::shared_ptr<ProfileAuthority>& p) {
  phase("acl-create-start");
  auto endpoint = create_endpoint(p); // Regresses the old rejection of empty ACL.
  phase("acl-create-complete");
  struct stat st{}; verify_socket(p, st);
  phase("acl-initial-verify-complete");
  require((st.st_mode & 0777) == 0600, "socket private mode");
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
  phase("acl-grant-applied");
  rejects([&] { verify_socket(p, st); }, "profile-unsafe", "reject even same-user socket ACL grant");
  phase("acl-grant-rejected");
  acl = acl_init(0); require(acl != nullptr, "empty ACL allocation");
  require(acl_set_link_np(path.c_str(), ACL_TYPE_EXTENDED, acl) == 0 && acl_free(acl) == 0, "restore empty ACL");
  phase("acl-zero-restored");
  struct stat restored{};
  errno = 0;
  const int restored_status = fstatat(p->directory, leaf, &restored, AT_SYMLINK_NOFOLLOW);
  const int restored_error = errno;
  errno = 0;
  acl_t restored_acl = acl_get_link_np(path.c_str(), ACL_TYPE_EXTENDED);
  const bool restored_has_acl = restored_acl != nullptr;
  const int restored_acl_error = errno;
  const ssize_t restored_acl_size = restored_acl ? acl_size(restored_acl) : -1;
  const int restored_acl_valid = restored_acl ? acl_valid(restored_acl) : -1;
  acl_entry_t restored_entry{};
  errno = 0;
  const int restored_first = restored_acl ? acl_get_entry(restored_acl, ACL_FIRST_ENTRY, &restored_entry) : -2;
  const int restored_first_error = errno;
  const int restored_free = restored_acl ? acl_free(restored_acl) : -2;
  std::printf("OBSERVED restored ACL stat=%d/%d type=%d owner=%d mode=%o identity=%d getter=%d/%d size=%lld valid=%d first=%d/%d free=%d\n",
    restored_status, restored_error, restored_status == 0 && S_ISSOCK(restored.st_mode),
    restored_status == 0 && restored.st_uid == st.st_uid,
    static_cast<unsigned>(restored.st_mode & 0777),
    restored_status == 0 && restored.st_dev == st.st_dev && restored.st_ino == st.st_ino,
    restored_has_acl, restored_acl_error, static_cast<long long>(restored_acl_size),
    restored_acl_valid, restored_first, restored_first_error, restored_free);
  std::fflush(stdout);
  if (restored_status == 0) observe_acl_evidence(p, restored);
  verify_socket(p, st);
  phase("acl-zero-verified");
  require(chmod(path.c_str(), 0644) == 0, "change socket mode");
  rejects([&] { verify_socket(p, st); }, "profile-unsafe", "reject permissive socket mode");
  phase("acl-permissive-mode-rejected");
  require(chmod(path.c_str(), 0600) == 0, "restore socket mode");
  close_endpoint(endpoint); require(access(path.c_str(), F_OK) != 0 && errno == ENOENT, "owned socket removed");
  phase("acl-close-complete");
  marker("empty ACL accepted and explicit grant or permissive mode refused");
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
}
int main() {
  try {
    Fixture fixture;
    auto p = profile(fixture.path);
    observe_fresh_socket(p);
    acl_controls(p);
    path_controls(p);
    ancillary_control();
  }
  catch (const n04::AuthorityError& error) { std::fprintf(stderr, "FAIL unexpected authority %s\n", error.code); return 1; }
  catch (...) { std::fprintf(stderr, "FAIL unexpected exception\n"); return 1; }
  return 0;
}
#endif
