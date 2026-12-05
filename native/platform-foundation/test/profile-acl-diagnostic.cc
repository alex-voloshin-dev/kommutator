// Read-only test executable. Never linked into either addon or shipped to clients.
#include <sys/acl.h>
#include <sys/mount.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <cerrno>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

struct Observation {
  int fd = -1;
  int open_error = 0;
  int stat_status = -999, stat_error = 0;
  unsigned uid = 0, gid = 0, mode = 0;
  int fs_status = -999, fs_error = 0, fs_local = 0;
  std::string fs_type;
  int acl_present = 0, acl_get_error = 0;
  int valid_status = -999, valid_error = 0, entry_status = -999, entry_error = 0;
  int tag_status = -999, tag_error = 0, tag = 0, acl_free_status = -999;
  int filesec_present = 0, filesec_init_error = 0, statx_status = -999, statx_error = 0;
  int property_status = -999, property_error = 0, property_present = -999;
  int property_get_status = -999, property_get_error = 0, property_acl_present = 0;
  int close_status = -999, close_error = 0;
};

void inspect(Observation& out) {
  struct stat metadata{}; errno = 0;
  out.stat_status = fstat(out.fd, &metadata); out.stat_error = errno;
  if (out.stat_status == 0) {
    out.uid = metadata.st_uid; out.gid = metadata.st_gid;
    out.mode = metadata.st_mode & 07777;
  }
  struct statfs filesystem{}; errno = 0;
  out.fs_status = fstatfs(out.fd, &filesystem); out.fs_error = errno;
  if (out.fs_status == 0) {
    out.fs_local = (filesystem.f_flags & MNT_LOCAL) != 0;
    for (size_t i = 0; i < sizeof(filesystem.f_fstypename) && filesystem.f_fstypename[i]; ++i) {
      char c = filesystem.f_fstypename[i];
      out.fs_type += ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
        (c >= '0' && c <= '9') || c == '_' || c == '-') ? c : '?';
    }
  }
  errno = 0;
  acl_t acl = acl_get_fd_np(out.fd, ACL_TYPE_EXTENDED);
  out.acl_get_error = errno; out.acl_present = acl != nullptr;
  if (acl) {
    errno = 0; out.valid_status = acl_valid(acl); out.valid_error = errno;
    acl_entry_t entry = nullptr; errno = 0;
    out.entry_status = acl_get_entry(acl, ACL_FIRST_ENTRY, &entry); out.entry_error = errno;
    if (out.entry_status == 0) {
      acl_tag_t tag{}; errno = 0;
      out.tag_status = acl_get_tag_type(entry, &tag); out.tag_error = errno;
      out.tag = static_cast<int>(tag);
    }
    out.acl_free_status = acl_free(acl);
  }
  // Independent public filesec presence observation distinguishes an absent ACL
  // property from an unreadable one. It does not authorize or repair the profile.
  errno = 0; filesec_t security = filesec_init();
  out.filesec_init_error = errno; out.filesec_present = security != nullptr;
  if (security) {
    struct stat extended{}; errno = 0;
    out.statx_status = fstatx_np(out.fd, &extended, security); out.statx_error = errno;
    if (out.statx_status == 0) {
      errno = 0;
      out.property_status = filesec_query_property(security, FILESEC_ACL, &out.property_present);
      out.property_error = errno;
      acl_t property_acl = nullptr; errno = 0;
      out.property_get_status = filesec_get_property(security, FILESEC_ACL, &property_acl);
      out.property_get_error = errno; out.property_acl_present = property_acl != nullptr;
      if (property_acl) acl_free(property_acl);
    }
    filesec_free(security);
  }
}

void print(size_t depth, const Observation& value) {
  std::printf("{\"depth\":%zu,\"open_errno\":%d,\"stat_status\":%d,\"stat_errno\":%d,"
    "\"uid\":%u,\"gid\":%u,\"mode\":%u,\"fs_status\":%d,\"fs_errno\":%d,\"fs_local\":%d,\"fs_type\":\"%s\","
    "\"acl_present\":%d,\"acl_get_errno\":%d,\"valid_status\":%d,\"valid_errno\":%d,"
    "\"entry_status\":%d,\"entry_errno\":%d,\"tag_status\":%d,\"tag_errno\":%d,\"tag\":%d,\"acl_free_status\":%d,"
    "\"filesec_present\":%d,\"filesec_init_errno\":%d,\"statx_status\":%d,\"statx_errno\":%d,"
    "\"property_status\":%d,\"property_errno\":%d,\"property_present\":%d,"
    "\"property_get_status\":%d,\"property_get_errno\":%d,\"property_acl_present\":%d,"
    "\"close_status\":%d,\"close_errno\":%d}\n",
    depth, value.open_error, value.stat_status, value.stat_error, value.uid, value.gid, value.mode,
    value.fs_status, value.fs_error, value.fs_local, value.fs_type.c_str(), value.acl_present, value.acl_get_error,
    value.valid_status, value.valid_error, value.entry_status, value.entry_error, value.tag_status, value.tag_error,
    value.tag, value.acl_free_status, value.filesec_present, value.filesec_init_error, value.statx_status,
    value.statx_error, value.property_status, value.property_error, value.property_present,
    value.property_get_status, value.property_get_error, value.property_acl_present, value.close_status, value.close_error);
}

int main(int argc, char** argv) {
  if (argc != 2) return 2;
  std::string path(argv[1]);
  if (path.empty() || path[0] != '/' || path.size() > 16384) return 2;
  std::vector<std::string> components;
  for (size_t start = 1; start < path.size();) {
    size_t end = path.find('/', start); if (end == std::string::npos) end = path.size();
    auto component = path.substr(start, end - start);
    if (component.empty() || component == "." || component == ".." || components.size() == 31) return 2;
    components.push_back(component); start = end + 1;
  }
  std::vector<Observation> observations(components.size() + 1);
  size_t used = 0;
  for (; used < observations.size(); ++used) {
    auto& out = observations[used]; errno = 0;
    out.fd = used == 0 ? open("/", O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
      : openat(observations[used - 1].fd, components[used - 1].c_str(), O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    out.open_error = errno;
    if (out.fd < 0) { ++used; break; }
    inspect(out);
  }
  for (size_t i = used; i > 0; --i) {
    auto& out = observations[i - 1];
    if (out.fd >= 0) { errno = 0; out.close_status = close(out.fd); out.close_error = errno; out.fd = -1; }
  }
  for (size_t i = 0; i < used; ++i) print(i, observations[i]);
  return std::ferror(stdout) ? 1 : 0;
}
