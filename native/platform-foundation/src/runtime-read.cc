#include "profile-authority.h"
#include "runtime-selection-parser.h"
#include <node_api.h>
#include <uv.h>
#include <array>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <memory>
#include <mutex>
#include <string>
#include <string_view>
#include <thread>
#include <utility>

namespace n05 {
namespace {
using Clock = std::chrono::steady_clock;
constexpr std::size_t metadata_limit = 64 * 1024 * 1024;
// Windows N03 may revalidate up to 256 UTF-16 canonical path prefixes from a
// 32,768-wchar path. Their worst-case cumulative storage is under 17 MiB;
// descriptor, record, identity and ACL buffers fit in the remaining reserve.
constexpr std::size_t metadata_per_read = 24 * 1024 * 1024;
constexpr std::size_t handle_limit = 8192;
// N03 rejects a path with more than 256 held directory components. A retained
// read can overlap its held chain with one validation chain plus four record,
// descriptor and writer handles. Reserve this upper bound before copying any
// retained profile metadata; unused handle credit is not lent to another job.
constexpr std::size_t handles_per_read = 2 * 256 + 4;
constexpr napi_type_tag binding_tag = {0x4c0564dfad4c44d8ULL, 0xa184ead3938bec3aULL};
constexpr napi_type_tag ticket_tag = {0xcfb25f26749d4de8ULL, 0xa874d2707c75fce2ULL};
struct Failure { const char* code; };
const char* safe_code(const char* raw) noexcept;
void checked(napi_status status) { if (status != napi_ok) throw Failure{"resource-limit"}; }
napi_value text(napi_env env, const char* value) {
  napi_value result; checked(napi_create_string_utf8(env, value, NAPI_AUTO_LENGTH, &result)); return result;
}
napi_value text(napi_env env, const std::string& value) {
  napi_value result; checked(napi_create_string_utf8(env, value.data(), value.size(), &result)); return result;
}
void property(napi_env env, napi_value object, const char* name, napi_value value) {
  napi_property_descriptor member{name, nullptr, nullptr, nullptr, nullptr, value, napi_default_jsproperty, nullptr};
  checked(napi_define_properties(env, object, 1, &member));
}
napi_value error_value(napi_env env, const char* code) {
  napi_value error; checked(napi_create_error(env, nullptr, text(env, code), &error));
  property(env, error, "code", text(env, code)); return error;
}
napi_value rejected(napi_env env, const char* code) noexcept {
  try { checked(napi_throw(env, error_value(env, code))); } catch (...) { (void)napi_throw_error(env, "io-unavailable", "io-unavailable"); }
  return nullptr;
}
template<napi_value (*Fn)(napi_env, napi_callback_info)>
napi_value guarded(napi_env env, napi_callback_info info) noexcept {
  try { return Fn(env, info); }
  catch (const Failure& failure) { return rejected(env, failure.code); }
  catch (const n04::AuthorityError& failure) { return rejected(env, safe_code(failure.code)); }
  catch (...) { return rejected(env, "io-unavailable"); }
}
std::array<napi_value, 3> arguments(napi_env env, napi_callback_info info, std::size_t expected, napi_value* self = nullptr) {
  // Capture one excess argument so N-API cannot silently truncate a call
  // with three arguments into the expected two.
  std::array<napi_value, 3> values{}; std::size_t count = values.size();
  checked(napi_get_cb_info(env, info, &count, values.data(), self, nullptr));
  if (count != expected) throw Failure{"invalid-argument"};
  return values;
}
void receiver(napi_env env, napi_value value, const napi_type_tag& tag) {
  bool matches = false;
  if (napi_check_object_type_tag(env, value, &tag, &matches) != napi_ok || !matches)
    throw Failure{"invalid-receiver"};
}
const char* safe_code(const char* raw) noexcept {
  if (!raw) return "io-unavailable";
  const std::string_view value(raw);
  if (value == "cancelled" || value == "deadline-expired" || value == "profile-closed" ||
      value == "resource-limit" || value == "io-unavailable" || value == "invalid-argument" ||
      value == "invalid-receiver") return raw;
  if (value == "profile-unsafe" || value == "unsafe-profile" || value == "unsafe-record" ||
      value == "unsafe-path") return "unsafe-path";
  if (value == "invalid-record" || value == "record-too-large") return "selection-mismatch";
  if (value == "environment-unavailable" || value == "unsupported-filesystem") return "unsupported-platform";
  return "io-unavailable";
}

struct Job {
  std::shared_ptr<n04::ProfileAuthority> profile;
  std::shared_ptr<std::atomic_bool> live;
  n04::ScopeSnapshot scope;
  Clock::time_point deadline;
  std::atomic_bool cancelled{false};
  napi_deferred deferred = nullptr;
  std::size_t handles = 0;
  unsigned slot = 0;
  bool done = false, delivering = false;
  n04::ProfileRecordRead::Kind kind = n04::ProfileRecordRead::Kind::missing;
  std::string revision;
  SelectionRecord selection;
  const char* error = nullptr;
};
struct TicketReference { std::weak_ptr<Job> job; };
struct Worker { std::thread thread; std::shared_ptr<Job> assigned; bool busy = false; };

struct Runtime {
  napi_env env;
  napi_threadsafe_function wake = nullptr;
  uv_async_t cleanup_async{};
  napi_async_cleanup_hook_handle cleanup_hook = nullptr;
  std::atomic<unsigned> owners{1};
  std::atomic_bool stopping{false}, cleanup_complete{false}, initialization_failed{false};
  std::mutex mutex;
  std::condition_variable ready;
  std::array<Worker, 2> workers;
  std::array<std::shared_ptr<Job>, 2> slots;
  std::size_t metadata = 0, handles = 0;
  bool referenced = false; // Owning JS thread only.
  explicit Runtime(napi_env value) : env(value) {}
  ~Runtime();
  void release_owner() noexcept { if (owners.fetch_sub(1) == 1) delete this; }
  void stop() noexcept {
    {
      std::lock_guard<std::mutex> lock(mutex);
      stopping.store(true);
      for (const auto& job : slots) if (job) job->cancelled.store(true);
    }
    ready.notify_all();
  }
  void wake_js() noexcept {
    if (stopping.load()) return;
    // A queued wake drains every completed slot. Queue-full therefore means
    // the existing wake owns this completion; closing is handled by the
    // asynchronous environment cleanup hook, which retains all credits.
    const auto status = napi_call_threadsafe_function(wake, nullptr, napi_tsfn_nonblocking);
    if (status == napi_queue_full || status == napi_closing) return;
  }
  void worker_loop(unsigned index) noexcept {
    for (;;) {
      std::shared_ptr<Job> job;
      {
        std::unique_lock<std::mutex> lock(mutex);
        ready.wait(lock, [&] { return stopping.load() || workers[index].assigned; });
        if (!workers[index].assigned) {
          if (stopping.load()) break;
          continue;
        }
        job = std::move(workers[index].assigned);
      }
      if (stopping.load()) job->error = "cancelled";
      else try {
        const auto record = n04::read_record_retained(job->profile, "runtime", "selected", 4096,
          job->deadline, job->cancelled);
        job->kind = record.kind;
        if (record.kind == n04::ProfileRecordRead::Kind::present) {
          const auto text_bytes = record.bytes.empty() ? std::string_view{} :
            std::string_view(reinterpret_cast<const char*>(record.bytes.data()), record.bytes.size());
          auto parsed = parse_runtime_selection(text_bytes, job->scope.profile_id);
          if (parsed.status != SelectionParseStatus::accepted || !parsed.value) {
            job->error = parsed.status == SelectionParseStatus::invalid_argument ? "unsafe-path" : "selection-mismatch";
          } else {
            job->revision = record.revision;
            job->selection = std::move(*parsed.value);
          }
        }
      } catch (const n04::AuthorityError& failure) { job->error = safe_code(failure.code); }
      catch (...) { job->error = "io-unavailable"; }
      // The retained authority may own the final held chain after a logical
      // profile close. Release it on this filesystem worker, before marking
      // completion or allowing JS to settle/release resource credits.
      job->profile.reset();
      {
        std::lock_guard<std::mutex> lock(mutex);
        job->done = true;
        workers[index].busy = false;
      }
      wake_js();
    }
    if (index == 1 && !initialization_failed.load()) {
      if (workers[0].thread.joinable()) workers[0].thread.join();
      // The cleanup finalizer runs on the JS thread. There must be no worker
      // left for Runtime's destructor to join there.
      workers[1].thread.detach();
      cleanup_complete.store(true);
      (void)uv_async_send(&cleanup_async);
    }
    (void)napi_release_threadsafe_function(wake, napi_tsfn_release);
  }
  void drain(napi_env);
};

std::mutex runtime_mutex;
Runtime* active_runtime = nullptr;
bool runtime_initializing = false;
Runtime::~Runtime() {
  for (auto& worker : workers) if (worker.thread.joinable()) worker.thread.join();
  std::lock_guard<std::mutex> lock(runtime_mutex);
  if (active_runtime == this) active_runtime = nullptr;
}
napi_value native_result(napi_env env, const Job& job) {
  napi_value out; checked(napi_create_object(env, &out));
  const char* kind = job.kind == n04::ProfileRecordRead::Kind::present ? "present" :
    job.kind == n04::ProfileRecordRead::Kind::busy ? "busy" : "missing";
  property(env, out, "kind", text(env, kind));
  if (job.kind != n04::ProfileRecordRead::Kind::present) return out;
  napi_value value; checked(napi_create_object(env, &value));
  property(env, value, "format", text(env, "selected-runtime-v1"));
  property(env, value, "profileId", text(env, job.selection.profile_id));
  property(env, value, "digest", text(env, job.selection.digest));
  napi_value number;
  checked(napi_create_uint32(env, job.selection.runtime_contract, &number)); property(env, value, "runtimeContract", number);
  checked(napi_create_uint32(env, job.selection.daemon_schema, &number)); property(env, value, "daemonSchema", number);
  property(env, value, "activationEpoch", text(env, job.selection.activation_epoch));
  property(env, out, "revision", text(env, job.revision));
  property(env, out, "value", value); return out;
}
void Runtime::drain(napi_env call_env) {
  for (;;) {
    std::shared_ptr<Job> job;
    {
      std::lock_guard<std::mutex> lock(mutex);
      for (const auto& candidate : slots) if (candidate && candidate->done && !candidate->delivering) {
        job = candidate; candidate->delivering = true; break;
      }
    }
    if (!job) break;
    const char* failure = Clock::now() >= job->deadline ? "deadline-expired" :
      job->cancelled.load() ? "cancelled" :
      !job->live->load() ? "profile-closed" : job->error;
    napi_value value = nullptr;
    try { value = failure ? error_value(call_env, failure) : native_result(call_env, *job); }
    catch (...) {
      failure = "io-unavailable";
      try { value = error_value(call_env, failure); } catch (...) { /* Environment teardown. */ }
    }
    if (value && (job->cancelled.load() || Clock::now() >= job->deadline ||
        !job->live->load())) {
      failure = Clock::now() >= job->deadline ? "deadline-expired" :
        job->cancelled.load() ? "cancelled" : "profile-closed";
      try { value = error_value(call_env, failure); } catch (...) { value = nullptr; }
    }
    if (value) {
      if (failure) (void)napi_reject_deferred(call_env, job->deferred, value);
      else (void)napi_resolve_deferred(call_env, job->deferred, value);
    }
    {
      std::lock_guard<std::mutex> lock(mutex);
      if (slots[job->slot] == job) {
        slots[job->slot].reset(); metadata -= metadata_per_read; handles -= job->handles;
      }
      if (!slots[0] && !slots[1] && referenced) {
        (void)napi_unref_threadsafe_function(call_env, wake); referenced = false;
      }
    }
  }
}

Runtime* runtime_for(napi_env env) {
  {
    std::lock_guard<std::mutex> global_lock(runtime_mutex);
    if (active_runtime) {
      if (active_runtime->env != env || active_runtime->stopping.load()) throw Failure{"unsupported-platform"};
      return active_runtime;
    }
    // A reentrant call during native setup gets a bounded refusal; it cannot
    // wait for the first caller or observe a partly initialized runtime.
    if (runtime_initializing) throw Failure{"resource-limit"};
    runtime_initializing = true;
  }
  std::unique_ptr<Runtime> initializing;
  Runtime* runtime = nullptr;
  bool async_ready = false, tsfn_ready = false, hook_ready = false;
  bool first_started = false, second_started = false;
  try {
    initializing = std::make_unique<Runtime>(env);
    runtime = initializing.get();
    uv_loop_t* loop = nullptr; checked(napi_get_uv_event_loop(env, &loop));
    if (uv_async_init(loop, &runtime->cleanup_async, [](uv_async_t* handle) {
      auto* owner = static_cast<Runtime*>(handle->data);
      if (!owner->cleanup_complete.load()) return;
      if (owner->cleanup_hook) {
        (void)napi_remove_async_cleanup_hook(owner->cleanup_hook); owner->cleanup_hook = nullptr;
      }
      uv_close(reinterpret_cast<uv_handle_t*>(handle), [](uv_handle_t* closed) {
        static_cast<Runtime*>(closed->data)->release_owner();
      });
      (void)napi_release_threadsafe_function(owner->wake, napi_tsfn_abort);
    }) != 0) throw Failure{"io-unavailable"};
    async_ready = true; runtime->cleanup_async.data = runtime;
    uv_unref(reinterpret_cast<uv_handle_t*>(&runtime->cleanup_async));
    checked(napi_create_threadsafe_function(env, nullptr, nullptr, text(env, "native-selection-read"), 1, 3,
      runtime, [](napi_env, void* data, void*) { static_cast<Runtime*>(data)->release_owner(); }, runtime,
      [](napi_env call_env, napi_value, void* context, void*) {
        if (call_env && !static_cast<Runtime*>(context)->stopping.load())
          static_cast<Runtime*>(context)->drain(call_env);
      }, &runtime->wake));
    tsfn_ready = true; runtime->owners = 2;
    checked(napi_unref_threadsafe_function(env, runtime->wake));
    checked(napi_add_async_cleanup_hook(env, [](napi_async_cleanup_hook_handle, void* data) {
      auto* owner = static_cast<Runtime*>(data);
      uv_ref(reinterpret_cast<uv_handle_t*>(&owner->cleanup_async));
      owner->stop();
    }, runtime, &runtime->cleanup_hook));
    hook_ready = true;
    runtime->workers[0].thread = std::thread([runtime] { runtime->worker_loop(0); }); first_started = true;
    runtime->workers[1].thread = std::thread([runtime] { runtime->worker_loop(1); }); second_started = true;
    {
      std::lock_guard<std::mutex> global_lock(runtime_mutex);
      active_runtime = initializing.release(); runtime_initializing = false;
    }
    return runtime;
  } catch (...) {
    if (runtime) {
      runtime->initialization_failed.store(true);
      runtime->stop();
      // A started worker still owns a TSFN reference. Detach it for its brief
      // stop path instead of joining any worker on the JavaScript thread.
      for (auto& worker : runtime->workers) if (worker.thread.joinable()) worker.thread.detach();
      if (hook_ready) { (void)napi_remove_async_cleanup_hook(runtime->cleanup_hook); runtime->cleanup_hook = nullptr; }
      if (tsfn_ready) {
        if (!first_started) (void)napi_release_threadsafe_function(runtime->wake, napi_tsfn_release);
        if (!second_started) (void)napi_release_threadsafe_function(runtime->wake, napi_tsfn_release);
        (void)napi_release_threadsafe_function(runtime->wake, napi_tsfn_abort);
      }
      if (async_ready) {
        initializing.release();
        uv_close(reinterpret_cast<uv_handle_t*>(&runtime->cleanup_async), [](uv_handle_t* handle) {
          static_cast<Runtime*>(handle->data)->release_owner();
        });
      }
    }
    {
      std::lock_guard<std::mutex> global_lock(runtime_mutex);
      runtime_initializing = false;
    }
    throw;
  }
}

napi_value cancel_ticket(napi_env env, napi_callback_info info) {
  napi_value self; arguments(env, info, 0, &self); receiver(env, self, ticket_tag);
  void* pointer = nullptr; checked(napi_unwrap(env, self, &pointer));
  if (!pointer) throw Failure{"invalid-receiver"};
  if (auto job = static_cast<TicketReference*>(pointer)->job.lock()) job->cancelled.store(true);
  napi_value result; checked(napi_get_undefined(env, &result)); return result;
}
napi_value read_selection(napi_env env, napi_callback_info info) {
  napi_value self; const auto values = arguments(env, info, 2, &self); receiver(env, self, binding_tag);
  napi_valuetype type; std::uint64_t absolute_ns = 0; bool lossless = false;
  checked(napi_typeof(env, values[1], &type));
  if (type != napi_bigint || napi_get_value_bigint_uint64(env, values[1], &absolute_ns, &lossless) != napi_ok ||
      !lossless)
    throw Failure{"invalid-argument"};
  // process.hrtime.bigint() and uv_hrtime() share libuv's monotonic epoch.
  // Capture steady_clock first so conversion cannot renew the JS deadline.
  const auto entered = Clock::now();
  const auto now_ns = uv_hrtime();
  if (absolute_ns <= now_ns) throw Failure{"deadline-expired"};
  const auto remaining_ns = absolute_ns - now_ns;
  if (remaining_ns > 100'000'000) throw Failure{"invalid-argument"};
  const auto deadline = entered + std::chrono::nanoseconds(static_cast<std::int64_t>(remaining_ns));
  if (Clock::now() >= deadline) throw Failure{"deadline-expired"};
  auto* runtime = runtime_for(env);
  if (Clock::now() >= deadline) throw Failure{"deadline-expired"};
  auto job = std::make_shared<Job>();
  std::size_t slot = 2, worker = 2;
  bool capacity_busy = false;
  {
    std::lock_guard<std::mutex> lock(runtime->mutex);
    for (std::size_t i = 0; i < 2; ++i) if (!runtime->slots[i]) { slot = i; break; }
    for (std::size_t i = 0; i < 2; ++i) if (!runtime->workers[i].busy) { worker = i; break; }
    capacity_busy = slot == 2 || worker == 2;
    if (!capacity_busy) {
      if (handles_per_read > handle_limit - runtime->handles ||
          metadata_per_read > metadata_limit - runtime->metadata) throw Failure{"resource-limit"};
      // Reserve before N04 copies any retained metadata. No worker receives
      // the provisional slot until authority and ticket are complete.
      runtime->metadata += metadata_per_read; runtime->handles += handles_per_read;
      job->handles = handles_per_read; job->slot = static_cast<unsigned>(slot);
      runtime->slots[slot] = job;
      runtime->workers[worker].busy = true;
    }
  }
  if (capacity_busy) {
    napi_value out; checked(napi_create_object(env, &out)); property(env, out, "kind", text(env, "busy")); return out;
  }
  bool reserved = true;
  auto rollback = [&] {
    if (!reserved) return;
    std::lock_guard<std::mutex> lock(runtime->mutex);
    if (runtime->slots[slot] == job) runtime->slots[slot].reset();
    runtime->workers[worker].busy = false;
    runtime->metadata -= metadata_per_read; runtime->handles -= handles_per_read;
    reserved = false;
  };
  try {
    auto profile = n04::retain_profile(env, values[0]);
    auto scope = n04::scope_snapshot(profile);
    if (n04::selection_read_handle_reservation(profile) > handles_per_read)
      throw Failure{"resource-limit"};
    for (const auto& existing : runtime->slots) if (existing && existing != job &&
        existing->scope.directory_identity == scope.directory_identity &&
        existing->scope.principal == scope.principal && existing->scope.profile_id == scope.profile_id &&
        existing->scope.environment == scope.environment && existing->scope.platform == scope.platform) {
      rollback();
      napi_value out; checked(napi_create_object(env, &out)); property(env, out, "kind", text(env, "busy")); return out;
    }
    if (Clock::now() >= deadline) throw Failure{"deadline-expired"};
    job->live = n04::liveness_signal(profile);
    job->profile = std::move(profile); job->scope = std::move(scope); job->deadline = deadline;
    napi_value promise; checked(napi_create_promise(env, &job->deferred, &promise));
    napi_value ticket; checked(napi_create_object(env, &ticket));
    checked(napi_type_tag_object(env, ticket, &ticket_tag));
    auto reference = std::make_unique<TicketReference>(); reference->job = job;
    checked(napi_wrap(env, ticket, reference.get(), [](napi_env, void* raw, void*) {
      delete static_cast<TicketReference*>(raw);
    }, nullptr, nullptr)); reference.release();
    napi_property_descriptor method{"cancel", nullptr, guarded<cancel_ticket>, nullptr, nullptr, nullptr, napi_default, nullptr};
    checked(napi_define_properties(env, ticket, 1, &method));
    property(env, ticket, "promise", promise);
    if (Clock::now() >= deadline) throw Failure{"deadline-expired"};
    if (!runtime->referenced) { checked(napi_ref_threadsafe_function(env, runtime->wake)); runtime->referenced = true; }
    {
      std::lock_guard<std::mutex> lock(runtime->mutex);
      runtime->workers[worker].assigned = job;
    }
    runtime->ready.notify_all();
    return ticket;
  } catch (...) {
    rollback();
    throw;
  }
}
} // namespace
} // namespace n05

void initialize_runtime_read(napi_env env, napi_value exports) {
  napi_value binding; n05::checked(napi_create_object(env, &binding));
  n05::checked(napi_type_tag_object(env, binding, &n05::binding_tag));
  napi_property_descriptor method{"readSelection", nullptr, n05::guarded<n05::read_selection>,
    nullptr, nullptr, nullptr, napi_default, nullptr};
  n05::checked(napi_define_properties(env, binding, 1, &method));
  n05::property(env, exports, "runtimeRead", binding);
}
