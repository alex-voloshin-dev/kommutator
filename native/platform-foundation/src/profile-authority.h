#ifndef KOM_PROFILE_AUTHORITY_H
#define KOM_PROFILE_AUTHORITY_H
#include <node_api.h>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <memory>
#include <string>
#include <string_view>
#include <vector>

namespace n04 {
// These capabilities are addon-private; no OS handle or pathname is a JS capability.
struct ProfileAuthority;
struct DaemonLeaseAuthority;
struct ScopeSnapshot {
  std::string platform, environment, principal, directory_identity, profile_id;
};
struct EndpointBinding {
  std::string canonical_directory;
#ifdef _WIN32
  void* directory_handle;
#else
  int directory_handle;
#endif
};
struct AuthorityError { const char* code; };
struct ProfileRecordRead {
  enum class Kind { missing, busy, present } kind;
  std::string revision;
  std::vector<std::uint8_t> bytes;
};
std::shared_ptr<ProfileAuthority> retain_profile(napi_env, napi_value);
std::shared_ptr<DaemonLeaseAuthority> retain_daemon_lease(napi_env, napi_value,
  const std::shared_ptr<ProfileAuthority>&);
bool valid(const std::shared_ptr<ProfileAuthority>&) noexcept;
bool valid(const std::shared_ptr<DaemonLeaseAuthority>&) noexcept;
void revalidate(const std::shared_ptr<ProfileAuthority>&);
// Worker-only retained read. No JavaScript callback or path-based reopen can grant authority.
ProfileRecordRead read_record_retained(const std::shared_ptr<ProfileAuthority>&,
  std::string_view record_namespace, std::string_view record_key,
  std::size_t max_payload_bytes, std::chrono::steady_clock::time_point deadline,
  const std::atomic_bool& cancelled);
ScopeSnapshot scope_snapshot(const std::shared_ptr<ProfileAuthority>&);
EndpointBinding endpoint_binding(const std::shared_ptr<ProfileAuthority>&);
// Cleanup-only held-chain validation; logical close never authorizes new work.
void revalidate_for_cleanup(const std::shared_ptr<ProfileAuthority>&);
EndpointBinding cleanup_endpoint_binding(const std::shared_ptr<ProfileAuthority>&);
}
#endif
