#ifndef KOM_IPC_REACTOR_H
#define KOM_IPC_REACTOR_H
#include "profile-authority.h"
#include "peer-process.h"
#include <array>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <memory>
#include <string>
#include <vector>
namespace n04 {
using Clock = std::chrono::steady_clock;
using Deadline = Clock::time_point;
constexpr size_t chunk_limit = 16384;
struct NativeChannel;
struct NativeEndpoint;
struct IoResult {
  enum Kind { complete, again, eof, pending, failed } kind = failed;
  size_t size = 0;
  Deadline observed_at{}; // Accept observation, never refreshed at JS/consumer harvest.
};
struct ReadyEvent {
  uint64_t id;
  bool readable = false, writable = false, eof = false;
  bool read_done = false, write_done = false, accept_done = false;
};
struct AcceptChannel { std::shared_ptr<NativeChannel> channel; bool retained_first = false; };
enum class RetireResult { pending, recycled, closed, failed };
// All channel I/O and registration belong to one reactor. Control workers may
// create endpoints/channels and query peers while retaining shared ownership.
class PlatformReactor {
 public:
  virtual ~PlatformReactor() = default;
  virtual void wake() noexcept = 0;
  virtual std::vector<ReadyEvent> wait() = 0;
  virtual void watch(const std::shared_ptr<NativeChannel>&, uint64_t id, bool read, bool write) = 0;
  virtual void unwatch(const std::shared_ptr<NativeChannel>&) noexcept = 0;
  // A nonblocking connect is not authenticated until the reactor observes
  // writability and checks SO_ERROR. `ready=false` never consumes readiness.
  virtual IoResult connect_result(const std::shared_ptr<NativeChannel>&, bool ready) = 0;
  // Submit once, then harvest exactly once. Pending includes Windows synchronous
  // success with a future IOCP packet. Caller buffers remain stable until terminal
  // harvest or cancellation plus reaped(). Completion events are not readiness.
  virtual IoResult post_accept(const std::shared_ptr<NativeChannel>&, uint64_t id) = 0;
  virtual IoResult accept_result(const std::shared_ptr<NativeChannel>&) = 0;
  // Common must wait for retained control-worker queries before retiring handles.
  virtual RetireResult retire(const std::shared_ptr<NativeChannel>&) noexcept = 0;
  virtual IoResult read(const std::shared_ptr<NativeChannel>&, unsigned char*, size_t) = 0;
  virtual IoResult write(const std::shared_ptr<NativeChannel>&, const unsigned char*, size_t) = 0;
  virtual void cancel(const std::shared_ptr<NativeChannel>&) noexcept = 0;
  virtual bool reaped(const std::shared_ptr<NativeChannel>&) const noexcept = 0;
};
std::unique_ptr<PlatformReactor> make_platform_reactor();
std::shared_ptr<NativeEndpoint> create_endpoint(const std::shared_ptr<ProfileAuthority>&);
std::shared_ptr<NativeChannel> connect_endpoint(const std::shared_ptr<ProfileAuthority>&);
// Creation and preparation run on a bounded control worker, serial per endpoint.
// Reserve the first slot before Windows create_endpoint and an extra slot before
// allow_additional=true. Refund that extra reservation if retained_first is true.
// There is never hidden backend creation/posting. Common cancels/reaps an ordinary
// posted accept before selecting a recycled retained first channel.
bool endpoint_retains_first(const std::shared_ptr<NativeEndpoint>&) noexcept;
AcceptChannel prepare_accept(const std::shared_ptr<NativeEndpoint>&, bool allow_additional);
// Reactor-only after control work completes. Retire peers and ordinary accepts
// first; close retained first last. pending/failed cleanup retains its credits.
void close_endpoint(const std::shared_ptr<NativeEndpoint>&);
bool endpoint_reaped(const std::shared_ptr<NativeEndpoint>&) noexcept;
std::shared_ptr<PeerProcess> channel_peer(const std::shared_ptr<NativeChannel>&);

// Fixed-size incremental prelude decoder. It consumes only a single body and
// leaves read-ahead bytes to the application budget owned by the caller.
class Prelude {
  std::array<unsigned char, 516> data_{};
  size_t used_ = 0, length_ = 0;
 public:
  size_t consume(const unsigned char* bytes, size_t count) {
    size_t offset = 0;
    while (offset < count && !complete()) {
      data_[used_++] = bytes[offset++];
      if (used_ == 4) {
        length_ = (static_cast<size_t>(data_[0]) << 24) | (static_cast<size_t>(data_[1]) << 16) |
          (static_cast<size_t>(data_[2]) << 8) | data_[3];
        if (length_ == 0 || length_ > 512) throw AuthorityError{"peer-unverified"};
      }
    }
    return offset;
  }
  bool complete() const { return used_ >= 4 && used_ == length_ + 4; }
  std::string body() const {
    if (!complete()) throw AuthorityError{"peer-unverified"};
    return {reinterpret_cast<const char*>(data_.data() + 4), length_};
  }
};
std::vector<std::string> parse_prelude(const std::string&);
std::vector<unsigned char> encode_prelude(const std::vector<std::string>&, int numeric_index = -1);
}
#endif
