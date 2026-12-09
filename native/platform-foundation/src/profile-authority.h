#ifndef KOM_PROFILE_AUTHORITY_H
#define KOM_PROFILE_AUTHORITY_H
#include <node_api.h>
#include <memory>
#include <string>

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
std::shared_ptr<ProfileAuthority> retain_profile(napi_env, napi_value);
std::shared_ptr<DaemonLeaseAuthority> retain_daemon_lease(napi_env, napi_value,
  const std::shared_ptr<ProfileAuthority>&);
bool valid(const std::shared_ptr<ProfileAuthority>&) noexcept;
bool valid(const std::shared_ptr<DaemonLeaseAuthority>&) noexcept;
void revalidate(const std::shared_ptr<ProfileAuthority>&);
ScopeSnapshot scope_snapshot(const std::shared_ptr<ProfileAuthority>&);
EndpointBinding endpoint_binding(const std::shared_ptr<ProfileAuthority>&);
// Cleanup-only held-chain validation; logical close never authorizes new work.
void revalidate_for_cleanup(const std::shared_ptr<ProfileAuthority>&);
EndpointBinding cleanup_endpoint_binding(const std::shared_ptr<ProfileAuthority>&);
}
#endif
