// TEST ONLY: deliberate invalid access. Never link into a distributable addon.
#include <node_api.h>
#include <cstdlib>

static napi_value fault(napi_env env, napi_callback_info info) {
  (void)info;
  volatile char* bytes = static_cast<char*>(std::malloc(8));
  if (!bytes) { napi_throw_error(env, nullptr, "canary allocation failed"); return nullptr; }
  volatile size_t offset = 8;
  bytes[offset] = 42;
  std::free(const_cast<char*>(bytes));
  napi_value value;
  if (napi_get_undefined(env, &value) != napi_ok) return nullptr;
  return value;
}
static napi_value init(napi_env env, napi_value exports) {
  napi_value fn;
  if (napi_create_function(env, "fault", NAPI_AUTO_LENGTH, fault, nullptr, &fn) != napi_ok ||
      napi_set_named_property(env, exports, "fault", fn) != napi_ok) return nullptr;
  return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, init)
