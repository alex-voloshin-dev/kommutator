#ifndef KOM_PEER_PROCESS_H
#define KOM_PEER_PROCESS_H
#include <memory>
#include <string>
namespace n04 {
struct PeerProcess {
  int pid;
  std::string principal, birth;
#ifdef _WIN32
  void* handle = nullptr;
#endif
  ~PeerProcess();
  std::string recheck() const;
};
std::shared_ptr<PeerProcess> observe_peer(int pid);
bool canonical_birth(const std::string& birth);
std::string random_nonce();
int own_pid();
}
#endif
