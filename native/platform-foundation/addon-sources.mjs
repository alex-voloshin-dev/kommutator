// Every build of the foundation addon must use the same translation units.
// In particular, macOS dynamic_lookup accepts unresolved functions at link
// time, so a diagnostic variant cannot safely omit a new initializer source.
export const addonSourceFiles = Object.freeze([
  'foundation.cc',
  'profiles.cc',
  'ipc.cc',
  'ipc-darwin.cc',
  'ipc-windows.cc',
  'peer-process.cc',
  'runtime-selection-parser.cc',
  'runtime-read.cc',
]);
